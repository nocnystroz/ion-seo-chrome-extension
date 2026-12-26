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
 *  G — v1.4.0 SERP, TF-IDF vs konkurencja, encje, FOG, „jak Googlebot” przez DNR, T3, CrUX Vis;
 *  H — v1.4.1 status nawigacji, zmiany po analizie, układ 280–480 px; I — v1.4.2 branding ion301;
 *  J — v1.4.3 konfigurowalny Przegląd: klawiatura, przeciąganie, presety, reset, trwałość, Ustawienia;
 *  K — v1.5.0 raport dla klienta / developera, pełny audyt, porównanie przed / po i dwóch adresów, alt na obrazach;
 *  L — v1.5.1 podpowiedzi: najechanie, fokus, Esc, krawędzie 280 / 400 / 480 px, jasny / ciemny, Ustawienia, raport;
 *  M — v1.6.0 AEO i hreflang: sygnały cytowalności, jedna tabela botów, „jak GPTBot” z karty GEO, macierz zwrotności,
 *      hreflang w mapie witryny, rozbicie LCP, układ 280–480 px, dokumentacja reguł w raporcie dla developera;
 *  N — v1.6.1 wiarygodny werdykt i prywatność: robots.txt „nieznany”, limit czasu i „Anuluj”, trasa SPA ze statusem 404,
 *      brak żądań z „Kopiuj jako Markdown” i podglądu „bez JS”, karty bez sprzecznych ✅, storage.session pełny; w L: WU-07, WU-18;
 *  O — v1.6.2 trafność reguł: wyniki wstępne poza migawką, dokument inny niż HTML (obraz), fałszywe alarmy w prawdziwym DOM
 *      (kotwice, SVG, obraz 2×, piksel, meta w shadow root), deklaratywny shadow DOM; w E: nagłówki cache bez pamięci podręcznej):
 *  P — v1.6.3 panel: porcjowanie na dużej stronie (WU-08 / 16), kontrast i rozmiar tekstu, nagłówki, treść dociągana (WL-21);
 *  (v1.7.2: w D dodatkowo import złośliwego pliku ciasteczek — F-01; reszta poprawek v1.7.2 w jsdom, D-270)
 *  R — v1.8.0 „Włącz pełne możliwości” (pierwsze uruchomienie, gest, flaga restartu), plakietka domyślnie, werdykt audytu i „Więcej” w 300 px;
 *  Q — v1.7.0 plakietka na ikonie: Ustawienia (podgląd, wybór wartości), wartości z analizy w panelu, opt-in webRequest (status
 *      i przekierowania każdej strony), kolejka priorytetów, restart service workera, zamknięcie karty (Q_SHOT=plik.png zapisuje zrzut karty);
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
// v1.6.3 (WK-15 c): `.catch(soft())` po oczekiwaniach połykał informację, które oczekiwanie wygasło — teraz trafia do logu (z numerem linii).
const soft = () => {
  const where = (new Error().stack || '').split('\n')[2] || '';
  const m = /verify-chromium\.js:(\d+)/.exec(where);
  const line = m ? m[1] : '?';
  return (e) => { console.log(`   ⚠ oczekiwanie wygasło (linia ${line}): ${String((e && e.message) || e).split('\n')[0].slice(0, 120)}`); return null; };
};
// Katalogi tymczasowe (profile Chromium, pobrane pliki) są sprzątane na końcu — nie zostają setki katalogów `profile-*` / `dl-*`.
const TMP = [];
const tmpDir = (base, prefix) => { const d = fs.mkdtempSync(path.join(base, prefix)); TMP.push(d); return d; };
const cleanTmp = () => { for (const d of TMP.splice(0)) fs.rmSync(d, { recursive: true, force: true }); };
// Podpowiedź widoczna (zamiast sztywnego czekania 650 ms przy opóźnieniu 450 ms).
const tipShown = (page) => page.waitForFunction(() => { const t = document.getElementById('ion-tip'); return !!t && !t.hidden && t.textContent.length > 0; }, null, { timeout: 6000 }).catch(soft());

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
// v1.4.1 — przebieg H (poprawki z przeglądu Fable).
const V141_404 = '<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>404 — nie znaleziono strony</title></head><body><main><h1>Nie znaleziono</h1><p>Strona nie istnieje.</p></main></body></html>';
const V141_LATE = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Ładowanie…</title></head><body><main><h1>Sklep</h1><p>Treść.</p></main>
<script>window.addEventListener('load', () => setTimeout(() => { document.title = 'Buty trekkingowe damskie — tytuł ustawiony przez JS po 3,5 s'; }, 3500));</script></body></html>`;
const V141_LAYOUT = (port) => {
  const graph = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'Organization', '@id': '#org', name: 'Przykładowy Sklep Obuwniczy', url: `http://127.0.0.1:${port}/` },
    { '@type': 'WebSite', '@id': '#site', name: 'Sklep', publisher: { '@id': '#org' } },
    { '@type': 'WebPage', '@id': '#page', name: 'Buty', isPartOf: { '@id': '#site' }, about: { '@id': '#prod' }, breadcrumb: { '@id': '#bc' } },
    { '@type': 'Product', '@id': '#prod', name: 'Buty trekkingowe', brand: { '@id': '#org' }, offers: { '@type': 'Offer', price: '299', priceCurrency: 'PLN' } },
    { '@type': 'BreadcrumbList', '@id': '#bc', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Sklep', item: `http://127.0.0.1:${port}/` }, { '@type': 'ListItem', position: 2, name: 'Buty' }] },
  ] };
  const menu = ['Start', 'Kontakt', 'Promocje', 'Regulamin', 'Dostawa'].map((x) => `<a href="/${x.toLowerCase()}">${x}</a>`).join(' ');
  const long = 'Najdłuższewyrazyprzepisów konstantynopolitańczykowianeczka przeciwdeszczowymi trekkingowych';
  return `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Buty trekkingowe damskie i męskie — sklep</title><meta name="description" content="Opis strony testowej układu panelu.">
<link rel="canonical" href="http://127.0.0.1:${port}/v141/layout"><script type="application/ld+json">${JSON.stringify(graph)}</script></head>
<body><header><nav>${menu}</nav></header><main><h1>Buty trekkingowe</h1>${Array.from({ length: 12 }, (_, i) => `<p>${long} buty trekkingowe damskie numer ${i}. <a href="/produkt/${i}">${long.split(' ')[0]} ${i}</a></p>`).join('')}</main><footer>${menu}</footer></body></html>`;
};
// v1.4.3 — przebieg J: strona z noindex (pasek krytyczny przy ukrytej karcie Indeksowalności).
const V143_NOINDEX = '<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Strona z noindex — test paska krytycznego</title><meta name="robots" content="noindex"></head><body><main><h1>Noindex</h1><p>Treść strony testowej.</p></main></body></html>';
// v1.5.0 — przebieg K: raport dla klienta / developera, pełny audyt, porównanie, tekst alt (F-12).
const V150_PAGE = (title) => `<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>
<meta name="description" content="Buty do biegania Turbo — lekkie, amortyzowane, z darmową dostawą w 24 godziny i zwrotem do 30 dni."></head>
<body><main><h1>Buty Turbo</h1><h2>Opis</h2><p>${'Lekkie buty do biegania po asfalcie i w terenie. '.repeat(25)}</p><h2>Zdjęcia</h2>
${['But Turbo — widok z boku', 'Podeszwa', '', ''].map((a, i) => `<img src="/v150/img.png?${i}" alt="${a}" width="120" height="60" style="display:block;margin:30px">`).join('')}
${[4, 5, 6, 7, 8].map((i) => `<img src="/v150/img.png?${i}" width="120" height="60" style="display:block;margin:30px">`).join('')}
<a href="/v150/other">Inne</a></main><script>document.cookie = 'sesja=TAJNA_WARTOSC_V150; path=/';</script></body></html>`;
const V150_OTHER = '<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Konkurent — buty do biegania</title><script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"But","offers":{"@type":"Offer","price":"199","priceCurrency":"PLN"}}</script></head><body><main><h1>Buty konkurenta</h1><p>Krótki opis.</p></main></body></html>';
const PNG_1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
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
    // v1.4.1 (przebieg H): strona 404, title zmieniany późno przez JS, strona do sondy układu.
    if (req.url === '/v141/404') { res.statusCode = 404; return res.end(V141_404); }
    if (req.url === '/v141/late') return res.end(V141_LATE);
    if (req.url === '/v141/layout') return res.end(V141_LAYOUT(port));
    if (req.url === '/v143/noindex') return res.end(V143_NOINDEX);
    if (req.url.startsWith('/v150/page')) return res.end(V150_PAGE(req.url.includes('zmiana') ? 'Buty Turbo 2 — sklep Biegacz' : 'Buty Turbo — sklep'));
    if (req.url === '/v150/other') return res.end(V150_OTHER);
    // v1.6.2 (WL-19): obraz 1×1 to piksel śledzący (nie „brak alt”) — fixture ma obraz 2×1, żeby rule „img-alt” nadal miała się czego czepiać.
    if (req.url.startsWith('/v150/img.png')) { res.setHeader('content-type', 'image/png'); return res.end(OG_PNG); }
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
  const userDataDir = tmpDir(path.dirname(extDir), 'profile-');
  const ctx = await chromium.launchPersistentContext(userDataDir, {
    executablePath: exe,
    headless: true,
    acceptDownloads: true,
    args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
  });
  const closeCtx = ctx.close.bind(ctx);
  ctx.close = async (...a) => { try { return await closeCtx(...a); } finally { fs.rmSync(userDataDir, { recursive: true, force: true }); } };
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

// v1.7.0: plakietkę rysuje jeden właściciel (background/badge.js) z odszumianiem — czytamy ją z krótkim oczekiwaniem na oczekiwany tekst
// (zamiast sztywnego sleep); zwraca ostatnio odczytany tekst, więc przy błędzie komunikat pokazuje, co było na ikonie.
async function badgeText(sw, tabId, expected, ms = 4000) {
  const t0 = Date.now();
  let text = null;
  do {
    text = await sw.evaluate((t) => chrome.action.getBadgeText({ tabId: t }), tabId);
    if (expected === undefined || text === expected) return text;
    await new Promise((r) => setTimeout(r, 60));
  } while (Date.now() - t0 < ms);
  return text;
}

// ---------------- R: v1.8.0 — „Włącz pełne możliwości”, plakietka domyślnie, czytelność ----------------
async function partR() {
  console.log('\n— R: v1.8.0 — karta „Włącz pełne możliwości” (pierwsze uruchomienie, gest, restart), plakietka domyślnie, „Więcej” i werdykt w 300 px —');
  const { startRedirectServer } = require(path.join(__dirname, '..', 'tests', 'server', 'redirectServer.js'));
  const srv = await startRedirectServer();
  const C = srv.chains;
  const dir = makeAdvCopy();
  const userDataDir = tmpDir(path.dirname(dir), 'profile-');
  const ctx = await chromium.launchPersistentContext(userDataDir, { executablePath: exe, headless: true, ignoreHTTPSErrors: true, args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`] });
  const errors = [];
  try {
    const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker', { timeout: 15000 }));
    const extId = new URL(sw.url()).host;
    const s0 = await sw.evaluate(async () => self.IonSEO.Storage.getSettings());
    ok(s0.badgeOn === true && s0.adv === false, 'R: świeży profil — plakietka domyślnie włączona, tryb zaawansowany wyłączony', JSON.stringify({ badgeOn: s0.badgeOn, adv: s0.adv }));
    const target = await ctx.newPage();
    await target.goto(C.chain.urls[C.chain.urls.length - 1]);
    await target.bringToFront();
    const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0].id);
    const panel = await ctx.newPage();
    trackErrors(errors, panel, 'panel-R');
    await panel.setViewportSize({ width: 300, height: 900 });
    await panel.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tabId}`);
    await panel.click('#btn-privacy-accept');
    await panel.waitForSelector('#full-card:not(.ion-hidden)', { timeout: 6000 }).catch(soft());
    const card = await panel.evaluate(() => { const c = document.getElementById('full-card'); return { shown: !!c && !c.classList.contains('ion-hidden'), gains: c ? c.querySelectorAll('.ion-full-gains li').length : 0, restartNote: /ponownym uruchomieniu/.test(c ? c.textContent : ''), skip: document.getElementById('btn-full-skip').textContent, overflow: document.documentElement.scrollWidth - window.innerWidth }; });
    ok(card.shown && card.gains === 3 && card.restartNote && card.skip === 'Na razie pomiń', 'R/Blink: po bramce karta „Włącz pełne możliwości” (3 korzyści, zdanie o restarcie, „Na razie pomiń”)', JSON.stringify(card));
    ok(card.overflow <= 0, 'R/Blink: 300 px — bez poziomego przewijania', `nadmiar: ${card.overflow}px`);
    await panel.click('#btn-full-enable');
    const granted = await sw.evaluate(async () => { for (let i = 0; i < 50; i++) { if (await chrome.permissions.contains({ permissions: ['webRequest'] })) return true; await new Promise((r) => setTimeout(r, 100)); } return false; });
    ok(granted, 'R/Blink: klik (gest) → permissions.request z webRequest przyznane (headless bez okna)');
    await panel.waitForFunction(() => !document.getElementById('btn-full-restart').classList.contains('ion-hidden'), null, { timeout: 5000 }).catch(soft());
    const after = await panel.evaluate(() => ({ state: document.getElementById('full-state').textContent, restart: !document.getElementById('btn-full-restart').classList.contains('ion-hidden'), enable: !document.getElementById('btn-full-enable').classList.contains('ion-hidden') }));
    ok(after.restart && /Uruchom ponownie/.test(after.state) && !after.enable, 'R/Blink: uczciwie — „uruchom ponownie wtyczkę” + przycisk (D-93)', after.state.slice(0, 80));
    const adv = await sw.evaluate(async () => ({ adv: (await self.IonSEO.Storage.getSettings()).adv, flag: (await chrome.storage.session.get('ionseo_adv_restart')).ionseo_adv_restart === true, events: self.IonSEO.Advanced.stats.events, nav: (await chrome.storage.local.get('ionseo_nav')).ionseo_nav }));
    ok(adv.adv === true && adv.flag && adv.events === 0 && adv.nav.fullPending === false, 'R/Blink: adv:true, flaga restartu z SW, zero zdarzeń przed restartem, decyzja zapisana', JSON.stringify(adv));
    // Czytelność: werdykt audytu i „Więcej” w prawdziwym Blinku (300 px, jasny / ciemny).
    for (const theme of ['light', 'dark']) {
      await sw.evaluate((th) => chrome.storage.local.get('ionseo_settings').then((r) => chrome.storage.local.set({ ionseo_settings: Object.assign({}, r.ionseo_settings, { theme: th }) })), theme);
      await panel.waitForFunction((th) => document.documentElement.dataset.theme === th || (th === 'light' && document.documentElement.dataset.theme !== 'dark'), theme, { timeout: 3000 }).catch(soft());
      await panel.evaluate(() => window.IonPanel.switchView('audit'));
      await panel.waitForSelector('#audit-score .ion-score-verdict strong', { timeout: 6000 }).catch(soft());
      const v = await panel.evaluate(() => { const b = document.querySelector('#audit-score .ion-score-verdict'); const d = document.querySelector('#view-audit details.ion-more'); const sum = d && d.querySelector('summary'); if (d) d.open = false; const before = d && d.open; if (sum) sum.click(); const label = sum ? getComputedStyle(sum, '::before').content : ''; const k = document.querySelector('#view-audit .ion-key'); return { text: b ? b.textContent : '', before, open: d && d.open, label, keyWeight: k ? getComputedStyle(k).fontWeight : '', overflow: document.documentElement.scrollWidth - window.innerWidth }; });
      ok(/^(✅|⚠️|⛔) (Dobrze|Do poprawy|Słabo) — /.test(v.text) && v.before === false && v.open === true && /Więcej/.test(v.label) && Number(v.keyWeight) >= 700 && v.overflow <= 0, `R/Blink (${theme}): werdykt słowem + ikoną, „Więcej ▸” rozwija, wyróżnienie pogrubione, bez przewijania w poziomie`, JSON.stringify(v));
      if (process.env.UX_OUT) await panel.screenshot({ path: path.join(process.env.UX_OUT, `r-audit-300-${theme}.png`), fullPage: false });
    }
    ok(errors.length === 0, 'R: brak błędów konsoli', errors.slice(0, 3).join(' | '));
  } finally {
    await ctx.close();
    srv.close();
  }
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
    await side.waitForFunction(() => document.querySelector('#selection-ngrams tbody tr'), null, { timeout: 8000 }).catch(soft());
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
    // v1.4.1 (D-153): bez kliknięcia status pochodzi z nawigacji karty (Navigation Timing), bez dodatkowego żądania.
    ok(sum[sumLabels.indexOf('Indeksowalność (Googlebot)')].startsWith('nieindeksowalna — wstępnie') && sum[sumLabels.indexOf('Status HTTP')].startsWith('200 (status nawigacji'), 'Przegląd: werdykt wstępny (canonical na biegacz.pl), status HTTP z nawigacji bez kliknięcia', sum[sumLabels.indexOf('Status HTTP')]);
    ok(sum[sumLabels.indexOf('CMS / framework')].includes('WordPress'), 'Przegląd: wykryty WordPress');
    ok((await panel.textContent('#serp-preview .ion-serp-url')) === '127.0.0.1 › buty › asfalt', 'Przegląd: podgląd SERP');
    // v1.5.0 (U-09): karta „Problemy” domyślnie ukryta — lista z danych panelu (te same teksty).
    const findings = await panel.evaluate(() => window.IonPanel.allFindings(window.IonPanel.state.analysis).map((f) => window.IonSEO.t(f.msgKey, ...f.params)));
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
    await panel.waitForFunction(() => document.querySelector('#headings-tree .ion-hrow.ion-flash'), null, { timeout: 4000 }).catch(soft());
    const flashed = await panel.evaluate(() => { const r = document.querySelector('#headings-tree .ion-hrow.ion-flash'); return r && r.querySelector('.ion-htext').textContent; });
    ok(flashed === 'Jak wybrać buty?', 'Blink: klik w etykietę H2 na stronie → mignięcie wiersza w panelu', String(flashed));
    ok((await target.evaluate(() => window.__clicks || 0)) === clicksBefore, 'Blink: klik w etykietę nie dociera do listenerów strony');
    // Klik w wiersz panelu → przewinięcie strony (przewiń najpierw na dół).
    await target.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await panel.click('#headings-tree .ion-hrow.lvl1 > .ion-hline');
    await target.waitForFunction(() => { const r = document.querySelector('h1').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }, null, { timeout: 3000 }).catch(soft());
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
    await panel.waitForFunction(() => document.getElementById('el-selector').textContent === '#h1', null, { timeout: 4000 }).catch(soft());
    ok((await panel.textContent('#el-selector')) === '#h1' && (await panel.textContent('#el-xpath')) === '//*[@id="h1"]', 'Blink: picker przez rozszerzenie → selektor CSS i XPath w panelu');
    ok((await target.evaluate(() => window.__pageClicks || 0)) === 0, 'Blink: klik pickera nie dotarł do listenera strony (capture)');
    const seoRow = await panel.$$eval('#el-seo dd', (dd) => dd.map((d) => d.textContent));
    ok(seoRow[0] === 'tak' && seoRow[1] === 'H1', 'Blink: karta elementu — widoczny, poziom H1', seoRow.join(' | '));
    await panel.click('#btn-pick');
    await target.bringToFront();
    const inner = await (await target.evaluateHandle(() => document.getElementById('sh').shadowRoot.querySelector('.inner'))).asElement().boundingBox();
    await target.mouse.move(inner.x + 15, inner.y + 8);
    await target.mouse.click(inner.x + 15, inner.y + 8);
    await panel.waitForFunction(() => document.getElementById('el-selector').textContent.includes(' >>> '), null, { timeout: 4000 }).catch(soft());
    ok((await panel.textContent('#el-selector')).includes(' >>> '), 'Blink: element w otwartym Shadow DOM → „host >>> element”');
    await panel.click('#btn-pick');
    await target.bringToFront();
    await target.keyboard.press('Escape');
    await panel.waitForFunction(() => document.getElementById('pick-status').textContent.includes('Anulowano'), null, { timeout: 4000 }).catch(soft());
    ok((await panel.textContent('#pick-status')).includes('Anulowano'), 'Blink: Esc anuluje picker');

    // PPM „Analizuj stronę”: routing w SW (handleClick) → panel bez ?tabId= wykonuje akcję.
    await target.goto(`http://127.0.0.1:${port}/problemy`);
    const side = await ctx.newPage();
    trackErrors(errors, side, 'panel-menu');
    await side.goto(`chrome-extension://${extId}/popup/popup.html`);
    await side.waitForFunction(() => window.IonPanel && window.IonPanel.ready);
    await side.evaluate(() => window.IonPanel.ready);
    await sw.evaluate(async (t) => { await self.IonSEO.ContextMenu.handleClick({ menuItemId: 'ion-seo-analyze-page', frameId: 0, pageUrl: t.url }, { id: t.id, windowId: t.windowId, url: t.url }); }, { id: tab.id, windowId: tab.windowId, url: `http://127.0.0.1:${port}/problemy` });
    await side.waitForFunction(() => window.IonPanel.state.analysis && window.IonPanel.state.analysis.meta.title.text === 'Za krótki', null, { timeout: 8000 }).catch(soft());
    const menuRun = await side.evaluate(() => ({ log: window.IonPanel.menuLog.length, view: window.IonPanel.state.view, h1: window.IonPanel.allFindings(window.IonPanel.state.analysis).some((f) => window.IonSEO.t(f.msgKey, ...f.params).includes('Brak nagłówka H1')) }));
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
  ok(types.join('|') === 'Person ×1 (RDFa)|Product ×1 (Microdata)|pozostałe typy (zagnieżdżone, inne słowniki): 1', 'Schema: Microdata + RDFa, błędny JSON-LD; zagnieżdżony Offer w chipie „pozostałe” (v1.4.1, F-15)', types.join(' | '));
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
  ok(row && row[1] === '5' && row[4] === '✓' && row[6] === '✓', 'n-gramy: „buty do biegania” ×5, w title i H1 (v1.6.0: kolumna linii 2 po liczbie)', JSON.stringify(row));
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
  await panel.waitForFunction(() => document.getElementById('el-selector').textContent === '#artykul', null, { timeout: 4000 }).catch(soft());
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
  await side.waitForFunction(() => window.IonPanel.state.selection && !window.IonPanel.state.selection.fromMenu && document.querySelector('#selection-ngrams tbody tr'), null, { timeout: 8000 }).catch(soft());
  const sel = await side.evaluate(() => ({ s: window.IonPanel.state.selection, view: window.IonPanel.state.view, rows: document.querySelectorAll('#selection-ngrams tbody tr').length }));
  ok(sel.s && !sel.s.fromMenu && sel.s.text.includes('\n') && sel.view === 'element' && sel.rows > 0, 'PPM „N-gramy z zaznaczenia”: getSelection() z Blinka (z podziałem linii), n-gramy w karcie', JSON.stringify({ fromMenu: sel.s && sel.s.fromMenu, nl: sel.s && sel.s.text.includes('\n'), rows: sel.rows }));
  await side.close();
  await panel.screenshot({ path: path.join(os.tmpdir(), 'ion-seo-panel-content.png'), fullPage: true });
}

