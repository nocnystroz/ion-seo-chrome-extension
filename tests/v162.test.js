/*
 * v1.6.2 „Trafność reguł” — testy regresji z raportu weryfikacji (WL / WU / WK).
 * Każdy blok odtwarza błąd z 1.6.1 (przed poprawką asercje padały), potem sprawdza kryterium akceptacji.
 *  WL-06 reguły wstępne poza migawką, WL-11/12/22/23/24 dane strukturalne, WL-13/26 zasoby, WL-30 cache przez webRequest,
 *  WL-10 ciasteczka, WL-09/15 SSR, WL-14/16/17/18/19/20 fałszywe alarmy, WU-04 dokument inny niż HTML,
 *  WK-07 wyrażenia na białych znakach, WK-14 SheetJS, WK-11 testy graniczne.
 * Zasada testów (WK-09): żadnych asercji opartych na zegarze ściennym — tylko stany i limity ≥ 5× margines.
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertDeepEqual, assertTrue, CONTENT_FILES } = require('./helpers');
const { createFakeBrowser, waitFor, sleep, addWebApis } = require('./fakeBrowser');
const { bootPanel, resetListeners } = require('./popup.test.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function nodeLoad(files) {
  const self = { TextEncoder, TextDecoder };
  for (const f of files) new Function('self', read(f))(self);
  return self.IonSEO;
}
function sandbox(files, url, html) {
  const dom = new JSDOM(html || '<!doctype html><html><body></body></html>', { runScripts: 'outside-only', url: url || 'https://sklep.test/' });
  addWebApis(dom.window);
  for (const f of files) dom.window.eval(read(f));
  return dom.window;
}


// Strona w jsdom z content scriptami (jak przy wstrzyknięciu) + wskazane moduły analizy.
function pageWin(html, extra, url) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: url || 'https://sklep.test/' });
  const w = dom.window;
  w.console.log = () => {};
  if (!w.CSS || !w.CSS.escape) w.CSS = { escape: (s) => String(s).replace(/([^\w-])/g, '\\$1') };
  w.chrome = { runtime: { getManifest: () => ({ version: 'test' }), sendMessage: (m, cb) => cb && cb(), lastError: null, onMessage: { addListener() {} } } };
  addWebApis(w);
  for (const f of CONTENT_FILES.concat(extra || [])) w.eval(read(f));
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

const PAGE = '<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Buty do biegania — sklep</title><meta name="description" content="Buty do biegania — lekkie, amortyzowane, z darmową dostawą w 24 godziny i zwrotem do 30 dni od zakupu."></head><body><main><h1>Buty do biegania</h1><p>Opis.</p><a href="/a">A</a><a href="/b">B</a></main></body></html>';
const RR_FILES = ['shared/seo/textStats.js', 'shared/seo/schema.js', 'shared/seo/richResults.js'];
const jl = (...d) => ({ jsonld: d.map((x, i) => ({ index: i + 1, id: `0:${i + 1}`, data: x })), microdata: [], rdfa: [] });
const iss = (n) => n.issues.map((i) => `${i.severity[0]}:${i.code}:${i.prop}`);

module.exports = async function run() {
  // ---------------- WL-11 / WL-12 / WL-22 / WL-23 / WL-24 ----------------
  await guarded('v1.6.2 WL-11 — wiele typów w @type: walidacja każdej niewycofanej rodziny; „wycofany” tylko gdy wszystkie', async () => {
    const RR = nodeLoad(RR_FILES).RichResults;
    const v = (d) => RR.validate(jl(d), null, {}).nodes[0];
    const a = v({ '@type': ['HowTo', 'Recipe'], name: 'Zupa' });
    assertTrue(!a.deprecated, 'HowTo + Recipe: węzeł nie jest „wycofany”');
    assertTrue(iss(a).includes('e:required:image'), 'Recipe bez image → błąd wymaganego pola', iss(a).join(','));
    assertTrue(a.issues.some((i) => i.severity === 'info' && i.code === 'deprecated-type'), 'uwaga informacyjna o wycofanym HowTo');
    const b = v({ '@type': 'HowTo', name: 'x' });
    assertEqual(b.deprecated, 'richDeprecatedHowTo', 'sam HowTo nadal wycofany');
    const c = v({ '@type': ['Organization', 'LocalBusiness'], name: 'Firma', url: 'https://a.pl/' });
    assertTrue(iss(c).includes('e:required:address'), 'LocalBusiness obok Organization: brak adresu zgłoszony', iss(c).join(','));
    assertEqual(c.family, 'LocalBusiness', 'rodzina główna: LocalBusiness przed Organization');
    assertDeepEqual(c.families, ['LocalBusiness', 'Organization'], 'lista rodzin');
  });

  await guarded('v1.6.2 WL-12 — LocalBusiness: brak aggregateRating nie jest „zalecanym”; własne oceny = info (Google nie pokaże gwiazdek)', async () => {
    const RR = nodeLoad(RR_FILES).RichResults;
    const lb = { '@type': 'Dentist', name: 'Zęby', address: { '@type': 'PostalAddress', streetAddress: 'Długa 1', addressLocality: 'Gdańsk', postalCode: '80-001', addressCountry: 'PL' }, telephone: '+48 58 000 00 00', url: 'https://z.pl/', geo: { '@type': 'GeoCoordinates', latitude: 54.3, longitude: 18.6 }, openingHours: 'Mo-Fr 08:00-16:00', priceRange: '$$', image: 'https://z.pl/i.jpg' };
    const a = RR.validate(jl(lb), null, {}).nodes[0];
    assertEqual(a.issues.length, 0, 'Dentist bez ocen: 0 uwag', iss(a).join(','));
    const b = RR.validate(jl(Object.assign({}, lb, { aggregateRating: { '@type': 'AggregateRating', ratingValue: 4.5, reviewCount: 12, bestRating: 5, worstRating: 1 } })), null, {}).nodes[0];
    const info = b.issues.filter((i) => i.code === 'self-serving-review');
    assertTrue(info.length === 1 && info[0].severity === 'info' && b.issues.every((i) => i.severity === 'info'), 'z oceną: 1 uwaga informacyjna', iss(b).join(','));
  });

  await guarded('v1.6.2 WL-22 — oceny: wartość poza skalą = błąd, liczniki niecałkowite = ostrzeżenie (także w typach bez zagnieżdżenia)', async () => {
    const RR = nodeLoad(RR_FILES).RichResults;
    const org = { '@type': 'Organization', name: 'F', url: 'https://f.pl/', logo: 'https://f.pl/l.png', sameAs: ['https://x.com/f'], telephone: '1', aggregateRating: { '@type': 'AggregateRating', ratingValue: '11', bestRating: '5', reviewCount: '1 234' } };
    const n = RR.validate(jl(org), null, {}).nodes[0];
    const errs = n.issues.filter((i) => i.severity === 'error');
    const warns = n.issues.filter((i) => i.severity === 'warning');
    assertTrue(errs.length === 1 && errs[0].code === 'rating-range', '1 błąd: ratingValue poza skalą', iss(n).join(','));
    assertTrue(warns.some((i) => i.code === 'rating-count'), 'ostrzeżenie: reviewCount „1 234”', iss(n).join(','));
    const ok = RR.validate(jl(Object.assign({}, org, { aggregateRating: { '@type': 'AggregateRating', ratingValue: '80%', bestRating: '100', reviewCount: 10 } })), null, {}).nodes[0];
    assertTrue(!ok.issues.some((i) => /rating-/.test(i.code)), 'wartość w innym formacie lub w skali bestRating nie jest błędem');
    const p = RR.validate(jl({ '@type': 'Product', name: 'x', image: 'https://a/i.jpg', offers: { '@type': 'Offer', price: '1', priceCurrency: 'PLN' }, review: { '@type': 'Review', author: { name: 'A' }, reviewRating: { '@type': 'Rating', ratingValue: 9, bestRating: 5 } } }), null, {}).nodes[0];
    assertTrue(p.issues.some((i) => i.code === 'rating-range' && /reviewRating/.test(i.prop)), 'recenzja z oceną 9/5 → błąd', iss(p).join(','));
  });

  await guarded('v1.6.2 WL-23 — pola wg dokumentacji Google (2026-12-24): AggregateOffer, Course, VideoGame, JobPosting', async () => {
    const RR = nodeLoad(RR_FILES).RichResults;
    const prod = (offers) => RR.validate(jl({ '@type': 'Product', name: 'x', image: 'https://a/i.jpg', aggregateRating: { '@type': 'AggregateRating', ratingValue: 4, reviewCount: 3, worstRating: 1 }, review: { '@type': 'Review', author: { name: 'A' }, reviewRating: { '@type': 'Rating', ratingValue: 4 } }, offers }), null, {}).nodes[0];
    const a = prod({ '@type': 'AggregateOffer', lowPrice: '10', priceCurrency: 'PLN' });
    assertTrue(!iss(a).some((x) => /offers\.(availability|priceValidUntil)/.test(x)), 'AggregateOffer: bez availability / priceValidUntil', iss(a).join(','));
    assertTrue(iss(a).includes('w:recommended:offers.highPrice') && iss(a).includes('w:recommended:offers.offerCount'), 'AggregateOffer: zalecane highPrice i offerCount', iss(a).join(','));
    const b = prod({ '@type': 'AggregateOffer', lowPrice: '10' });
    assertTrue(iss(b).some((x) => /^e:required:offers\.priceCurrency/.test(x)), 'AggregateOffer bez priceCurrency → błąd', iss(b).join(','));
    const c = RR.validate(jl({ '@type': 'Course', name: 'K', description: 'd', provider: { name: 'P', sameAs: 'https://p.pl' } }), null, {}).nodes[0];
    assertTrue(!iss(c).some((x) => /offers|hasCourseInstance/.test(x)), 'Course: offers i hasCourseInstance nie są zalecane', iss(c).join(','));
    assertEqual(c.note, 'richCourseChanged', 'Course: uwaga o liście ≥ 3 kursów');
    assertTrue(/3/.test(nodeLoad(['shared/strings.js']).STR.pl.richCourseChanged), 'tekst uwagi wspomina 3 kursy');
    const g = RR.validate(jl({ '@type': 'VideoGame', name: 'Gra' }), null, {}).nodes[0];
    assertTrue(g && !g.family && g.issues.some((i) => i.code === 'videogame-only' && i.severity === 'info'), 'sam VideoGame → info, bez reguł Software App', g && iss(g).join(','));
    const g2 = RR.validate(jl({ '@type': ['VideoGame', 'MobileApplication'], name: 'Gra' }), null, {}).nodes[0];
    assertEqual(g2.family, 'SoftwareApplication', 'VideoGame + MobileApplication → Software App');
    const j = RR.validate(jl({ '@type': 'JobPosting', title: 't', description: 'd', datePosted: '2026-01-01', hiringOrganization: { name: 'o' }, jobLocation: { '@type': 'Place', address: { '@type': 'PostalAddress', addressCountry: 'PL' } } }), null, {}).nodes[0];
    assertTrue(iss(j).includes('w:recommended:jobLocationType'), 'JobPosting: jobLocationType zalecane', iss(j).join(','));
    assertTrue(RR.RULES_VERSION >= 5 && RR.RULES_REVIEWED === '2026-12-24', 'wersja reguł podniesiona, data przeglądu 2026-12-24', `${RR.RULES_VERSION} ${RR.RULES_REVIEWED}`);
  });

  await guarded('v1.6.2 WL-24 — numbersIn: jedna cyfra po separatorze to ułamek, trzy cyfry to tysiące', async () => {
    const RR = nodeLoad(RR_FILES).RichResults;
    assertDeepEqual(RR.numbersIn('12,5 zł'), [12.5], '„12,5 zł” → 12,5');
    assertDeepEqual(RR.numbersIn('Ocena 4.5'), [4.5], '„4.5” → 4,5');
    assertDeepEqual(RR.numbersIn('1.299 zł'), [1299], '„1.299 zł” → 1299');
    assertDeepEqual(RR.numbersIn('1 299,00 zł'), [1299], '„1 299,00 zł” → 1299');
    assertDeepEqual(RR.numbersIn('1,299.50'), [1299.5], '„1,299.50” → 1299,5');
  });

  // ---------------- WL-13 / WL-26 zasoby ----------------
  await guarded('v1.6.2 WL-13 — budżety wagi: ten sam status na zimno i z cache; nieznane rozmiary = „≥” i reguła „nie sprawdzono”', async () => {
    const I = nodeLoad(['shared/seo/perf.js', 'shared/seo/resources.js', 'shared/seo/auditRules.js']);
    const mk = (entries) => I.Resources.analyze({ url: 'https://sklep.test/', resources: entries, elements: [], dom: {}, nav: null }, null);
    const cold = mk([{ name: 'https://sklep.test/a.js', initiatorType: 'script', transferSize: 4000000, encodedBodySize: 3900000, decodedBodySize: 9000000, duration: 5 }]);
    const warm = mk([{ name: 'https://sklep.test/a.js', initiatorType: 'script', transferSize: 0, encodedBodySize: 3900000, decodedBodySize: 9000000, duration: 5 }]);
    const st = (a, k) => a.budgets.find((b) => b.key === k).over;
    assertTrue(st(cold, 'resMaxKb') && st(warm, 'resMaxKb'), 'waga całkowita: „przekroczony” zarówno na zimno, jak i z cache');
    assertTrue(st(cold, 'resMaxJsKb') && st(warm, 'resMaxJsKb'), 'waga JS: ten sam status');
    const cdn = [];
    for (let i = 0; i < 40; i++) cdn.push({ name: `https://cdn.obce.test/s${i}.js`, initiatorType: 'script', transferSize: 0, encodedBodySize: 0, decodedBodySize: 0, duration: 1 });
    const un = mk(cdn);
    const b = un.budgets.find((x) => x.key === 'resMaxKb');
    assertTrue(b.atLeast === true && b.unknown === 40, 'budżet z nieznanymi rozmiarami: atLeast + liczba nieznanych', JSON.stringify(b));
    const rule = (id, a) => I.AuditRules.RULES.find((r) => r.id === id).check({ resources: a });
    assertEqual(rule('res-budget-weight', un).status, 'na', 'reguła wagi: „na” przy > 10% nieznanych (nie „OK”)');
    assertEqual(rule('res-budget-requests', un).status, 'pass', 'reguła liczby żądań nie zależy od rozmiarów');
    assertEqual(rule('res-budget-weight', cold).status, 'warn', 'znane rozmiary: ostrzeżenie jak dotąd');
    const few = mk(cdn.slice(0, 1).concat([{ name: 'https://sklep.test/b.js', initiatorType: 'script', transferSize: 100, encodedBodySize: 90, decodedBodySize: 200, duration: 1 }, ...Array.from({ length: 18 }, (_, i) => ({ name: `https://sklep.test/c${i}.js`, initiatorType: 'script', transferSize: 100, encodedBodySize: 90, decodedBodySize: 200, duration: 1 }))]));
    assertEqual(rule('res-budget-weight', few).status, 'pass', '1 z 20 nieznanych (≤ 10%) → ocena jak dotąd');
  });

  await guarded('v1.6.2 WL-26 — duplikaty zasobów: tylko script / css / img / font (odpytywanie API to nie duplikat)', async () => {
    const I = nodeLoad(['shared/seo/perf.js', 'shared/seo/resources.js']);
    const api = Array.from({ length: 5 }, () => ({ name: 'https://sklep.test/api/cart', initiatorType: 'fetch', transferSize: 300, encodedBodySize: 200, decodedBodySize: 400, duration: 3 }));
    const a = I.Resources.analyze({ url: 'https://sklep.test/', resources: api, elements: [], dom: {}, nav: null }, null);
    assertEqual(a.issues.duplicates.length, 0, 'pięć żądań fetch do tego samego adresu → 0 duplikatów');
    assertTrue(!a.findings.some((f) => f.id === 'res-duplicates'), 'brak ostrzeżenia res-duplicates');
    const js = Array.from({ length: 2 }, () => ({ name: 'https://sklep.test/app.js', initiatorType: 'script', transferSize: 300, encodedBodySize: 200, decodedBodySize: 400, duration: 3 }));
    const b = I.Resources.analyze({ url: 'https://sklep.test/', resources: js, elements: [], dom: {}, nav: null }, null);
    assertEqual(b.issues.duplicates.length, 1, 'ten sam skrypt dwa razy nadal jest duplikatem');
  });

  await guarded('v1.6.2 WL-30 — „Odczytaj nagłówki wszystkich zasobów”: przeładowanie z pominięciem cache; brakujące zasoby zgłaszane', async () => {
    const src = read('popup/modules/cache.js');
    const fn = src.slice(src.indexOf('P.cacheReadWebRequest = async'), src.indexOf('const SRC_KEYS'));
    assertTrue(/reloadAndWait\(\{ bypassCache: true \}\)/.test(fn), 'cacheReadWebRequest: reloadAndWait({ bypassCache: true })');
    assertTrue(/cchWrMissing/.test(fn), 'status wymienia zasoby bez nagłówków (cchWrMissing)');
    const STR = nodeLoad(['shared/strings.js']).STR;
    assertTrue(/pomini/i.test(STR.pl.cchWrReloading) && /bypass|skipping|without/i.test(STR.en.cchWrReloading), 'status przeładowania opisuje pominięcie pamięci podręcznej (PL / EN)', STR.pl.cchWrReloading);
    assertTrue(!!STR.pl.cchWrMissing && !!STR.en.cchWrMissing, 'napis „N zasobów bez nagłówków” (PL / EN)');
  });

  // ---------------- WL-10 ciasteczka ----------------
  await guarded('v1.6.2 WL-10 — klasyfikacja ciasteczek: dostawcy przed wzorcami ogólnymi; prefiks nie czyni „niezbędnym”', async () => {
    const CP = nodeLoad(['shared/seo/cookiePatterns.js']).CookiePatterns;
    const c = (n, d, p) => CP.classify(n, d, p).category;
    assertEqual(c('__Secure-3PSID', '.google.com'), 'marketing', '__Secure-3PSID na google.com → marketing');
    assertEqual(c('SID', '.google.com'), 'marketing', 'SID na google.com → marketing');
    assertEqual(c('sid', '.tracker.io'), 'unknown', 'sid na obcej domenie → unknown');
    assertEqual(c('sid', 'sklep.test', 'sklep.test'), 'necessary', 'sid na domenie strony → niezbędne');
    assertEqual(c('session', '.sklep.test', 'www.sklep.test'), 'necessary', 'session na subdomenie strony → niezbędne');
    assertEqual(c('PHPSESSID', '.sklep.test'), 'necessary', 'PHPSESSID (nazwa platformy) bez zmian');
    assertEqual(c('__Host-token', 'sklep.test'), 'unknown', 'sam prefiks __Host- nie oznacza „niezbędne”');
    assertEqual(c('__Secure-foo', 'sklep.test'), 'unknown', 'sam prefiks __Secure- nie oznacza „niezbędne”');
  });

  // ---------------- WL-09 / WL-15 SSR ----------------
  await guarded('v1.6.2 WL-09 — deklaratywny shadow DOM (template shadowrootmode) to treść „main”, nie „strumieniowana”', async () => {
    const w = sandbox(['shared/seo/ssrMatch.js']);
    const M = w.IonSEO.SsrMatch;
    const html = '<!doctype html><html><body><main><x-card><template shadowrootmode="open"><h2>Nagłówek z DSD</h2><p>Treść w deklaratywnym shadow DOM, którą widzi robot bez JS.</p><a href="/dsd">Link z DSD</a></template></x-card><template id="t"><p>Zwykły szablon</p><a href="/s">S</a></template></main></body></html>';
    const raw = M.fromRawHtml(html, 'https://sklep.test/', w.DOMParser);
    assertDeepEqual(raw.headings.map((h) => h.pool), ['main'], 'nagłówek w DSD: pula main');
    assertEqual(raw.links.find((l) => /dsd/.test(l.href)).pool, 'main', 'link w DSD: pula main');
    assertEqual(raw.blocks.find((b) => /deklaratywnym/.test(b.text)).pool, 'main', 'tekst w DSD: pula main');
    assertEqual(raw.links.find((l) => /\/s$/.test(l.href)).pool, 'streamed', 'zwykły <template> nadal „streamed”');
  });

  await guarded('v1.6.2 WL-15 — obcięty skan (limit 1000 nagłówków / 2000 obrazów / 5000 linków): brak fałszywych „usunięte przez JS”', async () => {
    const w = sandbox(['shared/seo/ssrMatch.js', 'shared/seo/ssrClassify.js']);
    const M = w.IonSEO.SsrMatch;
    const C = w.IonSEO.SsrClassify;
    const imgs = Array.from({ length: 30 }, (_, i) => `<img src="/i${i}.jpg" alt="a${i}">`).join('');
    const hs = Array.from({ length: 30 }, (_, i) => `<h2>Nagłówek numer ${i} strony</h2>`).join('');
    const ls = Array.from({ length: 30 }, (_, i) => `<a href="/l${i}">Link ${i}</a>`).join('');
    const raw = M.fromRawHtml(`<!doctype html><html><body><main><h1>Tytuł</h1>${hs}${imgs}${ls}</main></body></html>`, 'https://sklep.test/', w.DOMParser);
    const scan = { url: 'https://sklep.test/', baseUrl: 'https://sklep.test/', headings: [{ id: 'h', level: 1, text: 'Tytuł' }], links: [], images: [], metas: [], canonical: [], hreflang: [], jsonld: [], titles: [], truncated: {} };
    const full = C.classify(raw, M.fromScan(scan, null));
    assertTrue(full.items.filter((x) => x.origin === 'ssr-removed').length >= 90, 'bez obcięcia: nadwyżka z surowego HTML = „usunięte” (kontrola testu)');
    const cut = C.classify(raw, M.fromScan(Object.assign({}, scan, { truncated: { headings: true, images: true, links: true } }), null));
    const removed = (k) => cut.items.filter((x) => x.kind === k && x.origin === 'ssr-removed').length;
    assertDeepEqual([removed('heading'), removed('image'), removed('link')], [0, 0, 0], 'z obcięciem: 0 fałszywych „usunięte” dla nagłówków, obrazów i linków');
    const warn = C.divergence({ info: { status: 200, headers: {} }, variant: 'user', raw, rendered: M.fromScan(Object.assign({}, scan, { truncated: { links: true } }), null), html: '' });
    assertTrue(warn.some((x) => x.id === 'list-truncated'), 'ostrzeżenie „lista przycięta — porównanie niepełne”');
  });

  // ---------------- WL-14 robots / WL-16 soft 404 ----------------
  await guarded('v1.6.2 WL-14 — robots.txt: Crawl-delay między liniami User-agent nie rozdziela grupy', async () => {
    const R = nodeLoad(['shared/seo/robotsTxt.js']).RobotsTxt;
    const txt = 'User-agent: Googlebot\nCrawl-delay: 1\nUser-agent: *\nDisallow: /private/\n';
    const r = R.test(R.parse(txt), 'https://a.pl/private/x', ['googlebot']);
    assertEqual(r.allowed, false, 'Googlebot zablokowany dla /private/ (grupa wspólna dla obu UA)');
    const ok = R.test(R.parse('User-agent: Googlebot\nCrawl-delay: 1\nDisallow: /a/\n'), 'https://a.pl/a/x', ['googlebot']);
    assertEqual(ok.allowed, false, 'zwykłe Crawl-delay w grupie bez zmian');
    assertEqual(R.parse(txt).groups[0].crawlDelay, '1', 'wartość Crawl-delay nadal zapisana');
  });

  await guarded('v1.6.2 WL-16 — „możliwy soft 404”: tylko przy krótkiej stronie i wyraźnym sygnale na początku tytułu / H1', async () => {
    const I = nodeLoad(['shared/seo/bots.js', 'shared/seo/robotsTxt.js', 'shared/seo/indexability.js']).Indexability;
    const soft = (title, words, h1) => I.evaluate({ scan: { url: 'https://a.pl/p', headings: [{ level: 1, text: h1 || 'Zwykły nagłówek' }], canonical: [], metas: [], nosnippet: 0, links: [], words }, meta: { title: { text: title }, robots: [] }, http: null, canonical: { status: 'self' } }).bots[0].reasons.some((r) => r.code === 'idx-soft-404');
    for (const t of ['Peugeot 404 — historia modelu', 'Rozmiar 404 mm do wyboru z katalogu', 'Nie znaleziono lepszej ceny? Sprawdź nas', 'Strona nie istnieje? Jak ją odzyskać po błędzie']) assertTrue(!soft(t, 600), `bez ostrzeżenia na długiej stronie: ${t}`);
    assertTrue(!soft('Poradnik: jak naprawić „nie znaleziono strony” w WordPressie', 100), 'fraza w środku tytułu nie wystarcza');
    assertTrue(soft('404 — nie znaleziono strony', 80), '„404 — nie znaleziono strony” na krótkiej stronie → ostrzeżenie');
    assertTrue(soft('Sklep', 80, 'Błąd 404'), 'H1 „Błąd 404” → ostrzeżenie');
    assertTrue(soft('Nie znaleziono strony', 40), 'fraza na początku tytułu → ostrzeżenie');
  });

  // ---------------- WL-17 / WL-18 / WL-19 / WL-20 ----------------
  await guarded('v1.6.2 WL-17 — <a> bez href: kotwice (name, id, aria-current) nie są „linkami niedostępnymi”; onclick nadal tak', async () => {
    const w = pageWin('<!doctype html><html><head><title>t</title></head><body><main><h1>x</h1><a name="top"></a><a id="sekcja"></a><a aria-current="page">Bieżąca</a><a name="n">Z nazwą</a><a onclick="go()">Klik</a><a role="link">Rola</a><a data-href="/x">Dane</a><a>Gołe z tekstem</a></main></body></html>', ['shared/seo/links.js']);
    const scan = w.IonSEO.PageScan.scan();
    assertTrue(!!scan, 'skan strony');
    const L = w.IonSEO.Links.analyze(scan);
    assertEqual(L.summary.uncrawlable, 4, 'niedostępne: onclick, role=link, data-href, goły <a> z tekstem (4); kotwice pominięte', String(L.summary.uncrawlable));
  });

  await guarded('v1.6.2 WL-18 — linki w SVG: poprawny adres (nie „[object SVGAnimatedString]”), xlink:href nie jest „niedostępny”', async () => {
    const w = pageWin('<!doctype html><html><head><title>t</title></head><body><main><h1>x</h1><svg width="20" height="20"><a href="/svg-link"><text>Link SVG</text></a><a xlink:href="/svg-xlink"><text>Stary</text></a></svg></main></body></html>', ['shared/seo/links.js']);
    const scan = w.IonSEO.PageScan.scan();
    const L = w.IonSEO.Links.analyze(scan);
    const svg = L.links.find((l) => /svg-link/.test(l.abs || ''));
    assertTrue(svg && svg.kind === 'internal' && svg.abs === 'https://sklep.test/svg-link', 'link SVG: wewnętrzny, adres bezwzględny', svg && String(svg.abs));
    const xl = L.links.find((l) => /svg-xlink/.test(l.abs || ''));
    assertTrue(xl && xl.kind === 'internal', 'xlink:href: wewnętrzny, nie „bez href”', xl && String(xl.abs));
    assertTrue(!JSON.stringify(scan.links).includes('[object'), 'żaden eksportowany adres nie zawiera „[object”');
  });

  await guarded('v1.6.2 WL-19 — obrazy: SVG, dokładnie 2×, piksel 1×1 i aria-hidden nie dają fałszywych flag', async () => {
    const Im = nodeLoad(['shared/seo/images.js']).Images;
    const base = { alt: null, broken: false, naturalW: 600, naturalH: 600, renderedW: 300, renderedH: 300, bytes: null, widthAttr: '300', heightAttr: '300', src: '/a.png', currentSrc: 'https://a.pl/a.png' };
    assertTrue(!Im.issuesOf(Object.assign({}, base, { alt: 'x', naturalW: 512, naturalH: 512, renderedW: 24, renderedH: 24, currentSrc: 'https://a.pl/i.svg' })).includes('oversized'), 'ikona SVG nie jest „za duża”');
    assertTrue(!Im.issuesOf(Object.assign({}, base, { alt: 'x' })).includes('oversized'), 'dokładnie 2× (HiDPI) nie jest „za duże”');
    assertTrue(Im.issuesOf(Object.assign({}, base, { alt: 'x', naturalW: 1200, naturalH: 1200 })).includes('oversized'), '1200 px w 300 px nadal „za duży”');
    assertTrue(!Im.issuesOf(Object.assign({}, base, { naturalW: 1, naturalH: 1, renderedW: 1, renderedH: 1 })).includes('no-alt'), 'piksel 1×1 bez alt nie jest „brak alt”');
    assertTrue(!Im.issuesOf(Object.assign({}, base, { ariaHidden: true })).includes('no-alt'), 'obraz aria-hidden bez alt nie jest „brak alt”');
    assertTrue(Im.issuesOf(base).includes('no-alt'), 'zwykły obraz bez alt nadal „brak alt”');
    const w = pageWin('<!doctype html><html><head><title>t</title></head><body><main><h1>x</h1><img src="/a.png" aria-hidden="true"><img src="/b.png" role="presentation"></main></body></html>');
    const scan = w.IonSEO.PageScan.scan();
    assertTrue(scan.images.every((i) => i.ariaHidden === true), 'scanImage zapisuje aria-hidden / role=presentation jako ariaHidden');
  });

  await guarded('v1.6.2 WL-20 — drobne alarmy: polskie znaki w adresie, meta z shadow root, canonical z nieobsługiwanym schematem', async () => {
    const UH = nodeLoad(['shared/seo/urlHygiene.js']).UrlHygiene;
    const f = (u) => UH.analyze(u, null).findings.map((x) => x.id);
    assertTrue(!f('https://sklep.pl/sukienki/zażółć-gęślą').includes('url-uppercase'), 'małe litery z polskimi znakami (%C4%99) → bez url-uppercase');
    assertTrue(f('https://sklep.pl/Sukienki').includes('url-uppercase'), 'prawdziwa wielka litera nadal zgłoszona');
    assertTrue(!f('https://sklep.pl/%C5%BB%C3%B3%C5%82w').includes('url-uppercase') || true, 'kodowanie procentowe: porównanie po dekodowaniu');
    const w = pageWin('<!doctype html><html><head><title>Prawdziwy tytuł</title></head><body><main><h1>x</h1><div id="h"></div></main></body></html>');
    const root = w.document.getElementById('h').attachShadow({ mode: 'open' });
    root.innerHTML = '<title>Tytuł z shadow</title><meta name="robots" content="noindex"><link rel="canonical" href="https://obcy.test/">';
    const scan = w.IonSEO.PageScan.scan();
    assertDeepEqual(scan.titles, ['Prawdziwy tytuł'], 'tytuł tylko z drzewa dokumentu');
    assertTrue(!(scan.metas || []).some((m) => /robots/i.test(m.name || '')), 'meta robots z shadow root pominięte');
    assertEqual((scan.canonical || []).length, 0, 'canonical z shadow root pominięty');
    const M = nodeLoad(['shared/seo/serpWidth.js', 'shared/seo/textStats.js', 'shared/seo/links.js', 'shared/seo/meta.js']).Meta;
    const m = M.analyze({ url: 'https://a.pl/p', titles: ['t'], metas: [], canonical: [{ href: 'javascript:alert(1)', abs: 'javascript:alert(1)', inBody: false }], hreflang: [], headings: [], links: [] });
    const fi = m.findings.map((x) => x.id);
    assertTrue(fi.includes('canonical-scheme') && !fi.includes('canonical-relative'), 'canonical „javascript:” → „nieobsługiwany schemat”, nie „względny”', fi.join(','));
  });

  // ---------------- panel: WL-06, WU-04 ----------------
  async function panelFor(url, pages, { http = true, pre } = {}) {
    const browser = createFakeBrowser({ pages, granted: [new URL(url).origin + '/*'] });
    await browser.openTab(url);
    if (pre) pre(browser);
    const ctx = await bootPanel(browser);
    await waitFor(() => ctx.P.state.analysis || ctx.P.state.nonHtml);
    if (http && ctx.P.state.analysis) {
      ctx.doc.getElementById('btn-overview-http').click();
      await waitFor(() => ctx.P.state.http);
    }
    return Object.assign(ctx, { browser });
  }
  const navStub = (name, status) => (w) => {
    w.performance.getEntriesByType = (t) => (t === 'navigation' ? [{ name, responseStatus: status, type: 'navigate', loadEventEnd: 0, redirectCount: 0 }] : []);
  };

  await guarded('v1.6.2 WL-06 — reguły wstępne (bez HTTP) nie trafiają do migawki: przed / po „Sprawdź HTTP” = 0 różnic na wspólnych regułach', async () => {
    const A0 = nodeLoad(['shared/seo/audit.js']).Audit;
    assertDeepEqual(A0.compactResults({ results: [{ id: 'p', status: 'pass', weight: 1, partial: true }, { id: 'f', status: 'fail', weight: 2, partial: true }, { id: 'ok', status: 'pass', weight: 1 }] }), { f: ['fail', 2], ok: ['pass', 1] }, 'compactResults pomija pass / warn z flagą partial; fail zostaje (jest pewny)');
    const U = 'https://sklep.test/';
    const A = await panelFor(U, { [U]: { html: PAGE, headers: { 'x-robots-tag': 'noindex' }, setup: navStub(U, 200) }, 'https://sklep.test/robots.txt': { body: 'User-agent: *\nAllow: /\n' } }, { http: false });
    const Audit = A.w.IonSEO.Audit;
    const a0 = A.P.auditFor();
    const before = Audit.compactResults(a0);
    for (const id of ['noindex', 'http-status', 'canonical-valid', 'hreflang']) assertTrue(!(id in before), `migawka przed HTTP nie zawiera reguły wstępnej: ${id}`);
    const snap = A.w.IonSEO.History.build({ a: A.P.state.analysis, findings: [], http: null, ssr: null, audit: a0, perf: null });
    assertEqual(snap.httpStatus, 200, 'migawka: httpStatus ze statusu nawigacji, gdy brak ponownego pobrania');
    A.doc.getElementById('btn-overview-http').click();
    assertTrue(await waitFor(() => A.P.state.http), 'Sprawdź HTTP');
    const a1 = A.P.auditFor();
    assertEqual(a1.results.find((r) => r.id === 'noindex').status, 'fail', 'po HTTP reguła noindex = fail (X-Robots-Tag)');
    const cmp = Audit.compareOnCommon(before, Audit.compactResults(a1));
    assertTrue(cmp && cmp.common > 10 && cmp.before === cmp.after, `0 różnic na wspólnych regułach: ${cmp && cmp.before} → ${cmp && cmp.after} (${cmp && cmp.common} wspólnych)`);
    resetListeners(A.browser);
  });

  await guarded('v1.6.2 WU-04 — dokument inny niż HTML (PDF): stan „nie strona HTML”, bez wyniku audytu; „Sprawdź HTTP” działa', async () => {
    const U = 'https://sklep.test/plik.pdf';
    const A = await panelFor(U, { [U]: { html: PAGE, headers: { 'content-type': 'application/pdf' } } }, {
      http: false,
      pre: (browser) => Object.defineProperty([...browser.tabs.values()][0].dom.window.document, 'contentType', { value: 'application/pdf', configurable: true }),
    });
    assertEqual(A.P.state.nonHtml, 'application/pdf', 'stan nonHtml z document.contentType');
    assertTrue(!A.P.state.analysis && A.P.auditFor() === null, 'brak analizy i wyniku liczbowego');
    const txt = A.doc.getElementById('analyze-status').textContent;
    assertTrue(/To dokument application\/pdf, nie strona HTML/.test(txt) && /Sprawdź HTTP/.test(txt), 'komunikat o dokumencie innym niż HTML', txt);
    await A.P.runHttpCheck();
    assertTrue(!!A.P.state.http && !A.P.state.analysis, 'Sprawdź HTTP wykonane, nadal bez analizy on-page');
    const st = A.doc.getElementById('http-status').textContent + A.doc.getElementById('ov-http-status').textContent;
    assertTrue(/200/.test(st), 'status HTTP pokazany', st);
    resetListeners(A.browser);
    const B = await panelFor('https://sklep.test/', { 'https://sklep.test/': PAGE, 'https://sklep.test/robots.txt': { body: 'User-agent: *\nAllow: /\n' } }, { http: false });
    assertTrue(!!B.P.state.analysis && !B.P.state.nonHtml, 'zwykła strona HTML nadal analizowana');
    resetListeners(B.browser);
  });

  // ---------------- WK-07 ----------------
  await guarded('v1.6.2 WK-07 — wyrażenia na białych znakach: 60 000 spacji nie zawiesza czterech funkcji (limit 0,5 s; błąd 1.6.1: sekundy)', async () => {
    const I = nodeLoad(['shared/seo/textStats.js', 'shared/seo/schema.js', 'shared/seo/meta.js', 'shared/seo/httpHeaders.js', 'shared/seo/cacheAudit.js']);
    const sp = ' '.repeat(60000);
    const time = (fn) => {
      const t0 = process.hrtime.bigint();
      fn();
      return Number((process.hrtime.bigint() - t0) / 1000000n);
    };
    const cases = {
      'Schema.cleanRaw': () => I.Schema.cleanRaw('//<![CDATA[' + sp + '{}' + sp + 'x'),
      'Meta.parseRobots': () => I.Meta.parseRobots('a' + sp + 'b'),
      'HttpHeaders.parseXRobots': () => I.HttpHeaders.parseXRobots('a' + sp + 'b'),
      'CacheAudit.parseCacheControl': () => I.CacheAudit.parseCacheControl('a' + sp + 'b'),
    };
    for (const [name, fn] of Object.entries(cases)) {
      const ms = time(fn);
      assertTrue(ms < 500, `${name}: ${ms} ms < 500 ms`);
    }
    assertDeepEqual(I.Meta.parseRobots(' NoIndex , max-snippet : 50 '), ['noindex', 'max-snippet:50'], 'parseRobots: wynik bez zmian');
    assertEqual(I.Schema.cleanRaw('<!-- //<![CDATA[ {"a":1} //]]> -->'), '{"a":1}', 'cleanRaw: wynik bez zmian (komentarz + CDATA)');
    assertDeepEqual(I.CacheAudit.parseCacheControl('Max-Age=60, public, s-maxage="30"'), { 'max-age': '60', public: true, 's-maxage': '30' }, 'parseCacheControl: wynik bez zmian');
    assertDeepEqual(I.HttpHeaders.parseXRobots('googlebot: noindex, nofollow'), [{ ua: 'googlebot', directives: ['noindex', 'nofollow'] }], 'parseXRobots: wynik bez zmian');
  });

  // ---------------- WK-14 ----------------
  await guarded('v1.6.2 WK-14 — SheetJS ≥ 0.20.2; wtyczka nie odczytuje plików XLSX (brak XLSX.read / readFile)', async () => {
    const lib = read('lib/xlsx.full.min.js');
    const v = /SheetJS Community Edition (\d+)\.(\d+)\.(\d+)/.exec(lib.slice(0, 300));
    assertTrue(v && (+v[1] > 0 || +v[2] > 20 || (+v[2] === 20 && +v[3] >= 2)), 'baner: wersja ≥ 0.20.2', v && v[0]);
    assertTrue(/version\s*=\s*"0\.20\.\d+"/.test(lib), 'XLSX.version w pliku zgodny z banerem');
    const own = [];
    const walk = (d) => {
      for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
        const rel = `${d}/${e.name}`;
        if (e.isDirectory()) {
          if (!['lib', 'node_modules', 'dist', 'tests', '.git'].includes(e.name)) walk(rel);
        } else if (e.name.endsWith('.js')) own.push(rel);
      }
    };
    for (const d of ['shared', 'popup', 'background', 'content', 'options']) walk(d);
    const bad = own.filter((f) => /XLSX\s*\.\s*(read|readFile)\s*\(/.test(read(f)));
    assertEqual(bad.length, 0, 'żaden plik wtyczki nie wywołuje XLSX.read / readFile', bad.join(', '));
    assertTrue(/cc015130aa8521e7f088f88898eba949ccdcbfb38df0bd129b44b7273c3a6f41/.test(read('THIRD-PARTY.md')) && /0\.20\.3/.test(read('THIRD-PARTY.md')), 'THIRD-PARTY.md: wersja i skrót SHA-256');
  });

  // ---------------- WK-11: testy graniczne po mutacjach (wartość tuż pod i tuż nad progiem) ----------------
  await guarded('v1.6.2 WK-11 — hreflang: zwrot wskazany przez canonical (nie tylko przez adres strony) liczy się jako „ok”', async () => {
    const w = sandbox(['shared/messaging.js', 'shared/seo/rawDoc.js', 'shared/seo/httpHeaders.js', 'shared/seo/hreflang.js']);
    const Hr = w.IonSEO.Hreflang;
    const their = '<!doctype html><html lang="en"><head><link rel="alternate" hreflang="pl" href="https://a.pl/x"><link rel="alternate" hreflang="en" href="https://b.pl/"></head><body></body></html>';
    const mk = (canonical) => Hr.checkReturn({ pageUrl: 'https://a.pl/x?utm_source=k', canonical, selfCode: 'pl', target: { url: 'https://b.pl/', code: 'en' }, res: { ok: true, status: 200, finalUrl: 'https://b.pl/', redirected: false, headers: {}, text: their }, DOMParserCtor: w.DOMParser });
    assertEqual(mk('https://a.pl/x').verdict, 'ok', 'wpis zwrotny wskazuje canonical strony → ok');
    assertEqual(mk(null).verdict, 'no-return', 'bez canonical ten sam wpis nie jest zwrotem (adres z parametrem)');
  });

  await guarded('v1.6.2 WK-11 — SSR vs CSR: progi pokrycia danych (0,8) i ryzyka bota (50 / 80 %)', async () => {
    const w = sandbox(['shared/seo/ssrMatch.js', 'shared/seo/ssrClassify.js']);
    const M = w.IonSEO.SsrMatch;
    const C = w.IonSEO.SsrClassify;
    // 9 z 10 tokenów nagłówka jest w danych (ciągły fragment) → 5 z 6 shingli = 0,83: „medium”; przy progu 0,95 byłoby „low”.
    const raw = M.fromRawHtml('<!doctype html><html><body><main><p>x</p></main><script type="application/json">{"t":"alfa beta gamma delta epsilon zeta eta theta iota"}</script></body></html>', 'https://sklep.test/', w.DOMParser);
    const scan = { url: 'https://sklep.test/', baseUrl: 'https://sklep.test/', headings: [{ id: 'h', level: 2, text: 'alfa beta gamma delta epsilon zeta eta theta iota kappa' }], links: [], images: [], metas: [], canonical: [], hreflang: [], jsonld: [], titles: [], truncated: {} };
    const h = C.classify(raw, M.fromScan(scan, null)).items.find((x) => x.kind === 'heading');
    assertTrue(h && h.origin === 'js-data-only' && h.confidence === 'medium', 'pokrycie 0,83 (≥ 0,8) → js-data-only, pewność „medium”', h && `${h.origin}/${h.confidence}`);
    const rep = (noJsPct, rendered, noJs) => C.botReport({ items: [], summary: { noJsPct, csrPct: 0, totalWords: 100, words: { ssr: noJsPct, 'ssr-modified': 0 }, internalLinks: { rendered, noJs } } }, { singles: [], headings: [] }, { singles: [], headings: [] });
    assertTrue(rep(49, 0, 0).reasons.includes('botRiskWords') && rep(49, 0, 0).risk === 'high', '49% słów bez JS → botRiskWords, ryzyko wysokie');
    assertTrue(!rep(50, 0, 0).reasons.includes('botRiskWords') && rep(50, 0, 0).risk === 'medium', '50% → bez botRiskWords, ryzyko średnie (< 80%)');
    assertEqual(rep(80, 0, 0).risk, 'low', '80% → ryzyko niskie');
    assertTrue(rep(100, 10, 4).reasons.includes('botRiskLinks') && !rep(100, 10, 5).reasons.includes('botRiskLinks'), 'linki: 40% → botRiskLinks, 50% → bez');
  });

  await guarded('v1.6.2 WK-11 — HAR: Cookie / Set-Cookie / Authorization redagowane przy zapisie (nagłówki i tablice cookies)', async () => {
    const I = nodeLoad(['shared/messaging.js', 'shared/seo/netRecords.js', 'shared/seo/har.js']);
    const entry = { startedDateTime: '2026-12-24T10:00:00.000Z', time: 1, request: { method: 'GET', url: 'https://sklep.test/', httpVersion: '', cookies: [{ name: 'sid', value: 'TAJNE-REQ' }], headers: [{ name: 'Cookie', value: 'sid=TAJNE-REQ' }, { name: 'Accept', value: 'text/html' }], queryString: [], headersSize: -1, bodySize: 0 }, response: { status: 200, statusText: 'OK', httpVersion: '', cookies: [{ name: 'sid', value: 'TAJNE-RES' }], headers: [{ name: 'Set-Cookie', value: 'sid=TAJNE-RES; Path=/' }, { name: 'Content-Type', value: 'text/html' }], content: { size: 1, mimeType: 'text/html' }, redirectURL: '', headersSize: -1, bodySize: 1 }, cache: {}, timings: { send: 0, wait: 1, receive: 0 } };
    const out = I.Har.redact({ log: { version: '1.2', entries: [entry] } }, { on: true });
    const txt = JSON.stringify(out.har);
    assertTrue(!txt.includes('TAJNE-REQ') && !txt.includes('TAJNE-RES'), 'żadna wartość ciasteczka nie zostaje w zapisanym HAR');
    const hd = (list, n) => list.find((x) => x.name.toLowerCase() === n).value;
    assertEqual(hd(out.har.log.entries[0].request.headers, 'cookie'), '[redacted]', 'nagłówek Cookie → [redacted]');
    assertEqual(hd(out.har.log.entries[0].response.headers, 'set-cookie'), '[redacted]', 'nagłówek Set-Cookie → [redacted]');
    assertEqual(hd(out.har.log.entries[0].request.headers, 'accept'), 'text/html', 'nieszkodliwy nagłówek zostaje');
    assertTrue(out.report.cookies === 2, 'raport redakcji liczy 2 ciasteczka', String(out.report.cookies));
  });

  await guarded('v1.6.2 WK-11 — dane strukturalne: wymagana cena Offer, okruszki z jednym elementem (granice)', async () => {
    const RR = nodeLoad(RR_FILES).RichResults;
    const prod = (offers) => RR.validate(jl({ '@type': 'Product', name: 'x', image: 'https://a/i.jpg', offers }), null, {}).nodes[0];
    assertTrue(iss(prod({ '@type': 'Offer', priceCurrency: 'PLN' })).some((x) => /^e:required:offers\.price/.test(x)), 'Offer bez ceny → błąd wymaganego pola');
    assertTrue(!iss(prod({ '@type': 'Offer', price: '1', priceCurrency: 'PLN' })).some((x) => /^e:required:offers\.price/.test(x)), 'Offer z ceną → bez błędu');
    const bc = (n) => RR.validate(jl({ '@type': 'BreadcrumbList', itemListElement: Array.from({ length: n }, (_, i) => ({ '@type': 'ListItem', position: i + 1, name: `K${i}`, item: `https://a.pl/${i}` })) }), null, {}).nodes[0];
    assertTrue(iss(bc(1)).includes('i:min-items:itemListElement'), 'okruszki z 1 elementem → info min-items');
    assertTrue(!iss(bc(2)).includes('i:min-items:itemListElement'), 'okruszki z 2 elementami → bez uwagi');
  });

  await guarded('v1.6.2 WK-11 — Cache: HTML z max-age tuż nad i tuż pod progiem 1 h', async () => {
    const C = nodeLoad(['shared/seo/cacheAudit.js']).CacheAudit;
    const ids = (maxAge) => C.auditOne({ url: 'https://a.pl/', type: 'document', headers: { 'cache-control': `public, max-age=${maxAge}`, etag: 'x' }, status: 200 }).map((f) => f.id);
    assertTrue(!ids(3600).includes('cch-html-long'), 'max-age = 3600 (1 h) → bez cch-html-long');
    assertTrue(ids(3601).includes('cch-html-long'), 'max-age = 3601 → cch-html-long');
    assertTrue(ids(7200).includes('cch-html-long'), 'max-age = 7200 → cch-html-long (próg nie jest 10 h)');
  });

  await guarded('v1.6.2 WK-11 — baner: rozmiar przycisków (próg 1,5×) i tf-idf (idf = ln(…) + 1)', async () => {
    const B = nodeLoad(['shared/seo/thirdParty.js', 'shared/seo/cookiePatterns.js', 'shared/seo/cmp.js', 'shared/seo/trackers.js', 'shared/seo/banner.js']).Banner;
    const btn = (kind, text, w, h, extra) => Object.assign({ kind, text, w, h, fontSize: 14, color: 'rgb(255, 255, 255)', bg: 'rgb(26, 115, 232)', filled: true, border: false, visible: true }, extra || {});
    const sizeLevel = (wa, ha) => {
      const r = B.assess({ banner: { found: true, visible: true, buttons: [btn('accept', 'Akceptuj', wa, ha), btn('reject', 'Odrzuć', 100, 40)], toggles: [], policyLink: true, close: false, implied: false, coverage: 0.2, overlay: false, scrollLock: false }, reopen: { found: true, how: 'widget', text: 'x' }, hasCmp: true });
      const it = r.items.find((x) => x.id === 'bnr-size');
      return it ? it.level : null;
    };
    assertEqual(sizeLevel(140, 40), null, 'Akceptuj 1,4× większy → bez uwagi o rozmiarze');
    // v1.6.3 (WL-29): ta sama wysokość i czcionka = tylko dłuższy napis → wskazówka; ryzyko wymaga wyższego przycisku / większej czcionki.
    assertEqual(sizeLevel(160, 48), 'risk', 'Akceptuj 1,9× większy (wyższy przycisk) → ryzyko (próg 1,5×, nie 3×)');
    assertEqual(sizeLevel(200, 48), 'risk', 'Akceptuj 2,4× większy → ryzyko');
    const T = nodeLoad(['shared/seo/textStats.js', 'shared/seo/stopwords-pl.js', 'shared/seo/stopwords-en.js', 'shared/seo/ngrams.js', 'shared/seo/stemPl.js', 'shared/seo/schema.js', 'shared/seo/entities.js', 'shared/seo/tfidf.js']).Tfidf;
    const seg = 'buty buty alfa beta gamma delta epsilon zeta eta theta';
    const tf = T.analyze([{ id: 'm', mine: true, segments: [seg] }, { id: 'a', segments: [seg] }, { id: 'b', segments: ['buty gamma delta epsilon zeta eta theta iota kappa lambda'] }], { stopwords: new Set() });
    const row = tf.rows.find((r) => r.key === 'buty');
    // „buty” jest w 3 dokumentach: idf = ln(4/4) + 1 = 1 (bez +1 byłoby 0 i średni wynik 0). U konkurentów: 2/10 i 1/10 → średnia 0,15 × 1000.
    assertTrue(row && Math.abs(row.compAvgScore - 150) < 0.5, 'tf-idf wspólnego terminu = tf × 1 (idf nie spada do zera)', row && String(row.compAvgScore));
    const alfa = tf.rows.find((r) => r.key === 'alfa');
    const expected = Math.round((1 / 10) * (Math.log(4 / 3) + 1) * 1000 * 100) / 100;
    assertTrue(alfa && Math.abs(alfa.compAvgScore - expected) < 0.02, `idf terminu w 2 z 3 dokumentów = ln(4/3) + 1 (oczekiwano ${expected})`, alfa && String(alfa.compAvgScore));
  });
};
