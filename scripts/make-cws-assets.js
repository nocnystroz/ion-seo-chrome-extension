#!/usr/bin/env node
/*
 * Generuje grafiki do Chrome Web Store (D-98) do docs/cws/assets/:
 *   screenshots/<pl|en>/0N-*.png  — 5 zrzutów 1280×800 (limit CWS; v1.8.0: 04 = HAR, wcześniej Zasoby): prawdziwy panel wtyczki
 *                                   (Chromium + załadowana paczka) obok strony demo
 *   docs/screenshots/overview-customize.png — v1.4.3: tryb „Dostosuj” Przeglądu (EN, do README; poza CWS)
 *   promo-small-440x280.png, promo-marquee-1400x560.png — kafelki (HTML → PNG; po angielsku,
 *   bo CWS nie lokalizuje kafelków)
 *
 * Strona demo jest generowana tutaj (fikcyjny sklep „Przykładowy Sklep”, domena
 * przyklad.test mapowana na 127.0.0.1, bez prawdziwych marek i danych osobowych) i serwowana lokalnie
 * na 127.0.0.1. Uruchamiany RĘCZNIE, poza npm test, tak jak verify-chromium.js:
 *
 *   ./scripts/build-zip.sh && rm -rf "$SCRATCH/ext" && mkdir "$SCRATCH/ext" && unzip -q dist/ion-seo-v*.zip -d "$SCRATCH/ext"
 *   NODE_PATH="$SCRATCH/pw/node_modules" node scripts/make-cws-assets.js "$SCRATCH/ext"
 *
 * Headless nie daje grantu activeTab, więc — jak przebieg B weryfikacji (D-26) —
 * zrzuty robi KOPIA paczki z host_permissions ["http://przyklad.test/*"]. Paczka
 * wydawnicza tego wpisu nie ma; zrzuty pokazują ten sam kod panelu.
 * Panel boczny Chrome nie istnieje w headless: zrzut składa stronę (860 px) i
 * panel otwarty jako strona rozszerzenia (420 px) w jeden obraz 1280×800.
 */
const { chromium } = require('playwright-core');
const http = require('http');
const fs = require('fs');
const path = require('path');

const EXT = process.argv[2];
if (!EXT || !fs.existsSync(path.join(EXT, 'manifest.json'))) {
  console.error('Użycie: node scripts/make-cws-assets.js <rozpakowana paczka>');
  process.exit(1);
}
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'cws', 'assets');
const exe = process.env.CHROMIUM_PATH || (() => { const base = path.join(process.env.HOME, '.cache/ms-playwright'); const dir = fs.readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().pop(); return path.join(base, dir, 'chrome-linux64/chrome'); })();
const HOST = 'przyklad.test'; // fikcyjna domena → 127.0.0.1 (--host-resolver-rules)
const PHOTO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="90"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9bb"/><stop offset="1" stop-color="#577"/></linearGradient></defs><rect width="240" height="90" fill="url(#g)"/></svg>';
const ICON = fs.readFileSync(path.join(ROOT, 'icons', 'icon128.png')).toString('base64');
// v1.4.2 (D-161): logo ion301 z paczki (assets/brand/) — kafelki CWS w barwach marki (D-160).
const LOGO = fs.readFileSync(path.join(ROOT, 'assets', 'brand', 'ion301-logo.svg')).toString('base64');

// ---------- strona demo (PL/EN) ----------
const T = {
  pl: {
    title: 'Buty trekkingowe damskie — Przykładowy Sklep', desc: 'Buty trekkingowe damskie z membraną. Darmowa dostawa od 200 zł.', h1: 'Buty trekkingowe damskie',
    nav: ['Buty', 'Kurtki', 'Plecaki', 'Promocje'], intro: 'Wybierz buty na szlak: lekkie modele na lato i ocieplane na zimę. Każdy model ma opis podeszwy, wagi i membrany.',
    h2a: 'Najpopularniejsze modele', products: [['Trekker Lekki', '349'], ['Trekker Zima', '459'], ['Trekker Szlak', '399']], more: 'Zobacz', h2b: 'Opinie klientów', h2c: 'Jak dobrać rozmiar?',
    size: 'Zmierz stopę wieczorem i dodaj 1 cm zapasu na skarpetę.', footer: ['Regulamin', 'Kontakt', 'Buty'], loading: 'Ładowanie opinii…', reviews: ['Wygodne od pierwszego dnia.', 'Nie przemakają w deszczu.'], promo: 'Promocja tygodnia: −15% na plecaki',
  },
  en: {
    title: 'Women’s hiking boots — Example Store', desc: 'Women’s waterproof hiking boots. Free delivery over $50.', h1: 'Women’s hiking boots',
    nav: ['Boots', 'Jackets', 'Backpacks', 'Deals'], intro: 'Pick boots for the trail: light summer models and insulated winter ones. Each model lists its sole, weight and membrane.',
    h2a: 'Most popular models', products: [['Trekker Light', '89'], ['Trekker Winter', '119'], ['Trekker Trail', '99']], more: 'View', h2b: 'Customer reviews', h2c: 'How to choose the size?',
    size: 'Measure your foot in the evening and add 1 cm for the sock.', footer: ['Terms', 'Contact', 'Boots'], loading: 'Loading reviews…', reviews: ['Comfortable from day one.', 'Stay dry in the rain.'], promo: 'Deal of the week: 15% off backpacks',
  },
};

