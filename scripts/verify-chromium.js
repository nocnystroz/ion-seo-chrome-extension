#!/usr/bin/env node
/*
 * Weryfikacja Ion SEO w prawdziwym Chromium (Playwright, headless) — poza npm test.
 * playwright-core NIE jest zależnością projektu; zainstaluj go poza projektem, np.:
 *   mkdir -p "$SCRATCH/pw" && (cd "$SCRATCH/pw" && npm i playwright-core)
 *   ./scripts/build-zip.sh && rm -rf "$SCRATCH/ext" && mkdir "$SCRATCH/ext" && unzip -q dist/ion-seo-v*.zip -d "$SCRATCH/ext"
 *   NODE_PATH="$SCRATCH/pw/node_modules" node scripts/verify-chromium.js "$SCRATCH/ext"
 * Wymaga Chromium z Playwright (~/.cache/ms-playwright/chromium-NNNN); Chrome stabilny (137+) ignoruje --load-extension.
 *
 * Przebiegi (D-16, D-26; C — tryb ADV v0.6.0; D — v1.1.0 zasoby/cache/ciasteczka/„bez JS”;
 *  E — v1.2.0 HAR 1.2, cache przez webRequest, Prywatność / RODO, zasoby przed zgodą, IA-04/PF-01;
 *  F — v1.3.0 ocena banera, test zgód przed / po odrzuceniu / po akceptacji, raport RODO i migawki;
 *  G — v1.4.0 SERP, TF-IDF vs konkurencja, encje, FOG, „jak Googlebot” przez DNR, T3, CrUX Vis):
 *  A) rozpakowany ZIP bez zmian — uprawnienia, menu, panel, opcje, baner „Kliknij ikonę”;
 *  B) KOPIA ZIP-a z jedną zmianą w manifest.json: host_permissions ["http://127.0.0.1/*"].
 *     Headless nie umie dać grantu activeTab (klik ikony) ani zatwierdzić okna zgody, a bez
 *     dostępu do hosta rozszerzenie nie może wstrzyknąć skryptów. Z tą zmianą panel sam
 *     wstrzykuje content scripty przez chrome.scripting (prawdziwa ścieżka produkcyjna),
 *     analizuje stronę, podświetla, eksportuje. Paczka wydawnicza tego wpisu NIE ma.
 */
const { chromium } = require('playwright-core');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const EXT = process.argv[2];
const PROJECT = process.argv[3] || path.join(__dirname, '..');
const exe = process.env.CHROMIUM_PATH || (() => { const base = path.join(process.env.HOME, '.cache/ms-playwright'); const dir = fs.readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().pop(); return path.join(base, dir, 'chrome-linux64/chrome'); })();
const VERSION = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8')).version;
const results = [];
const ok = (cond, label, extra) => { results.push([!!cond, label]); console.log(`${cond ? '✅' : '❌'} ${label}${extra ? ' — ' + extra : ''}`); };

const PICKER_PAGE = `<!doctype html><html lang="pl"><head><title>Picker</title></head><body>
<main><h1 id="h1" style="margin:40px">Buty do biegania</h1><p class="lead" style="margin:40px">Najlepsze <b id="b">buty</b> na asfalt.</p>
<shadow-host id="sh"></shadow-host></main>
<script>document.getElementById('sh').attachShadow({mode:'open'}).innerHTML='<p class="inner" style="margin:40px;padding:10px">W cieniu</p>';
document.addEventListener('click', () => { window.__pageClicks = (window.__pageClicks||0)+1; }, true);</script></body></html>`;
const FIXTURES = path.join(PROJECT, 'tests/fixtures/onpage');
// PNG 2×1 px (og:image fixture'a problems.html).
const OG_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DwnwEIwAAAf+UH+bhm0O0AAAAASUVORK5CYII=', 'base64');

const zlib = require('zlib');
const { startAjaxServer } = require(path.join(__dirname, '..', 'tests', 'server', 'ajaxServer.js'));
const AJAX_EXPECTED = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'tests', 'fixtures', 'ajax', 'expected.json'), 'utf8'));
const SSR_FIX = path.join(PROJECT, 'tests/fixtures/ssr');
let abCount = 0;
const SW_PAGE = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Strona z Service Workerem</title></head><body><main><h1>Service Worker</h1><p>Strona kontrolowana przez Service Workera, który może podawać HTML z cache.</p></main>
<script>navigator.serviceWorker.register('/ssr/sw.js').then(() => navigator.serviceWorker.ready).then(() => { window.__ionFixtureDone = !!navigator.serviceWorker.controller; });</script></body></html>`;
const CHALLENGE = '<!doctype html><html><head><title>Just a moment...</title></head><body><p>Checking your browser</p></body></html>';
const requests = [];
const requestLog = []; // {url, host, cookie} — do sprawdzenia, kto i z czym pytał (S3)
const S3_TARGET = (port) => `<!doctype html><html lang="pl"><head><title>Nowy cel przekierowania</title>
<meta name="description" content="Strona testowa S3: noindex w nagłówku, meta refresh, przekierowanie JS, canonical w innej domenie.">
<meta http-equiv="refresh" content="600; url=/buty/asfalt/"><link rel="canonical" href="http://localhost:${port}/kanon"></head>
<body><main><h1>Cel</h1><p>Treść docelowa strony testowej.</p><a href="/prywatne/x">prywatne</a></main>
<script>if (location.search.includes('go')) { window.location.href = '/buty/asfalt/'; }</script></body></html>`;
// S9: strona z dużym tekstem (LCP), przesunięciem układu po 300 ms (CLS),
// arkuszem blokującym render i zasobem z innego hosta (localhost ≠ 127.0.0.1,
// bez Timing-Allow-Origin → rozmiar nieznany). Własny PerformanceObserver
// strony daje wartości odniesienia (kryterium ±10%, 02-ROADMAP).
const S9_PERF = (port) => `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>S9 wydajność</title>
<link rel="stylesheet" href="/s9/blocking.css"></head><body style="margin:0">
<main id="main"><p id="lcp" style="font-size:44px;line-height:1.2;margin:20px;max-width:900px">Buty do biegania po asfalcie i w terenie — duży akapit, który jest największym elementem treści w widoku tej strony testowej.</p>
<p id="after">Treść pod spodem.</p><img src="http://localhost:${port}/s9/img.png" width="2" height="1" alt="x"></main>
<script>window.__lcp = 0; window.__cls = 0;
new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
setTimeout(() => { const d = document.createElement('div'); d.id = 'shifter'; d.style.height = '220px'; d.textContent = 'Baner wstawiony po załadowaniu'; document.body.insertBefore(d, document.body.firstChild); window.__shifted = true; }, 300);</script></body></html>`;
const S9_LINKS = (port) => `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>S9 linki</title></head><body><main>
<a href="/s9/ok">OK</a> <a href="/s9/brak">Zepsuty</a> <a href="/s9/head405">HEAD 405</a> <a href="/s9/stary">Stary</a> <a href="/s9/brak#x">Zepsuty 2</a>
<a href="http://localhost:${port}/s9/ok">Inny host</a> <img src="/s9/img.png" alt="Obraz" width="2" height="1"></main></body></html>`;
const S10_PAGE = (port) => `<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>S10 — Buty Turbo do biegania po asfalcie i w terenie</title><meta name="description" content="Strona testowa S10: audyt on-page, raport do druku, narzędzia, hreflang z linkami zwrotnymi i walidacja wyników rozszerzonych.">
<link rel="stylesheet" href="/s10/style.css"><link rel="alternate" hreflang="pl" href="http://127.0.0.1:${port}/s10/page">
<link rel="alternate" hreflang="de" href="http://127.0.0.1:${port}/s10/de"><link rel="alternate" hreflang="en-UK" href="http://localhost:${port}/s10/en">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Turbo","offers":{"@type":"Offer","price":"399","priceCurrency":"PLN"},"kolorek":"zielony"}</script></head>
<body><header><nav><a href="/s9/ok">Start</a></nav></header><main><h1 style="font-size:30px">Buty Turbo</h1><p>${'Długi opis butów do biegania z bardzo-długim-adresem-https://przyklad.pl/' + 'a'.repeat(160) + ' '.repeat(1)}</p>
<table><tr><th>Rozmiar</th><th>Cena</th></tr><tr><td>42</td><td>399 zł</td></tr></table><font>stary znacznik</font><button></button></main></body></html>`;
// Strona o zadanej liczbie elementów: sekcje z nagłówkiem, akapitem, linkami i obrazem (~10 węzłów na blok).
const BIG_PAGE = (nodes) => {
  const blocks = Math.max(1, Math.round(nodes / 10));
  let body = '';
  for (let i = 0; i < blocks; i++) body += `<section><h${2 + (i % 4)}>Sekcja ${i}</h${2 + (i % 4)}><p>Akapit numer ${i} z <a href="/p/${i % 500}">linkiem ${i}</a> i <strong>wyróżnieniem</strong>.</p><ul><li><a href="/k/${i % 97}">kat</a></li></ul><img src="/img/a.jpg" alt=""></section>`;
  return `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Duża strona ${nodes}</title><meta name="description" content="Strona testowa wydajności"></head><body><main><h1>Duża strona</h1>${body}</main></body></html>`;
};
const urlset = (port, paths) => `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map((p) => `<url><loc>http://127.0.0.1:${port}${p}</loc><lastmod>2026-12-01</lastmod></url>`).join('')}</urlset>`;
function startServer() {
  const server = http.createServer((req, res) => {
    requests.push(req.url);
    requestLog.push({ url: req.url, host: req.headers.host, cookie: req.headers.cookie || '', method: req.method });
    const port = server.address().port;
    res.setHeader('content-type', 'text/html; charset=utf-8');
    // ---- S5/S6: fixture'y SSR/CSR (JS wykonuje prawdziwy Blink) ----
    // Tylko obrazy fixture'ów SSR (fixture'y S1 celowo mają obrazy 404).
    if (['/img/a.jpg', '/img/but.jpg', '/img/kurtka.jpg'].includes(req.url)) { res.setHeader('content-type', 'image/png'); return res.end(OG_PNG); }
    if (req.url.startsWith('/ssr/')) {
      const name = req.url.slice(5).split('?')[0];
      if (name === 'sw.js') { res.setHeader('content-type', 'text/javascript'); return res.end("self.addEventListener('install', () => self.skipWaiting()); self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim())); self.addEventListener('fetch', () => {});"); }
      if (name === 'sw-page') return res.end(SW_PAGE);
      // Nawigacja dostaje stronę, ponowne pobranie (fetch) — stronę-wyzwanie WAF.
      if (name === 'challenge') {
        if (req.headers['sec-fetch-dest'] !== 'document') { res.statusCode = 503; res.setHeader('cf-mitigated', 'challenge'); return res.end(CHALLENGE); }
        return res.end(fs.readFileSync(path.join(SSR_FIX, 'pure-ssr.html')));
      }
      if (name === 'ab-random') { abCount++; const html = fs.readFileSync(path.join(SSR_FIX, 'ab-random.html'), 'utf8'); return res.end(abCount % 2 ? html : html.replace('Wariant A:', 'Wariant B:')); }
      const file = path.join(SSR_FIX, `${name}.html`);
      if (/^[a-z-]+$/.test(name) && fs.existsSync(file)) return res.end(fs.readFileSync(file));
    }
    // ---- v1.0.0: duża strona (kryterium wydajności 02-ROADMAP: ≤ 1,5 s / 3k, ≤ 4 s / 30k węzłów) ----
    if (/^\/big\/\d+$/.test(req.url)) return res.end(BIG_PAGE(Number(req.url.slice(5))));
    // ---- S9 (v0.4.0): wydajność, statusy linków, lista URL ----
    if (req.url.startsWith('/s9/')) {
      const r9 = req.url.split('?')[0];
      if (r9 === '/s9/perf') return res.end(S9_PERF(port));
      if (r9 === '/s9/blocking.css') { res.setHeader('content-type', 'text/css'); return setTimeout(() => res.end('body{font-family:sans-serif}'), 80); }
      if (r9 === '/s9/links') return res.end(S9_LINKS(port));
      if (r9 === '/s9/ok') return res.end('<!doctype html><title>S9 OK</title><h1>OK</h1>');
      if (r9 === '/s9/brak') { res.statusCode = 404; return res.end('<!doctype html><title>404</title>'); }
      if (r9 === '/s9/head405') { if (req.method === 'HEAD') { res.statusCode = 405; return res.end(); } return res.end('<!doctype html><title>GET działa</title>'); }
      if (r9 === '/s9/stary') { res.statusCode = 301; res.setHeader('location', '/s9/ok'); return res.end(); }
      if (r9 === '/s9/noindex') { res.setHeader('x-robots-tag', 'noindex'); return res.end('<!doctype html><title>Noindex</title><link rel="canonical" href="/s9/ok"><h1>N</h1>'); }
      if (r9 === '/s9/img.png') { res.setHeader('content-type', 'image/png'); return res.end(OG_PNG); }
    }
    // ---- S12 (v0.6.0): walidacja danych strukturalnych — JSON-LD @graph z @id, RDFa (prefix), Microdata, FAQ niewidoczne ----
    if (req.url.split('?')[0] === '/s12/page') { res.setHeader('content-type', 'text/html; charset=utf-8'); return res.end(S12_PAGE); }
    // ---- S10 (v0.5.0): audyt, raport, narzędzia, hreflang, wyniki rozszerzone ----
    if (req.url.startsWith('/s10/')) {
      const r10 = req.url.split('?')[0];
      if (r10 === '/s10/page') return res.end(S10_PAGE(port));
      if (r10 === '/s10/de') return res.end(`<!doctype html><html lang="de"><head><title>DE</title><link rel="alternate" hreflang="pl" href="http://127.0.0.1:${port}/s10/page"></head><body><h1>DE</h1></body></html>`);
      if (r10 === '/s10/style.css') { res.setHeader('content-type', 'text/css'); return res.end('h1{color:rgb(200, 0, 0)} body{margin:40px}'); }
    }
    // ---- S3: przekierowania, nagłówki, robots.txt, sitemap, llms.txt ----
    if (req.url === '/stary') { res.statusCode = 301; res.setHeader('location', '/buty/asfalt/'); return res.end(); }
    if (req.url === '/tymczasowy') { res.statusCode = 302; res.setHeader('location', '/nowy-cel'); return res.end(); }
    if (req.url.startsWith('/nowy-cel')) {
      res.setHeader('x-robots-tag', 'noindex, max-snippet:30');
      res.setHeader('set-cookie', 'sesja=tajna; Path=/');
      res.setHeader('link', `<http://localhost:${port}/kanon>; rel="canonical"`);
      return res.end(S3_TARGET(port));
    }
    // ---- S4: treść ----
    if (req.url === '/poradnik') return res.end(fs.readFileSync(path.join(PROJECT, 'tests/fixtures/content/article.html')));
    if (req.url === '/spa') return res.end('<!doctype html><html><head><title>SPA zmienia adres</title></head><body><h1>SPA</h1><script>history.replaceState(null, "", "/stary");</script></body></html>');
    if (req.url === '/csp') { res.setHeader('content-security-policy', "default-src 'self'; connect-src 'none'"); return res.end('<!doctype html><html><head><title>CSP connect-src none</title></head><body><h1>CSP</h1></body></html>'); }
    if (req.url === '/robots.txt') { res.setHeader('content-type', 'text/plain'); return res.end(`User-agent: *\nDisallow: /prywatne\n\nUser-agent: GPTBot\nDisallow: /\n\nSitemap: http://127.0.0.1:${port}/sitemap.xml\n`); }
    if (req.url === '/llms.txt') { res.setHeader('content-type', 'text/plain; charset=utf-8'); return res.end('# Serwer testowy\n\n- [Buty](/buty/asfalt/)\n'); }
    if (req.url === '/sitemap.xml') { res.setHeader('content-type', 'application/xml'); return res.end(`<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>http://127.0.0.1:${port}/sitemap-strony.xml.gz</loc></sitemap></sitemapindex>`); }
    if (req.url === '/sitemap-strony.xml.gz') { res.setHeader('content-type', 'application/gzip'); return res.end(zlib.gzipSync(urlset(port, ['/buty/asfalt/', '/nowy-cel']))); }
    if (req.url.startsWith('/buty/asfalt/')) return res.end(fs.readFileSync(path.join(FIXTURES, 'basic.html')));
    if (req.url.startsWith('/problemy')) return res.end(fs.readFileSync(path.join(FIXTURES, 'problems.html')));
    if (req.url.startsWith('/duplikaty')) return res.end(fs.readFileSync(path.join(FIXTURES, 'duplicates.html')));
    if (req.url === '/og.png') { res.setHeader('content-type', 'image/png'); return res.end(OG_PNG); }
    if (/\.js$/.test(req.url)) { res.setHeader('content-type', 'text/javascript'); return res.end('/* fixture */'); }
    if (/\.(png|jpg|webp|svg|css)$/.test(req.url)) { res.statusCode = 404; return res.end(); }
    res.end(PICKER_PAGE);
  }).listen(0);
  return server;
}

async function launch(extDir) {
  const userDataDir = fs.mkdtempSync(path.join(path.dirname(extDir), 'profile-'));
  const ctx = await chromium.launchPersistentContext(userDataDir, {
    executablePath: exe,
    headless: true,
    acceptDownloads: true,
    args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
  });
  let sw = ctx.serviceWorkers()[0];
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  return { ctx, sw, extId: new URL(sw.url()).host };
}

function trackErrors(errors, p, name) {
  p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${name}: ${m.type()}: ${m.text()}`); });
  p.on('pageerror', (e) => errors.push(`${name}: pageerror: ${e.message}`));
}

// v1.0.1: widok przez nawigację, która jest widoczna — lewy pasek pełnej karty,
// podzakładka grupy albo mega menu (☰ Narzędzia → kafel); v1.2.0: bez dawnych zakładek (D-122).
async function openView(panel, view) {
  const vis = (sel) => panel.isVisible(sel).catch(() => false);
  if (await vis(`#nav-side [data-side="${view}"]`)) return panel.click(`#nav-side [data-side="${view}"]`);
  if (await vis(`#subtab-${view}`)) return panel.click(`#subtab-${view}`);
  await panel.click('#btn-launcher');
  const tile = `#launcher .ion-tiles:not(.compact) [data-tile="${view}"]`;
  // Wąski panel (< 320 px): grupy jako akordeon — rozwiń grupę kafla kliknięciem w nagłówek.
  const closed = await panel.evaluate((sel) => { const d = document.querySelector(sel).closest('details'); return !!d && !d.open; }, tile);
  if (closed) await panel.evaluate((sel) => document.querySelector(sel).closest('details').querySelector('summary').click(), tile);
  await panel.click(tile);
  return null;
}

async function activeTab(sw) {
  return sw.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true })).map((t) => ({ id: t.id, url: t.url || null, windowId: t.windowId }))[0]);
}

// ---------------- A: paczka bez zmian ----------------
async function partA(port) {
  console.log('\n— A: rozpakowany ZIP bez zmian —');
  const { ctx, sw, extId } = await launch(EXT);
  try {
    ok(sw.url().endsWith('/background/background.js'), 'service worker wystartował', sw.url());
    const swInfo = await sw.evaluate(async () => ({
      version: chrome.runtime.getManifest().version,
      ns: typeof self.IonSEO === 'object' && !!self.IonSEO.ContextMenu,
      perms: (await chrome.permissions.getAll()),
      behavior: chrome.sidePanel && (await chrome.sidePanel.getPanelBehavior()),
    }));
    ok(swInfo.version === VERSION, `manifest ${VERSION} załadowany`);
    ok(swInfo.ns, 'SW: importScripts → IonSEO + ContextMenu');
    ok(JSON.stringify(swInfo.perms.permissions.sort()) === JSON.stringify(['activeTab', 'contextMenus', 'downloads', 'scripting', 'sidePanel', 'storage']), 'uprawnienia w Chrome = dokładnie 6 z manifestu', swInfo.perms.permissions.join(','));
    ok(swInfo.perms.origins.length === 0, 'brak przyznanych hostów po instalacji');
    const advA = await sw.evaluate(async () => ({ api: typeof chrome.webRequest, has: await chrome.permissions.contains({ permissions: ['webRequest'] }), optional: chrome.runtime.getManifest().optional_permissions, attached: self.IonSEO.Advanced.isAttached() }));
    ok(advA.api === 'undefined' && !advA.has && JSON.stringify(advA.optional) === '["webRequest","cookies","browsingData","declarativeNetRequestWithHostAccess"]' && !advA.attached, 'v0.6.0/v1.1.0: webRequest, cookies, browsingData, DNR tylko opcjonalne — po instalacji brak API webRequest i listenerów', JSON.stringify(advA));
    const optA = await sw.evaluate(async () => ({ cookies: typeof chrome.cookies, bd: typeof chrome.browsingData, dnr: typeof chrome.declarativeNetRequest, has: await chrome.permissions.contains({ permissions: ['cookies'] }) || await chrome.permissions.contains({ permissions: ['browsingData'] }) || await chrome.permissions.contains({ permissions: ['declarativeNetRequestWithHostAccess'] }) }));
    ok(optA.cookies === 'undefined' && optA.bd === 'undefined' && optA.dnr === 'undefined' && !optA.has, 'v1.1.0: bez zgody brak chrome.cookies, chrome.browsingData, chrome.declarativeNetRequest', JSON.stringify(optA));
    ok(swInfo.behavior && swInfo.behavior.openPanelOnActionClick === false, 'sidePanel: openPanelOnActionClick=false');
    const menu = await sw.evaluate(async () => {
      await new Promise((r) => setTimeout(r, 300));
      const upd = (id) => new Promise((res) => chrome.contextMenus.update(id, {}, () => res(chrome.runtime.lastError ? chrome.runtime.lastError.message : 'ok')));
      const ids = ['ion-seo-root', ...self.IonSEO.ContextMenu.MENU.map((m) => m.id)];
      const before = await Promise.all(ids.map(upd));
      await self.IonSEO.ContextMenu.registerMenus();
      await self.IonSEO.ContextMenu.registerMenus();
      const errors = [];
      await new Promise((res) => chrome.contextMenus.create({ id: 'ion-seo-pick', title: 'x', contexts: ['page'] }, () => { errors.push(chrome.runtime.lastError && chrome.runtime.lastError.message); res(); }));
      const after = await Promise.all(ids.map(upd));
      return { count: ids.length, before, after, dupErr: errors[0] };
    });
    ok(menu.count === 13 && menu.before.every((x) => x === 'ok'), 'menu PPM: korzeń + 9 pozycji + 3 separatory (v1.0.1) zarejestrowane po instalacji', `${menu.count}`);
    ok(menu.after.every((x) => x === 'ok'), 'menu PPM: 2× ponowna rejestracja (removeAll→create) bez błędów');
    ok(/duplicate/i.test(menu.dupErr || ''), 'menu PPM: duplikat id odrzucony przez Chrome (pozycja istnieje raz)', menu.dupErr);

    const target = await ctx.newPage();
    await target.goto(`http://127.0.0.1:${port}/`);
    await target.bringToFront();
    const tabInfo = await activeTab(sw);
    ok(typeof tabInfo.id === 'number' && tabInfo.url === null, 'Chrome ukrywa URL karty bez zgody/gestu (brak uprawnienia tabs)', JSON.stringify(tabInfo));
    const errors = [];
    const panel = await ctx.newPage();
    trackErrors(errors, panel, 'panel');
    await panel.setViewportSize({ width: 400, height: 800 });
    await panel.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tabInfo.id}`);
    await panel.waitForSelector('#btn-privacy-accept', { timeout: 5000 });
    ok(true, 'panel: bramka prywatności przy pierwszym uruchomieniu');
    await panel.click('#btn-privacy-accept');
    await panel.waitForSelector('#access-banner .ion-banner', { timeout: 5000 });
    const bannerText = await panel.textContent('#access-banner');
    ok(/Kliknij ikonę Ion SEO/.test(bannerText), 'panel: karta bez zgody i bez gestu → baner „Kliknij ikonę” (Q1)', bannerText.trim().slice(0, 70));
    ok(await panel.isVisible('.ion-fullscreen-btn'), 'panel (400 px): przycisk ⤢ widoczny');
    const footer = await panel.$$eval('.ion-footer a', (as) => as.map((a) => a.textContent + '|' + a.href));
    ok(footer.length === 3 && footer[0].includes('buymeacoffee.com/m.slawinski') && footer[1].includes('utm_source=ion-seo'), 'panel: stopka z linkami', footer.join(' ; '));
    ok(await panel.evaluate(() => document.body.classList.contains('ion-no-access') && !document.getElementById('headings-results').offsetParent && document.querySelectorAll('#access-banner .ion-gate button').length === 0), 'panel bez dostępu: jedna zaślepka (ON-01), bez wyników z powietrza i bez nawigacji');

    const full = await ctx.newPage();
    trackErrors(errors, full, 'full');
    await full.setViewportSize({ width: 1200, height: 800 });
    await full.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tabInfo.id}`);
    await full.waitForSelector('#access-banner .ion-banner');
    ok(await full.evaluate(() => document.body.classList.contains('ion-tab-mode') && !document.querySelector('.ion-fullscreen-btn')), 'pełna karta: tryb ion-tab-mode bez ⤢');

    // v0.1.4 (kryterium 02-ROADMAP): PPM „N-gramy z zaznaczenia” na domenie BEZ zgody — z info.selectionText.
    const side = await ctx.newPage();
    trackErrors(errors, side, 'panel-ngram');
    await side.goto(`chrome-extension://${extId}/popup/popup.html`);
    await side.waitForFunction(() => window.IonPanel && window.IonPanel.ready);
    await side.evaluate(() => window.IonPanel.ready);
    await sw.evaluate(async (t) => { await self.IonSEO.ContextMenu.handleClick({ menuItemId: 'ion-seo-ngrams-selection', frameId: 0, pageUrl: `http://127.0.0.1:${t.port}/`, selectionText: 'Buty do biegania są lekkie. Buty do biegania Nike.' }, { id: t.id, windowId: t.windowId }); }, { id: tabInfo.id, windowId: tabInfo.windowId, port });
    await side.waitForFunction(() => document.querySelector('#selection-ngrams tbody tr'), null, { timeout: 8000 }).catch(() => null);
    const ng = await side.evaluate(() => ({ access: window.IonPanel.state.access, fromMenu: window.IonPanel.state.selection && window.IonPanel.state.selection.fromMenu, rows: [...document.querySelectorAll('#selection-ngrams tbody tr')].map((r) => r.firstChild.textContent) }));
    ok(ng.access !== 'granted' && ng.access !== 'temporary' && ng.fromMenu && ng.rows.includes('buty') && ng.rows.includes('biegania'), 'A: PPM „N-gramy z zaznaczenia” bez dostępu do strony (info.selectionText) → n-gramy w panelu', JSON.stringify(ng));
    await side.close();

    const opts = await ctx.newPage();
    trackErrors(errors, opts, 'options');
    await opts.goto(`chrome-extension://${extId}/options/options.html`);
    await opts.waitForSelector('#domains-list .ion-empty-state');
    ok((await opts.textContent('.ion-header h1')) === 'Ion SEO — Ustawienia', 'opcje: ładują się, pusta whitelist');
    await opts.fill('#new-domain-input', '*.com');
    await opts.click('#btn-add-domain');
    ok((await opts.textContent('#add-domain-error')).includes('Nieprawidłowa'), 'opcje: wildcard odrzucony');
    await opts.selectOption('#lang-select', 'en');
    await opts.waitForFunction(() => document.querySelector('.ion-header h1').textContent === 'Ion SEO — Settings');
    ok(true, 'opcje: zmiana języka na EN');
    const st = await sw.evaluate(async () => { await new Promise((r) => setTimeout(r, 300)); return (await chrome.storage.local.get('ionseo_settings')).ionseo_settings; });
    ok(st && st.lang === 'en', 'ustawienie języka zapisane (SW widzi)');
    await opts.selectOption('#lang-select', 'pl');
    ok(errors.length === 0, 'A: brak błędów/ostrzeżeń konsoli w panelu, pełnej karcie i opcjach', errors.join(' | '));
  } finally {
    await ctx.close();
  }
}

