/*
 * v1.2.0 — HAR 1.2 (F-HAR-01…04) i nagłówki cache przez webRequest (F-CCH-01):
 *  - czysta logika shared/seo/har.js: build (HAR z ograniczeniami i pełny),
 *    zgodność z HAR 1.2, redakcja (domyślnie ON), import z walidacją i
 *    ZŁOŚLIWE pliki (rozmiar, głębokość, __proto__/constructor, javascript:,
 *    tysiące nagłówków, NaN, BOM), analiza (zasoby, cache, ciasteczka bez
 *    wartości), porównanie;
 *  - background/harCapture.js na fałszywej przeglądarce: tylko uzbrojona karta
 *    w zakresie zgody, redakcja nagłówków przy zapisie, przekierowania jako
 *    osobne wpisy, tylko storage.session;
 *  - panel: nagranie (ten sam recorder co mapa AJAX) z nagłówkami z SW,
 *    zapis .har z redakcją i bez (potwierdzenie), import, porównanie, Cache:
 *    „Odczytaj nagłówki wszystkich zasobów”.
 */
const fs = require('fs');
const path = require('path');
const { suite, assertEqual, assertTrue, assertDeepEqual, loadContentScripts } = require('./helpers');
const { createFakeBrowser, loadServiceWorker, waitFor, sleep } = require('./fakeBrowser');
const { bootPanel } = require('./popup.test.js');
const { API, GRAPHQL } = require('./server/ajaxServer');

const ROOT = path.join(__dirname, '..');
const PURE = ['shared/seo/perf.js', 'shared/seo/thirdParty.js', 'shared/seo/resources.js', 'shared/seo/cacheAudit.js', 'shared/seo/cookiePatterns.js', 'shared/seo/cookies.js', 'shared/seo/netRecords.js', 'shared/seo/har.js'];
const T0 = Date.UTC(2026, 11, 20, 12, 0, 0);
const TOKEN = 'tok-SEKRET-123';

// Minimalny walidator HAR 1.2 (pola wymagane i typy wg specyfikacji W3C/Softwareishard).
function harErrors(har) {
  const err = [];
  const L = har && har.log;
  if (!L || L.version !== '1.2' || !L.creator || typeof L.creator.name !== 'string' || !Array.isArray(L.entries)) return ['log'];
  for (const p of L.pages || []) if (!p.id || !p.startedDateTime || typeof p.title !== 'string' || !p.pageTimings) err.push('page');
  for (const [i, e] of L.entries.entries()) {
    const bad = (x) => err.push(`${i}:${x}`);
    if (Number.isNaN(Date.parse(e.startedDateTime))) bad('startedDateTime');
    if (typeof e.time !== 'number' || e.time < 0) bad('time');
    for (const k of ['method', 'url', 'httpVersion']) if (typeof e.request[k] !== 'string') bad(`request.${k}`);
    for (const k of ['cookies', 'headers', 'queryString']) if (!Array.isArray(e.request[k])) bad(`request.${k}`);
    if (typeof e.request.headersSize !== 'number' || typeof e.request.bodySize !== 'number') bad('request.sizes');
    if (typeof e.response.status !== 'number' || typeof e.response.statusText !== 'string' || typeof e.response.httpVersion !== 'string') bad('response.status');
    if (!Array.isArray(e.response.cookies) || !Array.isArray(e.response.headers)) bad('response.lists');
    if (!e.response.content || typeof e.response.content.size !== 'number' || e.response.content.size < 0 || typeof e.response.content.mimeType !== 'string') bad('content');
    if (typeof e.response.redirectURL !== 'string') bad('redirectURL');
    if (!e.cache || typeof e.cache !== 'object') bad('cache');
    for (const k of ['send', 'wait', 'receive']) if (typeof e.timings[k] !== 'number' || e.timings[k] < 0) bad(`timings.${k}`);
    for (const k of ['blocked', 'dns', 'connect', 'ssl']) if (typeof e.timings[k] !== 'number' || e.timings[k] < -1) bad(`timings.${k}`);
  }
  return err;
}

const RES = {
  timeOrigin: T0,
  nav: { name: 'https://sklep.test/produkt', initiatorType: 'navigation', transferSize: 12000, encodedBodySize: 11500, decodedBodySize: 40000, requestStart: 5, responseStart: 80, responseEnd: 120, duration: 500, loadEventEnd: 480, domContentLoadedEventEnd: 300 },
  resources: [
    { name: 'https://sklep.test/style.css', initiatorType: 'link', transferSize: 8300, encodedBodySize: 8000, decodedBodySize: 30000, startTime: 90, duration: 40, requestStart: 95, responseStart: 110, responseEnd: 130, responseStatus: 200 },
    { name: `https://sklep.test/api/koszyk?token=${TOKEN}&email=jan%40example.com`, initiatorType: 'fetch', transferSize: 600, encodedBodySize: 300, decodedBodySize: 300, startTime: 200, duration: 30, requestStart: 205, responseStart: 220, responseEnd: 230 },
    { name: 'https://www.googletagmanager.com/gtm.js?id=GTM-X', initiatorType: 'script', transferSize: 0, encodedBodySize: 0, decodedBodySize: 0, startTime: 100, duration: 200 },
    { name: 'https://cdn.sklep.test/logo.png', initiatorType: 'img', transferSize: 0, encodedBodySize: 5000, decodedBodySize: 5000, startTime: 150, duration: 2, deliveryType: 'cache' },
  ],
};
const RECORDS = [
  { id: 'n1', kind: 'fetch', method: 'POST', url: `https://sklep.test/api/koszyk?token=${TOKEN}&email=jan%40example.com`, start: 200, headersAt: 220, end: 230, status: 201, contentType: 'application/json', headers: { authorization: '[redacted]', 'content-type': 'application/json' }, body: '{"klient":"jan@example.com","pozycje":3}', size: 40, source: 'hook' },
  { id: 'n2', kind: 'ws', method: 'WS', url: 'wss://sklep.test/live', start: 300, headersAt: 310, end: 900, status: 101, contentType: 'websocket', headers: {}, source: 'hook' },
];