function demoPage(lang, origin) {
  const t = T[lang];
  const base = origin; // canonical na siebie (pełny adres serwera demo)
  const product = { '@context': 'https://schema.org', '@type': 'Product', name: t.products[0][0], offers: { '@type': 'Offer', price: t.products[0][1], priceCurrency: lang === 'pl' ? 'PLN' : 'USD' } };
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${t.title}</title><meta name="description" content="${t.desc}"><link rel="canonical" href="${base}/buty/trekking/">
<meta property="og:title" content="${t.h1}"><meta property="og:type" content="website">
<script type="application/ld+json">${JSON.stringify(product)}</script>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:0;color:#223}header{background:#2d4a3e;color:#fff;padding:14px 28px;display:flex;gap:22px;align-items:center}header b{font-size:18px;margin-right:auto}header a{color:#dfe}main{padding:18px 28px}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}.card{border:1px solid #ccd;border-radius:8px;padding:10px}.ph{display:block;width:100%;height:90px;border-radius:6px}footer{padding:14px 28px;background:#eef;display:flex;gap:18px}#promo{background:#fff3cd;padding:8px 28px}</style></head>
<body><header><b>${lang === 'pl' ? 'Przykładowy Sklep' : 'Example Store'}</b>${t.nav.map((n, i) => `<a href="/k/${i}">${n}</a>`).join('')}</header>
<div id="promo"></div>
<main><h1>${t.h1}</h1><p>${t.intro}</p>
<h2>${t.h2a}</h2><div class="grid">${t.products.map(([n, p], i) => `<div class="card"><img class="ph" src="/img/p${i}.svg" width="240" height="90" alt="${i === 2 ? '' : n}"><h3>${n}</h3><p>${p} ${lang === 'pl' ? 'zł' : 'USD'}</p><a href="/p/${i}">${t.more}</a> · <a href="/p/${i}?utm_source=home">${n}</a></div>`).join('')}</div>
<h2>${t.h2b}</h2><ul id="reviews"><li>${t.loading}</li></ul>
<h2>${t.h2c}</h2><p>${t.size}</p></main>
<footer>${t.footer.map((f, i) => `<a href="/${['regulamin', 'kontakt', 'k/0'][i]}">${f}</a>`).join('')}<a href="javascript:void(0)">⋯</a></footer>
<script>
document.getElementById('promo').textContent = ${JSON.stringify(t.promo)};
fetch('/api/opinie').then((r) => r.json()).then((d) => { const ul = document.getElementById('reviews'); ul.textContent = ''; for (const x of d.reviews) { const li = document.createElement('li'); li.textContent = x; ul.appendChild(li); } window.__demoDone = true; });
</script></body></html>`;
}

function startServer() {
  let lang = 'pl';
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/api/opinie')) { res.setHeader('content-type', 'application/json'); return setTimeout(() => res.end(JSON.stringify({ reviews: T[lang].reviews })), 120); }
    if (req.url === '/robots.txt') { res.setHeader('content-type', 'text/plain'); return res.end('User-agent: *\nDisallow: /koszyk\n'); }
    if (/\.svg$/.test(req.url)) { res.setHeader('content-type', 'image/svg+xml'); return res.end(PHOTO_SVG); }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(demoPage(lang, `http://${req.headers.host}`));
  }).listen(0, '127.0.0.1');
  server.setLang = (l) => { lang = l; };
  return server;
}

function makeShotCopy() {
  const dir = path.join(path.dirname(path.resolve(EXT)), `${path.basename(EXT)}-cws-shots`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync(EXT, dir, { recursive: true });
  const mf = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  mf.host_permissions = [`http://${HOST}/*`];
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(mf, null, 2));
  return dir;
}

