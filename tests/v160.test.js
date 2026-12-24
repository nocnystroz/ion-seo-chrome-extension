/*
 * v1.6.0 „AEO i hreflang” — testy:
 *  F-09  hreflang / i18n: <html lang> vs kod hreflang strony, Content-Language, og:locale, heurystyka
 *        języka treści (shared/seo/langDetect.js), hreflang w mapie witryny (xhtml:link) tylko przy
 *        wpisie analizowanego adresu, macierz zwrotności N × N tylko z wersji wymienionych na stronie,
 *        lista żądań „Sprawdź linki zwrotne” przed kliknięciem;
 *  F-06  AEO: sygnały cytowalności i ekstrahowalności (shared/seo/aeo.js) — źródło przy każdym, bez
 *        wyniku liczbowego i bez wpływu na audyt; llms.txt informacyjnie; trzy decyzje wobec botów AI;
 *  U-12  jedna tabela botów (karta robots.txt, grupy: wyszukiwarki / wyszukiwanie AI / na żądanie /
 *        trenowanie), karta GEO bez drugiej tabeli;
 *  F-05  rozbicie LCP (suma ±5 ms), wskazówki dla elementu LCP (lazy, fetchpriority, tło CSS, preload),
 *        INP z licznikiem interakcji, ocena „w tej sesji”;
 *  D-173 → D-204: oficjalna dokumentacja przy regułach w raporcie dla developera (lista z datą);
 *  D-203 przegląd zalecanych pól Google (Product, Merchant listing, Event, VideoObject, Review);
 *  U-03  wiersze dwuliniowe (P.listTable); U-11 skoki do sekcji > 6 w jednym wierszu;
 *  U-17  zestaw narzędzi w „Jak zacząć” (domyślnie wszystkie) i „Pokaż wszystkie narzędzia” w menu.
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertDeepEqual, assertTrue } = require('./helpers');
const { createFakeBrowser, waitFor, sleep } = require('./fakeBrowser');
const { bootPanel } = require('./popup.test.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const visible = (el) => !!el && !el.closest('.ion-hidden') && !el.hidden;

const PL_TEXT = 'Buty do biegania to podstawa każdego treningu. W naszym sklepie znajdziesz modele, które są lekkie i wygodne, a także takie, które sprawdzą się na długich dystansach. Każdy but jest testowany przez biegaczy, więc możesz mieć pewność, że wybierasz dobrze. Jeśli nie wiesz, jaki rozmiar wybrać, skorzystaj z tabeli rozmiarów, która jest dostępna przy każdym produkcie. Dostawa jest darmowa, a zwrot możliwy do 30 dni od zakupu.';
const EN_TEXT = 'Running shoes are the foundation of every training plan. In our store you will find models that are light and comfortable, and also those that work well on long distances. Every shoe is tested by runners, so you can be sure that you are making a good choice. If you are not sure which size to choose, use the size chart that is available on each product page. Delivery is free and you can return the shoes within 30 days of purchase.';
const DE_TEXT = 'Laufschuhe sind die Grundlage für jedes Training. In unserem Shop findest du Modelle, die leicht und bequem sind, und auch solche, die sich auf langen Strecken bewähren. Jeder Schuh wird von Läufern getestet, und du kannst sicher sein, dass du eine gute Wahl triffst. Wenn du nicht weißt, welche Größe du wählen sollst, nutze die Größentabelle, die bei jedem Produkt zu finden ist. Die Lieferung ist kostenlos und die Rückgabe ist innerhalb von 30 Tagen nach dem Kauf möglich.';

const URL1 = 'https://sklep.pl/en/shoes';
const PAGE1 = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Buty do biegania — sklep</title>
<meta name="description" content="Buty do biegania — lekkie, amortyzowane, z darmową dostawą w 24 godziny i zwrotem do 30 dni od zakupu.">
<meta property="og:locale" content="pl_PL"><meta name="robots" content="max-snippet:120">
<link rel="canonical" href="https://sklep.pl/en/shoes">
<link rel="alternate" hreflang="pl" href="https://sklep.pl/buty">
<link rel="alternate" hreflang="en" href="https://sklep.pl/en/shoes">
<link rel="alternate" hreflang="de" href="https://sklep.de/schuhe">
<link rel="alternate" hreflang="x-default" href="https://sklep.pl/buty">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Sklep Biegowy","url":"https://sklep.pl/"},{"@type":"Article","headline":"Buty do biegania","datePublished":"2026-11-03","dateModified":"2026-12-01","author":{"@type":"Person","name":"Anna Kowalska"}}]}</script></head>
<body><header><nav><a href="/">Start</a> <a href="/kontakt">Kontakt</a></nav></header>
<main><h1>Buty do biegania</h1><p>${PL_TEXT}</p><h2>Jak dobrać rozmiar?</h2><p>${PL_TEXT}</p><h2>Parametry</h2>
<ul><li>Waga 240 g</li><li>Drop 8 mm</li></ul><p>Autor: <span class="author">Anna Kowalska</span>, aktualizacja: <time datetime="2026-12-01">1 grudnia 2026</time></p>
<p data-nosnippet>Cena tylko dla zalogowanych.</p></main></body></html>`;
const PAGE_PL = `<!doctype html><html lang="pl"><head><title>Buty</title><link rel="alternate" hreflang="pl" href="https://sklep.pl/buty"><link rel="alternate" hreflang="en" href="https://sklep.pl/en/shoes"><link rel="alternate" hreflang="de" href="https://sklep.de/schuhe"></head><body><h1>Buty</h1></body></html>`;
const PAGE_DE = `<!doctype html><html lang="fr"><head><title>Schuhe</title><link rel="alternate" hreflang="de" href="https://sklep.de/schuhe"></head><body><h1>Schuhe</h1></body></html>`;
const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
<url><loc>https://sklep.pl/buty</loc><xhtml:link rel="alternate" hreflang="pl" href="https://sklep.pl/buty"/><xhtml:link rel="alternate" hreflang="en" href="https://sklep.pl/en/shoes"/></url>
<url><loc>https://sklep.pl/en/shoes</loc><lastmod>2026-12-01</lastmod><xhtml:link rel="alternate" hreflang="pl" href="https://sklep.pl/buty"/><xhtml:link rel="alternate" hreflang="en" href="https://sklep.pl/en/shoes"/></url></urlset>`;
const ROBOTS = 'User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\n\nUser-agent: ChatGPT-User\nDisallow: /\n\nSitemap: https://sklep.pl/sitemap.xml';

function sandbox(files) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only' });
  for (const f of files) dom.window.eval(read(f));
  return dom.window;
}

module.exports = async function run() {
  // ---------------- F-09: heurystyka języka ----------------
  suite('v1.6.0 F-09 — heurystyka języka treści (słowa funkcyjne)');
  {
    const w = sandbox(['shared/seo/langDetect.js']);
    const LD = w.IonSEO.LangDetect;
    assertEqual(LD.detect(PL_TEXT).lang, 'pl', 'tekst polski → pl');
    assertEqual(LD.detect(EN_TEXT).lang, 'en', 'tekst angielski → en');
    assertEqual(LD.detect(DE_TEXT).lang, 'de', 'tekst niemiecki → de');
    assertEqual(LD.detect('Buty do biegania, lekkie i wygodne.'), null, 'krótki tekst (< 50 słów) → brak wniosku');
    assertEqual(LD.detect('Lorem ipsum dolor sit amet consectetur adipiscing elit sed eiusmod tempor incididunt labore dolore magna aliqua enim minim veniam quis nostrud exercitation ullamco laboris nisi aliquip commodo consequat duis aute irure reprehenderit voluptate velit esse cillum fugiat nulla pariatur excepteur sint occaecat cupidatat proident sunt culpa officia deserunt mollit anim laborum curabitur pretium tincidunt lacus nulla gravida orci'), null, 'język spoza listy → brak wniosku');
    assertEqual(LD.detect(`${PL_TEXT} ${EN_TEXT}`), null, 'treść mieszana PL + EN → brak wniosku (margines 2,5×)');
    assertDeepEqual([LD.primary('en-GB'), LD.primary('pl_PL'), LD.primary('x-default'), LD.primary('')], ['en', 'pl', null, null], 'primary(): główny podtag kodu (x-default → brak języka)');
  }

  // ---------------- F-09: i18n, mapa witryny, macierz ----------------
  suite('v1.6.0 F-09 — spójność deklaracji języka, mapa witryny, macierz zwrotności');
  {
    const w = sandbox(['shared/seo/textStats.js', 'shared/seo/meta.js', 'shared/seo/httpHeaders.js', 'shared/seo/rawDoc.js', 'shared/seo/urlStatus.js', 'shared/seo/langDetect.js', 'shared/seo/hreflang.js', 'shared/seo/sitemap.js']);
    const H = w.IonSEO.Hreflang;
    const i = H.i18n({ pageLang: 'en', contentLanguage: 'de-DE', ogLocale: 'pl_PL', selfCode: 'pl', sample: PL_TEXT });
    const ids = i.findings.map((f) => `${f.id}:${f.severity}`);
    assertDeepEqual(ids, ['hreflang-self-lang:warning', 'i18n-content-language:info', 'i18n-og-locale:info', 'i18n-text-lang:info'], 'lang="en" vs hreflang pl (ostrzeżenie), Content-Language, og:locale i treść (wskazówki)');
    assertEqual(i.detected.lang, 'pl', 'wykryty język treści: pl');
    assertDeepEqual(H.i18n({ pageLang: 'pl-PL', contentLanguage: 'pl', ogLocale: 'pl_PL', selfCode: 'pl-PL', sample: PL_TEXT }).findings, [], 'spójne deklaracje → brak uwag');
    assertDeepEqual(H.i18n({ pageLang: null, sample: EN_TEXT }).findings.map((f) => f.id), ['i18n-no-lang'], 'brak <html lang> + rozpoznana treść → wskazówka z językiem');
    assertDeepEqual(H.i18n({ pageLang: 'ja', sample: PL_TEXT }).findings, [], 'język deklarowany spoza listy heurystyki → bez wniosku o treści');
    assertDeepEqual(H.i18n({ pageLang: 'en', selfCode: 'x-default' }).findings, [], 'x-default nie jest porównywany z <html lang>');

    const entries = [{ code: 'pl', abs: 'https://sklep.pl/buty' }, { code: 'en', abs: 'https://sklep.pl/en/shoes' }];
    const same = H.sitemapCompare({ alternates: [{ hreflang: 'en', href: 'https://sklep.pl/en/shoes' }, { hreflang: 'PL', href: 'https://sklep.pl/buty' }], entries });
    assertTrue(same.count === 2 && same.same === true && !same.findings.length, 'mapa witryny = strona (wielkość liter kodu bez znaczenia)');
    assertTrue(H.sitemapCompare({ alternates: [{ hreflang: 'en', href: 'https://SKLEP.pl/en/shoes#top' }, { hreflang: 'pl', href: 'https://sklep.pl/buty' }, { hreflang: '', href: 'https://sklep.pl/x' }], entries }).same === true, 'review: host bez rozróżnienia wielkości liter, bez #, puste kody pominięte');
    const diff = H.sitemapCompare({ alternates: [{ hreflang: 'en', href: 'https://sklep.pl/en/shoes' }], entries });
    assertDeepEqual(diff.findings.map((f) => `${f.id}:${f.severity}`), ['hreflang-sitemap-differs:warning'], 'różne zestawy → ostrzeżenie');
    assertDeepEqual(H.sitemapCompare({ alternates: [{ hreflang: 'en', href: 'https://sklep.pl/en/shoes' }], entries: [] }).findings.map((f) => f.id), ['hreflang-sitemap-only'], 'hreflang tylko w mapie witryny → informacja (metody równoważne)');

    const S = w.IonSEO.Sitemap;
    const parsed = S.parse(SITEMAP, w.DOMParser, { alternatesFor: 'https://sklep.pl/en/shoes' });
    const mine = parsed.entries.find((e) => e.loc === 'https://sklep.pl/en/shoes');
    const other = parsed.entries.find((e) => e.loc === 'https://sklep.pl/buty');
    assertTrue(mine.alternates && mine.alternates.length === 2 && !other.alternates, 'xhtml:link zapamiętane tylko przy wpisie analizowanego adresu (duże mapy bez narzutu)');
    assertTrue(!S.parse(SITEMAP, w.DOMParser).entries.some((e) => e.alternates), 'bez alternatesFor — bez wersji językowych (dotychczasowe wywołania bez zmian)');

    // checkReturn → lista wersji drugiej strony; macierz N × N.
    const res = (html, url) => ({ ok: true, status: 200, finalUrl: url, text: html, headers: {} });
    const rowPl = H.checkReturn({ pageUrl: URL1, canonical: URL1, selfCode: 'en', target: { url: 'https://sklep.pl/buty', code: 'pl' }, res: res(PAGE_PL, 'https://sklep.pl/buty'), DOMParserCtor: w.DOMParser });
    const rowDe = H.checkReturn({ pageUrl: URL1, canonical: URL1, selfCode: 'en', target: { url: 'https://sklep.de/schuhe', code: 'de' }, res: res(PAGE_DE, 'https://sklep.de/schuhe'), DOMParserCtor: w.DOMParser });
    assertTrue(rowPl.verdict === 'ok' && rowPl.theirs.length === 3 && rowPl.htmlLang === 'pl', 'wersja PL: link zwrotny OK, zapamiętana lista jej wersji i lang');
    assertEqual(rowDe.verdict, 'no-return', 'wersja DE: brak linku zwrotnego');
    assertTrue(H.returnFindings([rowPl, rowDe]).some((f) => f.id === 'hreflang-target-lang' && f.severity === 'info' && String(f.params[1]).includes('de → lang="fr"')), 'wersja „de” z <html lang="fr"> → wskazówka');
    const ent = [{ code: 'pl', abs: 'https://sklep.pl/buty' }, { code: 'en', abs: URL1 }, { code: 'de', abs: 'https://sklep.de/schuhe' }, { code: 'x-default', abs: 'https://sklep.pl/buty' }];
    const m = H.matrix({ pageUrl: URL1, canonical: URL1, entries: ent, rows: [rowPl, rowDe] });
    assertDeepEqual(m.versions.map((v) => v.codes.join('+') || 'self'), ['en', 'pl+x-default', 'de'], 'wersje: ta strona + unikalne adresy (x-default złączony z pl)');
    assertDeepEqual(m.cells, [['self-ok', 'yes', 'yes'], ['yes', 'self-ok', 'yes'], ['no', 'no', 'self-ok']], 'macierz: DE nie wskazuje PL ani EN');
    assertDeepEqual(H.matrix({ pageUrl: URL1, canonical: URL1, entries: ent.concat([{ code: 'fr', abs: undefined }]), rows: [rowPl, Object.assign({}, rowDe, { theirs: undefined, verdict: 'redirect' })] }).cells[2], ['unknown', 'unknown', 'unknown'], 'review: wersja z przekierowaniem → „?”, pusty adres pominięty');
    const mUnknown = H.matrix({ pageUrl: URL1, canonical: URL1, entries: ent, rows: [rowPl] });
    assertDeepEqual(mUnknown.cells[2], ['unknown', 'unknown', 'unknown'], 'wersja niepobrana → „?” w całym wierszu');
  }

  // ---------------- F-06: sygnały AEO ----------------
  suite('v1.6.0 F-06 — sygnały cytowalności / ekstrahowalności (wskazówki ze źródłem, bez wyniku)');
  {
    const w = sandbox(['shared/seo/textStats.js', 'shared/seo/schema.js', 'shared/seo/aeo.js']);
    const A = w.IonSEO.Aeo;
    const facts = { firstPara: { words: 55, text: 'x' }, lists: 1, tables: 0, times: [{ dt: '2026-12-01', text: '1 grudnia 2026' }], author: 'Anna Kowalska', sample: 'Autor: Anna Kowalska' };
    const schema = w.IonSEO.Schema.analyze({ jsonld: [{ raw: '{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"S","sameAs":["https://pl.wikipedia.org/wiki/S"]},{"@type":"Article","dateModified":"2026-12-01","author":{"@type":"Person","name":"Anna Kowalska"}}]}' }], microdata: [], rdfa: [] });
    const bots = (directives) => ({ bots: [{ bot: { id: 'googlebot' }, directives }] });
    const base = { noindex: false, nosnippet: false, maxSnippet: null };
    const ok = A.signals({ scan: { aeo: facts, headings: [{ level: 2, text: 'Jak dobrać rozmiar?' }, { level: 2, text: 'Parametry' }], words: 400, nosnippet: 0 }, schema, indexing: bots(base) });
    assertDeepEqual(ok.map((x) => `${x.id}:${x.level}`), ['aeo-snippet-ok:ok', 'aeo-first-para-ok:ok', 'aeo-questions:ok', 'aeo-structure:ok', 'aeo-date-ok:ok', 'aeo-author-ok:ok', 'aeo-sameas-ok:ok'], 'strona z sygnałami: same „jest”');
    assertTrue(ok.every((x) => x.source === 'google' || x.source === 'heuristic') && ok[0].source === 'google' && ok[1].source === 'heuristic', 'każdy sygnał ma źródło (kontrolki fragmentów — Google, reszta — heurystyka)');
    assertTrue(ok.every((x) => !('score' in x) && ['ok', 'hint', 'info'].includes(x.level)), 'bez wyniku liczbowego — tylko poziomy ok / hint / info');
    const ns = A.signals({ scan: { aeo: Object.assign({}, facts, { firstPara: { words: 140 }, lists: 0, times: [], author: null, sample: '' }), headings: [{ level: 2, text: 'Opis' }], words: 900, nosnippet: 3 }, schema, indexing: bots(Object.assign({}, base, { nosnippet: true })) });
    const nsIds = ns.map((x) => `${x.id}:${x.level}`);
    assertTrue(nsIds.includes('aeo-snippet-blocked:hint') && nsIds.includes('aeo-data-nosnippet:info') && nsIds.includes('aeo-first-para-len:hint') && nsIds.includes('aeo-questions-none:info') && nsIds.includes('aeo-structure-none:hint') && nsIds.includes('aeo-date-hidden:hint') && nsIds.includes('aeo-author-hidden:hint'), 'nosnippet, data-nosnippet, długi akapit, brak pytań, list, daty i autora na stronie — wskazówki', nsIds.join(','));
    assertTrue(A.signals({ scan: { aeo: facts, headings: [], words: 10 }, schema, indexing: bots(Object.assign({}, base, { maxSnippet: 0 })) })[0].id === 'aeo-snippet-blocked', 'max-snippet:0 = jak nosnippet');
    assertDeepEqual(A.dateForms('2026-12-01').slice(0, 3), ['2026-12-01', '01.12.2026', '1.12.2026'], 'formy daty widocznej na stronie');
    assertTrue(A.dateVisible('2026-12-01', { times: [], sample: 'Opublikowano 1 grudnia 2026 r.' }) && A.dateVisible('2026-12-01', { times: [], sample: 'Updated December 1, 2026' }) && !A.dateVisible('2026-12-01', { times: [], sample: '2025-12-01' }), 'data słownie PL / EN; inna data — nie');
    const src = read('shared/seo/aeo.js');
    assertTrue(/GOOGLE_AI_DOC = 'https:\/\/developers\.google\.com\/search\/docs\/fundamentals\/gen-ai-controls'/.test(src), 'źródło kontrolek: Google „gen-ai-controls” (strona sprawdzona 2026-12-22)');
    const rules = sandbox(['shared/strings.js', 'shared/seo/auditRules.js']).IonSEO.AuditRules.RULES;
    assertTrue(!rules.some((r) => /llms|aeo/i.test(r.id) || /llms|aeo/i.test(String(r.check))), 'audyt: żadna reguła nie dotyczy llms.txt ani AEO (bez wpływu na wynik)');
  }

  // ---------------- F-05: LCP ----------------
  suite('v1.6.0 F-05 — rozbicie LCP, wskazówki elementu LCP, INP z licznikiem');
  {
    const w = sandbox(['shared/seo/perf.js']);
    const Pf = w.IonSEO.Perf;
    const lcp = { value: 1234, rating: 'good', timeToFirstByte: 300, resourceLoadDelay: 500, resourceLoadDuration: 300, elementRenderDelay: 134, url: 'https://sklep.pl/hero.jpg', target: 'img.hero' };
    const parts = Pf.lcpParts(lcp);
    assertTrue(Math.abs(parts.sum - lcp.value) <= 5 && parts.parts.length === 4, `4 części LCP, suma ${parts.sum} ≈ ${lcp.value} (±5 ms)`);
    assertEqual(Pf.lcpParts({ value: 100 }), null, 'bez atrybucji → brak rozbicia');
    const an = (el, extra) => Pf.analyze({ url: 'https://sklep.pl/', metrics: { LCP: Object.assign({}, lcp, { el }, extra || {}) }, resources: [], lcpId: '0:5', interactions: 0, supported: [] });
    const lazy = an({ tag: 'img', isImg: true, bg: false, loading: 'lazy', fetchPriority: null, preload: false }).findings.map((f) => f.id);
    assertTrue(lazy.includes('perf-lcp-lazy') && lazy.includes('perf-lcp-priority') && lazy.includes('perf-lcp-preload'), 'obraz LCP z loading=lazy, bez fetchpriority i preload (późne odkrycie 40%)', lazy.join(','));
    const lazyF = an({ tag: 'img', isImg: true, bg: false, loading: 'lazy', fetchPriority: null, preload: false }).findings.find((f) => f.id === 'perf-lcp-lazy');
    assertTrue(lazyF.severity === 'warning' && lazyF.elementIds[0] === '0:5', 'lazy na LCP = ostrzeżenie z elementem do podświetlenia');
    const good = an({ tag: 'img', isImg: true, bg: false, loading: null, fetchPriority: 'high', preload: true }).findings.map((f) => f.id);
    assertTrue(!good.some((x) => x.startsWith('perf-lcp-')), 'eager + fetchpriority=high + preload → bez wskazówek');
    const bg = an({ tag: 'div', isImg: false, bg: true, loading: null, fetchPriority: null, preload: false }).findings.map((f) => f.id);
    assertTrue(bg.includes('perf-lcp-css-bg') && bg.includes('perf-lcp-preload') && !bg.includes('perf-lcp-lazy'), 'obraz LCP z tła CSS → wskazówka + preload');
    const noInp = an(null).findings.find((f) => f.id === 'perf-no-inp');
    assertDeepEqual(noInp.params, [0], 'INP: licznik interakcji w komunikacie');
    const cwv = read('content/cwv.js');
    assertTrue(/type: 'event', buffered: true, durationThreshold: 16/.test(cwv) && /interactionId/.test(cwv) && !/\bfetch\(|XMLHttpRequest/.test(cwv), 'cwv.js: licznik interakcji z Event Timing, bez żądań');
  }

  // ---------------- D-204: dokumentacja reguł ----------------
  suite('v1.6.0 D-204 — oficjalna dokumentacja przy regułach (lista z datą)');
  {
    const w = sandbox(['shared/strings.js', 'shared/seo/auditRules.js', 'shared/seo/ruleDocs.js']);
    const RD = w.IonSEO.RuleDocs;
    const ids = new Set(w.IonSEO.AuditRules.RULES.map((r) => r.id));
    const unknown = Object.keys(RD.DOCS).filter((k) => !ids.has(k));
    assertDeepEqual(unknown, [], 'każdy wpis listy to istniejąca reguła audytu');
    const urls = [...new Set(Object.values(RD.DOCS).flat())];
    const hosts = new Set(['developers.google.com', 'web.dev', 'developer.chrome.com', 'developer.mozilla.org', 'www.w3.org', 'ogp.me']);
    assertTrue(urls.length >= 30 && urls.every((u) => /^https:\/\//.test(u) && hosts.has(new w.URL(u).hostname)), `${urls.length} adresów — tylko https i oficjalne serwisy`);
    assertTrue(Object.keys(RD.DOCS).length >= 65, `reguł z dokumentacją: ${Object.keys(RD.DOCS).length} z ${ids.size}`);
    assertTrue(!urls.some((u) => /appearance\/ai-features|http-network-errors|developer\.x\.com|lighthouse\/accessibility/.test(u)), 'bez adresów, które przekierowują lub zniknęły (sprawdzone 2026-12-22)');
    assertTrue(RD.REVIEWED === '2026-12-24' && !RD.isStale(Date.parse('2027-08-01')) && RD.isStale(Date.parse('2027-09-22')), 'data przeglądu i ostrzeżenie po 9 miesiącach');
    assertDeepEqual([RD.forRule('nie-ma'), RD.label('https://developers.google.com/search/docs/appearance/title-link')], [[], 'developers.google.com › title-link'], 'forRule / label');
  }

  // ---------------- D-203: pola Google ----------------
  suite('v1.6.0 D-203 — przegląd zalecanych pól reguł Google (2026-12-22)');
  {
    const w = sandbox(['shared/seo/schema.js', 'shared/seo/richResults.js']);
    const R = w.IonSEO.RichResults;
    const S = w.IonSEO.Schema;
    const val = (obj) => R.validate(S.analyze({ jsonld: [{ raw: JSON.stringify(Object.assign({ '@context': 'https://schema.org' }, obj)) }], microdata: [], rdfa: [] }));
    const issues = (obj, family) => {
      const r = val(obj);
      return r.nodes.filter((n) => !family || n.family === family || n.rule === family).flatMap((n) => n.issues.map((i) => `${i.severity}:${i.code}:${i.prop}`));
    };
    assertTrue(R.RULES_VERSION >= 4, 'wersja reguł ≥ 4 (v1.6.2: 5, v162.test.js)');
    const ev = issues({ '@type': 'Event', name: 'Webinar', startDate: '2026-12-30T10:00', location: { '@type': 'VirtualLocation', url: 'https://x.pl/live' } });
    assertTrue(ev.includes('error:required:location.address') && !ev.some((x) => x.includes('eventAttendanceMode')), 'Event: wydarzenie online (VirtualLocation) bez adresu → błąd; eventAttendanceMode nie jest już zalecane', ev.join(' | '));
    const prod = val({ '@type': 'Product', name: 'But', offers: { '@type': 'Offer', price: '199', priceCurrency: 'PLN' } });
    const snippet = prod.nodes.flatMap((n) => n.issues).map((i) => `${i.code}:${i.prop}`);
    const snipOffer = R.TYPES.Product.nested.offers.recommended;
    assertTrue(snippet.includes('recommended:offers.priceValidUntil') && snipOffer.includes('priceValidUntil') && !snipOffer.includes('url') && R.MERCHANT.nested.offers.recommended.includes('url') && snippet.includes('recommended:aggregateRating') && snippet.includes('recommended:review'), 'Product snippet: Offer + priceValidUntil, bez url (url zostaje w Merchant listing); zalecane aggregateRating / review', snippet.join(' | '));
    assertTrue(snippet.includes('recommended:brand') || prod.nodes.some((n) => n.issues.some((i) => i.prop === 'brand')), 'brand zostaje zalecane w profilu Merchant listing');
    const vid = issues({ '@type': 'VideoObject', name: 'Film', thumbnailUrl: 'https://x.pl/t.jpg', uploadDate: '2026-12-01' });
    assertTrue(vid.includes('warning:recommended:creator|author'), 'VideoObject: creator | author zalecane (od 2026-09-24)');
    const ship = val({ '@type': 'Product', name: 'But', image: 'https://x.pl/a.jpg', offers: { '@type': 'Offer', price: '199', priceCurrency: 'PLN', shippingDetails: { '@type': 'OfferShippingDetails' }, hasMerchantReturnPolicy: { '@type': 'MerchantReturnPolicy' } } });
    const shipIssues = ship.nodes.flatMap((n) => n.issues).map((i) => `${i.severity}:${i.code}:${i.prop}`);
    assertTrue(shipIssues.includes('warning:recommended:offers.shippingDetails.shippingRate') && shipIssues.includes('warning:recommended:offers.hasMerchantReturnPolicy.returnPolicyCategory') && !shipIssues.some((x) => x.startsWith('error:') && x.includes('shippingDetails')), 'Merchant listing: puste shippingDetails / zwroty → ostrzeżenia (nie błąd wyniku)', shipIssues.join(' | '));
  }

  // ---------------- panel ----------------
  suite('v1.6.0 — panel: Indeksacja (hreflang, języki, jedna tabela botów, GEO), raport, układ');
  const pages = {
    [URL1]: PAGE1,
    'https://sklep.pl/robots.txt': ROBOTS,
    'https://sklep.pl/llms.txt': { body: '# Sklep\n> Opis\n- [Buty](https://sklep.pl/buty)', headers: { 'content-type': 'text/plain' } },
    'https://sklep.pl/sitemap.xml': { body: SITEMAP, headers: { 'content-type': 'application/xml' } },
    'https://sklep.pl/buty': PAGE_PL,
    'https://sklep.de/schuhe': PAGE_DE,
  };
  const browser = createFakeBrowser({ pages, granted: ['https://sklep.pl/*'] });
  const tabId = await browser.openTab(URL1);
  const { w, doc, P } = await bootPanel(browser);
  assertTrue(await waitFor(() => P.state.analysis), 'analiza');
  const a0 = P.state.analysis;
  assertTrue(a0.scan.aeo && a0.scan.aeo.firstPara && a0.scan.aeo.lists === 1 && a0.scan.aeo.sample.length > 100 && a0.scan.aeo.times.length === 1 && a0.scan.aeo.author === 'Anna Kowalska', 'PageScan: fakty AEO (akapit pod H1, lista, <time>, autor, próbka treści)');
  assertTrue(!a0.hreflang.findings.some((f) => f.id === 'hreflang-self-lang') && a0.i18n.findings.some((f) => f.id === 'i18n-text-lang') && a0.i18n.findings.some((f) => f.id === 'i18n-og-locale'), 'analiza: lang i hreflang „en” zgodne; treść po polsku i og:locale pl_PL → wskazówki');
  P.switchView('indexing');
  const geoSignals = doc.getElementById('idx-geo-signals');
  assertTrue(geoSignals.querySelectorAll('li[data-aeo]').length >= 6 && geoSignals.textContent.includes('Heurystyka redakcyjna') && geoSignals.textContent.includes('dokumentacja Google'), 'GEO: sygnały AEO bez „Sprawdź HTTP” (z DOM), ze źródłem przy każdym');
  assertTrue(geoSignals.querySelector('[data-aeo="aeo-snippet-limited"]') && geoSignals.querySelector('[data-aeo="aeo-data-nosnippet"]'), 'GEO: max-snippet:120 i data-nosnippet widoczne w karcie');
  assertTrue(!/\b\d{1,3}\s*\/\s*100\b|ocena AEO:/i.test(geoSignals.textContent), 'GEO: bez oceny 0–100');
  const link = geoSignals.querySelector('a[href]');
  assertTrue(link && link.target === '_blank' && link.rel === 'noopener noreferrer' && /gen-ai-controls/.test(link.href), 'GEO: link do dokumentacji Google w nowej karcie, noreferrer');
  assertTrue(visible(doc.getElementById('hreflang-requests')) && doc.getElementById('hreflang-requests-list').children.length === 2 && doc.getElementById('hreflang-requests-summary').textContent.includes('inne domeny: 1'), 'Hreflang: lista żądań przed kliknięciem (2 adresy, 1 inna domena)');
  const fetchBefore = browser.fetchLog.length;
  assertTrue(doc.getElementById('idx-i18n').textContent.includes('polski') && doc.getElementById('idx-i18n').textContent.includes('pl_PL'), 'karta „Język strony”: og:locale i wykryty język treści');
  assertTrue(doc.querySelector('#idx-hreflang .ion-table-list') && doc.querySelectorAll('#idx-hreflang tbody tr').length === 4, 'Hreflang: tabela dwuliniowa (4 wpisy)');
  assertEqual(browser.fetchLog.length, fetchBefore, 'samo wyświetlenie karty — zero żądań');

  // HTTP → robots.txt: jedna tabela botów w karcie robots.txt, w GEO bez tabeli.
  doc.getElementById('btn-idx-check').click();
  assertTrue(await waitFor(() => P.httpFor(P.state.scan) && doc.querySelector('#idx-robots .ion-bot-sec')), 'Sprawdź HTTP → robots.txt');
  const secs = [...doc.querySelectorAll('#idx-robots .ion-bot-sec')].map((x) => x.dataset.sec);
  assertDeepEqual(secs, ['search', 'ai-search', 'ai-user', 'ai-training'], 'U-12: grupy botów w jednej karcie (wyszukiwarki, wyszukiwanie AI, na żądanie, trenowanie)');
  const robotsRows = [...doc.querySelectorAll('#idx-robots tbody tr')].map((r) => r.textContent);
  assertTrue(robotsRows.some((r) => r.startsWith('GPTBot') && r.includes('zablokowany')) && robotsRows.some((r) => r.startsWith('ChatGPT-User') && r.includes('robots.txt może nie być stosowany')), 'GPTBot i ChatGPT-User zablokowane — wiersze wyjątków z uwagą dostawcy');
  assertTrue(doc.querySelectorAll('#idx-geo table').length === 0 && doc.querySelectorAll('#idx-geo .ion-geo-decisions li').length === 3, 'GEO: bez drugiej tabeli botów — trzy decyzje właściciela strony');
  const dec = doc.querySelector('#idx-geo .ion-geo-decisions').textContent;
  assertTrue(dec.includes('zablokowane: GPTBot') && dec.includes('zablokowane: ChatGPT-User') && dec.includes('Search Console'), 'decyzje: nazwy zablokowanych botów i uwaga o Google-Extended / Search Console');
  assertTrue(doc.getElementById('idx-geo').textContent.includes('Google Search ignoruje pliki llms.txt') && doc.getElementById('idx-geo').textContent.includes('Sklep'), 'llms.txt — wykryty, tylko informacyjnie');

  // Mapa witryny z xhtml:link → karta Hreflang.
  doc.getElementById('btn-sitemap-check').click();
  assertTrue(await waitFor(() => P.state.analysis.hreflang.sitemap), 'Sprawdź sitemapę → hreflang z mapy witryny w analizie');
  assertTrue(P.state.analysis.hreflang.sitemap.count === 2 && P.state.analysis.hreflang.findings.some((f) => f.id === 'hreflang-sitemap-differs'), 'mapa: 2 wersje, strona 4 → ostrzeżenie o różnicy');
  assertTrue(doc.getElementById('idx-sitemap').textContent.includes('xhtml:link'), 'karta sitemap: liczba wersji językowych wpisu');

  // Linki zwrotne: inna domena bez zgody → zero żądań; po zgodzie macierz.
  doc.getElementById('btn-hreflang-check').click();
  assertTrue(await waitFor(() => P.hreflangReturnFor(P.state.scan)), 'Sprawdź linki zwrotne');
  assertTrue(!browser.fetchLog.some((f) => f.url.includes('sklep.de')), 'sklep.de bez zgody — zero żądań');
  assertTrue(visible(doc.getElementById('hreflang-permission')), 'baner zgody dla sklep.de');
  doc.getElementById('btn-hreflang-allow').click();
  assertTrue(await waitFor(() => { const r = P.hreflangReturnFor(P.state.scan); return r && r.rows.every((x) => x.verdict !== 'blocked'); }), 'po zgodzie — sprawdzone wszystkie wersje');
  const mx = doc.querySelector('#idx-hreflang-matrix table.ion-hl-matrix');
  assertTrue(mx && mx.querySelectorAll('tr').length === 4 && mx.querySelectorAll('td.m-no').length >= 2, 'macierz zwrotności 3 × 3 z brakami (DE nie wskazuje PL ani EN)');
  assertTrue([...mx.querySelectorAll('td')].every((td) => td.getAttribute('aria-label')), 'komórki macierzy z opisem dla czytnika (nie tylko symbol i kolor)');

  // Raport dla developera: dokumentacja przy regułach; dla klienta — bez.
  P.switchView('report');
  doc.getElementById('report-template').value = 'dev';
  doc.getElementById('report-template').dispatchEvent(new w.Event('change'));
  const dev = P.reportData();
  const devItems = dev.recommendations.flatMap((g) => g.items);
  assertTrue(devItems.length && devItems.some((i) => i.docs && i.docs.length) && dev.docsNote && dev.docsNote.includes('2026-12-24'), 'raport dla developera: linki do dokumentacji przy regułach + data listy');
  const html = w.IonSEO.ReportHtml.standalone(dev, doc);
  const rd = new JSDOM(html).window.document;
  const docLinks = [...rd.querySelectorAll('ol.rec .docs a')];
  assertTrue(docLinks.length > 0 && docLinks.every((x) => x.getAttribute('target') === '_blank' && x.getAttribute('rel') === 'noopener noreferrer' && /^https:\/\//.test(x.getAttribute('href'))), `HTML: ${docLinks.length} linków dokumentacji — nowa karta, noreferrer, tylko https`);
  assertTrue(!rd.querySelector('script') && w.IonSEO.ReportHtml.markdown(dev).includes('Dokumentacja: <https://'), 'raport bez skryptów; Markdown z adresami dokumentacji');
  doc.getElementById('report-template').value = 'client';
  doc.getElementById('report-template').dispatchEvent(new w.Event('change'));
  const client = P.reportData();
  assertTrue(client.recommendations.flatMap((g) => g.items).every((i) => !i.docs) && !client.docsNote, 'raport dla klienta — bez linków dokumentacji');

  // U-03 / U-11 / CSS
  const css = read('popup/popup.css');
  assertTrue(/\.ion-table-list \.ion-list-only \{ display: none; \}/.test(css) && /\.ion-row-expand/.test(css), 'U-03: kolumna tylko dla widoku dwuliniowego, przycisk rozwinięcia wiersza z linkiem');
  for (const f of ['popup/modules/content.js', 'popup/modules/resources.js', 'popup/modules/privacyTest.js', 'popup/modules/indexing.js', 'popup/modules/hreflang.js']) assertTrue(/role: (i === 0 \? )?'primary'/.test(read(f)), `U-03: ${f} — tabele z wierszami dwuliniowymi`);
  P.switchView('indexing');
  await sleep(60);
  const bar = doc.querySelector('#view-indexing > .ion-card-jumps');
  assertTrue(bar && bar.querySelector('details.ion-card-jumps-menu') && bar.querySelectorAll('.ion-card-jump').length > 6, 'U-11: > 6 sekcji → jeden wiersz „Sekcje (N)” z rozwijaną listą');
  assertTrue(bar.querySelector('summary').textContent.startsWith('Sekcje ('), 'U-11: etykieta z liczbą sekcji');

  // U-17: „Pokaż wszystkie narzędzia” w menu przy ograniczonym zestawie.
  browser.local.data.ionseo_settings = Object.assign({}, browser.local.data.ionseo_settings, { modules: w.IonSEO.Modules.fromPreset('onpage') });
  for (const fn of browser.listeners.storageChanged || []) fn({ ionseo_settings: { newValue: browser.local.data.ionseo_settings } }, 'local');
  P.state.settings = await P.Storage.getSettings();
  P.openLauncher();
  const showAll = doc.querySelector('#launcher [data-cmd="show-all-tools"]');
  assertTrue(showAll && doc.querySelector('#launcher .ion-launcher-more').textContent.includes('Ukryte narzędzia'), 'menu ☰: przy zestawie on-page — „Pokaż wszystkie narzędzia”');
  showAll.click();
  assertTrue(await waitFor(() => w.IonSEO.Modules.presetOf(P.state.settings) === 'all'), '„Pokaż wszystkie narzędzia” → wszystkie moduły');
  P.closeLauncher();
  void tabId;

  suite('v1.6.0 U-17 — zestaw narzędzi w „Jak zacząć” (domyślnie wszystkie)');
  {
    const b2 = createFakeBrowser({ pages: { 'https://sklep.pl/': PAGE_PL }, granted: ['https://sklep.pl/*'] });
    await b2.openTab('https://sklep.pl/');
    const { doc: d2, P: P2 } = await bootPanel(b2, { accepted: false });
    d2.getElementById('btn-privacy-accept').click();
    assertTrue(await waitFor(() => P2.state.analysis && visible(d2.getElementById('intro-card'))), 'po bramce: „Jak zacząć” z wyborem zestawu');
    assertEqual(d2.querySelector('#intro-preset [aria-pressed="true"]').dataset.preset, 'all', 'domyślnie „Wszystko” (bez zmian, D-187)');
    assertTrue(!(b2.local.data.ionseo_settings || {}).modules || !Object.keys(b2.local.data.ionseo_settings.modules).length, 'bez kliknięcia — moduły bez zmian');
    d2.getElementById('btn-intro-preset-onpage').click();
    assertTrue(await waitFor(() => b2.local.data.ionseo_settings && b2.local.data.ionseo_settings.modules && b2.local.data.ionseo_settings.modules.har === false), 'On-page → HAR, Cache, Ciasteczka… wyłączone w Ustawieniach → Moduły');
    assertTrue(d2.getElementById('intro-preset-status').textContent.includes('Tylko SEO on-page') && d2.querySelector('#intro-preset [aria-pressed="true"]').dataset.preset === 'onpage', 'komunikat i stan przycisku');
    d2.getElementById('btn-intro-preset-all').click();
    assertTrue(await waitFor(() => !Object.keys(b2.local.data.ionseo_settings.modules || {}).length), 'powrót do „Wszystko”');
  }
};