// ---------------- v0.2.0: SSR vs CSR ----------------
async function openSsr(panel, target, port, name) {
  await target.goto(`http://127.0.0.1:${port}/ssr/${name}`);
  await target.waitForFunction(() => window.__ionFixtureDone === true, null, { timeout: 8000 }).catch(soft());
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
  ok(warn.includes('Ponowne pobranie ≠ oryginał') && (await panel.textContent('#ssr-source')).includes('jak użytkownik'), 'Blink: etykieta źródła i ostrzeżenie re-fetch ≠ oryginał');
  await panel.waitForFunction(() => window.IonPanel.state.ssr.diff && window.IonPanel.state.ssr.diff.result, null, { timeout: 8000 }).catch(soft());
  const diff = await panel.evaluate(() => ({ engine: window.IonPanel.diffEngine, pct: window.IonPanel.state.ssr.diff && window.IonPanel.state.ssr.diff.result && window.IonPanel.state.ssr.diff.result.pctAfterJs, ins: document.querySelectorAll('#ssr-diff ins').length }));
  ok(diff.engine === 'worker' && diff.pct === 100 && diff.ins > 0, 'Blink: diff treści w Web Workerze (CSP script-src self), 100% słów po JS', JSON.stringify(diff));
  await panel.click('#btn-ssr-highlight');
  await panel.waitForFunction(() => document.getElementById('btn-ssr-highlight').getAttribute('aria-pressed') === 'true', null, { timeout: 4000 }).catch(soft());
  const st = await overlayState(sw, tab.id);
  ok(st && st.counts.ssr >= 8 && st.legend.ssr && st.legend.ssr[0].startsWith('CSR'), 'Blink: nakładka klas + legenda na stronie', JSON.stringify(st && { counts: st.counts, legend: st.legend }));
  await panel.click('#btn-ssr-highlight');
  const botBefore = requestLog.length;
  await panel.selectOption('#ssr-variant', 'bot');
  await panel.waitForFunction(() => window.IonPanel.ssrFor() && window.IonPanel.ssrFor().variant === 'bot', null, { timeout: 8000 }).catch(soft());
  const botReq = requestLog.slice(botBefore).filter((r) => r.url === '/ssr/pure-csr');
  ok(botReq.length === 1 && !botReq[0].cookie, 'Blink: „jak bot” z panelu — bez cookies', JSON.stringify(botReq));
  ok((await panel.textContent('#ssr-warnings')).includes('dają te same klasy'), 'Blink: porównanie użytkownik vs bot');
  await panel.selectOption('#ssr-variant', 'user');
  await panel.waitForFunction(() => window.IonPanel.ssrFor() && window.IonPanel.ssrFor().variant === 'user', null, { timeout: 8000 }).catch(soft());
  await panel.click('#btn-ssr-source');
  await panel.waitForFunction(() => document.querySelectorAll('#ssr-source-view .ion-src-line').length > 0, null, { timeout: 8000 }).catch(soft());
  const src = await panel.evaluate(() => ({ lines: document.querySelectorAll('#ssr-source-view .ion-src-line').length, ins: document.querySelectorAll('#ssr-source-view .ion-src-i').length }));
  ok(src.lines > 10 && src.ins > 5, 'Blink: źródło vs DOM (diff linii w Workerze)', JSON.stringify(src));
  const md = await panel.evaluate(() => window.IonPanel.botReportMarkdown());
  ok(md.startsWith('# Co widzi bot bez JS') && md.includes('wysokie'), 'Blink: raport „Co widzi bot bez JS” (Markdown)');

  // 3. Sandbox „bez JS” na noscript: treść <noscript> widoczna, skrypty nie działają.
  await openSsr(panel, target, port, 'noscript');
  await runSsr(panel);
  await panel.click('#btn-ssr-sandbox');
  await panel.waitForFunction(() => document.querySelectorAll('#ssr-sandbox iframe').length === 2, null, { timeout: 8000 }).catch(soft());
  await panel.waitForTimeout(500);
  const frames = panel.frames().filter((f) => f !== panel.mainFrame());
  const sbox = [];
  for (const f of frames) {
    sbox.push(await f.evaluate(() => ({ text: document.body ? document.body.innerText.slice(0, 200) : '', done: window.__ionFixtureDone === true, img: document.querySelector('img') ? document.querySelector('img').naturalWidth : -1 })).catch((e) => ({ error: e.message.slice(0, 80) })));
  }
  // v1.6.1 (WK-05): <noscript> jest usuwany z podglądu (piksele GTM / Meta) — treść „Włącz JavaScript” nie może się pojawić, a JS strony nie wykonuje się w żadnej ramce.
  ok(frames.length === 2 && sbox.every((x) => !x.done && !(x.text || '').includes('Włącz JavaScript')), 'Blink: sandbox bez allow-scripts — <noscript> usunięty (WK-05), JS strony nie wykonał się', JSON.stringify(sbox));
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
  await side.waitForFunction(() => document.getElementById('el-ssr').textContent.includes('SSR zmieniony'), null, { timeout: 10000 }).catch(soft());
  const elSsr = await side.textContent('#el-ssr');
  ok(elSsr.includes('SSR zmieniony przez JS') && elSsr.includes('Cena: 199 zł'), 'Blink: PPM „SSR vs CSR dla tego elementu” na cenie → zmieniony przez JS (w HTML: 199 zł)', elSsr.slice(0, 120));
  await side.close();

  // 5. A/B: serwer na przemian zwraca warianty.
  await openSsr(panel, target, port, 'ab-random');
  await panel.click('#btn-ssr-second');
  await panel.waitForFunction(() => window.IonPanel.ssrFor() && window.IonPanel.ssrFor().compare.ab, null, { timeout: 8000 }).catch(soft());
  const ab = await panel.evaluate(() => window.IonPanel.state.ssr && window.IonPanel.state.ssr.result.items.filter((x) => x.unstable).map((x) => x.value));
  ok(ab && ab.length === 1 && /Wariant/.test(ab[0]) && (await panel.textContent('#ssr-warnings')).includes('Dwa pobrania różnią się'), 'Blink: drugie pobranie → baner A/B niestabilny', JSON.stringify(ab));

  // 6. Prawdziwy Service Worker strony i strona-wyzwanie WAF.
  await target.goto(`http://127.0.0.1:${port}/ssr/sw-page`);
  await target.waitForFunction(() => navigator.serviceWorker.controller !== null || window.__ionFixtureDone === false, null, { timeout: 8000 }).catch(soft());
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
  await target.waitForFunction(() => window.__ionFixtureDone === true || window.__ionFixtureReady === true, null, { timeout: 10000 }).catch(soft());
  if (opts.scroll) {
    await target.evaluate(() => window.dispatchEvent(new Event('scroll')));
    await target.waitForFunction(() => window.__ionFixtureDone === true, null, { timeout: 8000 }).catch(soft());
  }
  await panel.waitForFunction(() => window.IonPanel.state.net && (window.IonPanel.state.net.mode === 'record' || window.IonPanel.netFor()), null, { timeout: 10000 }).catch(soft());
  if (opts.autoFinish) await panel.waitForFunction(() => window.IonPanel.netFor(), null, { timeout: 15000 }).catch(soft());
  else {
    await panel.waitForTimeout(150);
    if (!(await panel.evaluate(() => !!window.IonPanel.netFor()))) await panel.click('#btn-net-stop').catch(soft());
  }
  await panel.waitForFunction(() => window.IonPanel.netFor() && !window.IonPanel.state.analyzing && /^Gotowe/.test(document.getElementById('net-status').textContent), null, { timeout: 15000 }).catch(soft());
  if (opts.reconstruct && (await panel.evaluate(() => window.IonPanel.netFor() && window.IonPanel.netFor().candidates.length))) {
    await panel.click('#btn-net-reconstruct');
    await panel.waitForFunction(() => /Odtworzono ciała/.test(document.getElementById('net-status').textContent), null, { timeout: 15000 }).catch(soft());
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
    await target.waitForFunction(() => window.__ionFixtureDone === true, null, { timeout: 8000 }).catch(soft());
    const nativeDuring = await target.evaluate(() => /\[native code\]/.test(Function.prototype.toString.call(window.fetch)));
    const regIds = await sw.evaluate(async () => (await chrome.storage.session.get(null)));
    await panel.waitForFunction(() => window.IonPanel.state.net && window.IonPanel.state.net.mode === 'record', null, { timeout: 8000 }).catch(soft());
    await panel.click('#btn-net-stop').catch(soft());
    await panel.waitForFunction(() => window.IonPanel.netFor(), null, { timeout: 10000 }).catch(soft());
    const nh = await panel.evaluate(() => window.IonPanel.netFor() && { hooks: window.IonPanel.netFor().hooks, hook: window.IonPanel.netFor().records.filter((r) => r.source === 'hook').length, timed: window.IonPanel.netFor().result.items.filter((x) => typeof x.first === 'number').length });
    ok(nativeDuring && nh && !nh.hooks && nh.hook === 0 && nh.timed > 0, '„bez hooków sieci”: fetch strony natywny w trakcie nagrania, brak żądań z hooka, czas z MutationObserver zostaje', JSON.stringify({ nativeDuring, nh, state: Object.keys(regIds) }));
    await panel.uncheck('#net-no-hooks');

    // Narzut nagrywania (kryterium ≤ 15%): SPA 5k węzłów + 50 żądań, mediana z 5 przeładowań.
    const timeTo = async (rec) => {
      if (rec) await panel.evaluate(() => window.IonPanel.netRecord());
      else await target.reload();
      await target.waitForFunction(() => window.__ionFixtureDone === true, null, { timeout: 15000 }).catch(soft());
      const v = await target.evaluate(() => window.__ionDoneAt || null);
      if (rec) {
        await panel.waitForFunction(() => window.IonPanel.state.net && window.IonPanel.state.net.mode === 'record', null, { timeout: 8000 }).catch(soft());
        await panel.evaluate(() => window.IonPanel.netFinish());
        await panel.waitForFunction(() => window.IonPanel.netFor() && !window.IonPanel.state.analyzing, null, { timeout: 15000 }).catch(soft());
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
      await panel.waitForFunction(() => { const a = window.IonPanel.state.analysis; return a && a.scan.url.endsWith('/ajax-perf'); }, null, { timeout: 15000 }).catch(soft());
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
    await side.waitForFunction(() => document.getElementById('el-source').textContent.includes('/api/uzywane'), null, { timeout: 15000 }).catch(soft());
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
  await target.waitForFunction(() => window.__shifted === true, null, { timeout: 5000 }).catch(soft());
  await target.waitForTimeout(300);
  await panel.waitForFunction(() => { const a = window.IonPanel.state.analysis; return a && a.scan.url.endsWith('/s9/perf'); }, null, { timeout: 8000 });
  const reqBefore = requestLog.length;
  await openView(panel, 'perf');
  await panel.waitForFunction(() => window.IonPanel.perfFor() && window.IonPanel.perfFor().analysis.metrics.LCP, null, { timeout: 8000 }).catch(soft());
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
  await panel.waitForFunction(() => window.IonPanel.state.highlighted === 'perf-lcp', null, { timeout: 4000 }).catch(soft());
  const st = await overlayState(sw, tab.id);
  ok(st && st.counts['perf-lcp'] === 1, 'Blink: „Pokaż element LCP” → boks na stronie', JSON.stringify(st && st.counts));
  await panel.click('#btn-perf-cls');
  await panel.waitForFunction(() => window.IonPanel.state.highlighted === 'perf-cls', null, { timeout: 4000 }).catch(soft());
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
  await panel.waitForFunction(() => window.IonPanel.linkStatusFor() && window.IonPanel.linkStatusFor().summary, null, { timeout: 10000 }).catch(soft());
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
  await side.waitForFunction(() => window.IonPanel.state.analysis, null, { timeout: 8000 }).catch(soft());
  await sw.evaluate(async (t) => { await self.IonSEO.ContextMenu.handleClick({ menuItemId: 'ion-seo-check-image', frameId: 0, pageUrl: t.url, srcUrl: t.src }, { id: t.id, windowId: t.windowId, url: t.url }); }, { id: tab.id, windowId: tab.windowId, url: `${base}/s9/links`, src: `${base}/s9/img.png` });
  await side.waitForFunction(() => window.IonPanel.state.urlCheck && window.IonPanel.state.urlCheck.result, null, { timeout: 8000 }).catch(soft());
  const uc = await side.evaluate(() => ({ res: document.getElementById('urlcheck-result').textContent, onpage: document.getElementById('urlcheck-onpage').textContent }));
  ok(uc.res.includes('200') && uc.res.includes('image/png') && uc.onpage.includes('Obraz'), 'Blink: PPM „Sprawdź ten obraz” → status, typ, alt z analizy', JSON.stringify(uc));
  await side.close();

  // Lista URL: 127.0.0.1 (zgoda w kopii testowej) + localhost (bez zgody).
  await openView(panel, 'batch');
  await panel.fill('#batch-input', [`${base}/s9/ok`, `${base}/s9/stary`, `${base}/s9/brak`, `${base}/s9/noindex`, `${base}/nowy-cel`, `http://localhost:${port}/s9/ok`].join('\n'));
  await panel.click('#btn-batch-parse');
  await panel.waitForFunction(() => document.getElementById('batch-parse-info').textContent.includes('6'), null, { timeout: 4000 }).catch(soft());
  await panel.selectOption('#batch-delay', '0');
  const r1 = requestLog.length;
  await panel.click('#btn-batch-start');
  await panel.waitForFunction(() => window.IonPanel.batch.rows.length === 6 && !window.IonPanel.batch.running, null, { timeout: 15000 }).catch(soft());
  const br = await panel.evaluate(() => Object.fromEntries(window.IonPanel.batch.rows.map((r) => [r.url.replace(/^https?:\/\/[^/]+/, (m) => (m.includes('localhost') ? 'localhost' : '')), [r.verdict, r.xRobots || '', r.finalUrl || '']])));
  ok(br['/s9/ok'][0] === 'indexable' && br['/s9/stary'][0] === 'redirect' && br['/s9/stary'][2].endsWith('/s9/ok') && br['/s9/brak'][0] === 'not-found' && br['/s9/noindex'][0] === 'noindex' && br['/nowy-cel'][1].includes('noindex') && br['localhost/s9/ok'][0] === 'blocked', 'Blink: lista URL — indeksowalny, 301 + adres końcowy, 404, X-Robots-Tag noindex, bez zgody (bez żądania)', JSON.stringify(br));
  ok(!requestLog.slice(r1).some((r) => r.host.startsWith('localhost') || r.cookie), 'Blink: lista URL bez żądań do hosta bez zgody i bez cookies');
  await panel.screenshot({ path: path.join(os.tmpdir(), 'ion-seo-panel-batch.png'), fullPage: true }).catch(soft());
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
  // v1.4.1 (U-08): domyślnie „Błędy i ostrzeżenia” — pełną listę daje „Pokaż wszystkie reguły”.
  const problemsOnly = await panel.evaluate(() => document.getElementById('audit-filter').value === 'problems' && [...document.querySelectorAll('#audit-list .ion-audit-row')].every((r) => /st-(fail|warn)/.test(r.className)));
  if (await panel.isVisible('#audit-list .ion-audit-rest button')) await panel.click('#audit-list .ion-audit-rest button');
  const au = await panel.evaluate(() => ({ score: window.IonPanel.state.audit && window.IonPanel.state.audit.score, rules: document.querySelectorAll('#audit-list .ion-audit-row').length, hreflang: (window.IonPanel.state.audit.results.find((r) => r.id === 'hreflang') || {}).status, btn: document.getElementById('a11y-list').textContent.includes('Przyciski bez dostępnej nazwy: 1') }));
  ok(problemsOnly && typeof au.score === 'number' && au.rules >= 40 && au.hreflang === 'fail' && au.btn, 'Blink: audyt — domyślnie błędy i ostrzeżenia, po „Pokaż wszystkie” ≥ 40 reguł, hreflang en-UK = błąd, dostępność (przycisk bez nazwy)', JSON.stringify(au));
  ok(requestLog.length === r0, 'Blink: audyt i dostępność bez żądań do serwera');

  // Raport: karta rozszerzenia z danymi ze storage.session, druk A4 bez ucinania.
  await openView(panel, 'report'); // v1.0.1: raport i migawki — osobny widok (UX-4)
  const pagePromise = ctx.waitForEvent('page', { timeout: 8000 });
  await panel.click('#btn-report-open');
  const rp = await pagePromise;
  await rp.waitForLoadState();
  await rp.waitForFunction(() => window.IonReport && window.IonReport.data && document.querySelector('.ion-report h1'), null, { timeout: 8000 }).catch(soft());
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
  await panel.waitForFunction(() => document.querySelectorAll('#snap-list .ion-snap').length >= 1, null, { timeout: 4000 }).catch(soft());
  const snaps = await sw.evaluate(async () => ((await chrome.storage.local.get('ionseo_snapshots')).ionseo_snapshots || []).length);
  ok(snaps >= 1, 'Blink: migawka zapisana w storage.local');

  // Narzędzia: CSS off/on (computed style), obrys, zoom.
  await openView(panel, 'tools');
  const colorBefore = await target.evaluate(() => getComputedStyle(document.querySelector('h1')).color);
  await panel.click('#btn-tools-css');
  await panel.waitForFunction(() => document.getElementById('btn-tools-css').getAttribute('aria-pressed') === 'true', null, { timeout: 4000 }).catch(soft());
  const off = await target.evaluate(() => ({ color: getComputedStyle(document.querySelector('h1')).color, size: getComputedStyle(document.querySelector('h1')).fontSize }));
  await panel.click('#btn-tools-css');
  await panel.waitForFunction(() => document.getElementById('btn-tools-css').getAttribute('aria-pressed') === 'false', null, { timeout: 4000 }).catch(soft());
  const on = await target.evaluate(() => ({ color: getComputedStyle(document.querySelector('h1')).color, size: getComputedStyle(document.querySelector('h1')).fontSize }));
  ok(colorBefore === 'rgb(200, 0, 0)' && off.color !== colorBefore && off.size !== '30px' && on.color === colorBefore && on.size === '30px', 'Blink: „Wyłącz CSS” wyłącza arkusz i style inline, „Przywróć” bez przeładowania', JSON.stringify({ colorBefore, off, on }));
  await panel.selectOption('#tools-outline-kind', 'deprecated');
  await panel.click('#btn-tools-outline');
  await panel.waitForFunction(() => window.IonPanel.state.highlighted === 'dev-outline', null, { timeout: 4000 }).catch(soft());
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
  await panel.waitForFunction(() => window.IonPanel.state.hreflangReturn, null, { timeout: 8000 }).catch(soft());
  const hr = await panel.evaluate(() => Object.fromEntries(window.IonPanel.state.hreflangReturn.rows.map((r) => [r.url.includes('localhost') ? 'en' : 'de', r.verdict])));
  ok(hr.de === 'ok' && hr.en === 'blocked' && !requestLog.slice(r1).some((r) => r.host.startsWith('localhost')), 'Blink: hreflang — link zwrotny z /s10/de OK, domena bez zgody bez żądania', JSON.stringify(hr));

  // Słownik schema.org: leniwe <script> pod CSP script-src 'self'.
  await openView(panel, 'schema');
  await panel.click('#btn-rich-vocab');
  await panel.waitForFunction(() => window.IonPanel.state.analysis.rich.vocabVersion, null, { timeout: 8000 }).catch(soft());
  const rich = await panel.evaluate(() => ({ v: window.IonPanel.state.analysis.rich.vocabVersion, txt: document.getElementById('schema-rich').textContent.includes('kolorek') }));
  ok(rich.v === '30.1' && rich.txt, 'Blink: słownik schema.org wczytany leniwie z paczki (CSP), nieznana właściwość „kolorek”', JSON.stringify(rich));
  await panel.screenshot({ path: path.join(os.tmpdir(), 'ion-seo-panel-audit.png'), fullPage: true }).catch(soft());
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
  await panel.waitForFunction(() => window.IonPanel.state.analysis.rich.visibleChecked, null, { timeout: 8000 }).catch(soft());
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
  await panel.waitForFunction(() => window.IonPanel.state.analysis.rich.vocabVersion, null, { timeout: 8000 }).catch(soft());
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
  const userDataDir = tmpDir(path.dirname(dir), 'profile-');
  const launchC = () => chromium.launchPersistentContext(userDataDir, { executablePath: exe, headless: true, ignoreHTTPSErrors: true, args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`, '--ignore-certificate-errors'] });
  let ctx = await launchC();
  const errors = [];
  try {
    let sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker', { timeout: 15000 }));
    const extId = new URL(sw.url()).host;
    // v1.8.0 (D-274): plakietka z Ustawień jest domyślnie włączona i ma pierwszeństwo przed „R<n>” / „NI” trybu zaawansowanego —
    // przebieg C sprawdza badge samego trybu (F-HTTP-06), więc plakietka jest tu świadomie wyłączona (zapis jak po 1.8.0).
    await sw.evaluate(() => chrome.storage.local.set({ ionseo_privacy_accepted: true, ionseo_settings: { badgeOn: false, settingsRev: 2 } }));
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
    await opts.waitForFunction(() => document.getElementById('adv-state').textContent.startsWith('⏳'), null, { timeout: 4000 }).catch(soft());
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
    await opts2.waitForFunction(() => document.getElementById('adv-state').textContent.length > 0, null, { timeout: 4000 }).catch(soft());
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
    const badge = (expected) => badgeText(sw, tabId, expected);

    await target.goto(C.chain.start);
    let ch = await waitNav((c) => c.complete && c.hops.length >= 5);
    ok(ch && JSON.stringify(ch.hops.map((h) => h.status)) === JSON.stringify(C.chain.codes) && JSON.stringify(ch.hops.map((h) => h.url)) === JSON.stringify(C.chain.urls), 'C/Blink: kryterium v0.6.0 — nawigacja 301 → 302 → 307 → 308 → 200 odtworzona w 100% (adresy i kody)', ch && ch.hops.map((h) => h.status).join(','));
    ok(ch && ch.hops[0].headers.location === '/chain/b' && ch.hops.every((h) => typeof h.ms === 'number') && !ch.hops.some((h) => 'set-cookie' in h.headers), 'C/Blink: hopy z nagłówkami (Location) i czasem, bez Set-Cookie');
    ok((await badge('R4')) === 'R4', 'C/Blink: badge „R4” przy nawigacji (F-HTTP-06)', await badge());
    await target.goto(C.noindex.start);
    await waitNav((c) => c.hops.length === 2 && c.hops[1].url.endsWith('/noindex/final'));
    ok((await badge('NI')) === 'NI', 'C/Blink: badge „NI” (X-Robots-Tag noindex po 301)', await badge());
    await target.goto(C.seeOther.start);
    ch = await waitNav((c) => c.hops[0] && c.hops[0].status === 303);
    ok(ch && JSON.stringify(ch.hops.map((h) => h.status)) === '[303,200]', 'C/Blink: 303 See Other → 200');
    await target.goto(C.loop.start).catch(soft());
    ch = await waitNav((c) => c.error);
    ok(ch && ch.hops.length >= 20 && ch.error && (await badge('LOOP')) === 'LOOP', 'C/Blink: pętla — Chrome przerywa po 20 przekierowaniach (onErrorOccurred), hopy powtarzają adres → badge „LOOP”', ch && `${ch.hops.length} hopów, ${ch.error}, badge ${await badge()}`);
    if (C.mixed) {
      await target.goto(C.mixed.start).catch(soft());
      ch = await waitNav((c) => c.hops.length === 3 && c.hops[2].url === C.mixed.urls[2]);
      ok(ch && JSON.stringify(ch.hops.map((h) => h.url)) === JSON.stringify(C.mixed.urls) && JSON.stringify(ch.hops.map((h) => h.status)) === JSON.stringify(C.mixed.codes), 'C/Blink: mieszany http → https → http (certyfikat lokalny) — wszystkie hopy', ch && ch.hops.map((h) => h.url).join(' '));
    }
    await target.goto(C.cross.start).catch(soft());
    ch = await waitNav((c) => c.hops[0] && c.hops[0].url === C.cross.start && c.complete);
    ok(ch && ch.hops.length === 2 && ch.hops[1].hidden && ch.hops[1].status === null && !Object.keys(ch.hops[1].headers).length, 'C/Blink: hop na localhost (bez zgody) — tylko adres z Location, zero danych hosta', ch && JSON.stringify(ch.hops.map((h) => [h.url, h.status, !!h.hidden])));
    await target.goto(C.meta.start);
    await target.waitForURL(C.meta.final, { timeout: 5000 }).catch(soft());
    await waitNav((c) => c.hops.at(-1).url === C.meta.final);
    const link = await sw.evaluate(async (t) => { const s = (await chrome.storage.session.get(`ionseo_hops_${t.id}`))[`ionseo_hops_${t.id}`]; const n = self.IonSEO.RedirectChain.navigationFor(s.chains, t.url); return n && n.links; }, { id: tabId, url: C.meta.final });
    ok(link && link.join(',') === 'client', 'C/Blink: meta refresh połączony jako przekierowanie klienta (initiator + ≤ 5 s)', JSON.stringify(link));
    await target.goto(C.js.start);
    await target.waitForURL(C.js.final, { timeout: 5000 }).catch(soft());
    await waitNav((c) => c.hops.at(-1).url === C.js.final);
    const linkJs = await sw.evaluate(async (t) => { const s = (await chrome.storage.session.get(`ionseo_hops_${t.id}`))[`ionseo_hops_${t.id}`]; const n = self.IonSEO.RedirectChain.navigationFor(s.chains, t.url); return n && n.links; }, { id: tabId, url: C.js.final });
    ok(linkJs && linkJs.join(',') === 'client', 'C/Blink: przekierowanie JS (location.replace) połączone', JSON.stringify(linkJs));

    // Panel: karta ADV w HTTP + PPM „Śledź przekierowania linku” (żądanie z panelu, tabId −1).
    await target.goto(C.chain.start);
    await waitNav((c) => c.complete && c.hops.length >= 5 && c.hops[0].url === C.chain.start);
    const panel = await ctx.newPage();
    trackErrors(errors, panel, 'panel-C');
    await panel.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tabId}`);
    await panel.waitForFunction(() => window.IonPanel && window.IonPanel.state.analysis && window.IonPanel.state.analysis.hops && window.IonPanel.state.analysis.hops.hops, null, { timeout: 8000 }).catch(soft());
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
    await side.waitForFunction(() => window.IonPanel.state.urlCheck && (window.IonPanel.state.urlCheck.trace || (window.IonPanel.state.urlCheck.result && document.getElementById('urlcheck-status').textContent)), null, { timeout: 10000 }).catch(soft());
    if (process.env.DEBUG_ADV) {
      const dbg = await side.evaluate(async (u) => JSON.stringify(await window.IonPanel.traceRedirects(u)).slice(0, 1500), C.chain.start);
      console.log('DEBUG trace', dbg, JSON.stringify(await sw.evaluate(() => ({ stats: self.IonSEO.Advanced.stats, st: self.IonSEO.Advanced.state() }))));
    }
    const tr = await side.evaluate(() => { const u = window.IonPanel.state.urlCheck; return { trace: u && u.trace ? u.trace.hops.map((h) => h.status) : null, status: document.getElementById('urlcheck-status').textContent }; });
    ok(tr.trace && JSON.stringify(tr.trace) === JSON.stringify(C.chain.codes), 'C/Blink: PPM „Śledź przekierowania linku” — webRequest widzi żądanie panelu, hopy 301 → … → 200', JSON.stringify(tr));
    await sw.evaluate(async (t) => { await self.IonSEO.ContextMenu.handleClick({ menuItemId: 'ion-seo-trace-link', frameId: 0, pageUrl: t.page, linkUrl: t.url }, { id: t.id, windowId: (await chrome.tabs.get(t.id)).windowId }); }, { id: tabId, url: C.meta.start, page: C.chain.urls[4] });
    await side.waitForFunction((u) => window.IonPanel.state.urlCheck && window.IonPanel.state.urlCheck.url === u && window.IonPanel.state.urlCheck.trace, C.meta.start, { timeout: 10000 }).catch(soft());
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
  const userDataDir = tmpDir(path.dirname(dir), 'profile-');
  const downloads = tmpDir(path.dirname(dir), 'dl-');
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
    await target.waitForFunction(() => window.__swReady === true, null, { timeout: 8000 }).catch(soft());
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
    const dl1 = panel.waitForEvent('download', { timeout: 8000 }).catch(soft());
    await panel.click('[data-export-bar="requests"] [data-format="csv"]');
    const d1 = await dl1;
    const csv = d1 ? fs.readFileSync(await d1.path(), 'utf8') : '';
    ok(csv.includes('big.png') && csv.includes('plain.js'), 'D: HAR-lite — CSV listy żądań zapisany przez chrome.downloads');

    // --- Cache (F-CCH-02/03/05/06) ---
    await openView(panel, 'cache');
    await panel.waitForFunction(() => window.IonPanel.cacheFor(), null, { timeout: 8000 });
    await panel.click('#btn-cache-headers');
    await panel.waitForFunction(() => window.IonPanel.cacheFor() && window.IonPanel.cacheFor().analysis.checked >= 3, null, { timeout: 10000 }).catch(soft());
    const C = await panel.evaluate(() => { const A = window.IonPanel.cacheFor().analysis; return { counts: A.counts, ids: A.findings.map((f) => f.id), checked: A.checked }; });
    ok(C.counts.cache + C.counts.revalidated >= 1, 'D: F-CCH-02 — przy drugim wejściu zasoby z cache przeglądarki', JSON.stringify(C.counts));
    ok(C.ids.includes('cch-static-short') && C.ids.includes('cch-static-no-store'), 'D: F-CCH-03 — nagłówki (HEAD) → krótki cache CSS, no-store JS', C.ids.join(','));
    await panel.click('#btn-cache-sw');
    await panel.waitForSelector('#cache-sw [data-sw-scope]', { timeout: 5000 }).catch(soft());
    const swRows = await panel.$$eval('#cache-sw [data-sw-scope]', (b) => b.length);
    const cs = await panel.textContent('#cache-sw');
    ok(swRows === 1 && cs.includes('ion-test-v1'), 'D: F-CCH-05 — Service Worker strony i Cache Storage', cs.slice(0, 160));
    await panel.click('#cache-sw [data-sw-scope]');
    await confirmYes(panel, '#cache-sw-confirm');
    await panel.waitForFunction(() => document.getElementById('cache-sw-status').textContent.includes('1'), null, { timeout: 5000 }).catch(soft());
    const regs = await target.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length);
    ok(regs === 0, 'D: „Wyrejestruj” po potwierdzeniu — SW usunięty w Blinku', `rejestracje: ${regs}`);
    await panel.click('#btn-cache-cw');
    await confirmYes(panel, '#cache-cw-confirm');
    await panel.waitForFunction(() => document.querySelectorAll('#cache-cw tr').length >= 8, null, { timeout: 40000 }).catch(soft());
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
    await panel.waitForFunction(() => document.querySelectorAll('#clean-compare tr').length >= 9, null, { timeout: 40000 }).catch(soft());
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

    // v1.7.2 (F-01, D-261): import złośliwego pliku — wpisy z „domeną” zawierającą / albo ? są odrzucane (dawniej przechodziły jako ten sam serwis).
    {
      await openView(panel, 'cookies');
      const evil = { format: 'ion-seo-cookies', version: 1, cookies: [
        { name: 'zly1', value: 'x', domain: 'localhost/.127.0.0.1', path: '/' },
        { name: 'zly2', value: 'x', domain: 'localhost?.127.0.0.1', path: '/' },
        { name: 'dobre171', value: 'ok', domain: '127.0.0.1', path: '/' },
      ] };
      const pimp = panel.evaluate((t) => window.IonPanel.cookiesImportText(t), JSON.stringify(evil));
      await panel.waitForSelector('#cki-import-confirm [data-confirm="yes"]', { timeout: 8000 });
      const boxText = await panel.$eval('#cki-import-confirm', (e) => e.textContent);
      await panel.click('#cki-import-confirm [data-confirm="yes"]');
      const imported = await pimp;
      const names = await sw.evaluate(async () => (await chrome.cookies.getAll({})).map((c) => `${c.name}@${c.domain}`));
      ok(imported === 1 && names.some((x) => x.startsWith('dobre171@')) && !names.some((x) => /^zly/.test(x)), 'D: v1.7.2 F-01 — import złośliwego pliku: tylko poprawny wpis zapisany, zły host nie dostał ciasteczek', JSON.stringify({ imported, names }));
      ok(/niepoprawn/i.test(boxText) && boxText.includes('127.0.0.1'), 'D: v1.7.2 F-01 — okno potwierdzenia: domeny docelowe i liczba odrzuconych', boxText.slice(0, 200));
      await sw.evaluate(async () => { await chrome.cookies.remove({ url: 'http://127.0.0.1/', name: 'dobre171' }); });
    }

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
    const badge = await badgeText(sw, tab.id, 'NOJS');
    ok(rules.length === 1 && rules[0][0] === tab.id && badge === 'NOJS', 'D: jedna reguła sesyjna dla tej karty + badge NOJS', JSON.stringify({ rules, badge }));
    ok(await panel.isVisible('#jsoff-bar'), 'D: wskaźnik „JS wyłączony” w panelu');
    await panel.waitForFunction(() => window.IonPanel.state.analysis && !window.IonPanel.state.analyzing, null, { timeout: 10000 }).catch(soft());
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
  const userDataDir = tmpDir(path.dirname(dir), 'profile-');
  const downloads = tmpDir(path.dirname(dir), 'dl-');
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
    await panel.waitForFunction(() => window.IonPanel.privacyFor().policy, null, { timeout: 8000 }).catch(soft());
    const pol = srv.log.slice(logBefore).filter((l) => l.path.startsWith('/p/polityka'));
    ok(pol.length === 1 && (await panel.textContent('#prv-policy')).includes('skarg'), 'E: „Sprawdź treść polityki” — jedno żądanie do tej samej domeny, sekcje w UI', JSON.stringify(pol));
    // Prawdziwa interakcja z kartą → wpis first-input; żądania po niej nie są liczone.
    await target.bringToFront();
    await target.click('h1');
    await new Promise((r) => setTimeout(r, 300));
    await target.evaluate(() => { const port = new URL(document.querySelector('script[src*="cookiebot"]').src).port; const i = new Image(); i.src = `https://connect.facebook.net:${port}/after-click.gif`; document.body.appendChild(i); });
    await new Promise((r) => setTimeout(r, 500));
    await panel.click('#btn-prv-run');
    await panel.waitForFunction(() => window.IonPanel.privacyFor() && window.IonPanel.privacyFor().report.beforeConsent.status === 'interaction', null, { timeout: 8000 }).catch(soft());
    const bc2 = await panel.evaluate(() => { const b = window.IonPanel.privacyFor().report.beforeConsent; return { s: b.status, cutoff: b.cutoff, type: b.inputType, hosts: b.rows.map((r) => r.host), all: window.IonPanel.privacyFor().report.trackers.rows.map((r) => r.host) }; });
    ok(bc2.s === 'interaction' && bc2.cutoff > 0 && /pointer|mouse|click/.test(bc2.type) && bc2.all.includes('connect.facebook.net') && !bc2.hosts.includes('connect.facebook.net'), 'E: F-RES-06 — klik w stronę = granica (first-input); żądanie po kliknięciu poza listą „przed zgodą”', JSON.stringify(bc2));
    await panel.bringToFront();
    const dlm = panel.waitForEvent('download', { timeout: 8000 }).catch(soft());
    await panel.click('[data-export-bar="privacy"] [data-format="md"]');
    const dm = await dlm;
    const md = dm ? fs.readFileSync(await dm.path(), 'utf8') : '';
    ok(md.includes('To nie jest porada prawna') && md.includes('## Zasoby przed zgodą') && !md.includes('jan@example.com'), 'E: raport Markdown przez chrome.downloads — zastrzeżenie, zasoby przed zgodą, bez e-maila');

    // --- HAR 1.2 (F-HAR-01/02) i cache przez webRequest (F-CCH-01) ---
    await target.goto(`${srv.base}/p/cache`);
    await target.waitForFunction(() => window.__done === true, null, { timeout: 8000 }).catch(soft());
    await panel.waitForFunction((b) => window.IonPanel.state.scan && window.IonPanel.state.scan.url.startsWith(`${b}/p/cache`) && !window.IonPanel.state.analyzing, srv.base, { timeout: 10000 });
    await openView(panel, 'har');
    await panel.waitForFunction(() => document.getElementById('har-mode').textContent.length > 0, null, { timeout: 5000 }).catch(soft());
    ok(!(await panel.textContent('#har-mode')).includes('ograniczeniami'), 'E: HAR — tryb pełny (webRequest aktywny)', (await panel.textContent('#har-mode')).slice(0, 80));
    await panel.click('#btn-har-record');
    await panel.waitForFunction(() => window.IonPanel.state.har && window.IonPanel.state.har.items.length >= 1, null, { timeout: 45000 }).catch(soft());
    const H1 = await panel.evaluate(() => { const it = window.IonPanel.state.har.items[0]; const e = it.har.log.entries; const find = (p) => e.find((x) => x.request.url.includes(p)); const hv = (x, n, side) => ((x && x[side].headers) || []).filter((h) => h.name.toLowerCase() === n).map((h) => h.value); return { urls: e.map((x) => `${x.request.url.replace(/^https?:\/\/[^/]+/, '')} ${x.response.status} ${x._resourceType || ''}`), n: e.length, limited: it.limited, version: it.har.log.version, css: hv(find('/p/a.css'), 'etag', 'response'), cc: hv(find('/p/a.css'), 'cache-control', 'response'), vary: hv(find('/p/a.css'), 'vary', 'response'), auth: hv(find('/p/api'), 'authorization', 'request'), api: !!find('/p/api') }; });
    ok(H1.n >= 4 && H1.version === '1.2' && H1.limited === false && H1.api, 'E: F-HAR-01 — nagranie HAR 1.2 z webRequest (dokument, CSS, JS, obraz, fetch)', JSON.stringify(H1));
    ok(H1.css.includes('"a1"') && H1.cc.some((v) => v.includes('max-age=60')) && H1.vary.includes('User-Agent'), 'E: pełne nagłówki odpowiedzi z webRequest (ETag, Cache-Control, Vary)', JSON.stringify([H1.css, H1.cc, H1.vary]));
    // Obraz z pamięci renderera (memory cache, ten sam obraz przy przeładowaniu) nie daje wpisu ani w Resource Timing, ani w webRequest — ograniczenie przeglądarki (D-130).
    ok(!H1.auth.some((v) => v.includes(SECRET)), 'E: Authorization zredagowany już przy zapisie w SW (sekret nie trafia do pamięci panelu)', JSON.stringify(H1.auth));
    const sess = await sw.evaluate(async () => JSON.stringify(await chrome.storage.session.get(null)) + JSON.stringify(await chrome.storage.local.get(null)));
    ok(!sess.includes(SECRET), 'E: sekret nie trafia do storage.session ani storage.local');
    await panel.waitForSelector('#btn-har-save', { state: 'visible', timeout: 5000 });
    const dlh = panel.waitForEvent('download', { timeout: 8000 }).catch(soft());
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
    await panel.waitForFunction(() => window.IonPanel.state.har.items.length >= 2, null, { timeout: 8000 }).catch(soft());
    const H3 = await panel.evaluate(() => ({ items: window.IonPanel.state.har.items.map((x) => x.source), status: document.getElementById('har-import-status').textContent }));
    ok(H3.items.join(',') === 'record,import', 'E: F-HAR-03 — import pliku .har w panelu (lokalnie)', JSON.stringify(H3));
    await panel.click('#btn-har-compare');
    await panel.waitForFunction(() => document.getElementById('har-compare').textContent.length > 0, null, { timeout: 5000 }).catch(soft());
    ok((await panel.textContent('#har-compare')).length > 0, 'E: F-HAR-04 — porównanie nagrania z importem');

    await openView(panel, 'cache');
    await panel.waitForFunction(() => window.IonPanel.cacheFor(), null, { timeout: 8000 }).catch(soft());
    await panel.click('#btn-cache-wr');
    await panel.waitForFunction(() => window.IonPanel.cacheFor() && Object.values(window.IonPanel.cacheFor().headers || {}).filter((h) => h.src === 'webRequest').length >= 3, null, { timeout: 20000 }).catch(soft());
    const CW = await panel.evaluate(() => { const c = window.IonPanel.cacheFor(); return { wr: Object.values(c.headers || {}).filter((h) => h.src === 'webRequest').length, ids: c.analysis.findings.map((f) => f.id) }; });
    ok(CW.wr >= 3 && CW.ids.includes('cch-static-no-store'), 'E: F-CCH-01 — „Odczytaj nagłówki wszystkich zasobów” (webRequest): no-store na JS', JSON.stringify(CW));
    // v1.6.2 (WL-30): przeładowanie z pominięciem pamięci podręcznej — także zasób z krótkim cache (a.css max-age=60) ma nagłówki i trafia do audytu.
    ok(CW.wr >= 5 && CW.ids.includes('cch-static-short'), 'E: WL-30 — „Odczytaj nagłówki wszystkich zasobów” widzi także zasoby z pamięci podręcznej: ≥ 5 nagłówków (1.6.1: 4) i cch-static-short dla a.css (max-age=60)', JSON.stringify(CW));

    // --- IA-04 / PF-01 / PF-02 w Blinku ---
    await openView(panel, 'links');
    await panel.waitForFunction(() => document.querySelectorAll('#view-links .ion-card-toggle').length >= 2, null, { timeout: 5000 }).catch(soft());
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
  const userDataDir = tmpDir(path.dirname(dir), 'profile-');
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
    await panel.waitForFunction(() => window.IonPanel.privacyFor(), null, { timeout: 10000 }).catch(soft());
    if (!(await panel.evaluate(() => !!window.IonPanel.privacyFor()))) await panel.click('#btn-prv-run');
    await panel.waitForFunction(() => window.IonPanel.privacyFor(), null, { timeout: 10000 });
    const B = await panel.evaluate(() => { const R = window.IonPanel.privacyFor().report; return { ids: R.byArea.banner.map((x) => `${x.id}:${x.level}`), m: R.banner && R.banner.measured, ui: document.querySelectorAll('#prv-areas [data-prv-area="banner"] li').length }; });
    ok(B.ids.includes('bnr-size:risk') && B.ids.includes('bnr-style:risk') && B.ids.includes('bnr-contrast:risk') && B.m && B.m.area >= 1.5 && B.m.reject.contrast < 3 && B.m.accept.contrast >= 4.5, 'F: F-GDPR-04 — nierównorzędne przyciski zmierzone w Blinku (rozmiar, kontrast WCAG, link vs przycisk)', JSON.stringify(B.m));
    ok(B.ids.includes('bnr-prechecked:risk') && B.ids.includes('bnr-implied:risk') && B.ids.includes('bnr-reopen:fact') && B.ids.includes('bnr-policy:fact') && B.ui >= 6, 'F: F-GDPR-04 — zaznaczona kategoria, „korzystając ze strony”, link „Ustawienia cookies”, polityka; obszar w UI', B.ids.join(','));

    // --- F-GDPR-02: przed zgodą w czystym stanie (tryb czysty z potwierdzeniem) ---
    await panel.waitForFunction(() => !document.getElementById('btn-tst-clean').disabled, null, { timeout: 5000 }).catch(soft());
    await panel.click('#btn-tst-clean');
    await confirmYes(panel, '#tst-confirm');
    await panel.waitForFunction(() => window.IonPanel.consentTestFor() && window.IonPanel.consentTestFor().before, null, { timeout: 30000 }).catch(soft());
    const T1 = await panel.evaluate(() => { const c = window.IonPanel.consentTestFor(); const it = window.IonPanel.consentTestItems(); return { fresh: c && c.before.fresh, src: c && c.before.cookieSource, ids: it.map((x) => `${x.id}:${x.level}`), gcs: c && c.before.gcs.map((g) => g.gcs), rows: document.querySelectorAll('#tst-table tr').length }; });
    ok(T1.fresh && T1.src === 'api' && T1.ids.includes('tst-before-trackers:risk') && T1.gcs.includes('G100') && T1.rows === 10, 'F: F-GDPR-02 — „przed zgodą” po trybie czystym (chrome.cookies): GA z gcs=G100 przed interakcją → Ryzyko, tabela metryk', JSON.stringify(T1));
    // --- F-GDPR-03: użytkownik klika „Odrzuć” NA STRONIE; panel zapisuje stan ---
    await target.bringToFront();
    await target.evaluate(() => { window.__clicks = 0; document.addEventListener('click', () => window.__clicks++, true); });
    await target.click('#rej');
    await new Promise((r) => setTimeout(r, 900));
    await panel.bringToFront();
    await panel.click('#btn-tst-reject');
    await panel.waitForFunction(() => window.IonPanel.consentTestFor() && window.IonPanel.consentTestFor().reject, null, { timeout: 15000 }).catch(soft());
    const clicksAfterReject = await target.evaluate(() => window.__clicks);
    const T2 = await panel.evaluate(() => window.IonPanel.consentTestItems().filter((x) => x.step === 'reject').map((x) => `${x.id}:${x.level}:${x.params.join('|')}`));
    ok(T2.some((x) => x.startsWith('tst-decision:fact:CookieConsent')) && T2.some((x) => x.startsWith('tst-reject-cm:fact')) && T2.some((x) => /^tst-reject-trackers:risk:.*connect\.facebook\.net/.test(x)) && T2.some((x) => /^tst-reject-cookies:risk:.*_fbp/.test(x)), 'F: F-GDPR-03 — po odrzuceniu: decyzja CMP, Consent Mode „denied”, a mimo to piksel Meta i _fbp → Ryzyko', T2.join(' ; '));
    // --- „po akceptacji”: ponownie czysty stan, potem „Akceptuj wszystkie” na stronie ---
    await panel.click('#btn-tst-clean');
    await confirmYes(panel, '#tst-confirm');
    await panel.waitForFunction(() => { const c = window.IonPanel.consentTestFor(); return c && c.before && !c.reject; }, null, { timeout: 30000 }).catch(soft());
    await target.bringToFront();
    await target.click('#acc');
    await new Promise((r) => setTimeout(r, 900));
    await panel.bringToFront();
    await panel.click('#btn-tst-accept');
    await panel.waitForFunction(() => window.IonPanel.consentTestFor() && window.IonPanel.consentTestFor().accept, null, { timeout: 15000 }).catch(soft());
    const T3 = await panel.evaluate(() => window.IonPanel.consentTestItems().filter((x) => x.step === 'accept').map((x) => `${x.id}:${x.level}:${x.params.join('|')}`));
    ok(T3.some((x) => /^tst-accept-cm:fact:.*ad_storage=granted/.test(x)) && T3.some((x) => /^tst-accept-trackers:fact:.*google-analytics/.test(x)) && T3.some((x) => /^tst-accept-cookies:fact:.*_ga/.test(x)) && !T3.some((x) => x.includes(':risk:')), 'F: F-GDPR-03 — po akceptacji: Consent Mode „granted”, GA (gcs=G111) i _ga jako fakty, bez ryzyk', T3.join(' ; '));
    ok(clicksAfterReject === 1 && !srv.log.some((l) => /polityka/.test(l.path)), 'F: wtyczka niczego nie kliknęła (na stronie tylko 1 klik — użytkownika) i nic nie pobrała sama', JSON.stringify({ clicksAfterReject }));

    // --- F-GDPR-10: raport do druku / PDF, migawki ---
    const repP = ctx.waitForEvent('page', { timeout: 8000 }).catch(soft());
    await panel.click('#btn-prv-report-open');
    const rp = await repP;
    let R = { notice: '', h2: [], pdf: 0, scripts: -1 };
    if (rp) {
      await rp.waitForFunction(() => window.IonReport && window.IonReport.data, null, { timeout: 8000 }).catch(soft());
      R = await rp.evaluate(() => ({ notice: (document.querySelector('.ion-report .notice') || {}).textContent || '', h2: [...document.querySelectorAll('.ion-report h2')].map((h) => h.textContent), wide: [...document.querySelectorAll('.ion-report table')].filter((t) => t.scrollWidth > t.clientWidth + 1).length }));
      R.pdf = (await rp.pdf({ format: 'A4' })).length;
      await rp.close();
    }
    ok(/porada prawna/.test(R.notice) && R.h2.some((h) => /Baner zgód/.test(h)) && R.h2.some((h) => /Test zgód/.test(h)) && R.h2.some((h) => /Zalecenia/.test(h)) && R.pdf > 20000 && R.wide === 0, 'F: F-GDPR-10 — raport RODO w karcie rozszerzenia: zastrzeżenie, obszary, test zgód, zalecenia, PDF A4 bez przepełnień', JSON.stringify({ h2: R.h2.length, pdf: R.pdf, wide: R.wide }));
    await panel.click('#btn-prv-snap-save');
    await panel.waitForFunction(() => document.querySelectorAll('#prv-snap-list [data-prv-snap-compare]').length === 1, null, { timeout: 5000 }).catch(soft());
    const snaps = await sw.evaluate(async () => (await chrome.storage.local.get('ionseo_privacy_snapshots')).ionseo_privacy_snapshots || []);
    const cookieVals = await sw.evaluate(async () => (await chrome.cookies.getAll({ domain: '127.0.0.1' })).map((c) => c.value).filter((v) => v.length > 6));
    ok(snaps.length === 1 && cookieVals.length > 0 && !cookieVals.some((v) => JSON.stringify(snaps).includes(v)), 'F: migawka RODO w storage.local bez wartości ciasteczek', JSON.stringify({ n: snaps.length, vals: cookieVals.length }));
    await panel.click('#prv-snap-list [data-prv-snap-compare]');
    await panel.waitForFunction(() => document.getElementById('prv-snap-diff').textContent.includes('Porównanie'), null, { timeout: 5000 }).catch(soft());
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
  const userDataDir = tmpDir(path.dirname(dir), 'profile-');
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
    await panel.waitForFunction(() => window.IonPanel.serp.data, null, { timeout: 8000 }).catch(soft());
    const SR = await panel.evaluate(() => { const d = window.IonPanel.serp.data || { organic: [], paa: [], related: [], aio: {} }; return { org: d.organic.map((o) => o.url), paa: d.paa.length, rel: d.related.length, aio: d.aio.domains || [], ads: d.ads }; });
    ok(SR.org.length === 3 && SR.paa === 3 && SR.rel === 3 && SR.aio.length === 2 && SR.ads === 2 && srv.log.length === before, 'G: F-SERP-01/02 — Blink: 3 wyniki organiczne (bez reklam, karuzeli, duplikatów), PAA, podobne wyszukiwania, domeny przeglądu od AI; zero żądań', JSON.stringify(SR));
    await panel.click('#btn-serp-numbers');
    await panel.waitForFunction(() => /3/.test(document.getElementById('serp-action-status').textContent), null, { timeout: 5000 }).catch(soft());
    ok(/3/.test(await panel.textContent('#serp-action-status')), 'G: numeracja #1–#3 na stronie wyników (nakładka)', await panel.textContent('#serp-action-status'));

    // --- TF-IDF vs konkurencja + encje + FOG na stronie 127.0.0.1 ---
    await target.goto(`http://127.0.0.1:${port}/g4/article`);
    await panel.waitForFunction(() => { const a = window.IonPanel.state.analysis; return a && /g4\/article/.test(a.scan.url) && !window.IonPanel.state.analyzing; }, null, { timeout: 10000 });
    await openView(panel, 'content');
    await panel.waitForFunction(() => window.IonPanel.state.text && /FOG-PL/.test(document.getElementById('content-stats').textContent), null, { timeout: 8000 }).catch(soft());
    const C = await panel.evaluate(() => ({ fog: /FOG-PL/.test(document.getElementById('content-stats').textContent), ent: window.IonPanel.entityRows().map((e) => e.name) }));
    ok(C.fog && C.ent.includes('Biegacz') && C.ent.includes('Anna Nowak'), 'G: F-CNT-05/06 — indeks FOG-PL i encje (treść + schema + link Wiki) w Blinku', JSON.stringify(C));
    await panel.fill('#tfidf-input', `http://localhost:${port}/g4/comp-a\nhttp://localhost:${port}/g4/comp-b`);
    await panel.click('#btn-tfidf-run');
    await panel.waitForFunction(() => window.IonPanel.tfidf.result, null, { timeout: 10000 }).catch(soft());
    const T = await panel.evaluate(() => ({ gaps: window.IonPanel.tfidfRows().filter((r) => r.status === 'luka').map((r) => r.phrase), docs: (window.IonPanel.tfidf.docs || []).map((d) => d.ok) }));
    const compReq = srv.log.filter((l) => l.path.startsWith('/g4/comp'));
    ok(T.gaps.includes('drop butów') && T.docs.every(Boolean) && compReq.length === 2 && compReq.every((l) => !l.cookie), 'G: F-CNT-04 — TF-IDF: 2 strony konkurencji z innego hosta (bez cookies), luka „drop butów”', JSON.stringify({ T, n: compReq.length }));

    // --- F-HTTP-07: „jak Googlebot” — prawdziwa reguła DNR w Chromium ---
    await target.goto(`http://127.0.0.1:${port}/g4/ua`);
    await panel.waitForFunction(() => { const a = window.IonPanel.state.analysis; return a && /g4\/ua/.test(a.scan.url) && !window.IonPanel.state.analyzing; }, null, { timeout: 10000 });
    await openView(panel, 'render');
    await panel.evaluate(() => window.IonPanel.runSsr({ variant: 'bot', ua: 'googlebot' }));
    await panel.waitForFunction(() => window.IonPanel.ssrFor() && window.IonPanel.ssrFor().ua === 'googlebot', null, { timeout: 10000 }).catch(soft());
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

// ---------------- H: v1.4.1 — poprawki z przeglądu Fable ----------------
async function partH(port) {
  console.log('\n— H: v1.4.1 — status 404 z nawigacji, zmiany po analizie, układ 280–480 px —');
  const { ctx, sw, extId } = await launch(makeTestCopy());
  const errors = [];
  const out = process.env.UX_OUT ? path.resolve(process.env.UX_OUT) : null;
  try {
    await sw.evaluate(() => chrome.storage.local.set({ ionseo_privacy_accepted: true, ionseo_nav: { intro: true } }));
    const target = await ctx.newPage();
    await target.setViewportSize({ width: 1000, height: 900 });
    await target.goto(`http://127.0.0.1:${port}/v141/404`);
    await target.bringToFront();
    const tab = await activeTab(sw);
    const panel = await ctx.newPage();
    trackErrors(errors, panel, 'panel-h');
    await panel.setViewportSize({ width: 400, height: 860 });
    await panel.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tab.id}`);
    await panel.waitForFunction(() => window.IonPanel && window.IonPanel.state.analysis, null, { timeout: 10000 });
    // F-01: bez żadnego kliknięcia.
    const f01 = await panel.evaluate(() => {
      const a = window.IonPanel.state.analysis;
      const g = a.indexing.bots.find((b) => b.bot.id === 'googlebot');
      return { nav: a.scan.nav, verdict: g.verdict, reasons: g.reasons.map((r) => r.msgKey), summary: document.getElementById('overview-summary').textContent, http: window.IonPanel.httpFor(a.scan) };
    });
    ok(f01.nav && f01.nav.responseStatus === 404 && f01.verdict === 'not-indexable' && !f01.http, 'H: F-01 — Blink: status 404 z PerformanceNavigationTiming bez „Sprawdź HTTP” → nieindeksowalna', JSON.stringify({ nav: f01.nav, verdict: f01.verdict }));
    ok(f01.summary.includes('404 (status nawigacji') && !f01.summary.includes('przy statusie 200') && !f01.reasons.includes('idxSoft404'), 'H: F-01 — Przegląd: „Status HTTP: 404 (status nawigacji…)”, bez „soft 404 przy statusie 200”');
    const reqs404 = requests.filter((r) => r === '/v141/404').length;
    ok(reqs404 === 1, 'H: F-01 — zero dodatkowych żądań (tylko nawigacja karty)', `żądań: ${reqs404}`);
    // F-03: title zmieniony przez JS 3,5 s po load → pasek „Strona zmieniła się po analizie”.
    await target.goto(`http://127.0.0.1:${port}/v141/late`);
    await panel.waitForFunction(() => window.IonPanel.state.analysis && /\/v141\/late/.test(window.IonPanel.state.analysis.scan.url), null, { timeout: 10000 });
    const t0 = await panel.evaluate(() => window.IonPanel.state.scan.titles[0]);
    await panel.waitForSelector('#changed-bar:not(.ion-hidden)', { timeout: 8000 }).catch(soft());
    const bar = await panel.evaluate(() => ({ shown: !document.getElementById('changed-bar').classList.contains('ion-hidden'), text: document.getElementById('changed-text').textContent }));
    ok(t0 === 'Ładowanie…' && bar.shown && bar.text.includes('title'), 'H: F-03 — Blink: title zmieniony po analizie → pasek „Strona zmieniła się po analizie: title”', JSON.stringify({ t0, bar }));
    if (out) await panel.screenshot({ path: path.join(out, 'v141-changed-bar-400.png') });
    await panel.click('#btn-changed-reanalyze');
    await panel.waitForFunction(() => /po 3,5 s/.test(window.IonPanel.state.scan.titles[0]) && document.getElementById('changed-bar').classList.contains('ion-hidden'), null, { timeout: 8000 }).catch(soft());
    const t1 = await panel.evaluate(() => ({ title: window.IonPanel.state.scan.titles[0], hidden: document.getElementById('changed-bar').classList.contains('ion-hidden') }));
    ok(/po 3,5 s/.test(t1.title) && t1.hidden, 'H: F-03 — „Analizuj ponownie” → aktualny title, pasek znika', JSON.stringify(t1));
    // U-01/U-02/U-05: 22 widoki × 280/320/400/480 px — nic poza ekranem, okruszek z pełną nazwą widoku.
    await target.goto(`http://127.0.0.1:${port}/v141/layout`);
    await panel.waitForFunction(() => window.IonPanel.state.analysis && /\/v141\/layout/.test(window.IonPanel.state.analysis.scan.url), null, { timeout: 10000 });
    const views = await panel.evaluate(() => Object.keys(window.IonPanel.VIEW_META));
    const bad = [];
    const crumbBad = [];
    const brokenWords = [];
    for (const w of [280, 320, 400, 480]) {
      await panel.setViewportSize({ width: w, height: 800 });
      for (const v of views) {
        await openView(panel, v);
        await panel.waitForTimeout(60);
        if (await panel.isVisible('#launcher').catch(() => false)) await panel.keyboard.press('Escape');
        const lp = await panel.evaluate(layoutProbe, `#view-${v}`);
        const boxes = await panel.evaluate((sel) => {
          const vw = document.documentElement.clientWidth;
          return [...document.querySelectorAll(`${sel} .ion-table-wrap, ${sel} .ion-sch-graph`)].filter((e) => e.offsetParent !== null && e.getBoundingClientRect().right > vw + 1).length;
        }, `#view-${v}`);
        if (lp.hscroll || lp.outsideCount || boxes) bad.push(`${v}@${w}: ${lp.outside.join(' | ')}${boxes ? ` (kontenery: ${boxes})` : ''}${lp.hscroll ? ' hscroll' : ''}`);
        if (w === 320 || w === 400) {
          // U-03: słowo < 20 znaków w komórce tabeli (poza adresami) nie może być podzielone na dwie linie.
          const broken = await panel.evaluate((sel) => {
            const outw = [];
            for (const td of document.querySelectorAll(`${sel} .ion-table td`)) {
              if (td.offsetParent === null || td.closest('.ion-col-url, .ion-wrap-anywhere') || td.classList.contains('ion-col-url')) continue;
              const walker = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
              for (let n = walker.nextNode(); n; n = walker.nextNode()) {
                for (const m of n.data.matchAll(/[\p{L}\p{N}]{2,19}/gu)) {
                  const r = document.createRange();
                  r.setStart(n, m.index);
                  r.setEnd(n, m.index + m[0].length);
                  const tops = new Set([...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top)));
                  if (tops.size > 1 && outw.length < 4) outw.push(m[0]);
                }
              }
            }
            return outw;
          }, `#view-${v}`);
          if (broken.length) brokenWords.push(`${v}@${w}: ${broken.join(', ')}`);
        }
        const cr = await panel.evaluate(() => { const e = document.querySelector('#nav-crumb .ion-crumb-view'); return e && e.offsetParent !== null ? e.scrollWidth <= e.clientWidth + 1 : true; });
        if (!cr) crumbBad.push(`${v}@${w}`);
        if (out && w === 320 && ['links', 'schema', 'cache', 'content'].includes(v)) await panel.screenshot({ path: path.join(out, `v141-${v}-320.png`) });
      }
    }
    ok(!bad.length, `H: U-01 — ${views.length} widoków × 280/320/400/480 px po analizie: bez poziomego przewijania panelu, tabele i graf @id w swoich kontenerach`, bad.slice(0, 6).join(' || '));
    ok(!brokenWords.length, 'H: U-03 — w komórkach tabel (poza adresami) żadne słowo krótsze niż 20 znaków nie jest dzielone (320 i 400 px)', brokenWords.slice(0, 8).join(' || '));
    ok(!crumbBad.length, 'H: U-02 — okruszek: pełna nazwa widoku przy 280–480 px (ucinana jest grupa)', crumbBad.slice(0, 6).join(', '));
    await panel.setViewportSize({ width: 400, height: 860 });
    // U-06: duplikaty linków — pary menu / stopka zwinięte do licznika.
    await openView(panel, 'links');
    const dup = await panel.evaluate(() => ({ cards: document.querySelectorAll('#dup-list .ion-dup').length, typical: (document.querySelector('#dup-list .ion-dup-typical') || { textContent: '' }).textContent, h: document.getElementById('view-links').getBoundingClientRect().height }));
    ok(dup.cards === 0 && /Ukryto 5 typowych powtórzeń/.test(dup.typical), 'H: U-06 — 5 par menu + stopka jako jedno zdanie zamiast 5 kart', JSON.stringify(dup));
    // U-19: paleta z kartą.
    await panel.click('#btn-launcher');
    await panel.fill('#launcher-search', 'canonical');
    const hit = await panel.isVisible('#launcher-results [data-card="idx-canonical"]');
    if (hit) await panel.click('#launcher-results [data-card="idx-canonical"]');
    await panel.waitForTimeout(150);
    const atCard = await panel.evaluate(() => { const c = document.getElementById('idx-canonical').closest('.ion-card'); const r = c.getBoundingClientRect(); return window.IonPanel.state.view === 'indexing' && r.top < window.innerHeight && r.bottom > 0; });
    ok(hit && atCard, 'H: U-19 — Ctrl+K „canonical” → karta Canonical w widoku Indeksacja (przewinięta do widoku)');
    ok(errors.length === 0, 'H: brak błędów konsoli panelu', errors.slice(0, 3).join(' | '));
  } finally {
    await ctx.close();
  }
}

// v1.4.2 — przebieg I (branding ion301, D-160…D-163): logo z paczki w nagłówku / stopce / Ustawieniach /
// pełnej karcie / raporcie, zero żądań poza wtyczką i serwerem testowym, kontrast elementów w barwach marki
// (jasny i ciemny motyw) liczony z computed style Blinka, brak przepełnienia nagłówka przy 280–480 px.
function brandProbe() {
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: v[0], g: v[1], b: v[2], a: v.length > 3 ? v[3] : 1 }; };
  const lum = ({ r, g, b }) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const rs = getComputedStyle(document.documentElement);
  const brand = ['--ion-primary', '--ion-primary-dark', '--ion-brand-dark'].map((k) => rs.getPropertyValue(k).trim().toLowerCase());
  const hex = (c) => '#' + [c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, '0')).join('');
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a >= 0.99) return c; } return { r: 255, g: 255, b: 255, a: 1 }; };
  const bad = [];
  let checked = 0;
  for (const el of document.querySelectorAll('body *')) {
    if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') continue;
    if (el.disabled || el.closest('[disabled], .ion-hidden')) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
    if (!own) continue;
    const cs = getComputedStyle(el);
    if (parseFloat(cs.opacity) < 1) continue;
    const fg = parse(cs.color);
    const bg = bgOf(el);
    if (!fg) continue;
    if (!brand.includes(hex(fg)) && !brand.includes(hex(bg))) continue; // tylko elementy w barwach marki
    checked++;
    const r = ratio(fg, bg);
    if (r < 4.5 && bad.length < 6) bad.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} „${el.textContent.trim().slice(0, 20)}” ${hex(fg)}/${hex(bg)} ${r.toFixed(2)}`);
  }
  const logo = document.querySelector('.ion-header .ion-brand-logo');
  const plate = document.querySelector('.ion-footer .ion-brand-plate');
  const header = document.querySelector('.ion-header');
  const h1 = document.querySelector('.ion-header h1');
  const lr = logo && logo.getBoundingClientRect();
  return {
    theme: document.documentElement.dataset.theme,
    headerBg: hex(parse(getComputedStyle(header).backgroundColor)),
    logo: logo ? { src: logo.getAttribute('src'), ok: logo.complete && logo.naturalWidth > 0, w: Math.round(lr.width), h: Math.round(lr.height), right: Math.round(lr.right) } : null,
    plate: plate ? { ok: plate.complete && plate.naturalWidth > 0, h: Math.round(plate.getBoundingClientRect().height) } : null,
    h1: h1 ? { text: h1.textContent, clipped: h1.scrollWidth > h1.clientWidth + 1 } : null,
    headerOverflow: header.scrollWidth > header.clientWidth + 1,
    hscroll: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    checked, bad,
  };
}

async function partI(port) {
  console.log('\n— I: v1.4.2 — branding ion301: logo z paczki, paleta marki, kontrast w obu motywach —');
  const { ctx, sw, extId } = await launch(makeTestCopy());
  const errors = [];
  const out = process.env.UX_OUT ? path.resolve(process.env.UX_OUT) : null;
  const foreign = [];
  ctx.on('request', (r) => { const u = r.url(); if (!/^(chrome-extension:|data:|blob:|about:)/.test(u) && !u.startsWith(`http://127.0.0.1:${port}/`)) foreign.push(u); });
  const extReq = [];
  ctx.on('request', (r) => { if (/\/assets\/brand\//.test(r.url())) extReq.push(r.url()); });
  try {
    await sw.evaluate(() => chrome.storage.local.set({ ionseo_privacy_accepted: true, ionseo_nav: { intro: true } }));
    const target = await ctx.newPage();
    await target.setViewportSize({ width: 1000, height: 900 });
    await target.goto(`http://127.0.0.1:${port}/v141/layout`);
    await target.bringToFront();
    const tab = await activeTab(sw);
    const panel = await ctx.newPage();
    trackErrors(errors, panel, 'panel-i');
    await panel.setViewportSize({ width: 400, height: 860 });
    await panel.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tab.id}`);
    await panel.waitForFunction(() => window.IonPanel && window.IonPanel.state.analysis, null, { timeout: 10000 });
    const rows = [];
    const badAll = [];
    for (const scheme of ['light', 'dark']) {
      await panel.emulateMedia({ colorScheme: scheme });
      for (const w of [280, 400, 480]) {
        await panel.setViewportSize({ width: w, height: 800 });
        for (const v of ['overview', 'audit', 'schema', 'links']) {
          await openView(panel, v);
          await panel.waitForTimeout(80);
          if (await panel.isVisible('#launcher').catch(() => false)) await panel.keyboard.press('Escape');
          const p = await panel.evaluate(brandProbe);
          rows.push({ scheme, w, v, p });
          if (p.bad.length) badAll.push(`${scheme}@${w}/${v}: ${p.bad.join(' | ')}`);
        }
        await openView(panel, 'overview');
        await panel.evaluate(() => window.scrollTo(0, 0));
        if (out) await panel.screenshot({ path: path.join(out, `v142-overview-${w}-${scheme}.png`) });
      }
    }
    const first = rows[0].p;
    ok(rows.every((r) => r.p.logo && r.p.logo.ok && r.p.logo.src === '../assets/brand/ion301-logo.svg' && r.p.logo.h === 16 && r.p.logo.w >= 60), 'I: logo ion301 w nagłówku wczytane z paczki (16 px wysokości) przy 280 / 400 / 480 px w obu motywach', JSON.stringify(first.logo));
    ok(rows.every((r) => r.p.plate && r.p.plate.ok && r.p.plate.h === 22), 'I: logo na tabliczce w stopce wczytane (22 px)');
    ok(rows.every((r) => r.p.headerBg === '#08351a'), 'I: nagłówek #08351A (ciemny kolor marki) w jasnym i ciemnym motywie', [...new Set(rows.map((r) => r.p.headerBg))].join(','));
    ok(rows.every((r) => r.p.theme === r.scheme), 'I: motyw ciemny przełącza się z prefers-color-scheme', [...new Set(rows.map((r) => r.p.theme))].join(','));
    ok(rows.every((r) => !r.p.headerOverflow && !r.p.hscroll && r.p.h1.text === 'Ion SEO' && !r.p.h1.clipped), 'I: nagłówek bez przepełnienia, „Ion SEO” nieucięte, bez poziomego przewijania (280–480 px)', JSON.stringify(rows.filter((r) => r.p.headerOverflow || r.p.hscroll || r.p.h1.clipped).map((r) => `${r.scheme}@${r.w}/${r.v}`)));
    const checked = rows.reduce((a, r) => a + r.p.checked, 0);
    ok(!badAll.length && checked > 50, `I: kontrast ≥ 4,5:1 wszystkich tekstów w barwach marki (computed style Blinka, ${checked} pomiarów, 4 widoki × 3 szerokości × 2 motywy)`, badAll.slice(0, 4).join(' || '));
    // forced-colors (Windows, D-147): białe logo zachowuje własne ciemne tło marki.
    await panel.emulateMedia({ colorScheme: 'light', forcedColors: 'active' });
    const fc = await panel.evaluate(() => { const i = document.querySelector('.ion-header .ion-brand-logo'); return { bg: getComputedStyle(i).backgroundColor, adj: getComputedStyle(i).forcedColorAdjust, fc: matchMedia('(forced-colors: active)').matches }; });
    ok(fc.fc && fc.bg === 'rgb(8, 53, 26)' && fc.adj === 'none', 'I: forced-colors — logo w nagłówku na własnym tle #08351A (nie znika na systemowym tle)', JSON.stringify(fc));
    await panel.emulateMedia({ forcedColors: 'none' });
    // Pełna karta ⤢ — logo 20 px.
    const full = await ctx.newPage();
    trackErrors(errors, full, 'full-i');
    await full.setViewportSize({ width: 1200, height: 800 });
    await full.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tab.id}`);
    await full.waitForFunction(() => window.IonPanel && window.IonPanel.state.analysis, null, { timeout: 10000 });
    const fp = await full.evaluate(brandProbe);
    ok(fp.logo && fp.logo.ok && fp.logo.h === 20 && !fp.headerOverflow, 'I: pełna karta ⤢ — logo 20 px, nagłówek bez przepełnienia', JSON.stringify(fp.logo));
    if (out) await full.screenshot({ path: path.join(out, 'v142-fulltab-1200.png') });
    await full.close();
    // Ustawienia → Polecane.
    const opts = await ctx.newPage();
    trackErrors(errors, opts, 'options-i');
    for (const scheme of ['light', 'dark']) {
      await opts.emulateMedia({ colorScheme: scheme });
      await opts.setViewportSize({ width: 400, height: 900 });
      await opts.goto(`chrome-extension://${extId}/options/options.html`);
      await opts.waitForSelector('#recommended-card .ion-recommended-logo', { timeout: 5000 });
      const op = await opts.evaluate(() => { const i = document.querySelector('#recommended-card .ion-recommended-logo'); i.scrollIntoView({ block: 'center' }); return { ok: i.complete && i.naturalWidth > 0, h: Math.round(i.getBoundingClientRect().height), hscroll: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 }; });
      const ob = await opts.evaluate(brandProbe);
      ok(op.ok && op.h === 24 && !op.hscroll && ob.logo && ob.logo.ok && !ob.bad.length, `I: Ustawienia (${scheme}) — logo w „Polecane” i w nagłówku, kontrast barw marki`, JSON.stringify({ op, bad: ob.bad }));
      if (out) await opts.screenshot({ path: path.join(out, `v142-options-recommended-400-${scheme}.png`) });
    }
    await opts.close();
    // Raport do druku: logo inline, wydruk A4 z tłem tabliczki.
    await sw.evaluate(() => chrome.storage.session.set({ ionseo_report: { meta: { version: '1.4.2', generatedLocal: '22.12.2026', url: 'http://127.0.0.1/v141/layout', title: 'Demo' }, labels: { heading: 'Raport SEO', url: 'Adres', pageTitle: 'Tytuł', generated: 'Wygenerowano', footer: 'Ion SEO', none: '—' }, sections: [] } }));
    const rep = await ctx.newPage();
    trackErrors(errors, rep, 'report-i');
    await rep.setViewportSize({ width: 900, height: 700 });
    await rep.goto(`chrome-extension://${extId}/popup/report.html`);
    await rep.waitForSelector('#report-root svg.brand', { timeout: 5000 });
    const rp = await rep.evaluate(() => { const s = document.querySelector('#report-root svg.brand'); const r = s.getBoundingClientRect(); return { h: Math.round(r.height), w: Math.round(r.width), paths: s.querySelectorAll('path').length, pri: getComputedStyle(document.querySelector('.ion-report h1')).color }; });
    ok(rp.h === 26 && rp.w > 60 && rp.paths === 8 && rp.pri === 'rgb(35, 123, 35)', 'I: raport do druku — logo inline (26 px, 8 ścieżek), nagłówek w zieleni marki', JSON.stringify(rp));
    const pdf = await rep.pdf({ format: 'A4', printBackground: false });
    ok(pdf.length > 1000, 'I: raport → PDF A4', `${pdf.length} B`);
    if (out) await rep.screenshot({ path: path.join(out, 'v142-report.png') });
    await rep.close();
    ok(extReq.length > 0 && extReq.every((u) => u.startsWith(`chrome-extension://${extId}/assets/brand/`)), 'I: pliki logo pobierane wyłącznie z paczki (chrome-extension://…/assets/brand/)', `${extReq.length} żądań`);
    ok(foreign.length === 0, 'I: zero żądań poza wtyczką i serwerem testowym (żadnego logo ani fontu z sieci)', foreign.slice(0, 3).join(' | '));
    ok(errors.length === 0, 'I: brak błędów konsoli', errors.slice(0, 3).join(' | '));
  } finally {
    await ctx.close();
  }
}