// ---------------- B: kopia z host_permissions 127.0.0.1 ----------------
function makeTestCopy() {
  const dir = path.join(path.dirname(EXT), `${path.basename(EXT)}-host127`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync(EXT, dir, { recursive: true });
  const mf = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  mf.host_permissions = ['http://127.0.0.1/*'];
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(mf, null, 2));
  return dir;
}

// Stan nakładki czytany z tego samego świata ISOLATED co content script.
async function overlayState(sw, tabId) {
  const [r] = await sw.evaluate((id) => chrome.scripting.executeScript({ target: { tabId: id }, func: () => (self.IonSEO && self.IonSEO.Highlighter ? self.IonSEO.Highlighter.state() : null) }), tabId);
  return r.result;
}

// v1.0.0 (przegląd wydajności): analiza dużych stron w prawdziwym Blinku — czas od
// załadowania panelu do gotowej analizy, liczba węzłów, płynność przełączenia na Linki.
async function verifyBigPages(ctx, sw, port, extId, errors) {
  for (const [nodes, limitMs] of [[3000, 1500], [30000, 4000]]) {
    const page = await ctx.newPage();
    await page.goto(`http://127.0.0.1:${port}/big/${nodes}`);
    await page.bringToFront();
    const tab = await activeTab(sw);
    const panel = await ctx.newPage();
    trackErrors(errors, panel, `panel-big-${nodes}`);
    await panel.setViewportSize({ width: 420, height: 900 });
    await panel.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tab.id}`);
    // Pierwsza analiza startuje sama po otwarciu panelu — czekamy na nią, potem mierzymy ponowną.
    await panel.waitForFunction(() => window.IonPanel && window.IonPanel.state.analysis, null, { timeout: 20000 });
    const t0 = Date.now();
    await panel.evaluate(() => { window.IonPanel.state.analysis = null; document.getElementById('btn-analyze').click(); });
    await panel.waitForFunction(() => window.IonPanel.state.analysis, null, { timeout: 20000 });
    const ms = Date.now() - t0;
    const info = await panel.evaluate(() => ({ dom: window.IonPanel.state.analysis.scan.domNodes, links: window.IonPanel.state.analysis.links.summary.total }));
    const t1 = Date.now();
    await openView(panel, 'links');
    await panel.waitForFunction(() => document.querySelectorAll('#view-links table tbody tr').length > 0, null, { timeout: 8000 });
    const linksMs = Date.now() - t1;
    const rows = await panel.evaluate(() => document.querySelectorAll('#view-links table tbody tr').length);
    ok(info.dom >= nodes * 0.9 && ms <= limitMs, `v1.0: analiza strony ${nodes} węzłów ≤ ${limitMs} ms (Blink)`, `${ms} ms, DOM ${info.dom}, linki ${info.links}`);
    ok(rows <= 100 && linksMs < 2000, `v1.0: zakładka Linki przy ${nodes} węzłach — tabela stronicowana (≤ 100 wierszy), render < 2 s`, `${rows} wierszy, ${linksMs} ms`);
    await panel.close();
    await page.close();
  }
}

async function partB(port) {
  console.log('\n— B: kopia ZIP-a z host_permissions 127.0.0.1 (wstrzyknięcie przez rozszerzenie) —');
  const { ctx, sw, extId } = await launch(makeTestCopy());
  const errors = [];
  try {
    await sw.evaluate(() => chrome.storage.local.set({ ionseo_privacy_accepted: true }));
    const target = await ctx.newPage();
    const pageErrors = [];
    target.on('pageerror', (e) => pageErrors.push(e.message));
    await target.setViewportSize({ width: 1000, height: 900 });
    await target.goto(`http://127.0.0.1:${port}/buty/asfalt/`);
    await target.bringToFront();
    const tab = await activeTab(sw);
    const panel = await ctx.newPage();
    trackErrors(errors, panel, 'panel-B');
    await panel.setViewportSize({ width: 420, height: 900 });
    await panel.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tab.id}`);
    await panel.waitForFunction(() => window.IonPanel && window.IonPanel.state.analysis, null, { timeout: 8000 });
    ok(true, 'B: panel wstrzyknął content scripty przez chrome.scripting i przeanalizował stronę');
    const isolated = await target.evaluate(() => typeof window.IonSEO);
    ok(isolated === 'undefined', 'B: świat MAIN strony nie widzi IonSEO (content script w ISOLATED)');
    const sum = await panel.$$eval('#overview-summary dd', (dd) => dd.map((d) => d.textContent));
    const sumLabels = await panel.$$eval('#overview-summary dt', (dt) => dt.map((d) => d.textContent));
    const sumTitle = sum[sumLabels.indexOf('Title')];
    ok(sumTitle.startsWith('Buty do biegania po asfalcie – sklep Biegacz.pl') && /47 znaków · \d+ px \/ 580 px/.test(sumTitle), 'Przegląd: title z długością w znakach i px', sumTitle.slice(-40));
    ok(sum[sumLabels.indexOf('Indeksowalność (Googlebot)')].startsWith('nieindeksowalna (częściowo)') && sum[sumLabels.indexOf('Status HTTP')] === '— (nie pobrano)', 'Przegląd: werdykt częściowy (canonical na biegacz.pl), status HTTP niepobrany bez kliknięcia');
    ok(sum[sumLabels.indexOf('CMS / framework')].includes('WordPress'), 'Przegląd: wykryty WordPress');
    ok((await panel.textContent('#serp-preview .ion-serp-url')) === '127.0.0.1 › buty › asfalt', 'Przegląd: podgląd SERP');
    const findings = await panel.$$eval('#overview-findings li', (li) => li.map((x) => x.textContent));
    ok(findings.some((f) => f.includes('Canonical wskazuje inny adres')) && findings.some((f) => f.includes('nie wczytały: 3')), 'Przegląd: canonical na biegacz.pl ≠ 127.0.0.1 i 3 obrazy 404 (serwer testowy) wykryte', findings.join(' | '));

    await openView(panel, 'headings');
    const tags = await panel.$$eval('#headings-tree .ion-htag', (t) => t.map((x) => x.textContent));
    ok(tags.join(',') === 'H1,H2,H3,H2', 'Nagłówki: drzewo H1,H2,H3,H2', tags.join(','));
    await panel.click('#btn-headings-highlight');
    await panel.waitForFunction(() => document.getElementById('btn-headings-highlight').getAttribute('aria-pressed') === 'true');
    const st = await overlayState(sw, tab.id);
    ok(st && st.hostConnected && st.counts.headings === 4 && st.visible >= 1, 'Blink: nakładka pokazuje 4 boksy nagłówków', JSON.stringify(st));
    const host = await target.evaluate(() => { const h = document.querySelector('ion-seo-overlay'); const cs = h && getComputedStyle(h); return h && { closed: h.shadowRoot === null, pe: cs.pointerEvents, pos: cs.position, z: cs.zIndex }; });
    ok(host && host.closed && host.pe === 'none' && host.pos === 'fixed', 'Blink: host <ion-seo-overlay> z zamkniętym shadow root, fixed, pointer-events:none', JSON.stringify(host));
    // Klik w etykietę „H2” nad drugim nagłówkiem (etykieta: 15 px nad boksem).
    await target.bringToFront();
    const h2 = await target.$('h2');
    const b = await h2.boundingBox();
    const clicksBefore = await target.evaluate(() => window.__clicks || 0);
    await target.evaluate(() => document.addEventListener('click', () => { window.__clicks = (window.__clicks || 0) + 1; }));
    await target.mouse.click(b.x + 6, b.y - 8);
    await panel.waitForFunction(() => document.querySelector('#headings-tree .ion-hrow.ion-flash'), null, { timeout: 4000 }).catch(() => null);
    const flashed = await panel.evaluate(() => { const r = document.querySelector('#headings-tree .ion-hrow.ion-flash'); return r && r.querySelector('.ion-htext').textContent; });
    ok(flashed === 'Jak wybrać buty?', 'Blink: klik w etykietę H2 na stronie → mignięcie wiersza w panelu', String(flashed));
    ok((await target.evaluate(() => window.__clicks || 0)) === clicksBefore, 'Blink: klik w etykietę nie dociera do listenerów strony');
    // Klik w wiersz panelu → przewinięcie strony (przewiń najpierw na dół).
    await target.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await panel.click('#headings-tree .ion-hrow.lvl1 > .ion-hline');
    await target.waitForFunction(() => { const r = document.querySelector('h1').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }, null, { timeout: 3000 }).catch(() => null);
    ok(await target.evaluate(() => { const r = document.querySelector('h1').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), 'Blink: klik w wiersz H1 → strona przewinięta do nagłówka');
    await panel.click('#btn-headings-highlight');
    await panel.waitForFunction(() => document.getElementById('btn-headings-highlight').getAttribute('aria-pressed') === 'false');
    const st2 = await overlayState(sw, tab.id);
    ok(st2 && !st2.counts.headings, 'Blink: wyłączenie podświetlenia usuwa boksy');

    // Picker przez rozszerzenie (zakładka Element) na stronie z Shadow DOM.
    await target.goto(`http://127.0.0.1:${port}/picker`);
    await panel.waitForFunction(() => window.IonPanel.state.analysis && window.IonPanel.state.analysis.meta.title.text === 'Picker', null, { timeout: 8000 });
    ok(true, 'B: po nawigacji karty panel (przypięty ?tabId=) analizuje nową stronę');
    await openView(panel, 'element');
    await panel.click('#btn-pick');
    await target.bringToFront();
    const h1 = await (await target.$('#h1')).boundingBox();
    await target.mouse.move(h1.x + 20, h1.y + 10);
    await target.mouse.click(h1.x + 20, h1.y + 10);
    await panel.waitForFunction(() => document.getElementById('el-selector').textContent === '#h1', null, { timeout: 4000 }).catch(() => null);
    ok((await panel.textContent('#el-selector')) === '#h1' && (await panel.textContent('#el-xpath')) === '//*[@id="h1"]', 'Blink: picker przez rozszerzenie → selektor CSS i XPath w panelu');
    ok((await target.evaluate(() => window.__pageClicks || 0)) === 0, 'Blink: klik pickera nie dotarł do listenera strony (capture)');
    const seoRow = await panel.$$eval('#el-seo dd', (dd) => dd.map((d) => d.textContent));
    ok(seoRow[0] === 'tak' && seoRow[1] === 'H1', 'Blink: karta elementu — widoczny, poziom H1', seoRow.join(' | '));
    await panel.click('#btn-pick');
    await target.bringToFront();
    const inner = await (await target.evaluateHandle(() => document.getElementById('sh').shadowRoot.querySelector('.inner'))).asElement().boundingBox();
    await target.mouse.move(inner.x + 15, inner.y + 8);
    await target.mouse.click(inner.x + 15, inner.y + 8);
    await panel.waitForFunction(() => document.getElementById('el-selector').textContent.includes(' >>> '), null, { timeout: 4000 }).catch(() => null);
    ok((await panel.textContent('#el-selector')).includes(' >>> '), 'Blink: element w otwartym Shadow DOM → „host >>> element”');
    await panel.click('#btn-pick');
    await target.bringToFront();
    await target.keyboard.press('Escape');
    await panel.waitForFunction(() => document.getElementById('pick-status').textContent.includes('Anulowano'), null, { timeout: 4000 }).catch(() => null);
    ok((await panel.textContent('#pick-status')).includes('Anulowano'), 'Blink: Esc anuluje picker');

    // PPM „Analizuj stronę”: routing w SW (handleClick) → panel bez ?tabId= wykonuje akcję.
    await target.goto(`http://127.0.0.1:${port}/problemy`);
    const side = await ctx.newPage();
    trackErrors(errors, side, 'panel-menu');
    await side.goto(`chrome-extension://${extId}/popup/popup.html`);
    await side.waitForFunction(() => window.IonPanel && window.IonPanel.ready);
    await side.evaluate(() => window.IonPanel.ready);
    await sw.evaluate(async (t) => { await self.IonSEO.ContextMenu.handleClick({ menuItemId: 'ion-seo-analyze-page', frameId: 0, pageUrl: t.url }, { id: t.id, windowId: t.windowId, url: t.url }); }, { id: tab.id, windowId: tab.windowId, url: `http://127.0.0.1:${port}/problemy` });
    await side.waitForFunction(() => window.IonPanel.state.analysis && window.IonPanel.state.analysis.meta.title.text === 'Za krótki', null, { timeout: 8000 }).catch(() => null);
    const menuRun = await side.evaluate(() => ({ log: window.IonPanel.menuLog.length, view: window.IonPanel.state.view, h1: (document.getElementById('overview-findings').textContent || '').includes('Brak nagłówka H1') }));
    ok(menuRun.log === 1 && menuRun.view === 'overview' && menuRun.h1, 'B: akcja PPM „Analizuj stronę” (SW → storage.session + broadcast) wykonana raz, problemy na liście', JSON.stringify(menuRun));
    const pending = await sw.evaluate(async () => (await chrome.storage.session.get('ionseo_menu_pending')).ionseo_menu_pending || null);
    ok(pending === null, 'B: wykonana akcja usunięta ze storage.session');
    // ONLY=s78: szybki przebieg samej mapy AJAX (diagnostyka); pełna weryfikacja bez zmiennej.
    if (process.env.ONLY !== 's78') {
      await verifyS2(ctx, sw, panel, target, tab, port);
      await verifyS3(sw, panel, target, tab, port);
      await verifyS4(sw, panel, target, tab, port, extId, ctx);
      await verifyS56(sw, panel, target, tab, port, extId, ctx, requestLog);
    }
    await verifyS78(sw, panel, target, tab, extId, ctx, pageErrors);
    await verifyS9(sw, panel, target, tab, port, extId, ctx);
    await verifyS10(sw, panel, target, tab, port, extId, ctx);
    await verifyS12(sw, panel, target, tab, port, extId, ctx);
    await verifyBigPages(ctx, sw, port, extId, errors);
    ok(pageErrors.length === 0, 'B: brak błędów JS na analizowanych stronach', pageErrors.join(' | '));
    ok(errors.length === 0, 'B: brak błędów/ostrzeżeń konsoli w panelu', errors.join(' | '));
    // Zrzut to tylko artefakt diagnostyczny (nie asercja).
    await panel.screenshot({ path: path.join(os.tmpdir(), 'ion-seo-panel-B.png'), fullPage: true }).catch((e) => console.log(`(zrzut panelu pominięty: ${e.message.split('\n')[0]})`));
  } finally {
    await ctx.close();
  }
}

// ---------------- v0.1.2: linki, duplikaty, obrazy, schema, eksport ----------------
async function verifyS2(ctx, sw, panel, target, tab, port) {
  console.log('\n— B/S2: linki, duplikaty targetów, obrazy, schema, eksport —');
  await panel.waitForFunction(() => window.IonPanel.state.analysis && window.IonPanel.state.analysis.meta.title.text === 'Za krótki', null, { timeout: 8000 });
  await openView(panel, 'links');
  const linkRows = await panel.$$eval('#links-table tbody tr', (r) => r.length);
  ok(linkRows === 13, 'Linki: 10 <a> + 3 pseudo-linki w tabeli', String(linkRows));
  await panel.selectOption('#links-hl-kind', 'uncrawlable');
  await panel.click('#btn-links-highlight');
  await panel.waitForFunction(() => document.getElementById('btn-links-highlight').getAttribute('aria-pressed') === 'true');
  const st = await overlayState(sw, tab.id);
  ok(st && st.counts.links === 6, 'Blink: podświetlenie 6 niecrawlowalnych (bez href, javascript:, #, role=link, data-href, onclick)', JSON.stringify(st && st.counts));
  await openView(panel, 'images');
  const imgRows = await panel.$$eval('#images-table tbody tr', (r) => r.length);
  const broken = await panel.evaluate(() => window.IonPanel.state.analysis.images.summary.broken);
  ok(imgRows === 5 && broken === 4, 'Obrazy: 5 obrazów, 4 niezaładowane (404 z serwera testowego) wykryte w Blinku', `${imgRows} / broken ${broken}`);
  await openView(panel, 'schema');
  const types = await panel.$$eval('#schema-types .ion-chip', (c) => c.map((x) => x.textContent));
  ok(types.join('|') === 'Offer ×1 (Microdata)|Person ×1 (RDFa)|Product ×1 (Microdata)', 'Schema: Microdata + RDFa, błędny JSON-LD', types.join(' | '));
  if (await panel.isVisible('[data-schema-view="tree"]').catch(() => false)) await panel.click('[data-schema-view="tree"]'); // v1.0.1: drzewa pod „Drzewo”
  const jsonErr = await panel.textContent('#schema-jsonld');
  ok(/Błąd parsowania \(wiersz 1, kolumna \d+\)/.test(jsonErr), 'Schema: błąd JSON-LD z pozycją z komunikatu V8', jsonErr.slice(0, 80));
  const ogBefore = requests.filter((u) => u === '/og.png').length;
  ok(ogBefore === 0, 'og:image nie pobrany przed kliknięciem (D-23)');
  await panel.click('#btn-og-image');
  await panel.waitForFunction(() => document.getElementById('og-image-info').textContent.length > 0, null, { timeout: 4000 });
  const ogInfo = await panel.textContent('#og-image-info');
  ok(requests.filter((u) => u === '/og.png').length === 1 && ogInfo.startsWith('Rzeczywiste wymiary: 2×1 px'), 'og:image: jedno żądanie po kliknięciu, zmierzone wymiary + ostrzeżenie < 1200×630', ogInfo);

  await target.goto(`http://127.0.0.1:${port}/duplikaty`);
  await panel.waitForFunction(() => window.IonPanel.state.analysis && window.IonPanel.state.analysis.meta.title.text.includes('duplikaty'), null, { timeout: 8000 });
  await openView(panel, 'links');
  const groups = await panel.$$eval('#dup-list .ion-dup', (g) => g.map((x) => x.querySelector('.ion-dup-key').textContent + ' ×' + x.querySelectorAll('.ion-dup-occ li').length));
  ok(groups.length === 4 && groups.includes(`127.0.0.1:${port}/kontakt ×2`) && groups.includes('sklep.test/kontakt ×2'), 'F-LNK-07: grupy duplikatów (utm pominięty, http/https+www scalone)', groups.join(' | '));
  const mixedIdx = await panel.$$eval('#dup-list .ion-dup', (g) => g.findIndex((x) => x.textContent.includes('sprzeczny rel')));
  const dupButtons = await panel.$$('#dup-list .ion-dup .ion-actions button');
  await dupButtons[mixedIdx].click();
  await panel.waitForFunction(() => window.IonPanel.state.highlighted === 'duplicates');
  const st2 = await overlayState(sw, tab.id);
  ok(st2 && st2.counts.duplicates === 2 && !st2.counts.links, 'Blink: „Podświetl wystąpienia” grupy ze sprzecznym rel → 2 boksy (poprzednia grupa zgaszona)', JSON.stringify(st2 && st2.counts));

  // Eksport: CSV linków i raport XLSX przez chrome.downloads (pliki czytane z dysku).
  await panel.click('[data-export-bar="links"] [data-format="csv"]');
  await openView(panel, 'overview');
  await panel.click('[data-export-bar="report"] [data-format="xlsx"]');
  const dls = await sw.evaluate(async () => {
    for (let i = 0; i < 50; i++) {
      const items = await chrome.downloads.search({});
      if (items.length >= 2 && items.every((d) => d.state === 'complete')) return items.map((d) => ({ filename: d.filename, state: d.state, mime: d.mime }));
      await new Promise((r) => setTimeout(r, 100));
    }
    return (await chrome.downloads.search({})).map((d) => ({ filename: d.filename, state: d.state, error: d.error }));
  });
  ok(dls.length === 2 && dls.every((d) => d.state === 'complete'), 'chrome.downloads: 2 pobrania zakończone', JSON.stringify(dls.map((d) => path.basename(d.filename || '') + ':' + d.state)));
  // Playwright zapisuje pobrania pod nazwami GUID — pliki rozpoznajemy po treści
  // (poprawność nazw ion-seo-<host>-<tabela>-<data>.<ext> sprawdza npm test).
  const files = dls.map((d) => d.filename).filter((f) => f && fs.existsSync(f)).map((f) => fs.readFileSync(f));
  const csv = files.find((b) => b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf);
  const xlsx = files.find((b) => b[0] === 0x50 && b[1] === 0x4b);
  ok(csv && csv.toString('utf8', 3).startsWith('Anchor;Adres;Rodzaj'), 'plik CSV na dysku: BOM + „;” + nagłówki PL', csv ? csv.toString('utf8', 3, 60) : 'brak');
  ok(xlsx && xlsx.includes(Buffer.from('xl/worksheets/sheet8.xml')), 'plik XLSX na dysku: ZIP z 8 arkuszami', xlsx ? `${xlsx.length} B` : 'brak');
  await panel.screenshot({ path: path.join(os.tmpdir(), 'ion-seo-panel-overview.png'), fullPage: true });
}

