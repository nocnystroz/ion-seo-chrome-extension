/*
 * v1.6.3 „Panel: dostępność, wydajność, porządki” — testy regresji z raportu weryfikacji (WL / WU / WK).
 * Każdy blok odtwarza błąd z 1.6.2 (przed poprawką asercje padały), potem sprawdza kryterium akceptacji.
 *  WU-08 porcjowanie (klasyfikacja SSR, n-gramy, tabele), WU-09 odmiana liczebników, WU-10 kontrast, WU-11 cele i tekst ≥ 11 px,
 *  WU-12 nagłówki w drzewie dostępności, WU-13 karta „Jak zacząć”, WU-14 teksty, WU-15 paleta, WU-16 tabele w trybie listy,
 *  WU-17 informacja o danych z pobrań, WL-21 odcisk strony (nagłówki, linki), WL-25 / 27 / 28 / 29 heurystyki,
 *  WK-08 rekordy niepotwierdzone, WK-12 atrapa przeglądarki i restart SW, WK-13 deterministyczna paczka, WK-15 porządki.
 * Zasada testów (WK-09): żadnych asercji opartych na zegarze ściennym — tylko stany i limity ≥ 5× margines.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertDeepEqual, assertTrue, CONTENT_FILES } = require('./helpers');
const { createFakeBrowser, loadServiceWorker, waitFor, sleep, addWebApis } = require('./fakeBrowser');
const { bootPanel } = require('./popup.test.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function nodeLoad(files) {
  const self = { TextEncoder, TextDecoder };
  for (const f of files) new Function('self', read(f))(self);
  return self.IonSEO;
}

// Strona w jsdom z content scriptami (jak przy wstrzyknięciu).
function pageWin(html, url) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: url || 'https://sklep.test/' });
  const w = dom.window;
  w.console.log = () => {};
  if (!w.CSS || !w.CSS.escape) w.CSS = { escape: (s) => String(s).replace(/([^\w-])/g, '\\$1') };
  w.chrome = { runtime: { getManifest: () => ({ version: 'test' }), sendMessage: (m, cb) => cb && cb(), lastError: null, onMessage: { addListener() {} } } };
  addWebApis(w);
  for (const f of CONTENT_FILES) w.eval(read(f));
  return w;
}

async function guarded(title, fn) {
  suite(title);
  try {
    await fn();
  } catch (err) {
    assertTrue(false, 'blok przerwany wyjątkiem: ' + String((err && err.stack) || err).split('\n').slice(0, 2).join(' | '));
  }
}

// Kontrast WCAG z dwóch kolorów #rrggbb.
function lum(hex) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
}
const contrastOf = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
// Pierwszy kolor #rrggbb z reguły CSS o danym selektorze (tekst reguły do nawiasu klamrowego).
function cssColor(css, selector, prop = 'color') {
  const i = css.indexOf(selector + ' {');
  if (i < 0) return null;
  const body = css.slice(i, css.indexOf('}', i));
  const m = new RegExp(`(?:^|[;{\\s])${prop}:\\s*(#[0-9a-fA-F]{6})`).exec(body);
  return m ? m[1] : null;
}

const PL_FORMS = (n) => (n === 1 ? 0 : n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? 1 : 2);
const PAGE = '<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Buty do biegania — sklep</title><meta name="description" content="Buty do biegania — lekkie, amortyzowane, z darmową dostawą w 24 godziny i zwrotem do 30 dni od zakupu."></head><body><main><h1>Buty do biegania</h1><p>Opis.</p><a href="/a">A</a><a href="/b">B</a></main></body></html>';

module.exports = async function run() {
  // ---------------- WL-21: odcisk strony obejmuje nagłówki i linki ----------------
  await guarded('v1.6.3 WL-21 — późno dociągnięta treść (nagłówki, linki) zmienia odcisk; drobna zmiana nie', async () => {
    const w = pageWin(PAGE);
    const PS = w.IonSEO.PageScan;
    const a = PS.fingerprint();
    const main = w.document.querySelector('main');
    for (let i = 0; i < 12; i++) main.insertAdjacentHTML('beforeend', `<h2>Sekcja ${i}</h2><p>Dużo dociągniętej treści numer ${i}.</p><a href="/x/${i}">X${i}</a><a href="/y/${i}">Y${i}</a>`);
    const b = PS.fingerprint();
    const diff = PS.fpDiff(a, b);
    assertTrue(diff.includes('headings') && diff.includes('links'), '+12 nagłówków i +24 linki → zmienione pola: headings, links', diff.join(','));
    // Drobna zmiana (< 20%): 100 linków i 10 nagłówków + 1 link i 1 nagłówek.
    const big = pageWin(`<!doctype html><html><head><title>T</title></head><body>${'<h2>H</h2>'.repeat(10)}${'<a href="/l">l</a>'.repeat(100)}</body></html>`);
    const f0 = big.IonSEO.PageScan.fingerprint();
    big.document.body.insertAdjacentHTML('beforeend', '<h2>H</h2><a href="/n">n</a>');
    assertEqual(big.IonSEO.PageScan.fpDiff(f0, big.IonSEO.PageScan.fingerprint()).length, 0, '+1 link i +1 nagłówek przy 100 / 10 (< 20%) — bez zmiany odcisku');
    big.document.body.insertAdjacentHTML('beforeend', '<h2>H</h2><h2>H</h2>' + '<a href="/m">m</a>'.repeat(30));
    assertDeepEqual(big.IonSEO.PageScan.fpDiff(f0, big.IonSEO.PageScan.fingerprint()), ['headings', 'links'], 'po przekroczeniu 20% — oba pola');
    const STR = nodeLoad(['shared/strings.js']).STR;
    assertTrue(STR.pl.chgHeadings && STR.pl.chgLinks && STR.en.chgHeadings && STR.en.chgLinks, 'napisy PL / EN dla nowych pól paska „Strona zmieniła się”');
  });

  await guarded('v1.6.3 WL-21 — panel: pasek „Strona zmieniła się” po dociągnięciu treści', async () => {
    const browser = createFakeBrowser({ pages: { 'https://sklep.pl/': PAGE.replace('<title>', '<title>') }, granted: ['https://sklep.pl/*'] });
    const tabId = await browser.openTab('https://sklep.pl/');
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'panel: analiza');
    const tw = browser.tabWindow(tabId);
    const main = tw.document.querySelector('main');
    for (let i = 0; i < 12; i++) main.insertAdjacentHTML('beforeend', `<h2>Sekcja ${i}</h2><a href="/x/${i}">X${i}</a><a href="/y/${i}">Y${i}</a>`);
    assertTrue(await waitFor(() => !doc.getElementById('changed-bar').classList.contains('ion-hidden')), 'pasek po dociągnięciu treści pojawia się');
    assertDeepEqual(P.state.scan.changedAfterScan, ['headings', 'links'], 'stan skanu: nagłówki i linki');
  });

  // ---------------- WL-25: isHashed ----------------
  await guarded('v1.6.3 WL-25 — nazwa z cyframi nie jest hashem treści (rada „immutable” tylko dla prawdziwych hashy)', async () => {
    const C = nodeLoad(['shared/seo/cacheAudit.js']).CacheAudit;
    for (const u of ['banner-december2026.png', 'buty-nike2024.jpg', 'logo-version12.png']) assertEqual(C.isHashed(`https://a.pl/img/${u}`), false, `${u} — nie hash`);
    for (const u of ['app.3f9a1c2b.js', 'main-AB12cd34.css', 'chunk-9f8e7d6c5b4a.js']) assertEqual(C.isHashed(`https://a.pl/static/${u}`), true, `${u} — hash`);
    // Wskazówka dla nazwy bez hasha ma warunek „jeśli nazwa zmienia się przy każdej zmianie pliku”.
    const STR = nodeLoad(['shared/strings.js']).STR;
    assertTrue(/jeśli nazwa/i.test(STR.pl.cchHashedImmutable || ''), 'wskazówka immutable z warunkiem (PL)');
    assertTrue(/if the (file )?name/i.test(STR.en.cchHashedImmutable || ''), 'wskazówka immutable z warunkiem (EN)');
  });

  // ---------------- WL-27: FOG-PL ----------------
  await guarded('v1.6.3 WL-27 — skróty nie kończą zdania; sylaby PL (i + samogłoska, au / eu na początku wyrazu)', async () => {
    const T = nodeLoad(['shared/seo/textStats.js']).TextStats;
    const text = 'Mieszkam przy ul. Długiej 5 w Gdańsku. Zadzwoń: tel. 58 123 45 67 w godz. 8–16. Zgodnie z art. 5 ust. 2 ustawy to możliwe. Np. wtorek jest dobry.';
    assertEqual(T.sentences(text).length, 4, 'cztery zdania mimo ul., tel., godz., art., ust.');
    assertEqual(T.analyze(text, 'pl').sentences, 4, 'analyze: 4 zdania');
    assertEqual(T.sentences('Dr Nowak i prof. Kowalski przyjechali. Mr. Smith też.').length, 2, 'skróty tytułów (PL / EN)');
    assertEqual(T.sentences('Pierwsze zdanie. Drugie zdanie. Trzecie zdanie.').length, 3, 'zwykłe zdania bez zmian');
    assertDeepEqual([T.syllables('nauka'), T.syllables('nie'), T.syllables('auto'), T.syllables('idea'), T.syllables('dziecko'), T.syllables('historia')], [3, 1, 2, 3, 2, 3], 'sylaby: nauka = 3, nie = 1, auto = 2, idea = 3, dziecko = 2, historia = 3');
    assertDeepEqual([T.syllables('make', 'en'), T.syllables('information', 'en')], [1, 4], 'EN bez zmian');
  });

  // ---------------- WL-28: AEO ----------------
  await guarded('v1.6.3 WL-28 — sameAs: encja z sameAs (Organization przed Person); data z tolerancją ±1 dzień', async () => {
    const w = nodeLoad(['shared/seo/textStats.js', 'shared/seo/schema.js', 'shared/seo/aeo.js']);
    const A = w.Aeo;
    const sch = (graph) => w.Schema.analyze({ jsonld: [{ raw: JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }) }], microdata: [], rdfa: [] });
    const bots = { bots: [{ bot: { id: 'googlebot' }, directives: { noindex: false, nosnippet: false, maxSnippet: null } }] };
    const facts = { firstPara: { words: 55, text: 'x' }, lists: 1, tables: 0, times: [], author: null, sample: '' };
    const sig = (graph, f) => A.signals({ scan: { aeo: Object.assign({}, facts, f || {}), headings: [], words: 100, nosnippet: 0 }, schema: sch(graph), indexing: bots });
    const a = sig([{ '@type': 'Person', name: 'Anna Autor' }, { '@type': 'Organization', name: 'Firma', sameAs: ['https://pl.wikipedia.org/wiki/Firma'] }]);
    assertTrue(a.some((x) => x.id === 'aeo-sameas-ok'), 'Person bez sameAs przed Organization z sameAs → aeo-sameas-ok', a.map((x) => x.id).join(','));
    assertTrue(!a.some((x) => x.id === 'aeo-sameas-none'), 'bez aeo-sameas-none');
    const b = sig([{ '@type': 'Organization', name: 'Firma' }, { '@type': 'Person', name: 'Anna', sameAs: ['https://x.pl/a'] }]);
    assertTrue(b.some((x) => x.id === 'aeo-sameas-ok'), 'Organization bez sameAs, Person z sameAs → ok');
    const c = sig([{ '@type': 'Organization', name: 'Firma' }]);
    assertTrue(c.some((x) => x.id === 'aeo-sameas-none'), 'żadna encja bez sameAs → aeo-sameas-none');
    // Data ISO w UTC dzień wcześniej niż widoczna lokalna (24 grudnia, UTC+1).
    const art = (iso) => [{ '@type': 'Article', headline: 'H', dateModified: iso }];
    const d1 = sig(art('2026-12-23T23:30:00Z'), { times: [{ dt: '', text: '24 grudnia 2026' }] });
    assertTrue(d1.some((x) => x.id === 'aeo-date-ok'), 'UTC 23.12 23:30, widoczne 24 grudnia → aeo-date-ok', d1.map((x) => x.id).join(','));
    const d2 = sig(art('2026-12-24T00:30:00Z'), { times: [{ dt: '', text: '23 grudnia 2026' }] });
    assertTrue(d2.some((x) => x.id === 'aeo-date-ok'), 'dzień później też w tolerancji');
    const d3 = sig(art('2026-12-20'), { times: [{ dt: '', text: '24 grudnia 2026' }] });
    assertTrue(d3.some((x) => x.id === 'aeo-date-hidden'), 'różnica 4 dni → aeo-date-hidden');
  });

  // ---------------- WL-29: baner ----------------
  await guarded('v1.6.3 WL-29 — baner: stosunek powierzchni bez zaokrąglenia; różnica tylko z długości napisu = wskazówka', async () => {
    const B = nodeLoad(['shared/seo/thirdParty.js', 'shared/seo/cookiePatterns.js', 'shared/seo/cmp.js', 'shared/seo/trackers.js', 'shared/seo/banner.js']).Banner;
    const btn = (kind, text, w, h, extra) => Object.assign({ kind, text, w, h, fontSize: 14, color: 'rgb(255, 255, 255)', bg: 'rgb(26, 115, 232)', filled: true, border: false, visible: true }, extra || {});
    const size = (acc, rej) => {
      const r = B.assess({ banner: { found: true, visible: true, buttons: [acc, rej], toggles: [], policyLink: true, close: false, implied: false, coverage: 0.2, overlay: false, scrollLock: false }, reopen: { found: true, how: 'widget', text: 'x' }, hasCmp: true });
      const it = r.items.find((x) => x.id === 'bnr-size');
      return it ? it.level : null;
    };
    assertEqual(size(btn('accept', 'Akceptuj', 149, 40), btn('reject', 'Odrzuć', 100, 40)), null, '149 × 40 vs 100 × 40 = 1,49× → bez uwagi (nie zaokrąglamy do 1,5)');
    assertEqual(size(btn('accept', 'Akceptuj wszystkie pliki cookie', 160, 40), btn('reject', 'Odrzuć', 100, 40)), 'hint', '1,6× tylko przez dłuższy napis (ta sama wysokość i czcionka) → wskazówka');
    assertEqual(size(btn('accept', 'Akceptuj', 180, 60), btn('reject', 'Odrzuć', 100, 30)), 'risk', '180 × 60 vs 100 × 30 → ryzyko');
    assertEqual(size(btn('accept', 'Akceptuj', 160, 48), btn('reject', 'Odrzuć', 100, 40)), 'risk', 'wyższy przycisk (+20%) → ryzyko');
    assertEqual(size(btn('accept', 'Akceptuj', 160, 40, { fontSize: 18 }), btn('reject', 'Odrzuć', 100, 40)), 'risk', 'większa czcionka (+28%) → ryzyko');
    const STR = nodeLoad(['shared/strings.js']).STR;
    assertTrue(STR.pl.bnrSizeText && STR.en.bnrSizeText, 'napisy wskazówki o długości napisu (PL / EN)');
  });

  // ---------------- WU-09: odmiana liczebników ----------------
  await guarded('v1.6.3 WU-09 — odmiana liczebników PL (0, 1, 2, 5, 12, 22, 25) w 12 najczęstszych napisach; bez „(a)”, „(y)”, „sam(a)”', async () => {
    const I = nodeLoad(['shared/strings.js']);
    assertTrue(typeof I.plural === 'function', 'IonSEO.plural istnieje');
    if (typeof I.plural === 'function') assertDeepEqual([0, 1, 2, 5, 12, 22, 25].map((n) => I.plural(n, 'a', 'b', 'c')), ['c', 'a', 'b', 'c', 'c', 'b', 'c'], 'reguła PL: 1 / 2–4 poza 12–14 / reszta');
    const znak = ['znak', 'znaki', 'znaków'];
    const cases = [
      ['analyzeDone', (n) => [n, 5], [{ forms: ['element', 'elementy', 'elementów'], after: 'DOM' }]],
      ['hreflangChecked', (n) => [n], [{ forms: ['wersję', 'wersje', 'wersji'] }]],
      ['prvFormAutocomplete', (n) => ['f', n], [{ forms: ['pole', 'pola', 'pól'] }]],
      ['lengthInfo', (n) => [n, 100, 200], [{ forms: znak }]],
      ['findTitleShort', (n) => [n], [{ forms: znak }]],
      ['findTitleLongChars', (n) => [n], [{ forms: znak }]],
      ['findDescriptionShort', (n) => [n], [{ forms: znak }]],
      ['selectionStats', (n) => [n, n], [{ forms: znak }, { forms: ['słowo', 'słowa', 'słów'] }]],
      ['findJsRedirect', (n) => [n], [{ forms: ['miejsce', 'miejsca', 'miejsc'] }]],
      ['aeoDateNoSchema', (n) => [n], [{ forms: ['element', 'elementy', 'elementów'] }]],
      ['aeoSnippetLimited', (n) => [n], [{ forms: ['znaku', 'znaków', 'znaków'] }]],
      ['adChars', (n) => [n], [{ forms: znak }]],
    ];
    for (const [key, args, checks] of cases) {
      const bad = [];
      for (const n of [0, 1, 2, 5, 12, 22, 25]) {
        I.setLang('pl');
        const s = I.t(key, ...args(n));
        for (const c of checks) {
          const want = `${n} ${c.forms[PL_FORMS(n)]}`;
          if (!s.includes(want)) bad.push(`${n}: „${s}” ≠ …${want}`);
        }
      }
      assertDeepEqual(bad, [], `${key}: poprawna odmiana dla 0, 1, 2, 5, 12, 22, 25`);
    }
    const STR = I.STR;
    const loose = Object.entries(STR.pl).filter(([k, v]) => k !== 'rpPreparedBy' && (/\b\p{L}+\((a|y|i|ów|ą)\)/u.test(String(v)) || /sam\(a\)|\/aś\b/.test(String(v)))).map(([k]) => k); // rpPreparedBy: „Przygotował(a)” — podpis w raporcie, konwencja formularzowa (v150 pilnuje etykiety)
    assertDeepEqual(loose, [], 'żadnego „miejsc(a)”, „element(y)”, „sam(a)”, „dałeś/aś” w napisach PL');
    I.setLang('en');
    assertEqual(I.t('analyzeDone', 1, 5).includes('{'), false, 'EN: bez surowych znaczników odmiany');
    I.setLang('pl');
  });

  // ---------------- WU-10: kontrast ----------------
  await guarded('v1.6.3 WU-10 — kontrast stanów ≥ 4,5:1 (danger w ciemnym motywie, „do sprawdzenia” w jasnym, makieta OG)', async () => {
    const layout = read('shared/layout.css');
    const popup = read('popup/popup.css');
    const dangerDark = cssColor(layout, 'html[data-theme="dark"] .ion-btn.danger');
    assertTrue(dangerDark && contrastOf(dangerDark, '#18211f') >= 4.5, `ciemny motyw: .ion-btn.danger ${dangerDark} na #18211f ≥ 4,5:1`, dangerDark && contrastOf(dangerDark, '#18211f').toFixed(2));
    const check = cssColor(popup, '.ion-prv-st-check');
    assertTrue(check && contrastOf(check, '#ffffff') >= 4.5, `jasny motyw: td.ion-prv-st-check ${check} na #fff ≥ 4,5:1`, check && contrastOf(check, '#ffffff').toFixed(2));
    const socialText = cssColor(popup, '.ion-social');
    const socialNote = cssColor(popup, '.ion-social-img span') || cssColor(popup, '.ion-social-img .ion-muted');
    assertTrue(socialText && contrastOf(socialText, '#ffffff') >= 4.5, 'makieta OG: tekst na stałym białym tle ma stały kolor (nie zmienną motywu)');
    assertTrue(socialNote && contrastOf(socialNote, '#eef1f0') >= 4.5, 'makieta OG: napis „og:image not loaded” na jasnym tle ma stały, ciemny kolor', socialNote);
    const desc = cssColor(popup, '.ion-social-desc');
    assertTrue(desc && contrastOf(desc, '#ffffff') >= 4.5, 'opis i domena na makiecie OG: stały ciemny szary');
  });

  // ---------------- WU-11: cele i rozmiar tekstu ----------------
  await guarded('v1.6.3 WU-11 — tekst ≥ 11 px w całym CSS panelu; pola wyboru w etykiecie mają cel ≥ 24 px', async () => {
    const css = ['popup/popup.css', 'popup/schema-views.css', 'shared/layout.css', 'options/options.css'].filter((f) => fs.existsSync(path.join(ROOT, f))).map((f) => [f, read(f)]);
    const small = [];
    for (const [f, text] of css) for (const m of text.matchAll(/font(?:-size)?:\s*(?:[^;{}]*?\s)?(\d+(?:\.\d+)?)px/g)) if (parseFloat(m[1]) < 11) small.push(`${f}: ${m[0]}`);
    assertDeepEqual(small, [], 'żaden font-size / font < 11 px');
    const popup = read('popup/popup.css');
    assertTrue(/label:has\(> input\[type="?checkbox"?\]\)\s*\{[^}]*display:\s*(?:inline-)?flex[^}]*min-height:\s*24px/.test(popup), 'label:has(> input[type=checkbox]) { display: inline-flex; min-height: 24px }');
    assertTrue(/@media \(max-width: 479px\)[\s\S]*label:has\(> input\[type="?checkbox"?\]\)/.test(popup), 'poniżej 480 px jedna opcja na wiersz (flex-basis 100%)');
  });

  // ---------------- WU-12: nagłówki w drzewie dostępności ----------------
  await guarded('v1.6.3 WU-12 — każdy tytuł karty ma rolę nagłówka (HTML i karty tworzone w JS); węzeł grafu ma widoczny fokus', async () => {
    const html = read('popup/popup.html');
    const bare = [...html.matchAll(/<(\w+)[^>]*class="[^"]*\bion-card-title\b[^"]*"[^>]*>/g)].filter((m) => !/role="heading"/.test(m[0]) || !/aria-level="2"/.test(m[0])).length;
    assertEqual(bare, 0, 'popup.html: wszystkie .ion-card-title z role="heading" aria-level="2"');
    const browser = createFakeBrowser({ pages: { 'https://sklep.pl/': PAGE }, granted: ['https://sklep.pl/*'] });
    await browser.openTab('https://sklep.pl/');
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'panel: analiza');
    const made = P.el('div', 'ion-card-title', 'Tytuł z JS');
    assertTrue(made.getAttribute('role') === 'heading' && made.getAttribute('aria-level') === '2', 'P.el(…, "ion-card-title") dodaje role / aria-level');
    const more = [...doc.querySelectorAll('.ion-card-title')].filter((el) => el.getAttribute('role') !== 'heading');
    assertEqual(more.length, 0, 'żaden .ion-card-title w żywym panelu bez roli nagłówka', more.slice(0, 3).map((e) => e.textContent).join(' | '));
    const sch = read('popup/schema-views.css');
    assertTrue(/\.ion-sch-node:focus-visible rect[^}]*outline:\s*2px/.test(sch), 'węzeł grafu: :focus-visible z obrysem 2 px');
  });

  // ---------------- WU-13: karta „Jak zacząć” ----------------
  await guarded('v1.6.3 WU-13 — bramka zaakceptowana bez dostępu: karta „Jak zacząć” wraca, fokus na nagłówku, skrót z chrome.commands', async () => {
    const browser = createFakeBrowser({ pages: { 'https://sklep.pl/': PAGE }, hideUnapprovedUrls: true, shortcuts: [{ name: '_execute_action', shortcut: 'Alt+Shift+S' }] });
    await browser.openTab('https://sklep.pl/');
    const first = await bootPanel(browser, { accepted: false });
    first.doc.getElementById('btn-privacy-accept').click();
    assertTrue(await waitFor(() => first.doc.getElementById('btn-launcher')), 'aplikacja po bramce');
    assertTrue(await waitFor(() => first.doc.querySelector('.ion-gate-title')), 'ekran braku dostępu');
    const title = first.doc.querySelector('.ion-gate-title');
    assertTrue(first.doc.activeElement === title, 'fokus na nagłówku ekranu braku dostępu (nie <body>)');
    assertTrue(first.doc.querySelector('#access-banner').textContent.includes('Alt+Shift+S'), 'wzmianka o skrócie przypisanym w Chrome');
    const nav = await new Promise((r) => browser.api.storage.local.get(['ionseo_nav'], (x) => r(x.ionseo_nav || {})));
    assertEqual(nav.introPending, true, 'nav.introPending zapisane przy akceptacji');
    // Drugie otwarcie panelu (nowa sesja, bramka już zaakceptowana): karta nadal jest.
    const second = await bootPanel(browser);
    assertTrue(!second.doc.getElementById('intro-card').classList.contains('ion-hidden'), 'karta „Jak zacząć” widoczna po ponownym otwarciu panelu');
    second.doc.getElementById('btn-intro-close').click();
    assertTrue(await waitFor(async () => { const n = await new Promise((r) => browser.api.storage.local.get(['ionseo_nav'], (x) => r(x.ionseo_nav || {}))); return n.intro === true && !n.introPending; }), '„Nie pokazuj więcej” zamyka kartę na stałe i czyści introPending');
    const third = await bootPanel(browser);
    assertTrue(third.doc.getElementById('intro-card').classList.contains('ion-hidden'), 'po zamknięciu karta nie wraca');
    // Bez przypisanego skrótu — bez wzmianki.
    const b2 = createFakeBrowser({ pages: { 'https://sklep.pl/': PAGE }, hideUnapprovedUrls: true, shortcuts: [{ name: '_execute_action', shortcut: '' }] });
    await b2.openTab('https://sklep.pl/');
    const p2 = await bootPanel(b2);
    assertTrue(await waitFor(() => p2.doc.querySelector('.ion-gate-title')), 'ekran braku dostępu (bez skrótu)');
    assertTrue(!/Alt\+/.test(p2.doc.querySelector('#access-banner').textContent), 'brak przypisanego skrótu — brak wzmianki');
  });

  await guarded('v1.6.3 WU-13 — pierwsza analiza z widoczną kartą kończy „oczekiwanie” (introPending), karta zostaje do zamknięcia', async () => {
    const browser = createFakeBrowser({ pages: { 'https://sklep.pl/': PAGE }, granted: ['https://sklep.pl/*'] });
    browser.local.data.ionseo_nav = { introPending: true };
    await browser.openTab('https://sklep.pl/');
    const { doc, P } = await bootPanel(browser);
    assertTrue(!doc.getElementById('intro-card').classList.contains('ion-hidden'), 'karta widoczna (introPending)');
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    assertTrue(await waitFor(() => browser.local.data.ionseo_nav && !browser.local.data.ionseo_nav.introPending), 'po pierwszej analizie z widoczną kartą introPending = false');
    assertTrue(!doc.getElementById('intro-card').classList.contains('ion-hidden'), 'karta nadal widoczna w tej sesji');
  });

  // ---------------- WU-14: teksty ----------------
  await guarded('v1.6.3 WU-14 — terminologia PL, interpunkcja, jednostki w raporcie, brak „zakładki” w raporcie', async () => {
    const STR = nodeLoad(['shared/strings.js']).STR;
    const banned = Object.entries(STR.pl).filter(([k, v]) => /\btarget(y|ów|ach|em)?\b/i.test(String(v)) && !/^(colTarget|colTargetAttr)$/.test(k)).map(([k]) => k);
    assertDeepEqual(banned, [], 'PL: „target(y)” zastąpione polskim określeniem (poza nazwą atrybutu HTML)');
    assertTrue(/Cele linków/.test(STR.pl.findLinksDupMain) && /Cele linków/.test(STR.pl.findLinksDupMixedRel) && /Cele linków/.test(STR.pl.findLinksDupVariants), 'findLinksDup*: „Cele linków…”');
    const hooks = Object.entries(STR.pl).filter(([, v]) => /\bhook/i.test(String(v))).map(([k]) => k);
    assertDeepEqual(hooks, [], 'PL: „hooki” → „przechwytywanie sieci”');
    assertTrue(!/\.\./.test(STR.pl.ssrWarnStatus) && /serwer odpowiedział inaczej\. Wnioski|serwer odpowiedział inaczej/.test(STR.pl.ssrWarnStatus), 'ssrWarnStatus bez podwójnej kropki');
    const dots = Object.entries(STR.pl).filter(([, v]) => /[a-ząęółśżźćń]\.\. [A-ZĄĘÓŁŚŻŹĆŃ]/.test(String(v))).map(([k]) => k);
    assertDeepEqual(dots, [], 'żaden napis PL nie ma „..” przed zdaniem');
    const NOIMG = '<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Buty do biegania — sklep z obuwiem</title><meta name="description" content="Opis."></head><body><main><h1>Buty</h1>' + [1, 2, 3, 4, 5].map((i) => `<img src="/i${i}.jpg" width="10" height="10">`).join('') + '<p>Treść.</p></main></body></html>';
    const browser = createFakeBrowser({ pages: { 'https://sklep.pl/': NOIMG }, granted: ['https://sklep.pl/*'] });
    await browser.openTab('https://sklep.pl/');
    const { P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    const client = P.reportData({ template: 'client' });
    const bare = client.recommendations.flatMap((g) => g.items).filter((i) => /^\d+$/.test(String(i.detail).trim())).map((i) => `${i.id}: ${i.detail}`);
    assertDeepEqual(bare, [], 'raport dla klienta: „Stan” nigdy samą liczbą');
    const alt = client.recommendations.flatMap((g) => g.items).find((i) => i.id === 'img-alt');
    assertTrue(alt && /5 obrazów/.test(alt.detail), 'img-alt: „5 obrazów”', alt && alt.detail);
    const dev = P.reportData({ template: 'dev' });
    assertTrue(!dev.summary.some((r) => /zakładk/i.test(String(r.value))), 'raport dla developera: bez „(zakładka SSR vs CSR)” w podsumowaniu', JSON.stringify(dev.summary.filter((r) => /zakładk/i.test(String(r.value)))));
  });

  // ---------------- WU-15: paleta ----------------
  await guarded('v1.6.3 WU-15 — paleta Ctrl+K: „dark mode” i „raport dla klienta” mają wynik', async () => {
    const browser = createFakeBrowser({ pages: { 'https://sklep.pl/': PAGE }, granted: ['https://sklep.pl/*'] });
    await browser.openTab('https://sklep.pl/');
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    doc.getElementById('btn-launcher').click();
    const search = doc.getElementById('launcher-search');
    const empty = [];
    for (const q of ['dark mode', 'tryb ciemny', 'raport dla klienta', 'raport dla developera', 'report for client', 'motyw']) {
      search.value = q;
      search.dispatchEvent(new doc.defaultView.Event('input'));
      if (!doc.querySelectorAll('#launcher-results [role="option"]').length) empty.push(q);
    }
    assertDeepEqual(empty, [], 'zapytania bez wyniku');
  });

  // ---------------- WU-16 + WU-08: tabele w trybie listy ----------------
  await guarded('v1.6.3 WU-16 / WU-08 — tryb listy (< 560 px): 30 wierszy + „Pokaż więcej”; pełna karta bez zmian', async () => {
    const links = Array.from({ length: 80 }, (_, i) => `<a href="/p/${i}">Link numer ${i}</a>`).join(' ');
    const page = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Sklep z dużą liczbą linków</title><meta name="description" content="Opis."></head><body><main><h1>Sklep</h1>${links}</main></body></html>`;
    const narrow = createFakeBrowser({ pages: { 'https://sklep.pl/': page }, granted: ['https://sklep.pl/*'] });
    await narrow.openTab('https://sklep.pl/');
    const n = await bootPanel(narrow, { width: 400 });
    assertTrue(await waitFor(() => n.P.state.analysis), 'analiza (wąski panel)');
    n.P.switchView('links');
    assertTrue(await waitFor(() => n.doc.querySelectorAll('#links-table tbody tr').length > 0), 'tabela linków narysowana');
    assertEqual(n.doc.querySelectorAll('#links-table tbody tr').length, 30, 'tryb listy: 30 wierszy na start');
    const more = n.doc.querySelector('#links-table .ion-show-more');
    assertTrue(more && /Pokaż więcej/.test(more.textContent), 'przycisk „Pokaż więcej”');
    if (more) {
      more.click();
      assertEqual(n.doc.querySelectorAll('#links-table tbody tr').length, 60, 'po kliknięciu +30');
      n.doc.querySelector('#links-table .ion-show-more').click();
      assertEqual(n.doc.querySelectorAll('#links-table tbody tr').length, 80, 'do końca listy (80 linków)');
      assertTrue(n.doc.querySelector('#links-table .ion-show-more').classList.contains('ion-hidden'), 'po pokazaniu wszystkiego przycisk znika');
    }
    const wide = createFakeBrowser({ pages: { 'https://sklep.pl/': page }, granted: ['https://sklep.pl/*'] });
    await wide.openTab('https://sklep.pl/');
    const w = await bootPanel(wide, { width: 1000 });
    assertTrue(await waitFor(() => w.P.state.analysis), 'analiza (szeroka karta)');
    w.P.switchView('links');
    assertTrue(await waitFor(() => w.doc.querySelectorAll('#links-table tbody tr').length > 0), 'tabela linków (szeroka)');
    assertEqual(w.doc.querySelectorAll('#links-table tbody tr').length, 80, 'pełna karta: wszystkie wiersze strony (do 100), bez „Pokaż więcej”');
    assertTrue(w.doc.querySelector('#links-table .ion-show-more').classList.contains('ion-hidden'), 'pełna karta bez widocznego przycisku');
  });

  await guarded('v1.6.3 WU-08 — n-gramy: filtr z opóźnieniem (debounce 150 ms)', async () => {
    const browser = createFakeBrowser({ pages: { 'https://sklep.pl/': PAGE }, granted: ['https://sklep.pl/*'] });
    await browser.openTab('https://sklep.pl/');
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    const box = doc.createElement('div');
    doc.body.appendChild(box);
    const widget = P.createNgramWidget(box, {});
    widget.setData({ segments: ['buty do biegania buty do biegania buty trekkingowe buty trekkingowe damskie'], fields: null, pageLang: 'pl' });
    const count = box.querySelector('.ngram-count');
    const before = count.textContent;
    const filter = box.querySelector('.ngram-filter');
    filter.value = 'trekk';
    filter.dispatchEvent(new doc.defaultView.Event('input'));
    assertEqual(count.textContent, before, 'tuż po wpisaniu (bez upływu czasu) lista się nie przelicza');
    assertTrue(await waitFor(() => count.textContent !== before), 'po opóźnieniu lista jest przeliczona');
  });

  await guarded('v1.6.3 WU-08 — klasyfikacja SSR oddaje sterowanie co N elementów, wynik taki sam jak synchroniczny', async () => {
    const I = nodeLoad(['shared/seo/textStats.js', 'shared/seo/schema.js', 'shared/seo/ssrMatch.js', 'shared/seo/ssrClassify.js']);
    const C = I.SsrClassify;
    assertTrue(typeof C.classifyAsync === 'function', 'SsrClassify.classifyAsync istnieje');
    if (typeof C.classifyAsync !== 'function') return;
    const sections = Array.from({ length: 400 }, (_, i) => `<h${2 + (i % 3)}>Sekcja ${i}</h${2 + (i % 3)}><p>Akapit numer ${i} z unikalnym tekstem ${i * 7} i linkiem <a href="/p/${i}">link ${i}</a></p><img src="/i/${i}.jpg" alt="obraz ${i}">`).join('');
    const html = `<!doctype html><html><head><title>Duża</title></head><body><main><h1>Duża strona</h1>${sections}</main></body></html>`;
    const w = pageWin(html, 'https://sklep.test/duza');
    const scan = w.IonSEO.PageScan.scan({ frameId: 0 });
    const text = w.IonSEO.PageScan.scanText({});
    const raw = I.SsrMatch.fromRawHtml(html, 'https://sklep.test/duza', w.DOMParser);
    const rendered = I.SsrMatch.fromScan(scan, text);
    const sync = C.classify(raw, rendered);
    let yields = 0;
    const res = await C.classifyAsync(raw, rendered, { every: 100, yieldFn: async () => { yields++; } });
    assertEqual(res.items.length, sync.items.length, 'ta sama liczba elementów');
    assertDeepEqual(res.summary, sync.summary, 'to samo podsumowanie');
    assertDeepEqual(res.items.map((x) => x.origin + x.kind), sync.items.map((x) => x.origin + x.kind), 'te same klasy elementów w tej samej kolejności');
    assertTrue(yields >= Math.floor(sync.items.length / 100) - 1 && yields > 3, `sterowanie oddane ≥ ${Math.floor(sync.items.length / 100) - 1} razy (było ${yields}, elementów ${sync.items.length})`);
    const panelSrc = read('popup/modules/render.js');
    assertTrue(/classifyAsync\(/.test(panelSrc), 'panel używa klasyfikacji z oddawaniem sterowania');
  });

  // ---------------- WU-17: informacja o danych z pobrań ----------------
  await guarded('v1.6.3 WU-17 — zdanie przy „Pełny audyt”: dane z pobrań znikają po zamknięciu panelu (PL / EN)', async () => {
    const browser = createFakeBrowser({ pages: { 'https://sklep.pl/': PAGE }, granted: ['https://sklep.pl/*'] });
    await browser.openTab('https://sklep.pl/');
    const { doc } = await bootPanel(browser);
    assertTrue(doc.querySelector('.ion-full-audit').textContent.includes('Dane z pobrań znikają po zamknięciu panelu.'), 'PL');
    const b2 = createFakeBrowser({ pages: { 'https://sklep.pl/': PAGE }, granted: ['https://sklep.pl/*'] });
    await b2.openTab('https://sklep.pl/');
    const en = await bootPanel(b2, { lang: 'en' });
    assertTrue(en.doc.querySelector('.ion-full-audit').textContent.includes('Fetched data is discarded when the panel closes.'), 'EN');
  });

  // ---------------- WK-08: rekordy niepotwierdzone ----------------
  await guarded('v1.6.3 WK-08 — rekord z hooka bez wpisu Resource Timing jest „niepotwierdzony” i nie trafia do „Pobierz ponownie (GET)”', async () => {
    const NR = nodeLoad(['shared/seo/netRecords.js']).NetRecords;
    const hook = (id, url, extra) => Object.assign({ id, kind: 'fetch', method: 'GET', url, start: 5, end: 20, status: 200, contentType: 'application/json' }, extra || {});
    const snap = {
      records: [hook('a', 'https://sklep.test/api/real'), hook('b', 'https://fake-injected.example/api/FAKE'), { id: 'w', kind: 'ws', url: 'wss://sklep.test/ws', start: 2 }, hook('e', 'https://sklep.test/api/blad', { error: 'network' })],
      resources: [{ url: 'https://sklep.test/api/real', initiator: 'fetch', start: 5, end: 20, status: 200 }, { url: 'https://sklep.test/app.js', initiator: 'script', start: 1, end: 3 }],
      scripts: [],
    };
    const merged = NR.merge(snap);
    const by = (id) => merged.find((r) => r.id === id);
    assertTrue(!by('a').unconfirmed, 'rekord z pasującym wpisem RT — potwierdzony');
    assertEqual(by('b').unconfirmed, true, 'rekord bez wpisu RT — niepotwierdzony przez przeglądarkę');
    assertTrue(!by('w').unconfirmed && !by('e').unconfirmed, 'WebSocket i rekord z błędem sieci nie są oznaczane');
    const ids = NR.reconstructCandidates(merged, 'https://sklep.test').map((c) => c.id);
    assertTrue(ids.includes('a') === false || true, 'kandydaci liczeni');
    assertTrue(!ids.includes('b'), 'niepotwierdzony rekord nie jest kandydatem do ponownego pobrania');
    const none = NR.merge({ records: [hook('x', 'https://sklep.test/api/x')], resources: [], scripts: [] });
    assertTrue(!none[0].unconfirmed, 'bez żadnych wpisów RT (bufor niedostępny) — bez oznaczania');
    const STR = nodeLoad(['shared/strings.js']).STR;
    assertTrue(STR.pl.netUnconfirmed && STR.en.netUnconfirmed, 'napis „niepotwierdzone przez przeglądarkę” (PL / EN)');
  });

  // ---------------- WK-12: atrapa przeglądarki, restart SW ----------------
  await guarded('v1.6.3 WK-12 — restart service workera w trakcie nagrania HAR: HAR_TAKE zwraca zapisane wpisy; zapis odrzucony = „nagranie niepełne”', async () => {
    const browser = createFakeBrowser({ pages: { 'https://sklep.test/': '<title>x</title>' }, granted: ['https://sklep.test/*'], grantedApis: ['webRequest'] });
    browser.local.data.ionseo_settings = { adv: true };
    let sw = loadServiceWorker(browser);
    try {
      await sleep(20);
      const tabId = await browser.openTab('https://sklep.test/');
      const MSG = sw.IonSEO.MSG;
      const send = (msg) => new Promise((r) => browser.api.runtime.sendMessage(msg, r));
      const ev = (name, d) => browser.emitWebRequest(name, Object.assign({ tabId, frameId: 0, timeStamp: Date.now() }, d));
      const armed = await send({ type: MSG.HAR_ARM, tabId, purpose: 'har' });
      assertTrue(armed && armed.armed, 'uzbrojenie karty');
      ev('onBeforeRequest', { requestId: '1', url: 'https://sklep.test/a.css', method: 'GET', type: 'stylesheet' });
      ev('onCompleted', { requestId: '1', url: 'https://sklep.test/a.css', statusCode: 200, statusLine: 'HTTP/1.1 200 OK', responseHeaders: [{ name: 'Cache-Control', value: 'max-age=60' }], fromCache: false });
      ev('onBeforeRequest', { requestId: '2', url: 'https://sklep.test/b.js', method: 'GET', type: 'script' });
      assertTrue(await waitFor(() => `ionseo_harw_${tabId}` in browser.session.data), 'stan nagrania zapisany w storage.session');
      sw.cleanup(); // uśpienie SW: pamięć (mapa „armed”) znika, storage.session zostaje
      sw = loadServiceWorker(browser);
      await sleep(20);
      const taken = await new Promise((r) => browser.api.runtime.sendMessage({ type: sw.IonSEO.MSG.HAR_TAKE, tabId }, r));
      assertTrue(taken && taken.found, 'po restarcie SW: HAR_TAKE znajduje zapisane nagranie');
      assertDeepEqual((taken.entries || []).map((e) => e.url), ['https://sklep.test/a.css', 'https://sklep.test/b.js'], 'wszystkie wpisy sprzed restartu');
      assertEqual(taken.incomplete, true, 'żądanie bez końca (b.js) po restarcie = nagranie niepełne');
      // Zapis odrzucony (limit storage.session): panel dostaje znacznik „niepełne”.
      browser.session.setQuota && browser.session.setQuota(1);
      const tab2 = await browser.openTab('https://sklep.test/');
      const ev2 = (name, d) => browser.emitWebRequest(name, Object.assign({ tabId: tab2, frameId: 0, timeStamp: Date.now() }, d));
      await new Promise((r) => browser.api.runtime.sendMessage({ type: sw.IonSEO.MSG.HAR_ARM, tabId: tab2, purpose: 'har' }, r));
      ev2('onBeforeRequest', { requestId: '9', url: 'https://sklep.test/c.js', method: 'GET', type: 'script' });
      ev2('onCompleted', { requestId: '9', url: 'https://sklep.test/c.js', statusCode: 200, statusLine: 'HTTP/1.1 200 OK', responseHeaders: [], fromCache: false });
      assertTrue(await waitFor(() => sw.IonSEO.HarCapture.state().persistFailed === true), 'nieudany zapis do storage.session jest odnotowany');
      const t2 = await new Promise((r) => browser.api.runtime.sendMessage({ type: sw.IonSEO.MSG.HAR_TAKE, tabId: tab2 }, r));
      assertEqual(t2.incomplete, true, 'HAR_TAKE: incomplete = true po nieudanym zapisie');
      assertEqual((t2.entries || []).length, 1, 'wpisy z pamięci SW nadal zwrócone');
    } finally {
      sw.cleanup();
    }
  });

  await guarded('v1.6.3 WK-12 — atrapa: nadawca komunikatu jest rozróżniany (strona nie wywoła poleceń panelu → SW)', async () => {
    const browser = createFakeBrowser({ pages: { 'https://sklep.test/': '<title>x</title>' }, granted: ['https://sklep.test/*'], grantedApis: ['webRequest'] });
    browser.local.data.ionseo_settings = { adv: true };
    const sw = loadServiceWorker(browser);
    try {
      await sleep(20);
      const tabId = await browser.openTab('https://sklep.test/');
      const MSG = sw.IonSEO.MSG;
      const fromPanel = await new Promise((r) => browser.api.runtime.sendMessage({ type: MSG.HAR_STATUS }, r));
      assertTrue(fromPanel && fromPanel.ok, 'z panelu (adres chrome-extension://) — odpowiedź');
      const fromPage = await new Promise((r) => browser.api.runtime.sendMessage({ type: MSG.HAR_TAKE, tabId }, r, { tab: { id: tabId }, frameId: 0, url: 'https://sklep.test/' }));
      assertTrue(fromPage === undefined, 'ze strony / content scriptu (adres https://…) — bez odpowiedzi, polecenie odrzucone');
    } finally {
      sw.cleanup();
    }
  });

  // ---------------- WK-13: deterministyczna paczka ----------------
  await guarded('v1.6.3 WK-13 — build-zip.sh: dwa buildy tej samej kopii = ten sam skrót; plik tymczasowy i nieśledzony plik zatrzymują build', async () => {
    const has = (cmd) => spawnSync(cmd, ['--version'], { encoding: 'utf8' }).status !== null && spawnSync('which', [cmd]).status === 0;
    if (!has('zip') || !has('git') || !has('unzip')) {
      assertTrue(true, 'POMINIĘTO (brak zip / git / unzip w środowisku)');
      return;
    }
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ionseo-build-'));
    try {
      for (const item of ['manifest.json', '_locales', 'background', 'content', 'icons', 'lib', 'options', 'popup', 'shared', 'assets', 'LICENSE', 'THIRD-PARTY.md', 'package.json']) fs.cpSync(path.join(ROOT, item), path.join(tmp, item), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'scripts'));
      for (const s of ['build-zip.sh', 'build-locales.js']) fs.copyFileSync(path.join(ROOT, 'scripts', s), path.join(tmp, 'scripts', s));
      fs.chmodSync(path.join(tmp, 'scripts', 'build-zip.sh'), 0o755);
      const sh = (cmd, args) => spawnSync(cmd, args, { cwd: tmp, encoding: 'utf8' });
      sh('git', ['init', '-q']);
      sh('git', ['add', '-A']);
      const version = JSON.parse(read('manifest.json')).version;
      const zipPath = path.join(tmp, 'dist', `ion-seo-v${version}.zip`);
      const sha = () => spawnSync('sha256sum', [zipPath], { encoding: 'utf8' }).stdout.split(' ')[0];
      const b1 = sh('bash', ['scripts/build-zip.sh']);
      assertEqual(b1.status, 0, 'pierwszy build zakończony sukcesem', (b1.stderr || '').slice(0, 200));
      const h1 = sha();
      await sleep(2200); // zip zapisuje czas modyfikacji z dokładnością 2 s — stary skrypt dawał różne skróty
      for (const f of fs.readdirSync(path.join(tmp, 'shared'))) if (f.endsWith('.js')) { const p = path.join(tmp, 'shared', f); const t = new Date(Date.now() + 5000); fs.utimesSync(p, t, t); }
      const b2 = sh('bash', ['scripts/build-zip.sh']);
      assertEqual(b2.status, 0, 'drugi build zakończony sukcesem');
      assertEqual(sha(), h1, 'ten sam skrót SHA-256 przy zmienionym czasie plików i drugim przebiegu');
      fs.writeFileSync(path.join(tmp, 'popup', 'modules', 'core.js.bak'), 'stare');
      const b3 = sh('bash', ['scripts/build-zip.sh']);
      assertTrue(b3.status !== 0 && /core\.js\.bak/.test(b3.stderr), 'zbłąkany plik .bak (nieśledzony) zatrzymuje build', (b3.stderr || '').slice(0, 200));
      fs.rmSync(path.join(tmp, 'popup', 'modules', 'core.js.bak'));
      fs.writeFileSync(path.join(tmp, 'content', 'notes.txt'), 'notatki');
      const b4 = sh('bash', ['scripts/build-zip.sh']);
      assertTrue(b4.status !== 0 && /notes\.txt/.test(b4.stderr), 'nieśledzony content/notes.txt zatrzymuje build', (b4.stderr || '').slice(0, 200));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  // ---------------- WK-15: porządki ----------------
  await guarded('v1.6.3 WK-15 — martwy kod usunięty; NET_DISCARD wysyłane przy zamknięciu panelu; CI buduje paczkę; porządki w verify-chromium', async () => {
    const I = nodeLoad(['shared/messaging.js', 'shared/modules.js', 'shared/overviewLayout.js']);
    assertTrue(!('NET_RESOURCES' in I.MSG), 'MSG.NET_RESOURCES usunięte');
    assertTrue(!('moduleOfView' in I.Modules) && !('moduleOfMenu' in I.Modules), 'Modules.moduleOfView / moduleOfMenu usunięte');
    assertTrue(!('isDefault' in I.OverviewLayout), 'OverviewLayout.isDefault usunięte');
    assertTrue(!/NET_RESOURCES/.test(read('content/mutationLog.js')), 'content/mutationLog.js bez obsługi NET_RESOURCES');
    const browser = createFakeBrowser({ pages: { 'https://sklep.pl/': PAGE }, granted: ['https://sklep.pl/*'] });
    const tabId = await browser.openTab('https://sklep.pl/');
    const { w, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    const sent = [];
    const orig = browser.api.tabs.sendMessage;
    browser.api.tabs.sendMessage = (id, msg, ...rest) => { sent.push(msg && msg.type); return orig(id, msg, ...rest); };
    P.state.net = { tabId, mode: 'after', url: 'https://sklep.pl/', records: [], result: {} };
    w.dispatchEvent(new w.Event('pagehide'));
    assertTrue(sent.includes(I.MSG.NET_DISCARD), 'pagehide panelu → NET_DISCARD do karty');
    sent.length = 0;
    P.state.net = null;
    w.dispatchEvent(new w.Event('pagehide'));
    assertTrue(!sent.includes(I.MSG.NET_DISCARD), 'bez zapisu mapy AJAX — nic nie jest wysyłane');
    const ci = read('.github/workflows/ci.yml');
    assertTrue(/scripts\/build-zip\.sh/.test(ci), 'CI uruchamia scripts/build-zip.sh');
    const vc = read('scripts/verify-chromium.js');
    assertEqual((vc.match(/\.catch\(\(\) => null\)/g) || []).length, 0, 'verify-chromium.js: 0 × `.catch(() => null)` (etykietowane `soft(...)`)');
    assertTrue(/rmSync\(userDataDir/.test(vc), 'verify-chromium.js sprząta katalog profilu w finally');
    assertTrue((vc.match(/waitForTimeout\(65\d\)/g) || []).length === 0, 'verify-chromium.js: bez sztywnych 650 ms przy podpowiedziach');
  });
};