// v1.4.3 — przebieg J (konfigurowalny Przegląd, D-166…D-170): domyślny wygląd bez zapisu, „Dostosuj”
// z klawiatury (Enter / Spacja / Alt+↓, fokus i aria-live), przeciąganie myszą (HTML5 DnD w Blinku),
// preset, „Przywróć domyślne”, trwałość po przeładowaniu, lustro w Ustawieniach (storage.onChanged
// na żywo), pasek krytyczny, układ i kontrast przy 280 / 400 / 480 px w obu motywach.
function ovProbe(sel) {
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: v[0], g: v[1], b: v[2], a: v.length > 3 ? v[3] : 1 }; };
  const lum = ({ r, g, b }) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a >= 0.99) return c; } return { r: 255, g: 255, b: 255, a: 1 }; };
  const root = document.querySelector(sel);
  const bad = [];
  let checked = 0;
  for (const el of root.querySelectorAll('*')) {
    if (el.offsetParent === null || el.disabled || el.closest('[disabled], .ion-hidden')) continue;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) continue;
    const cs = getComputedStyle(el);
    let op = 1;
    for (let e = el; e; e = e.parentElement) op *= parseFloat(getComputedStyle(e).opacity);
    if (op < 1) continue;
    const fg = parse(cs.color);
    if (!fg) continue;
    checked++;
    const r = ratio(fg, bgOf(el));
    if (r < 4.5 && bad.length < 5) bad.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} „${el.textContent.trim().slice(0, 18)}” ${r.toFixed(2)}`);
  }
  const small = [...root.querySelectorAll('button, input, select')].filter((b) => b.offsetParent !== null).map((b) => b.getBoundingClientRect()).filter((r) => r.width < 24 && r.height < 24 && !(r.width >= 16 && r.height >= 16)).length;
  const moves = [...root.querySelectorAll('.ion-ov-move')].filter((b) => b.offsetParent !== null).map((b) => b.getBoundingClientRect());
  return { checked, bad, small, minMove: moves.length ? Math.min(...moves.map((r) => Math.min(r.width, r.height))) : null, hscroll: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, overflow: [...root.querySelectorAll('.ion-ov-item')].some((li) => li.scrollWidth > li.clientWidth + 1) };
}

async function partJ(port) {
  console.log('\n— J: v1.4.3 — konfigurowalny Przegląd —');
  const { ctx, sw, extId } = await launch(makeTestCopy());
  const errors = [];
  const out = process.env.UX_OUT ? path.resolve(process.env.UX_OUT) : null;
  const foreign = [];
  ctx.on('request', (r) => { const u = r.url(); if (!/^(chrome-extension:|data:|blob:|about:)/.test(u) && !u.startsWith(`http://127.0.0.1:${port}/`)) foreign.push(u); });
  const stored = () => sw.evaluate(() => chrome.storage.local.get('ionseo_overview').then((r) => r.ionseo_overview || null));
  const order = (p) => p.evaluate(() => [...document.querySelectorAll('#overview-results > [data-ov-seg], #overview-results > [data-ov]')].filter((c) => !c.classList.contains('ion-hidden')).map((c) => (c.dataset.ovSeg ? `rows:${c.dataset.ovRows}` : c.dataset.ov)));
  const focused = (p) => p.evaluate(() => { const a = document.activeElement; const li = a && a.closest('[data-ov-item]'); return { id: a && a.id, move: a && a.dataset.ovMove, item: li && li.dataset.ovItem }; });
  try {
    await sw.evaluate(() => chrome.storage.local.set({ ionseo_privacy_accepted: true, ionseo_nav: { intro: true } }));
    const target = await ctx.newPage();
    await target.setViewportSize({ width: 1000, height: 900 });
    await target.goto(`http://127.0.0.1:${port}/v141/layout`);
    await target.bringToFront();
    const tab = await activeTab(sw);
    const panel = await ctx.newPage();
    trackErrors(errors, panel, 'panel-j');
    await panel.setViewportSize({ width: 400, height: 860 });
    const url = `chrome-extension://${extId}/popup/popup.html?tabId=${tab.id}`;
    await panel.goto(url);
    await panel.waitForFunction(() => window.IonPanel && window.IonPanel.state.analysis, null, { timeout: 10000 });
    const def = await order(panel);
    const rows = await panel.$$eval('#overview-summary dt', (d) => d.length);
    ok(def.join('|') === 'rows:audit,indexability,meta,headings,quick,schema,tech,ssr|serp|todo|report' && rows === 18 && (await stored()) === null, 'J: domyślny Przegląd (18 wierszy Podsumowania, 4 karty — „Problemy” domyślnie ukryte od v1.5.0, U-09), nic nie zapisano', def.join('|'));
    if (out) { await panel.evaluate(() => window.scrollTo(0, 0)); await panel.screenshot({ path: path.join(out, 'v143-overview-default-400.png') }); }

    // klawiatura: Enter na „Dostosuj”
    await panel.focus('#btn-overview-customize');
    await panel.keyboard.press('Enter');
    await panel.waitForSelector('#overview-customize:not(.ion-hidden)', { timeout: 3000 });
    const f0 = await focused(panel);
    ok(f0.id === 'ovp-preset' && (await panel.getAttribute('#btn-overview-customize', 'aria-expanded')) === 'true', 'J: Enter na „Dostosuj” otwiera edytor, fokus na zestawie, aria-expanded', JSON.stringify(f0));
    // Spacja na przełączniku „Podgląd w Google”
    await panel.focus('#ovp-item-serp');
    await panel.keyboard.press('Space');
    await panel.waitForFunction(() => document.querySelector('[data-ov="serp"]').classList.contains('ion-hidden'), null, { timeout: 3000 });
    const live1 = await panel.textContent('#ovp-live');
    ok(live1 === '„Podgląd w Google” — ukryta w Przeglądzie.' && (await focused(panel)).id === 'ovp-item-serp' && ((await stored()) || { off: [] }).off.includes('serp'), 'J: Spacja przełącza kartę, aria-live, fokus zostaje, zapis w storage.local', live1);
    // Enter na ↑ „Meta”
    await panel.focus('[data-ov-item="meta"] [data-ov-move="up"]');
    await panel.keyboard.press('Enter');
    await panel.waitForFunction(() => window.IonPanel.overviewLayout().order[1] === 'meta', null, { timeout: 3000 });
    const f1 = await focused(panel);
    const live2 = await panel.textContent('#ovp-live');
    ok(f1.item === 'meta' && f1.move === 'up' && live2 === '„Meta” — pozycja 2 z 13.', 'J: Enter na ↑ przesuwa „Meta”, fokus na tym samym przycisku, komunikat pozycji', JSON.stringify({ f1, live2 }));
    await panel.keyboard.press('Enter');
    await panel.waitForFunction(() => window.IonPanel.overviewLayout().order[0] === 'meta', null, { timeout: 3000 });
    const f2 = await focused(panel);
    ok(f2.item === 'meta' && f2.move === 'down', 'J: na górze ↑ nieaktywne — fokus przechodzi na ↓ (nie ginie)', JSON.stringify(f2));
    // Alt+↓ na przełączniku
    await panel.focus('#ovp-item-meta');
    await panel.keyboard.press('Alt+ArrowDown');
    await panel.waitForFunction(() => window.IonPanel.overviewLayout().order[1] === 'meta', null, { timeout: 3000 });
    ok((await focused(panel)).id === 'ovp-item-meta', 'J: Alt+↓ na przełączniku przesuwa element, fokus zostaje');
    const sumFirst = await panel.$$eval('#overview-summary dt', (d) => d.slice(0, 2).map((x) => x.textContent));
    ok(sumFirst[0] === 'Audyt on-page' && sumFirst[1] === 'Title', 'J: Podsumowanie od razu w nowej kolejności (Meta przed Indeksowalnością)', sumFirst.join(','));
    // przeciąganie myszą: „Raport i eksport” nad „Wynik audytu”
    // Cała lista w kadrze (headless nie przewija strony w trakcie przeciągania).
    await panel.setViewportSize({ width: 400, height: 1800 });
    await panel.evaluate(() => document.getElementById('overview-customize').scrollIntoView({ block: 'start' }));
    const box = await panel.locator('[data-ov-item="audit"]').boundingBox();
    await panel.locator('[data-ov-item="report"] .ion-ov-handle').dragTo(panel.locator('[data-ov-item="audit"]'), { targetPosition: { x: 20, y: 3 } });
    await panel.waitForTimeout(150);
    const lay = await panel.evaluate(() => window.IonPanel.overviewLayout().order);
    ok(lay.indexOf('report') === lay.indexOf('audit') - 1 && /^„Raport i eksport” — pozycja \d+ z 13\.$/.test(await panel.textContent('#ovp-live')), 'J: przeciąganie myszą (HTML5 DnD) wstawia „Raport” przed „Wynik audytu”', JSON.stringify({ lay: lay.slice(0, 4), box: box && Math.round(box.height) }));
    const ord2 = await order(panel);
    ok(ord2.indexOf('report') >= 0 && ord2.indexOf('report') < ord2.findIndex((x) => x.includes('audit')), 'J: karty w DOM w nowej kolejności (Raport przed kartą z wynikiem audytu)', ord2.join('|'));
    // układ i kontrast edytora 280 / 400 / 480 px, jasny / ciemny
    const probes = [];
    for (const scheme of ['light', 'dark']) {
      await panel.emulateMedia({ colorScheme: scheme });
      for (const w of [280, 400, 480]) {
        await panel.setViewportSize({ width: w, height: 860 });
        await panel.waitForTimeout(60);
        const p = await panel.evaluate(ovProbe, '#overview-customize');
        probes.push({ scheme, w, p });
        if (out) { await panel.evaluate(() => document.getElementById('overview-customize').scrollIntoView({ block: 'start' })); await panel.screenshot({ path: path.join(out, `v143-customize-${w}-${scheme}.png`) }); }
      }
    }
    ok(probes.every((x) => !x.p.hscroll && !x.p.overflow), 'J: edytor bez poziomego przewijania i przepełnienia przy 280 / 400 / 480 px (oba motywy)', JSON.stringify(probes.filter((x) => x.p.hscroll || x.p.overflow).map((x) => `${x.scheme}@${x.w}`)));
    ok(probes.every((x) => x.p.minMove >= 24 && x.p.small === 0), 'J: cele dotyku ≥ 24 px (↑ ↓ ' + probes[0].p.minMove + ' px)', JSON.stringify(probes.map((x) => [x.w, x.p.minMove, x.p.small])));
    ok(probes.every((x) => !x.p.bad.length && x.p.checked > 30), `J: kontrast tekstów edytora ≥ 4,5:1 (${probes.reduce((a, x) => a + x.p.checked, 0)} pomiarów, computed style)`, probes.filter((x) => x.p.bad.length).map((x) => `${x.scheme}@${x.w}: ${x.p.bad.join(' | ')}`).join(' || '));
    await panel.emulateMedia({ colorScheme: 'light' });
    await panel.setViewportSize({ width: 400, height: 860 });
    // preset
    await panel.selectOption('#ovp-preset', 'developer');
    await panel.waitForFunction(() => window.IonPanel.overviewLayout().order[0] === 'indexability', null, { timeout: 3000 });
    const dev = await order(panel);
    ok(dev.join('|') === 'rows:indexability,ssr,cwv,tech,meta,schema|todo|report', 'J: preset Developer', dev.join('|'));
    ok(!(await panel.evaluate(() => !!window.IonPanel.state.perf)), 'J: włączony wiersz CWV nie uruchamia pomiaru w tle');
    // reset
    await panel.click('#ovp-reset');
    await panel.waitForFunction(() => document.getElementById('ovp-live').textContent.includes('domyślny'), null, { timeout: 3000 });
    ok((await stored()) === null && (await order(panel)).join('|') === def.join('|') && (await focused(panel)).id === 'ovp-preset', 'J: „Przywróć domyślne” — zapis usunięty, układ domyślny, fokus na zestawie');
    // Escape
    await panel.keyboard.press('Escape');
    ok((await panel.isHidden('#overview-customize')) && (await focused(panel)).id === 'btn-overview-customize', 'J: Escape zamyka edytor, fokus wraca na „Dostosuj”');
    // trwałość po przeładowaniu
    await panel.click('#btn-overview-customize');
    await panel.selectOption('#ovp-preset', 'auditor');
    await panel.waitForFunction(() => window.IonPanel.overviewLayout().order[0] === 'audit' && document.getElementById('ovp-preset').value === 'auditor', null, { timeout: 3000 });
    const aud = await order(panel);
    await panel.reload();
    await panel.waitForFunction(() => window.IonPanel && window.IonPanel.state.analysis, null, { timeout: 10000 });
    const after = await order(panel);
    ok(after.join('|') === aud.join('|') && aud.join('|') === 'rows:audit,indexability,meta,headings,quick,schema|todo|serp|report', 'J: układ „Audytor SEO” zostaje po przeładowaniu panelu', after.join('|'));
    // Ustawienia: lustro + zmiana na żywo w otwartym panelu
    const opts = await ctx.newPage();
    trackErrors(errors, opts, 'options-j');
    await opts.setViewportSize({ width: 400, height: 900 });
    await opts.goto(`chrome-extension://${extId}/options/options.html`);
    await opts.waitForSelector('#opt-ov-preset', { timeout: 5000 });
    ok((await opts.inputValue('#opt-ov-preset')) === 'auditor', 'J: Ustawienia → Przegląd pokazują ten sam zestaw (Audytor SEO)');
    await opts.check('#opt-ov-item-cwv');
    await panel.waitForFunction(() => window.IonPanel.overviewShows('cwv'), null, { timeout: 3000 }).catch(soft());
    ok(await panel.evaluate(() => window.IonPanel.overviewShows('cwv') && [...document.querySelectorAll('#overview-results dt')].some((d) => d.textContent === 'Core Web Vitals')), 'J: zmiana w Ustawieniach → otwarty panel odświeża Przegląd bez przeładowania');
    for (const scheme of ['light', 'dark']) {
      await opts.emulateMedia({ colorScheme: scheme });
      for (const w of [280, 480]) {
        await opts.setViewportSize({ width: w, height: 900 });
        await opts.evaluate(() => document.getElementById('overview-card').scrollIntoView({ block: 'start' }));
        const p = await opts.evaluate(ovProbe, '#overview-card');
        ok(!p.hscroll && !p.overflow && !p.bad.length && p.minMove >= 24, `J: Ustawienia (${scheme}, ${w} px) — edytor bez przepełnienia, kontrast ≥ 4,5:1, cele ≥ 24 px`, JSON.stringify(p.bad));
        if (out && w === 480) await opts.screenshot({ path: path.join(out, `v143-options-overview-${w}-${scheme}.png`) });
      }
    }
    await opts.click('#opt-ov-reset');
    await panel.waitForFunction(() => window.IonPanel.overviewLayout().order[0] === 'audit' && !window.IonPanel.overviewShows('cwv') && window.IonPanel.overviewShows('serp'), null, { timeout: 3000 }).catch(soft());
    ok((await stored()) === null && (await order(panel)).join('|') === def.join('|'), 'J: „Przywróć domyślne” w Ustawieniach → panel wraca do układu domyślnego');
    await opts.close();
    // moduł wyłączony → karta znika, Przegląd zostaje
    await sw.evaluate(() => chrome.storage.local.get('ionseo_settings').then((r) => chrome.storage.local.set({ ionseo_settings: Object.assign({}, r.ionseo_settings || {}, { modules: { audit: false } }) })));
    await panel.waitForFunction(() => document.getElementById('overview-todo-card').classList.contains('ion-hidden') && ![...document.querySelectorAll('#overview-summary dt')].some((d) => d.textContent === 'Audyt on-page'), null, { timeout: 4000 }).catch(soft());
    const modOff = await order(panel);
    ok(!modOff.some((x) => x === 'todo' || x.includes('audit')) && modOff.includes('serp') && modOff.includes('report'), 'J: wyłączony moduł Audyt → „Wynik audytu” i „Do poprawy” znikają, reszta Przeglądu zostaje', modOff.join('|'));
    await sw.evaluate(() => chrome.storage.local.get('ionseo_settings').then((r) => chrome.storage.local.set({ ionseo_settings: Object.assign({}, r.ionseo_settings || {}, { modules: {} }) })));
    // pasek krytyczny: ukryta Indeksowalność + noindex
    await panel.evaluate(() => window.IonPanel.setOverviewLayout(window.IonSEO.OverviewLayout.setOn(window.IonPanel.overviewLayout(), 'indexability', false)));
    await target.goto(`http://127.0.0.1:${port}/v143/noindex`);
    await panel.waitForFunction(() => window.IonPanel.state.analysis && /noindex/.test(window.IonPanel.state.analysis.scan.url), null, { timeout: 10000 });
    await panel.waitForFunction(() => !document.getElementById('overview-critical').classList.contains('ion-hidden'), null, { timeout: 4000 }).catch(soft());
    const crit = await panel.evaluate(() => ({ shown: !document.getElementById('overview-critical').classList.contains('ion-hidden'), text: document.getElementById('overview-critical-text').textContent }));
    ok(crit.shown && /nieindeksowalna/.test(crit.text) && /noindex/.test(crit.text), 'J: noindex przy ukrytej karcie Indeksowalności → pasek ostrzeżenia', crit.text);
    for (const scheme of ['light', 'dark']) {
      await panel.emulateMedia({ colorScheme: scheme });
      const p = await panel.evaluate(ovProbe, '#overview-critical');
      ok(!p.bad.length && p.checked > 0, `J: pasek krytyczny — kontrast ≥ 4,5:1 (${scheme})`, p.bad.join(' | '));
      if (out) await panel.screenshot({ path: path.join(out, `v143-critical-400-${scheme}.png`) });
    }
    await panel.emulateMedia({ colorScheme: 'light' });
    await panel.click('#btn-overview-critical-show');
    await panel.waitForFunction(() => document.getElementById('overview-critical').classList.contains('ion-hidden'), null, { timeout: 3000 }).catch(soft());
    ok(await panel.evaluate(() => document.getElementById('overview-critical').classList.contains('ion-hidden') && window.IonPanel.overviewShows('indexability') && document.activeElement && document.activeElement.dataset.goto === 'indexing'), 'J: „Pokaż kartę” przywraca Indeksowalność i ustawia fokus na jej wierszu');
    await panel.evaluate(() => window.IonSEO.OverviewLayout.reset());
    ok(foreign.length === 0, 'J: zero żądań poza wtyczką i serwerem testowym', foreign.slice(0, 3).join(' | '));
    ok(errors.length === 0, 'J: brak błędów konsoli', errors.slice(0, 3).join(' | '));
  } finally {
    await ctx.close();
  }
}

