/*
 * v1.1.0 — zasoby, cache, ciasteczka, HAR-lite, „Wyłącz JS”:
 *  - czysta logika: shared/seo/{thirdParty,resources,cacheAudit,cookiePatterns,cookies}.js;
 *  - content/resScan.js w jsdom (Resource Timing z fazami, DOM, magazyny, kopia/przywrócenie);
 *  - panel na fałszywej przeglądarce z chrome.cookies / browsingData /
 *    declarativeNetRequest (dostępne TYLKO po przyznaniu uprawnienia):
 *    zakładki Zasoby, Cache, Ciasteczka, eksport, usunięcie i przywrócenie
 *    HttpOnly, tryb czysty, „Wyłącz JS” z SW (reguła sesyjna, cofnięcie po
 *    zamknięciu karty, Chromium: zawieszenie do restartu → „Uruchom ponownie”);
 *  - prywatność: wartości ciasteczek nigdy w storage.local, kopia tylko w
 *    storage.session, oddanie uprawnień w Ustawieniach.
 */
const fs = require('fs');
const path = require('path');
const { suite, assertEqual, assertTrue, assertDeepEqual, loadContentScripts, CONTENT_FILES } = require('./helpers');
const { createFakeBrowser, loadServiceWorker, waitFor, sleep } = require('./fakeBrowser');
const { bootPanel } = require('./popup.test.js');

const ROOT = path.join(__dirname, '..');
const PURE = ['shared/seo/perf.js', 'shared/seo/thirdParty.js', 'shared/seo/resources.js', 'shared/seo/cacheAudit.js', 'shared/seo/cookiePatterns.js', 'shared/seo/cookies.js'];
const SECRET = 'S3CR3T-sesja-42';

const PAGE_URL = 'https://sklep.pl/produkt';
const PAGE = `<html lang="pl"><head><title>Produkt</title>
  <link rel="stylesheet" href="/style.css"><script src="/app.3f9a1c2b.js"></script><script src="/app.3f9a1c2b.js"></script>
  <script async src="https://www.googletagmanager.com/gtm.js"></script></head><body><main>
  <h1>Buty</h1><img id="hero" src="/hero.jpg" alt="Hero" width="400" height="200">
  <img id="low" src="https://cdn.sklep.pl/low.jpg" alt="Niżej"></main></body></html>`;

// Fałszywe Resource Timing z fazami + wymiary obrazów (jsdom nie ma layoutu).
function setupPage(w) {
  const E = {
    navigation: [{ name: PAGE_URL, entryType: 'navigation', startTime: 0, transferSize: 12000, encodedBodySize: 11500, decodedBodySize: 40000, requestStart: 5, responseStart: 80, responseEnd: 120, duration: 500, loadEventEnd: 480, domContentLoadedEventEnd: 300, type: 'navigate' }],
    paint: [{ name: 'first-contentful-paint', entryType: 'paint', startTime: 400 }],
    resource: [
      { name: 'https://sklep.pl/style.css', initiatorType: 'link', transferSize: 8300, encodedBodySize: 8000, decodedBodySize: 30000, startTime: 90, duration: 40, requestStart: 95, responseStart: 110, responseEnd: 130, renderBlockingStatus: 'blocking' },
      { name: 'https://sklep.pl/app.3f9a1c2b.js', initiatorType: 'script', transferSize: 50300, encodedBodySize: 50000, decodedBodySize: 50000, startTime: 92, duration: 60, requestStart: 96, responseStart: 120, responseEnd: 152, renderBlockingStatus: 'blocking' },
      { name: 'https://www.googletagmanager.com/gtm.js', initiatorType: 'script', transferSize: 0, encodedBodySize: 0, decodedBodySize: 0, startTime: 100, duration: 200 },
      { name: 'https://sklep.pl/hero.jpg', initiatorType: 'img', transferSize: 300000, encodedBodySize: 299000, decodedBodySize: 299000, startTime: 140, duration: 300, requestStart: 150, responseStart: 200, responseEnd: 440 },
      { name: 'https://cdn.sklep.pl/low.jpg', initiatorType: 'img', transferSize: 0, encodedBodySize: 20000, decodedBodySize: 20000, startTime: 150, duration: 2, deliveryType: 'cache' },
    ],
  };
  w.performance.getEntriesByType = (t) => E[t] || [];
  w.innerHeight = 800;
  const dims = { hero: [2000, 1000, 400, 200, 100], low: [300, 200, 300, 200, 1500] };
  for (const [id, [nw, nh, cw, ch, top]] of Object.entries(dims)) {
    const img = w.document.getElementById(id);
    Object.defineProperty(img, 'naturalWidth', { value: nw });
    Object.defineProperty(img, 'naturalHeight', { value: nh });
    img.getBoundingClientRect = () => ({ width: cw, height: ch, top, left: 0, right: cw, bottom: top + ch });
  }
  w.document.cookie = `js_pref=ciemny; path=/`;
  w.localStorage.setItem('koszyk', '3');
}