// ---------------- v0.1.3: HTTP, robots.txt, sitemap, indeksacja ----------------
async function waitHttp(panel, title) {
  await panel.waitForFunction((t) => window.IonPanel.state.analysis && window.IonPanel.state.analysis.meta.title.text === t, title, { timeout: 8000 });
  await openView(panel, 'overview');
  await panel.click('#btn-overview-http');
  await panel.waitForFunction(() => window.IonPanel.state.http && !window.IonPanel.state.httpRunning, null, { timeout: 8000 });
  return panel.evaluate(() => {
    const P = window.IonPanel;
    const h = P.state.http;
    return { doc: { ok: h.doc.ok, status: h.doc.status, redirected: h.doc.redirected, finalUrl: h.doc.finalUrl, nav: h.doc.nav, sw: h.doc.swControlled, error: h.doc.error, message: h.doc.message }, xRobots: h.headers && h.headers.xRobots, robots: h.robots.state, llms: h.llms.state, redirects: h.redirects.findings.map((f) => f.id), meta: h.raw && h.raw.metaRefresh, js: h.raw && h.raw.jsRedirects.length, pending: P.state.pendingOrigins.slice(), google: P.state.analysis.indexing.bots[0].reasons.map((r) => r.code), verdict: P.state.analysis.indexing.bots[0].verdict, partial: P.state.analysis.indexing.partial };
  });
}