// v1.5.0 — przebieg K (raport i porównanie, D-172…D-183): U-10 w Audycie, „Pełny audyt” (lista żądań przed
// kliknięciem, tylko domena karty, „Anuluj” i licznik), raport „Dla klienta” (≤ 2 strony A4, bez instrukcji dla
// operatora, bez wartości ciasteczek i sekretów, logo wykonawcy), „Dla developera”, porównanie przed / po i dwóch
// adresów z eksportem, tekst alt na obrazach (F-12), U-13, jeden przycisk zgodności w Schema, 280 / 400 / 480 px.
async function partK(port) {
  console.log('\n— K: v1.5.0 — raport i porównanie —');
  const { ctx, sw, extId } = await launch(makeTestCopy());
  const errors = [];
  const out = process.env.UX_OUT ? path.resolve(process.env.UX_OUT) : null;
  const foreign = [];
  ctx.on('request', (r) => { const u = r.url(); if (!/^(chrome-extension:|data:|blob:|about:)/.test(u) && !u.startsWith(`http://127.0.0.1:${port}/`)) foreign.push(u); });
  try {
    await sw.evaluate((logo) => chrome.storage.local.set({ ionseo_privacy_accepted: true, ionseo_nav: { intro: true }, ionseo_report_brand: { contractor: 'Agencja Testowa', logo } }), `data:image/png;base64,${PNG_1.toString('base64')}`);
    const target = await ctx.newPage();
    await target.setViewportSize({ width: 1000, height: 900 });
    await target.goto(`http://127.0.0.1:${port}/v150/page?token=SEKRET150`);
    await target.bringToFront();
    const tab = await activeTab(sw);
    const panel = await ctx.newPage();
    trackErrors(errors, panel, 'panel-k');
    await panel.setViewportSize({ width: 400, height: 900 });
    await panel.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tab.id}`);
    await panel.waitForFunction(() => window.IonPanel && window.IonPanel.state.analysis && window.IonPanel.state.reportBrand, null, { timeout: 10000 });

    // U-10 + pełny audyt
    await openView(panel, 'audit');
    const alt = await panel.textContent('#audit-list [data-rule="img-alt"]').catch(() => '');
    ok(/Obrazy bez atrybutu alt/.test(alt), 'K: U-10 — reguła z błędem nazwana jako problem', alt.trim().slice(0, 60));
    const reqs = await panel.$$eval('#full-audit-req-list li', (li) => li.map((x) => x.textContent));
    ok(reqs.length >= 3 && reqs.every((r) => r.includes(`http://127.0.0.1:${port}/`)) && !reqs.join(' ').includes('SEKRET150'), 'K: lista żądań „Pełnego audytu” przed kliknięciem — tylko domena karty, sekret w adresie zredagowany', reqs.join(' | '));
    const n0 = requestLog.length;
    await panel.click('#btn-full-audit');
    const cancelVisible = await panel.waitForSelector('.ion-op[data-op="full-audit"] .ion-op-cancel', { timeout: 3000 }).then(() => true).catch(() => false);
    await panel.waitForFunction(() => /Pełny audyt (gotowy|przerwany)/.test(document.getElementById('full-audit-status').textContent), null, { timeout: 20000 }).catch(soft());
    const fa = await panel.evaluate(() => ({ status: document.getElementById('full-audit-status').textContent, http: !!window.IonPanel.httpFor(window.IonPanel.state.scan), ssr: !!window.IonPanel.ssrFor(), perf: !!window.IonPanel.perfFor(), res: !!window.IonPanel.resFor(), cov: window.IonPanel.auditFor().coverage }));
    const sent = requestLog.slice(n0).filter((r) => !r.url.startsWith('/v150/img.png'));
    ok(cancelVisible && /gotowy/.test(fa.status) && fa.http && fa.ssr && fa.perf && fa.res, 'K: „Pełny audyt” jednym kliknięciem — HTTP, SSR vs CSR, wydajność, zasoby; „Anuluj” widoczne w trakcie', JSON.stringify(fa));
    ok(sent.length >= 2 && sent.length <= reqs.length && sent.every((r) => r.host === `127.0.0.1:${port}`), 'K: pełny audyt — żądania tylko do domeny karty i nie więcej niż na liście', sent.map((r) => r.url).join(' '));
    const n1 = requestLog.length;
    await panel.click('#btn-full-audit');
    await panel.waitForTimeout(800);
    ok(requestLog.slice(n1).filter((r) => !r.url.startsWith('/v150/img.png')).length === 0, 'K: drugi pełny audyt nie powtarza żądań');

    // F-12 tekst alt na obrazach
    await openView(panel, 'images');
    await panel.selectOption('#images-hl-kind', 'alttext');
    await panel.click('#btn-images-highlight');
    await panel.waitForTimeout(400);
    const ov = await overlayState(sw, tab.id);
    const kinds = await panel.evaluate(() => window.IonPanel.altOverlayItems(window.IonPanel.state.analysis).map((i) => i.kind));
    ok(ov && ov.counts.images === 9 && kinds.filter((k) => k === 'noalt').length === 5 && (ov.legend.images || []).some((x) => x.includes('(5)')), 'K: F-12 — 9 obrazów z etykietą alt, 5 czerwonych „brak alt”, legenda', JSON.stringify(ov && { c: ov.counts, l: ov.legend.images }));
    if (out) { await target.bringToFront(); await target.screenshot({ path: path.join(out, 'v150-alt-overlay.png') }); }
    await panel.click('#btn-images-highlight');

    // U-13 + Schema
    await openView(panel, 'perf');
    ok(await panel.evaluate(() => !document.getElementById('perf-third') && !!document.getElementById('btn-perf-res-open')), 'K: U-13 — Wydajność bez kopii tabel Zasobów, przycisk „Otwórz Zasoby”');
    await openView(panel, 'schema');
    ok(await panel.evaluate(() => document.querySelectorAll('#view-schema #btn-rich-visible').length === 1 && document.getElementById('btn-rich-visible').closest('.ion-card').contains(document.getElementById('schema-summary'))), 'K: jeden przycisk „Sprawdź zgodność” na górze widoku Schema');

    // Raport dla klienta
    await openView(panel, 'report');
    await panel.selectOption('#report-template', 'client');
    await panel.fill('#report-client', 'Sklep Turbo — audyt przed migracją');
    await panel.fill('#report-comment', 'Najpierw obrazy, potem meta.');
    await panel.dispatchEvent('#report-comment', 'change');
    const pagePromise = ctx.waitForEvent('page');
    await panel.click('#btn-report-open');
    const rp = await pagePromise;
    trackErrors(errors, rp, 'report-k');
    await rp.waitForFunction(() => window.IonReport && window.IonReport.data && document.querySelector('.ion-report h1'), null, { timeout: 8000 }).catch(soft());
    const rtext = await rp.evaluate(() => document.querySelector('.ion-report').textContent);
    const logo = await rp.evaluate(() => { const i = document.querySelector('.ion-report .hdr img'); return i ? { w: i.naturalWidth, src: i.getAttribute('src').slice(0, 22) } : null; });
    ok(/^Raport SEO: 127\.0\.0\.1/.test(await rp.textContent('.ion-report h1')) && rtext.includes('Sklep Turbo — audyt przed migracją') && rtext.includes('Agencja Testowa') && logo && logo.w === 1, 'K: raport „Dla klienta” — nagłówek, klient, wykonawca, logo z data URL', JSON.stringify(logo));
    ok(!/kliknij|zakładk|brak danych/i.test(rtext) && /Dlaczego to ważne/.test(rtext) && /Co zrobić/.test(rtext) && /Nie sprawdzono/.test(rtext), 'K: raport dla klienta bez „kliknij / zakładka / brak danych”, z „dlaczego” i „co zrobić”, sekcja „Nie sprawdzono”');
    const rhtml = await rp.content();
    ok(!rhtml.includes('TAJNA_WARTOSC_V150') && !rhtml.includes('SEKRET150'), 'K: raport bez wartości ciasteczka strony i sekretu z adresu');
    await rp.emulateMedia({ media: 'print' });
    const pdf = await rp.pdf({ format: 'A4' });
    const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    ok(pages >= 1 && pages <= 2, `K: raport „Dla klienta” mieści się na ≤ 2 stronach A4 (${pages})`);
    if (out) { await rp.emulateMedia({ media: 'screen' }); await rp.setViewportSize({ width: 900, height: 1200 }); await rp.screenshot({ path: path.join(out, 'v150-report-client.png'), fullPage: true }); }
    await rp.close();
    // Dla developera
    await panel.selectOption('#report-template', 'dev');
    const p2 = ctx.waitForEvent('page');
    await panel.click('#btn-report-open');
    const rd = await p2;
    await rd.waitForFunction(() => window.IonReport && window.IonReport.data && document.querySelector('.ion-report ol.rec'), null, { timeout: 8000 }).catch(soft());
    const dev = await rd.evaluate(() => ({ h1: document.querySelector('.ion-report h1').textContent, recs: document.querySelectorAll('.ion-report ol.rec li').length, txt: document.body.innerHTML.includes('TAJNA_WARTOSC_V150') }));
    ok(dev.h1 === 'Raport SEO strony — Ion SEO' && dev.recs >= 3 && !dev.txt, 'K: raport „Dla developera” — pełna lista zaleceń, bez wartości ciasteczek', JSON.stringify(dev));
    await rd.close();

    // Porównanie przed / po
    await panel.click('#btn-snap-save');
    await panel.waitForFunction(() => document.querySelectorAll('#snap-list .ion-snap').length >= 1, null, { timeout: 4000 }).catch(soft());
    await target.evaluate(() => { document.title = 'Buty Turbo 2 — sklep Biegacz'; document.querySelector('h1').textContent = 'Buty Turbo 2'; });
    await panel.evaluate(() => window.IonPanel.analyze());
    await openView(panel, 'report');
    await panel.evaluate(() => window.IonPanel.renderCompareOptions());
    const ba = await panel.evaluate(() => { const P = window.IonPanel; const a = document.getElementById('cmp-a'); a.value = a.options[0].value; document.getElementById('cmp-b').value = 'current'; const d = P.compareRun(); return { mode: d.mode, rows: d.rows.length, title: d.rows.find((r) => r.key === 'title').status, ins: !!document.querySelector('#cmp-output tr[data-key="title"] ins'), audit: d.audit.known && d.audit.common > 0 }; });
    ok(ba.mode === 'before-after' && ba.title === 'changed' && ba.ins && ba.audit, 'K: przed / po wdrożeniu — title słowo po słowie, wynik na wspólnych regułach', JSON.stringify(ba));
    // Dwa adresy
    await target.goto(`http://127.0.0.1:${port}/v150/other`);
    await panel.waitForFunction(() => window.IonPanel.state.analysis && /other/.test(window.IonPanel.state.analysis.scan.url), null, { timeout: 10000 }).catch(soft());
    await openView(panel, 'report');
    await panel.evaluate(() => window.IonPanel.renderCompareOptions());
    const pair = await panel.evaluate(() => { const a = document.getElementById('cmp-a'); a.value = a.options[0].value; document.getElementById('cmp-b').value = 'current'; const d = window.IonPanel.compareRun(); return { mode: d.mode, rows: d.rows.length, schema: d.rows.find((r) => r.key === 'schemaTypes').b }; });
    ok(pair.mode === 'pair' && pair.rows >= 10 && /Product/.test(pair.schema), 'K: F-07 — dwa adresy obok siebie, ≥ 10 wierszy', JSON.stringify(pair));
    const dl = panel.waitForEvent('download', { timeout: 5000 }).catch(soft());
    await panel.click('#btn-cmp-md');
    const d = await dl;
    const mdPath = d ? await d.path() : null;
    const md = mdPath ? fs.readFileSync(mdPath, 'utf8') : '';
    ok(md.includes('Porównanie dwóch adresów') && !md.includes('SEKRET150'), 'K: eksport porównania do .md (Pobrane), bez sekretów', d ? d.suggestedFilename() : 'brak pobrania');
    // Układ 280 / 400 / 480 px (oba motywy): widok Raport i Audyt
    const probes = [];
    for (const scheme of ['light', 'dark']) {
      await panel.emulateMedia({ colorScheme: scheme });
      for (const w of [280, 400, 480]) {
        await panel.setViewportSize({ width: w, height: 900 });
        await panel.waitForTimeout(60);
        probes.push({ scheme, w, p: await panel.evaluate(ovProbe, '#view-report') });
        if (out && w === 400) { await panel.evaluate(() => document.getElementById('cmp-card').scrollIntoView({ block: 'start' })); await panel.screenshot({ path: path.join(out, `v150-compare-400-${scheme}.png`) }); }
      }
    }
    ok(probes.every((x) => !x.p.hscroll), 'K: widok Raport / Porównanie bez poziomego przewijania przy 280 / 400 / 480 px', JSON.stringify(probes.filter((x) => x.p.hscroll).map((x) => `${x.scheme}@${x.w}`)));
    ok(probes.every((x) => !x.p.bad.length && x.p.small === 0), `K: kontrast ≥ 4,5:1 i cele ≥ 24 px w widoku Raport (${probes.reduce((a, x) => a + x.p.checked, 0)} pomiarów)`, probes.filter((x) => x.p.bad.length || x.p.small).map((x) => `${x.scheme}@${x.w}: ${x.p.bad.join(' | ')} small=${x.p.small}`).join(' || '));
    await panel.emulateMedia({ colorScheme: 'light' });
    await panel.setViewportSize({ width: 400, height: 900 });
    await openView(panel, 'audit');
    const ap = await panel.evaluate(ovProbe, '.ion-full-audit');
    ok(!ap.hscroll && !ap.bad.length, 'K: blok „Pełny audyt” — kontrast ≥ 4,5:1', ap.bad.join(' | '));
    // Ustawienia → Raport: logo + eksport ustawień
    const opts = await ctx.newPage();
    trackErrors(errors, opts, 'options-k');
    await opts.setViewportSize({ width: 480, height: 900 });
    await opts.goto(`chrome-extension://${extId}/options/options.html`);
    await opts.waitForSelector('#report-contractor', { timeout: 5000 });
    ok((await opts.inputValue('#report-contractor')) === 'Agencja Testowa' && (await opts.isVisible('#report-logo-preview')), 'K: Ustawienia → Raport: wykonawca i podgląd logo');
    const dls = opts.waitForEvent('download', { timeout: 5000 }).catch(soft());
    await opts.click('#btn-settings-export');
    const sd = await dls;
    const sj = sd && (await sd.path()) ? JSON.parse(fs.readFileSync(await sd.path(), 'utf8')) : null;
    ok(sj && sj.format === 'ion-seo-settings' && !('adv' in sj.settings) && !JSON.stringify(sj).includes('TAJNA'), 'K: eksport ustawień (JSON) — bez trybu zaawansowanego i wartości ciasteczek');
    if (out) { await opts.evaluate(() => document.getElementById('report-brand-card').scrollIntoView({ block: 'start' })); await opts.screenshot({ path: path.join(out, 'v150-options-report.png') }); }
    await opts.close();
    ok(foreign.length === 0, 'K: zero żądań poza wtyczką i serwerem testowym', foreign.slice(0, 3).join(' | '));
    ok(errors.length === 0, 'K: brak błędów konsoli', errors.slice(0, 3).join(' | '));
  } finally {
    await ctx.close();
  }
}