const WR = [
  { url: 'http://sklep.test/produkt', method: 'GET', type: 'main_frame', start: T0, sendAt: T0 + 1, firstByteAt: T0 + 20, end: T0 + 21, status: 301, statusLine: 'HTTP/1.1 301 Moved Permanently', requestHeaders: [{ name: 'User-Agent', value: 'X' }], responseHeaders: [{ name: 'Location', value: 'https://sklep.test/produkt' }], redirectUrl: 'https://sklep.test/produkt', redirected: true },
  { url: 'https://sklep.test/produkt', method: 'GET', type: 'main_frame', start: T0 + 21, sendAt: T0 + 22, firstByteAt: T0 + 80, end: T0 + 120, status: 200, statusLine: 'HTTP/1.1 200 OK', requestHeaders: [{ name: 'Accept', value: 'text/html' }], responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }, { name: 'Cache-Control', value: 'no-cache' }], ip: '127.0.0.1' },
  { url: 'https://sklep.test/style.css', method: 'GET', type: 'stylesheet', start: T0 + 90, sendAt: T0 + 95, firstByteAt: T0 + 110, end: T0 + 130, status: 200, statusLine: 'HTTP/1.1 200 OK', requestHeaders: [{ name: 'Authorization', value: '[redacted]' }], responseHeaders: [{ name: 'Content-Type', value: 'text/css' }, { name: 'Cache-Control', value: 'public, max-age=60' }, { name: 'Vary', value: 'User-Agent' }] },
  { url: `https://sklep.test/api/koszyk?token=${TOKEN}&email=jan%40example.com`, method: 'POST', type: 'xmlhttprequest', start: T0 + 200, sendAt: T0 + 202, firstByteAt: T0 + 220, end: T0 + 230, status: 201, statusLine: 'HTTP/1.1 201 Created', requestHeaders: [], responseHeaders: [{ name: 'Content-Type', value: 'application/json' }] },
];

function devtoolsHar(extra = {}) {
  const e = (url, mime, opts = {}) => Object.assign({
    pageref: 'page_1', startedDateTime: new Date(T0 + (opts.at || 0)).toISOString(), time: opts.time || 50,
    request: { method: 'GET', url, httpVersion: 'http/2.0', headers: opts.reqHeaders || [], queryString: [], cookies: [], headersSize: -1, bodySize: 0 },
    response: { status: opts.status || 200, statusText: '', httpVersion: 'http/2.0', headers: opts.headers || [], cookies: opts.cookies || [], content: { size: opts.size || 1000, mimeType: mime, text: opts.text }, redirectURL: '', headersSize: -1, bodySize: opts.body === undefined ? 800 : opts.body },
    cache: {}, timings: { blocked: 1, dns: 2, connect: 3, ssl: 1, send: 0.5, wait: 20, receive: 5 }, _resourceType: opts.type, _transferSize: opts.transfer,
  }, opts.top || {});
  return {
    log: Object.assign({
      version: '1.2', creator: { name: 'WebInspector', version: '537.36' },
      pages: [{ startedDateTime: new Date(T0).toISOString(), id: 'page_1', title: 'https://sklep.test/', pageTimings: { onContentLoad: 300, onLoad: 500 } }],
      entries: [
        e('https://sklep.test/', 'text/html', { type: 'document', transfer: 9000, headers: [{ name: 'cache-control', value: 'max-age=86400' }, { name: 'set-cookie', value: 'sid=WARTOSC-SESJI; Path=/; HttpOnly' }, { name: 'set-cookie', value: '_ga=GA1.2.3; Max-Age=63072000; Domain=sklep.test' }], text: '<html>SEKRETNA TREŚĆ</html>' }),
        e('https://sklep.test/app.3f9a1c2b.js', 'application/javascript', { type: 'script', at: 50, transfer: 50000, size: 120000, body: 49000, headers: [{ name: 'cache-control', value: 'public, max-age=2592000' }] }),
        e('https://sklep.test/hero.jpg', 'image/jpeg', { type: 'image', at: 80, transfer: 300000, headers: [{ name: 'cache-control', value: 'no-store' }] }),
        e('https://www.google-analytics.com/g/collect?v=2&gcs=G100', 'text/plain', { type: 'ping', at: 120, transfer: 100 }),
      ],
    }, extra),
  };
}