async function verifyS3(sw, panel, target, tab, port) {
  console.log('\n— B/S3: re-fetch, przekierowania, X-Robots-Tag, robots.txt, sitemap —');
  requestLog.length = 0;
  await target.goto(`http://127.0.0.1:${port}/tymczasowy`);
  ok(target.url().endsWith('/nowy-cel'), 'serwer: 302 /tymczasowy → /nowy-cel');
  await panel.waitForFunction(() => window.IonPanel.state.analysis && window.IonPanel.state.analysis.meta.title.text === 'Nowy cel przekierowania', null, { timeout: 8000 });
  const beforeClick = requestLog.filter((r) => /robots|llms|sitemap/.test(r.url)).length;
  ok(beforeClick === 0, 'B/S3: sama analiza nie pobiera robots.txt/llms.txt (D-32: tylko po kliknięciu)');
  const r = await waitHttp(panel, 'Nowy cel przekierowania');
  ok(r.doc.ok && r.doc.status === 200 && !r.doc.redirected, 'Blink: re-fetch dokumentu z content scriptu → 200', JSON.stringify(r.doc));
  ok(r.doc.nav && r.doc.nav.responseStatus === 200 && r.doc.nav.redirectCount === 1, 'PerformanceNavigationTiming: responseStatus 200, redirectCount 1 (302 same-origin)', JSON.stringify(r.doc.nav));
  ok(JSON.stringify(r.xRobots) === JSON.stringify([{ ua: null, directives: ['noindex', 'max-snippet:30'] }]), 'X-Robots-Tag odczytany z nagłówków odpowiedzi', JSON.stringify(r.xRobots));
  ok(r.verdict === 'not-indexable' && r.google.includes('idx-noindex-header') && !r.partial, 'werdykt Googlebot: nieindeksowalna (noindex w nagłówku), pełny', r.google.join(','));
  ok(r.meta && r.meta[0].delay === 600 && r.js === 1 && r.redirects.includes('http-nav-redirects') && r.redirects.includes('http-meta-refresh') && r.redirects.includes('http-js-redirect'), 'meta refresh (600 s) i przekierowanie JS w surowym HTML', r.redirects.join(','));
  ok(r.robots === 'ok' && r.llms === 'ok', 'robots.txt i llms.txt pobrane');
  ok(r.pending.includes('http://localhost/*') && !requestLog.some((x) => /^localhost/.test(x.host)), 'canonical w innej domenie (localhost): czeka na zgodę, zero żądań bez zgody', r.pending.join(','));
  const refetch = requestLog.filter((x) => x.url === '/nowy-cel');
  const robotsReq = requestLog.find((x) => x.url === '/robots.txt');
  ok(refetch.length === 2 && !refetch[0].cookie && refetch[1].cookie.includes('sesja=tajna'), 'nawigacja + re-fetch; re-fetch „jak użytkownik” (z cookie ustawionym przez stronę)', JSON.stringify(refetch));
  ok(robotsReq && robotsReq.cookie === '', 'robots.txt pobrany bez cookies (credentials:omit)');
  await openView(panel, 'indexing');
  const robotsRows = await panel.$$eval('#idx-robots tr', (rows) => rows.map((x) => x.textContent));
  ok(robotsRows.some((x) => x.startsWith('GPTBot') && x.includes('zablokowany')), 'Indeksacja: GPTBot zablokowany w robots.txt');
  await panel.click('#btn-sitemap-check');
  await panel.waitForFunction(() => window.IonPanel.state.sitemap, null, { timeout: 8000 });
  const sm = await panel.evaluate(() => ({ files: window.IonPanel.state.sitemap.files.map((f) => [f.url.replace(/^.*\//, ''), f.kind, f.gzip]), found: window.IonPanel.state.sitemap.found && window.IonPanel.state.sitemap.found.match }));
  ok(sm.found === 'exact' && JSON.stringify(sm.files) === JSON.stringify([['sitemap.xml', 'index', false], ['sitemap-strony.xml.gz', 'urlset', true]]), 'sitemap: indeks z robots.txt → .xml.gz rozpakowany (DecompressionStream), adres znaleziony', JSON.stringify(sm));
  ok(await panel.isVisible('#idx-permission-card'), 'baner zgody na inną domenę widoczny (headless nie zatwierdzi okna — O-3)');

  await target.goto(`http://127.0.0.1:${port}/stary`);
  const r2 = await waitHttp(panel, 'Buty do biegania po asfalcie – sklep Biegacz.pl');
  ok(r2.doc.nav && r2.doc.nav.redirectCount === 1 && r2.doc.status === 200, 'serwer: 301 /stary → /buty/asfalt/ (redirectCount 1)', JSON.stringify(r2.doc.nav));

  await target.goto(`http://127.0.0.1:${port}/spa`);
  const r3 = await waitHttp(panel, 'SPA zmienia adres');
  ok(r3.doc.redirected && /\/buty\/asfalt\/$/.test(r3.doc.finalUrl) && r3.redirects.includes('http-refetch-redirect') && r3.redirects.includes('http-history-changed'), 'adres zmieniony przez history API → re-fetch /stary podąża za 301 (redirected, finalUrl)', JSON.stringify(r3.redirects));

  await target.goto(`http://127.0.0.1:${port}/csp`);
  const r4 = await waitHttp(panel, 'CSP connect-src none');
  ok(r4.doc.ok && r4.doc.status === 200, "CSP strony (connect-src 'none') nie blokuje fetch z content scriptu", JSON.stringify(r4.doc));
  await openView(panel, 'http');
  const cdnHeaders = await panel.$$eval('#http-headers td:first-child', (td) => td.map((x) => x.textContent));
  ok(cdnHeaders.includes('content-security-policy') && cdnHeaders[0] === 'content-type', 'HTTP: tabela nagłówków (ważne SEO pierwsze)', cdnHeaders.slice(0, 4).join(','));
  await panel.screenshot({ path: path.join(os.tmpdir(), 'ion-seo-panel-http.png'), fullPage: true });
}

// ---------------- v0.1.4: treść, n-gramy, zakres, Markdown, PPM z zaznaczenia ----------------
async function verifyS4(sw, panel, target, tab, port, extId, ctx) {
  console.log('\n— B/S4: treść, n-gramy, zakres elementu, Markdown, zaznaczenie —');
  await target.goto(`http://127.0.0.1:${port}/poradnik`);
  await panel.waitForFunction(() => window.IonPanel.state.analysis && window.IonPanel.state.analysis.meta.title.text.startsWith('Buty do biegania po asfalcie'), null, { timeout: 8000 });
  await openView(panel, 'content');
  await panel.waitForFunction(() => window.IonPanel.state.text && document.querySelector('#ngram-widget tbody tr'), null, { timeout: 8000 });
  const hidden = await panel.evaluate(() => window.IonPanel.state.text.blocks.filter((b) => b.hidden).map((b) => b.hidden).sort());
  ok(JSON.stringify(hidden) === JSON.stringify(['aria-hidden', 'css', 'details', 'hidden-attr']), 'Blink: treść ukryta (details, hidden, display:none z CSS, aria-hidden)', hidden.join(','));
  await panel.click('#ngram-widget [data-n="3"]');
  const row = await panel.evaluate(() => { const r = [...document.querySelectorAll('#ngram-widget tbody tr')].find((x) => x.firstChild.textContent === 'buty do biegania'); return r && [...r.children].map((c) => c.textContent); });
  ok(row && row[1] === '5' && row[3] === '✓' && row[5] === '✓', 'n-gramy: „buty do biegania” ×5, w title i H1', JSON.stringify(row));
  await panel.evaluate(() => [...document.querySelectorAll('#ngram-widget tbody tr')].find((x) => x.firstChild.textContent === 'buty do biegania').click());
  await panel.waitForFunction(() => document.getElementById('ngram-status').textContent.includes('buty do biegania'), null, { timeout: 4000 });
  const st = await overlayState(sw, tab.id);
  ok(st && st.counts.phrase === 4, 'Blink: podświetlenie frazy — 4 bloki na stronie', JSON.stringify(st && st.counts));
  await panel.click('#btn-md-download');
  const md = await sw.evaluate(async () => {
    for (let i = 0; i < 50; i++) {
      const items = (await chrome.downloads.search({})).filter((d) => /\.md$/.test(d.filename) || d.mime === 'text/markdown');
      if (items.length && items.every((d) => d.state === 'complete')) return items.map((d) => d.filename);
      await new Promise((r) => setTimeout(r, 100));
    }
    return (await chrome.downloads.search({})).map((d) => `${d.filename}|${d.mime}|${d.state}`);
  });
  const mdFile = md.map((f) => String(f).split('|')[0]).filter((f) => f && fs.existsSync(f)).map((f) => fs.readFileSync(f, 'utf8')).find((x) => x.startsWith('# Buty'));
  ok(mdFile && mdFile.includes('Amortyzacja') && !mdFile.includes('Promocja na buty zimowe'), 'Readability + Turndown w panelu (CSP script-src self): plik .md z treścią główną, bez aside', mdFile ? mdFile.slice(0, 60) : JSON.stringify(md));
  // Zakres elementu: picker na <article>, potem „Ogranicz analizę”.
  await openView(panel, 'element');
  await panel.click('#btn-pick');
  await target.bringToFront();
  const box = await (await target.$('#artykul h2')).boundingBox();
  await target.mouse.move(box.x + 5, box.y + 5);
  await target.mouse.move(box.x + 8, box.y + 6);
  await target.waitForTimeout(200); // hover liczony przy mousemove
  await target.keyboard.press('ArrowUp');
  await target.keyboard.press('Enter');
  await panel.waitForFunction(() => document.getElementById('el-selector').textContent === '#artykul', null, { timeout: 4000 }).catch(() => null);
  const pickedSel = await panel.textContent('#el-selector');
  ok(pickedSel === '#artykul', 'picker: ↑ do rodzica → #artykul', pickedSel);
  await panel.click('#btn-el-scope');
  await panel.waitForFunction(() => window.IonPanel.state.scope && window.IonPanel.state.scope.found, null, { timeout: 4000 });
  await openView(panel, 'links');
  const scopedLinks = await panel.$$eval('#links-table tbody tr', (r) => r.map((x) => x.children[1].textContent));
  ok(scopedLinks.length === 1 && scopedLinks[0].endsWith('/drop'), 'zakres elementu: Linki tylko z <article>', scopedLinks.join(','));
  await panel.click('#btn-scope-clear');
  // PPM „N-gramy z zaznaczenia”: zaznaczenie w Blinku + routing SW → panel; tekst z content scriptu z podziałem linii.
  await target.evaluate(() => { const r = document.createRange(); r.setStart(document.querySelector('#artykul p'), 0); r.setEnd(document.querySelectorAll('#artykul p')[1], 1); getSelection().removeAllRanges(); getSelection().addRange(r); });
  const selText = await target.evaluate(() => getSelection().toString());
  const side = await ctx.newPage();
  await side.goto(`chrome-extension://${extId}/popup/popup.html`);
  await side.waitForFunction(() => window.IonPanel && window.IonPanel.ready);
  await side.evaluate(() => window.IonPanel.ready);
  await sw.evaluate(async (t) => { await self.IonSEO.ContextMenu.handleClick({ menuItemId: 'ion-seo-ngrams-selection', frameId: 0, pageUrl: t.url, selectionText: t.sel.replace(/\s+/g, ' ') }, { id: t.id, windowId: t.windowId, url: t.url }); }, { id: tab.id, windowId: tab.windowId, url: `http://127.0.0.1:${port}/poradnik`, sel: selText });
  await side.waitForFunction(() => window.IonPanel.state.selection && !window.IonPanel.state.selection.fromMenu && document.querySelector('#selection-ngrams tbody tr'), null, { timeout: 8000 }).catch(() => null);
  const sel = await side.evaluate(() => ({ s: window.IonPanel.state.selection, view: window.IonPanel.state.view, rows: document.querySelectorAll('#selection-ngrams tbody tr').length }));
  ok(sel.s && !sel.s.fromMenu && sel.s.text.includes('\n') && sel.view === 'element' && sel.rows > 0, 'PPM „N-gramy z zaznaczenia”: getSelection() z Blinka (z podziałem linii), n-gramy w karcie', JSON.stringify({ fromMenu: sel.s && sel.s.fromMenu, nl: sel.s && sel.s.text.includes('\n'), rows: sel.rows }));
  await side.close();
  await panel.screenshot({ path: path.join(os.tmpdir(), 'ion-seo-panel-content.png'), fullPage: true });
}

// ---------------- v0.2.0: SSR vs CSR ----------------
async function openSsr(panel, target, port, name) {
  await target.goto(`http://127.0.0.1:${port}/ssr/${name}`);
  await target.waitForFunction(() => window.__ionFixtureDone === true, null, { timeout: 8000 }).catch(() => null);
  await panel.waitForFunction((n) => { const a = window.IonPanel.state.analysis; return a && a.scan.url.endsWith(`/ssr/${n}`); }, name, { timeout: 8000 });
  // DOM po JS: ponowna analiza po zakończeniu renderu po stronie klienta.
  await openView(panel, 'overview');
  await panel.click('#btn-analyze');
  await panel.waitForFunction(() => !window.IonPanel.state.analyzing && window.IonPanel.state.analysis, null, { timeout: 8000 });
  await openView(panel, 'render');
}

async function runSsr(panel, opts) {
  await panel.evaluate((o) => window.IonPanel.runSsr(o), opts || { force: true });
  return panel.waitForFunction(() => window.IonPanel.ssrFor(), null, { timeout: 8000 }).then(() => true, () => false);
}

// Te same linie co tests/ssr.test.js (origin serwera testowego → sklep.test).
async function ssrLines(panel, port) {
  const lines = await panel.evaluate(() => window.IonPanel.state.ssr.result.items.map((it) => {
    const v = String(it.origin === 'ssr-removed' ? it.raw : it.value).replace(/\s+/g, ' ').slice(0, 70);
    return [it.kind, it.key || '', v, it.origin].concat(it.reason ? [it.reason] : []).join('|');
  }));
  return lines.map((l) => l.split(`http://127.0.0.1:${port}/ssr`).join('https://sklep.test').split(`http://127.0.0.1:${port}`).join('https://sklep.test')).sort();
}

async function verifyS56(sw, panel, target, tab, port, extId, ctx, requestLog) {
  console.log('\n— B/S5–S6: SSR vs CSR na stronach renderowanych przez Blink —');
  // 1. Wszystkie fixture'y: klasy z Chromium = expected.json z jsdom.
  const names = fs.readdirSync(SSR_FIX).filter((f) => f.endsWith('.expected.json')).map((f) => f.replace('.expected.json', '')).filter((n) => n !== 'ab-random');
  for (const name of names) {
    await openSsr(panel, target, port, name);
    const done = await runSsr(panel);
    const got = done ? await ssrLines(panel, port) : [];
    const want = JSON.parse(fs.readFileSync(path.join(SSR_FIX, `${name}.expected.json`), 'utf8')).map((l) => l.replace(/^(link\|)https:\/\/sklep\.test\/ssr\//, '$1https://sklep.test/'));
    const miss = want.filter((l) => !got.includes(l));
    const extra = got.filter((l) => !want.includes(l));
    ok(done && !miss.length && !extra.length, `Blink: ${name} — klasy = expected.json (${want.length} elementów)`, miss.length || extra.length ? `brak: ${miss.join(' ; ')} | nadmiar: ${extra.join(' ; ')}` : '');
  }

  // 2. CSR: źródło, cookies „jak użytkownik”, Worker, nakładka z legendą, bot bez cookies.
  await target.evaluate(() => { document.cookie = 'ionssr=1; path=/'; });
  await openSsr(panel, target, port, 'pure-csr');
  const before = requestLog.length;
  await panel.click('#btn-ssr-run');
  await panel.waitForFunction(() => window.IonPanel.ssrFor(), null, { timeout: 8000 });
  const docReqs = requestLog.slice(before).filter((r) => r.url === '/ssr/pure-csr');
  ok(docReqs.length === 1 && docReqs[0].cookie.includes('ionssr=1') && requestLog.slice(before).length === 1, 'Blink: „Analizuj SSR vs CSR” = 1 żądanie (dokument, z cookie strony)', JSON.stringify(requestLog.slice(before)));
  const warn = await panel.textContent('#ssr-warnings');
  ok(warn.includes('Re-fetch ≠ oryginał') && (await panel.textContent('#ssr-source')).includes('jak użytkownik'), 'Blink: etykieta źródła i ostrzeżenie re-fetch ≠ oryginał');
  await panel.waitForFunction(() => window.IonPanel.state.ssr.diff && window.IonPanel.state.ssr.diff.result, null, { timeout: 8000 }).catch(() => null);
  const diff = await panel.evaluate(() => ({ engine: window.IonPanel.diffEngine, pct: window.IonPanel.state.ssr.diff && window.IonPanel.state.ssr.diff.result && window.IonPanel.state.ssr.diff.result.pctAfterJs, ins: document.querySelectorAll('#ssr-diff ins').length }));
  ok(diff.engine === 'worker' && diff.pct === 100 && diff.ins > 0, 'Blink: diff treści w Web Workerze (CSP script-src self), 100% słów po JS', JSON.stringify(diff));
  await panel.click('#btn-ssr-highlight');
  await panel.waitForFunction(() => document.getElementById('btn-ssr-highlight').getAttribute('aria-pressed') === 'true', null, { timeout: 4000 }).catch(() => null);
  const st = await overlayState(sw, tab.id);
  ok(st && st.counts.ssr >= 8 && st.legend.ssr && st.legend.ssr[0].startsWith('CSR'), 'Blink: nakładka klas + legenda na stronie', JSON.stringify(st && { counts: st.counts, legend: st.legend }));
  await panel.click('#btn-ssr-highlight');
  const botBefore = requestLog.length;
  await panel.selectOption('#ssr-variant', 'bot');
  await panel.waitForFunction(() => window.IonPanel.ssrFor() && window.IonPanel.ssrFor().variant === 'bot', null, { timeout: 8000 }).catch(() => null);
  const botReq = requestLog.slice(botBefore).filter((r) => r.url === '/ssr/pure-csr');
  ok(botReq.length === 1 && !botReq[0].cookie, 'Blink: „jak bot” z panelu — bez cookies', JSON.stringify(botReq));
  ok((await panel.textContent('#ssr-warnings')).includes('dają te same klasy'), 'Blink: porównanie użytkownik vs bot');
  await panel.selectOption('#ssr-variant', 'user');
  await panel.waitForFunction(() => window.IonPanel.ssrFor() && window.IonPanel.ssrFor().variant === 'user', null, { timeout: 8000 }).catch(() => null);
  await panel.click('#btn-ssr-source');
  await panel.waitForFunction(() => document.querySelectorAll('#ssr-source-view .ion-src-line').length > 0, null, { timeout: 8000 }).catch(() => null);
  const src = await panel.evaluate(() => ({ lines: document.querySelectorAll('#ssr-source-view .ion-src-line').length, ins: document.querySelectorAll('#ssr-source-view .ion-src-i').length }));
  ok(src.lines > 10 && src.ins > 5, 'Blink: źródło vs DOM (diff linii w Workerze)', JSON.stringify(src));
  const md = await panel.evaluate(() => window.IonPanel.botReportMarkdown());
  ok(md.startsWith('# Co widzi bot bez JS') && md.includes('wysokie'), 'Blink: raport „Co widzi bot bez JS” (Markdown)');

  // 3. Sandbox „bez JS” na noscript: treść <noscript> widoczna, skrypty nie działają.
  await openSsr(panel, target, port, 'noscript');
  await runSsr(panel);
  await panel.click('#btn-ssr-sandbox');
  await panel.waitForFunction(() => document.querySelectorAll('#ssr-sandbox iframe').length === 2, null, { timeout: 8000 }).catch(() => null);
  await panel.waitForTimeout(500);
  const frames = panel.frames().filter((f) => f !== panel.mainFrame());
  const sbox = [];
  for (const f of frames) {
    sbox.push(await f.evaluate(() => ({ text: document.body ? document.body.innerText.slice(0, 200) : '', done: window.__ionFixtureDone === true, img: document.querySelector('img') ? document.querySelector('img').naturalWidth : -1 })).catch((e) => ({ error: e.message.slice(0, 80) })));
  }
  const rawFrame = sbox.find((x) => x.text && x.text.includes('Włącz JavaScript'));
  ok(frames.length === 2 && rawFrame && !rawFrame.done, 'Blink: sandbox bez allow-scripts — <noscript> widoczny, JS strony nie wykonał się', JSON.stringify(sbox));
  ok(sbox.some((x) => x.img > 0), 'Blink: sandbox — obrazy z serwera strony przez <base href>', JSON.stringify(sbox.map((x) => x.img)));

  // 4. Hydratacja + PPM „SSR vs CSR dla tego elementu” (SW → panel bez ?tabId=).
  await openSsr(panel, target, port, 'hydrate-replace');
  await target.bringToFront();
  await target.click('.cena', { button: 'right' });
  const side = await ctx.newPage();
  await side.goto(`chrome-extension://${extId}/popup/popup.html`);
  await side.waitForFunction(() => window.IonPanel && window.IonPanel.ready);
  await side.evaluate(() => window.IonPanel.ready);
  await sw.evaluate(async (t) => { await self.IonSEO.ContextMenu.handleClick({ menuItemId: 'ion-seo-ssr-element', frameId: 0, pageUrl: t.url }, { id: t.id, windowId: t.windowId, url: t.url }); }, { id: tab.id, windowId: tab.windowId, url: `http://127.0.0.1:${port}/ssr/hydrate-replace` });
  await side.waitForFunction(() => document.getElementById('el-ssr').textContent.includes('SSR zmieniony'), null, { timeout: 10000 }).catch(() => null);
  const elSsr = await side.textContent('#el-ssr');
  ok(elSsr.includes('SSR zmieniony przez JS') && elSsr.includes('Cena: 199 zł'), 'Blink: PPM „SSR vs CSR dla tego elementu” na cenie → zmieniony przez JS (w HTML: 199 zł)', elSsr.slice(0, 120));
  await side.close();

  // 5. A/B: serwer na przemian zwraca warianty.
  await openSsr(panel, target, port, 'ab-random');
  await panel.click('#btn-ssr-second');
  await panel.waitForFunction(() => window.IonPanel.ssrFor() && window.IonPanel.ssrFor().compare.ab, null, { timeout: 8000 }).catch(() => null);
  const ab = await panel.evaluate(() => window.IonPanel.state.ssr && window.IonPanel.state.ssr.result.items.filter((x) => x.unstable).map((x) => x.value));
  ok(ab && ab.length === 1 && /Wariant/.test(ab[0]) && (await panel.textContent('#ssr-warnings')).includes('Dwa pobrania różnią się'), 'Blink: drugie pobranie → baner A/B niestabilny', JSON.stringify(ab));

  // 6. Prawdziwy Service Worker strony i strona-wyzwanie WAF.
  await target.goto(`http://127.0.0.1:${port}/ssr/sw-page`);
  await target.waitForFunction(() => navigator.serviceWorker.controller !== null || window.__ionFixtureDone === false, null, { timeout: 8000 }).catch(() => null);
  if (!(await target.evaluate(() => !!navigator.serviceWorker.controller))) await target.reload();
  await openSsr(panel, target, port, 'sw-page');
  await runSsr(panel);
  const swWarn = await panel.textContent('#ssr-warnings');
  ok(swWarn.includes('Service Worker') && (await panel.evaluate(() => window.IonPanel.state.ssr.result.cap)) === 'medium', 'Blink: strona kontrolowana przez SW → ostrzeżenie, pewność najwyżej średnia');
  await target.evaluate(async () => { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); });
  await openSsr(panel, target, port, 'challenge');
  await runSsr(panel);
  const chWarn = await panel.textContent('#ssr-warnings');
  ok(chWarn.includes('stronę-wyzwanie') && (await panel.evaluate(() => window.IonPanel.state.ssr.result.items.every((x) => x.confidence === 'low'))), 'Blink: re-fetch dostał stronę-wyzwanie (cf-mitigated, 503) → błąd, pewność niska', chWarn.slice(0, 160));
  await panel.screenshot({ path: path.join(os.tmpdir(), 'ion-seo-panel-ssr.png'), fullPage: true });
}

// ---------------- v0.3.0 (S7/S8): mapa AJAX, nagrywanie od document_start ----------------
const RANK = { high: 3, medium: 2, low: 1 };

async function recordFixture(sw, panel, target, base, name, opts = {}) {
  await target.goto(`${base}/ajax/${name}`);
  await panel.waitForFunction((n) => { const a = window.IonPanel.state.analysis; return a && a.scan.url.endsWith(`/ajax/${n}`) && !window.IonPanel.state.analyzing; }, name, { timeout: 10000 });
  await panel.waitForTimeout(200);
  await openView(panel, 'network');
  await panel.click('#btn-net-record');
  await target.waitForFunction(() => window.__ionFixtureDone === true || window.__ionFixtureReady === true, null, { timeout: 10000 }).catch(() => null);
  if (opts.scroll) {
    await target.evaluate(() => window.dispatchEvent(new Event('scroll')));
    await target.waitForFunction(() => window.__ionFixtureDone === true, null, { timeout: 8000 }).catch(() => null);
  }
  await panel.waitForFunction(() => window.IonPanel.state.net && (window.IonPanel.state.net.mode === 'record' || window.IonPanel.netFor()), null, { timeout: 10000 }).catch(() => null);
  if (opts.autoFinish) await panel.waitForFunction(() => window.IonPanel.netFor(), null, { timeout: 15000 }).catch(() => null);
  else {
    await panel.waitForTimeout(150);
    if (!(await panel.evaluate(() => !!window.IonPanel.netFor()))) await panel.click('#btn-net-stop').catch(() => null);
  }
  await panel.waitForFunction(() => window.IonPanel.netFor() && !window.IonPanel.state.analyzing && /^Gotowe/.test(document.getElementById('net-status').textContent), null, { timeout: 15000 }).catch(() => null);
  if (opts.reconstruct && (await panel.evaluate(() => window.IonPanel.netFor() && window.IonPanel.netFor().candidates.length))) {
    await panel.click('#btn-net-reconstruct');
    await panel.waitForFunction(() => /Odtworzono ciała/.test(document.getElementById('net-status').textContent), null, { timeout: 15000 }).catch(() => null);
  }
  return panel.evaluate(() => {
    const n = window.IonPanel.netFor();
    if (!n) return null;
    const byId = new Map(n.records.map((r) => [r.id, r]));
    const p = (u) => { try { return new URL(u).pathname; } catch { return u; } };
    return {
      mode: n.mode,
      hooks: n.hooks,
      records: n.records.map((r) => ({ path: p(r.url), kind: r.kind, source: r.source, body: typeof r.body === 'string', gql: r.gql ? r.gql.op : null, auth: r.headers && r.headers.authorization, start: r.start })),
      rows: n.result.items.map((x) => ({ origin: x.origin, kind: x.kind, value: String(x.value || '').slice(0, 60), first: x.first, scripts: x.scripts.map(p), att: x.attribution ? { path: p(byId.get(x.attribution.requestId).url), method: x.attribution.method, conf: x.attribution.confidence } : null })),
    };
  });
}

async function verifyS78(sw, panel, target, tab, extId, ctx, pageErrors) {
  console.log('\n— B/S7–S8: mapa AJAX — „Przeładuj z nagrywaniem” w Blinku —');
  const ajax = await startAjaxServer();
  const base = `http://127.0.0.1:${ajax.port}`;
  const errBefore = pageErrors.length;
  try {
    let eligible = 0;
    let correct = 0;
    const misses = [];
    for (const [name, exp] of Object.entries(AJAX_EXPECTED)) {
      if (name.startsWith('_')) continue;
      const r = await recordFixture(sw, panel, target, base, name, { scroll: exp.scroll, reconstruct: exp.reconstruct });
      const left = await sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length);
      if (!r) {
        ok(false, `Blink: ${name} — brak wyniku mapy AJAX`);
        continue;
      }
      const wanted = exp.requests || [exp.request];
      let n = 0;
      let good = 0;
      for (const row of r.rows.filter((x) => x.origin === 'csr-added' || x.origin === 'ssr-modified')) {
        if ((exp.exempt || []).some((t) => row.value.includes(t))) {
          if (row.att && row.att.conf !== 'low') misses.push(`${name} wspólny „${row.value}” → ${row.att.conf}`);
          continue;
        }
        n++;
        const hit = row.att && wanted.includes(row.att.path) && RANK[row.att.conf] >= RANK[exp.min] && (!exp.method || row.att.method === exp.method);
        if (hit) good++;
        else misses.push(`${name} ${row.kind}:${row.value} → ${row.att ? `${row.att.path} ${row.att.method}/${row.att.conf}` : 'brak'}`);
      }
      eligible += n;
      correct += good;
      const neverOk = (exp.never || []).every((bad) => !r.rows.some((x) => x.att && x.att.path === bad));
      ok(r.mode === 'record' && left === 0 && n > 0 && good / n >= 0.9 && neverOk, `Blink: ${name} — nagranie od document_start, ${good}/${n} elementów CSR z właściwym żądaniem (${wanted.join(', ')}) ≥ ${exp.min}${exp.method ? `, ${exp.method}` : ''}; rejestracja usunięta`, `mode=${r.mode} left=${left}`);
      if (name === 'graphql') ok(r.records.some((x) => x.gql === 'Produkt' && x.auth === '[redacted]' && x.body), 'Blink: GraphQL — operacja, ciało, Authorization zredagowany w hooku');
      if (name === 'gtm-jsonld') ok(r.rows.some((x) => x.kind === 'jsonld' && x.scripts.includes('/js/tag.js')), 'Blink: JSON-LD wstawiony przez /js/tag.js (stos skryptu z domHook, F-NET-06/F-SCH-03)');
      if (name === 'cross-origin') ok(r.records.some((x) => x.path === '/api/cors-opinie' && x.body), 'Blink: żądanie cross-origin z CORS — ciało odczytane przez hook');
      if (name === 'ws-list') ok(r.records.some((x) => x.kind === 'ws'), 'Blink: WebSocket w rejestrze (prawdziwy serwer WS)');
      if (name === 'sse-ticker') ok(r.records.some((x) => x.kind === 'sse'), 'Blink: EventSource w rejestrze');
      if (name === 'fetch-messagechannel') ok(r.rows.filter((x) => typeof x.first === 'number').length >= 5 && r.records.some((x) => x.path === '/api/kategoria/12' && x.source === 'hook' && x.body), 'Blink: oś czasu (czas pojawienia się elementów), fetch z pierwszego skryptu strony złapany przez hook z ciałem', JSON.stringify(r.records.map((x) => [x.path, Math.round(x.start)])));
    }
    if (misses.length) console.log('    nietrafione: ' + misses.join(' ; '));
    ok(eligible > 0 && correct / eligible >= 0.9, `Blink: RAZEM ${correct}/${eligible} (${Math.round((100 * correct) / Math.max(1, eligible))}%) elementów CSR z właściwym żądaniem (kryterium v0.3.0 ≥ 90%)`);
    ok(await target.evaluate(() => typeof window.IonSEO === 'undefined' && !document.documentElement.hasAttribute('data-ionseo-net') && /\[native code\]/.test(Function.prototype.toString.call(window.fetch))), 'Blink: po nagraniu strona nie widzi IonSEO, tokenu ani wrappera fetch (hooki zdjęte)');

    // Automatyczne zakończenie po stabilizacji (2 s bez mutacji i żądań).
    const auto = await recordFixture(sw, panel, target, base, 'xhr-innerhtml', { autoFinish: true });
    ok(auto && auto.mode === 'record' && auto.rows.some((x) => x.att && x.att.method === 'T2-sync'), 'Blink: nagranie kończy się samo po stabilizacji i daje atrybucje');

    // Wyłącznik „bez hooków sieci”: tylko ISOLATED, fetch strony natywny w trakcie nagrania.
    await openView(panel, 'network');
    await panel.check('#net-no-hooks');
    await target.goto(`${base}/ajax/fetch-messagechannel`);
    await panel.waitForFunction(() => { const a = window.IonPanel.state.analysis; return a && a.scan.url.endsWith('/ajax/fetch-messagechannel'); }, null, { timeout: 8000 });
    await openView(panel, 'network');
    await panel.click('#btn-net-record');
    await target.waitForFunction(() => window.__ionFixtureDone === true, null, { timeout: 8000 }).catch(() => null);
    const nativeDuring = await target.evaluate(() => /\[native code\]/.test(Function.prototype.toString.call(window.fetch)));
    const regIds = await sw.evaluate(async () => (await chrome.storage.session.get(null)));
    await panel.waitForFunction(() => window.IonPanel.state.net && window.IonPanel.state.net.mode === 'record', null, { timeout: 8000 }).catch(() => null);
    await panel.click('#btn-net-stop').catch(() => null);
    await panel.waitForFunction(() => window.IonPanel.netFor(), null, { timeout: 10000 }).catch(() => null);
    const nh = await panel.evaluate(() => window.IonPanel.netFor() && { hooks: window.IonPanel.netFor().hooks, hook: window.IonPanel.netFor().records.filter((r) => r.source === 'hook').length, timed: window.IonPanel.netFor().result.items.filter((x) => typeof x.first === 'number').length });
    ok(nativeDuring && nh && !nh.hooks && nh.hook === 0 && nh.timed > 0, '„bez hooków sieci”: fetch strony natywny w trakcie nagrania, brak żądań z hooka, czas z MutationObserver zostaje', JSON.stringify({ nativeDuring, nh, state: Object.keys(regIds) }));
    await panel.uncheck('#net-no-hooks');

    // Narzut nagrywania (kryterium ≤ 15%): SPA 5k węzłów + 50 żądań, mediana z 5 przeładowań.
    const timeTo = async (rec) => {
      if (rec) await panel.evaluate(() => window.IonPanel.netRecord());
      else await target.reload();
      await target.waitForFunction(() => window.__ionFixtureDone === true, null, { timeout: 15000 }).catch(() => null);
      const v = await target.evaluate(() => window.__ionDoneAt || null);
      if (rec) {
        await panel.waitForFunction(() => window.IonPanel.state.net && window.IonPanel.state.net.mode === 'record', null, { timeout: 8000 }).catch(() => null);
        await panel.evaluate(() => window.IonPanel.netFinish());
        await panel.waitForFunction(() => window.IonPanel.netFor() && !window.IonPanel.state.analyzing, null, { timeout: 15000 }).catch(() => null);
      }
      return v;
    };
    await target.goto(`${base}/ajax-perf`);
    await panel.waitForFunction(() => { const a = window.IonPanel.state.analysis; return a && a.scan.url.endsWith('/ajax-perf'); }, null, { timeout: 15000 });
    await openView(panel, 'network');
    const plain = [];
    const rec = [];
    for (let i = 0; i < 5; i++) {
      plain.push(await timeTo(false));
      await panel.waitForFunction(() => { const a = window.IonPanel.state.analysis; return a && a.scan.url.endsWith('/ajax-perf'); }, null, { timeout: 15000 }).catch(() => null);
      rec.push(await timeTo(true));
    }
    const med = (a) => a.filter((x) => typeof x === 'number').sort((x, y) => x - y)[2];
    const overhead = (med(rec) - med(plain)) / med(plain);
    ok(med(plain) > 0 && med(rec) > 0 && overhead <= 0.15, `Blink: narzut nagrywania na SPA 5k węzłów / 50 żądań: ${Math.round(med(plain))} ms → ${Math.round(med(rec))} ms (${Math.round(overhead * 100)}%, kryterium ≤ 15%)`, JSON.stringify({ plain, rec }));

    // PPM „Skąd pochodzi ten element” (SW → panel bez ?tabId=).
    await recordFixture(sw, panel, target, base, 'prefetch-unused', {});
    await target.bringToFront();
    await target.click('main p', { button: 'right' });
    const side = await ctx.newPage();
    await side.goto(`chrome-extension://${extId}/popup/popup.html`);
    await side.waitForFunction(() => window.IonPanel && window.IonPanel.ready);
    await side.evaluate(() => window.IonPanel.ready);
    const turl = `${base}/ajax/prefetch-unused`;
    await sw.evaluate(async (t) => { await self.IonSEO.ContextMenu.handleClick({ menuItemId: 'ion-seo-element-source', frameId: 0, pageUrl: t.url }, { id: t.id, windowId: t.windowId, url: t.url }); }, { id: tab.id, windowId: tab.windowId, url: turl });
    await side.waitForFunction(() => document.getElementById('el-source').textContent.includes('/api/uzywane'), null, { timeout: 15000 }).catch(() => null);
    const src = await side.textContent('#el-source');
    ok(src.includes('/api/uzywane') && !src.includes('prefetch'), 'Blink: PPM „Skąd pochodzi ten element” → GET /api/uzywane (nieużyty prefetch pominięty)', src.slice(0, 160));
    await side.close();
    ok(pageErrors.length === errBefore, 'Blink: zero błędów JS na stronach z hookami (fixture’y AJAX)', pageErrors.slice(errBefore).join(' | '));
    ok((await sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length)) === 0, 'Blink: po wszystkich nagraniach getRegisteredContentScripts() = []');
    const local = await sw.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)));
    ok(!/Namiot|Prognoza|ionseo_rec/.test(local), 'Blink: nagrania tylko w storage.session (nic w storage.local)');
  } finally {
    await ajax.close();
  }
}

// ---------------- v0.4.0: wydajność, statusy linków, lista URL, PPM ----------------
async function verifyS9(sw, panel, target, tab, port, extId, ctx) {
  console.log('\n— B/S9: Core Web Vitals (web-vitals w Blinku), statusy linków, lista URL, PPM „Sprawdź ten link/obraz” —');
  const base = `http://127.0.0.1:${port}`;
  await target.goto(`${base}/s9/perf`);
  await target.bringToFront();
  await target.waitForFunction(() => window.__shifted === true, null, { timeout: 5000 }).catch(() => null);
  await target.waitForTimeout(300);
  await panel.waitForFunction(() => { const a = window.IonPanel.state.analysis; return a && a.scan.url.endsWith('/s9/perf'); }, null, { timeout: 8000 });
  const reqBefore = requestLog.length;
  await openView(panel, 'perf');
  await panel.waitForFunction(() => window.IonPanel.perfFor() && window.IonPanel.perfFor().analysis.metrics.LCP, null, { timeout: 8000 }).catch(() => null);
  const pf = await panel.evaluate(() => { const p = window.IonPanel.perfFor(); return p && { m: p.analysis.metrics, r: p.analysis.resources, hidden: p.result.hidden, lcpId: p.result.lcpId, cls: p.result.clsIds.length }; });
  const ref = await target.evaluate(() => ({ lcp: window.__lcp, cls: window.__cls }));
  ok(pf && pf.m.LCP && pf.m.FCP && pf.m.TTFB, 'Blink: web-vitals po wstrzyknięciu daje LCP, FCP i TTFB (wpisy buforowane)', JSON.stringify(pf && { hidden: pf.hidden, m: Object.keys(pf.m).filter((k) => pf.m[k]) }));
  const near = (a, b) => typeof a === 'number' && typeof b === 'number' && b > 0 && Math.abs(a - b) / b <= 0.1;
  ok(pf && near(pf.m.LCP.value, ref.lcp), `Blink: LCP z web-vitals ±10% względem PerformanceObserver strony (${pf && Math.round(pf.m.LCP.value)} vs ${Math.round(ref.lcp)} ms)`);
  ok(pf && pf.m.CLS && near(pf.m.CLS.value, ref.cls) && pf.cls >= 1, `Blink: CLS z web-vitals ±10% względem strony (${pf && pf.m.CLS && pf.m.CLS.value} vs ${ref.cls}), źródła CLS: ${pf && pf.cls}`);
  ok(pf && pf.m.LCP.target && pf.m.LCP.target.includes('lcp'), 'Blink: atrybucja LCP wskazuje #lcp', pf && pf.m.LCP.target);
  ok(pf && pf.r.blocking.some((b) => b.url.endsWith('/s9/blocking.css')), 'Blink: arkusz w <head> rozpoznany jako blokujący render (renderBlockingStatus)');
  ok(pf && pf.r.thirdParty.some((h) => h.host === 'localhost') && pf.r.unknownSize >= 1, 'Blink: zasób z innego hosta bez TAO = domena zewnętrzna, rozmiar „nieznany”');
  ok(requestLog.slice(reqBefore).length === 0, 'Blink: pomiar wydajności bez żadnego żądania do serwera');
  await panel.click('#btn-perf-lcp');
  await panel.waitForFunction(() => window.IonPanel.state.highlighted === 'perf-lcp', null, { timeout: 4000 }).catch(() => null);
  const st = await overlayState(sw, tab.id);
  ok(st && st.counts['perf-lcp'] === 1, 'Blink: „Pokaż element LCP” → boks na stronie', JSON.stringify(st && st.counts));
  await panel.click('#btn-perf-cls');
  await panel.waitForFunction(() => window.IonPanel.state.highlighted === 'perf-cls', null, { timeout: 4000 }).catch(() => null);
  const st2 = await overlayState(sw, tab.id);
  ok(st2 && st2.counts['perf-cls'] >= 1 && !st2.counts['perf-lcp'], 'Blink: „Pokaż źródła CLS” → boksy źródeł przesunięcia', JSON.stringify(st2 && st2.counts));
  await panel.click('#btn-perf-cls');
  ok((await panel.getAttribute('#perf-psi', 'href')) === `https://pagespeed.web.dev/report?url=${encodeURIComponent(`${base}/s9/perf`)}`, 'Blink: link PSI (tylko href, bez żądania)');

  // Statusy linków (wewnętrzne przez content script, inny host bez zgody = zero żądań).
  await target.goto(`${base}/s9/links`);
  await panel.waitForFunction(() => { const a = window.IonPanel.state.analysis; return a && a.scan.url.endsWith('/s9/links'); }, null, { timeout: 8000 });
  await openView(panel, 'links');
  await panel.selectOption('#lst-scope', 'all');
  const r0 = requestLog.length;
  await panel.click('#btn-lst-run');
  await panel.waitForFunction(() => window.IonPanel.linkStatusFor() && window.IonPanel.linkStatusFor().summary, null, { timeout: 10000 }).catch(() => null);
  const ls = await panel.evaluate(() => Object.fromEntries(window.IonPanel.linkStatusFor().rows.map((r) => [r.target.url.replace(/^https?:\/\/[^/]+/, (m) => (m.includes('localhost') ? 'localhost' : '')), r.result.category])));
  ok(ls['/s9/ok'] === 'ok' && ls['/s9/brak'] === 'client-error' && ls['/s9/head405'] === 'ok' && ls['/s9/stary'] === 'redirect' && ls['localhost/s9/ok'] === 'blocked', 'Blink: statusy — 200, 404, HEAD 405 → GET 200, 301 → przekierowanie, inny host bez zgody = „bez zgody”', JSON.stringify(ls));
  const lsReq = requestLog.slice(r0);
  ok(lsReq.filter((r) => r.url === '/s9/head405').map((r) => r.method).join() === 'HEAD,GET' && lsReq.filter((r) => r.url === '/s9/ok').every((r) => r.method === 'HEAD'), 'Blink: HEAD, a przy 405 potwierdzenie GET-em', lsReq.map((r) => `${r.method} ${r.url}`).join(' | '));
  ok(!lsReq.some((r) => r.host.startsWith('localhost')) && lsReq.every((r) => !r.cookie), 'Blink: zero żądań do hosta bez zgody, bez cookies');
  ok(await panel.isVisible('#lst-permission'), 'Blink: baner „Zezwól i sprawdź” dla domeny bez zgody');

  // PPM „Sprawdź ten obraz” (routing SW → panel bez ?tabId=).
  const side = await ctx.newPage();
  await side.goto(`chrome-extension://${extId}/popup/popup.html`);
  await side.waitForFunction(() => window.IonPanel && window.IonPanel.ready);
  await side.evaluate(() => window.IonPanel.ready);
  await side.waitForFunction(() => window.IonPanel.state.analysis, null, { timeout: 8000 }).catch(() => null);
  await sw.evaluate(async (t) => { await self.IonSEO.ContextMenu.handleClick({ menuItemId: 'ion-seo-check-image', frameId: 0, pageUrl: t.url, srcUrl: t.src }, { id: t.id, windowId: t.windowId, url: t.url }); }, { id: tab.id, windowId: tab.windowId, url: `${base}/s9/links`, src: `${base}/s9/img.png` });
  await side.waitForFunction(() => window.IonPanel.state.urlCheck && window.IonPanel.state.urlCheck.result, null, { timeout: 8000 }).catch(() => null);
  const uc = await side.evaluate(() => ({ res: document.getElementById('urlcheck-result').textContent, onpage: document.getElementById('urlcheck-onpage').textContent }));
  ok(uc.res.includes('200') && uc.res.includes('image/png') && uc.onpage.includes('Obraz'), 'Blink: PPM „Sprawdź ten obraz” → status, typ, alt z analizy', JSON.stringify(uc));
  await side.close();

  // Lista URL: 127.0.0.1 (zgoda w kopii testowej) + localhost (bez zgody).
  await openView(panel, 'batch');
  await panel.fill('#batch-input', [`${base}/s9/ok`, `${base}/s9/stary`, `${base}/s9/brak`, `${base}/s9/noindex`, `${base}/nowy-cel`, `http://localhost:${port}/s9/ok`].join('\n'));
  await panel.click('#btn-batch-parse');
  await panel.waitForFunction(() => document.getElementById('batch-parse-info').textContent.includes('6'), null, { timeout: 4000 }).catch(() => null);
  await panel.selectOption('#batch-delay', '0');
  const r1 = requestLog.length;
  await panel.click('#btn-batch-start');
  await panel.waitForFunction(() => window.IonPanel.batch.rows.length === 6 && !window.IonPanel.batch.running, null, { timeout: 15000 }).catch(() => null);
  const br = await panel.evaluate(() => Object.fromEntries(window.IonPanel.batch.rows.map((r) => [r.url.replace(/^https?:\/\/[^/]+/, (m) => (m.includes('localhost') ? 'localhost' : '')), [r.verdict, r.xRobots || '', r.finalUrl || '']])));
  ok(br['/s9/ok'][0] === 'indexable' && br['/s9/stary'][0] === 'redirect' && br['/s9/stary'][2].endsWith('/s9/ok') && br['/s9/brak'][0] === 'not-found' && br['/s9/noindex'][0] === 'noindex' && br['/nowy-cel'][1].includes('noindex') && br['localhost/s9/ok'][0] === 'blocked', 'Blink: lista URL — indeksowalny, 301 + adres końcowy, 404, X-Robots-Tag noindex, bez zgody (bez żądania)', JSON.stringify(br));
  ok(!requestLog.slice(r1).some((r) => r.host.startsWith('localhost') || r.cookie), 'Blink: lista URL bez żądań do hosta bez zgody i bez cookies');
  await panel.screenshot({ path: path.join(os.tmpdir(), 'ion-seo-panel-batch.png'), fullPage: true }).catch(() => null);
}

// ---------------- v0.5.0: audyt, raport (druk A4), narzędzia, hreflang, schema ----------------
async function verifyS10(sw, panel, target, tab, port, extId, ctx) {
  console.log('\n— B/S10: audyt, raport do druku (A4/PDF), migawki, narzędzia, zoom, hreflang, słownik schema.org —');
  const base = `http://127.0.0.1:${port}`;
  await target.goto(`${base}/s10/page`);
  await target.bringToFront();
  await panel.waitForFunction(() => { const a = window.IonPanel.state.analysis; return a && a.scan.url.endsWith('/s10/page') && window.IonPanel.state.a11yFacts; }, null, { timeout: 8000 });
  const r0 = requestLog.length;
  await openView(panel, 'audit');
  const au = await panel.evaluate(() => ({ score: window.IonPanel.state.audit && window.IonPanel.state.audit.score, rules: document.querySelectorAll('#audit-list .ion-audit-row').length, hreflang: (window.IonPanel.state.audit.results.find((r) => r.id === 'hreflang') || {}).status, btn: document.getElementById('a11y-list').textContent.includes('Przyciski bez dostępnej nazwy: 1') }));
  ok(typeof au.score === 'number' && au.rules >= 40 && au.hreflang === 'fail' && au.btn, 'Blink: audyt — wynik, ≥ 40 reguł, hreflang en-UK = błąd, dostępność (przycisk bez nazwy)', JSON.stringify(au));
  ok(requestLog.length === r0, 'Blink: audyt i dostępność bez żądań do serwera');

  // Raport: karta rozszerzenia z danymi ze storage.session, druk A4 bez ucinania.
  await openView(panel, 'report'); // v1.0.1: raport i migawki — osobny widok (UX-4)
  const pagePromise = ctx.waitForEvent('page', { timeout: 8000 });
  await panel.click('#btn-report-open');
  const rp = await pagePromise;
  await rp.waitForLoadState();
  await rp.waitForFunction(() => window.IonReport && window.IonReport.data && document.querySelector('.ion-report h1'), null, { timeout: 8000 }).catch(() => null);
  ok(rp.url().endsWith('/popup/report.html') && (await rp.textContent('.ion-report h1')) === 'Raport SEO strony — Ion SEO', 'Blink: „Otwórz raport do druku” → popup/report.html z danymi');
  await rp.emulateMedia({ media: 'print' });
  await rp.setViewportSize({ width: 718, height: 1000 }); // A4 minus marginesy 12 mm przy 96 dpi
  const overflow = await rp.evaluate(() => [...document.querySelectorAll('.ion-report table, .ion-report td, .ion-report p, .ion-report li')].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > document.documentElement.clientWidth + 1).length);
  const bar = await rp.evaluate(() => getComputedStyle(document.querySelector('.ion-report-bar')).display);
  ok(overflow === 0 && bar === 'none', `Blink: druk A4 — żadna tabela ani komórka nie wychodzi poza stronę (przepełnień: ${overflow}), pasek przycisków ukryty w druku`);
  const pdf = await rp.pdf({ format: 'A4' }).catch((e) => ({ err: e.message }));
  ok(Buffer.isBuffer(pdf) && pdf.length > 5000 && pdf.slice(0, 4).toString() === '%PDF', `Blink: raport drukuje się do PDF (A4, ${Buffer.isBuffer(pdf) ? Math.round(pdf.length / 1024) : 0} KB)`);
  ok((await rp.$$('.ion-report script')).length === 0, 'Blink: raport bez skryptów w treści');
  await rp.close();

  // Migawka → storage.local.
  await panel.click('#btn-snap-save');
  await panel.waitForFunction(() => document.querySelectorAll('#snap-list .ion-snap').length >= 1, null, { timeout: 4000 }).catch(() => null);
  const snaps = await sw.evaluate(async () => ((await chrome.storage.local.get('ionseo_snapshots')).ionseo_snapshots || []).length);
  ok(snaps >= 1, 'Blink: migawka zapisana w storage.local');

  // Narzędzia: CSS off/on (computed style), obrys, zoom.
  await openView(panel, 'tools');
  const colorBefore = await target.evaluate(() => getComputedStyle(document.querySelector('h1')).color);
  await panel.click('#btn-tools-css');
  await panel.waitForFunction(() => document.getElementById('btn-tools-css').getAttribute('aria-pressed') === 'true', null, { timeout: 4000 }).catch(() => null);
  const off = await target.evaluate(() => ({ color: getComputedStyle(document.querySelector('h1')).color, size: getComputedStyle(document.querySelector('h1')).fontSize }));
  await panel.click('#btn-tools-css');
  await panel.waitForFunction(() => document.getElementById('btn-tools-css').getAttribute('aria-pressed') === 'false', null, { timeout: 4000 }).catch(() => null);
  const on = await target.evaluate(() => ({ color: getComputedStyle(document.querySelector('h1')).color, size: getComputedStyle(document.querySelector('h1')).fontSize }));
  ok(colorBefore === 'rgb(200, 0, 0)' && off.color !== colorBefore && off.size !== '30px' && on.color === colorBefore && on.size === '30px', 'Blink: „Wyłącz CSS” wyłącza arkusz i style inline, „Przywróć” bez przeładowania', JSON.stringify({ colorBefore, off, on }));
  await panel.selectOption('#tools-outline-kind', 'deprecated');
  await panel.click('#btn-tools-outline');
  await panel.waitForFunction(() => window.IonPanel.state.highlighted === 'dev-outline', null, { timeout: 4000 }).catch(() => null);
  const st = await overlayState(sw, tab.id);
  ok(st && st.counts['dev-outline'] === 1, 'Blink: obrys przestarzałych znaczników (<font>)', JSON.stringify(st && st.counts));
  await panel.click('#btn-tools-outline');
  await panel.evaluate(() => window.IonPanel.toolsZoom(150));
  const z = await sw.evaluate((id) => chrome.tabs.getZoom(id), tab.id);
  await panel.evaluate(() => window.IonPanel.toolsZoom(100));
  ok(Math.abs(z - 1.5) < 0.01 && (await sw.evaluate((id) => chrome.tabs.getZoom(id), tab.id)) === 1, 'Blink: powiększenie 150% i powrót do 100% (tabs.setZoom bez dodatkowych uprawnień)');

  // Hreflang: de (ta sama domena) — link zwrotny; en (localhost, bez zgody) — zero żądań.
  await openView(panel, 'indexing');
  const r1 = requestLog.length;
  await panel.click('#btn-hreflang-check');
  await panel.waitForFunction(() => window.IonPanel.state.hreflangReturn, null, { timeout: 8000 }).catch(() => null);
  const hr = await panel.evaluate(() => Object.fromEntries(window.IonPanel.state.hreflangReturn.rows.map((r) => [r.url.includes('localhost') ? 'en' : 'de', r.verdict])));
  ok(hr.de === 'ok' && hr.en === 'blocked' && !requestLog.slice(r1).some((r) => r.host.startsWith('localhost')), 'Blink: hreflang — link zwrotny z /s10/de OK, domena bez zgody bez żądania', JSON.stringify(hr));

  // Słownik schema.org: leniwe <script> pod CSP script-src 'self'.
  await openView(panel, 'schema');
  await panel.click('#btn-rich-vocab');
  await panel.waitForFunction(() => window.IonPanel.state.analysis.rich.vocabVersion, null, { timeout: 8000 }).catch(() => null);
  const rich = await panel.evaluate(() => ({ v: window.IonPanel.state.analysis.rich.vocabVersion, txt: document.getElementById('schema-rich').textContent.includes('kolorek') }));
  ok(rich.v === '30.1' && rich.txt, 'Blink: słownik schema.org wczytany leniwie z paczki (CSP), nieznana właściwość „kolorek”', JSON.stringify(rich));
  await panel.screenshot({ path: path.join(os.tmpdir(), 'ion-seo-panel-audit.png'), fullPage: true }).catch(() => null);
}

// ---------------- S12: walidacja danych strukturalnych (F-SCH-02) ----------------
// Strona: JSON-LD @graph (Product → Offer przez @id, cena „1 299,00 zł” w treści,
// availability spoza enumeracji, FAQ z drugim pytaniem niewidocznym), RDFa z
// prefix s: (Event bez startDate), Microdata (Product bez ofert), HowTo (wycofany).
const S12_PAGE = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>S12 dane strukturalne</title>
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': [
  { '@type': 'Product', '@id': '#p', name: 'Kurtka Turbo', image: 'https://127.0.0.1/k.jpg', offers: { '@id': '#o' } },
  { '@type': 'Offer', '@id': '#o', price: '1299.00', priceCurrency: 'PLN', availability: 'Dostępna' },
  { '@type': 'FAQPage', mainEntity: [{ '@type': 'Question', name: 'Czy kurtka jest wodoodporna?', acceptedAnswer: { '@type': 'Answer', text: '<p>Tak, 10 000 mm.</p>' } }, { '@type': 'Question', name: 'Pytanie ukryte w danych?', acceptedAnswer: { '@type': 'Answer', text: 'Nie ma go na stronie.' } }] },
  { '@type': 'HowTo', name: 'Jak prać kurtkę' },
] })}</script></head><body><main><h1>Kurtka Turbo</h1><p id="cena">Cena: 1 299,00 zł</p>
<h2>Czy kurtka jest wodoodporna?</h2><p>Tak, 10 000 mm.</p>
<div prefix="s: http://schema.org/" typeof="s:Event" id="ev"><span property="s:name">Premiera kurtki</span></div>
<div itemscope itemtype="https://schema.org/Product" id="md"><span itemprop="name">Skarpety</span></div></main></body></html>`;

async function verifyS12(sw, panel, target, tab, port, extId, ctx) {
  console.log('\n— B/S12: walidacja danych strukturalnych (RDFa, @id, typy wartości, zgodność z treścią, podświetlenie, słownik 30.1 z zakresami) —');
  void extId; void ctx;
  const base = `http://127.0.0.1:${port}`;
  await target.goto(`${base}/s12/page`);
  await target.bringToFront();
  await panel.waitForFunction(() => { const a = window.IonPanel.state.analysis; return a && a.scan.url.endsWith('/s12/page'); }, null, { timeout: 8000 });
  const r0 = requestLog.length;
  await openView(panel, 'schema');
  const v1 = await panel.evaluate(() => {
    const r = window.IonPanel.state.analysis.rich;
    const fam = (f, src) => r.nodes.find((n) => n.family === f && (!src || n.source === src));
    const p = fam('Product', 'JSON-LD');
    return {
      productErrors: p ? p.issues.filter((i) => i.severity === 'error').map((i) => i.prop) : null,
      enumWarn: p ? p.issues.some((i) => i.code === 'enum' && i.prop === 'offers.availability') : false,
      merchant: p ? p.profiles.map((x) => x.rule) : [],
      rdfaEvent: !!(fam('Event', 'RDFa') && fam('Event', 'RDFa').issues.some((i) => i.prop === 'startDate' && i.severity === 'error')),
      micro: !!(fam('Product', 'Microdata') && fam('Product', 'Microdata').el),
      howto: !!(fam('HowTo') && fam('HowTo').deprecated),
      visible: r.visibleChecked,
    };
  });
  ok(v1.productErrors && v1.productErrors.length === 0 && v1.enumWarn && v1.merchant.includes('MerchantListing'), 'Blink: Product z @graph — offers {"@id":"#o"} rozwiązane (bez błędów), availability spoza enumeracji, profil Merchant listing', JSON.stringify(v1));
  ok(v1.rdfaEvent && v1.micro && v1.howto && !v1.visible, 'Blink: RDFa prefix s: → Event (brak startDate), Microdata z elementem, HowTo wycofany; zgodność jeszcze niesprawdzona', JSON.stringify(v1));
  await panel.click('#btn-rich-visible');
  await panel.waitForFunction(() => window.IonPanel.state.analysis.rich.visibleChecked, null, { timeout: 8000 }).catch(() => null);
  const v2 = await panel.evaluate(() => {
    const r = window.IonPanel.state.analysis.rich;
    const p = r.nodes.find((n) => n.family === 'Product' && n.source === 'JSON-LD');
    const f = r.nodes.find((n) => n.family === 'FAQPage');
    return { checked: r.visibleChecked, pIds: p.visibleIds.length, pVis: p.issues.filter((i) => /visible/.test(i.code)).length, faq: f.issues.filter((i) => i.code === 'not-visible').map((i) => i.prop), txt: document.getElementById('schema-rich').textContent.includes('nie występuje w widocznej treści') };
  });
  ok(v2.checked && v2.pIds >= 2 && v2.pVis === 0 && JSON.stringify(v2.faq) === JSON.stringify(['mainEntity[2].name', 'mainEntity[2].acceptedAnswer.text']) && v2.txt, 'Blink: zgodność z widoczną treścią — nazwa i cena „1 299,00 zł” widoczne, drugie pytanie FAQ niewidoczne', JSON.stringify(v2));
  ok(requestLog.length === r0, 'Blink: walidacja i zgodność z treścią bez żądań do serwera');
  const hl = await panel.evaluate(async () => {
    const r = window.IonPanel.state.analysis.rich;
    const a = await window.IonPanel.richShowNode(r.nodes.find((n) => n.family === 'Product' && n.source === 'JSON-LD'));
    return a;
  });
  const st1 = await overlayState(sw, tab.id);
  await panel.evaluate(() => window.IonPanel.richShowNode(window.IonPanel.state.analysis.rich.nodes.find((n) => n.source === 'RDFa')));
  const st2 = await overlayState(sw, tab.id);
  ok(hl && st1 && st1.counts.rich >= 2 && st2 && st2.counts.rich === 1, 'Blink: „Pokaż na stronie” — JSON-LD → bloki z nazwą i ceną, RDFa → jeden element', JSON.stringify({ a: st1 && st1.counts, b: st2 && st2.counts }));
  // Słownik z zakresami (leniwie, CSP self): ponowna walidacja z rangeIncludes.
  if (await panel.isVisible('#btn-rich-vocab')) await panel.click('#btn-rich-vocab');
  await panel.waitForFunction(() => window.IonPanel.state.analysis.rich.vocabVersion, null, { timeout: 8000 }).catch(() => null);
  const v3 = await panel.evaluate(() => ({ v: window.IonPanel.state.analysis.rich.vocabVersion, ranges: !!(window.IonSEO.SchemaVocab && window.IonSEO.SchemaVocab.ranges && window.IonSEO.SchemaVocab.enums.ItemAvailability), rows: window.IonPanel.richRows().filter((x) => x.code === 'enum' && x.value === 'Dostępna').length }));
  ok(v3.v === '30.1' && v3.ranges && v3.rows >= 1, 'Blink: słownik 30.1 z zakresami i enumeracjami wczytany leniwie; eksport z kodem i wartością', JSON.stringify(v3));
}