// ---------------- L: v1.5.1 — podpowiedzi (tooltipy) ----------------
// Stan dymka względem elementu: widoczność, tekst, prostokąty, kontrast tekstu do tła dymka.
function tipProbe(sel) {
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: v[0], g: v[1], b: v[2] }; };
  const lum = ({ r, g, b }) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const el = document.querySelector(sel);
  const tip = document.getElementById('ion-tip');
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  if (!el) return { missing: true };
  const er = el.getBoundingClientRect();
  if (!tip || tip.hidden) return { visible: false, vw, vh, desc: el.getAttribute('aria-describedby') };
  const tr = tip.getBoundingClientRect();
  const cs = getComputedStyle(tip);
  const overlap = !(tr.bottom <= er.top || tr.top >= er.bottom || tr.right <= er.left || tr.left >= er.right);
  return {
    visible: true, text: tip.textContent, vw, vh,
    inside: tr.left >= 0 && tr.top >= 0 && tr.right <= vw + 0.5 && tr.bottom <= vh + 0.5,
    overlap, side: tip.dataset.side, ratio: Math.round(ratio(parse(cs.color), parse(cs.backgroundColor)) * 100) / 100,
    desc: el.getAttribute('aria-describedby'), title: el.hasAttribute('title'), name: el.getAttribute('aria-label') || el.textContent.trim().slice(0, 30),
    tip: { l: Math.round(tr.left), r: Math.round(tr.right), t: Math.round(tr.top), b: Math.round(tr.bottom) },
  };
}

