/*
 * v0.1.3 — czysta logika HTTP i indeksacji: robots.txt (RFC 9309), boty,
 * nagłówki (Link, X-Robots-Tag, Refresh, CDN), surowy HTML (meta refresh,
 * przekierowania JS), canonical, werdykt indeksowalności, sitemap, higiena
 * URL, odczyt odpowiedzi (limit bajtów, kodowanie, gzip).
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertDeepEqual, assertTrue } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const FILES = [
  'shared/seo/textStats.js', 'shared/seo/serpWidth.js', 'shared/seo/meta.js', 'shared/httpRead.js', 'shared/seo/httpHeaders.js',
  'shared/seo/rawDoc.js', 'shared/seo/robotsTxt.js', 'shared/seo/bots.js', 'shared/seo/canonical.js', 'shared/seo/urlHygiene.js',
  'shared/seo/indexability.js', 'shared/seo/sitemap.js',
];

function load() {
  const { window } = new JSDOM('');
  const self = { TextEncoder, TextDecoder, DOMParser: window.DOMParser, DecompressionStream, ReadableStream };
  for (const f of FILES) new Function('self', fs.readFileSync(path.join(ROOT, f), 'utf8'))(self);
  return self.IonSEO;
}

// Odpowiedź w stylu fetch (Headers z forEach, body jako strumień albo arrayBuffer).
function fakeResponse({ status = 200, headers = {}, body = '', url, redirected = false, stream = false }) {
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : new Uint8Array(body);
  return {
    status,
    statusText: status === 200 ? 'OK' : '',
    url,
    redirected,
    type: 'basic',
    headers: { forEach: (fn) => Object.entries(headers).forEach(([k, v]) => fn(v, k)) },
    body: stream ? new ReadableStream({ start(c) { c.enqueue(bytes.slice(0, 4)); c.enqueue(bytes.slice(4)); c.close(); } }) : null,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
}

module.exports = async function run() {
  const S = load();
  const R = S.RobotsTxt;
  const G = ['googlebot'];

  suite('robots.txt — RFC 9309: grupy i wybór grupy');
  const p1 = R.parse(['User-agent: *', 'Disallow: /private', '', 'User-agent: Googlebot', 'User-agent: Bingbot', 'Disallow: /tmp', '', 'User-agent: googlebot', 'Disallow: /drafts', 'Sitemap: https://a.pl/sitemap.xml'].join('\n'));
  assertEqual(p1.groups.length, 3, 'trzy grupy (kolejne user-agent w jednej grupie)');
  assertDeepEqual(p1.groups[1].agents.map((a) => a.token), ['googlebot', 'bingbot'], 'Googlebot + Bingbot w jednej grupie');
  assertEqual(R.test(p1, 'https://a.pl/drafts/x', G).allowed, false, 'dwie grupy dla googlebot są łączone (§2.2.1)');
  assertEqual(R.test(p1, 'https://a.pl/tmp/', G).allowed, false, 'reguła z pierwszej grupy googlebot też obowiązuje');
  assertEqual(R.test(p1, 'https://a.pl/private', G).allowed, true, 'bot z własną grupą ignoruje grupę „*”');
  assertEqual(R.test(p1, 'https://a.pl/drafts', ['bingbot']).allowed, true, 'Bingbot: tylko swoja grupa (bez /drafts)');
  assertEqual(R.test(p1, 'https://a.pl/private/x', ['gptbot']).allowed, false, 'bot bez grupy → „*”');
  assertEqual(R.test(p1, 'https://a.pl/tmp', ['googlebot-image', 'googlebot']).group, 'googlebot', 'Googlebot-Image bez własnej grupy → googlebot');
  assertDeepEqual(p1.sitemaps.map((s) => s.url), ['https://a.pl/sitemap.xml'], 'Sitemap: zebrane (nie kończy grupy)');
  assertEqual(R.productToken('Googlebot/2.1 (+http://www.google.com/bot.html)'), 'googlebot', 'token produktu z pełnego UA');
  assertEqual(R.test(R.parse('User-agent: GOOGLEBOT\nDisallow: /'), 'https://a.pl/x', G).allowed, false, 'nazwa bota bez rozróżniania wielkości liter');
  assertEqual(R.test(R.parse('User-agent: bingbot\nDisallow: /'), 'https://a.pl/x', G).reason, 'no-group', 'brak grupy dla bota i „*” → wolno wszystko');

  suite('robots.txt — dopasowanie reguł');
  const p2 = R.parse(['User-agent: *', 'Allow: /p', 'Disallow: /', 'Disallow: /folder/', 'Allow: /folder/page', 'Allow: /same', 'Disallow: /same', 'Disallow: /*.gif$', 'Disallow: /fish*', 'Disallow: /*?sort=', 'Disallow: /ścieżka', 'Disallow: /a%3cd'].join('\n'));
  assertEqual(R.test(p2, 'https://a.pl/page', G).allowed, true, 'najdłuższe dopasowanie: Allow /p wygrywa z Disallow /');
  assertEqual(R.test(p2, 'https://a.pl/xyz', G).allowed, false, 'Disallow / blokuje resztę');
  assertEqual(R.test(p2, 'https://a.pl/folder/page', G).allowed, true, 'Allow /folder/page dłuższy niż Disallow /folder/');
  assertEqual(R.test(p2, 'https://a.pl/folder/x', G).rule.path, '/folder/', 'reguła wskazana z numerem wiersza');
  assertEqual(R.test(p2, 'https://a.pl/same', G).allowed, true, 'remis długości: allow wygrywa (§2.2.2)');
  const p3 = R.parse(['User-agent: *', 'Disallow: /*.gif$', 'Disallow: /fish*', 'Disallow: /*?sort=', 'Disallow: /ścieżka', 'Disallow: /a%3cd', 'Disallow: /$', 'Disallow:'].join('\n'));
  assertEqual(R.test(p3, 'https://a.pl/img/a.gif', G).allowed, false, '„$”: /img/a.gif zablokowany');
  assertEqual(R.test(p3, 'https://a.pl/img/a.gif?x=1', G).allowed, true, '„$” kotwiczy koniec: a.gif?x=1 dozwolony');
  assertEqual(R.test(p3, 'https://a.pl/fish.html', G).allowed, false, '„/fish*” = prefiks /fish');
  assertEqual(R.test(p3, 'https://a.pl/kat?sort=asc', G).allowed, false, 'wzorzec z zapytaniem');
  assertEqual(R.test(p3, 'https://a.pl/%C5%9Bcie%C5%BCka/1', G).allowed, false, 'znaki spoza ASCII porównywane po percent-encoding');
  assertEqual(R.test(p3, 'https://a.pl/a%3Cd', G).allowed, false, '%3c = %3C');
  assertEqual(R.test(R.parse('User-agent: *\nDisallow: /a"b c'), 'https://a.pl/a"b c', G).allowed, false, 'cudzysłów i spacja we wzorcu = %22 / %20 w URL (review DeepSeek)');
  assertEqual(R.test(p3, 'https://a.pl/', G).allowed, false, '„/$” blokuje tylko stronę główną');
  assertEqual(R.test(p3, 'https://a.pl/x', G).allowed, true, '…a nie podstrony; puste „Disallow:” nic nie robi');
  assertEqual(R.test(R.parse('User-agent: *\nDisallow: /'), 'https://a.pl/robots.txt', G).allowed, true, '/robots.txt zawsze dozwolony');
  // v1.0.0 (przegląd bezpieczeństwa, D-97): dopasowanie bez RegExp — liniowe także dla złośliwych wzorców
  assertDeepEqual(
    [['/a*b*c', '/axxbyyc'], ['/a*b*c$', '/axxbyycz'], ['/*.php$', '/x.php'], ['/*.php$', '/x.php5'], ['/**x', '/ax'], ['/p', '/page'], ['/a$', '/a'], ['/a$', '/ab'], ['*', '/x'], ['/x*$', '/x']].map(([pt, s]) => R.matches(pt, s)),
    [true, false, true, false, true, true, true, false, true, true],
    'matches(): *, $, sklejone **, prefiks'
  );
  const t0 = Date.now();
  const evil = '/' + '*a'.repeat(20) + '*b';
  assertTrue(R.matches(evil, '/' + 'a'.repeat(3000)) === false && Date.now() - t0 < 500, `wzorzec „/*a*a…*b” na 3000 znakach bez ReDoS (${Date.now() - t0} ms)`);

  suite('robots.txt — ostrzeżenia, limit, stan pliku');
  const p4 = R.parse(['\ufeffDisallow: /x', 'User-agent: *', 'Disalow: /typo', 'Noindex: /a', 'Crawl-delay: 5', 'bez dwukropka', 'Disallow: rel'].join('\r\n'));
  assertDeepEqual(p4.warnings.map((w) => w.code), ['rule-outside-group', 'key-typo', 'unknown-key', 'unparsable', 'rule-no-slash'], 'ostrzeżenia: reguła poza grupą, literówka, nieznana dyrektywa, nieczytelny wiersz, ścieżka bez /');
  assertEqual(R.test(p4, 'https://a.pl/typo', G).allowed, false, 'literówka „Disalow” działa jak Disallow (jak w Google)');
  assertEqual(p4.groups[0].crawlDelay, '5', 'Crawl-delay zapisany (niestandardowy)');
  const big = 'User-agent: *\n' + '# '.padEnd(600 * 1024, 'x') + '\nDisallow: /';
  assertTrue(R.parse(big).clipped && R.test(R.parse(big), 'https://a.pl/x', G).allowed, 'parsowane pierwsze 500 KiB (reguła za limitem pominięta)');
  assertEqual(R.evaluate(R.fromFetch({ ok: true, status: 404, headers: {}, text: '' }), 'https://a.pl/x', G).allowed, true, '4xx → niedostępny → wolno wszystko');
  assertEqual(R.evaluate(R.fromFetch({ ok: true, status: 503, headers: {}, text: '' }), 'https://a.pl/x', G).allowed, false, '5xx → nieosiągalny → zakaz wszystkiego');
  assertEqual(R.fromFetch({ ok: true, status: 429, headers: {}, text: '' }).state, 'unreachable', '429 jak 5xx');
  assertEqual(R.fromFetch({ ok: false, error: 'network' }).state, 'unknown', 'błąd sieci → „nieznany” (v1.6.1, WL-01: brak danych ≠ „zablokowana”; 5xx / 429 nadal nieosiągalny)');
  assertEqual(R.evaluate(null, 'https://a.pl/', G).allowed, null, 'bez pobrania → brak wyniku');

  suite('bots.js');
  assertTrue(['googlebot', 'bingbot', 'gptbot', 'claudebot', 'perplexitybot', 'google-extended'].every((id) => S.Bots.byId(id)), 'lista zawiera boty z F-HTTP-04');
  assertDeepEqual(S.Bots.searchBots().map((b) => b.id), ['googlebot', 'bingbot'], 'werdykt indeksowalności: Googlebot i Bingbot');
  const robotsAi = R.fromFetch({ ok: true, status: 200, headers: {}, text: 'User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /' });
  const ai = S.Bots.aiReadiness({ robots: robotsAi, url: 'https://a.pl/x', llms: null, raw: { words: 50, links: 2 }, scan: { words: 200, links: [{ href: '/a' }, { href: '/b' }, { href: null }, { href: '/c' }] } });
  assertTrue(ai.bots.find((b) => b.bot.id === 'gptbot').allowed === false && ai.bots.find((b) => b.bot.id === 'gptbot').ownGroup, 'GPTBot zablokowany własną grupą');
  assertEqual(ai.blocked, 1, 'zablokowany 1 bot AI');
  assertDeepEqual([ai.noJs.wordsPct, ai.noJs.linksPct], [25, 67], 'bez JS: 25% słów, 67% linków (przybliżenie)');

  suite('httpHeaders — Link, X-Robots-Tag, Refresh, CDN');
  const H = S.HttpHeaders;
  const links = H.parseLink('<https://a.pl/>; rel="canonical", </en>; rel="alternate"; hreflang="en", <https://a.pl/x,y>; rel=preload', 'https://a.pl/p');
  assertDeepEqual(links.map((l) => [l.abs, l.rel.join(' '), l.hreflang]), [['https://a.pl/', 'canonical', null], ['https://a.pl/en', 'alternate', 'en'], ['https://a.pl/x,y', 'preload', null]], 'Link: przecinek w <url> nie dzieli wpisu, względny adres → absolutny');
  assertDeepEqual(H.parseXRobots('noindex, nofollow'), [{ ua: null, directives: ['noindex', 'nofollow'] }], 'X-Robots-Tag bez bota');
  assertDeepEqual(H.parseXRobots('googlebot: noindex, max-snippet: 20, otherbot: nofollow'), [{ ua: 'googlebot', directives: ['noindex', 'max-snippet:20'] }, { ua: 'otherbot', directives: ['nofollow'] }], 'X-Robots-Tag z prefiksami botów; max-snippet to nie bot');
  assertDeepEqual(H.parseXRobots('unavailable_after: Friday, 25-Jun-2010 15:00:00 GMT, noarchive')[0].directives, ['unavailable_after:friday, 25-jun-2010 15:00:00 gmt', 'noarchive'], 'unavailable_after z przecinkiem w dacie');
  assertDeepEqual(H.parseRefresh('5; url=/nowy', 'https://a.pl/'), { delay: 5, url: 'https://a.pl/nowy' }, 'Refresh: „5; url=/nowy”');
  assertDeepEqual(H.parseRefresh("0;URL='https://b.pl/'", 'https://a.pl/'), { delay: 0, url: 'https://b.pl/' }, "Refresh: 0;URL='…'");
  assertDeepEqual(H.parseRefresh('30', 'https://a.pl/'), { delay: 30, url: null }, 'Refresh bez adresu (odświeżenie)');
  const tr0 = Date.now();
  H.parseRefresh('0;url=' + ' '.repeat(200000) + 'x', 'https://a.pl/');
  assertTrue(Date.now() - tr0 < 500, 'Refresh: długi ciąg spacji bez kwadratowego regexu (limit 2048 znaków)');
  assertDeepEqual(H.detectCdn({ 'cf-ray': '1', server: 'cloudflare' }).map((c) => c.name), ['Cloudflare'], 'CDN: Cloudflare z cf-ray');
  const an = H.analyze({ server: 'nginx', 'x-robots-tag': 'noindex', 'x-custom': '1', link: '<https://a.pl/c>; rel="canonical"' }, 'https://a.pl/');
  assertDeepEqual(an.list.map((h) => h.name), ['x-robots-tag', 'link', 'server', 'x-custom'], 'nagłówki SEO pierwsze, reszta alfabetycznie');
  assertEqual(an.canonical[0].abs, 'https://a.pl/c', 'canonical z nagłówka Link');

  suite('rawDoc — surowy HTML');
  const rawHtml = `<!doctype html><html lang="pl"><head><title>Surowy</title><base href="https://a.pl/sub/">
    <meta name="robots" content="noindex"><meta http-equiv="refresh" content="3; url=dalej">
    <link rel="canonical" href="kanon"><link rel="alternate" hreflang="en" href="/en"></head>
    <body><h1>Nagłówek raw</h1><p>Jeden dwa trzy</p><noscript>bez skryptu słowa</noscript><a href="/x">x</a>
    <script>if (a) { window.location.href = "https://b.pl/"; } location.replace('/inne'); location.hash = 'nie';</script>
    <script type="application/ld+json">{"location": "x"}</script></body></html>`;
  const raw = S.RawDoc.parse(rawHtml, 'https://a.pl/strona', S.DOMParser);
  assertEqual(raw.title, 'Surowy', 'title');
  assertDeepEqual(raw.robots.map((r) => r.directives), [['noindex']], 'meta robots');
  assertEqual(raw.canonical[0].abs, 'https://a.pl/sub/kanon', 'canonical względem <base>');
  assertDeepEqual(raw.metaRefresh, [{ delay: 3, url: 'https://a.pl/sub/dalej' }], 'meta refresh z interwałem i adresem');
  assertDeepEqual(raw.jsRedirects.map((j) => j.target), ['"https://b.pl/"', "'/inne'"], 'przekierowania JS: location.href = i location.replace(); bez location.hash i JSON-LD');
  assertEqual(raw.words, 6, 'słowa bez <noscript> i skryptów (jak w DOM): H1 + akapit + link');
  assertDeepEqual([raw.links, raw.headings, raw.h1[0]], [1, 1, 'Nagłówek raw'], 'linki, nagłówki, H1');
  const red = S.RawDoc.redirects({ url: 'https://a.pl/strona', finalUrl: 'https://a.pl/strona', redirected: false, locationHref: 'https://a.pl/spa/widok#x', nav: { name: 'https://a.pl/strona', redirectCount: 1 }, swControlled: true }, raw, H.analyze({}, 'https://a.pl/'));
  assertDeepEqual(red.findings.map((f) => f.id), ['http-nav-redirects', 'http-meta-refresh', 'http-js-redirect', 'http-history-changed', 'http-sw'], 'przekierowania: nawigacja, meta refresh, JS, history API, Service Worker');

  suite('canonical — spójność źródeł i cel');
  const C = S.Canonical;
  const scanC = { url: 'https://a.pl/p', canonical: [{ abs: 'https://a.pl/q' }], metas: [{ property: 'og:url', content: 'https://a.pl/p' }], hreflang: [{ abs: 'https://a.pl/en' }] };
  const c1 = C.analyze({ url: scanC.url, scan: scanC, raw: { canonical: [] }, headers: { canonical: [{ abs: 'https://a.pl/r' }] } });
  assertDeepEqual(c1.findings.map((f) => f.id), ['canonical-js-added', 'canonical-header-mismatch', 'hreflang-no-self'], 'canonical dodany przez JS, nagłówek ≠ HTML, hreflang bez self');
  assertDeepEqual([c1.effective, c1.status], ['https://a.pl/q', 'other'], 'wynik: DOM pierwszy');
  const c2 = C.analyze({ url: 'https://a.pl/p', scan: { url: 'https://a.pl/p', canonical: [{ abs: 'https://a.pl/b' }], metas: [] }, raw: { canonical: [{ abs: 'https://a.pl/a' }] }, headers: null });
  assertEqual(c2.findings[0].id, 'canonical-js-changed', 'JS zmienia canonical → błąd');
  const tgt = C.summarizeTarget({ ok: true, status: 200, finalUrl: 'https://a.pl/q2', redirected: true, headers: { 'x-robots-tag': 'noindex' }, text: '<link rel=canonical href="https://a.pl/z">' }, 'https://a.pl/q');
  assertDeepEqual([tgt.redirected, tgt.noindex, tgt.canonical], [true, true, 'https://a.pl/z'], 'cel: przekierowanie, noindex z nagłówka, własny canonical');
  const c3 = C.analyze({ url: scanC.url, scan: Object.assign({}, scanC, { hreflang: [] }), raw: null, headers: null, target: tgt });
  assertDeepEqual(c3.findings.map((f) => f.id), ['canonical-target-redirect', 'canonical-target-noindex', 'canonical-target-chain'], 'problemy celu canonical');
  assertEqual(C.analyze({ url: scanC.url, scan: scanC, raw: null, headers: null, target: { url: 'x', error: 'needs-permission', origin: 'https://b.pl/*' } }).findings.at(-1).id, 'canonical-target-permission', 'cel w innej domenie bez zgody → informacja');

  suite('indexability — werdykt (F-OVR-02) i dyrektywy (F-IDX-03)');
  const I = S.Indexability;
  assertDeepEqual(I.summarize(['max-snippet:50', 'max-snippet:-1', 'max-snippet:20', 'max-image-preview:large', 'max-image-preview:standard', 'none']), Object.assign(I.summarize([]), { noindex: true, nofollow: true, maxSnippet: 20, maxImagePreview: 'standard' }), 'najbardziej restrykcyjne wartości; none = noindex+nofollow');
  const baseScan = { url: 'https://a.pl/p', headings: [{ level: 1, text: 'Buty' }], canonical: [], metas: [], nosnippet: 2, links: [], words: 100 };
  const meta = (robots) => ({ title: { text: 'Buty' }, robots });
  const ev = (o) => I.evaluate(Object.assign({ scan: baseScan, meta: meta([]), http: null, canonical: { status: 'self' } }, o));
  const e0 = ev({});
  assertTrue(e0.partial && e0.bots[0].verdict === 'indexable', 'bez HTTP: werdykt częściowy, indeksowalna');
  const okDoc = { ok: true, status: 200, redirected: false, nav: { responseStatus: 200 } };
  const robotsOk = R.fromFetch({ ok: true, status: 200, headers: {}, text: 'User-agent: *\nDisallow: /p' });
  const e1 = ev({ http: { doc: okDoc, raw: { robots: [] }, headers: H.analyze({ 'x-robots-tag': 'googlebot: noindex' }, 'https://a.pl/'), robots: robotsOk } });
  const g1 = e1.bots[0];
  assertTrue(!e1.partial && g1.verdict === 'not-indexable', 'pełny werdykt: nieindeksowalna');
  assertDeepEqual(g1.reasons.map((r) => r.code), ['idx-noindex-header', 'idx-robots-blocked', 'idx-noindex-unseen'], 'Googlebot: noindex w nagłówku + blokada robots.txt ukrywa noindex');
  assertEqual(e1.bots[1].verdict, 'blocked', 'Bingbot: X-Robots-Tag tylko dla googlebot → tylko blokada robots.txt');
  const e2 = ev({ meta: meta([{ name: 'robots', directives: ['noindex'] }]), http: { doc: okDoc, raw: { robots: [] }, headers: H.analyze({}, 'https://a.pl/'), robots: R.fromFetch({ ok: true, status: 404, headers: {}, text: '' }) } });
  assertEqual(e2.bots[0].reasons[0].code, 'idx-noindex-js', 'noindex tylko w DOM → dodany przez JS');
  const e3 = ev({ http: { doc: okDoc, raw: { robots: [{ name: 'robots', directives: ['noindex'] }] }, headers: H.analyze({}, 'https://a.pl/'), robots: robotsOk } });
  assertEqual(e3.bots[0].reasons[0].code, 'idx-noindex-raw', 'noindex w surowym HTML usunięty przez JS → błąd');
  const e4 = ev({ scan: Object.assign({}, baseScan, { headings: [{ level: 1, text: 'Nie znaleziono strony' }] }), http: { doc: Object.assign({}, okDoc, { nav: { responseStatus: 404 } }), raw: { robots: [] }, headers: H.analyze({}, 'https://a.pl/'), robots: R.fromFetch({ ok: true, status: 404, headers: {}, text: '' }) } });
  assertDeepEqual(e4.bots[0].reasons.map((r) => r.code), ['idx-status', 'idx-status-mismatch'], 'status nawigacji 404 → nieindeksowalna (soft-404 tylko przy 200)');
  const e5 = ev({ scan: Object.assign({}, baseScan, { headings: [{ level: 1, text: 'Błąd 404' }] }), canonical: { status: 'other', effective: 'https://a.pl/c' }, meta: meta([{ name: 'robots', directives: ['unavailable_after:2001-01-01'] }]) });
  assertDeepEqual(e5.bots[0].reasons.map((r) => r.code), ['idx-unavailable-after', 'idx-canonicalised', 'idx-soft-404'], 'unavailable_after w przeszłości, canonical na inny adres, soft-404');
  assertDeepEqual(e5.findings.map((f) => f.id), ['idx-unavailable-after', 'idx-soft-404'], 'lista problemów bez duplikatów z meta.js');
  assertEqual(e1.nosnippet, 2, 'data-nosnippet policzone');

  suite('sitemap — wykrycie, parsowanie, wyszukiwanie');
  const SM = S.Sitemap;
  assertDeepEqual(SM.candidates('https://a.pl', robotsOk).map((c) => c.url), ['https://a.pl/sitemap.xml', 'https://a.pl/sitemap_index.xml'], 'bez Sitemap: w robots.txt → domyślne adresy');
  assertDeepEqual(SM.candidates('https://a.pl', R.fromFetch({ ok: true, status: 200, headers: {}, text: 'Sitemap: /mapa.xml\nSitemap: https://cdn.b.pl/s.xml.gz' })).map((c) => c.url), ['https://a.pl/mapa.xml', 'https://cdn.b.pl/s.xml.gz'], 'Sitemap: z robots.txt (także inna domena)');
  const us = SM.parse('<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://a.pl/p</loc><lastmod>2026-01-02</lastmod></url><url><loc> https://a.pl/q/ </loc></url></urlset>', S.DOMParser);
  assertDeepEqual([us.kind, us.entries.length, us.entries[0].lastmod, us.entries[1].loc], ['urlset', 2, '2026-01-02', 'https://a.pl/q/'], 'urlset: loc + lastmod (przycięte białe znaki)');
  assertEqual(SM.parse('<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>https://a.pl/s1.xml</loc></sitemap></sitemapindex>', S.DOMParser).kind, 'index', 'sitemapindex');
  assertEqual(SM.parse('<urlset><url><loc>x</loc></url>', S.DOMParser).kind, 'invalid', 'uszkodzony XML → invalid');
  assertEqual(SM.parse('https://a.pl/1\nhttps://a.pl/2\n', S.DOMParser).kind, 'text', 'sitemapa tekstowa');
  assertEqual(SM.parse('<html><body>404</body></html>', S.DOMParser).kind, 'invalid', 'strona HTML zamiast sitemapy → invalid');
  assertEqual(SM.find(us.entries, 'https://a.pl/p#top').match, 'exact', 'adres znaleziony (bez #)');
  assertEqual(SM.find(us.entries, 'http://www.a.pl/q').match, 'variant', 'wariant (http, www, końcowy /)');
  assertEqual(SM.find(us.entries, 'https://a.pl/zz').match, null, 'brak adresu');

  suite('urlHygiene (F-IDX-05)');
  const ids = (u, c) => S.UrlHygiene.analyze(u, c).findings.map((f) => f.id);
  assertDeepEqual(ids('https://a.pl/Kategoria//Buty_Męskie?a=1&b=2&c=3&d=4&sid=9#!x'), ['url-uppercase', 'url-double-slash', 'url-non-ascii', 'url-underscore', 'url-session', 'url-hashbang', 'url-many-params'], 'wielkie litery, //, polskie znaki, _, sesja, hashbang, parametry');
  assertDeepEqual(ids('https://a.pl/buty', 'https://a.pl/buty/'), ['url-trailing-slash'], 'różnica tylko końcowym / względem canonical');
  assertDeepEqual(ids('https://a.pl/buty-meskie/'), [], 'czysty adres bez uwag');

  suite('httpRead — limit, kodowanie, gzip, błąd sieci');
  const HR = S.HttpRead;
  const fetchOf = (spec) => async (url, init) => {
    fetchOf.last = init;
    return fakeResponse(Object.assign({ url }, spec));
  };
  const r1 = await HR.fetchResource(fetchOf({ body: 'x'.repeat(100), headers: { 'content-type': 'text/plain', 'set-cookie': 'nie' }, stream: true }), 'https://a.pl/r', { maxBytes: 10 });
  assertDeepEqual([r1.ok, r1.status, r1.text, r1.truncated, r1.bytes], [true, 200, 'xxxxxxxxxx', true, 10], 'strumień przycięty do limitu bajtów');
  assertDeepEqual([fetchOf.last.credentials, fetchOf.last.cache, fetchOf.last.redirect], ['omit', 'no-store', 'follow'], 'domyślnie bez cookies, no-store, follow');
  const iso = Buffer.from('<meta charset="iso-8859-2"><p>\xb1\xe6</p>', 'latin1');
  assertTrue((await HR.fetchResource(fetchOf({ body: iso, headers: { 'content-type': 'text/html' } }), 'https://a.pl/', { html: true })).text.includes('<p>ąć</p>'), 'kodowanie z <meta charset> (ISO-8859-2)');
  const gz = zlib.gzipSync(Buffer.from('<urlset><url><loc>https://a.pl/</loc></url></urlset>'));
  const r2 = await HR.fetchResource(fetchOf({ body: gz, headers: { 'content-type': 'application/x-gzip' } }), 'https://a.pl/s.xml.gz', { gunzip: true });
  assertTrue(r2.gzip && r2.text.startsWith('<urlset>'), 'sitemap .xml.gz rozpakowana (DecompressionStream)');
  const r3 = await HR.fetchResource(async () => { throw new TypeError('Failed to fetch'); }, 'https://a.pl/');
  assertDeepEqual([r3.ok, r3.error, r3.message], [false, 'network', 'Failed to fetch'], 'błąd sieci → {ok:false, error:network}');
};