// ---------------- C: tryb zaawansowany webRequest (v0.6.0, S11) ----------------
// Kopia z host_permissions http+https 127.0.0.1 (jak B); webRequest NADAL tylko
// w optional_permissions — przyznawany kliknięciem przełącznika w Ustawieniach
// (gest Playwrighta; webRequest nie ma ostrzeżenia, więc Chrome nie pokazuje okna).
function makeAdvCopy() {
  const dir = path.join(path.dirname(EXT), `${path.basename(EXT)}-adv`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync(EXT, dir, { recursive: true });
  const mf = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  mf.host_permissions = ['http://127.0.0.1/*', 'https://127.0.0.1/*'];
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(mf, null, 2));
  return dir;
}

async function partC() {
  console.log('\n— C: tryb zaawansowany webRequest (opt-in w Ustawieniach, serwer 3xx) —');
  const { startRedirectServer } = require(path.join(__dirname, '..', 'tests', 'server', 'redirectServer.js'));
  const srv = await startRedirectServer();
  const C = srv.chains;
  const dir = makeAdvCopy();
  const userDataDir = fs.mkdtempSync(path.join(path.dirname(dir), 'profile-'));
  const launchC = () => chromium.launchPersistentContext(userDataDir, { executablePath: exe, headless: true, ignoreHTTPSErrors: true, args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`, '--ignore-certificate-errors'] });
  let ctx = await launchC();
  const errors = [];
  try {
    let sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker', { timeout: 15000 }));
    const extId = new URL(sw.url()).host;
    await sw.evaluate(() => chrome.storage.local.set({ ionseo_privacy_accepted: true }));
    const st0 = await sw.evaluate(async () => ({ api: typeof chrome.webRequest, has: await chrome.permissions.contains({ permissions: ['webRequest'] }) }));
    ok(st0.api === 'undefined' && !st0.has, 'C: przed włączeniem ADV brak chrome.webRequest i uprawnienia', JSON.stringify(st0));

    const opts = await ctx.newPage();
    trackErrors(errors, opts, 'options-C');
    await opts.goto(`chrome-extension://${extId}/options/options.html`);
    await opts.waitForSelector('#adv-toggle');
    await opts.click('#adv-toggle');
    const granted = await sw.evaluate(async () => {
      for (let i = 0; i < 50; i++) {
        if (await chrome.permissions.contains({ permissions: ['webRequest'] })) return true;
        await new Promise((r) => setTimeout(r, 100));
      }
      return false;
    });
    ok(granted, 'C: klik przełącznika (gest) → permissions.request({permissions:["webRequest"]}) przyznane bez okna');
    const st1 = await sw.evaluate(async () => {
      for (let i = 0; i < 30 && !self.IonSEO.Advanced.isAttached(); i++) await new Promise((r) => setTimeout(r, 100));
      return { attached: self.IonSEO.Advanced.isAttached(), adv: (await chrome.storage.local.get('ionseo_settings')).ionseo_settings.adv, state: self.IonSEO.Advanced.state() };
    });
    ok(st1.attached && st1.adv === true, 'C: SW dodał listenery webRequest (permissions.onAdded), adv:true', JSON.stringify(st1));
    // D-93: Chromium dostarcza zdarzenia z uprawnienia przyznanego w trakcie
    // działania dopiero po przeładowaniu wtyczki / restarcie przeglądarki.
    await opts.waitForFunction(() => document.getElementById('adv-state').textContent.startsWith('⏳'), null, { timeout: 4000 }).catch(() => null);
    ok((await opts.textContent('#adv-state')).startsWith('⏳') && (await opts.isVisible('#btn-adv-restart')), 'C: Ustawienia — „przyznane, uruchom ponownie wtyczkę” + przycisk', (await opts.textContent('#adv-state')).slice(0, 60));
    const pre = await ctx.newPage();
    await pre.goto(C.chain.start);
    await new Promise((r) => setTimeout(r, 600));
    const preStats = await sw.evaluate(() => self.IonSEO.Advanced.stats.events);
    ok(preStats === 0, 'C: zachowanie Chromium potwierdzone — przed ponownym uruchomieniem zero zdarzeń webRequest (stąd komunikat w UI)', `zdarzeń: ${preStats}`);
    // Restart przeglądarki z tym samym profilem (chrome.runtime.reload() wtyczki
    // z --load-extension headless jej nie przywraca — sprawdzone, D-93).
    await ctx.close();
    ctx = await launchC();
    sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker', { timeout: 15000 }));
    const st2 = await sw.evaluate(async () => ({ attached: self.IonSEO.Advanced.isAttached(), has: await chrome.permissions.contains({ permissions: ['webRequest'] }), restart: (await chrome.storage.session.get('ionseo_adv_restart')).ionseo_adv_restart || false }));
    ok(st2.attached && st2.has && !st2.restart, 'C: po restarcie — uprawnienie zostaje, listenery od startu SW, bez flagi restartu', JSON.stringify(st2));
    const opts2 = await ctx.newPage();
    trackErrors(errors, opts2, 'options-C2');
    await opts2.goto(`chrome-extension://${extId}/options/options.html`);
    await opts2.waitForFunction(() => document.getElementById('adv-state').textContent.length > 0, null, { timeout: 4000 }).catch(() => null);
    ok((await opts2.textContent('#adv-state')).startsWith('✅') && !(await opts2.isVisible('#btn-adv-restart')), 'C: Ustawienia pokazują stan „włączony”');

    const target = await ctx.newPage();
    await target.bringToFront();
    const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0].id);
    const lastNav = (id) => sw.evaluate(async (t) => ((((await chrome.storage.session.get(`ionseo_hops_${t}`))[`ionseo_hops_${t}`]) || { chains: [] }).chains.filter((c) => c.kind === 'navigation').pop()) || null, id);
    const waitNav = async (pred, ms = 6000) => {
      const t0 = Date.now();
      let c = null;
      while (Date.now() - t0 < ms) {
        c = await lastNav(tabId);
        if (c && pred(c)) return c;
        await new Promise((r) => setTimeout(r, 100));
      }
      return c;
    };
    const badge = () => sw.evaluate((t) => chrome.action.getBadgeText({ tabId: t }), tabId);

    await target.goto(C.chain.start);
    let ch = await waitNav((c) => c.complete && c.hops.length >= 5);
    ok(ch && JSON.stringify(ch.hops.map((h) => h.status)) === JSON.stringify(C.chain.codes) && JSON.stringify(ch.hops.map((h) => h.url)) === JSON.stringify(C.chain.urls), 'C/Blink: kryterium v0.6.0 — nawigacja 301 → 302 → 307 → 308 → 200 odtworzona w 100% (adresy i kody)', ch && ch.hops.map((h) => h.status).join(','));
    ok(ch && ch.hops[0].headers.location === '/chain/b' && ch.hops.every((h) => typeof h.ms === 'number') && !ch.hops.some((h) => 'set-cookie' in h.headers), 'C/Blink: hopy z nagłówkami (Location) i czasem, bez Set-Cookie');
    ok((await badge()) === 'R4', 'C/Blink: badge „R4” przy nawigacji (F-HTTP-06)', await badge());
    await target.goto(C.noindex.start);
    await waitNav((c) => c.hops.length === 2 && c.hops[1].url.endsWith('/noindex/final'));
    ok((await badge()) === 'NI', 'C/Blink: badge „NI” (X-Robots-Tag noindex po 301)', await badge());
    await target.goto(C.seeOther.start);
    ch = await waitNav((c) => c.hops[0] && c.hops[0].status === 303);
    ok(ch && JSON.stringify(ch.hops.map((h) => h.status)) === '[303,200]', 'C/Blink: 303 See Other → 200');
    await target.goto(C.loop.start).catch(() => null);
    ch = await waitNav((c) => c.error);
    ok(ch && ch.hops.length >= 20 && ch.error && (await badge()) === 'LOOP', 'C/Blink: pętla — Chrome przerywa po 20 przekierowaniach (onErrorOccurred), hopy powtarzają adres → badge „LOOP”', ch && `${ch.hops.length} hopów, ${ch.error}, badge ${await badge()}`);
    if (C.mixed) {
      await target.goto(C.mixed.start).catch(() => null);
      ch = await waitNav((c) => c.hops.length === 3 && c.hops[2].url === C.mixed.urls[2]);
      ok(ch && JSON.stringify(ch.hops.map((h) => h.url)) === JSON.stringify(C.mixed.urls) && JSON.stringify(ch.hops.map((h) => h.status)) === JSON.stringify(C.mixed.codes), 'C/Blink: mieszany http → https → http (certyfikat lokalny) — wszystkie hopy', ch && ch.hops.map((h) => h.url).join(' '));
    }
    await target.goto(C.cross.start).catch(() => null);
    ch = await waitNav((c) => c.hops[0] && c.hops[0].url === C.cross.start && c.complete);
    ok(ch && ch.hops.length === 2 && ch.hops[1].hidden && ch.hops[1].status === null && !Object.keys(ch.hops[1].headers).length, 'C/Blink: hop na localhost (bez zgody) — tylko adres z Location, zero danych hosta', ch && JSON.stringify(ch.hops.map((h) => [h.url, h.status, !!h.hidden])));
    await target.goto(C.meta.start);
    await target.waitForURL(C.meta.final, { timeout: 5000 }).catch(() => null);
    await waitNav((c) => c.hops.at(-1).url === C.meta.final);
    const link = await sw.evaluate(async (t) => { const s = (await chrome.storage.session.get(`ionseo_hops_${t.id}`))[`ionseo_hops_${t.id}`]; const n = self.IonSEO.RedirectChain.navigationFor(s.chains, t.url); return n && n.links; }, { id: tabId, url: C.meta.final });
    ok(link && link.join(',') === 'client', 'C/Blink: meta refresh połączony jako przekierowanie klienta (initiator + ≤ 5 s)', JSON.stringify(link));
    await target.goto(C.js.start);
    await target.waitForURL(C.js.final, { timeout: 5000 }).catch(() => null);
    await waitNav((c) => c.hops.at(-1).url === C.js.final);
    const linkJs = await sw.evaluate(async (t) => { const s = (await chrome.storage.session.get(`ionseo_hops_${t.id}`))[`ionseo_hops_${t.id}`]; const n = self.IonSEO.RedirectChain.navigationFor(s.chains, t.url); return n && n.links; }, { id: tabId, url: C.js.final });
    ok(linkJs && linkJs.join(',') === 'client', 'C/Blink: przekierowanie JS (location.replace) połączone', JSON.stringify(linkJs));

    // Panel: karta ADV w HTTP + PPM „Śledź przekierowania linku” (żądanie z panelu, tabId −1).
    await target.goto(C.chain.start);
    await waitNav((c) => c.complete && c.hops.length >= 5 && c.hops[0].url === C.chain.start);
    const panel = await ctx.newPage();
    trackErrors(errors, panel, 'panel-C');
    await panel.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tabId}`);
    await panel.waitForFunction(() => window.IonPanel && window.IonPanel.state.analysis && window.IonPanel.state.analysis.hops && window.IonPanel.state.analysis.hops.hops, null, { timeout: 8000 }).catch(() => null);
    await openView(panel, 'http');
    const card = await panel.evaluate(() => ({ rows: document.querySelectorAll('#adv-hops tr[data-hop]').length, sum: document.getElementById('adv-summary').textContent }));
    ok(card.rows === 5 && card.sum.includes('301 → 302 → 307 → 308 → 200'), 'C/Blink: panel → HTTP → karta „Łańcuch przekierowań” (5 hopów)', JSON.stringify(card));
    // PPM trafia do panelu bocznego (bez ?tabId=, jak w B/S9).
    const side = await ctx.newPage();
    trackErrors(errors, side, 'side-C');
    await side.goto(`chrome-extension://${extId}/popup/popup.html`);
    await side.waitForFunction(() => window.IonPanel && window.IonPanel.ready);
    await side.evaluate(() => window.IonPanel.ready);
    await sw.evaluate(async (t) => { await self.IonSEO.ContextMenu.handleClick({ menuItemId: 'ion-seo-trace-link', frameId: 0, pageUrl: t.page, linkUrl: t.url }, { id: t.id, windowId: (await chrome.tabs.get(t.id)).windowId }); }, { id: tabId, url: C.chain.start, page: C.chain.urls[4] });
    await side.waitForFunction(() => window.IonPanel.state.urlCheck && (window.IonPanel.state.urlCheck.trace || (window.IonPanel.state.urlCheck.result && document.getElementById('urlcheck-status').textContent)), null, { timeout: 10000 }).catch(() => null);
    if (process.env.DEBUG_ADV) {
      const dbg = await side.evaluate(async (u) => JSON.stringify(await window.IonPanel.traceRedirects(u)).slice(0, 1500), C.chain.start);
      console.log('DEBUG trace', dbg, JSON.stringify(await sw.evaluate(() => ({ stats: self.IonSEO.Advanced.stats, st: self.IonSEO.Advanced.state() }))));
    }
    const tr = await side.evaluate(() => { const u = window.IonPanel.state.urlCheck; return { trace: u && u.trace ? u.trace.hops.map((h) => h.status) : null, status: document.getElementById('urlcheck-status').textContent }; });
    ok(tr.trace && JSON.stringify(tr.trace) === JSON.stringify(C.chain.codes), 'C/Blink: PPM „Śledź przekierowania linku” — webRequest widzi żądanie panelu, hopy 301 → … → 200', JSON.stringify(tr));
    await sw.evaluate(async (t) => { await self.IonSEO.ContextMenu.handleClick({ menuItemId: 'ion-seo-trace-link', frameId: 0, pageUrl: t.page, linkUrl: t.url }, { id: t.id, windowId: (await chrome.tabs.get(t.id)).windowId }); }, { id: tabId, url: C.meta.start, page: C.chain.urls[4] });
    await side.waitForFunction((u) => window.IonPanel.state.urlCheck && window.IonPanel.state.urlCheck.url === u && window.IonPanel.state.urlCheck.trace, C.meta.start, { timeout: 10000 }).catch(() => null);
    const trm = await side.evaluate(() => { const u = window.IonPanel.state.urlCheck; return u && u.trace ? u.trace.hops.map((h) => h.clientKind || h.status) : null; });
    ok(trm && trm.join(',') === 'meta-refresh,200', 'C/Blink: PPM — meta refresh w odpowiedzi prześledzony', JSON.stringify(trm));

    // Wyłączenie: uprawnienie oddane, listenery zdjęte, hopy usunięte, brak nowych zdarzeń.
    await opts2.bringToFront();
    await opts2.click('#adv-toggle');
    const off = await sw.evaluate(async () => {
      for (let i = 0; i < 50 && (await chrome.permissions.contains({ permissions: ['webRequest'] })); i++) await new Promise((r) => setTimeout(r, 100));
      await new Promise((r) => setTimeout(r, 300));
      const all = await chrome.storage.session.get(null);
      return { has: await chrome.permissions.contains({ permissions: ['webRequest'] }), api: typeof chrome.webRequest, attached: self.IonSEO.Advanced.isAttached(), hopsKeys: Object.keys(all).filter((k) => k.startsWith('ionseo_hops_')).length, adv: (await chrome.storage.local.get('ionseo_settings')).ionseo_settings.adv };
    });
    ok(!off.has && !off.attached && off.hopsKeys === 0 && off.adv === false, 'C/Blink: wyłączenie ADV → permissions.remove, listenery zdjęte, hopy usunięte, adv:false', JSON.stringify(off));
    const ev0 = await sw.evaluate(() => self.IonSEO.Advanced.stats.events);
    await target.goto(C.chain.start);
    await new Promise((r) => setTimeout(r, 800));
    const after = await sw.evaluate(async (t) => ({ events: self.IonSEO.Advanced.stats.events, key: !!(await chrome.storage.session.get(`ionseo_hops_${t}`))[`ionseo_hops_${t}`], badge: await chrome.action.getBadgeText({ tabId: t }) }), tabId);
    ok(after.events === ev0 && !after.key && after.badge === '', 'C/Blink: po wyłączeniu nawigacja z 4 przekierowaniami — zero zdarzeń, zapisu i badge', JSON.stringify(after));
    ok(errors.length === 0, 'C: brak błędów/ostrzeżeń konsoli w Ustawieniach i panelu', errors.join(' | '));
  } finally {
    await ctx.close();
    srv.close();
  }
}