async function partL(port) {
  console.log('\n— L: v1.5.1 — podpowiedzi (tooltipy) —');
  const { ctx, sw, extId } = await launch(makeTestCopy());
  const errors = [];
  const out = process.env.UX_OUT ? path.resolve(process.env.UX_OUT) : null;
  const foreign = [];
  ctx.on('request', (r) => { const u = r.url(); if (!/^(chrome-extension:|data:|blob:|about:)/.test(u) && !u.startsWith(`http://127.0.0.1:${port}/`)) foreign.push(u); });
  const away = async (p) => { await p.mouse.move(2, 2); await p.waitForFunction(() => { const t = document.getElementById('ion-tip'); return !t || t.hidden; }, null, { timeout: 3000 }).catch(soft()); };
  try {
    await sw.evaluate(() => chrome.storage.local.set({ ionseo_privacy_accepted: true, ionseo_nav: { intro: true } }));
    const target = await ctx.newPage();
    await target.setViewportSize({ width: 1000, height: 900 });
    await target.goto(`http://127.0.0.1:${port}/v150/page`);
    await target.bringToFront();
    const tab = await activeTab(sw);
    const panel = await ctx.newPage();
    trackErrors(errors, panel, 'panel-l');
    await panel.setViewportSize({ width: 400, height: 760 });
    await panel.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tab.id}`);
    await panel.waitForFunction(() => window.IonPanel && window.IonPanel.state.analysis && window.IonSEO.Tooltip, null, { timeout: 10000 });
    const pending0 = await panel.evaluate(() => window.IonPanel.pendingViews().length);
    const css0 = await panel.evaluate(() => !!document.getElementById('ion-tip-css'));

    // Krawędzie panelu × motywy: lewa (☰), prawa (⤢ w nagłówku), środek (↻), dół okna (przycisk przy dolnej krawędzi).
    const cells = [];
    for (const theme of ['light', 'dark']) {
      await sw.evaluate((th) => chrome.storage.local.get('ionseo_settings').then((r) => chrome.storage.local.set({ ionseo_settings: Object.assign({}, r.ionseo_settings, { theme: th }) })), theme);
      await panel.waitForFunction((th) => document.documentElement.dataset.theme === th, theme, { timeout: 3000 });
      for (const w of [280, 400, 480]) {
        await panel.setViewportSize({ width: w, height: 760 });
        await panel.evaluate(() => window.scrollTo(0, 0));
        await away(panel);
        for (const [name, sel] of [['lewa krawędź ☰', '#btn-launcher'], ['prawa krawędź ⤢', '.ion-fullscreen-btn'], ['↻', '#btn-nav-analyze'], ['dół okna', '#btn-copy-summary-md']]) {
          if (name === 'dół okna') {
            await panel.evaluate((s) => { const el = document.querySelector(s); el.scrollIntoView({ block: 'end' }); window.scrollBy(0, 0); }, sel);
            await panel.waitForTimeout(80);
          }
          await panel.hover(sel);
          await tipShown(panel);
          const p = await panel.evaluate(tipProbe, sel);
          const good = p.visible && p.inside && !p.overlap && p.ratio >= 4.5 && !p.title && p.text.length > 10 && (name !== 'dół okna' || p.side === 'top');
          cells.push({ theme, w, name, good, p });
          if (!good) ok(false, `L: ${w} px ${theme} — ${name}`, JSON.stringify(p));
          if (out && theme === 'light' && w === 400 && name === '↻') {
            await panel.screenshot({ path: path.join(out, 'tooltip.png'), clip: { x: 0, y: 0, width: 400, height: 300 } });
          }
          if (out && theme === 'dark' && w === 280 && name === 'prawa krawędź ⤢') await panel.screenshot({ path: path.join(out, 'tooltip-dark-280.png'), clip: { x: 0, y: 0, width: 280, height: 240 } });
          await away(panel);
        }
      }
    }
    const goodCells = cells.filter((c) => c.good).length;
    ok(goodCells === cells.length, `L: najechanie myszą — ${goodCells}/${cells.length} (280 / 400 / 480 px × jasny / ciemny × lewa / prawa krawędź / środek / dół): w oknie, nie zasłania elementu, kontrast ≥ 4,5:1, bez natywnego title, przy dole — nad elementem`, `kontrast: jasny ${cells.find((c) => c.theme === 'light').p.ratio}, ciemny ${cells.find((c) => c.theme === 'dark').p.ratio}`);
    const descOk = cells.find((c) => c.name === '↻').p.desc === 'ion-tip';
    ok(descOk, 'L: aria-describedby="ion-tip" przy pokazaniu (tekst ≠ nazwa dostępna)');
    const hidden = await panel.evaluate(() => ({ hidden: document.getElementById('ion-tip').hidden, desc: document.getElementById('btn-nav-analyze').getAttribute('aria-describedby') }));
    ok(hidden.hidden && !hidden.desc, 'L: kursor poza elementem — dymek znika, aria-describedby zdjęte', JSON.stringify(hidden));

    // Klawiatura: Tab do „↻” → od razu; Esc chowa; fokus po kliknięciu — bez dymka.
    await sw.evaluate(() => chrome.storage.local.get('ionseo_settings').then((r) => chrome.storage.local.set({ ionseo_settings: Object.assign({}, r.ionseo_settings, { theme: 'light' }) })));
    await panel.setViewportSize({ width: 400, height: 760 });
    await panel.evaluate(() => { window.scrollTo(0, 0); document.getElementById('btn-launcher').focus(); });
    await panel.keyboard.press('Tab');
    await panel.keyboard.press('Shift+Tab');
    // v1.6.1 (WU-18, test): bez sztywnego czekania — warunek (dymek widoczny) zamiast zegara.
    await panel.waitForFunction(() => { const t = document.getElementById('ion-tip'); return !!t && !t.hidden; }, null, { timeout: 3000 }).catch(soft());
    const k1 = await panel.evaluate(() => ({ active: document.activeElement.id }));
    const kp = await panel.evaluate(tipProbe, `#${k1.active}`);
    ok(k1.active === 'btn-launcher' && kp.visible && kp.inside && !kp.overlap, 'L: fokus z klawiatury (Tab / Shift+Tab) — podpowiedź od razu, w oknie', JSON.stringify({ k1, kp }));
    await panel.keyboard.press('Escape');
    const ke = await panel.evaluate(tipProbe, '#btn-launcher');
    ok(!ke.visible && !ke.desc, 'L: Esc chowa podpowiedź przy fokusie', JSON.stringify(ke));
    await panel.click('#btn-nav-palette');
    await panel.waitForSelector('#launcher:not([hidden])', { timeout: 3000 }).catch(soft());
    const kc = await panel.evaluate(() => ({ open: window.IonPanel.launcherOpen(), tip: !document.getElementById('ion-tip').hidden, active: document.activeElement && document.activeElement.id }));
    await panel.keyboard.press('Tab');
    const kt = await panel.evaluate(() => ({ active: document.activeElement && (document.activeElement.id || document.activeElement.className), tip: !document.getElementById('ion-tip').hidden }));
    await panel.keyboard.press('Escape');
    const kx = await panel.evaluate(() => ({ open: window.IonPanel.launcherOpen(), tip: !document.getElementById('ion-tip').hidden }));
    ok(kc.open && !kc.tip && kt.tip && !kx.open && !kx.tip, 'L: menu ☰ — po kliknięciu bez dymka, Tab → dymek, jedno Esc chowa dymek i zamyka menu', JSON.stringify({ kc, kt, kx }));

    // v1.6.1 (WU-07): kliknięcie podzakładki bez ruchu myszy — 0 widocznych dymków po 150 ms i po 1 s (przebudowa paska nie wskrzesza dymka).
    await openView(panel, 'headings');
    await panel.waitForSelector('#nav-sub .ion-subtab:not(.active)', { timeout: 3000 });
    const stBox = await panel.evaluate(() => { const r = document.querySelector('#nav-sub .ion-subtab:not(.active)').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await panel.mouse.move(stBox.x, stBox.y);
    await panel.mouse.down();
    await panel.mouse.up(); // klik bez dalszego ruchu myszy
    await panel.waitForTimeout(150);
    const tipVis = () => panel.evaluate(() => { const t = document.getElementById('ion-tip'); return !!t && !t.hidden; });
    const v150 = await tipVis();
    await panel.waitForTimeout(1000);
    const v1000 = await tipVis();
    ok(!v150 && !v1000, 'L: WU-07 — po kliknięciu podzakładki bez ruchu myszy dymek nie wraca (150 ms i 1 s)', JSON.stringify({ v150, v1000 }));
    await panel.mouse.move(2, 2);
    await panel.waitForFunction(() => { const t = document.getElementById('ion-tip'); return !t || t.hidden; }, null, { timeout: 2000 }).catch(soft());

    // v1.6.1 (WU-18): Tab do elementu poza ekranem — dymek z klawiatury zostaje, mimo przewinięcia panelu fokusem.
    await panel.setViewportSize({ width: 400, height: 420 });
    await panel.evaluate(() => { window.scrollTo(0, 0); document.getElementById('btn-launcher').focus(); });
    await panel.keyboard.press('Shift+Tab');
    const walk = { stops: 0, scrolled: 0, scrolledShown: 0, shown: 0, expected: 0 };
    for (let i = 0; i < 45; i++) {
      const y0 = await panel.evaluate(() => window.scrollY);
      await panel.keyboard.press('Tab');
      const info = await panel.evaluate(() => ({ y: window.scrollY, has: !!window.IonSEO.Tooltip.tipText(document.activeElement) && document.activeElement !== document.body }));
      if (!info.has) continue;
      walk.stops++;
      const shown = await panel.waitForFunction(() => { const t = document.getElementById('ion-tip'); if (!t || t.hidden) return false; const r = t.getBoundingClientRect(); return r.top >= 0 && r.bottom <= document.documentElement.clientHeight + 0.5; }, null, { timeout: 800 }).then(() => true).catch(() => false);
      if (shown) walk.shown++;
      if (info.y !== y0) { walk.scrolled++; if (shown) walk.scrolledShown++; }
    }
    ok(walk.scrolled > 0 && walk.scrolledShown === walk.scrolled && walk.shown >= walk.stops - 1, `L: WU-18 — Tab w panelu 400 × 420: dymek widoczny na ${walk.shown}/${walk.stops} przystankach, w tym ${walk.scrolledShown}/${walk.scrolled} z przewinięciem`, JSON.stringify(walk));
    await panel.setViewportSize({ width: 400, height: 760 });
    await panel.evaluate(() => window.scrollTo(0, 0));
    await panel.keyboard.press('Escape');

    // Elementy dynamiczne: kafel menu, wiersz tabeli linków (delegacja) i leniwe renderowanie bez zmian.
    await panel.click('#btn-launcher');
    await panel.waitForSelector('#launcher .ion-tiles [data-tile="links"]', { timeout: 3000 });
    await panel.hover('#launcher .ion-tiles:not(.compact) [data-tile="links"]');
    await tipShown(panel);
    const tp = await panel.evaluate(tipProbe, '#launcher .ion-tiles:not(.compact) [data-tile="links"]');
    ok(tp.visible && tp.inside && !tp.overlap && /Linki/.test(tp.text), 'L: kafel menu (tworzony dynamicznie) — podpowiedź w oknie, nad nakładką menu', JSON.stringify(tp));
    await panel.keyboard.press('Escape');
    // Koszt delegacji: 600 zdarzeń pointerover / focusin na wszystkich przyciskach panelu (bez renderowania widoków).
    const cost = await panel.evaluate(() => {
      const btns = [...document.querySelectorAll('button, [role="button"], a[href]')];
      const t0 = performance.now();
      for (let i = 0; i < 600; i++) {
        const b = btns[i % btns.length];
        b.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
        b.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse', relatedTarget: document.body }));
      }
      const ms = performance.now() - t0;
      window.IonSEO.Tooltip.state().hide();
      return { ms: Math.round(ms * 10) / 10, n: btns.length };
    });
    ok(pending0 > 0 && !css0 && cost.ms < 150, `L: leniwe renderowanie bez zmian (po analizie oczekuje ${pending0} widoków), styl dymka dopiero przy pierwszym pokazaniu, 600 zdarzeń na ${cost.n} elementach — ${cost.ms} ms`);
    await openView(panel, 'links');
    await panel.waitForSelector('#links-table tbody tr', { timeout: 3000 });
    await away(panel);
    await panel.hover('#links-table tbody tr');
    await tipShown(panel);
    const rp = await panel.evaluate(tipProbe, '#links-table tbody tr');
    ok(rp.visible && rp.inside && !rp.overlap, 'L: wiersz tabeli linków (role=button / tr klikalny) — podpowiedź', JSON.stringify(rp));
    await away(panel);
    const count = await panel.evaluate(() => document.querySelectorAll('#ion-tip').length);
    ok(count === 1, 'L: jeden element podpowiedzi w dokumencie');

    // Ustawienia (480 px) i strona raportu.
    const opts = await ctx.newPage();
    trackErrors(errors, opts, 'options-l');
    await opts.setViewportSize({ width: 480, height: 800 });
    await opts.goto(`chrome-extension://${extId}/options/options.html`);
    await opts.waitForSelector('#btn-add-domain', { timeout: 5000 });
    await opts.hover('#btn-add-domain');
    await tipShown(opts);
    const op = await opts.evaluate(tipProbe, '#btn-add-domain');
    ok(op.visible && op.inside && !op.overlap && op.ratio >= 4.5 && /Poprosi Chrome/.test(op.text), 'L: Ustawienia — „Poproś o dostęp”: podpowiedź z informacją o zgodzie Chrome', JSON.stringify(op));
    await opts.close();
    await openView(panel, 'report');
    const pagePromise = ctx.waitForEvent('page');
    await panel.click('#btn-report-open');
    const rpg = await pagePromise;
    trackErrors(errors, rpg, 'report-l');
    await rpg.setViewportSize({ width: 800, height: 700 });
    await rpg.waitForFunction(() => window.IonReport && window.IonReport.data, null, { timeout: 8000 }).catch(soft());
    await rpg.hover('#btn-print');
    await tipShown(rpg);
    const pr = await rpg.evaluate(tipProbe, '#btn-print');
    const media = await rpg.evaluate(() => { const s = document.getElementById('ion-tip-css'); return !!s && /@media print/.test(s.textContent); });
    ok(pr.visible && pr.inside && !pr.overlap && pr.ratio >= 4.5 && /Ctrl\+P/.test(pr.text) && media, 'L: strona raportu — „Drukuj”: podpowiedź (Ctrl+P), ukryta w wydruku', JSON.stringify(pr));
    await rpg.close();

    // Strona analizowana: nic nowego (strona nie może wykryć podpowiedzi wtyczki).
    const pageSide = await target.evaluate(() => ({ tip: !!document.getElementById('ion-tip'), css: !!document.getElementById('ion-tip-css'), attr: document.querySelectorAll('[data-tip]').length }));
    ok(!pageSide.tip && !pageSide.css && !pageSide.attr, 'L: analizowana strona bez elementów / stylów / atrybutów podpowiedzi', JSON.stringify(pageSide));
    ok(foreign.length === 0, 'L: zero żądań poza wtyczką i serwerem testowym', foreign.slice(0, 3).join(' | '));
    ok(errors.length === 0, 'L: brak błędów konsoli', errors.slice(0, 3).join(' | '));
  } finally {
    await ctx.close();
  }
}

// ---------------- M: v1.6.0 — AEO i hreflang ----------------
// Kopia z host_permissions 127.0.0.1 + localhost (druga „domena” wersji językowej) i
// declarativeNetRequestWithHostAccess w `permissions` (headless nie zatwierdzi okna zgody —
// prośba w geście sprawdzona w jsdom). Paczka wydawnicza bez zmian.
function makeV16Copy() {
  const dir = path.join(path.dirname(EXT), `${path.basename(EXT)}-v16`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync(EXT, dir, { recursive: true });
  const mf = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  mf.host_permissions = ['http://127.0.0.1/*', 'http://localhost/*'];
  const moved = ['declarativeNetRequestWithHostAccess'];
  mf.permissions = mf.permissions.concat(moved);
  mf.optional_permissions = mf.optional_permissions.filter((p) => !moved.includes(p));
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(mf, null, 2));
  return dir;
}
const M_PL = 'Buty do biegania to podstawa każdego treningu. W naszym sklepie znajdziesz modele, które są lekkie i wygodne, a także takie, które sprawdzą się na długich dystansach. Każdy but jest testowany przez biegaczy, więc możesz mieć pewność, że wybierasz dobrze. Jeśli nie wiesz, jaki rozmiar wybrać, skorzystaj z tabeli rozmiarów, która jest dostępna przy każdym produkcie.';
const M_PAGE = (port) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Buty do biegania — sklep testowy v1.6.0</title>
<meta name="description" content="Strona testowa v1.6.0: hreflang, język treści, sygnały cytowalności, rozbicie LCP i dokumentacja reguł w raporcie dla developera.">
<meta property="og:locale" content="pl_PL"><meta name="robots" content="max-snippet:160">
<link rel="canonical" href="http://127.0.0.1:${port}/m/en">
<link rel="alternate" hreflang="pl" href="http://127.0.0.1:${port}/m/pl"><link rel="alternate" hreflang="en" href="http://127.0.0.1:${port}/m/en">
<link rel="alternate" hreflang="de" href="http://localhost:${port}/m/de"><link rel="alternate" hreflang="x-default" href="http://127.0.0.1:${port}/m/pl">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Sklep Biegowy","url":"http://127.0.0.1:${port}/"},{"@type":"Article","headline":"Buty do biegania","datePublished":"2026-11-03","dateModified":"2026-12-01","author":{"@type":"Person","name":"Anna Kowalska"}}]}</script></head>
<body style="margin:0;font-family:sans-serif"><header><nav><a href="/">Start</a> <a href="/kontakt">Kontakt</a></nav></header>
<main><h1>Buty do biegania</h1><img src="/m/hero.png" loading="lazy" width="900" height="420" alt="Buty na bieżni" style="display:block;width:900px;height:420px">
<p>${M_PL}</p><h2>Jak dobrać rozmiar?</h2><p>${M_PL}</p><h2>Parametry</h2><ul><li>Waga 240 g</li><li>Drop 8 mm</li></ul>
<p>Autor: <span class="author">Anna Kowalska</span>, aktualizacja: <time datetime="2026-12-01">1 grudnia 2026</time></p></main></body></html>`;
const M_VER = (port, lang, links) => `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>Wersja ${lang}</title>${links.map(([c, u]) => `<link rel="alternate" hreflang="${c}" href="${u}">`).join('')}</head><body><h1>${lang}</h1></body></html>`;
// PNG 900×420 (szum) — duży element LCP z loading=lazy.
function mPng() {
  const w = 900; const h = 420;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  // Szum (Chrome pomija w LCP obrazy o bardzo niskiej entropii, np. jednolity kolor).
  let seed = 160;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed & 255; };
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = rnd(); raw[o + 1] = rnd(); raw[o + 2] = rnd(); } }
  const crc = (buf) => { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function startV16Server() {
  const log = [];
  const png = mPng();
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const port = server.address().port;
    log.push({ path: u.pathname, host: req.headers.host, ua: req.headers['user-agent'] || '', cookie: req.headers.cookie || '' });
    res.setHeader('content-type', 'text/html; charset=utf-8');
    const self = `http://127.0.0.1:${port}`;
    if (u.pathname === '/m/en') return res.end(M_PAGE(port));
    if (u.pathname === '/m/pl') return res.end(M_VER(port, 'pl', [['pl', `${self}/m/pl`], ['en', `${self}/m/en`], ['de', `http://localhost:${port}/m/de`]]));
    if (u.pathname === '/m/de') return res.end(M_VER(port, 'fr', [['de', `http://localhost:${port}/m/de`]]));
    if (u.pathname === '/m/hero.png') { res.setHeader('content-type', 'image/png'); return setTimeout(() => res.end(png), 250); }
    if (u.pathname === '/robots.txt') { res.setHeader('content-type', 'text/plain'); return res.end(`User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\n\nUser-agent: ChatGPT-User\nDisallow: /\n\nSitemap: ${self}/m/sitemap.xml\n`); }
    if (u.pathname === '/llms.txt') { res.setHeader('content-type', 'text/plain; charset=utf-8'); return res.end('# Sklep testowy\n\n- [Buty](/m/pl)\n'); }
    if (u.pathname === '/m/sitemap.xml') { res.setHeader('content-type', 'application/xml'); return res.end(`<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml"><url><loc>${self}/m/en</loc><xhtml:link rel="alternate" hreflang="pl" href="${self}/m/pl"/><xhtml:link rel="alternate" hreflang="en" href="${self}/m/en"/></url><url><loc>${self}/m/pl</loc></url></urlset>`); }
    res.statusCode = 404;
    res.end('<p>404</p>');
  }).listen(0);
  return { server, log, port: () => server.address().port };
}
function mLayout() {
  const vw = document.documentElement.clientWidth;
  const over = [...document.querySelectorAll('#app-body *')].filter((el) => { if (!el.getClientRects().length || el.closest('.ion-table-wrap, pre, .ion-hidden, [hidden], details:not([open]) > :not(summary)')) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.right > vw + 1; }).map((el) => `${el.tagName}.${el.className}`.slice(0, 60));
  return { scroll: document.scrollingElement.scrollWidth > document.scrollingElement.clientWidth + 1, over: over.slice(0, 5) };
}
function mContrast(sel) {
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: v[0], g: v[1], b: v[2], a: v[3] === undefined ? 1 : v[3] }; };
  const lum = ({ r, g, b }) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const bgOf = (el) => { for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c.a > 0.5) return c; } return { r: 255, g: 255, b: 255 }; };
  const out = [];
  for (const el of document.querySelectorAll(sel)) { if (!el.getClientRects().length || !el.textContent.trim()) continue; out.push(Math.round(ratio(parse(getComputedStyle(el).color), bgOf(el)) * 100) / 100); }
  return out;
}