module.exports = async function run() {
  const { IonSEO } = loadContentScripts('<p>x</p>', PURE);
  const H = IonSEO.Har;

  suite('v1.2.0 — HAR: build() z ograniczeniami (Resource Timing + hook, F-HAR-01)');
  {
    const har = H.build({ url: 'https://sklep.test/produkt', title: 'Produkt', res: RES, records: RECORDS, version: '1.2.0', limitedComment: 'HAR z ograniczeniami (test)' });
    assertDeepEqual(harErrors(har), [], 'struktura zgodna z HAR 1.2 (pola wymagane, typy, timings ≥ 0 / −1)');
    assertTrue(har.log._ionSeo.limited === true && har.log.comment === 'HAR z ograniczeniami (test)', 'jawne oznaczenie „HAR z ograniczeniami” w log.comment i _ionSeo.limited');
    const L = har.log.entries;
    assertEqual(L.length, 6, 'dokument + 4 zasoby + WebSocket z hooka');
    assertEqual(L[0]._resourceType, 'document', 'pierwszy wpis = dokument');
    const post = L.find((e) => e.request.method === 'POST');
    assertTrue(post && post.response.status === 201 && post.request.headers.some((h) => h.name === 'authorization' && h.value === '[redacted]') && post.response.content.text.includes('jan@example.com'), 'fetch z hooka: metoda, status, nagłówki (zredagowane już w hooku), ciało — przed redakcją');
    const gtm = L.find((e) => /gtm\.js/.test(e.request.url));
    assertTrue(gtm.response.bodySize === -1 && gtm._transferSize === undefined && gtm.response.content.size === 0, 'zasób innej domeny bez TAO: rozmiar nieznany (−1), nie „0 B” transferu');
    assertTrue(L.find((e) => /logo\.png/.test(e.request.url))._fromCache === 'disk', 'zasób z cache oznaczony _fromCache');
    assertTrue(L.find((e) => e._resourceType === 'websocket').response.status === 101, 'WebSocket z hooka jako osobny wpis');
    assertEqual(har.log.pages[0].pageTimings.onLoad, 480, 'pageTimings z Navigation Timing');
  }

  suite('v1.2.0 — HAR: build() z webRequest (pełne nagłówki, przekierowania)');
  {
    const har = H.build({ url: 'https://sklep.test/produkt', res: RES, records: RECORDS, wr: WR, version: '1.2.0', comment: 'pełny' });
    assertDeepEqual(harErrors(har), [], 'zgodny z HAR 1.2');
    const L = har.log.entries;
    assertTrue(!har.log._ionSeo.limited && L.length === 4, 'pełny HAR: lista żądań z webRequest');
    assertTrue(L[0].response.status === 301 && L[0].response.redirectURL === 'https://sklep.test/produkt' && L[0].response.statusText === 'Moved Permanently' && L[0].response.httpVersion === 'HTTP/1.1', 'przekierowanie = osobny wpis (status, statusText, redirectURL)');
    const css = L.find((e) => /style\.css/.test(e.request.url));
    assertTrue(css.response.headers.some((h) => h.name === 'Cache-Control') && css.response.content.size === 30000 && css._transferSize === 8300, 'nagłówki odpowiedzi + rozmiary z Resource Timing');
    assertTrue(css.timings.blocked === 5 && css.timings.wait === 15 && css.timings.receive === 20, 'timings z czasów zdarzeń webRequest');
    assertTrue(L.find((e) => e.request.method === 'POST').response.content.text.includes('pozycje'), 'ciało fetch z hooka dopasowane do wpisu webRequest');
  }

  suite('v1.2.0 — HAR: redakcja przed zapisem (F-HAR-02, domyślnie ON)');
  {
    const har = H.build({ url: 'https://sklep.test/produkt', res: RES, records: RECORDS, wr: WR, version: '1.2.0' });
    const pre = H.preview(har);
    assertTrue(pre.bodies === 1 && pre.urls >= 1 && pre.atCapture.authorization === 1, 'podgląd: treści, adresy z sekretami, nagłówki zredagowane już przy zapisie', JSON.stringify(pre));
    const { har: red, report } = H.redact(har);
    const txt = JSON.stringify(red);
    assertTrue(!txt.includes(TOKEN) && !txt.includes('jan@example.com') && !txt.includes('jan%40example.com') && !txt.includes('pozycje'), 'redakcja: brak tokenu, e-maila w adresie i treści odpowiedzi');
    assertTrue(red.log.entries.every((e) => e.request.cookies.length === 0 && e.response.cookies.length === 0) && red.log._ionSeo.redacted === true, 'ciasteczka wyczyszczone, znacznik redacted');
    assertTrue(red.log.entries.find((e) => e.request.method === 'POST').request.queryString.every((q) => q.value === '[redacted]'), 'queryString odbudowany z zredagowanego adresu');
    assertDeepEqual(harErrors(red), [], 'po redakcji nadal poprawny HAR 1.2');
    assertEqual(report.bodies, 1, 'raport: usunięte treści');
    assertTrue(JSON.stringify(har).includes('pozycje'), 'oryginał (pamięć panelu) bez zmian');
    const off = H.redact(har, { on: false }).har;
    assertTrue(JSON.stringify(off).includes('pozycje') && JSON.stringify(off).includes(TOKEN), 'redakcja wyłączona: treść i adresy zostają');
    assertTrue(!JSON.stringify(off).includes('"Authorization","value":"Bearer'), 'nawet bez redakcji wartości zredagowane przy nagraniu się nie „odredagowują”');
    assertEqual(H.redactUrl('https://x.test/a?jwt=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.abc&q=buty'), 'https://x.test/a?jwt=[redacted]&q=buty', 'JWT w parametrze adresu zredagowany, zwykłe parametry zostają');
  }

  suite('v1.2.0 — HAR: import (F-HAR-03) — poprawny plik z DevTools');
  {
    const res = H.parse(JSON.stringify(devtoolsHar()), { name: 'devtools.har' });
    assertTrue(res.ok && res.har.log.entries.length === 4 && res.har.log._ionSeo.imported, 'wczytany HAR z DevTools');
    assertTrue(res.warnings.some((w) => w.key === 'harWarnBodies') && !JSON.stringify(res.har).includes('SEKRETNA'), 'treść odpowiedzi z importu NIE jest przechowywana (ostrzeżenie)');
    // v1.6.2 (WK-11): dwie osobne asercje zamiast alternatywy „nie ma ALBO jest nagłówek” (prawdziwej zawsze, gdy nagłówek istnieje).
    assertEqual(res.har.log.entries[0].response.headers.filter((h) => h.name.toLowerCase() === 'set-cookie').length, 2, 'Set-Cookie zostaje jako nagłówki (do audytu atrybutów)');
    assertTrue(res.har.log.entries[0].response.cookies.every((c) => !('value' in c) || c.value === '' || !String(c.value).includes('WARTOSC-SESJI')), 'tablica cookies odpowiedzi nie wnosi wartości sesji');
    const A = H.toAnalysis(res.har);
    const R = IonSEO.Resources.analyze(A.scan, {});
    assertTrue(A.url === 'https://sklep.test/' && R.totals.requests === 4 && R.totals.thirdDomains === 1, 'analiza zasobów z importu: dokument, 4 żądania, 1 domena zewnętrzna', JSON.stringify(R.totals));
    assertTrue(R.waterfall.length === 4 && R.waterfall.some((w) => w.known && w.wait > 0), 'wodospad z fazami z timings HAR');
    const C = IonSEO.CacheAudit.analyze(A.cache);
    const ids = C.findings.map((f) => f.id);
    assertTrue(ids.includes('cch-static-no-store') && ids.includes('cch-hashed-not-immutable') && ids.includes('cch-html-long'), 'audyt cache z nagłówków HAR: no-store, hash bez immutable, HTML z długim cache', ids.join(','));
    const K = IonSEO.Cookies.analyze(A.cookies);
    const sid = K.rows.find((r) => r.name === 'sid');
    assertTrue(sid && sid.httpOnly && !sid.secure && K.rows.find((r) => r.name === '_ga').category === 'analytics', 'ciasteczka z Set-Cookie: atrybuty i klasyfikacja');
    assertTrue(!JSON.stringify(K).includes('WARTOSC-SESJI'), 'wartości ciasteczek z importu nie trafiają do analizy');
  }

  suite('v1.2.0 — HAR: złośliwe i zepsute pliki (bez eval, bez prototype pollution, limity)');
  {
    assertEqual(H.parse('{}', { bytes: H.LIMITS.maxBytes + 1 }).error, 'harErrTooBig', 'za duży plik odrzucony przed parsowaniem');
    assertEqual(H.parse('[]').error, 'harErrNoLog', 'tablica zamiast obiektu');
    assertEqual(H.parse('{"log":{"entries":{}}}').error, 'harErrNoEntries', 'entries nie jest tablicą');
    assertEqual(H.parse('{"log": ').error, 'harErrJson', 'uszkodzony JSON');
    assertEqual(H.parse('   ').error, 'harErrEmpty', 'pusty plik');
    const deep = '{"log":{"entries":[],"x":' + '['.repeat(200) + ']'.repeat(200) + '}}';
    assertEqual(H.parse(deep).error, 'harErrDepth', 'zagnieżdżenie 200 poziomów odrzucone przed JSON.parse');
    assertEqual(H.jsonDepth('{"a":"[[[[[[[[[[[[[["}', 5), 1, 'nawiasy w napisach nie liczą się do głębokości');
    const evil = JSON.stringify(devtoolsHar()).replace('"log":{', '"__proto__":{"polluted":"tak"},"constructor":{"prototype":{"polluted2":"tak"}},"log":{"__proto__":{"isAdmin":true},');
    const r1 = H.parse(evil.replace('"request":{', '"__proto__":{"x":1},"request":{"__proto__":{"y":1},'));
    assertTrue(r1.ok && ({}).polluted === undefined && ({}).polluted2 === undefined && ({}).isAdmin === undefined && ({}).x === undefined && ({}).y === undefined, '__proto__ / constructor.prototype w pliku nie zanieczyszczają Object.prototype');
    assertTrue(r1.ok && r1.har.log.isAdmin === undefined && Object.getPrototypeOf(r1.har.log.entries[0].request) === Object.prototype, 'wynik zawiera tylko znane pola (nowe obiekty)');
    const bad = devtoolsHar();
    bad.log.entries.push({ startedDateTime: 'x', request: { url: 'javascript:alert(1)' }, response: {} }, null, 5, { request: { url: 'https://a.test/' }, response: { status: 'NaN' }, startedDateTime: new Date(T0).toISOString(), timings: { wait: 'x', receive: Infinity } });
    bad.log.entries[1].response.headers = Array.from({ length: 5000 }, (_, i) => ({ name: `x-${i}`, value: 'v'.repeat(10) }));
    bad.log.entries[2].request.url = 'https://sklep.test/' + 'a'.repeat(20000);
    const r2 = H.parse(JSON.stringify(bad));
    assertTrue(r2.ok && r2.warnings.some((w) => w.key === 'harWarnSkipped' && w.params[0] === 3) && r2.warnings.some((w) => w.key === 'harWarnHeaders'), 'niepoprawne wpisy (javascript:, null, liczba, zła data) pominięte, ostrzeżenia', JSON.stringify(r2.warnings));
    const e5 = r2.har.log.entries.find((e) => e.request.url === 'https://a.test/');
    assertTrue(e5 && e5.response.status === 0 && e5.timings.wait === 0 && e5.timings.receive === 0, 'NaN / Infinity / napisy w liczbach → wartości bezpieczne');
    assertTrue(r2.har.log.entries.every((e) => e.response.headers.length <= H.LIMITS.maxHeaders && e.request.url.length <= H.LIMITS.maxUrl), 'limity nagłówków i długości adresu');
    const many = devtoolsHar();
    many.log.entries = Array.from({ length: H.LIMITS.maxEntries + 10 }, () => many.log.entries[1]);
    const r3 = H.parse(JSON.stringify(many));
    assertTrue(r3.ok && r3.har.log.entries.length === H.LIMITS.maxEntries && r3.warnings.some((w) => w.key === 'harWarnEntries'), 'limit wpisów z ostrzeżeniem');
    assertTrue(H.parse('\uFEFF' + JSON.stringify(devtoolsHar())).ok, 'BOM na początku pliku akceptowany');
    const ctor = devtoolsHar();
    ctor.log.entries[1].response.headers = [{ name: 'constructor', value: 'x' }, { name: '__proto__', value: 'y' }, { name: 'cache-control', value: 'max-age=1' }];
    ctor.log.entries[2].request.url = 'http://';
    const rc = H.parse(JSON.stringify(ctor));
    const hc = H.toAnalysis(rc.har).cache.headers['https://sklep.test/app.3f9a1c2b.js'].headers;
    assertTrue(hc.constructor === 'x' && hc['cache-control'] === 'max-age=1' && ({}).constructor === Object, 'nagłówki „constructor”/„__proto__” bez kolizji z prototypem (obiekt bez prototypu)');
    assertTrue(rc.har.log.entries.length === 3, 'adres bez hosta („http://”) odrzucony przez new URL');
    assertTrue(H.parse(JSON.stringify(devtoolsHar({ version: '1.0' }))).warnings.some((w) => w.key === 'harWarnVersion'), 'inna wersja HAR → ostrzeżenie, nie błąd');
    assertEqual(H.parse(JSON.stringify({ log: { version: '1.2', entries: [{ startedDateTime: 'x', request: {}, response: {} }] } })).error, 'harErrNoValidEntries', 'brak poprawnych wpisów → błąd');
    assertTrue(!/\beval\(|new Function|innerHTML/.test(fs.readFileSync(path.join(ROOT, 'shared/seo/har.js'), 'utf8')), 'har.js bez eval / new Function / innerHTML');
  }

  suite('v1.2.0 — HAR: porównanie dwóch HAR (F-HAR-04)');
  {
    const a = H.parse(JSON.stringify(devtoolsHar())).har;
    const b2 = devtoolsHar();
    b2.log.entries.splice(2, 1); // bez hero.jpg
    b2.log.entries[1].response.headers = [{ name: 'cache-control', value: 'public, max-age=31536000, immutable' }];
    b2.log.entries.push(JSON.parse(JSON.stringify(b2.log.entries[2])));
    b2.log.entries[3].request.url = 'https://connect.facebook.net/pl_PL/fbevents.js';
    const b = H.parse(JSON.stringify(b2)).har;
    const c = H.compare(a, b);
    assertTrue(c.metrics.requests.a === 4 && c.metrics.requests.b === 4 && c.metrics.transfer.diff < 0, 'metryki: liczba żądań, transfer (różnica)', JSON.stringify(c.metrics.transfer));
    assertDeepEqual(c.thirdAdded, ['connect.facebook.net'], 'nowa domena zewnętrzna');
    assertTrue(c.urlsRemoved === 1 && c.sampleRemoved[0].endsWith('hero.jpg'), 'usunięty adres');
    assertTrue(c.cacheChanges.some((x) => x.url.endsWith('app.3f9a1c2b.js') && /immutable/.test(x.b)), 'zmiana Cache-Control wykryta');
  }

  suite('v1.2.0 — background/harCapture.js: bramka, redakcja przy zapisie, przekierowania, storage.session');
  {
    const browser = createFakeBrowser({ pages: { 'https://sklep.test/': '<title>x</title>' }, granted: ['https://sklep.test/*'], grantedApis: ['webRequest'] });
    browser.local.data.ionseo_settings = { adv: true };
    const sw = loadServiceWorker(browser);
    try {
      const HC = sw.IonSEO.HarCapture;
      await sleep(20);
      assertTrue(HC.isAttached(), 'listenery HAR dodane przy starcie SW (uprawnienie jest)');
      const tabId = await browser.openTab('https://sklep.test/');
      const ev = (name, d) => browser.emitWebRequest(name, Object.assign({ tabId, frameId: 0, timeStamp: Date.now() }, d));
      ev('onBeforeRequest', { requestId: '1', url: 'https://sklep.test/x.css', method: 'GET', type: 'stylesheet' });
      assertEqual(HC.stats.recorded, 0, 'karta nieuzbrojona — nic nie jest zapisywane');
      const st = await new Promise((r) => browser.api.runtime.sendMessage({ type: sw.IonSEO.MSG.HAR_ARM, tabId, purpose: 'har' }, r));
      assertTrue(st && st.armed, 'HAR_ARM z panelu → karta uzbrojona');
      ev('onBeforeRequest', { requestId: '2', url: 'https://sklep.test/stare', method: 'GET', type: 'main_frame' });
      ev('onSendHeaders', { requestId: '2', url: 'https://sklep.test/stare', requestHeaders: [{ name: 'Authorization', value: 'Bearer ' + TOKEN }, { name: 'X-Api-Key', value: TOKEN }, { name: 'Accept', value: 'text/html' }] });
      ev('onBeforeRedirect', { requestId: '2', url: 'https://sklep.test/stare', statusCode: 301, statusLine: 'HTTP/1.1 301', redirectUrl: 'https://sklep.test/', responseHeaders: [{ name: 'Location', value: '/' }] });
      ev('onBeforeRequest', { requestId: '2', url: 'https://sklep.test/', method: 'GET', type: 'main_frame' });
      ev('onCompleted', { requestId: '2', url: 'https://sklep.test/', statusCode: 200, statusLine: 'HTTP/1.1 200 OK', responseHeaders: [{ name: 'Cache-Control', value: 'no-cache' }], fromCache: false });
      browser.emitWebRequest('onBeforeRequest', { requestId: '4', tabId, frameId: 0, timeStamp: Date.now(), url: 'https://obca.test/t.js', method: 'GET', type: 'script' }, true);
      ev('onBeforeRequest', { requestId: '5', tabId: tabId + 99, url: 'https://sklep.test/inna-karta', method: 'GET', type: 'script' });
      assertTrue(await waitFor(() => Object.keys(browser.session.data).some((k) => k === `ionseo_harw_${tabId}`)), 'zapis stanu nagrania w storage.session (debounce)');
      assertTrue(Object.keys(browser.session.data).some((k) => k === `ionseo_harw_${tabId}`) && !JSON.stringify(browser.local.data).includes('ionseo_harw'), 'stan w storage.session (przeżywa uśpienie SW), nic w storage.local');
      const taken = await new Promise((r) => browser.api.runtime.sendMessage({ type: sw.IonSEO.MSG.HAR_TAKE, tabId }, r));
      const urls = taken.entries.map((e) => e.url);
      assertDeepEqual(urls, ['https://sklep.test/stare', 'https://sklep.test/'], 'przekierowanie = dwa wpisy; domena bez zgody i inna karta pominięte', urls.join(' '));
      const h = taken.entries[0].requestHeaders;
      assertTrue(h.find((x) => x.name === 'Authorization').value === '[redacted]' && h.find((x) => x.name === 'X-Api-Key').value === '[redacted]' && h.find((x) => x.name === 'Accept').value === 'text/html', 'Authorization i klucze API zredagowane już przy zapisie');
      assertTrue(!JSON.stringify(browser.session.data).includes(TOKEN), 'token nigdy nie trafia do storage.session');
      assertTrue(!(`ionseo_harw_${tabId}` in browser.session.data), 'po odbiorze przez panel dane skasowane');
      await browser.api.storage.local.set({ ionseo_settings: { adv: false } });
      await sleep(20);
      const st2 = await new Promise((r) => browser.api.runtime.sendMessage({ type: sw.IonSEO.MSG.HAR_STATUS }, r));
      assertTrue(st2 && !st2.active && st2.reason === 'adv-off', 'tryb zaawansowany wyłączony → HAR_STATUS: adv-off');
    } finally {
      sw.cleanup();
    }
  }

  suite('v1.2.0 — panel: HAR — import, analiza, zapis z redakcją i bez, porównanie');
  {
    const browser = createFakeBrowser({ pages: { 'https://sklep.test/': '<title>Sklep</title><h1>Sklep</h1>' }, granted: ['https://sklep.test/*'] });
    await browser.openTab('https://sklep.test/');
    const { doc, P, blobs, readBlob } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('har');
    assertTrue(await waitFor(() => doc.getElementById('har-mode').textContent.includes('HAR z ograniczeniami')), 'bez trybu zaawansowanego: „HAR z ograniczeniami” w UI + powód');
    const file = (obj, name) => ({ name, size: JSON.stringify(obj).length, text: async () => JSON.stringify(obj) });
    const fetches = browser.fetchLog.length;
    await P.harImportFile(file(devtoolsHar(), 'przed.har'));
    assertTrue(doc.getElementById('har-import-status').textContent.includes('Wczytano 4'), 'import: komunikat z liczbą wpisów i ostrzeżeniami', doc.getElementById('har-import-status').textContent);
    assertEqual(browser.fetchLog.length, fetches, 'import bez żadnego żądania sieciowego');
    assertTrue(doc.getElementById('har-chips').textContent.includes('Żądania: 4') && doc.querySelectorAll('#har-wf .ion-hwf-row').length === 4, 'analiza: chipy zasobów i wodospad wczytywania (v1.7.3)');
    // v1.7.3: tabela cache z HAR usunięta (dublowała zakładkę Cache) — Cache-Control jest w szczegółach wiersza wodospadu.
    assertTrue(!doc.getElementById('har-cache') && !doc.getElementById('har-cache-findings'), 'HAR bez powtórzonej tabeli cache');
    assertTrue(doc.getElementById('har-lcp').textContent.includes('nie ma czasu LCP'), 'import z DevTools bez LCP: jawny komunikat w „Ścieżce do LCP”', doc.getElementById('har-lcp').textContent.slice(0, 200));
    assertTrue(doc.getElementById('har-cookies').textContent.includes('sid') && !doc.getElementById('har-cookies').textContent.includes('WARTOSC'), 'ciasteczka z Set-Cookie bez wartości');
    assertTrue(doc.getElementById('har-preview').textContent.includes('Zostanie usunięte'), 'podgląd redakcji przed zapisem');
    doc.getElementById('btn-har-save').click();
    assertTrue(await waitFor(() => blobs.length === 1), 'zapis .har (redakcja domyślnie ON)');
    const saved = JSON.parse(await readBlob(blobs[0]));
    assertTrue(saved.log.version === '1.2' && saved.log._ionSeo.redacted === true, 'plik HAR 1.2, zredagowany');
    assertTrue(browser.stats.downloads.some((d) => /\.har$/.test(d.filename)), 'rozszerzenie .har');
    doc.getElementById('har-redact').checked = false;
    doc.getElementById('har-redact').dispatchEvent(new doc.defaultView.Event('change'));
    assertTrue(doc.getElementById('har-preview').textContent.includes('Redakcja wyłączona'), 'podgląd po wyłączeniu redakcji');
    doc.getElementById('btn-har-save').click();
    assertTrue(await waitFor(() => doc.querySelector('#har-confirm [data-confirm="no"]')), 'zapis bez redakcji → potwierdzenie w panelu');
    doc.querySelector('#har-confirm [data-confirm="no"]').click();
    await sleep(20);
    assertEqual(blobs.length, 1, '„Nie” = nic nie zapisano');
    const after = devtoolsHar();
    after.log.entries.push(JSON.parse(JSON.stringify(after.log.entries[3])));
    after.log.entries[4].request.url = 'https://connect.facebook.net/en_US/fbevents.js';
    await P.harImportFile(file(after, 'po.har'));
    assertTrue(!doc.getElementById('har-compare-card').classList.contains('ion-hidden'), 'dwa HAR-y → porównanie dostępne');
    doc.getElementById('btn-har-compare').click();
    assertTrue(doc.getElementById('har-compare').textContent.includes('connect.facebook.net'), 'porównanie: nowa domena zewnętrzna');
    doc.querySelector('[data-export-bar="harCompare"] [data-format="md"]').click();
    assertTrue(await waitFor(() => blobs.length === 2), 'eksport porównania (Markdown)');
    assertTrue((await readBlob(blobs[1])).includes('connect.facebook.net'), 'Markdown porównania');
    await P.harImportFile({ name: 'zly.har', size: 10, text: async () => '{"log": [' });
    assertTrue(doc.getElementById('har-import-status').textContent.includes('poprawny JSON'), 'zły plik → czytelny błąd, bez wyjątku');
  }

  suite('v1.2.0 — panel: HAR z nagrania (recorder + nagłówki webRequest z SW) i Cache przez webRequest');
  {
    const url = 'https://sklep.test/ajax/graphql';
    const html = fs.readFileSync(path.join(__dirname, 'fixtures', 'ajax', 'graphql.html'), 'utf8');
    const spec = {
      html,
      scripts: true,
      early(w) {
        w.fetch = async (input) => {
          const u = new URL(typeof input === 'string' ? input : input.url, w.location.href);
          const json = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
          if (u.pathname === '/graphql') return json(GRAPHQL);
          if (API[u.pathname]) return json(API[u.pathname]);
          return new Response(html, { status: 200, headers: { 'content-type': 'text/html' } });
        };
        // jsdom nie ma Navigation Timing — wpis dokumentu jak w Chrome (wiersz „dokument” w Cache).
        const nav = [{ name: url, entryType: 'navigation', startTime: 0, transferSize: 5000, encodedBodySize: 4800, decodedBodySize: 9000, requestStart: 2, responseStart: 30, responseEnd: 40, duration: 200, loadEventEnd: 190, domContentLoadedEventEnd: 120 }];
        const orig = w.performance.getEntriesByType ? w.performance.getEntriesByType.bind(w.performance) : () => [];
        w.performance.getEntriesByType = (t) => (t === 'navigation' ? nav : orig(t));
      },
    };
    const browser = createFakeBrowser({ pages: { [url]: spec }, granted: ['https://sklep.test/*'], grantedApis: ['webRequest'] });
    browser.local.data.ionseo_settings = { adv: true };
    const sw = loadServiceWorker(browser);
    try {
      const tabId = await browser.openTab(url);
      const { doc, P, broadcast, blobs, readBlob } = await bootPanel(browser);
      assertTrue(await waitFor(() => P.state.analysis), 'analiza');
      P.switchView('har');
      assertTrue(await waitFor(() => doc.getElementById('har-mode').textContent.includes('Pełne nagłówki')), 'tryb zaawansowany: „Pełne nagłówki” w UI');
      doc.getElementById('btn-har-record').click();
      assertTrue(await waitFor(() => browser.stats.reloads.includes(tabId)), 'klik → REC_START → przeładowanie');
      assertTrue(await waitFor(() => sw.IonSEO.HarCapture.state().armed.includes(tabId)), 'SW: karta uzbrojona do zbierania nagłówków');
      const ev = (name, d) => browser.emitWebRequest(name, Object.assign({ tabId, frameId: 0, timeStamp: Date.now() }, d));
      ev('onBeforeRequest', { requestId: 'd1', url, method: 'GET', type: 'main_frame' });
      ev('onSendHeaders', { requestId: 'd1', url, requestHeaders: [{ name: 'Accept', value: 'text/html' }] });
      ev('onCompleted', { requestId: 'd1', url, statusCode: 200, statusLine: 'HTTP/1.1 200 OK', responseHeaders: [{ name: 'Content-Type', value: 'text/html' }, { name: 'Cache-Control', value: 'max-age=7200' }] });
      ev('onBeforeRequest', { requestId: 'g1', url: 'https://sklep.test/graphql', method: 'POST', type: 'xmlhttprequest' });
      ev('onSendHeaders', { requestId: 'g1', url: 'https://sklep.test/graphql', requestHeaders: [{ name: 'Authorization', value: 'Bearer ' + TOKEN }] });
      ev('onCompleted', { requestId: 'g1', url: 'https://sklep.test/graphql', statusCode: 200, statusLine: 'HTTP/1.1 200 OK', responseHeaders: [{ name: 'Content-Type', value: 'application/json' }] });
      broadcast({ type: P.MSG.TAB_UPDATED, tabId, active: true });
      assertTrue(await waitFor(() => doc.getElementById('har-status').textContent.includes('Nagranie gotowe'), 6000), 'nagranie zakończone po stabilizacji', doc.getElementById('har-status').textContent);
      assertTrue(doc.getElementById('har-status').textContent.includes('pełne nagłówki'), 'pełny HAR (webRequest)');
      const item = P.state.har.items[0];
      assertTrue(item && !item.limited && item.har.log.entries.some((e) => /graphql/.test(e.request.url) && e.request.method === 'POST'), 'wpis GraphQL z webRequest');
      assertTrue(item.har.log.entries.some((e) => /graphql/.test(e.request.url) && typeof e.response.content.text === 'string'), 'ciało odpowiedzi z hooka (w pamięci, przed redakcją)');
      assertTrue(!(`ionseo_harw_${tabId}` in browser.session.data), 'nagłówki odebrane z SW i skasowane');
      doc.getElementById('btn-har-save').click();
      assertTrue(await waitFor(() => blobs.length === 1), 'zapis .har z nagrania');
      const txt = await readBlob(blobs[0]);
      assertTrue(!txt.includes(TOKEN) && !txt.includes('Namiot') && JSON.parse(txt).log.entries.length >= 2, 'zapisany HAR: bez tokenu i bez treści odpowiedzi (redakcja)');

      suite('v1.2.0 — Cache: „Odczytaj nagłówki wszystkich zasobów” (webRequest, F-CCH-01)');
      P.switchView('cache');
      // v1.6.2 (WK-09): po przeładowaniu z nagrania panel analizuje kartę od nowa (TAB_UPDATED → loadForTab); pod obciążeniem ta analiza
      // potrafi się nie udać albo spóźnić, a bez skanu `cacheFor()` jest puste. Zachowujemy się jak użytkownik: „Analizuj”, potem „Odczytaj”.
      assertTrue(await waitFor(() => {
        if (!P.state.scan) {
          P.analyze();
          return false;
        }
        return P.cacheFor() || (P.cacheRead(), null);
      }), 'zakładka Cache');
      const reloads = browser.stats.reloads.length;
      const job = P.cacheReadWebRequest();
      assertTrue(await waitFor(() => browser.stats.reloads.length > reloads && sw.IonSEO.HarCapture.state().armed.includes(tabId)), 'uzbrojenie (purpose cache) + przeładowanie');
      ev('onBeforeRequest', { requestId: 'c1', url, method: 'GET', type: 'main_frame' });
      ev('onCompleted', { requestId: 'c1', url, statusCode: 200, statusLine: 'HTTP/1.1 200 OK', responseHeaders: [{ name: 'Cache-Control', value: 'public, max-age=86400' }] });
      const c = await job;
      assertTrue(c && c.headers[url] && c.headers[url].src === 'webRequest' && c.analysis.findings.some((f) => f.id === 'cch-html-long'), 'nagłówki dokumentu z webRequest → audyt (HTML z długim cache: dokładnie cch-html-long)', JSON.stringify(c && c.analysis.findings.map((f) => f.id)));
      assertTrue(doc.getElementById('cache-headers-status').textContent.includes('webRequest'), 'status: źródło webRequest');
    } finally {
      sw.cleanup();
    }
  }

  suite('v1.2.0 — Cache: reguły F-CCH-01 z pełnych nagłówków');
  {
    const C = IonSEO.CacheAudit;
    const ids = (h, type = 'img', url = 'https://x.test/a.png') => C.auditOne({ url, type, headers: h, status: 200 }).map((f) => f.id);
    assertTrue(ids({ 'cache-control': 'public, max-age=60, s-maxage=600', age: '900' }).includes('cch-age-stale'), 'Age > s-maxage → kopia przeterminowana');
    assertTrue(!ids({ 'cache-control': 'max-age=600, stale-while-revalidate=60', age: '900' }).includes('cch-age-stale'), 'stale-while-revalidate — bez alarmu');
    assertTrue(ids({ 'cache-control': 'max-age=31536000', vary: 'User-Agent' }).includes('cch-vary-fragment'), 'Vary: User-Agent na statyku');
    assertTrue(ids({ 'cache-control': 'private, max-age=31536000' }).includes('cch-private-static'), 'private na statyku');
    assertTrue(ids({ 'cache-control': 'max-age=31536000', 'cf-cache-status': 'MISS' }).includes('cch-cdn-miss'), 'CDN MISS na statyku (informacja)');
    assertTrue(ids({ pragma: 'no-cache' }).includes('cch-pragma-only'), 'sam Pragma: no-cache');
    const p = C.policy({ 'cache-control': 'max-age=60, s-maxage=300, stale-while-revalidate=30' });
    assertTrue(p.sMaxAge === 300 && p.swr === 30, 'policy: s-maxage i stale-while-revalidate');
    const sb = {};
    new Function('self', fs.readFileSync(path.join(ROOT, 'shared/strings.js'), 'utf8'))(sb);
    const f = C.analyze({ url: 'https://x.test/', resources: [{ name: 'https://x.test/a.js', initiatorType: 'script', transferSize: 10 }], headers: { 'https://x.test/a.js': { status: 200, headers: { 'cache-control': 'max-age=60' } } } }).findings[0];
    assertEqual(sb.IonSEO.t(f.msgKey, ...f.params), 'Cache: Krótki cache zasobu statycznego (60 s; zalecane ≥ 7 dni) — zasoby: 1.', 'zbiorczy komunikat z przetłumaczoną nazwą reguły (poprawka v1.1.0: wcześniej surowy klucz)');
  }
};