// ---------------- v1.0.1: UX — układ menu narzędzi w wąskim panelu, zrzuty i pomiary przed/po ----------------
// UX_OUT=katalog (np. docs/ux) zapisuje zrzuty `<UX_TAG>-*.png` i `<UX_TAG>-metrics.json`;
// bez UX_OUT liczą się tylko asercje. Na v1.0.0 (bez menu) — same pomiary nawigacji.
const UX_WIDTHS = [280, 320, 360, 400, 480];
const UX_HEIGHTS = [500, 700, 900];

// Elementy wychodzące poza viewport w poziomie / poziome przewijanie dokumentu.
function layoutProbe(rootSel) {
  const root = rootSel ? document.querySelector(rootSel) : document.body;
  const vw = document.documentElement.clientWidth;
  const out = [];
  for (const el of root.querySelectorAll('*')) {
    if (el.closest('.ion-hidden, details:not([open]) > :not(summary), .ion-table-wrap, pre, .ion-source, .ion-subnav')) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (r.right > vw + 1 || r.left < -1) out.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${String(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className).split(' ')[0]} ${Math.round(r.left)}–${Math.round(r.right)}`);
  }
  const se = document.scrollingElement;
  return { hscroll: se.scrollWidth > se.clientWidth + 1, scrollWidth: se.scrollWidth, clientWidth: se.clientWidth, outside: out.slice(0, 5), outsideCount: out.length };
}

async function launcherProbe(panel) {
  return panel.evaluate(() => {
    const L = document.getElementById('launcher');
    const body = document.getElementById('launcher-results');
    const close = document.getElementById('btn-launcher-close');
    const search = document.getElementById('launcher-search');
    const vh = window.innerHeight;
    const vw = document.documentElement.clientWidth;
    const inView = (el) => { const r = el.getBoundingClientRect(); return r.top >= -1 && r.bottom <= vh + 1 && r.left >= -1 && r.right <= vw + 1 && r.width > 0; };
    for (const d of body.querySelectorAll('details')) d.open = true;
    const tiles = [...body.querySelectorAll('.ion-tiles:not(.compact) .ion-tile-main')];
    let reachable = 0;
    for (const t of tiles) { t.scrollIntoView({ block: 'nearest' }); if (inView(t)) reachable++; }
    body.scrollTop = 0;
    const small = [...L.querySelectorAll('button, input')].filter((b) => { const r = b.getBoundingClientRect(); return r.width && (r.height < 32 || r.width < 32); }).map((b) => b.className || b.id);
    const lr = L.getBoundingClientRect();
    return { closeVisible: inView(close), searchVisible: inView(search), tiles: tiles.length, reachable, bodyHScroll: body.scrollWidth > body.clientWidth + 1, coversPanel: lr.top <= 0 && lr.left <= 0 && lr.right >= vw - 1 && lr.bottom >= vh - 1, zTop: document.elementFromPoint(vw / 2, Math.min(vh - 5, 60)) && L.contains(document.elementFromPoint(vw / 2, Math.min(vh - 5, 60))), small: [...new Set(small)].slice(0, 6), columns: getComputedStyle(body.querySelector('.ion-tiles:not(.compact)')).gridTemplateColumns.split(' ').length };
  });
}

async function uxMetrics(panel, view) {
  return panel.evaluate((v) => {
    const sec = document.getElementById(`view-${v}`);
    window.scrollTo(0, 0);
    const top = sec.getBoundingClientRect().top;
    const nav = ['#nav-bar', '#nav-sub'].map((q) => document.querySelector(q)).filter((n) => n && n.offsetParent !== null).reduce((h, n) => h + n.getBoundingClientRect().height, 0);
    const docH = document.scrollingElement.scrollHeight;
    const small = [...sec.querySelectorAll('button, select, input:not([type=hidden]), summary')].filter((b) => { const r = b.getBoundingClientRect(); return r.width && r.height && r.height < 24; }).length;
    return { contentTop: Math.round(top), navHeight: Math.round(nav), height: docH, scrolls: Math.max(0, Math.ceil(docH / window.innerHeight) - 1), smallTargets: small };
  }, view);
}

async function partUx(port) {
  const tag = process.env.UX_TAG || `v${VERSION}`;
  const out = process.env.UX_OUT ? path.resolve(process.env.UX_OUT) : null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const shot = async (page, name, full) => { if (out) await page.screenshot({ path: path.join(out, `${tag}-${name}.png`), fullPage: !!full }); };
  console.log(`\n— UX (${tag}): menu narzędzi w wąskim panelu, zrzuty i pomiary —`);
  const { ctx, sw, extId } = await launch(makeTestCopy());
  const metrics = { tag, version: VERSION, views: {}, launcher: [], tools: [] };
  try {
    await sw.evaluate(() => chrome.storage.local.set({ ionseo_privacy_accepted: true, ionseo_nav: { intro: true } }));
    const target = await ctx.newPage();
    await target.setViewportSize({ width: 1000, height: 900 });
    await target.goto(`http://127.0.0.1:${port}/problemy`);
    await target.bringToFront();
    const tab = await activeTab(sw);
    const panel = await ctx.newPage();
    const errors = [];
    trackErrors(errors, panel, 'panel-ux');
    await panel.setViewportSize({ width: 400, height: 860 });
    await panel.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tab.id}`);
    await panel.waitForFunction(() => window.IonPanel && window.IonPanel.state.analysis, null, { timeout: 10000 });
    const hasLauncher = await panel.evaluate(() => !!document.getElementById('launcher'));
    for (const v of ['overview', 'audit', 'links', 'schema', 'tools']) {
      await openView(panel, v);
      await panel.waitForTimeout(150);
      if (await panel.isVisible('#launcher').catch(() => false)) await panel.keyboard.press('Escape');
      metrics.views[v] = await uxMetrics(panel, v);
      await shot(panel, `10-${v}-400-fold`);
    }
    const ov = metrics.views.overview;
    console.log(`   nawigacja: ${ov.navHeight} px, treść od ${ov.contentTop} px; przewinięcia: ${Object.entries(metrics.views).map(([k, m]) => `${k} ${m.scrolls}`).join(', ')}`);
    if (hasLauncher) {
      ok(ov.navHeight <= 80, `UX-2: nawigacja ≤ 80 px w panelu 400 px`, `${ov.navHeight} px (v0.6.0: 131 px)`);
      for (const theme of ['light', 'dark']) {
        await sw.evaluate((th) => chrome.storage.local.get('ionseo_settings').then((r) => chrome.storage.local.set({ ionseo_settings: Object.assign({}, r.ionseo_settings, { theme: th }) })), theme);
        await panel.waitForFunction((th) => document.documentElement.dataset.theme === th, theme, { timeout: 3000 });
        for (const w of UX_WIDTHS) {
          for (const h of UX_HEIGHTS) {
            await panel.setViewportSize({ width: w, height: h });
            await openView(panel, 'overview');
            const base = await panel.evaluate(layoutProbe, null);
            await panel.click('#btn-launcher');
            await panel.waitForSelector('#launcher:not(.ion-hidden)');
            const lp = await launcherProbe(panel);
            const lay = await panel.evaluate(layoutProbe, '#launcher');
            metrics.launcher.push({ theme, w, h, base: { hscroll: base.hscroll, outside: base.outsideCount }, ...lp, outside: lay.outsideCount });
            const good = !base.hscroll && !base.outsideCount && !lp.bodyHScroll && !lay.outsideCount && lp.closeVisible && lp.searchVisible && lp.reachable === lp.tiles && lp.coversPanel && lp.zTop && (w >= 320 || lp.columns === 1);
            if (!good || (h === 700 && theme === 'light') || (w === 280 && h === 500)) ok(good, `menu narzędzi ${w}×${h} (${theme}): bez poziomego przewijania, ✕ i szukaj widoczne, ${lp.reachable}/${lp.tiles} kafli osiągalnych, ${lp.columns} kol.`, JSON.stringify({ base: base.outside, out: lay.outside, small: lp.small }));
            if ((h === 700 || (w === 280 && h === 500)) && theme === 'light') await shot(panel, `80-launcher-${w}x${h}`);
            if (w === 400 && h === 700 && theme === 'dark') await shot(panel, `81-launcher-dark-400x700`);
            if (w === 400 && h === 700 && theme === 'light') {
              await panel.fill('#launcher-search', 'robots');
              await shot(panel, '82-palette-400x700');
            }
            await panel.keyboard.press('Escape');
            await panel.waitForSelector('#launcher.ion-hidden', { state: 'attached' });
            if (h === 700) {
              await openView(panel, 'tools');
              const tp = await panel.evaluate(layoutProbe, '#view-tools');
              metrics.tools.push({ theme, w, outside: tp.outsideCount, hscroll: tp.hscroll });
              ok(!tp.hscroll && !tp.outsideCount, `widok Narzędzia ${w} px (${theme}): nic poza ekranem`, tp.outside.join(' | '));
              if (theme === 'light' && (w === 280 || w === 400)) await shot(panel, `83-tools-${w}`);
            }
          }
        }
      }
      await sw.evaluate(() => chrome.storage.local.get('ionseo_settings').then((r) => chrome.storage.local.set({ ionseo_settings: Object.assign({}, r.ionseo_settings, { theme: 'auto' }) })));
      // Pełna karta: lewy pasek, bez nakładki.
      const full = await ctx.newPage();
      await full.setViewportSize({ width: 1280, height: 900 });
      await full.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tab.id}`);
      await full.waitForFunction(() => window.IonPanel && window.IonPanel.state.analysis, null, { timeout: 10000 });
      const fp = await full.evaluate(() => ({ side: document.querySelectorAll('#nav-side .ion-side-item').length, sideVisible: !!document.getElementById('nav-side').offsetParent, launchBtn: !!document.getElementById('btn-launcher').offsetParent }));
      ok(fp.side === 22 && fp.sideVisible && !fp.launchBtn, 'pełna karta 1280 px: lewy pasek (22 widoki, v1.2.0: + HAR, Prywatność; v1.4.0: + SERP), bez przycisku ☰', JSON.stringify(fp));
      await shot(full, '20-overview-1280-fold');
      await full.close();
    }
    await panel.setViewportSize({ width: 400, height: 860 });
    // Duża strona i wyzwanie WAF (te same sceny co w audycie).
    await target.goto(`http://127.0.0.1:${port}/big/3000`);
    await panel.waitForFunction(() => window.IonPanel.state.analysis && /\/big\//.test(window.IonPanel.state.analysis.scan.url), null, { timeout: 15000 });
    for (const v of ['links', 'headings']) {
      const t0 = Date.now();
      await openView(panel, v);
      await panel.waitForTimeout(50);
      metrics.views[`big-${v}`] = Object.assign(await uxMetrics(panel, v), { switchMs: Date.now() - t0 });
      await shot(panel, `40-big-${v}-400-fold`);
    }
    await target.goto(`http://127.0.0.1:${port}/ssr/challenge`);
    await panel.waitForFunction(() => window.IonPanel.state.analysis && /challenge/.test(window.IonPanel.state.analysis.scan.url), null, { timeout: 10000 });
    await openView(panel, 'render');
    await panel.evaluate(() => window.IonPanel.runSsr({ force: true }));
    await panel.waitForFunction(() => window.IonPanel.ssrFor(), null, { timeout: 10000 });
    const unrel = await panel.evaluate(() => ({ card: !!document.getElementById('ssr-unreliable') && !document.getElementById('ssr-unreliable').classList.contains('ion-hidden'), botVisible: !!document.getElementById('ssr-bot') && !!document.getElementById('ssr-bot').offsetParent }));
    if (hasLauncher) ok(unrel.card && !unrel.botVisible, 'MS-01 (Blink): strona-wyzwanie → „Wynik niewiarygodny”, bez czerwonego „Ryzyko wysokie”', JSON.stringify(unrel));
    metrics.unreliable = unrel;
    await shot(panel, '54-ssr-error-challenge-400', true);
    if (out) fs.writeFileSync(path.join(out, `${tag}-metrics.json`), JSON.stringify(metrics, null, 2));
    ok(errors.length === 0, 'UX: brak błędów konsoli panelu', errors.slice(0, 3).join(' | '));
  } finally {
    await ctx.close();
  }
}


// ---------------- D: v1.1.0 — zasoby, cache, ciasteczka, HAR-lite, „Wyłącz JS” ----------------
// Kopia testowa: host_permissions http(s)://127.0.0.1 i opcjonalne uprawnienia
// cookies / browsingData / declarativeNetRequestWithHostAccess przeniesione do
// `permissions` (headless nie zatwierdza okna zgody — jak w poprzednich sprintach, D-26).
function makeSiteDataCopy() {
  const dir = path.join(path.dirname(EXT), `${path.basename(EXT)}-sitedata`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync(EXT, dir, { recursive: true });
  const mf = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  mf.host_permissions = ['http://127.0.0.1/*', 'https://127.0.0.1/*'];
  const moved = ['cookies', 'browsingData', 'declarativeNetRequestWithHostAccess'];
  mf.permissions = mf.permissions.concat(moved);
  mf.optional_permissions = mf.optional_permissions.filter((p) => !moved.includes(p));
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(mf, null, 2));
  return dir;
}

async function confirmYes(panel, box) {
  await panel.waitForSelector(`${box} [data-confirm="yes"]`, { timeout: 5000 });
  await panel.click(`${box} [data-confirm="yes"]`);
}