async function compose(ctx, pagePng, panelPng, file) {
  const p = await ctx.newPage();
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.setContent(`<html><body style="margin:0;display:flex;width:1280px;height:800px;overflow:hidden;background:#fff">
<img src="data:image/png;base64,${pagePng.toString('base64')}" style="width:860px;height:800px;display:block">
<div style="width:1px;background:#b9c4c1"></div>
<img src="data:image/png;base64,${panelPng.toString('base64')}" style="width:419px;height:800px;display:block;object-fit:cover;object-position:left top"></body></html>`);
  await p.screenshot({ path: file });
  await p.close();
}

async function shots(ctx, sw, extId, port, lang) {
  const dir = path.join(OUT, 'screenshots', lang);
  fs.mkdirSync(dir, { recursive: true });
  await sw.evaluate((l) => chrome.storage.local.set({ ionseo_privacy_accepted: true, ionseo_settings: { lang: l } }), lang);
  const target = await ctx.newPage();
  await target.setViewportSize({ width: 860, height: 800 });
  await target.goto(`http://${HOST}:${port}/buty/trekking/`);
  await target.waitForFunction(() => window.__demoDone === true, null, { timeout: 8000 }).catch(() => null);
  await target.bringToFront();
  const [tab] = await sw.evaluate(() => chrome.tabs.query({ active: true, lastFocusedWindow: true }));
  const panel = await ctx.newPage();
  await panel.setViewportSize({ width: 420, height: 800 });
  await panel.goto(`chrome-extension://${extId}/popup/popup.html?tabId=${tab.id}`);
  await panel.waitForFunction(() => window.IonPanel && window.IonPanel.state.analysis, null, { timeout: 10000 });
  const snap = async (name, prep) => {
    if (prep) await prep();
    await panel.waitForTimeout(400);
    await target.bringToFront();
    const pagePng = await target.screenshot();
    const panelPng = await panel.screenshot();
    await compose(ctx, pagePng, panelPng, path.join(dir, name));
    console.log(`  ${lang}/${name}`);
  };
  // 1. Przegląd
  await snap('01-przeglad.png', () => panel.evaluate((v) => window.IonPanel.switchView(v), 'overview'));
  // v1.4.3 (D-166): tryb „Dostosuj” Przeglądu — dodatkowy zrzut do README (poza limitem 5 zrzutów CWS).
  if (lang === 'en') {
    await panel.click('#btn-overview-customize');
    await panel.evaluate(() => document.getElementById('overview-customize').scrollIntoView({ block: 'start' }));
    await panel.waitForTimeout(400);
    await target.bringToFront();
    const file = path.join(ROOT, 'docs', 'screenshots', 'overview-customize.png');
    await compose(ctx, await target.screenshot(), await panel.screenshot(), file);
    console.log('  docs/screenshots/overview-customize.png');
    await panel.click('#btn-overview-customize-done');
    await panel.evaluate(() => window.scrollTo(0, 0));
  }
  // 2. SSR vs CSR z nakładką klas na stronie
  await snap('02-ssr-vs-csr.png', async () => {
    await panel.evaluate((v) => window.IonPanel.switchView(v), 'render');
    await panel.click('#btn-ssr-run');
    await panel.waitForFunction(() => window.IonPanel.ssrFor(), null, { timeout: 10000 });
    await panel.click('#btn-ssr-highlight');
    await panel.waitForFunction(() => document.getElementById('btn-ssr-highlight').getAttribute('aria-pressed') === 'true', null, { timeout: 4000 }).catch(() => null);
    await panel.evaluate(() => document.getElementById('btn-ssr-run').closest('.ion-card').scrollIntoView({ block: 'start' }));
  });
  await panel.click('#btn-ssr-highlight');
  // 3. Mapa AJAX — „Przeładuj z nagrywaniem”
  await snap('03-mapa-ajax.png', async () => {
    await panel.evaluate((v) => window.IonPanel.switchView(v), 'network');
    await panel.click('#btn-net-record');
    await target.waitForFunction(() => window.__demoDone === true, null, { timeout: 10000 }).catch(() => null);
    await panel.waitForFunction(() => window.IonPanel.state.net && (window.IonPanel.state.net.mode === 'record' || window.IonPanel.netFor()), null, { timeout: 10000 }).catch(() => null);
    await panel.waitForTimeout(300);
    if (!(await panel.evaluate(() => !!window.IonPanel.netFor()))) await panel.click('#btn-net-stop').catch(() => null);
    await panel.waitForFunction(() => window.IonPanel.netFor() && !window.IonPanel.state.analyzing, null, { timeout: 15000 }).catch(() => null);
    await panel.evaluate(() => document.getElementById('net-summary').closest('.ion-card').scrollIntoView({ block: 'start' }));
  });
  // 4. HAR (v1.8.0, zastępuje „Zasoby”): nagranie przeładowania, ścieżka do LCP i wodospad — w pamięci panelu, bez sieci poza stroną demo.
  await snap('04-har.png', async () => {
    await panel.evaluate((v) => window.IonPanel.switchView(v), 'har');
    await panel.click('#btn-har-record');
    await target.waitForFunction(() => window.__demoDone === true, null, { timeout: 10000 }).catch(() => null);
    await panel.waitForTimeout(1200);
    await panel.waitForFunction(() => !document.getElementById('har-output').classList.contains('ion-hidden'), null, { timeout: 15000 }).catch(() => null);
    await panel.evaluate(() => { const c = document.getElementById('har-lcp'); if (c) window.scrollTo(0, c.closest('.ion-card').getBoundingClientRect().top + window.scrollY - 64); }); // pod przyklejonym paskiem nawigacji
  });
  // 5. Audyt
  await snap('05-audyt.png', async () => {
    await panel.evaluate((v) => window.IonPanel.switchView(v), 'audit');
    await panel.evaluate(() => window.scrollTo(0, 0));
  });
  await panel.close();
  await target.close();
}