async function partM() {
  console.log('\n— M: v1.6.0 — AEO, hreflang, jedna tabela botów, LCP, dokumentacja reguł —');
  const srv = startV16Server();
  if (!srv.server.listening) await new Promise((r) => srv.server.once('listening', r));
  const port = srv.port();
  const dir = makeV16Copy();
  const { ctx, sw, extId } = await launch(dir);
  const errors = [];
  const out = process.env.UX_OUT ? path.resolve(process.env.UX_OUT) : null;
  const foreign = [];
  ctx.on('request', (r) => { const u = r.url(); if (!/^(chrome-extension:|data:|blob:|about:)/.test(u) && !u.startsWith(`http://127.0.0.1:${port}/`) && !u.startsWith(`http://localhost:${port}/`)) foreign.push(u); });
  try {
    await sw.evaluate(() => chrome.storage.local.set({ ionseo_privacy_accepted: true, ionseo_nav: { intro: true } }));
    const target = await ctx.newPage();
    await target.setViewportSize({ width: 1100, height: 900 });
    await target.goto(`http://127.0.0.1:${port}/m/en`);
    await target.waitForLoadState('load');
    // Obraz z loading=lazy nie opóźnia „load” — czekamy na jego wyrenderowanie, zanim karta przestanie być widoczna (LCP).
    await target.waitForFunction(() => { const i = document.querySelector('main img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 5000 });
    await target.waitForTimeout(300);
    await target.bringToFront();
    const tab = await activeTab(sw);
    const panel = await ctx.newPage();
    trackErrors(errors, panel, 'panel-m');
    await panel.setViewportSize({ width: 400, height: 900 });
    await panel.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tab.id}`);
    await panel.waitForFunction(() => window.IonPanel && window.IonPanel.state.analysis, null, { timeout: 10000 });
    const n0 = srv.log.length;
    await openView(panel, 'indexing');
    await panel.waitForSelector('#idx-geo-signals li[data-aeo]', { timeout: 5000 });
    const g1 = await panel.evaluate(() => ({
      sig: [...document.querySelectorAll('#idx-geo-signals li[data-aeo]')].map((li) => li.dataset.aeo),
      src: [...document.querySelectorAll('#idx-geo-signals .ion-aeo-src')].map((x) => x.textContent).every((x) => /Źródło|Heurystyka/.test(x)),
      req: document.getElementById('hreflang-requests-summary').textContent,
      reqN: document.querySelectorAll('#hreflang-requests-list li').length,
      i18n: document.getElementById('idx-i18n').textContent,
    }));
    ok(g1.sig.includes('aeo-snippet-limited') && g1.sig.includes('aeo-first-para-ok') && g1.sig.includes('aeo-questions') && g1.sig.includes('aeo-date-ok') && g1.sig.includes('aeo-author-ok') && g1.src && srv.log.length === n0, 'M: sygnały AEO z DOM Blinka bez żądań (max-snippet, akapit pod H1, pytania, data i autor widoczne), źródło przy każdym', JSON.stringify(g1.sig));
    ok(g1.reqN === 2 && /inne domeny: 1/.test(g1.req) && /polski/.test(g1.i18n) && /pl_PL/.test(g1.i18n), 'M: hreflang — lista 2 żądań przed kliknięciem (1 inna domena); „Język strony”: lang en, treść po polsku, og:locale pl_PL', JSON.stringify({ req: g1.req, i18n: g1.i18n.slice(0, 160) }));
    // HTTP → jedna tabela botów
    await panel.click('#btn-idx-check');
    await panel.waitForSelector('#idx-robots .ion-bot-sec', { timeout: 8000 });
    const g2 = await panel.evaluate(() => ({
      secs: [...document.querySelectorAll('#idx-robots .ion-bot-sec')].map((x) => x.dataset.sec),
      rows: [...document.querySelectorAll('#idx-robots tbody tr')].map((r) => r.querySelector('td').textContent),
      geoTables: document.querySelectorAll('#idx-geo table').length,
      dec: document.querySelectorAll('#idx-geo .ion-geo-decisions li').length,
      llms: document.getElementById('idx-geo').textContent.includes('Google Search ignoruje pliki llms.txt'),
      rowH: (() => { const tr = document.querySelector('#idx-robots tbody tr'); return tr ? Math.round(tr.getBoundingClientRect().height) : 0; })(),
      ws: (() => { const td = document.querySelector('#idx-robots td.ion-r-secondary'); return td ? getComputedStyle(td).whiteSpace : null; })(),
    }));
    ok(JSON.stringify(g2.secs) === '["search","ai-search","ai-user","ai-training"]' && g2.rows.includes('GPTBot') && g2.rows.includes('ChatGPT-User') && g2.geoTables === 0 && g2.dec === 3 && g2.llms, 'M: U-12 — jedna tabela botów w karcie robots.txt (4 grupy, wyjątki GPTBot / ChatGPT-User), w GEO trzy decyzje bez tabeli; llms.txt informacyjnie', JSON.stringify(g2));
    ok(g2.rowH > 0 && g2.rowH <= 60 && g2.ws === 'nowrap', 'M: U-03 — wiersz bota dwuliniowy przy 400 px (≤ 60 px, linia 2 bez łamania słów)', JSON.stringify({ h: g2.rowH, ws: g2.ws }));
    // Mapa witryny z xhtml:link
    await panel.click('#btn-sitemap-check');
    await panel.waitForFunction(() => window.IonPanel.state.analysis.hreflang.sitemap, null, { timeout: 8000 }).catch(soft());
    const sm = await panel.evaluate(() => { const h = window.IonPanel.state.analysis.hreflang; return { n: h.sitemap && h.sitemap.count, differs: h.findings.some((f) => f.id === 'hreflang-sitemap-differs') }; });
    ok(sm.n === 2 && sm.differs, 'M: mapa witryny — 2 wersje (xhtml:link) przy wpisie strony, różnica względem 4 wpisów HTML', JSON.stringify(sm));
    // Linki zwrotne → macierz (localhost = inna domena, w kopii z host_permissions)
    const n1 = srv.log.length;
    await panel.click('#btn-hreflang-check');
    await panel.waitForSelector('#idx-hreflang-matrix table', { timeout: 8000 }).catch(soft());
    const mx = await panel.evaluate(() => ({ rows: document.querySelectorAll('#idx-hreflang-matrix tr').length, no: document.querySelectorAll('#idx-hreflang-matrix td.m-no').length, labels: [...document.querySelectorAll('#idx-hreflang-matrix td')].every((td) => td.getAttribute('aria-label')) }));
    const sent = srv.log.slice(n1).map((x) => `${x.host.split(':')[0]}${x.path}`).sort();
    ok(mx.rows === 4 && mx.no >= 2 && mx.labels && JSON.stringify(sent) === JSON.stringify(['127.0.0.1/m/pl', 'localhost/m/de']), 'M: macierz zwrotności 3 × 3 — tylko 2 żądania do wersji z listy (bez crawlowania), DE nie wskazuje PL / EN', JSON.stringify({ mx, sent }));
    if (out) {
      await panel.evaluate(() => document.getElementById('idx-hreflang-matrix').closest('.ion-card').scrollIntoView({ block: 'start' }));
      await panel.screenshot({ path: path.join(out, 'hreflang-matrix.png') });
    }
    // „Pobierz jak GPTBot” z karty GEO (DNR w kopii testowej)
    const n2 = srv.log.length;
    await panel.click('#btn-geo-gptbot');
    await panel.waitForFunction(() => document.getElementById('geo-bot-result').textContent.includes('GPTBot'), null, { timeout: 10000 }).catch(soft());
    const gb = await panel.evaluate(() => document.getElementById('geo-bot-result').textContent);
    const bot = srv.log.slice(n2).filter((x) => x.path === '/m/en');
    const rules = await panel.evaluate(() => chrome.declarativeNetRequest.getSessionRules().then((r) => r.length));
    ok(/GPTBot: HTTP 200/.test(gb) && bot.length === 1 && /GPTBot/.test(bot[0].ua) && !bot[0].cookie && rules === 0, 'M: GEO „Pobierz jak GPTBot” — 1 żądanie z UA GPTBota bez cookies, wynik w karcie, reguła DNR zdjęta', JSON.stringify({ gb, ua: bot.map((x) => x.ua.slice(0, 60)), rules }));
    await panel.click('#btn-geo-nojs');
    await panel.waitForFunction(() => /bot bez JS: HTTP 200/.test(document.getElementById('geo-bot-result').textContent), null, { timeout: 10000 }).catch(soft());
    ok(/bot bez JS: HTTP 200/.test(await panel.evaluate(() => document.getElementById('geo-bot-result').textContent)), 'M: GEO „Co widzi bot bez JS” — wynik pod przyciskami');
    if (out) {
      await panel.evaluate(() => document.getElementById('idx-geo').closest('.ion-card').scrollIntoView({ block: 'start' }));
      await panel.screenshot({ path: path.join(out, 'geo-aeo.png') });
    }
    // U-11: skoki do sekcji w jednym wierszu
    const jm = await panel.evaluate(() => { const b = document.querySelector('#view-indexing > .ion-card-jumps'); return { menu: !!(b && b.querySelector('details.ion-card-jumps-menu')), h: b ? Math.round(b.getBoundingClientRect().height) : 0 }; });
    ok(jm.menu && jm.h <= 34, 'M: U-11 — > 6 sekcji Indeksacji w jednym wierszu „Sekcje (N)” (≤ 34 px)', JSON.stringify(jm));
    // F-05: wydajność
    await openView(panel, 'perf');
    await panel.waitForFunction(() => window.IonPanel.perfFor() && document.querySelectorAll('#perf-lcp-parts li').length === 4, null, { timeout: 10000 }).catch(soft());
    const pf = await panel.evaluate(() => {
      const p = window.IonPanel.perfFor();
      const l = p && p.analysis.metrics.LCP;
      const parts = window.IonSEO.Perf.lcpParts(l);
      return { n: document.querySelectorAll('#perf-lcp-parts li').length, sum: parts && Math.round(parts.sum), lcp: l && Math.round(l.value), el: l && l.el, find: p ? p.analysis.findings.map((f) => f.id) : [], ctx: !!document.querySelector('#view-perf .ion-perf-context'), first: document.querySelector('#perf-results > .ion-card a#perf-psi') !== null, rating: [...document.querySelectorAll('#perf-metrics .ion-cwv-rating .ion-badge')].map((b) => b.textContent).slice(0, 2), inp: document.getElementById('perf-inp-hint').textContent };
    });
    ok(pf.n === 4 && Math.abs(pf.sum - pf.lcp) <= 5 && pf.el && pf.el.loading === 'lazy' && pf.find.includes('perf-lcp-lazy'), 'M: F-05 — rozbicie LCP w Blinku (4 części, suma ±5 ms), obraz LCP z loading=lazy → ostrzeżenie', JSON.stringify(pf));
    ok(pf.ctx && pf.first && pf.rating.every((r) => /w tej sesji/.test(r)) && /INP wymaga interakcji \(teraz: \d+\)|INP z \d+ interakcji/.test(pf.inp), 'M: F-05 — kontekst „Twoje urządzenie…”, PSI / CrUX na górze, ocena „w tej sesji”, INP z licznikiem', JSON.stringify({ rating: pf.rating, inp: pf.inp }));
    if (out) await panel.screenshot({ path: path.join(out, 'perf-lcp.png') });
    // Układ 280–480 px w obu motywach + kontrast nowych tekstów
    const lay = [];
    const ratios = [];
    for (const theme of ['light', 'dark']) {
      await sw.evaluate((th) => chrome.storage.local.get('ionseo_settings').then((r) => chrome.storage.local.set({ ionseo_settings: Object.assign({}, r.ionseo_settings, { theme: th }) })), theme);
      await panel.waitForFunction((th) => document.documentElement.dataset.theme === th, theme, { timeout: 3000 });
      for (const wdt of [280, 320, 400, 480]) {
        await panel.setViewportSize({ width: wdt, height: 900 });
        for (const v of ['indexing', 'perf', 'content', 'resources']) {
          await openView(panel, v);
          if (await panel.isVisible('#launcher:not([hidden])').catch(() => false)) await panel.keyboard.press('Escape');
          await panel.waitForTimeout(120);
          const r = await panel.evaluate(mLayout);
          if (r.scroll || r.over.length) lay.push({ theme, wdt, v, r });
        }
        await openView(panel, 'indexing');
        if (await panel.isVisible('#launcher:not([hidden])').catch(() => false)) await panel.keyboard.press('Escape');
        ratios.push(...(await panel.evaluate(mContrast, '#idx-geo-signals li > span:not(.ion-aeo-icon), #idx-geo .ion-geo-decisions li, .ion-bot-sec, #idx-i18n dd, #idx-hreflang-matrix td, #idx-hreflang-matrix th')));
        await openView(panel, 'perf');
        ratios.push(...(await panel.evaluate(mContrast, '.ion-perf-context, .ion-lcp-legend li, #perf-inp-hint p')));
      }
    }
    ok(lay.length === 0, 'M: 4 widoki × 280 / 320 / 400 / 480 px × jasny / ciemny — bez poziomego przewijania panelu', JSON.stringify(lay.slice(0, 3)));
    const minR = Math.min(...ratios);
    ok(ratios.length > 100 && minR >= 4.5, `M: kontrast nowych tekstów (${ratios.length} pomiarów) ≥ 4,5:1 — min ${minR}`);
    await sw.evaluate(() => chrome.storage.local.get('ionseo_settings').then((r) => chrome.storage.local.set({ ionseo_settings: Object.assign({}, r.ionseo_settings, { theme: 'light' }) })));
    await panel.setViewportSize({ width: 400, height: 900 });
    // Raport dla developera: dokumentacja reguł
    await openView(panel, 'report');
    await panel.selectOption('#report-template', 'dev');
    const pagePromise = ctx.waitForEvent('page');
    await panel.click('#btn-report-open');
    const rpg = await pagePromise;
    trackErrors(errors, rpg, 'report-m');
    await rpg.waitForFunction(() => window.IonReport && window.IonReport.data, null, { timeout: 8000 }).catch(soft());
    const rp = await rpg.evaluate(() => { const a = [...document.querySelectorAll('ol.rec .docs a')]; return { n: a.length, ok: a.every((x) => x.target === '_blank' && x.rel === 'noopener noreferrer' && x.href.startsWith('https://')), note: [...document.querySelectorAll('p.note')].some((p) => p.textContent.includes('2026-12-24')), scripts: document.querySelectorAll('.ion-report script').length }; });
    ok(rp.n > 0 && rp.ok && rp.note && rp.scripts === 0, `M: raport dla developera — ${rp.n} linków dokumentacji przy regułach (nowa karta, noreferrer), data listy`, JSON.stringify(rp));
    if (out) await rpg.screenshot({ path: path.join(out, 'report-docs.png'), fullPage: false });
    await rpg.close();
    ok(foreign.length === 0, 'M: zero żądań poza wtyczką i serwerem testowym (linki dokumentacji nie są pobierane)', foreign.slice(0, 3).join(' | '));
    ok(errors.length === 0, 'M: brak błędów konsoli', errors.slice(0, 3).join(' | '));
  } finally {
    await ctx.close();
    srv.server.close();
  }
}

// ---------------- N: v1.6.1 — wiarygodny werdykt i prywatność ----------------
// Kopia z host_permissions 127.0.0.1 + localhost (druga „domena”: przekierowany robots.txt, hosty obrazów i trackerów)
// oraz cookies + browsingData w `permissions` (headless nie zatwierdzi okna zgody). Paczka wydawnicza bez zmian.
function makeV161Copy() {
  const dir = path.join(path.dirname(EXT), `${path.basename(EXT)}-v161`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync(EXT, dir, { recursive: true });
  const mf = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  mf.host_permissions = ['http://127.0.0.1/*', 'http://localhost/*'];
  const moved = ['cookies', 'browsingData'];
  mf.permissions = mf.permissions.concat(moved.filter((x) => !mf.permissions.includes(x)));
  mf.optional_permissions = (mf.optional_permissions || []).filter((x) => !moved.includes(x));
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(mf, null, 2));
  return dir;
}
const N_BODY = (title, extra = '') => `<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><meta name="description" content="Strona testowa v1.6.1: werdykt indeksowalności, robots.txt, limity czasu, prywatność żądań wtyczki i podpowiedzi."></head><body><main><h1>${title}</h1><p>${'Treść strony testowej przeglądu 1.6.1. '.repeat(12)}</p><a href="/n/a">A</a>${extra}</main></body></html>`;
// mode: 'ok' | 'xredirect' (robots.txt na inny origin) | 'hang' (robots.txt bez odpowiedzi)
function startV161Server(mode, other) {
  const log = [];
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const port = server.address().port;
    log.push({ path: u.pathname + u.search, host: req.headers.host, referer: req.headers.referer || '' });
    res.setHeader('content-type', 'text/html; charset=utf-8');
    const self = `http://${req.headers.host}`;
    if (u.pathname === '/robots.txt') {
      if (mode === 'hang') return; // połączenie przyjęte, brak odpowiedzi
      if (mode === 'xredirect') { res.statusCode = 302; res.setHeader('location', `http://localhost:${other()}/robots.txt`); return res.end(); }
      res.setHeader('content-type', 'text/plain'); return res.end('User-agent: *\nAllow: /\n');
    }
    if (u.pathname === '/n/spa') return res.end(N_BODY('Trasa SPA', `<script>history.pushState({}, '', '/n/ghost');</script>`));
    if (u.pathname === '/n/ghost') { res.statusCode = 404; return res.end(N_BODY('404 — brak')); }
    if (u.pathname === '/n/lazy') return res.end(N_BODY('Leniwe obrazy', Array.from({ length: 30 }, (_, i) => `<img data-src="http://localhost:${other()}/img/lazy${i}.png" alt="l${i}" width="10" height="10">`).join('')));
    if (u.pathname === '/n/noscript') return res.end(N_BODY('Podgląd bez JS', `<noscript><img src="http://localhost:${other()}/pixel.gif?src=NOSCRIPT-PIXEL"><iframe src="http://localhost:${other()}/ns.html?id=GTM-NOSCRIPT"></iframe></noscript><iframe src="http://localhost:${other()}/frame.html"></iframe><link rel="preload" href="http://localhost:${other()}/preload.gif" as="image"><img src="/n/img.png" alt="x" width="10" height="10">`));
    if (u.pathname === '/n/audit') return res.end(`<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Audyt widoków 1.6.1 — buty turbo do biegania po asfalcie</title><meta name="description" content="Strona z błędami hreflang i ostrzeżeniami schema do sondy kart bez sprzecznych komunikatów."><link rel="canonical" href="${self}/n/audit"><link rel="alternate" hreflang="pl" href="${self}/n/audit"><link rel="alternate" hreflang="en-UK" href="http://localhost:${port}/n/en"><script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Turbo","offers":{"@type":"Offer","price":"399","priceCurrency":"PLN"}}</script></head><body><main><h1>Buty Turbo</h1><p>${'Opis butów do biegania. '.repeat(30)}</p><img src="/n/img.png" width="10" height="10"><a href="/n/a">A</a></main></body></html>`);
    if (u.pathname === '/n/a') return res.end(N_BODY('A'));
    if (u.pathname === '/n/img.png' || u.pathname.startsWith('/img/')) { res.setHeader('content-type', 'image/png'); return res.end(PNG_1); }
    if (u.pathname === '/pixel.gif' || u.pathname === '/preload.gif') { res.setHeader('content-type', 'image/png'); return res.end(PNG_1); }
    if (u.pathname === '/llms.txt') { res.statusCode = 404; return res.end('no'); }
    res.statusCode = 404;
    res.end(N_BODY('404'));
  }).listen(0);
  return { server, log, port: () => server.address().port };
}

async function partN() {
  console.log('\n— N: v1.6.1 — werdykt, limity czasu, prywatność żądań, podpowiedzi, karty bez sprzeczności —');
  const dir = makeV161Copy();
  const A = startV161Server('xredirect', () => C.port());
  const B = startV161Server('hang', () => A.port());
  const C = startV161Server('ok', () => B.port());
  for (const x of [A, B, C]) if (!x.server.listening) await new Promise((r) => x.server.once('listening', r));
  const { ctx, sw, extId } = await launch(dir);
  const errors = [];
  const foreign = [];
  const ports = [A.port(), B.port(), C.port()];
  ctx.on('request', (r) => { const u = r.url(); if (!/^(chrome-extension:|data:|blob:|about:)/.test(u) && !ports.some((p) => u.startsWith(`http://127.0.0.1:${p}/`) || u.startsWith(`http://localhost:${p}/`))) foreign.push(u); });
  const panelFor = async (url, name) => {
    const target = await ctx.newPage();
    await target.setViewportSize({ width: 1000, height: 800 });
    await target.goto(url);
    await target.waitForLoadState('load');
    await target.bringToFront();
    const tab = await activeTab(sw);
    const panel = await ctx.newPage();
    trackErrors(errors, panel, name);
    await panel.setViewportSize({ width: 400, height: 900 });
    await panel.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tab.id}`);
    await panel.waitForFunction(() => window.IonPanel && window.IonPanel.state.analysis, null, { timeout: 12000 });
    return { target, panel, tab };
  };
  try {
    await sw.evaluate(() => chrome.storage.local.set({ ionseo_privacy_accepted: true, ionseo_nav: { intro: true } }));

    // N1 (WL-01): robots.txt przekierowany na inny origin — błąd CORS po stronie przeglądarki ≠ „zablokowana”.
    {
      const { target, panel } = await panelFor(`http://127.0.0.1:${A.port()}/n/a`, 'panel-n1');
      await panel.click('#btn-overview-http');
      await panel.waitForFunction(() => window.IonPanel.state.http, null, { timeout: 15000 });
      const r = await panel.evaluate(() => { const a = window.IonPanel.state.analysis; const g = a.indexing.bots.find((b) => b.bot.id === 'googlebot'); const rule = window.IonPanel.auditFor().results.find((x) => x.id === 'robots-allowed'); return { state: window.IonPanel.state.http.robots.state, verdict: g.verdict, partial: a.indexing.partial, codes: g.reasons.map((x) => x.code), rule: rule && rule.status }; });
      ok(r.state === 'unknown' && r.verdict === 'indexable' && r.partial && !r.codes.includes('idx-robots-unreachable') && r.rule === 'na', 'N: WL-01 — robots.txt przekierowany na inny origin: „indeksowalna — wstępnie”, reguła „nie sprawdzono”', JSON.stringify(r));
      await panel.close();
      await target.close();
    }

    // N2 (WK-02): robots.txt bez odpowiedzi — pasek w Przeglądzie, „Anuluj” ≤ 1 s, potem pełny limit czasu 20 s.
    {
      const { target, panel } = await panelFor(`http://localhost:${B.port()}/n/a`, 'panel-n2');
      await panel.evaluate(() => { window.IonPanel.LONG_OP_CANCEL_MS = 0; });
      await panel.click('#btn-overview-http');
      await panel.waitForSelector('#view-overview .ion-op .ion-op-cancel:not([hidden])', { timeout: 8000 });
      const barVisible = await panel.isVisible('#view-overview .ion-op .ion-op-cancel');
      const t0 = Date.now();
      await panel.click('#view-overview .ion-op .ion-op-cancel');
      await panel.waitForFunction(() => !window.IonPanel.state.httpRunning && !document.getElementById('btn-overview-http').disabled, null, { timeout: 5000 });
      const cancelMs = Date.now() - t0;
      ok(barVisible && cancelMs <= 1000, `N: WK-02 — pasek „Anuluj” widoczny w Przeglądzie; po kliknięciu przycisk aktywny po ${cancelMs} ms (≤ 1000)`);
      await panel.click('#btn-overview-http');
      const t1 = Date.now();
      await panel.waitForFunction(() => !window.IonPanel.state.httpRunning && /robots\.txt: brak odpowiedzi w 20 s/.test(document.getElementById('ov-http-status').textContent), null, { timeout: 25000 });
      const full = Date.now() - t1;
      const r = await panel.evaluate(() => ({ state: window.IonPanel.state.http.robots.state, err: window.IonPanel.state.http.robots.error, partial: window.IonPanel.state.analysis.indexing.partial }));
      ok(full <= 21500 && r.state === 'unknown' && r.err === 'timeout' && r.partial, `N: WK-02 — „Sprawdź HTTP” z wiszącym robots.txt kończy się po ${Math.round(full / 100) / 10} s (≤ 21) komunikatem „robots.txt: brak odpowiedzi w 20 s”, werdykt wstępny`, JSON.stringify(r));
      await panel.close();
      await target.close();
    }

    // N3 (WL-02): trasa SPA po pushState — liczy się status ponownego pobrania bieżącego adresu (404).
    {
      const { target, panel } = await panelFor(`http://127.0.0.1:${C.port()}/n/spa`, 'panel-n3');
      await panel.click('#btn-overview-http');
      await panel.waitForFunction(() => window.IonPanel.state.http, null, { timeout: 15000 });
      const r = await panel.evaluate(() => { const g = window.IonPanel.state.analysis.indexing.bots.find((b) => b.bot.id === 'googlebot'); const d = window.IonPanel.state.http.doc; return { verdict: g.verdict, status: g.status, doc: d.status, nav: d.nav && d.nav.responseStatus, spa: d.nav && d.nav.spaRoute, codes: g.reasons.map((x) => x.code), rule: window.IonPanel.auditFor().results.find((x) => x.id === 'http-status').status }; });
      ok(r.verdict === 'not-indexable' && r.status === 404 && r.doc === 404 && r.nav === null && r.spa === true && !r.codes.includes('idx-status-mismatch') && r.rule === 'fail', 'N: WL-02 — trasa SPA (200 → pushState → 404): „nieindeksowalna”, status 404, reguła http-status = fail', JSON.stringify(r));
      await panel.close();
      await target.close();
    }

    // N4 (WK-04): „Kopiuj jako Markdown” nie wysyła nowych żądań (30 leniwych obrazów na drugim hoście).
    {
      const { target, panel } = await panelFor(`http://127.0.0.1:${C.port()}/n/lazy`, 'panel-n4');
      const before = B.log.filter((x) => /^\/img\//.test(x.path)).length;
      await openView(panel, 'content');
      await panel.waitForSelector('#btn-md-copy', { timeout: 5000 });
      await panel.click('#btn-md-copy');
      await panel.waitForFunction(() => /Skopiowano|Copied|Markdown/i.test(document.getElementById('md-status') ? document.getElementById('md-status').textContent : 'x'), null, { timeout: 4000 }).catch(soft());
      await panel.waitForTimeout(800);
      const after = B.log.filter((x) => /^\/img\//.test(x.path)).length;
      ok(after === before, `N: WK-04 — „Kopiuj jako Markdown”: ${after - before} nowych żądań do hosta obrazów (było 30 przed poprawką)`, JSON.stringify({ before, after }));
      await panel.close();
      await target.close();
    }

    // N5 (WK-05): podgląd „bez JS” (sandbox) — 0 żądań do pikseli <noscript>, ramek i preload.
    {
      const { target, panel } = await panelFor(`http://127.0.0.1:${C.port()}/n/noscript`, 'panel-n5');
      B.log.length = 0;
      await openView(panel, 'render');
      await panel.click('#btn-ssr-run');
      await panel.waitForFunction(() => window.IonPanel.ssrFor && window.IonPanel.ssrFor(), null, { timeout: 15000 });
      await panel.click('#btn-ssr-sandbox');
      await panel.waitForSelector('#ssr-sandbox iframe', { timeout: 8000 });
      await panel.waitForTimeout(1500);
      const bad = B.log.filter((x) => /pixel\.gif|ns\.html|frame\.html|preload\.gif/.test(x.path));
      const frames = await panel.evaluate(() => [...document.querySelectorAll('#ssr-sandbox iframe')].map((f) => /<noscript|<iframe|rel="preload"/i.test(f.getAttribute('srcdoc'))));
      if (process.env.DEBUG_N) console.log((await panel.evaluate(() => [...document.querySelectorAll('#ssr-sandbox iframe')].map((f) => f.getAttribute('srcdoc').slice(0, 900)))).join('\n----\n'));
      ok(bad.length === 0 && frames.length === 2 && frames.every((x) => !x), 'N: WK-05 — podgląd „bez JS”: 0 żądań do pixel.gif / ns.html / frame.html / preload.gif; srcdoc bez <noscript>', JSON.stringify({ bad: bad.map((x) => x.path), frames }));
      await panel.close();
      await target.close();
    }

    // N6 (WU-05): żadna widoczna karta nie ma „✅ Brak wykrytych problemów” obok błędu / ostrzeżenia (wszystkie widoki).
    {
      const { target, panel } = await panelFor(`http://127.0.0.1:${C.port()}/n/audit`, 'panel-n6');
      await panel.click('#btn-overview-http');
      await panel.waitForFunction(() => window.IonPanel.state.http, null, { timeout: 15000 });
      const offenders = [];
      const views = await panel.evaluate(() => Object.keys(window.IonPanel.views));
      for (const v of views) {
        await panel.evaluate((x) => window.IonPanel.switchView(x), v);
        await panel.waitForTimeout(120);
        const bad = await panel.evaluate((x) => { const none = window.IonSEO.STR.pl.findingsNone; const sel = '.ion-finding.error, .ion-finding.warning, .ion-badge.err, .ion-badge.warn'; return [...document.querySelectorAll('.ion-card')].filter((c) => !c.closest('.ion-hidden') && c.textContent.includes(none) && c.querySelector(sel)).map((c) => `${x}: ${(c.querySelector('.ion-card-title') || {}).textContent}`); }, v);
        offenders.push(...bad);
      }
      ok(offenders.length === 0, `N: WU-05 — 0 kart z „✅ Brak wykrytych problemów” i błędem / ostrzeżeniem naraz (${views.length} widoków)`, offenders.join(' | '));
      await panel.close();
      await target.close();
    }

    // N7 (WK-03): storage.session pełny — Storage.set zwraca false, tryb czysty nie rusza ciasteczek.
    {
      const { target, panel } = await panelFor(`http://127.0.0.1:${C.port()}/n/a`, 'panel-n7');
      await ctx.addCookies([{ name: 'PHPSESSID', value: 'TAJNA-n7', domain: '127.0.0.1', path: '/' }]);
      await openView(panel, 'cookies');
      await panel.waitForFunction(() => window.IonPanel.cookiesFor && window.IonPanel.cookiesFor() && window.IonPanel.cookiesFor().source === 'api', null, { timeout: 8000 });
      const fill = await panel.evaluate(async () => {
        const S = window.IonSEO.Storage;
        // Zostawiamy ~300 B wolnego miejsca — za mało na kopię ciasteczek / stan trybu czystego.
        const used = await chrome.storage.session.getBytesInUse(null);
        const a = await S.set('n7_fill', 'x'.repeat(chrome.storage.session.QUOTA_BYTES - used - 330), 'session');
        const big = await S.set('n7_big', 'y'.repeat(2 * 1024 * 1024), 'session');
        return { a, big };
      });
      ok(fill.a === true && fill.big === false, 'N: WK-03 — storage.session prawie pełny: kolejny zapis zwraca false (Chrome odrzuca zapis bez wyjątku)', JSON.stringify(fill));
      const run = panel.evaluate(() => window.IonPanel.cleanRun());
      await panel.waitForSelector('#clean-confirm [data-confirm="yes"]', { timeout: 8000 });
      await panel.click('#clean-confirm [data-confirm="yes"]');
      const res = await run;
      const status = await panel.evaluate(() => document.getElementById('clean-status').textContent);
      const left = (await ctx.cookies()).some((c) => c.name === 'PHPSESSID');
      ok(res === null && /Nie udało się zapisać kopii — operacja wstrzymana/.test(status) && left, 'N: WK-03 — tryb czysty przerwany komunikatem, ciasteczka nietknięte (kopia do cofnięcia nie istnieje)', JSON.stringify({ status, left }));
      await panel.evaluate(() => chrome.storage.session.remove(['n7_fill', 'n7_big']));
      await panel.close();
      await target.close();
    }
    ok(foreign.length === 0, 'N: zero żądań poza wtyczką i serwerami testowymi', foreign.slice(0, 3).join(' | '));
    ok(errors.length === 0, 'N: brak błędów konsoli', errors.slice(0, 3).join(' | '));
  } finally {
    await ctx.close();
    for (const x of [A, B, C]) { x.server.closeAllConnections && x.server.closeAllConnections(); x.server.close(); }
  }
}


// ---------------- O: v1.6.2 — trafność reguł ----------------
// Kopia jak w N (host_permissions 127.0.0.1 + localhost). Jeden serwer: strony z fałszywymi alarmami z 1.6.1
// (kotwice, SVG, obraz 2×, piksel, meta w shadow root, DSD), dokument inny niż HTML (obraz) i nagłówek X-Robots-Tag.
const O_PAGE = (title, body, head = '') => `<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><meta name="description" content="Strona testowa v1.6.2: trafność reguł — kotwice, linki SVG, obrazy, shadow DOM i dokumenty inne niż HTML w prawdziwym Chromium.">${head}</head><body><main><h1>${title}</h1><p>${'Treść strony testowej przeglądu 1.6.2. '.repeat(12)}</p>${body}</main></body></html>`;
function startV162Server() {
  const log = [];
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    log.push(u.pathname);
    res.setHeader('content-type', 'text/html; charset=utf-8');
    if (u.pathname === '/robots.txt') { res.setHeader('content-type', 'text/plain'); return res.end('User-agent: *\nAllow: /\n'); }
    if (u.pathname === '/o/noindex') { res.setHeader('x-robots-tag', 'noindex'); return res.end(O_PAGE('Strona z nagłówkiem noindex', '<a href="/o/a">A</a>')); }
    if (u.pathname === '/o/dok.png') { res.setHeader('content-type', 'image/png'); return res.end(OG_PNG); }
    if (u.pathname === '/o/i.svg') { res.setHeader('content-type', 'image/svg+xml'); return res.end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#333"/></svg>'); }
    if (u.pathname === '/o/px.png') { res.setHeader('content-type', 'image/png'); return res.end(PNG_1); }
    if (u.pathname === '/o/fp') {
      const body = '<a name="top"></a><a id="sekcja"></a><a aria-current="page">Bieżąca</a><a onclick="go()">Klik</a>'
        + '<svg width="20" height="20"><a href="/o/svg-link"><text y="15">Link SVG</text></a></svg>'
        + '<img src="/o/dok.png" style="width:1px;height:1px" alt="2x"><img src="/o/i.svg" width="24" height="24" alt="ikona"><img src="/o/px.png" width="1" height="1">'
        + '<div id="h"></div><script>const r=document.getElementById("h").attachShadow({mode:"open"});r.innerHTML=\'<title>Tytuł z shadow</title><meta name="robots" content="noindex"><link rel="canonical" href="https://obcy.test/">\';</script>';
      return res.end(O_PAGE('Fałszywe alarmy 1.6.1', body));
    }
    if (u.pathname === '/o/dsd') return res.end(O_PAGE('Deklaratywny shadow DOM', '<x-card><template shadowrootmode="open"><h2>Nagłówek z deklaratywnego shadow DOM</h2><p>Treść w deklaratywnym shadow DOM, którą robot widzi bez JavaScriptu i która nie jest strumieniowana.</p></template></x-card><script>customElements.define("x-card", class extends HTMLElement {});</script>'));
    if (u.pathname === '/o/a') return res.end(O_PAGE('A', ''));
    res.statusCode = 404;
    res.end(O_PAGE('404', ''));
  }).listen(0);
  return { server, log, port: () => server.address().port };
}

async function partO() {
  console.log('\n— O: v1.6.2 — wyniki wstępne w migawkach, dokument inny niż HTML, fałszywe alarmy w prawdziwym DOM, DSD —');
  const dir = makeV161Copy();
  const S = startV162Server();
  if (!S.server.listening) await new Promise((r) => S.server.once('listening', r));
  const { ctx, sw, extId } = await launch(dir);
  const errors = [];
  const foreign = [];
  ctx.on('request', (r) => { const u = r.url(); if (!/^(chrome-extension:|data:|blob:|about:)/.test(u) && !u.startsWith(`http://127.0.0.1:${S.port()}/`)) foreign.push(u); });
  const panelFor = async (url, name, waitAnalysis = true) => {
    const target = await ctx.newPage();
    await target.setViewportSize({ width: 1000, height: 800 });
    await target.goto(url);
    await target.waitForLoadState('load');
    await target.bringToFront();
    const tab = await activeTab(sw);
    const panel = await ctx.newPage();
    trackErrors(errors, panel, name);
    await panel.setViewportSize({ width: 400, height: 900 });
    await panel.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tab.id}`);
    await panel.waitForFunction((w) => window.IonPanel && (w ? window.IonPanel.state.analysis : window.IonPanel.state.nonHtml), waitAnalysis, { timeout: 12000 });
    return { target, panel, tab };
  };
  try {
    await sw.evaluate(() => chrome.storage.local.set({ ionseo_privacy_accepted: true, ionseo_nav: { intro: true } }));
    const base = `http://127.0.0.1:${S.port()}`;

    // O1 (WL-06): reguły wstępne nie wchodzą do migawki; po „Sprawdź HTTP” 0 różnic na wspólnych regułach.
    {
      const { target, panel } = await panelFor(`${base}/o/noindex`, 'panel-o1');
      const before = await panel.evaluate(() => { const A = window.IonSEO.Audit; const a0 = window.IonPanel.auditFor(); const snap = window.IonSEO.History.build({ a: window.IonPanel.state.analysis, findings: [], http: null, ssr: null, audit: a0, perf: null }); return { c: A.compactResults(a0), httpStatus: snap.httpStatus }; });
      await panel.click('#btn-overview-http');
      await panel.waitForFunction(() => window.IonPanel.state.http, null, { timeout: 15000 });
      const after = await panel.evaluate((b) => { const A = window.IonSEO.Audit; const a1 = window.IonPanel.auditFor(); const cmp = A.compareOnCommon(b, A.compactResults(a1)); return { cmp, noindex: a1.results.find((r) => r.id === 'noindex').status }; }, before.c);
      ok(!('noindex' in before.c) && !('http-status' in before.c) && before.httpStatus === 200 && after.noindex === 'fail' && after.cmp && after.cmp.before === after.cmp.after, 'O: WL-06 — migawka przed HTTP bez reguł wstępnych (noindex, http-status), httpStatus z nawigacji; po HTTP noindex = fail, 0 różnic na wspólnych regułach', JSON.stringify({ keys: Object.keys(before.c).length, hs: before.httpStatus, after }));
      await panel.close();
      await target.close();
    }

    // O2 (WU-04): dokument inny niż HTML (obraz) — brak analizy on-page, „Sprawdź HTTP” działa.
    {
      const { target, panel } = await panelFor(`${base}/o/dok.png`, 'panel-o2', false);
      const r = await panel.evaluate(async () => { const P = window.IonPanel; const before = { nonHtml: P.state.nonHtml, analysis: !!P.state.analysis, status: document.getElementById('analyze-status').textContent }; await P.runHttpCheck(); return Object.assign(before, { http: !!P.state.http, analysisAfter: !!P.state.analysis, httpStatus: document.getElementById('http-status').textContent }); });
      ok(r.nonHtml === 'image/png' && !r.analysis && /To dokument image\/png, nie strona HTML/.test(r.status) && r.http && !r.analysisAfter && /200/.test(r.httpStatus), 'O: WU-04 — obraz otwarty jako dokument: „To dokument image/png, nie strona HTML”, bez audytu; Sprawdź HTTP działa', JSON.stringify(r));
      await panel.close();
      await target.close();
    }

    // O3 (WL-17…20): fałszywe alarmy w prawdziwym DOM (kotwice, SVG, obraz 2×, piksel, meta w shadow root).
    {
      const { target, panel } = await panelFor(`${base}/o/fp`, 'panel-o3');
      const r = await panel.evaluate(() => {
        const a = window.IonPanel.state.analysis;
        const svg = a.links.links.find((l) => /svg-link/.test(l.abs || ''));
        const byAlt = (alt) => a.images.images.find((i) => i.alt === alt);
        const px = a.images.images.find((i) => /px\.png/.test(i.abs || ''));
        return { uncrawlable: a.links.summary.uncrawlable, svg: svg ? { abs: svg.abs, kind: svg.kind } : null, twice: byAlt('2x') ? byAlt('2x').issues : null, icon: byAlt('ikona') ? byAlt('ikona').issues : null, px: px ? px.issues : null, titles: a.scan.titles, robots: a.meta.noindex, canonical: a.meta.canonical.status, anyObject: JSON.stringify(a.scan.links).includes('[object') };
      });
      ok(r.uncrawlable === 1 && r.svg && r.svg.kind === 'internal' && /\/o\/svg-link$/.test(r.svg.abs) && !r.anyObject, 'O: WL-17 / WL-18 — z 4 kotwic bez href tylko onclick liczy się jako niedostępny; link w SVG ma poprawny adres', JSON.stringify({ u: r.uncrawlable, svg: r.svg }));
      ok(r.twice && !r.twice.includes('oversized') && r.icon && !r.icon.includes('oversized') && r.px && !r.px.includes('no-alt'), 'O: WL-19 — obraz dokładnie 2×, ikona SVG i piksel 1×1 bez fałszywych flag', JSON.stringify({ twice: r.twice, icon: r.icon, px: r.px }));
      ok(r.titles.length === 1 && r.titles[0] === 'Fałszywe alarmy 1.6.1' && r.robots === false && r.canonical === 'missing', 'O: WL-20 — title / meta robots / canonical z shadow root nie wchodzą do analizy', JSON.stringify({ t: r.titles, n: r.robots, c: r.canonical }));
      await panel.close();
      await target.close();
    }

    // O4 (WL-09): deklaratywny shadow DOM — 0 elementów „strumieniowanych”, treść liczy się jako bez JS.
    {
      const { target, panel } = await panelFor(`${base}/o/dsd`, 'panel-o4');
      await openView(panel, 'render');
      await panel.click('#btn-ssr-run');
      await panel.waitForFunction(() => window.IonPanel.ssrFor && window.IonPanel.ssrFor(), null, { timeout: 15000 });
      const r = await panel.evaluate(() => { const s = window.IonPanel.ssrFor().result.summary; return { streamed: s.counts['ssr-streamed'], csr: s.counts['csr-added'], noJs: s.noJsPct }; });
      ok(r.streamed === 0 && r.csr === 0 && r.noJs === 100, 'O: WL-09 — DSD: 0 strumieniowanych, 0 dodanych przez JS, 100% treści bez JS', JSON.stringify(r));
      await panel.close();
      await target.close();
    }
    ok(foreign.length === 0, 'O: zero żądań poza wtyczką i serwerem testowym', foreign.slice(0, 3).join(' | '));
    ok(errors.length === 0, 'O: brak błędów konsoli', errors.slice(0, 3).join(' | '));
  } finally {
    await ctx.close();
    S.server.closeAllConnections && S.server.closeAllConnections();
    S.server.close();
  }
}