async function partD() {
  console.log('\n— D: v1.1.0 — zasoby, cache, ciasteczka (HttpOnly), HAR-lite, „Wyłącz JS” (kopia z uprawnieniami) —');
  const { startSiteDataServer, SECRET } = require(path.join(__dirname, '..', 'tests', 'server', 'siteDataServer.js'));
  const srv = await startSiteDataServer();
  const dir = makeSiteDataCopy();
  const userDataDir = fs.mkdtempSync(path.join(path.dirname(dir), 'profile-'));
  const downloads = fs.mkdtempSync(path.join(path.dirname(dir), 'dl-'));
  const ctx = await chromium.launchPersistentContext(userDataDir, { executablePath: exe, headless: true, ignoreHTTPSErrors: true, acceptDownloads: true, downloadsPath: downloads, args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`, '--ignore-certificate-errors'] });
  const errors = [];
  try {
    const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker', { timeout: 15000 }));
    const extId = new URL(sw.url()).host;
    await sw.evaluate(() => chrome.storage.local.set({ ionseo_privacy_accepted: true }));
    const apis = await sw.evaluate(() => ({ cookies: typeof chrome.cookies, bd: typeof chrome.browsingData, dnr: typeof chrome.declarativeNetRequest }));
    ok(apis.cookies === 'object' && apis.bd === 'object' && apis.dnr === 'object', 'D: kopia testowa — chrome.cookies, browsingData, declarativeNetRequest dostępne', JSON.stringify(apis));
    const target = await ctx.newPage();
    await target.setViewportSize({ width: 1000, height: 800 });
    // Zasoby i cache po HTTP (Chrome nie cache'uje HTTPS z błędem certyfikatu); drugie wejście = nawigacja, nie reload.
    await target.goto(`${srv.httpBase}/ck/`);
    await target.waitForFunction(() => window.__swReady === true, null, { timeout: 8000 }).catch(() => null);
    await target.goto(`${srv.httpBase}/ck/`);
    await target.waitForLoadState('load');
    await target.bringToFront();
    const tab = await activeTab(sw);
    const panel = await ctx.newPage();
    trackErrors(errors, panel, 'panel-D');
    await panel.setViewportSize({ width: 420, height: 900 });
    await panel.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tab.id}`);
    await panel.waitForFunction(() => window.IonPanel && window.IonPanel.state.analysis, null, { timeout: 10000 });

    // --- Zasoby (F-RES-01…05) ---
    await openView(panel, 'resources');
    await panel.waitForFunction(() => window.IonPanel.resFor(), null, { timeout: 8000 });
    const R = await panel.evaluate(() => { const A = window.IonPanel.resFor().analysis; return { req: A.totals.requests, dup: A.issues.duplicates.map((d) => d.url), unc: A.issues.uncompressed.map((d) => d.url), over: A.issues.oversized.map((d) => d.url), lazy: A.issues.noLazy.map((d) => d.url), block: A.issues.blocking.length, wf: A.waterfall.length }; });
    ok(R.req >= 6 && R.wf >= 6, 'D: Zasoby — Resource Timing w Blinku (dokument + zasoby)', JSON.stringify(R).slice(0, 200));
    ok(R.dup.some((u) => u.endsWith('app.3f9a1c2b.js')) && R.unc.some((u) => u.endsWith('plain.js')) && R.over.some((u) => u.endsWith('big.png')) && R.lazy.some((u) => u.endsWith('low.png')) && R.block >= 2, 'D: duplikat <script>, plik bez kompresji, obraz 400×400 jako 100×100, brak lazy-load, zasoby blokujące', JSON.stringify(R));
    await panel.evaluate(() => [...document.querySelectorAll('#res-waterfall .ion-wf-row')].find((li) => li.textContent.includes('big.png')).click());
    await new Promise((r) => setTimeout(r, 400));
    const ov = await overlayState(sw, tab.id);
    ok(ov && ov.counts.resources === 1, 'D: wodospad — klik zasobu → podświetlenie <img> na stronie (Blink)', JSON.stringify(ov && ov.counts));
    const dl1 = panel.waitForEvent('download', { timeout: 8000 }).catch(() => null);
    await panel.click('[data-export-bar="requests"] [data-format="csv"]');
    const d1 = await dl1;
    const csv = d1 ? fs.readFileSync(await d1.path(), 'utf8') : '';
    ok(csv.includes('big.png') && csv.includes('plain.js'), 'D: HAR-lite — CSV listy żądań zapisany przez chrome.downloads');

    // --- Cache (F-CCH-02/03/05/06) ---
    await openView(panel, 'cache');
    await panel.waitForFunction(() => window.IonPanel.cacheFor(), null, { timeout: 8000 });
    await panel.click('#btn-cache-headers');
    await panel.waitForFunction(() => window.IonPanel.cacheFor() && window.IonPanel.cacheFor().analysis.checked >= 3, null, { timeout: 10000 }).catch(() => null);
    const C = await panel.evaluate(() => { const A = window.IonPanel.cacheFor().analysis; return { counts: A.counts, ids: A.findings.map((f) => f.id), checked: A.checked }; });
    ok(C.counts.cache + C.counts.revalidated >= 1, 'D: F-CCH-02 — przy drugim wejściu zasoby z cache przeglądarki', JSON.stringify(C.counts));
    ok(C.ids.includes('cch-static-short') && C.ids.includes('cch-static-no-store'), 'D: F-CCH-03 — nagłówki (HEAD) → krótki cache CSS, no-store JS', C.ids.join(','));
    await panel.click('#btn-cache-sw');
    await panel.waitForSelector('#cache-sw [data-sw-scope]', { timeout: 5000 }).catch(() => null);
    const swRows = await panel.$$eval('#cache-sw [data-sw-scope]', (b) => b.length);
    const cs = await panel.textContent('#cache-sw');
    ok(swRows === 1 && cs.includes('ion-test-v1'), 'D: F-CCH-05 — Service Worker strony i Cache Storage', cs.slice(0, 160));
    await panel.click('#cache-sw [data-sw-scope]');
    await confirmYes(panel, '#cache-sw-confirm');
    await panel.waitForFunction(() => document.getElementById('cache-sw-status').textContent.includes('1'), null, { timeout: 5000 }).catch(() => null);
    const regs = await target.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length);
    ok(regs === 0, 'D: „Wyrejestruj” po potwierdzeniu — SW usunięty w Blinku', `rejestracje: ${regs}`);
    await panel.click('#btn-cache-cw');
    await confirmYes(panel, '#cache-cw-confirm');
    await panel.waitForFunction(() => document.querySelectorAll('#cache-cw tr').length >= 8, null, { timeout: 40000 }).catch(() => null);
    const cw = await panel.$$eval('#cache-cw tr', (tr) => tr.map((r) => r.textContent));
    ok(cw.length >= 8 && (await panel.textContent('#cache-cw')).includes('browsingData'), 'D: F-CCH-06 — zimny (browsingData: HTTP cache originu) vs ciepły start', cw.slice(1, 4).join(' | '));

    // --- Ciasteczka (F-CKI-01…05): HTTPS (Secure, SameSite=None wymagają bezpiecznego kontekstu) ---
    await target.goto(`${srv.base}/ck/`);
    await target.waitForLoadState('load');
    await panel.waitForFunction((b) => window.IonPanel.state.scan && window.IonPanel.state.scan.url.startsWith(b) && !window.IonPanel.state.analyzing, srv.base, { timeout: 10000 });
    await openView(panel, 'cookies');
    await panel.waitForFunction(() => window.IonPanel.cookiesFor() && window.IonPanel.cookiesFor().source === 'api', null, { timeout: 8000 });
    const K = await panel.evaluate(() => window.IonPanel.cookiesFor().analysis.rows.map((r) => ({ n: r.name, h: r.httpOnly, s: r.secure, ss: r.sameSite, c: r.category, f: r.findings.map((x) => x.id) })));
    const sid = K.find((x) => x.n === 'sid');
    ok(sid && sid.h && sid.s && sid.ss === 'strict', 'D: F-CKI-01 — HttpOnly + Secure + SameSite=Strict z chrome.cookies', JSON.stringify(sid));
    const ga = K.find((x) => x.n === '_ga');
    ok(ga && ga.c === 'analytics' && ga.f.includes('cki-no-samesite') && ga.f.includes('cki-no-secure'), 'D: F-CKI-02/03 — _ga = analityka, brak SameSite i Secure na https', JSON.stringify(ga));
    ok(!(await panel.textContent('#cki-table')).includes(SECRET), 'D: wartości zamaskowane w tabeli');
    await panel.click('#btn-cki-clear');
    await confirmYes(panel, '#cki-confirm');
    const gone = await sw.evaluate(async () => { for (let i = 0; i < 40; i++) { const l = await chrome.cookies.getAll({ domain: '127.0.0.1' }); if (!l.length) return true; await new Promise((r) => setTimeout(r, 100)); } return false; });
    ok(gone, 'D: „Wyczyść ciasteczka tej domeny” po potwierdzeniu — usunięte także HttpOnly');
    const session = await sw.evaluate(async () => JSON.stringify(await chrome.storage.session.get(null)));
    const local = await sw.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)));
    ok(session.includes(SECRET) && !local.includes(SECRET), 'D: kopia do cofnięcia tylko w storage.session, wartości NIE w storage.local');
    await panel.waitForSelector('#btn-cki-undo', { state: 'visible', timeout: 5000 });
    await panel.click('#btn-cki-undo');
    const back = await sw.evaluate(async (secret) => { for (let i = 0; i < 40; i++) { const c = (await chrome.cookies.getAll({ domain: '127.0.0.1', name: 'sid' }))[0]; if (c) return { v: c.value === secret, h: c.httpOnly, s: c.secure, ss: c.sameSite }; await new Promise((r) => setTimeout(r, 100)); } return null; }, SECRET);
    ok(back && back.v && back.h && back.s && back.ss === 'strict', 'D: „Cofnij” — przywrócone HttpOnly z wartością i atrybutami', JSON.stringify(back));
    srv.log.length = 0;
    await target.reload();
    await target.waitForLoadState('load');
    ok(srv.log.some((l) => l.path === '/ck/' && l.cookie.includes(`sid=${SECRET}`)), 'D: przeglądarka wysyła przywrócone ciasteczko HttpOnly w żądaniu do serwera', srv.log.map((l) => l.cookie).join(' | ').slice(0, 120));

    await panel.waitForFunction(() => window.IonPanel.state.analysis && !window.IonPanel.state.analyzing, null, { timeout: 10000 });
    await openView(panel, 'cookies');
    await panel.waitForFunction(() => window.IonPanel.cookiesFor(), null, { timeout: 8000 });
    srv.log.length = 0;
    await panel.click('#btn-clean-run');
    await confirmYes(panel, '#clean-confirm');
    await panel.waitForFunction(() => document.querySelectorAll('#clean-compare tr').length >= 9, null, { timeout: 40000 }).catch(() => null);
    const cleanRows = await panel.$$eval('#clean-compare tr', (tr) => tr.map((r) => [...r.children].map((c) => c.textContent)));
    const track = cleanRows.find((r) => r[0].includes('analityka'));
    const banner = cleanRows.find((r) => r[0].includes('Baner'));
    ok(cleanRows.length >= 9 && track && Number(track[2]) >= 1 && banner && !banner[2].includes('nie wykryto'), 'D: F-CKI-05 — tryb czysty: po czystym wejściu ciasteczko śledzące przed zgodą i baner wykryte', JSON.stringify([track, banner]));
    const cleanReq = srv.log.filter((l) => l.path === '/ck/');
    ok(cleanReq.length >= 1 && cleanReq[0].cookie === '', 'D: tryb czysty — przeładowanie poszło do serwera BEZ ciasteczek (jak nowy użytkownik)', JSON.stringify(cleanReq.slice(0, 2)));
    await panel.click('#btn-clean-restore');
    await confirmYes(panel, '#clean-confirm');
    const restored = await sw.evaluate(async () => { for (let i = 0; i < 60; i++) { const c = (await chrome.cookies.getAll({ domain: '127.0.0.1', name: 'sid' }))[0]; if (c && c.httpOnly) return true; await new Promise((r) => setTimeout(r, 100)); } return false; });
    ok(restored, 'D: „Przywróć poprzedni stan” — HttpOnly z powrotem');

    // --- „Wyłącz JS na tej karcie” (F-DEV-06) ---
    await target.goto(`${srv.base}/js/`);
    await target.waitForLoadState('load');
    ok((await target.title()) === 'JS', 'D: przed — skrypt inline działa (strona z własnym CSP)');
    await panel.waitForFunction(() => window.IonPanel.state.analysis && !window.IonPanel.state.analyzing && window.IonPanel.state.scan && window.IonPanel.state.scan.url.includes('/js/'), null, { timeout: 10000 });
    await openView(panel, 'tools');
    await panel.click('#btn-jsoff');
    await new Promise((r) => setTimeout(r, 1500));
    await target.waitForLoadState('load');
    const off = await target.evaluate(() => ({ title: document.title, ext: document.getElementById('out').textContent, ns: !!document.getElementById('ns'), frame: (() => { try { return document.getElementById('fr').contentDocument.title; } catch { return 'x'; } })() }));
    ok(off.title === 'NOJS' && off.ext === 'serwer' && off.frame !== 'FJS', 'D: JS wyłączony — inline, zewnętrzny i ramka bez JS (CSP z reguły DNR obok CSP strony)', JSON.stringify(off));
    ok(!off.ns, 'D: <noscript> NIE jest pokazywany (udokumentowane ograniczenie — widok bez JS: sandbox SSR)');
    const rules = await sw.evaluate(async () => (await chrome.declarativeNetRequest.getSessionRules()).map((r) => r.condition.tabIds));
    const badge = await sw.evaluate(async (id) => chrome.action.getBadgeText({ tabId: id }), tab.id);
    ok(rules.length === 1 && rules[0][0] === tab.id && badge === 'NOJS', 'D: jedna reguła sesyjna dla tej karty + badge NOJS', JSON.stringify({ rules, badge }));
    ok(await panel.isVisible('#jsoff-bar'), 'D: wskaźnik „JS wyłączony” w panelu');
    await panel.waitForFunction(() => window.IonPanel.state.analysis && !window.IonPanel.state.analyzing, null, { timeout: 10000 }).catch(() => null);
    ok(await panel.evaluate(() => !!window.IonPanel.state.analysis), 'D: analiza strony bez JS działa (content scripty wtyczki nie podlegają CSP strony)');
    const other = await ctx.newPage();
    await other.goto(`${srv.base}/js/`);
    ok((await other.title()) === 'JS', 'D: inna karta tej samej strony — JS działa (reguła tylko dla jednej karty)');
    await other.close();
    await panel.click('#btn-jsoff-bar-on');
    await new Promise((r) => setTimeout(r, 1500));
    await target.waitForLoadState('load');
    ok((await target.title()) === 'JS', 'D: „Włącz JS” → reguła usunięta, po przeładowaniu JS działa');
    await panel.click('#btn-jsoff');
    await new Promise((r) => setTimeout(r, 1200));
    await target.close();
    const after = await sw.evaluate(async () => { for (let i = 0; i < 30; i++) { const n = (await chrome.declarativeNetRequest.getSessionRules()).length; if (!n) return 0; await new Promise((r) => setTimeout(r, 100)); } return (await chrome.declarativeNetRequest.getSessionRules()).length; });
    ok(after === 0, 'D: zamknięcie karty → reguła „bez JS” usunięta automatycznie');
    ok(errors.length === 0, 'D: brak błędów konsoli panelu', errors.slice(0, 3).join(' | '));
  } finally {
    await ctx.close();
    await srv.close();
  }
}

// ---------------- E: v1.2.0 — HAR 1.2, cache przez webRequest, Prywatność / RODO, F-RES-06 ----------------
// Kopia testowa: host_permissions http://127.0.0.1 + https://*/* (atrapy trackerów
// pod prawdziwymi nazwami, --host-resolver-rules → 127.0.0.1, nic nie wychodzi z
// maszyny) i webRequest przeniesione do `permissions` (D-93: uprawnienie przyznane
// w trakcie działania nie dostarcza zdarzeń do restartu — tu chodzi o samą ścieżkę
// HAR/cache, przyznawanie sprawdza przebieg C). Paczka wydawnicza bez zmian.
function makeV12Copy() {
  const dir = path.join(path.dirname(EXT), `${path.basename(EXT)}-v12`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync(EXT, dir, { recursive: true });
  const mf = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  mf.host_permissions = ['http://127.0.0.1/*', 'https://*/*'];
  mf.permissions = mf.permissions.concat(['webRequest']);
  mf.optional_permissions = mf.optional_permissions.filter((p) => p !== 'webRequest');
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(mf, null, 2));
  return dir;
}

async function partE() {
  console.log('\n— E: v1.2.0 — HAR 1.2 (redakcja, import, porównanie), cache przez webRequest, Prywatność / RODO, zasoby przed zgodą —');
  const { startPrivacyServer, SECRET } = require(path.join(__dirname, '..', 'tests', 'server', 'privacyServer.js'));
  const srv = await startPrivacyServer();
  const dir = makeV12Copy();
  const userDataDir = fs.mkdtempSync(path.join(path.dirname(dir), 'profile-'));
  const downloads = fs.mkdtempSync(path.join(path.dirname(dir), 'dl-'));
  const ctx = await chromium.launchPersistentContext(userDataDir, { executablePath: exe, headless: true, ignoreHTTPSErrors: true, acceptDownloads: true, downloadsPath: downloads, args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`, '--ignore-certificate-errors', `--host-resolver-rules=${srv.hostRules}`] });
  const errors = [];
  try {
    const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker', { timeout: 15000 }));
    const extId = new URL(sw.url()).host;
    await sw.evaluate(async () => {
      await chrome.storage.local.set({ ionseo_privacy_accepted: true, ionseo_nav: { intro: true } });
      await self.IonSEO.Storage.updateSettings({ adv: true });
    });
    const st = await sw.evaluate(async () => { for (let i = 0; i < 40 && !self.IonSEO.Advanced.isAttached(); i++) await new Promise((r) => setTimeout(r, 100)); return { attached: self.IonSEO.Advanced.isAttached() }; });
    ok(st.attached, 'E: tryb zaawansowany — listenery webRequest aktywne', JSON.stringify(st));

    // --- Prywatność / RODO + F-RES-06 ---
    const target = await ctx.newPage();
    await target.setViewportSize({ width: 1000, height: 800 });
    await target.goto(`${srv.base}/p/`);
    await target.waitForLoadState('load');
    await new Promise((r) => setTimeout(r, 800)); // piksel GA z gtag/js
    await target.bringToFront();
    const tab = await activeTab(sw);
    const panel = await ctx.newPage();
    trackErrors(errors, panel, 'panel-E');
    await panel.setViewportSize({ width: 420, height: 900 });
    await panel.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tab.id}`);
    await panel.waitForFunction(() => window.IonPanel && window.IonPanel.state.analysis, null, { timeout: 10000 });
    const logBefore = srv.log.length;
    await openView(panel, 'privacy');
    await panel.waitForFunction(() => window.IonPanel.privacyFor(), null, { timeout: 10000 });
    const PR = await panel.evaluate(() => { const R = window.IonPanel.privacyFor().report; return { ids: R.items.map((x) => `${x.id}:${x.level}`), vendors: R.cmp.vendors.map((v) => v.id), tcf: R.cmp.tcf, defaults: R.cmp.consentMode.defaults.length, gcs: R.consentSignals.map((g) => g.gcs), trackers: R.trackers.rows.map((r) => r.host), bc: R.beforeConsent }; });
    ok(PR.vendors.includes('cookiebot') && PR.tcf && PR.defaults >= 1, 'E: F-GDPR-01 — Cookiebot (DOM + skrypt), __tcfapi i Consent Mode z sondy MAIN w Blinku', JSON.stringify(PR.vendors));
    ok(PR.gcs.includes('G100') && PR.trackers.includes('www.google-analytics.com') && PR.trackers.includes('mc.yandex.ru'), 'E: F-GDPR-05 — trackery z Resource Timing (atrapy pod prawdziwymi nazwami), gcs=G100', JSON.stringify(PR.trackers));
    ok(PR.ids.includes('hyg-pii-third:risk') && PR.ids.includes('frm-prechecked:risk') && PR.ids.includes('doc-company:fact') && PR.ids.some((x) => x.startsWith('trf-')), 'E: F-GDPR-06/07/08/09 — transfery, zgoda zaznaczona domyślnie, NIP, e-mail w adresie do strony trzeciej', PR.ids.join(','));
    ok(PR.bc.status === 'no-interaction' && PR.bc.confidence === 'high' && PR.bc.needConsent.some((r) => r.host === 'www.google-analytics.com') && PR.ids.includes('trk-before-consent:risk'), 'E: F-RES-06 — Event Timing w Blinku: bez interakcji z kartą, baner widoczny → usługi przed zgodą (pewność wysoka)', JSON.stringify({ s: PR.bc.status, c: PR.bc.confidence, n: PR.bc.needConsent.map((r) => r.host) }));
    ok(!srv.log.slice(logBefore).some((l) => l.path.startsWith('/p/polityka')), 'E: odczyt bez kliknięcia nie pobiera polityki');
    await panel.click('#btn-prv-policy');
    await panel.waitForFunction(() => window.IonPanel.privacyFor().policy, null, { timeout: 8000 }).catch(() => null);
    const pol = srv.log.slice(logBefore).filter((l) => l.path.startsWith('/p/polityka'));
    ok(pol.length === 1 && (await panel.textContent('#prv-policy')).includes('skarg'), 'E: „Sprawdź treść polityki” — jedno żądanie do tej samej domeny, sekcje w UI', JSON.stringify(pol));
    // Prawdziwa interakcja z kartą → wpis first-input; żądania po niej nie są liczone.
    await target.bringToFront();
    await target.click('h1');
    await new Promise((r) => setTimeout(r, 300));
    await target.evaluate(() => { const port = new URL(document.querySelector('script[src*="cookiebot"]').src).port; const i = new Image(); i.src = `https://connect.facebook.net:${port}/after-click.gif`; document.body.appendChild(i); });
    await new Promise((r) => setTimeout(r, 500));
    await panel.click('#btn-prv-run');
    await panel.waitForFunction(() => window.IonPanel.privacyFor() && window.IonPanel.privacyFor().report.beforeConsent.status === 'interaction', null, { timeout: 8000 }).catch(() => null);
    const bc2 = await panel.evaluate(() => { const b = window.IonPanel.privacyFor().report.beforeConsent; return { s: b.status, cutoff: b.cutoff, type: b.inputType, hosts: b.rows.map((r) => r.host), all: window.IonPanel.privacyFor().report.trackers.rows.map((r) => r.host) }; });
    ok(bc2.s === 'interaction' && bc2.cutoff > 0 && /pointer|mouse|click/.test(bc2.type) && bc2.all.includes('connect.facebook.net') && !bc2.hosts.includes('connect.facebook.net'), 'E: F-RES-06 — klik w stronę = granica (first-input); żądanie po kliknięciu poza listą „przed zgodą”', JSON.stringify(bc2));
    await panel.bringToFront();
    const dlm = panel.waitForEvent('download', { timeout: 8000 }).catch(() => null);
    await panel.click('[data-export-bar="privacy"] [data-format="md"]');
    const dm = await dlm;
    const md = dm ? fs.readFileSync(await dm.path(), 'utf8') : '';
    ok(md.includes('To nie jest porada prawna') && md.includes('## Zasoby przed zgodą') && !md.includes('jan@example.com'), 'E: raport Markdown przez chrome.downloads — zastrzeżenie, zasoby przed zgodą, bez e-maila');

    // --- HAR 1.2 (F-HAR-01/02) i cache przez webRequest (F-CCH-01) ---
    await target.goto(`${srv.base}/p/cache`);
    await target.waitForFunction(() => window.__done === true, null, { timeout: 8000 }).catch(() => null);
    await panel.waitForFunction((b) => window.IonPanel.state.scan && window.IonPanel.state.scan.url.startsWith(`${b}/p/cache`) && !window.IonPanel.state.analyzing, srv.base, { timeout: 10000 });
    await openView(panel, 'har');
    await panel.waitForFunction(() => document.getElementById('har-mode').textContent.length > 0, null, { timeout: 5000 }).catch(() => null);
    ok(!(await panel.textContent('#har-mode')).includes('ograniczeniami'), 'E: HAR — tryb pełny (webRequest aktywny)', (await panel.textContent('#har-mode')).slice(0, 80));
    await panel.click('#btn-har-record');
    await panel.waitForFunction(() => window.IonPanel.state.har && window.IonPanel.state.har.items.length >= 1, null, { timeout: 45000 }).catch(() => null);
    const H1 = await panel.evaluate(() => { const it = window.IonPanel.state.har.items[0]; const e = it.har.log.entries; const find = (p) => e.find((x) => x.request.url.includes(p)); const hv = (x, n, side) => ((x && x[side].headers) || []).filter((h) => h.name.toLowerCase() === n).map((h) => h.value); return { urls: e.map((x) => `${x.request.url.replace(/^https?:\/\/[^/]+/, '')} ${x.response.status} ${x._resourceType || ''}`), n: e.length, limited: it.limited, version: it.har.log.version, css: hv(find('/p/a.css'), 'etag', 'response'), cc: hv(find('/p/a.css'), 'cache-control', 'response'), vary: hv(find('/p/a.css'), 'vary', 'response'), auth: hv(find('/p/api'), 'authorization', 'request'), api: !!find('/p/api') }; });
    ok(H1.n >= 4 && H1.version === '1.2' && H1.limited === false && H1.api, 'E: F-HAR-01 — nagranie HAR 1.2 z webRequest (dokument, CSS, JS, obraz, fetch)', JSON.stringify(H1));
    ok(H1.css.includes('"a1"') && H1.cc.some((v) => v.includes('max-age=60')) && H1.vary.includes('User-Agent'), 'E: pełne nagłówki odpowiedzi z webRequest (ETag, Cache-Control, Vary)', JSON.stringify([H1.css, H1.cc, H1.vary]));
    // Obraz z pamięci renderera (memory cache, ten sam obraz przy przeładowaniu) nie daje wpisu ani w Resource Timing, ani w webRequest — ograniczenie przeglądarki (D-130).
    ok(!H1.auth.some((v) => v.includes(SECRET)), 'E: Authorization zredagowany już przy zapisie w SW (sekret nie trafia do pamięci panelu)', JSON.stringify(H1.auth));
    const sess = await sw.evaluate(async () => JSON.stringify(await chrome.storage.session.get(null)) + JSON.stringify(await chrome.storage.local.get(null)));
    ok(!sess.includes(SECRET), 'E: sekret nie trafia do storage.session ani storage.local');
    await panel.waitForSelector('#btn-har-save', { state: 'visible', timeout: 5000 });
    const dlh = panel.waitForEvent('download', { timeout: 8000 }).catch(() => null);
    await panel.click('#btn-har-save');
    const dh = await dlh;
    const harText = dh ? fs.readFileSync(await dh.path(), 'utf8') : '';
    let harOk = false;
    try {
      const j = JSON.parse(harText);
      harOk = j.log && j.log.version === '1.2' && j.log.entries.length === H1.n;
    } catch {
      harOk = false;
    }
    ok(harOk && !harText.includes(SECRET), 'E: F-HAR-02 — zapis .har z redakcją (domyślnie ON): poprawny JSON 1.2, bez tokenu w adresie i nagłówkach', JSON.stringify({ harOk, secret: harText.includes(SECRET), len: harText.length, name: dh ? dh.suggestedFilename() : 'brak pobrania' }));
    // Nazwy pliku nie da się tu sprawdzić: Playwright (downloadsPath) zapisuje pobrania pod GUID-em; nazwa `.har` — testy jsdom.
    // F-HAR-03: import zapisanego pliku przez <input type=file> (Blink: File API w panelu)
    await panel.setInputFiles('#har-file', await dh.path());
    await panel.waitForFunction(() => window.IonPanel.state.har.items.length >= 2, null, { timeout: 8000 }).catch(() => null);
    const H3 = await panel.evaluate(() => ({ items: window.IonPanel.state.har.items.map((x) => x.source), status: document.getElementById('har-import-status').textContent }));
    ok(H3.items.join(',') === 'record,import', 'E: F-HAR-03 — import pliku .har w panelu (lokalnie)', JSON.stringify(H3));
    await panel.click('#btn-har-compare');
    await panel.waitForFunction(() => document.getElementById('har-compare').textContent.length > 0, null, { timeout: 5000 }).catch(() => null);
    ok((await panel.textContent('#har-compare')).length > 0, 'E: F-HAR-04 — porównanie nagrania z importem');

    await openView(panel, 'cache');
    await panel.waitForFunction(() => window.IonPanel.cacheFor(), null, { timeout: 8000 }).catch(() => null);
    await panel.click('#btn-cache-wr');
    await panel.waitForFunction(() => window.IonPanel.cacheFor() && Object.values(window.IonPanel.cacheFor().headers || {}).filter((h) => h.src === 'webRequest').length >= 3, null, { timeout: 20000 }).catch(() => null);
    const CW = await panel.evaluate(() => { const c = window.IonPanel.cacheFor(); return { wr: Object.values(c.headers || {}).filter((h) => h.src === 'webRequest').length, ids: c.analysis.findings.map((f) => f.id) }; });
    ok(CW.wr >= 3 && CW.ids.includes('cch-static-no-store'), 'E: F-CCH-01 — „Odczytaj nagłówki wszystkich zasobów” (webRequest): no-store na JS', JSON.stringify(CW));

    // --- IA-04 / PF-01 / PF-02 w Blinku ---
    await openView(panel, 'links');
    await panel.waitForFunction(() => document.querySelectorAll('#view-links .ion-card-toggle').length >= 2, null, { timeout: 5000 }).catch(() => null);
    const card = await panel.evaluate(() => { const b = document.querySelectorAll('#view-links .ion-card-toggle')[1]; b.click(); const c = b.closest('.ion-card'); const kids = [...c.children].filter((k) => !k.classList.contains('ion-card-title') && !k.classList.contains('ion-card-head')); return { collapsed: c.classList.contains('ion-collapsed'), hidden: kids.every((k) => getComputedStyle(k).display === 'none'), h: c.getBoundingClientRect().height }; });
    ok(card.collapsed && card.hidden && card.h < 60, 'E: IA-04 — zwinięta karta pokazuje tylko tytuł (CSS w Blinku)', JSON.stringify(card));
    await panel.evaluate(() => document.querySelectorAll('#view-links .ion-card-toggle')[1].click());
    ok(await panel.evaluate(() => window.IonPanel.pendingViews().length === 0), 'E: PF-01 — kolejka widoków opróżniona w czasie bezczynności (requestIdleCallback)');
    ok(errors.length === 0, 'E: brak błędów konsoli panelu', errors.slice(0, 3).join(' | '));
  } finally {
    await ctx.close();
    await srv.close();
  }
}

// ---------------- F: v1.3.0 — Prywatność / RODO część 2 (F-GDPR-02, 03, 04, 10) ----------------
// Kopia testowa: host_permissions http://127.0.0.1 + https://*/* (atrapy trackerów jak w E),
// `cookies` i `browsingData` w `permissions` (okno zgody headless nie pokaże — ścieżkę
// przyznawania sprawdzają testy jsdom). Decyzję w banerze podejmuje Playwright KLIKNIĘCIEM
// NA STRONIE (jak użytkownik) — wtyczka nigdy nie klika. Paczka wydawnicza bez zmian.
function makeV13Copy() {
  const dir = path.join(path.dirname(EXT), `${path.basename(EXT)}-v13`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync(EXT, dir, { recursive: true });
  const mf = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  mf.host_permissions = ['http://127.0.0.1/*', 'https://*/*'];
  const moved = ['cookies', 'browsingData'];
  mf.permissions = mf.permissions.concat(moved);
  mf.optional_permissions = mf.optional_permissions.filter((p) => !moved.includes(p));
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(mf, null, 2));
  return dir;
}