async function promo(ctx) {
  const tile = async (w, h, file, big) => {
    const p = await ctx.newPage();
    await p.setViewportSize({ width: w, height: h });
    await p.setContent(`<html><body style="margin:0;width:${w}px;height:${h}px;display:flex;align-items:center;justify-content:center;gap:${big ? 48 : 22}px;background:linear-gradient(135deg,#08351a,#0d4a24 60%,#14602e);border-bottom:${big ? 8 : 5}px solid #3cb538;box-sizing:border-box;font-family:system-ui,sans-serif;color:#fff">
<img src="data:image/png;base64,${ICON}" style="width:${big ? 200 : 104}px;height:${big ? 200 : 104}px">
<div><div style="font-size:${big ? 96 : 46}px;font-weight:800;letter-spacing:-1px">Ion SEO</div>
<div style="font-size:${big ? 36 : 18}px;opacity:.92;max-width:${big ? 760 : 250}px;line-height:1.25">${big ? 'On-page SEO, SSR vs CSR and AJAX map in a side panel · 100% local' : 'SEO side panel · 100% local'}</div>
<div style="display:flex;align-items:center;gap:${big ? 14 : 8}px;margin-top:${big ? 26 : 12}px;font-size:${big ? 26 : 13}px;opacity:.85">by <img src="data:image/svg+xml;base64,${LOGO}" alt="ion301" style="height:${big ? 40 : 20}px;width:auto"></div></div></body></html>`);
    await p.screenshot({ path: path.join(OUT, file) });
    await p.close();
    console.log(`  ${file}`);
  };
  await tile(440, 280, 'promo-small-440x280.png', false);
  await tile(1400, 560, 'promo-marquee-1400x560.png', true);
}

(async () => {
  const server = startServer();
  await new Promise((r) => server.once('listening', r));
  const port = server.address().port;
  const copy = makeShotCopy();
  const userDataDir = fs.mkdtempSync(path.join(path.dirname(copy), 'cws-profile-'));
  const ctx = await chromium.launchPersistentContext(userDataDir, { executablePath: exe, headless: true, args: [`--disable-extensions-except=${copy}`, `--load-extension=${copy}`, `--host-resolver-rules=MAP ${HOST} 127.0.0.1`] });
  try {
    let sw = ctx.serviceWorkers()[0];
    if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
    const extId = new URL(sw.url()).host;
    fs.mkdirSync(OUT, { recursive: true });
    // v1.6.4 (D-249): ION_CWS_ONLY=promo odnawia same kafelki (ikona jest tylko na nich; zrzuty pokazują panel, nie pasek Chrome).
    if (process.env.ION_CWS_ONLY !== 'promo') {
      for (const lang of ['pl', 'en']) {
        server.setLang(lang);
        await shots(ctx, sw, extId, port, lang);
      }
    }
    await promo(ctx);
  } finally {
    await ctx.close();
    server.close();
    fs.rmSync(copy, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