// v1.6.3 — przebieg P: panel (dostępność, wydajność, porządki).
function startV163Server() {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    res.setHeader('content-type', 'text/html; charset=utf-8');
    const wrap = (title, body, script) => `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>${title}</title><meta name="description" content="Strona testowa 1.6.3: porcjowanie, dostępność, treść dociągana po czasie."></head><body><main><h1>${title}</h1>${body}</main>${script ? `<script>${script}</script>` : ''}</body></html>`;
    if (u.pathname === '/img.png') { res.setHeader('content-type', 'image/png'); return res.end(PNG_1); }
    if (u.pathname === '/p/big') {
      let b = '';
      for (let i = 0; i < 2000; i++) b += `<section><h${2 + (i % 4)}>Sekcja ${i}</h${2 + (i % 4)}><p>Akapit ${i} z <a href="/p/${i}">link ${i}</a> <a href="/q/${i}">q</a> <a href="/r/${i}">r</a> i <strong>tekst</strong>.</p><img src="/img.png?${i}" alt="a${i}" width="10" height="10"></section>`;
      return res.end(wrap('Duża strona testowa do pomiaru wydajności panelu', b));
    }
    if (u.pathname === '/p/late') return res.end(wrap('Strona z treścią dociąganą po czasie', '<p>Krótka treść początkowa strony.</p><a href="/a">A</a>', "window.addEventListener('load',()=>setTimeout(()=>{const m=document.querySelector('main');for(let i=0;i<14;i++)m.insertAdjacentHTML('beforeend','<h2>Sekcja '+i+'</h2><p>Dociągnięta treść numer '+i+'.</p><a href=\"/x/'+i+'\">X'+i+'</a><a href=\"/y/'+i+'\">Y'+i+'</a>');},3500));"));
    if (u.pathname === '/p/small') return res.end(wrap('Mała strona', '<p>Treść.</p><a href="/a">A</a>'));
    res.statusCode = 404;
    res.end(wrap('404', ''));
  }).listen(0);
  return { server, port: () => server.address().port };
}

async function partP() {
  console.log('\n— P: v1.6.3 — porcjowanie na dużej stronie, dostępność, treść dociągana, porządki —');
  const dir = makeV161Copy();
  const S = startV163Server();
  if (!S.server.listening) await new Promise((r) => S.server.once('listening', r));
  const { ctx, sw, extId } = await launch(dir);
  const errors = [];
  const panelFor = async (url, name, opts = {}) => {
    const target = await ctx.newPage();
    await target.setViewportSize({ width: 1000, height: 800 });
    await target.goto(url);
    await target.waitForLoadState('load');
    await target.bringToFront();
    const tab = await activeTab(sw);
    const panel = await ctx.newPage();
    trackErrors(errors, panel, name);
    if (opts.longtasks) await panel.addInitScript(() => { window.__lt = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(Math.round(e.duration)); }).observe({ entryTypes: ['longtask'] }); });
    await panel.setViewportSize({ width: opts.width || 400, height: 900 });
    await panel.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tab.id}`);
    await panel.waitForFunction(() => window.IonPanel && window.IonPanel.state.analysis, null, { timeout: 60000 });
    return { target, panel, tab };
  };
  try {
    await sw.evaluate(() => chrome.storage.local.set({ ionseo_privacy_accepted: true, ionseo_nav: { intro: true } }));
    const base = `http://127.0.0.1:${S.port()}`;

    // P1 (WU-08, WU-16): duża strona — żadne zadanie w panelu > 500 ms, lista linków w trybie listy 30 wierszy.
    {
      const { target, panel } = await panelFor(`${base}/p/big`, 'panel-p1', { longtasks: true });
      const r = await panel.evaluate(async () => {
        const P = window.IonPanel;
        const t0 = performance.now();
        await P.runSsr({ variant: 'user' });
        const ssrMs = Math.round(performance.now() - t0);
        const status = document.getElementById('ssr-status').textContent;
        P.switchView('links');
        await new Promise((res) => setTimeout(res, 1500));
        const rows = document.querySelectorAll('#links-table tbody tr').length;
        const more = !!document.querySelector('#links-table .ion-show-more:not(.ion-hidden)');
        const h = document.getElementById('view-links').scrollHeight;
        return { ssrMs, status, rows, more, h, lt: window.__lt.slice(), items: P.ssrFor() ? P.ssrFor().result.items.length : 0 };
      });
      const max = Math.max(0, ...r.lt);
      console.log(`   pomiar (WU-08): SSR ${r.ssrMs} ms, elementów ${r.items}, długie zadania: [${r.lt.join(', ')}] ms, wysokość Linków ${r.h} px, status „${r.status}”`);
      ok(r.items > 5000 && max <= 500, 'P: WU-08 — strona z 6000 linków / 2000 obrazów: żadne zadanie w panelu > 500 ms', JSON.stringify({ max, n: r.lt.length }));
      ok(r.rows === 30 && r.more && r.h <= 5000, 'P: WU-16 — Linki przy 400 px: 30 wierszy + „Pokaż więcej”, wysokość widoku ≤ 5000 px', JSON.stringify({ rows: r.rows, more: r.more, h: r.h }));
      await panel.close();
      await target.close();
    }

    // P2 (WU-10, 11, 12): kontrast stanów, rozmiar tekstu, nagłówki w drzewie dostępności.
    {
      const { target, panel } = await panelFor(`${base}/p/small`, 'panel-p2', { width: 280 });
      const probe = () => panel.evaluate(() => {
        const lum = (c) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
        const rgb = (s) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
        const ratio = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
        const card = document.querySelector('.ion-card') || document.body;
        const bg = rgb(getComputedStyle(card).backgroundColor);
        const mk = (html) => { const d = document.createElement('div'); d.className = 'ion-card'; d.innerHTML = html; document.body.appendChild(d); return d; };
        const b = mk('<button class="ion-btn danger">x</button>');
        const danger = ratio(rgb(getComputedStyle(b.firstChild).color), bg);
        const c = mk('<table><tr><td class="ion-prv-st-check">x</td></tr></table>');
        const check = ratio(rgb(getComputedStyle(c.querySelector('td')).color), bg);
        const o = mk('<div class="ion-social"><div class="ion-social-img"><span>og</span></div></div>');
        const og = ratio(rgb(getComputedStyle(o.querySelector('span')).color), [238, 241, 240]);
        [b, c, o].forEach((e) => e.remove());
        const small = [...document.querySelectorAll('body *')].filter((e) => e.offsetParent !== null && e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 11).map((e) => e.className || e.tagName).slice(0, 5);
        return { danger, check, og, small };
      });
      const light = await probe();
      await panel.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      const dark = await probe();
      ok(dark.danger >= 4.5 && light.check >= 4.5 && dark.og >= 4.5 && light.og >= 4.5, 'P: WU-10 — kontrast ≥ 4,5:1 (danger w ciemnym, „do sprawdzenia” w jasnym, makieta OG w obu motywach)', JSON.stringify({ dd: dark.danger, lc: light.check, lo: light.og, do: dark.og }));
      ok(!light.small.length && !dark.small.length, 'P: WU-11 — żaden widoczny tekst < 11 px', JSON.stringify(light.small));
      await panel.evaluate(() => document.documentElement.removeAttribute('data-theme'));
      const heads = [];
      for (const v of ['overview', 'audit', 'links', 'indexing', 'cache']) {
        await openView(panel, v);
        heads.push(await panel.getByRole('heading', { level: 2 }).count());
      }
      ok(heads.every((n) => n >= 1), 'P: WU-12 — każdy z 5 widoków ma ≥ 1 nagłówek w drzewie dostępności', heads.join(','));
      await openView(panel, 'cache');
      const boxes = await panel.evaluate(() => [...document.querySelectorAll('#view-cache label:has(> input[type=checkbox])')].filter((l) => l.offsetParent !== null).map((l) => Math.round(l.getBoundingClientRect().height)));
      ok(boxes.length > 0 && boxes.every((h) => h >= 24), 'P: WU-11 — etykiety z polami wyboru w Cache przy 280 px mają cel ≥ 24 px', boxes.join(','));
      await panel.close();
      await target.close();
    }

    // P3 (WL-21): treść dociągnięta 3,5 s po load — pasek „Strona zmieniła się po analizie” z nagłówkami i linkami.
    {
      const { target, panel } = await panelFor(`${base}/p/late`, 'panel-p3');
      await panel.waitForFunction(() => !document.getElementById('changed-bar').classList.contains('ion-hidden'), null, { timeout: 15000 }).catch(soft());
      const r = await panel.evaluate(() => ({ shown: !document.getElementById('changed-bar').classList.contains('ion-hidden'), text: document.getElementById('changed-text').textContent, f: window.IonPanel.state.scan.changedAfterScan }));
      ok(r.shown && Array.isArray(r.f) && r.f.includes('headings') && r.f.includes('links'), 'P: WL-21 — po dociągnięciu treści pasek zmian wymienia nagłówki i linki', JSON.stringify(r));
      await panel.close();
      await target.close();
    }
    ok(errors.length === 0, 'P: brak błędów konsoli', errors.slice(0, 3).join(' | '));
  } finally {
    await ctx.close();
    S.server.closeAllConnections && S.server.closeAllConnections();
    S.server.close();
  }
}

// v1.7.0 — przebieg Q: plakietka na ikonie (D-251…D-259).
function startV170Server() {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    res.setHeader('content-type', 'text/html; charset=utf-8');
    const page = (title, body) => `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>${title}</title><meta name="description" content="Strona testowa plakietki 1.7.0."></head><body><main>${body}</main></body></html>`;
    if (u.pathname === '/q/page') return res.end(page('Buty sportowe damskie i męskie — sklep testowy', '<h1>Buty</h1><p>Treść strony testowej.</p>'));
    if (u.pathname === '/q/other') return res.end(page('Inna strona testowa', '<h1>Inna</h1>'));
    res.statusCode = 404;
    res.end(page('404', ''));
  }).listen(0);
  return { server, port: () => server.address().port };
}

async function partQ() {
  console.log('\n— Q: v1.7.0 — plakietka na ikonie: Ustawienia, panel, webRequest (opt-in), restart SW, zamknięcie karty —');
  const { startRedirectServer } = require(path.join(__dirname, '..', 'tests', 'server', 'redirectServer.js'));
  const srv = await startRedirectServer();
  const C = srv.chains;
  const S = startV170Server();
  if (!S.server.listening) await new Promise((r) => S.server.once('listening', r));
  const base = `http://127.0.0.1:${S.port()}`;
  const dir = makeAdvCopy();
  const userDataDir = tmpDir(path.dirname(dir), 'profile-');
  const launchQ = () => chromium.launchPersistentContext(userDataDir, { executablePath: exe, headless: true, ignoreHTTPSErrors: true, args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`] });
  let ctx = await launchQ();
  const errors = [];
  const OK = [35, 123, 35, 255];
  const ERR = [180, 35, 24, 255];
  try {
    let sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker', { timeout: 15000 }));
    const extId = new URL(sw.url()).host;
    await sw.evaluate(() => chrome.storage.local.set({ ionseo_privacy_accepted: true, ionseo_nav: { intro: true } }));
    const manifest = await sw.evaluate(() => chrome.runtime.getManifest());
    ok(manifest.version === VERSION && !manifest.permissions.includes('webRequest') && !manifest.permissions.includes('tabs') && (manifest.optional_permissions || []).includes('webRequest'), 'Q: webRequest tylko w optional_permissions (zero nowych stałych uprawnień)', JSON.stringify(manifest.permissions));
    const keys = () => sw.evaluate(async () => Object.keys(await chrome.storage.session.get(null)).filter((k) => k.startsWith('ionseo_badge_')));
    const state = (tabId) => sw.evaluate(async (t) => (await chrome.storage.session.get(`ionseo_badge_${t}`))[`ionseo_badge_${t}`] || null, tabId);
    const color = (tabId) => sw.evaluate((t) => chrome.action.getBadgeBackgroundColor({ tabId: t }), tabId);
    const title = (tabId) => sw.evaluate((t) => chrome.action.getTitle({ tabId: t }), tabId);
    const settings = () => sw.evaluate(async () => (await chrome.storage.local.get('ionseo_settings')).ionseo_settings || {});

    // Q1: Ustawienia — domyślnie wyłączona, wybór wartości, podgląd na żywo.
    const opts = await ctx.newPage();
    trackErrors(errors, opts, 'options-Q');
    await opts.setViewportSize({ width: 900, height: 1000 });
    await opts.goto(`chrome-extension://${extId}/options/options.html`);
    await opts.waitForSelector('#badge-card');
    // v1.8.0 (D-274): plakietka domyślnie włączona (w 1.7.x — wyłączona).
    ok((await opts.isChecked('#badge-on')) && (await settings()).badgeOn !== false, 'Q: plakietka domyślnie włączona (v1.8.0)', JSON.stringify(await settings()));
    ok((await opts.locator('#badge-main option').count()) === 12 && (await opts.locator('#badge-second option').count()) === 13, 'Q: 12 wartości do wyboru (+ „brak” przy drugiej)');
    await opts.selectOption('#badge-main', 'titleLen');
    await opts.selectOption('#badge-second', 'h1');
    await opts.check('#badge-pair');
    await opts.check('#badge-on');
    await opts.waitForFunction(() => document.querySelectorAll('#badge-preview .ion-badge-chip')[0].textContent === '54·1', null, { timeout: 5000 }).catch(soft());
    const chips = await opts.evaluate(() => [...document.querySelectorAll('#badge-preview .ion-badge-chip')].map((c) => [c.textContent, getComputedStyle(c).backgroundColor, getComputedStyle(c).fontSize]));
    ok(chips.length === 3 && chips[0][0] === '54·1' && chips[0][1] === 'rgb(35, 123, 35)' && chips[1][1] === 'rgb(181, 71, 8)' && chips[2][1] === 'rgb(180, 35, 24)' && chips.every((c) => c[0].length <= 4 && parseFloat(c[2]) >= 11), 'Q: podgląd na żywo — para „54·1”, kolory ok / uwaga / błąd z palety, tekst ≥ 11 px', JSON.stringify(chips));
    const sv = await settings();
    ok(sv.badgeOn === true && sv.badgeMain === 'titleLen' && sv.badgeSecond === 'h1' && sv.badgePair === true, 'Q: zapis w chrome.storage.local po zmianie pól', JSON.stringify(sv));
    ok(/analiza z panelu/.test(await opts.textContent('#badge-source')), 'Q: źródło danych bez trybu zaawansowanego = analiza z panelu');

    // Q2: panel — po analizie na ikonie para (długość title · H1), kolor wg wagi, podpowiedź z drugą wartością.
    const target = await ctx.newPage();
    await target.setViewportSize({ width: 1000, height: 800 });
    await target.goto(`${base}/q/page`);
    await target.bringToFront();
    const tab = await activeTab(sw);
    const panel = await ctx.newPage();
    trackErrors(errors, panel, 'panel-Q');
    await panel.setViewportSize({ width: 400, height: 900 });
    await panel.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tab.id}`);
    await panel.waitForFunction(() => window.IonPanel && window.IonPanel.state.analysis, null, { timeout: 60000 });
    const len = 'Buty sportowe damskie i męskie — sklep testowy'.length;
    ok((await badgeText(sw, tab.id, `${len}·1`)) === `${len}·1`, `Q: po analizie na ikonie „${len}·1” (długość title · H1)`, await badgeText(sw, tab.id));
    ok(JSON.stringify(await color(tab.id)) === JSON.stringify(OK), 'Q: kolor plakietki = zieleń stanu OK', JSON.stringify(await color(tab.id)));
    ok(/Długość title/.test(await title(tab.id)) && /H1/.test(await title(tab.id)), 'Q: podpowiedź ikony zawiera obie wartości');
    const st1 = await state(tab.id);
    ok(st1 && st1.vals && st1.vals.panel && !/https?:\/\//.test(JSON.stringify(st1.vals.panel.v)) && st1.vals.panel.url === `${base}/q/page`, 'Q: stan w storage.session; wartości to same kody (bez adresów), adres analizy tylko do odrzucania spóźnionych danych');
    // Nawigacja karty: wartości z panelu znikają, ikona czysta.
    await target.goto(`${base}/q/other`);
    ok((await badgeText(sw, tab.id, '')) === '', 'Q: nawigacja karty czyści plakietkę (dane starej strony)', await badgeText(sw, tab.id));
    const st2 = await state(tab.id);
    ok(!st2 || !st2.vals || !st2.vals.panel, 'Q: nawigacja usuwa wartości z panelu ze storage.session');
    await panel.close();

    // Q3: opt-in webRequest w Ustawieniach (gest) + ponowne uruchomienie przeglądarki (D-93), potem status i przekierowania każdej strony.
    await opts.selectOption('#badge-main', 'chain');
    await opts.selectOption('#badge-second', 'redirects');
    await opts.uncheck('#badge-pair');
    await opts.click('#adv-toggle');
    const granted = await sw.evaluate(async () => {
      for (let i = 0; i < 50; i++) {
        if (await chrome.permissions.contains({ permissions: ['webRequest'] })) return true;
        await new Promise((r) => setTimeout(r, 100));
      }
      return false;
    });
    ok(granted, 'Q: przełącznik trybu zaawansowanego (gest) → permissions.request(webRequest) — jedyna droga do statusu każdej strony');
    await opts.waitForFunction(() => /webRequest/.test(document.getElementById('badge-source').textContent), null, { timeout: 5000 }).catch(soft());
    ok(/webRequest/.test(await opts.textContent('#badge-source')), 'Q: Ustawienia: źródło = webRequest po włączeniu trybu zaawansowanego');
    await ctx.close();
    ctx = await launchQ();
    sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker', { timeout: 15000 }));
    const ready = await sw.evaluate(async () => { for (let i = 0; i < 30 && !self.IonSEO.Advanced.isAttached(); i++) await new Promise((r) => setTimeout(r, 100)); return self.IonSEO.Advanced.isAttached(); });
    ok(ready, 'Q: po restarcie listenery webRequest od startu SW');
    const t2 = await ctx.newPage();
    await t2.bringToFront();
    const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0].id);
    await t2.goto(C.chain.start);
    ok((await badgeText(sw, tabId, '301')) === '301' && JSON.stringify(await color(tabId)) === JSON.stringify(ERR), 'Q: nawigacja 301 → 302 → 307 → 308 → 200 bez żadnej analizy: na ikonie „301” (kod pierwszego hopu), kolor błędu (4 przekierowania)', `${await badgeText(sw, tabId)} ${JSON.stringify(await color(tabId))}`);
    ok(/301 → 302 → 307 → 308 → 200/.test(await title(tabId)) && /4/.test(await title(tabId)), 'Q: podpowiedź ikony: kody hopów i liczba przekierowań', await title(tabId));
    await t2.goto(`http://127.0.0.1:${srv.ports.http}/chain/final`);
    ok((await badgeText(sw, tabId, '200')) === '200' && JSON.stringify(await color(tabId)) === JSON.stringify(OK), 'Q: strona bez przekierowań: „200” na zielono', `${await badgeText(sw, tabId)}`);
    await t2.goto(C.gone.start);
    ok((await badgeText(sw, tabId, '404')) === '404' && JSON.stringify(await color(tabId)) === JSON.stringify([179, 38, 30, 255]), 'Q: adres końcowy 404: „404” na czerwono #b3261e (błąd łańcucha trybu zaawansowanego — priorytet 2, wyżej niż plakietka z Ustawień)', `${await badgeText(sw, tabId)}`);

    // Q4: restart service workera — stan odtwarzany ze storage.session, zmiana ustawień przerysowuje plakietkę.
    await t2.goto(C.chain.start);
    await badgeText(sw, tabId, '301');
    const before = await state(tabId);
    const cdp = await ctx.newCDPSession(t2);
    await cdp.send('ServiceWorker.enable');
    await cdp.send('ServiceWorker.stopAllWorkers');
    await new Promise((r) => setTimeout(r, 500));
    const opts3 = await ctx.newPage();
    trackErrors(errors, opts3, 'options-Q3');
    await opts3.goto(`chrome-extension://${extId}/options/options.html`);
    await opts3.waitForSelector('#badge-main');
    await opts3.selectOption('#badge-main', 'redirects');
    await opts3.selectOption('#badge-second', 'status');
    sw = ctx.serviceWorkers().find((w) => w.url().startsWith(`chrome-extension://${extId}/`)) || (await ctx.waitForEvent('serviceworker', { timeout: 15000 }));
    const t3 = Date.now();
    let txt = '';
    while (Date.now() - t3 < 8000) {
      txt = await sw.evaluate((t) => chrome.action.getBadgeText({ tabId: t }), tabId).catch(() => '');
      if (txt === '4') break;
      await new Promise((r) => setTimeout(r, 100));
    }
    ok(before && before.vals && before.vals.nav && txt === '4', 'Q: po zatrzymaniu i wybudzeniu SW zmiana w Ustawieniach przerysowuje plakietkę z zapisanych wartości (liczba przekierowań „4”)', `stan=${!!(before && before.vals && before.vals.nav)} tekst=${txt}`);

    // Q5: zamknięcie karty — zero śladów.
    await t2.close();
    const gone = await (async () => { for (let i = 0; i < 50; i++) { const k = await keys(); if (!k.some((x) => x === `ionseo_badge_${tabId}`)) return true; await new Promise((r) => setTimeout(r, 100)); } return false; })();
    ok(gone, 'Q: zamknięcie karty usuwa stan plakietki ze storage.session (brak wycieków)', JSON.stringify(await keys()));

    // Q6: wyłączenie plakietki — ikona czysta, wartości usunięte.
    const t4 = await ctx.newPage();
    await t4.bringToFront();
    const tab4 = await sw.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0].id);
    await t4.goto(C.chain.start);
    await badgeText(sw, tab4, '4');
    await opts3.uncheck('#badge-on');
    ok((await badgeText(sw, tab4, 'R4')) === 'R4', 'Q: plakietka z Ustawień wyłączona — zostaje informacyjne „R4” trybu zaawansowanego (kolejka), nie wartość z Ustawień', await badgeText(sw, tab4));
    ok(errors.length === 0, 'Q: brak błędów konsoli w Ustawieniach i panelu', errors.slice(0, 3).join(' | '));
    if (process.env.Q_SHOT) {
      // Zrzut do README (EN): karta plakietki z włączonym podglądem; język przełączony tylko na czas zrzutu.
      await sw.evaluate(async () => { const cur = (await chrome.storage.local.get('ionseo_settings')).ionseo_settings || {}; await chrome.storage.local.set({ ionseo_settings: Object.assign({}, cur, { lang: 'en', badgeOn: true, badgeMain: 'redirects', badgeSecond: 'errors', badgePair: true }) }); });
      const shot = await ctx.newPage();
      await shot.setViewportSize({ width: 760, height: 900 });
      await shot.goto(`chrome-extension://${extId}/options/options.html`);
      await shot.waitForSelector('#badge-card');
      await shot.waitForFunction(() => document.querySelectorAll('#badge-preview .ion-badge-chip')[1].textContent === '2·0', null, { timeout: 5000 }).catch(soft());
      await shot.locator('#badge-card').screenshot({ path: process.env.Q_SHOT });
      console.log(`   zrzut karty plakietki: ${process.env.Q_SHOT}`);
    }
  } finally {
    await ctx.close();
    S.server.closeAllConnections && S.server.closeAllConnections();
    S.server.close();
    await srv.close();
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
    else if (process.env.ONLY === 'h') await partH(port);
    else if (process.env.ONLY === 'i') await partI(port);
    else if (process.env.ONLY === 'j') await partJ(port);
    else if (process.env.ONLY === 'k') await partK(port);
    else if (process.env.ONLY === 'l') await partL(port);
    else if (process.env.ONLY === 'm') await partM();
    else if (process.env.ONLY === 'n') await partN();
    else if (process.env.ONLY === 'o') await partO();
    else if (process.env.ONLY === 'p') await partP();
    else if (process.env.ONLY === 'q') await partQ();
    else if (process.env.ONLY === 'r') await partR();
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
      await partH(port);
      await partI(port);
      await partJ(port);
      await partK(port);
      await partL(port);
      await partM();
      await partN();
      await partO();
      await partP();
      await partQ();
      await partR();
    }
  } catch (e) {
    ok(false, 'wyjątek skryptu weryfikacji', e.stack);
  } finally {
    server.close();
    cleanTmp();
    const failed = results.filter((r) => !r[0]).length;
    console.log(`\n${failed ? '❌' : '✅'} Chromium: ${results.length - failed}/${results.length}`);
    process.exit(failed ? 1 : 0);
  }
})();