async function partF() {
  console.log('\n— F: v1.3.0 — ocena banera, test zgód (przed / po odrzuceniu / po akceptacji), raport RODO i migawki —');
  const { startPrivacyServer } = require(path.join(__dirname, '..', 'tests', 'server', 'privacyServer.js'));
  const srv = await startPrivacyServer();
  const dir = makeV13Copy();
  const userDataDir = fs.mkdtempSync(path.join(path.dirname(dir), 'profile-'));
  const ctx = await chromium.launchPersistentContext(userDataDir, { executablePath: exe, headless: true, ignoreHTTPSErrors: true, args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`, '--ignore-certificate-errors', `--host-resolver-rules=${srv.hostRules}`] });
  const errors = [];
  try {
    const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker', { timeout: 15000 }));
    const extId = new URL(sw.url()).host;
    await sw.evaluate(async () => chrome.storage.local.set({ ionseo_privacy_accepted: true, ionseo_nav: { intro: true } }));
    // --- F-GDPR-04: cookie wall (nakładka na cały ekran, bez „Odrzuć”, zablokowane przewijanie) ---
    const target = await ctx.newPage();
    await target.setViewportSize({ width: 1000, height: 800 });
    await target.goto(`${srv.base}/g/wall`);
    await target.waitForLoadState('load');
    await target.bringToFront();
    let tab = await activeTab(sw);
    const panel = await ctx.newPage();
    trackErrors(errors, panel, 'panel-F');
    await panel.setViewportSize({ width: 420, height: 900 });
    await panel.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tab.id}`);
    await panel.waitForFunction(() => window.IonPanel && window.IonPanel.state.analysis, null, { timeout: 10000 });
    await openView(panel, 'privacy');
    await panel.waitForFunction(() => window.IonPanel.privacyFor(), null, { timeout: 10000 });
    const W = await panel.evaluate(() => { const R = window.IonPanel.privacyFor().report; return { ids: R.byArea.banner.map((x) => `${x.id}:${x.level}`), b: window.IonPanel.privacyFor().scan.banner }; });
    ok(W.ids.includes('bnr-no-reject:risk') && W.ids.includes('bnr-wall:risk') && W.b.coverage >= 0.9 && W.b.overlay && W.b.scrollLock, 'F: F-GDPR-04 — „cookie wall” w Blinku: nakładka (elementFromPoint), pokrycie ekranu, overflow:hidden, brak „Odrzuć”', JSON.stringify({ ids: W.ids, cov: W.b.coverage, ov: W.b.overlay, sl: W.b.scrollLock }));

    // --- F-GDPR-04: pomiar przycisków (getComputedStyle / getBoundingClientRect) ---
    await target.goto(`${srv.base}/g/`);
    await target.waitForLoadState('load');
    await new Promise((r) => setTimeout(r, 600));
    await panel.waitForFunction((b) => window.IonPanel.state.scan && window.IonPanel.state.scan.url === `${b}/g/` && !window.IonPanel.state.analyzing, srv.base, { timeout: 10000 });
    await panel.waitForFunction(() => window.IonPanel.privacyFor(), null, { timeout: 10000 }).catch(() => null);
    if (!(await panel.evaluate(() => !!window.IonPanel.privacyFor()))) await panel.click('#btn-prv-run');
    await panel.waitForFunction(() => window.IonPanel.privacyFor(), null, { timeout: 10000 });
    const B = await panel.evaluate(() => { const R = window.IonPanel.privacyFor().report; return { ids: R.byArea.banner.map((x) => `${x.id}:${x.level}`), m: R.banner && R.banner.measured, ui: document.querySelectorAll('#prv-areas [data-prv-area="banner"] li').length }; });
    ok(B.ids.includes('bnr-size:risk') && B.ids.includes('bnr-style:risk') && B.ids.includes('bnr-contrast:risk') && B.m && B.m.area >= 1.5 && B.m.reject.contrast < 3 && B.m.accept.contrast >= 4.5, 'F: F-GDPR-04 — nierównorzędne przyciski zmierzone w Blinku (rozmiar, kontrast WCAG, link vs przycisk)', JSON.stringify(B.m));
    ok(B.ids.includes('bnr-prechecked:risk') && B.ids.includes('bnr-implied:risk') && B.ids.includes('bnr-reopen:fact') && B.ids.includes('bnr-policy:fact') && B.ui >= 6, 'F: F-GDPR-04 — zaznaczona kategoria, „korzystając ze strony”, link „Ustawienia cookies”, polityka; obszar w UI', B.ids.join(','));

    // --- F-GDPR-02: przed zgodą w czystym stanie (tryb czysty z potwierdzeniem) ---
    await panel.waitForFunction(() => !document.getElementById('btn-tst-clean').disabled, null, { timeout: 5000 }).catch(() => null);
    await panel.click('#btn-tst-clean');
    await confirmYes(panel, '#tst-confirm');
    await panel.waitForFunction(() => window.IonPanel.consentTestFor() && window.IonPanel.consentTestFor().before, null, { timeout: 30000 }).catch(() => null);
    const T1 = await panel.evaluate(() => { const c = window.IonPanel.consentTestFor(); const it = window.IonPanel.consentTestItems(); return { fresh: c && c.before.fresh, src: c && c.before.cookieSource, ids: it.map((x) => `${x.id}:${x.level}`), gcs: c && c.before.gcs.map((g) => g.gcs), rows: document.querySelectorAll('#tst-table tr').length }; });
    ok(T1.fresh && T1.src === 'api' && T1.ids.includes('tst-before-trackers:risk') && T1.gcs.includes('G100') && T1.rows === 10, 'F: F-GDPR-02 — „przed zgodą” po trybie czystym (chrome.cookies): GA z gcs=G100 przed interakcją → Ryzyko, tabela metryk', JSON.stringify(T1));
    // --- F-GDPR-03: użytkownik klika „Odrzuć” NA STRONIE; panel zapisuje stan ---
    await target.bringToFront();
    await target.evaluate(() => { window.__clicks = 0; document.addEventListener('click', () => window.__clicks++, true); });
    await target.click('#rej');
    await new Promise((r) => setTimeout(r, 900));
    await panel.bringToFront();
    await panel.click('#btn-tst-reject');
    await panel.waitForFunction(() => window.IonPanel.consentTestFor() && window.IonPanel.consentTestFor().reject, null, { timeout: 15000 }).catch(() => null);
    const clicksAfterReject = await target.evaluate(() => window.__clicks);
    const T2 = await panel.evaluate(() => window.IonPanel.consentTestItems().filter((x) => x.step === 'reject').map((x) => `${x.id}:${x.level}:${x.params.join('|')}`));
    ok(T2.some((x) => x.startsWith('tst-decision:fact:CookieConsent')) && T2.some((x) => x.startsWith('tst-reject-cm:fact')) && T2.some((x) => /^tst-reject-trackers:risk:.*connect\.facebook\.net/.test(x)) && T2.some((x) => /^tst-reject-cookies:risk:.*_fbp/.test(x)), 'F: F-GDPR-03 — po odrzuceniu: decyzja CMP, Consent Mode „denied”, a mimo to piksel Meta i _fbp → Ryzyko', T2.join(' ; '));
    // --- „po akceptacji”: ponownie czysty stan, potem „Akceptuj wszystkie” na stronie ---
    await panel.click('#btn-tst-clean');
    await confirmYes(panel, '#tst-confirm');
    await panel.waitForFunction(() => { const c = window.IonPanel.consentTestFor(); return c && c.before && !c.reject; }, null, { timeout: 30000 }).catch(() => null);
    await target.bringToFront();
    await target.click('#acc');
    await new Promise((r) => setTimeout(r, 900));
    await panel.bringToFront();
    await panel.click('#btn-tst-accept');
    await panel.waitForFunction(() => window.IonPanel.consentTestFor() && window.IonPanel.consentTestFor().accept, null, { timeout: 15000 }).catch(() => null);
    const T3 = await panel.evaluate(() => window.IonPanel.consentTestItems().filter((x) => x.step === 'accept').map((x) => `${x.id}:${x.level}:${x.params.join('|')}`));
    ok(T3.some((x) => /^tst-accept-cm:fact:.*ad_storage=granted/.test(x)) && T3.some((x) => /^tst-accept-trackers:fact:.*google-analytics/.test(x)) && T3.some((x) => /^tst-accept-cookies:fact:.*_ga/.test(x)) && !T3.some((x) => x.includes(':risk:')), 'F: F-GDPR-03 — po akceptacji: Consent Mode „granted”, GA (gcs=G111) i _ga jako fakty, bez ryzyk', T3.join(' ; '));
    ok(clicksAfterReject === 1 && !srv.log.some((l) => /polityka/.test(l.path)), 'F: wtyczka niczego nie kliknęła (na stronie tylko 1 klik — użytkownika) i nic nie pobrała sama', JSON.stringify({ clicksAfterReject }));

    // --- F-GDPR-10: raport do druku / PDF, migawki ---
    const repP = ctx.waitForEvent('page', { timeout: 8000 }).catch(() => null);
    await panel.click('#btn-prv-report-open');
    const rp = await repP;
    let R = { notice: '', h2: [], pdf: 0, scripts: -1 };
    if (rp) {
      await rp.waitForFunction(() => window.IonReport && window.IonReport.data, null, { timeout: 8000 }).catch(() => null);
      R = await rp.evaluate(() => ({ notice: (document.querySelector('.ion-report .notice') || {}).textContent || '', h2: [...document.querySelectorAll('.ion-report h2')].map((h) => h.textContent), wide: [...document.querySelectorAll('.ion-report table')].filter((t) => t.scrollWidth > t.clientWidth + 1).length }));
      R.pdf = (await rp.pdf({ format: 'A4' })).length;
      await rp.close();
    }
    ok(/porada prawna/.test(R.notice) && R.h2.some((h) => /Baner zgód/.test(h)) && R.h2.some((h) => /Test zgód/.test(h)) && R.h2.some((h) => /Zalecenia/.test(h)) && R.pdf > 20000 && R.wide === 0, 'F: F-GDPR-10 — raport RODO w karcie rozszerzenia: zastrzeżenie, obszary, test zgód, zalecenia, PDF A4 bez przepełnień', JSON.stringify({ h2: R.h2.length, pdf: R.pdf, wide: R.wide }));
    await panel.click('#btn-prv-snap-save');
    await panel.waitForFunction(() => document.querySelectorAll('#prv-snap-list [data-prv-snap-compare]').length === 1, null, { timeout: 5000 }).catch(() => null);
    const snaps = await sw.evaluate(async () => (await chrome.storage.local.get('ionseo_privacy_snapshots')).ionseo_privacy_snapshots || []);
    const cookieVals = await sw.evaluate(async () => (await chrome.cookies.getAll({ domain: '127.0.0.1' })).map((c) => c.value).filter((v) => v.length > 6));
    ok(snaps.length === 1 && cookieVals.length > 0 && !cookieVals.some((v) => JSON.stringify(snaps).includes(v)), 'F: migawka RODO w storage.local bez wartości ciasteczek', JSON.stringify({ n: snaps.length, vals: cookieVals.length }));
    await panel.click('#prv-snap-list [data-prv-snap-compare]');
    await panel.waitForFunction(() => document.getElementById('prv-snap-diff').textContent.includes('Porównanie'), null, { timeout: 5000 }).catch(() => null);
    ok((await panel.textContent('#prv-snap-diff')).includes('Porównanie'), 'F: porównanie z migawką (przed/po poprawkach)');
    const local = await sw.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)));
    ok(!cookieVals.some((v) => local.includes(v)), 'F: żadna wartość ciasteczka w storage.local');
    tab = null;
    ok(errors.length === 0, 'F: brak błędów konsoli panelu', errors.slice(0, 3).join(' | '));
  } finally {
    await ctx.close();
    await srv.close();
  }
}

// ---------------- G: v1.4.0 — SERP, TF-IDF, encje, FOG, UA bota przez DNR, T3, CrUX Vis ----------------
// Kopia testowa: host_permissions dla 127.0.0.1, localhost (druga „domena” konkurencji) i www.google.pl
// (fixture SERP przez --host-resolver-rules), declarativeNetRequestWithHostAccess w `permissions`
// (headless nie zatwierdzi okna zgody; przyznawanie w geście sprawdza jsdom). Paczka wydawnicza bez zmian.
function makeV14Copy() {
  const dir = path.join(path.dirname(EXT), `${path.basename(EXT)}-v14`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync(EXT, dir, { recursive: true });
  const mf = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  mf.host_permissions = ['http://127.0.0.1/*', 'http://localhost/*', 'http://www.google.pl/*'];
  const moved = ['declarativeNetRequestWithHostAccess'];
  mf.permissions = mf.permissions.concat(moved);
  mf.optional_permissions = mf.optional_permissions.filter((p) => !moved.includes(p));
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(mf, null, 2));
  return dir;
}

const G_ARTICLE = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Buty do biegania — poradnik</title>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Biegacz","url":"http://127.0.0.1/"}</script></head>
<body><nav><a href="/">Start</a></nav><main><h1>Buty do biegania</h1><p>Buty do biegania wybieramy do nawierzchni. Dobre buty do biegania mają amortyzację. Firma Biegacz testowała butów do biegania kilkanaście par.</p>
<p>Butami do biegania po asfalcie zajmuje się Anna Nowak. Zobacz <a href="https://pl.wikipedia.org/wiki/Bieg">bieg</a>.</p></main></body></html>`;
const G_COMP = (n) => `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Konkurent ${n}</title></head><body><nav>Menu</nav><main><h1>Jak wybrać buty</h1><p>Drop butów i amortyzacja to podstawa. Drop butów wpływa na technikę.</p></main></body></html>`;

function startV14Server() {
  const log = [];
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    log.push({ path: u.pathname, host: req.headers.host, ua: req.headers['user-agent'] || '', chua: req.headers['sec-ch-ua'] || '', cookie: req.headers.cookie || '' });
    res.setHeader('content-type', 'text/html; charset=utf-8');
    if (u.pathname === '/search') return res.end(fs.readFileSync(path.join(PROJECT, 'tests/fixtures/serp/google-pl.html')));
    if (u.pathname === '/g4/article') return res.end(G_ARTICLE);
    if (u.pathname.startsWith('/g4/comp')) return res.end(G_COMP(u.pathname.slice(-1)));
    if (u.pathname === '/g4/ua') {
      const bot = /Googlebot/.test(req.headers['user-agent'] || '');
      return res.end(`<!doctype html><html lang="pl"><head><title>UA</title></head><body><main><h1>Kategoria</h1>${bot ? '<p>Prerender dla Googlebota z pełną listą produktów kategorii.</p>' : '<div id="app"></div>'}</main></body></html>`);
    }
    if (u.pathname === '/robots.txt') { res.setHeader('content-type', 'text/plain'); return res.end('User-agent: *\nAllow: /\n'); }
    res.statusCode = 404;
    res.end('<p>404</p>');
  }).listen(0);
  return { server, log, port: () => server.address().port };
}

async function partG() {
  console.log('\n— G: v1.4.0 — SERP, TF-IDF vs konkurencja, encje, FOG, „jak Googlebot” (DNR), T3, CrUX Vis —');
  const srv = startV14Server();
  if (!srv.server.listening) await new Promise((r) => srv.server.once('listening', r));
  const port = srv.port();
  const ajax = await startAjaxServer();
  const dir = makeV14Copy();
  const userDataDir = fs.mkdtempSync(path.join(path.dirname(dir), 'profile-'));
  const ctx = await chromium.launchPersistentContext(userDataDir, { executablePath: exe, headless: true, args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`, '--host-resolver-rules=MAP www.google.pl 127.0.0.1'] });
  const errors = [];
  try {
    const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker', { timeout: 15000 }));
    const extId = new URL(sw.url()).host;
    await sw.evaluate(async () => chrome.storage.local.set({ ionseo_privacy_accepted: true, ionseo_nav: { intro: true } }));
    // --- F-SERP-01/02 na fixture w Blinku (host www.google.pl) ---
    const target = await ctx.newPage();
    await target.setViewportSize({ width: 1100, height: 900 });
    await target.goto(`http://www.google.pl:${port}/search?q=buty+do+biegania`);
    await target.bringToFront();
    let tab = await activeTab(sw);
    const panel = await ctx.newPage();
    trackErrors(errors, panel, 'panel-G');
    await panel.setViewportSize({ width: 420, height: 900 });
    await panel.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tab.id}`);
    await panel.waitForFunction(() => window.IonPanel && window.IonPanel.state.analysis, null, { timeout: 10000 });
    await openView(panel, 'serp');
    const before = srv.log.length;
    await panel.click('#btn-serp-scan');
    await panel.waitForFunction(() => window.IonPanel.serp.data, null, { timeout: 8000 }).catch(() => null);
    const SR = await panel.evaluate(() => { const d = window.IonPanel.serp.data || { organic: [], paa: [], related: [], aio: {} }; return { org: d.organic.map((o) => o.url), paa: d.paa.length, rel: d.related.length, aio: d.aio.domains || [], ads: d.ads }; });
    ok(SR.org.length === 3 && SR.paa === 3 && SR.rel === 3 && SR.aio.length === 2 && SR.ads === 2 && srv.log.length === before, 'G: F-SERP-01/02 — Blink: 3 wyniki organiczne (bez reklam, karuzeli, duplikatów), PAA, podobne wyszukiwania, domeny przeglądu od AI; zero żądań', JSON.stringify(SR));
    await panel.click('#btn-serp-numbers');
    await panel.waitForFunction(() => /3/.test(document.getElementById('serp-action-status').textContent), null, { timeout: 5000 }).catch(() => null);
    ok(/3/.test(await panel.textContent('#serp-action-status')), 'G: numeracja #1–#3 na stronie wyników (nakładka)', await panel.textContent('#serp-action-status'));

    // --- TF-IDF vs konkurencja + encje + FOG na stronie 127.0.0.1 ---
    await target.goto(`http://127.0.0.1:${port}/g4/article`);
    await panel.waitForFunction(() => { const a = window.IonPanel.state.analysis; return a && /g4\/article/.test(a.scan.url) && !window.IonPanel.state.analyzing; }, null, { timeout: 10000 });
    await openView(panel, 'content');
    await panel.waitForFunction(() => window.IonPanel.state.text && /FOG-PL/.test(document.getElementById('content-stats').textContent), null, { timeout: 8000 }).catch(() => null);
    const C = await panel.evaluate(() => ({ fog: /FOG-PL/.test(document.getElementById('content-stats').textContent), ent: window.IonPanel.entityRows().map((e) => e.name) }));
    ok(C.fog && C.ent.includes('Biegacz') && C.ent.includes('Anna Nowak'), 'G: F-CNT-05/06 — indeks FOG-PL i encje (treść + schema + link Wiki) w Blinku', JSON.stringify(C));
    await panel.fill('#tfidf-input', `http://localhost:${port}/g4/comp-a\nhttp://localhost:${port}/g4/comp-b`);
    await panel.click('#btn-tfidf-run');
    await panel.waitForFunction(() => window.IonPanel.tfidf.result, null, { timeout: 10000 }).catch(() => null);
    const T = await panel.evaluate(() => ({ gaps: window.IonPanel.tfidfRows().filter((r) => r.status === 'luka').map((r) => r.phrase), docs: (window.IonPanel.tfidf.docs || []).map((d) => d.ok) }));
    const compReq = srv.log.filter((l) => l.path.startsWith('/g4/comp'));
    ok(T.gaps.includes('drop butów') && T.docs.every(Boolean) && compReq.length === 2 && compReq.every((l) => !l.cookie), 'G: F-CNT-04 — TF-IDF: 2 strony konkurencji z innego hosta (bez cookies), luka „drop butów”', JSON.stringify({ T, n: compReq.length }));

    // --- F-HTTP-07: „jak Googlebot” — prawdziwa reguła DNR w Chromium ---
    await target.goto(`http://127.0.0.1:${port}/g4/ua`);
    await panel.waitForFunction(() => { const a = window.IonPanel.state.analysis; return a && /g4\/ua/.test(a.scan.url) && !window.IonPanel.state.analyzing; }, null, { timeout: 10000 });
    await openView(panel, 'render');
    await panel.evaluate(() => window.IonPanel.runSsr({ variant: 'bot', ua: 'googlebot' }));
    await panel.waitForFunction(() => window.IonPanel.ssrFor() && window.IonPanel.ssrFor().ua === 'googlebot', null, { timeout: 10000 }).catch(() => null);
    const uaReq = srv.log.filter((l) => l.path === '/g4/ua' && /Googlebot\/2\.1/.test(l.ua));
    const U = await panel.evaluate(() => { const s = window.IonPanel.ssrFor(); return s ? { ua: s.ua, html: s.entry.html.includes('Prerender dla Googlebota') } : null; });
    const rulesLeft = await sw.evaluate(async () => (await chrome.declarativeNetRequest.getSessionRules()).length);
    ok(U && U.html && uaReq.length === 1 && !uaReq[0].chua && !uaReq[0].cookie && rulesLeft === 0, 'G: F-HTTP-07 — Chromium: żądanie z panelu z UA Googlebota (initiatorDomains = id wtyczki), bez Sec-CH-UA i cookies; reguła zdjęta', JSON.stringify({ U, n: uaReq.length, chua: uaReq[0] && uaReq[0].chua, rulesLeft }));
    const pageUa = srv.log.filter((l) => l.path === '/g4/ua' && !/Googlebot/.test(l.ua)).length;
    await target.reload();
    await target.waitForLoadState('load');
    ok(!/Googlebot/.test(srv.log[srv.log.length - 1].ua) && pageUa >= 1, 'G: nawigacja karty po pobraniu „jak bot” — zwykły UA przeglądarki (reguła nie wycieka na kartę)');

    // --- F-CWV-04: CrUX Vis ---
    await openView(panel, 'perf');
    const crux = await panel.getAttribute('#perf-crux', 'href');
    ok(/^https:\/\/cruxvis\.withgoogle\.com\/#\/\?/.test(crux || '') && crux.endsWith(encodeURIComponent(`http://127.0.0.1:${port}`)), 'G: F-CWV-04 — link CrUX Vis z originem strony (bez żądania)', crux);

    // --- T3: kontekst asynchroniczny w Blinku (nagranie z ustawieniem netT3) ---
    await sw.evaluate(async () => { const s = (await chrome.storage.local.get('ionseo_settings')).ionseo_settings || {}; await chrome.storage.local.set({ ionseo_settings: Object.assign(s, { netT3: true }) }); });
    await panel.waitForTimeout(150);
    const base = `http://127.0.0.1:${ajax.port}`;
    const r = await recordFixture(sw, panel, target, base, 'async-context', {});
    const T3 = await panel.evaluate(() => { const n = window.IonPanel.netFor(); return n ? { raised: n.result.stats.t3Raised || 0, t3: n.info ? Object.values(n.info).filter((i) => i.t3 && i.t3.length).length : -1 } : null; });
    const names = r ? r.rows.filter((x) => /Latarka|Kuchenka/.test(x.value)) : [];
    ok(T3 && T3.t3 >= 2 && T3.raised >= 1 && names.length === 2 && names.every((x) => x.att && /\/api\/wspolne\/[ab]$/.test(x.att.path)), 'G: T3 (eksperyment) — Blink: setTimeout → rAF po XHR z kontekstem żądania, podniesienie T1; nazwy z właściwych żądań', JSON.stringify({ T3, names: names.map((x) => x.att) }));
    ok(errors.length === 0, 'G: brak błędów konsoli panelu', errors.slice(0, 3).join(' | '));
  } finally {
    await ctx.close();
    srv.server.close();
    await ajax.close();
  }
}

(async () => {
  const server = startServer();
  const port = server.address().port;
  try {
    // ONLY=c: sam przebieg C (tryb zaawansowany webRequest); ONLY=d: sam przebieg D (v1.1.0); ONLY=e: sam E (v1.2.0); ONLY=f: sam F (v1.3.0).
    // ONLY=ux: sam przebieg UX (v1.0.1); UX_OUT=docs/ux zapisuje zrzuty i pomiary.
    if (process.env.ONLY === 'ux') await partUx(port);
    else if (process.env.ONLY === 'd') await partD();
    else if (process.env.ONLY === 'e') await partE();
    else if (process.env.ONLY === 'f') await partF();
    else if (process.env.ONLY === 'g') await partG();
    else {
      if (process.env.ONLY !== 'c') {
        await partA(port);
        await partB(port);
        await partUx(port);
      }
      await partC();
      await partD();
      await partE();
      await partF();
      await partG();
    }
  } catch (e) {
    ok(false, 'wyjątek skryptu weryfikacji', e.stack);
  } finally {
    server.close();
    const failed = results.filter((r) => !r[0]).length;
    console.log(`\n${failed ? '❌' : '✅'} Chromium: ${results.length - failed}/${results.length}`);
    process.exit(failed ? 1 : 0);
  }
})();