const PAGES = {
  [PAGE_URL]: { html: PAGE, setup: setupPage },
  'https://sklep.pl/style.css': { body: 'b{}', headers: { 'content-type': 'text/css', 'cache-control': 'public, max-age=60', etag: '"a"' } },
  'https://sklep.pl/app.3f9a1c2b.js': { body: 'x', headers: { 'content-type': 'text/javascript', 'cache-control': 'public, max-age=31536000, immutable' } },
  'https://sklep.pl/hero.jpg': { body: 'x', headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store' } },
};

const COOKIES = [
  { name: 'PHPSESSID', value: SECRET, domain: 'sklep.pl', hostOnly: true, path: '/', secure: true, httpOnly: true, sameSite: 'lax', session: true },
  { name: '_ga', value: 'GA1.2.111.222', domain: '.sklep.pl', hostOnly: false, path: '/', secure: false, httpOnly: false, sameSite: 'unspecified', session: false, expirationDate: Date.now() / 1000 + 86400 * 500 },
  { name: 'IDE', value: 'reklama', domain: '.doubleclick.net', hostOnly: false, path: '/', secure: true, httpOnly: true, sameSite: 'no_restriction', session: false, expirationDate: Date.now() / 1000 + 86400 * 300 },
];

// Komunikat „ze strony rozszerzenia” (sender.url = panel) do SW — jak panel.
const toSw = (browser, msg) => new Promise((resolve) => browser.api.runtime.sendMessage(msg, resolve));

module.exports = async function run() {
  suite('v1.1.0 — shared/seo/thirdParty.js, resources.js (F-RES-01…05)');
  {
    const { IonSEO } = loadContentScripts('<p>x</p>', PURE);
    const TP = IonSEO.ThirdParty;
    assertDeepEqual(['https://region1.google-analytics.com/g/collect', 'https://connect.facebook.net/x.js', 'https://fonts.gstatic.com/a.woff2', 'https://nieznana.example/x'].map((u) => TP.classify(u).category), ['analytics', 'ads', 'fonts', 'other'], 'klasyfikacja po sufiksie hosta (najdłuższy wzorzec wygrywa), nieznana domena = inne');
    assertTrue(TP.VERSION >= 1 && /^\d{4}-\d{2}-\d{2}$/.test(TP.DATE), 'lista domen wersjonowana z datą');
    assertDeepEqual([TP.site('cdn.sklep.pl'), TP.site('www.sklep.com.pl'), TP.site('127.0.0.1')], ['sklep.pl', 'sklep.com.pl', '127.0.0.1'], 'domena rejestrowa (com.pl jako sufiks dwuczłonowy, IP bez zmian)');
    const { window: w } = loadContentScripts(PAGE, CONTENT_FILES.concat(PURE), PAGE_URL, { runtime: { getManifest: () => ({ version: '0.1.0' }), sendMessage: () => {}, onMessage: { addListener: () => {} } } });
    setupPage(w);
    w.eval(fs.readFileSync(path.join(ROOT, 'content/resScan.js'), 'utf8'));
    w.IonSEO.PageScan.scan({ frameId: 0 });
    const scan = await w.IonSEO.ResScan.scan();
    const A = IonSEO.Resources.analyze(scan, { resMaxThirdDomains: 0, resMaxJsKb: 10 });
    assertEqual(A.totals.requests, 6, 'F-RES-01: 5 zasobów + dokument');
    assertTrue(A.totals.unknown === 1 && A.totals.cached === 1, 'gtm.js bez TAO = „nieznany” (nie 0 B), low.jpg = z cache (deliveryType)');
    assertTrue(A.domains.find((d) => d.host === 'cdn.sklep.pl').first && !A.domains.find((d) => d.host === 'www.googletagmanager.com').first, 'F-RES-02: subdomena serwisu = 1st party, GTM = 3rd party');
    assertEqual(A.domains.find((d) => d.host === 'www.googletagmanager.com').category, 'tagmanager', 'ranking domen z kategorią z lokalnej listy');
    assertDeepEqual(A.budgets.filter((b) => b.over).map((b) => b.key).sort(), ['resMaxJsKb', 'resMaxThirdDomains'], 'F-RES-03: budżety z progów (JS > 10 KB, > 0 domen zewnętrznych)');
    assertTrue(A.issues.blocking.some((b) => b.reason === 'sync-script') && A.issues.blocking.some((b) => b.reason === 'stylesheet'), 'F-RES-04: blokujące — skrypt bez async/defer i arkusz w <head>');
    assertTrue(A.issues.duplicates.some((d) => d.url.endsWith('app.3f9a1c2b.js') && d.reason === 'elements'), 'duplikat: ten sam <script src> dwa razy');
    assertTrue(A.issues.uncompressed.some((u) => u.url.endsWith('.js')), 'niespakowany JS (encoded ≈ decoded)');
    assertTrue(A.issues.oversized.length === 1 && A.issues.oversized[0].natural === '2000×1000', 'obraz 2000×1000 wyświetlany 400×200');
    assertTrue(A.issues.noLazy.length === 1 && A.issues.noLazy[0].url.endsWith('low.jpg') && A.issues.noDimensions.some((x) => x.url.endsWith('low.jpg')), 'poniżej pierwszego ekranu bez loading=lazy i bez width/height');
    const hero = A.waterfall.find((x) => x.url.endsWith('hero.jpg'));
    assertTrue(hero.known && hero.wait === 50 && hero.download === 240 && hero.elementIds.length === 1, 'F-RES-05: wodospad z fazami (serwer, pobieranie) i id elementu');
    assertEqual(w.IonSEO.PageScan.resolve(hero.elementIds[0]), w.document.getElementById('hero'), 'id elementu wskazuje <img> w rejestrze nakładki');
    assertTrue(!A.waterfall.find((x) => x.url.includes('googletagmanager')).known, 'bez TAO fazy nieznane');
    const info = await w.IonSEO.ResScan.swInfo();
    assertTrue(info.local.keys === 1 && info.registrations.length === 0, 'F-CCH-05: magazyny (liczba kluczy, bez wartości), brak SW');
    const backup = w.IonSEO.ResScan.storageBackup();
    w.localStorage.clear();
    assertTrue(w.IonSEO.ResScan.storageRestore(backup).ok && w.localStorage.getItem('koszyk') === '3', 'kopia Web Storage → przywrócenie (tryb czysty)');
    assertTrue(!w.IonSEO.ResScan.storageRestore(Object.assign({}, backup, { origin: 'https://inna.pl' })).ok, 'przywrócenie tylko dla tego samego originu');
    const cl = await w.IonSEO.ResScan.storageClear({ localStorage: true, sessionStorage: true });
    assertTrue(cl.local === 1 && w.localStorage.length === 0, 'czyszczenie magazynów originu bez browsingData');
  }

  suite('v1.1.0 — shared/seo/cacheAudit.js (F-CCH-02/03/06)');
  {
    const { IonSEO } = loadContentScripts('<p>x</p>', PURE);
    const C = IonSEO.CacheAudit;
    const ids = (item) => C.auditOne(item).map((f) => f.id);
    assertDeepEqual(C.parseCacheControl('public, max-age=600, s-maxage="60", immutable'), { public: true, 'max-age': '600', 's-maxage': '60', immutable: true }, 'parser Cache-Control');
    assertDeepEqual([{ deliveryType: 'cache' }, { transferSize: 300, encodedBodySize: 5000 }, { transferSize: 5300, encodedBodySize: 5000 }, { transferSize: 0, encodedBodySize: 0 }].map(C.deliveredFrom), ['cache', 'revalidated', 'network', 'unknown'], 'F-CCH-02: cache / 304 / sieć / nieznany');
    assertTrue(C.isHashed('https://a.pl/app.3f9a1c2b.js') && C.isHashed('https://a.pl/main-AB12cd34.css') && !C.isHashed('https://a.pl/jquery.min.js') && !C.isHashed('https://a.pl/bootstrap5.css') && !C.isHashed('https://a.pl/report-20240101.css'), 'plik z hashem w nazwie (nie: bootstrap5, data)');
    assertDeepEqual(ids({ url: 'https://a.pl/s.css', type: 'css', headers: { 'cache-control': 'no-cache', etag: 'x' } }), ['cch-static-revalidate'], 'no-cache = rewalidacja (wskazówka), nie „krótki cache” (review DeepSeek)');
    assertDeepEqual(ids({ url: 'https://a.pl/s.css', type: 'css', headers: { 'cache-control': 'max-age=60', etag: 'x' } }), ['cch-static-short'], 'krótki cache statyku');
    assertDeepEqual(ids({ url: 'https://a.pl/h.jpg', type: 'img', headers: { 'cache-control': 'no-store' } }), ['cch-static-no-store'], 'no-store na statyku');
    assertDeepEqual(ids({ url: 'https://a.pl/app.3f9a1c2b.js', type: 'script', headers: { 'cache-control': 'max-age=31536000, immutable' } }), [], 'hash + rok + immutable = OK (bez walidatora też)');
    assertDeepEqual(ids({ url: 'https://a.pl/app.3f9a1c2b.js', type: 'script', headers: { 'cache-control': 'max-age=2592000', etag: 'x' } }), ['cch-hashed-not-immutable'], 'hash z miesięcznym cache → wskazówka immutable');
    assertDeepEqual(ids({ url: 'https://a.pl/', type: 'document', headers: { 'cache-control': 'max-age=86400', vary: '*' } }), ['cch-vary-star', 'cch-html-long', 'cch-html-no-validator'], 'HTML: Vary *, długi cache, brak walidatora');
    assertEqual(C.policy({ expires: 'Thu, 01 Jan 2026 01:00:00 GMT', date: 'Thu, 01 Jan 2026 00:00:00 GMT' }).maxAge, 3600, 'Expires − Date = czas życia');
    assertEqual(C.cdnStatus(C.policy({ 'cf-cache-status': 'HIT' })), 'HIT', 'status CDN z nagłówka');
    const cmp = C.compareStarts({ nav: { transferSize: 1000, responseStart: 100, loadEventEnd: 900 }, resources: [{ transferSize: 9000, encodedBodySize: 9000 }], fcp: 500, lcp: 800, mode: 'cleared' }, { nav: { transferSize: 1000, responseStart: 40, loadEventEnd: 400 }, resources: [{ transferSize: 0, encodedBodySize: 9000 }], fcp: 300, lcp: 350 });
    assertTrue(cmp.savedPct === 90 && cmp.diff.cached === 1 && cmp.diff.load === -500 && cmp.coldMode === 'cleared', 'F-CCH-06: zimny vs ciepły — bajty zaoszczędzone, trafienia, load');
  }

  suite('v1.1.0 — shared/seo/cookies.js + cookiePatterns.js (F-CKI-01…04)');
  {
    const { IonSEO } = loadContentScripts('<p>x</p>', PURE);
    const K = IonSEO.Cookies;
    const CP = IonSEO.CookiePatterns;
    assertDeepEqual([['_ga', 'a.pl'], ['_fbp', 'a.pl'], ['PHPSESSID', 'a.pl'], ['CookieConsent', 'a.pl'], ['lang', 'a.pl'], ['id', 'a.pl'], ['IDE', '.doubleclick.net']].map(([n, d]) => CP.classify(n, d).category), ['analytics', 'marketing', 'necessary', 'necessary', 'functional', 'unknown', 'marketing'], 'klasyfikacja wzorcami; ogólne nazwy (id) tylko na domenie dostawcy');
    assertTrue(CP.VERSION >= 1 && /^\d{4}-\d{2}-\d{2}$/.test(CP.DATE), 'baza wzorców wersjonowana z datą');
    const A = K.analyze({ source: 'api', url: 'https://sklep.pl/p?PHPSESSID=1', urls: ['https://sklep.pl/p?PHPSESSID=1'], cookies: COOKIES.concat([{ name: 'sid', value: 'x', domain: 'sklep.pl', hostOnly: true, path: '/', secure: true, httpOnly: false, sameSite: 'lax', session: true }, { name: 'big', value: 'x'.repeat(5000), domain: 'sklep.pl', hostOnly: true, path: '/', secure: true, sameSite: 'lax', session: true }, { name: 'big2', value: 'y'.repeat(4000), domain: 'sklep.pl', hostOnly: true, path: '/', secure: true, sameSite: 'lax', session: true }]) });
    const byName = (n) => A.rows.find((r) => r.name === n);
    assertTrue(byName('PHPSESSID').first && !byName('IDE').first && byName('PHPSESSID').httpOnly, '1st / 3rd party, HttpOnly z chrome.cookies');
    assertEqual(byName('PHPSESSID').masked, '••••••••', 'wartość zamaskowana (maks. 8 kropek)');
    assertDeepEqual(byName('_ga').findings.map((f) => f.id), ['cki-no-secure', 'cki-no-samesite', 'cki-long-tracking'], '_ga: brak Secure na https, brak SameSite, > 13 mies. (śledzące)');
    assertTrue(byName('sid').findings.some((f) => f.id === 'cki-session-no-httponly') && byName('big').findings.some((f) => f.id === 'cki-too-big'), 'sesja bez HttpOnly, ciasteczko > 4096 B');
    assertTrue(A.findings.some((f) => f.id === 'cki-url-session') && A.findings.some((f) => f.id === 'cki-header-big'), 'identyfikator sesji w URL i nagłówek Cookie > 8 KB');
    assertTrue(!JSON.stringify(K.redact(A.rows)).includes(SECRET) && !JSON.stringify(A.findings).includes(SECRET), 'redact() i problemy bez wartości');
    const D = K.analyze({ source: 'document', url: 'https://sklep.pl/', cookies: K.parseDocumentCookie('a=1; b=x=y; c') });
    assertDeepEqual(D.rows.map((r) => [r.name, r.httpOnly, r.secure]), [['a', false, null], ['b', false, null], ['c', false, null]], 'document.cookie: tylko nazwa=wartość, atrybuty nieznane');
    assertTrue(D.findings.some((f) => f.id === 'cki-document-mode'), 'ostrzeżenie o trybie bez HttpOnly');
    const set = K.toSetDetails(COOKIES[0]);
    assertDeepEqual([set.url, set.httpOnly, set.sameSite, 'domain' in set], ['https://sklep.pl/', true, 'lax', false], 'przywrócenie 1:1 (host-only bez domain, HttpOnly)');
    const imp = K.validateImport(JSON.stringify(K.exportJson(COOKIES, 'https://sklep.pl/')), 'https://sklep.pl/');
    assertTrue(imp.ok && imp.cookies.length === 2 && imp.skipped.length === 1 && imp.skipped[0].reason === 'ckiSkipDomain', 'import: tylko ciasteczka serwisu strony (doubleclick pominięty)');
    assertEqual(K.validateImport('{x', 'https://sklep.pl/').error, 'ckiImportBadJson', 'import: zły JSON');
    assertTrue(K.validateImport([{ name: '__Host-x', value: '1', path: '/a', secure: true }], 'https://sklep.pl/').skipped[0].reason === 'ckiSkipPrefix', 'import: prefiks __Host- wymaga ścieżki /');
  }

  suite('Panel — Zasoby (bez sieci), Cache (nagłówki na kliknięcie), eksport HAR-lite');
  {
    const browser = createFakeBrowser({ pages: PAGES, granted: ['https://sklep.pl/*'] });
    const tabId = await browser.openTab(PAGE_URL);
    const { doc, P, blobs, readBlob } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza strony');
    const fetchesBefore = browser.fetchLog.length;
    P.switchView('resources');
    assertTrue(await waitFor(() => P.resFor()), 'otwarcie zakładki Zasoby → odczyt (content/resScan.js na żądanie)');
    assertEqual(browser.fetchLog.length, fetchesBefore, 'zasoby bez żadnego żądania sieciowego');
    const chips = doc.getElementById('res-chips').textContent;
    assertTrue(chips.includes('Żądania: 6') && chips.includes('Rozmiar nieznany: 1'), 'chipy: żądania, nieznany rozmiar', chips);
    assertTrue(doc.getElementById('res-list-note').textContent.includes('v2'), 'wersja i data listy domen w UI (v2 od v1.2.0)');
    assertTrue(P.allFindings(P.state.analysis).some((f) => f.id === 'res-blocking'), 'problemy zasobów w liście problemów strony');
    const row = [...doc.querySelectorAll('#res-waterfall .ion-wf-row')].find((li) => li.textContent.includes('hero.jpg'));
    row.click();
    const tw = browser.tabWindow(tabId);
    assertTrue(await waitFor(() => tw.IonSEO.Highlighter.state().counts.resources === 1), 'klik zasobu w wodospadzie → podświetlenie elementu na stronie');
    doc.querySelector('[data-export-bar="requests"] [data-format="csv"]').click();
    assertTrue(await waitFor(() => blobs.length === 1), 'eksport CSV listy żądań');
    const csv = await readBlob(blobs[0]);
    assertTrue(csv.includes('hero.jpg') && csv.includes('googletagmanager'), 'CSV: żądania z wodospadu');
    doc.querySelector('[data-export-bar="resReport"] [data-format="md"]').click();
    assertTrue(await waitFor(() => blobs.length === 2), 'eksport Markdown raportu zasobów');
    const md = await readBlob(blobs[1]);
    assertTrue(md.includes('# Raport zasobów') && md.includes('## Budżety') && md.includes('www.googletagmanager.com'), 'Markdown: podsumowanie, budżety, domeny zewnętrzne');
    doc.querySelector('[data-export-bar="resReport"] [data-format="json"]').click();
    assertTrue(await waitFor(() => blobs.length === 3), 'eksport JSON');
    const json = JSON.parse(await readBlob(blobs[2]));
    assertTrue(json.format === 'ion-seo-resources' && json.requests.length === 6 && json.comment.includes('HAR-lite'), 'JSON HAR-lite z uczciwym komentarzem o ograniczeniach');

    P.switchView('cache');
    assertTrue(await waitFor(() => (!P.state.scan ? (P.analyze(), null) : P.cacheFor() || (P.cacheRead(), null))), 'zakładka Cache: odczyt z Resource Timing');
    assertTrue(doc.getElementById('cache-chips').textContent.includes('z cache: 1'), 'F-CCH-02: zasób z cache', doc.getElementById('cache-chips').textContent);
    const f0 = browser.fetchLog.length;
    await P.cacheCheckHeaders();
    const heads = browser.fetchLog.slice(f0);
    assertTrue(heads.length >= 3 && heads.every((f) => f.url.startsWith('https://sklep.pl/')), 'nagłówki tylko po kliknięciu, ta sama domena; GTM (bez zgody) pominięte', heads.map((h) => h.url).join(' '));
    assertTrue(heads.some((f) => f.init && f.init.method === 'HEAD') && heads.every((f) => !f.init || f.init.credentials !== 'include'), 'HEAD bez cookies');
    const ids = P.cacheFor().analysis.findings.map((f) => f.id);
    assertTrue(ids.includes('cch-static-short') && ids.includes('cch-static-no-store'), 'F-CCH-03: krótki cache CSS, no-store obrazu', ids.join(','));
    const audit = P.auditFor();
    assertEqual(audit.results.find((r) => r.id === 'cch-static').status, 'warn', 'reguła audytu „Zasoby statyczne z długim cache” z danych zakładki');
    assertEqual(audit.results.find((r) => r.id === 'res-compression').status, 'fail', 'reguła audytu kompresji z danych Zasobów');
    assertEqual(audit.results.find((r) => r.id === 'cki-secure').status, 'na', 'reguły ciasteczek bez odczytu = „brak danych”');
    doc.getElementById('btn-cache-reload').click();
    assertTrue(await waitFor(() => browser.stats.reloadOpts.some((o) => o.bypassCache === true)), 'F-CCH-04: „Przeładuj bez cache” = tabs.reload({bypassCache:true}) bez uprawnień');
    assertTrue(!doc.getElementById('cache-perm').classList.contains('ion-hidden') && doc.getElementById('cache-clear-cache').disabled, 'bez browsingData: baner zgody i HTTP cache niedostępne');
  }

  suite('Panel — Ciasteczka: document.cookie, opt-in, maskowanie, usunięcie i przywrócenie HttpOnly');
  {
    const browser = createFakeBrowser({ pages: PAGES, granted: ['https://sklep.pl/*'], cookies: COOKIES });
    const tabId = await browser.openTab(PAGE_URL);
    const sw = loadServiceWorker(browser);
    const { doc, P, blobs, readBlob } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('cookies');
    assertTrue(await waitFor(() => P.cookiesFor()), 'odczyt ciasteczek');
    assertEqual(P.cookiesFor().source, 'document', 'bez uprawnienia: tryb document.cookie');
    assertTrue(doc.getElementById('cki-mode').textContent.includes('HttpOnly') && !doc.getElementById('cki-perm').classList.contains('ion-hidden'), 'ostrzeżenie o braku HttpOnly + przycisk opt-in');
    assertTrue(!browser.api.cookies, 'chrome.cookies nie istnieje bez uprawnienia');
    doc.getElementById('btn-cki-perm').click();
    assertTrue(await waitFor(() => P.cookiesFor() && P.cookiesFor().source === 'api'), 'opt-in jednym kliknięciem → chrome.cookies');
    assertDeepEqual(browser.stats.apiRequests.at(-1), ['cookies'], 'prośba wyłącznie o „cookies” (+ zgoda na domenę karty)');
    const names = P.cookiesFor().analysis.rows.map((r) => r.name).sort();
    assertDeepEqual(names, ['PHPSESSID', '_ga'], 'pełna lista serwisu (HttpOnly widoczne), doubleclick bez zgody niewidoczny');
    assertTrue(!doc.getElementById('cki-table').textContent.includes(SECRET), 'wartości domyślnie zamaskowane');
    doc.querySelector('[data-ck-show^="sklep.pl|/|PHPSESSID"]').click();
    assertTrue(await waitFor(() => doc.getElementById('cki-table').textContent.includes(SECRET)), '„Pokaż” odsłania wartość jednego ciasteczka');
    doc.querySelector('[data-ck-show^="sklep.pl|/|PHPSESSID"]').click();
    assertTrue(await waitFor(() => !doc.getElementById('cki-table').textContent.includes(SECRET)), '„Ukryj” maskuje ponownie');
    assertTrue(P.auditFor().results.find((r) => r.id === 'cki-secure').status === 'fail', 'audyt F-CKI-03: _ga bez Secure na https → reguła „Secure”');
    // Wyczyść ciasteczka tej domeny: potwierdzenie → kopia w storage.session → usunięcie.
    assertTrue(doc.getElementById('btn-cki-clear').textContent.includes('(2)'), 'przycisk z liczbą ciasteczek');
    doc.getElementById('btn-cki-clear').click();
    assertTrue(await waitFor(() => doc.querySelector('#cki-confirm [data-confirm="yes"]')), 'potwierdzenie przed usunięciem');
    assertEqual(browser.cookieJar.size, 3, 'przed potwierdzeniem nic nie usunięto');
    doc.querySelector('#cki-confirm [data-confirm="yes"]').click();
    assertTrue(await waitFor(() => [...browser.cookieJar.values()].filter((c) => c.domain.endsWith('sklep.pl')).length === 0), 'po potwierdzeniu: ciasteczka serwisu usunięte (także HttpOnly)');
    assertTrue([...browser.cookieJar.values()].some((c) => c.name === 'IDE'), 'ciasteczko innej domeny nietknięte');
    assertTrue(JSON.stringify(browser.session.data.ionseo_cookie_undo || {}).includes(SECRET), 'kopia do cofnięcia z wartościami — w storage.session');
    assertTrue(!JSON.stringify(browser.local.data).includes(SECRET), 'wartość NIGDY w storage.local');
    assertTrue(await waitFor(() => !doc.getElementById('cki-undo').classList.contains('ion-hidden')), 'baner „Cofnij ostatnią operację”');
    doc.getElementById('btn-cki-undo').click();
    assertTrue(await waitFor(() => { const c = [...browser.cookieJar.values()].find((x) => x.name === 'PHPSESSID'); return c && c.httpOnly && c.secure && c.value === SECRET && c.sameSite === 'lax'; }), 'cofnięcie: HttpOnly przywrócone z tymi samymi atrybutami i wartością');
    assertTrue(await waitFor(() => !browser.session.data.ionseo_cookie_undo), 'po cofnięciu kopia usunięta');
    // Edycja jednego ciasteczka.
    await waitFor(() => doc.querySelector('[data-ck-edit^=".sklep.pl|/|_ga"]'));
    doc.querySelector('[data-ck-edit^=".sklep.pl|/|_ga"]').click();
    doc.getElementById('cki-f-value').value = 'GA1.2.nowa';
    doc.getElementById('cki-f-secure').checked = true;
    doc.getElementById('btn-cki-f-save').click();
    assertTrue(await waitFor(() => { const c = [...browser.cookieJar.values()].find((x) => x.name === '_ga'); return c && c.value === 'GA1.2.nowa' && c.secure; }), 'edycja: nowa wartość i Secure');
    // Eksport tabeli bez wartości, eksport JSON z wartościami tylko po potwierdzeniu.
    doc.querySelector('[data-export-bar="cookies"] [data-format="csv"]').click();
    assertTrue(await waitFor(() => blobs.length === 1), 'eksport tabeli ciasteczek');
    const csv = await readBlob(blobs[0]);
    assertTrue(csv.includes('PHPSESSID') && !csv.includes(SECRET), 'CSV bez wartości');
    doc.getElementById('btn-cki-export').click();
    assertTrue(await waitFor(() => doc.querySelector('#cki-import-confirm [data-confirm="yes"]')), 'eksport JSON z wartościami → ostrzeżenie i potwierdzenie');
    doc.querySelector('#cki-import-confirm [data-confirm="yes"]').click();
    assertTrue(await waitFor(() => blobs.length === 2), 'plik JSON zapisany po potwierdzeniu');
    const exported = JSON.parse(await readBlob(blobs[1]));
    assertTrue(exported.format === 'ion-seo-cookies' && exported.cookies.some((c) => c.value === SECRET), 'JSON zawiera wartości (opisane w ostrzeżeniu)');
    // Import (np. z wcześniejszego eksportu) — z potwierdzeniem i kopią.
    for (const k of [...browser.cookieJar.keys()]) if (k.includes('sklep.pl')) browser.cookieJar.delete(k);
    const pImport = P.cookiesImportText(JSON.stringify(exported));
    assertTrue(await waitFor(() => doc.querySelector('#cki-import-confirm [data-confirm="yes"]')), 'import: potwierdzenie z liczbą');
    doc.querySelector('#cki-import-confirm [data-confirm="yes"]').click();
    await pImport;
    assertTrue([...browser.cookieJar.values()].some((c) => c.name === 'PHPSESSID' && c.httpOnly && c.value === SECRET), 'import przywraca HttpOnly');
    assertTrue(!JSON.stringify(browser.local.data).includes(SECRET), 'po wszystkich operacjach wartości dalej NIE ma w storage.local');
    sw.cleanup();
    void tabId;
  }

  suite('Panel — tryb czysty (F-CKI-05) i czyszczenie danych domeny z browsingData (F-CCH-04)');
  {
    const browser = createFakeBrowser({ pages: PAGES, granted: ['https://sklep.pl/*'], cookies: COOKIES, grantedApis: ['cookies', 'browsingData'] });
    const tabId = await browser.openTab(PAGE_URL);
    let sw = loadServiceWorker(browser);
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('cookies');
    assertTrue(await waitFor(() => P.cookiesFor() && P.cookiesFor().source === 'api'), 'uprawnienie już jest → tryb pełny');
    const run = P.cleanRun();
    assertTrue(await waitFor(() => doc.querySelector('#clean-confirm [data-confirm="yes"]')), 'tryb czysty: potwierdzenie przed czymkolwiek');
    doc.querySelector('#clean-confirm [data-confirm="yes"]').click();
    const res = await run;
    assertTrue(res && res.before.cookies === 2 && res.after.cookies === 0, 'przed: 2 ciasteczka serwisu, po: 0', JSON.stringify(res && [res.before.cookies, res.after.cookies]));
    assertTrue(browser.stats.browsingData.some((b) => JSON.stringify(b.options.origins) === '["https://sklep.pl"]' && b.types.cache && b.types.localStorage), 'browsingData tylko dla originu karty (cache + magazyny)');
    assertTrue(browser.stats.browsingData.every((b) => !b.types.cookies), 'ciasteczka NIE przez browsingData (czyściłoby całą domenę rejestrową) — przez chrome.cookies');
    assertTrue(doc.querySelectorAll('#clean-compare tr').length >= 9, 'tabela porównania przed/po');
    assertTrue(JSON.stringify(browser.session.data.ionseo_clean_backup || {}).includes(SECRET) && !JSON.stringify(browser.local.data).includes(SECRET), 'kopia trybu czystego w storage.session, nie w storage.local');
    const restore = P.cleanRestore();
    assertTrue(await waitFor(() => doc.querySelector('#clean-confirm [data-confirm="yes"]')), 'przywrócenie: potwierdzenie');
    doc.querySelector('#clean-confirm [data-confirm="yes"]').click();
    await restore;
    assertTrue([...browser.cookieJar.values()].some((c) => c.name === 'PHPSESSID' && c.httpOnly && c.value === SECRET) && !browser.session.data.ionseo_clean_backup, 'przywrócono ciasteczka (HttpOnly), kopia skasowana');
    // F-CCH-04 w zakładce Cache: wybrane typy, potwierdzenie, origin karty.
    await waitFor(() => P.state.analysis && !P.state.analyzing);
    P.switchView('cache');
    await waitFor(() => !doc.getElementById('cache-clear-cache').disabled);
    doc.getElementById('cache-clear-indexedDB').checked = true;
    const n0 = browser.stats.browsingData.length;
    const clr = P.cacheClear();
    assertTrue(await waitFor(() => doc.querySelector('#cache-confirm [data-confirm="no"]')), 'czyszczenie: potwierdzenie');
    doc.querySelector('#cache-confirm [data-confirm="no"]').click();
    await clr;
    assertEqual(browser.stats.browsingData.length, n0, '„Anuluj” = nic nie wyczyszczono');
    const clr2 = P.cacheClear();
    await waitFor(() => doc.querySelector('#cache-confirm [data-confirm="yes"]'));
    doc.querySelector('#cache-confirm [data-confirm="yes"]').click();
    await clr2;
    assertTrue(browser.stats.browsingData.length === n0 + 1 && browser.stats.browsingData.at(-1).types.indexedDB && browser.stats.browsingData.at(-1).types.cache, 'po „Tak”: HTTP cache + IndexedDB originu karty');
    sw.cleanup();
    void tabId;
  }

  suite('„Wyłącz JS na tej karcie” (F-DEV-06): reguła sesyjna DNR, cofnięcie, restart, oddanie uprawnienia');
  {
    const JS_URL = 'https://sklep.pl/js';
    const pages = { [JS_URL]: { html: '<html><head><title>NOJS</title><script>document.title = "JS"</script></head><body><noscript><p>bez js</p></noscript><h1>x</h1></body></html>', scripts: true } };
    const browser = createFakeBrowser({ pages, granted: ['https://sklep.pl/*'] });
    const tabId = await browser.openTab(JS_URL);
    let sw = loadServiceWorker(browser);
    assertEqual(browser.tabWindow(tabId).document.title, 'JS', 'przed: JS strony działa');
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('tools');
    assertTrue(!browser.api.declarativeNetRequest, 'API DNR nie istnieje bez uprawnienia');
    doc.getElementById('btn-jsoff').click();
    assertTrue(await waitFor(() => browser.dnrRules.size === 1), 'klik → uprawnienie w geście + reguła sesyjna');
    assertDeepEqual(browser.stats.apiRequests.at(-1), ['declarativeNetRequestWithHostAccess'], 'prośba o declarativeNetRequestWithHostAccess (+ zgoda na domenę)');
    const rule = [...browser.dnrRules.values()][0];
    assertTrue(rule.condition.tabIds[0] === tabId && rule.action.responseHeaders[0].operation === 'append' && rule.action.responseHeaders[0].value === "script-src 'none'", 'reguła: tylko ta karta, append CSP script-src \'none\' (polityka strony zostaje)');
    assertTrue(await waitFor(() => browser.tabWindow(tabId) && browser.tabWindow(tabId).document.title === 'NOJS'), 'po przeładowaniu: JS strony się nie wykonał');
    assertTrue(await waitFor(() => browser.badges.get(tabId) && browser.badges.get(tabId).text === 'NOJS'), 'wskaźnik na ikonie (badge NOJS)');
    assertTrue(await waitFor(() => !doc.getElementById('jsoff-bar').classList.contains('ion-hidden')), 'wskaźnik w panelu');
    doc.getElementById('btn-jsoff-bar-on').click();
    assertTrue(await waitFor(() => browser.dnrRules.size === 0), 'pasek „Włącz JS” → reguła usunięta');
    assertTrue(await waitFor(() => browser.tabWindow(tabId) && browser.tabWindow(tabId).document.title === 'JS'), 'po przeładowaniu JS działa');
    // Zamknięcie karty = automatyczne cofnięcie.
    const r = await toSw(browser, { type: 'ionseo/jsoff-set', tabId, on: true });
    assertTrue(r.ok && browser.dnrRules.size === 1, 'włączenie z SW (komunikat od panelu)');
    await browser.api.tabs.remove(tabId);
    assertTrue(await waitFor(() => browser.dnrRules.size === 0), 'zamknięcie karty → reguła usunięta (tabs.onRemoved)');
    // Wyłączenie uprawnienia w Ustawieniach: najpierw reguły, potem permissions.remove.
    const tab2 = await browser.openTab(JS_URL);
    await toSw(browser, { type: 'ionseo/jsoff-set', tabId: tab2, on: true });
    assertEqual(browser.dnrRules.size, 1, 'reguła dla nowej karty');
    const reset = await toSw(browser, { type: 'ionseo/jsoff-reset' });
    assertTrue(reset.ok && browser.dnrRules.size === 0, 'JSOFF_RESET (przed permissions.remove) zdejmuje wszystkie reguły');
    sw.cleanup();
  }
  {
    // Chromium (spike D-114): uprawnienie przyznane w trakcie działania — updateSessionRules wisi do restartu wtyczki.
    const JS_URL = 'https://sklep.pl/js';
    const browser = createFakeBrowser({ pages: { [JS_URL]: '<title>x</title>' }, granted: ['https://sklep.pl/*'], dnrHangUntilReload: true });
    const tabId = await browser.openTab(JS_URL);
    let sw = loadServiceWorker(browser);
    await browser.api.permissions.request({ permissions: ['declarativeNetRequestWithHostAccess'] });
    const t0 = Date.now();
    const r = await toSw(browser, { type: 'ionseo/jsoff-set', tabId, on: true });
    assertTrue(r && r.ok === false && r.error === 'restart' && Date.now() - t0 >= 2900, 'brak odpowiedzi Chrome przez 3 s → „restart” (bez udawania, że działa)');
    assertEqual(browser.session.data.ionseo_jsoff_restart, true, 'flaga „uruchom ponownie” w storage.session');
    browser.reloadExtension();
    sw.cleanup();
    sw = loadServiceWorker(browser);
    const r2 = await toSw(browser, { type: 'ionseo/jsoff-set', tabId, on: true });
    assertTrue(r2.ok && browser.dnrRules.size === 1, 'po ponownym uruchomieniu wtyczki reguła działa');
    sw.cleanup();
  }

  suite('Ustawienia — uprawnienia opcjonalne v1.1.0 (opt-in, permissions.remove, moduły)');
  {
    const browser = createFakeBrowser({ granted: [], grantedApis: ['cookies'] });
    let sw = loadServiceWorker(browser);
    const { bootOptions } = require('./options.test.js');
    const o = await bootOptions(browser);
    const box = (p) => o.doc.getElementById(`opt-perm-${p}`);
    assertTrue(await waitFor(() => box('cookies') && box('cookies').checked && !box('browsingData').checked && !box('declarativeNetRequestWithHostAccess').checked), 'stan przełączników z chrome.permissions');
    box('browsingData').click();
    assertTrue(await waitFor(() => browser.hasApi('browsingData')), 'włączenie browsingData = permissions.request');
    box('cookies').click();
    assertTrue(await waitFor(() => !browser.hasApi('cookies')), 'wyłączenie cookies = permissions.remove');
    await o.O.setModule('cache', false);
    assertTrue(await waitFor(() => !browser.hasApi('browsingData')), 'wyłączenie modułu Cache oddaje browsingData');
    sw.cleanup();
  }
};
