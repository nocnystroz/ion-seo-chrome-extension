/*
 * v0.5.0 — audyt i narzędzia: shared/seo/{a11y,customRules,auditRules,audit,
 * hreflang,richResults}.js, shared/{diff,history}.js, shared/export/reportHtml.js,
 * content/{auditScan,devTools}.js oraz panel end-to-end: zakładka Audyt
 * (wynik, profile, reguły użytkownika, „brak danych”, podświetlenie), raport
 * do druku (storage.session + karta rozszerzenia + popup/report.html),
 * migawki i porównanie, hreflang z linkami zwrotnymi (jedno okno zgody),
 * wyniki rozszerzone ze słownikiem schema.org (leniwie), Narzędzia (CSS off,
 * obrysy, informacje, zoom) i Ustawienia (progi F-CFG-01, reguły F-CFG-02).
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertTrue, assertDeepEqual, loadContentScripts, CONTENT_FILES } = require('./helpers');
const { createFakeBrowser, waitFor, sleep, addWebApis } = require('./fakeBrowser');
const { bootPanel } = require('./popup.test.js');
const { bootOptions } = require('./options.test.js');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const SHARED = ['shared/messaging.js', 'shared/strings.js', 'shared/storage.js', 'shared/permissions.js', 'shared/seo/textStats.js', 'shared/seo/serpWidth.js', 'shared/seo/meta.js', 'shared/seo/headings.js', 'shared/seo/links.js', 'shared/seo/images.js', 'shared/seo/schema.js', 'shared/seo/social.js', 'shared/seo/httpHeaders.js', 'shared/seo/rawDoc.js', 'shared/seo/urlStatus.js', 'shared/seo/perf.js', 'shared/seo/hreflang.js', 'shared/seo/richResults.js', 'shared/seo/a11y.js', 'shared/seo/customRules.js', 'shared/seo/auditRules.js', 'shared/seo/audit.js', 'shared/seo/netRecords.js', 'shared/diff.js', 'shared/history.js', 'shared/export/download.js', 'shared/export/markdown.js', 'shared/export/reportHtml.js'];

// Minimalne chrome.* dla content scriptów ładowanych bez fałszywej przeglądarki.
const cc = () => ({ runtime: { getManifest: () => ({ version: '0.1.0' }), sendMessage: () => {}, onMessage: { addListener: () => {} } } });
const PRODUCT = { '@context': 'https://schema.org', '@type': 'Product', name: 'But Turbo', image: '/img/but.jpg', offers: { '@type': 'Offer', price: '399.00', priceCurrency: 'PLN', availability: 'https://schema.org/InStock' }, review: { '@type': 'Review', author: { '@type': 'Person', name: 'Ola' }, reviewRating: { '@type': 'Rating', ratingValue: 5 } }, kolorek: 'zielony' };
const PAGE_URL = 'https://sklep.pl/buty/turbo';
const PAGE = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, maximum-scale=1">
<title>Buty Turbo – sklep Biegacz z butami do biegania po asfalcie</title>
<meta name="description" content="Buty Turbo do biegania po asfalcie: amortyzacja, lekkość i trwałość. Sprawdź rozmiary, opinie biegaczy i darmową dostawę w 24 godziny.">
<link rel="canonical" href="${PAGE_URL}">
<link rel="alternate" hreflang="pl" href="${PAGE_URL}"><link rel="alternate" hreflang="en-UK" href="https://shop.example.com/en/turbo"><link rel="alternate" hreflang="de" href="https://sklep.pl/de/turbo">
<script type="application/ld+json">${JSON.stringify(PRODUCT)}</script>
<style>body{color:red}</style></head><body>
<header><nav><a href="/">Start</a> <a href="/buty/">Buty</a> <a href="/kontakt"><img src="/i.png"></a></nav></header>
<main><h1 id="h1">Buty Turbo</h1><p>Opis butów.</p><h3>Skok poziomu</h3>
<img id="noalt" src="/x.jpg" width="10" height="10"><button id="pusty"></button><input id="email" type="email" placeholder="E-mail">
<label>Imię <input id="imie" type="text"></label><table><tr><th>Rozmiar</th></tr></table><font>stary</font>
<div class="opis-kategorii" style="padding:3px">Krótki opis</div><iframe src="about:blank"></iframe></main>
<footer><a href="tel:+48123456789">Zadzwoń</a></footer></body></html>`;

module.exports = async function run() {
  suite('content/auditScan.js + shared/seo/a11y.js — dostępność (F-A11Y-01)');
  {
    const { IonSEO } = loadContentScripts(PAGE, CONTENT_FILES.concat(['shared/seo/a11y.js']), PAGE_URL, cc());
    IonSEO.PageScan.scan({ frameId: 0 });
    const f = IonSEO.AuditScan.a11yFacts();
    assertEqual(f.links.nameless, 1, 'link z samym obrazem bez alt = bez nazwy');
    assertEqual(f.buttons.nameless, 1, 'pusty <button> = bez nazwy');
    assertTrue(f.fields.unlabeled === 0 && f.fields.placeholderOnly === 1, 'pole z samym placeholderem (e-mail), pole w <label> ma etykietę');
    assertTrue(f.landmarks.main === 1 && f.landmarks.nav === 1, 'landmarki: main i nav');
    assertTrue(f.zoomBlocked, 'viewport maximum-scale=1 → blokada powiększania');
    assertEqual(f.iframes.untitled, 1, 'ramka bez title');
    const A = IonSEO.A11y.analyze(f, { images: { summary: { noAlt: 1, total: 2 }, images: [{ id: '0:1', issues: ['no-alt'] }] }, headings: { headings: [{ id: '0:2', issues: ['skip'] }] } });
    const st = Object.fromEntries(A.checks.map((c) => [c.id, c.status]));
    assertDeepEqual([st['a11y-lang'], st['a11y-link-name'], st['a11y-button-name'], st['a11y-labels'], st['a11y-zoom'], st['a11y-heading-order']], ['pass', 'fail', 'fail', 'warn', 'fail', 'warn'], 'ocena: lang OK, link i przycisk bez nazwy, placeholder zamiast etykiety, zoom, przeskok nagłówka');
    assertTrue(!A.findings.some((x) => ['a11y-img-alt', 'a11y-heading-order', 'a11y-lang'].includes(x.id)), 'lista problemów bez duplikatów z modułów obrazów/nagłówków');
    assertEqual(IonSEO.A11y.analyze(null).available, false, 'bez faktów: niedostępne');
  }

  suite('shared/seo/customRules.js + content — reguły użytkownika (F-CFG-02)');
  {
    const { IonSEO, window: w } = loadContentScripts(PAGE, CONTENT_FILES.concat(['shared/seo/customRules.js']), PAGE_URL, cc());
    addWebApis(w);
    const V = IonSEO.CustomRules;
    const bad = V.validate(JSON.stringify([{ id: 'a', selector: 'div[', check: 'exists' }, { id: 'a b', selector: 'p', check: 'exists' }, { id: 'c', selector: 'p', check: 'regex', value: '.*' }, { id: 'd', selector: 'p', check: 'lengthMin', value: 'x' }, { id: 'e', selector: 'p', check: 'attrContains', value: 'x' }]), w.document);
    assertDeepEqual(bad.errors.map((e) => e.code), ['selector', 'id', 'check', 'number', 'attr'], 'walidacja: selektor, id, nieznany warunek (bez regex), liczba, atrybut');
    assertDeepEqual(V.validate('{', w.document).errors[0].code, 'json', 'niepoprawny JSON');
    const ok = V.validate(V.EXAMPLE, w.document);
    assertTrue(ok.errors.length === 0 && ok.rules.length === 3, 'przykład z UI jest poprawny');
    assertDeepEqual(V.forProfile(ok.rules, 'general').map((r) => r.id), ['opis-kategorii', 'bez-lorem'], 'reguła z profiles:[ecommerce] pominięta w profilu ogólnym');
    IonSEO.PageScan.scan({ frameId: 0 });
    const res = IonSEO.AuditScan.customRules(ok.rules.concat([{ id: 'tel', selector: 'a[href^="tel:"]', check: 'exists', severity: 'info' }, { id: 'opis', selector: '.opis-kategorii', check: 'lengthMin', value: 50, severity: 'warning' }]));
    const byId = Object.fromEntries(res.results.map((r) => [r.id, r]));
    assertTrue(byId['cta-koszyk'].status === 'fail' && byId['opis-kategorii'].status === 'fail' && byId['opis-kategorii'].count === 0 && byId.opis.status === 'fail' && byId['bez-lorem'].status === 'pass' && byId.tel.status === 'pass', 'wyniki: brak przycisku koszyka, brak .category-description, opis za krótki, bez lorem, telefon jest');
    assertEqual(IonSEO.PageScan.resolve(byId.opis.ids[0]).className, 'opis-kategorii', 'id elementów do podświetlenia');
  }

  suite('shared/seo/hreflang.js — kody, konflikty, linki zwrotne (F-IDX-02)');
  {
    const { IonSEO, window: w } = loadContentScripts('<p>x</p>', SHARED);
    const H = IonSEO.Hreflang;
    assertEqual(H.LANGS.size + H.REGIONS.size, 184 + 249, 'ISO 639-1 (184) + ISO 3166-1 alfa-2 (249)');
    assertDeepEqual(['en-GB', 'en-UK', 'jp', 'es-419', 'zh-Hant-TW', 'pl_PL', 'x-default', 'kr'].map((c) => H.parseCode(c).problem || 'ok'), ['ok', 'region', 'lang', 'region-numeric', 'ok', 'format', 'ok', 'lang-suspicious'], 'kody: en-UK (→ en-GB), jp (→ ja), es-419 (Google nie obsługuje), pl_PL, kr (Kanuri? raczej ko)');
    assertEqual(H.parseCode('en-UK').suggestion, 'en-GB', 'podpowiedź en-GB');
    const res = H.analyze({ pageUrl: 'https://a.pl/x', canonical: 'https://a.pl/x', html: [{ lang: 'pl', href: 'https://a.pl/x', abs: 'https://a.pl/x' }, { lang: 'en', href: '/en/x', abs: 'https://a.pl/en/x' }, { lang: 'en', href: 'https://a.pl/en/y', abs: 'https://a.pl/en/y' }, { lang: 'de-DE', href: 'https://a.pl/de/x', abs: 'https://a.pl/de/x' }], header: [] });
    assertDeepEqual(res.findings.map((f) => f.id).sort(), ['hreflang-conflict', 'hreflang-no-generic', 'hreflang-no-x-default', 'hreflang-relative'].sort(), 'konflikt „en”, adres względny, brak x-default, tylko de-DE bez „de”');
    assertTrue(res.selfRef && res.selfCode === 'pl', 'self-reference: pl');
    assertDeepEqual(H.returnTargets(res).map((x) => x.url), ['https://a.pl/en/x', 'https://a.pl/en/y', 'https://a.pl/de/x'], 'cele linków zwrotnych bez strony bieżącej');
    const back = '<html><head><link rel="alternate" hreflang="pl" href="https://a.pl/x"></head></html>';
    const cr = (html, extra = {}) => H.checkReturn(Object.assign({ pageUrl: 'https://a.pl/x', canonical: 'https://a.pl/x', selfCode: 'pl', target: { url: 'https://a.pl/en/x', code: 'en' }, res: { ok: true, status: 200, url: 'https://a.pl/en/x', finalUrl: 'https://a.pl/en/x', headers: {}, text: html }, DOMParserCtor: w.DOMParser }, extra)).verdict;
    assertDeepEqual([cr(back), cr('<p>brak</p>'), cr(back.replace('"pl"', '"pl-PL"')), cr(back.replace('<head>', '<head><meta name="robots" content="noindex">'))], ['ok', 'no-return', 'code-mismatch', 'noindex'], 'link zwrotny: OK, brak, inny kod, noindex');
    assertEqual(cr('', { res: { ok: false, error: 'needs-permission', origin: 'https://b.pl/*' } }), 'blocked', 'bez zgody → „bez zgody” (bez żądania)');
  }

  suite('shared/seo/richResults.js — wymagane pola 12 typów + słownik schema.org (F-SCH-02)');
  {
    const { IonSEO, window: w } = loadContentScripts('<p>x</p>', SHARED.concat(['shared/seo/schemaorgVocab.js']));
    const R = IonSEO.RichResults;
    const V = IonSEO.SchemaVocab;
    assertEqual(Object.keys(R.TYPES).length, 24, '24 rodziny reguł (v0.6.0: 21 z regułami + 3 wycofane przez Google)');
    assertTrue(V.version === '30.1' && V.types.Product.includes('Thing') && V.props.price.includes('Offer'), 'słownik schema.org 30.1: typy z nadtypami, właściwości z domenami');
    const jsonld = (data) => ({ jsonld: [{ index: 1, data }], microdata: [] });
    const v1 = R.validate(jsonld(PRODUCT));
    const n = v1.nodes[0];
    assertTrue(n.family === 'Product' && !n.issues.some((i) => i.severity === 'error'), 'Product z ofertą i recenzją: bez błędów (zagnieżdżona Review bez itemReviewed — nie błąd)');
    assertTrue(n.issues.some((i) => i.code === 'url' && i.prop === 'image') && n.issues.some((i) => i.code === 'recommended' && i.prop === 'brand'), 'image względny (ostrzeżenie), brak brand (zalecane)');
    const v2 = R.validate(jsonld({ '@type': 'Event', name: 'Bieg', startDate: '21.12.2026' }));
    assertDeepEqual(v2.nodes[0].issues.filter((i) => i.severity === 'error').map((i) => i.prop), ['location'], 'Event: brak wymaganego location');
    assertTrue(v2.nodes[0].issues.some((i) => i.code === 'date' && i.prop === 'startDate'), 'Event: data nie w ISO 8601');
    const v3 = R.validate(jsonld({ '@type': 'Recipe', name: 'Placek', image: 'https://a.pl/p.jpg', cookTime: '20 min' }));
    assertTrue(v3.nodes[0].issues.some((i) => i.code === 'duration' && i.prop === 'cookTime'), 'Recipe: czas „20 min” zamiast PT20M');
    const v4 = R.validate(jsonld({ '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'A' }, { '@type': 'ListItem', position: 2, name: 'B' }] }));
    assertDeepEqual(v4.nodes[0].issues.map((i) => i.prop), ['itemListElement[1].item'], 'Breadcrumb: item wymagany poza ostatnim elementem');
    const faq = R.validate(jsonld({ '@type': 'FAQPage', mainEntity: [{ '@type': 'Question', name: 'Q?', acceptedAnswer: { '@type': 'Answer' } }] }));
    assertTrue(!faq.nodes[0].issues.some((i) => i.severity === 'error') && faq.nodes[0].deprecated === 'richDeprecatedFaq' && faq.nodes[0].rulesDate === '2026-05', 'FAQPage: wycofany przez Google (2026-05) — bez reguł pól, tylko informacja (v1.4.1, D-157)');
    const dentist = R.validate(jsonld({ '@type': 'Dentist', name: 'Ząbek' }), V);
    assertTrue(dentist.nodes[0].family === 'LocalBusiness' && dentist.nodes[0].issues.some((i) => i.prop === 'address' && i.severity === 'error'), 'podtyp LocalBusiness (Dentist): wymagany address');
    const plumber = R.validate(jsonld({ '@type': 'Plumber', name: 'Hydro', address: 'ul. X' }));
    assertEqual(plumber.nodes.length, 0, 'Plumber bez słownika: nieznany podtyp — bez reguł (nie zgadujemy)');
    const pv = R.validate(jsonld({ '@type': 'Plumber', name: 'Hydro', address: 'ul. X' }), V);
    assertEqual(pv.nodes[0].family, 'LocalBusiness', 'ze słownikiem: Plumber → LocalBusiness');
    const vv = R.validate(jsonld(PRODUCT), V);
    assertTrue(vv.nodes[0].issues.some((i) => i.code === 'vocab-prop' && i.prop === 'kolorek') && vv.findings.some((f) => f.id === 'rich-vocab'), 'słownik: nieznana właściwość „kolorek”');
    const vt = R.validate(jsonld({ '@type': 'Produkt', name: 'x' }), V);
    assertTrue(vt.nodes[0].issues.some((i) => i.code === 'vocab-type'), 'słownik: nieznany typ „Produkt”');
    const md = R.validate({ jsonld: [], microdata: [{ type: 'https://schema.org/Product', props: { name: ['Mikro'] } }] });
    assertTrue(md.nodes[0].family === 'Product' && md.nodes[0].issues.some((i) => i.code === 'one-of'), 'Microdata: Product bez offers/review/aggregateRating → błąd one-of');
    void w;
  }

  suite('shared/seo/audit.js — wynik, „brak danych”, profile, reguły użytkownika (F-OVR-05)');
  {
    const { IonSEO } = loadContentScripts(PAGE, CONTENT_FILES, PAGE_URL, cc());
    const scan = IonSEO.PageScan.scan({ frameId: 0 });
    const S = loadContentScripts('<p>x</p>', SHARED).IonSEO;
    const meta = S.Meta.analyze(scan);
    const headings = S.Headings.analyze(scan.headings);
    const images = S.Images.analyze(scan);
    const schema = S.Schema.analyze(scan);
    const a = { scan, meta, headings, images, schema, links: S.Links.analyze(scan, {}), social: S.Social.analyze(scan, meta), canonical: { findings: [], effective: PAGE_URL }, indexing: { bots: [{ bot: { id: 'googlebot' }, verdict: 'indexable', robots: { allowed: null } }], partial: true }, url: { findings: [] }, rich: S.RichResults.validate(schema), hreflang: S.Hreflang.analyze({ pageUrl: scan.url, html: meta.hreflang, header: [], canonical: PAGE_URL }), a11y: { checks: [], available: false } };
    const th = S.Storage.DEFAULT_THRESHOLDS;
    const res = S.Audit.run({ a, http: null, ssr: null, perf: null, links: null, th, profile: 'general' });
    const st = Object.fromEntries(res.results.map((r) => [r.id, r.status]));
    assertTrue(res.results.length >= 40, `reguł ogólnych ≥ 40 (${res.results.length})`);
    assertDeepEqual([st['http-status'], st['robots-allowed'], st['links-broken'], st['ssr-h1'], st['cwv-lcp']], ['na', 'na', 'na', 'na', 'na'], 'bez kliknięć: HTTP, robots, statusy linków, SSR, CWV = brak danych (żadnych żądań)');
    assertDeepEqual([st['title-present'], st['h1-present'], st['headings-order'], st.hreflang, st['img-alt'], st['jsonld-valid']], ['pass', 'pass', 'warn', 'fail', 'fail', 'pass'], 'meta i treść: title, H1, przeskok H1→H3, hreflang en-UK (błąd), obraz bez alt, JSON-LD');
    const naW = res.results.filter((r) => r.status === 'na').length;
    assertTrue(res.counts.na === naW && res.score === S.Audit.score(res.results.filter((r) => r.status !== 'na')), 'reguły „brak danych” nie wpływają na wynik');
    assertTrue(res.results.find((r) => r.id === 'title-length').titleParams.join() === '30,60', 'nazwa reguły z progiem z Ustawień');
    const strict = S.Audit.run({ a, th: Object.assign({}, th, { titleMax: 40 }), profile: 'general' });
    assertEqual(strict.results.find((r) => r.id === 'title-length').status, 'warn', 'próg z Ustawień: title > 40 znaków → ostrzeżenie');
    const shop = S.Audit.run({ a, th, profile: 'ecommerce' });
    const sst = Object.fromEntries(shop.results.map((r) => [r.id, r.status]));
    assertDeepEqual([sst['p-product-schema'], sst['p-product-offer'], sst['p-breadcrumbs']], ['pass', 'pass', 'warn'], 'profil sklepu: Product, oferta z ceną i walutą, brak okruszków');
    const local = S.Audit.run({ a, th, profile: 'local' });
    assertEqual(local.results.find((r) => r.id === 'p-local-phone').status, 'pass', 'profil firmy lokalnej: telefon z linku tel:');
    assertTrue(!res.results.some((r) => r.id.startsWith('p-')), 'profil ogólny bez reguł profili');
    const withCustom = S.Audit.run({ a, th, profile: 'general' }, { rules: [{ id: 'x', name: 'Moja', selector: 'p', check: 'exists', severity: 'error' }], results: [{ id: 'x', status: 'fail', count: 0, ids: [] }] });
    const cr = withCustom.results.find((r) => r.custom);
    assertTrue(cr && cr.status === 'fail' && cr.weight === 3 && withCustom.score < res.score, 'reguła użytkownika (error) obniża wynik');
    const boom = S.Audit.run({ a: Object.assign({}, a, { meta: null }), th, profile: 'general' });
    assertTrue(boom.results.every((r) => ['pass', 'warn', 'fail', 'na'].includes(r.status)), 'wyjątek w regule → „brak danych”, audyt działa dalej');
  }

  suite('shared/diff.js + shared/history.js — migawki, retencja, budżet (F-EXP-05)');
  {
    const browser = createFakeBrowser({});
    const { IonSEO } = loadContentScripts('<p>x</p>', SHARED, 'https://a.pl/', browser.api);
    const D = IonSEO.Diff;
    const ld = D.listDiff(['FAQ', 'FAQ', 'Opis'], ['FAQ', 'Cena']);
    assertDeepEqual([ld.added, ld.removed, ld.unchanged], [['Cena'], ['FAQ', 'Opis'], 1], 'diff list jak multizbiór (port IonScrape)');
    assertEqual(D.hash({ b: 1, a: [2] }), D.hash({ a: [2], b: 1 }), 'skrót niezależny od kolejności kluczy');
    const H = IonSEO.History;
    const snap = (i, url = 'https://a.pl/x', big = 0) => ({ id: `s${i}`, url, at: 1000 + i, title: `T${i}`, h1: ['A'], headings: [], findings: [], pad: 'x'.repeat(big) });
    for (let i = 0; i < 7; i++) await H.add(snap(i), 5);
    const all = await H.list();
    assertDeepEqual(all.map((s) => s.id), ['s6', 's5', 's4', 's3', 's2'], 'retencja: 5 najnowszych, najstarsze usunięte');
    const pr = H.prune([snap(1, 'u', 3e6), snap(2, 'u', 3e6), snap(3, 'u', 10)], 50);
    assertTrue(pr.kept.length === 2 && pr.removed === 1 && H.byteSize(pr.kept) <= H.BUDGET_BYTES, 'budżet 5 MB: przycięcie najstarszych');
    const c = H.compare({ title: 'A', h1: ['X'], headings: [{ level: 2, text: 'Q' }], links: { total: 1 } }, { title: 'B', h1: ['X'], headings: [{ level: 2, text: 'Q' }, { level: 2, text: 'R' }], links: { total: 2 } });
    const byKey = Object.fromEntries(c.map((r) => [r.key, r]));
    assertTrue(byKey.title.status === 'changed' && byKey.h1.status === 'unchanged' && byKey.headings.added[0].text === 'R' && byKey.links.status === 'changed', 'porównanie: title zmieniony, H1 bez zmian, nowy H2, liczby linków');
    assertTrue(!('ionseo_snapshots' in browser.session.data) && Array.isArray(browser.local.data.ionseo_snapshots), 'migawki w storage.local (nie session)');
    // v1.0.0 (D-97): sekrety w adresach maskowane przed zapisem w storage.local
    const stubA = { scan: { url: 'https://a.pl/x?token=TAJNE&page=2#h', words: 1 }, indexing: { bots: [] }, meta: { title: { text: 'T' }, description: { text: '' }, robots: [], canonical: { href: 'https://u:p@a.pl/x?sid=TAJNE' }, lang: 'pl', hreflang: [{ lang: 'en', abs: 'https://a.pl/en?key=TAJNE' }] }, headings: { headings: [] }, schema: { types: [] }, links: { summary: {} }, images: { summary: {} } };
    const built = H.build({ a: stubA, findings: [], version: '1.0.0' });
    assertTrue(!JSON.stringify(built).includes('TAJNE') && !built.canonical.includes('u:p@') && /page=2/.test(built.url), 'migawka: token/sid/key i dane logowania zamaskowane, zwykłe parametry zostają');
    await H.add(built, 5);
    assertEqual((await H.forUrl('https://a.pl/x?token=INNE&page=2')).length, 1, 'forUrl porównuje po zamaskowanym adresie');
    await H.clear();
    assertEqual((await H.list()).length, 0, 'wyczyszczenie migawek');
  }

  suite('shared/export/reportHtml.js — raport do druku bez skryptów, escapowanie (F-EXP-03)');
  {
    const { IonSEO, window: w } = loadContentScripts('<p>x</p>', SHARED);
    const labels = new Proxy({}, { get: (_, k) => String(k) });
    const data = { meta: { version: '0.5.0', generatedLocal: 'dziś', url: 'https://a.pl/<script>', title: '<img src=x onerror=alert(1)>', lang: 'pl' }, labels, score: 72, profileLabel: 'ogólny', categories: [{ label: 'Meta', score: 80, counts: { pass: 4, warn: 1, fail: 0, na: 0 } }], rules: [{ status: 'fail', statusLabel: 'Błąd', catLabel: 'Meta', title: 'R', detail: 'x'.repeat(400) }], summary: [{ field: 'Title', value: '<b>x</b>' }], findings: [{ severity: 'error', severityLabel: 'Błąd', message: 'M' }], sections: [{ title: 'S', columns: ['A'], rows: [['https://bardzo.dlugi/' + 'a'.repeat(300)]] }] };
    const html = IonSEO.ReportHtml.standalone(data, w.document);
    assertTrue(html.startsWith('<!doctype html>') && !/<script/i.test(html.replace('&lt;script&gt;', '')), 'samodzielny .html bez <script>');
    assertTrue(html.includes('&lt;img src=x onerror=alert(1)&gt;') && !html.includes('<img src=x'), 'dane strony escapowane (textContent)');
    assertTrue(/@page \{ size: A4/.test(html) && /table-layout: fixed/.test(html) && /overflow-wrap:anywhere/.test(html) && /break-inside: avoid/.test(html), 'druk A4: stały układ tabel, łamanie długich adresów, wiersze bez dzielenia');
    const md = IonSEO.ReportHtml.markdown(data);
    assertTrue(md.includes('**score: 72/100**') && md.includes('| Meta | 80 |'), 'Markdown z tych samych danych');
  }

  suite('content/devTools.js — CSS off/on, obrysy, informacje (F-DEV-01…03)');
  {
    const { IonSEO, window: w } = loadContentScripts(PAGE, CONTENT_FILES, PAGE_URL, cc());
    w.document.cookie = 'sesja=tajna123';
    const D = IonSEO.DevTools;
    const div = w.document.querySelector('.opis-kategorii');
    const off = D.cssOff();
    assertTrue(off.cssOff && off.sheets >= 1 && off.inline === 1 && !div.hasAttribute('style') && [...w.document.styleSheets].every((s) => s.disabled), 'CSS wyłączony: arkusze disabled, atrybut style przeniesiony');
    const on = D.cssOn();
    assertTrue(!on.cssOff && div.getAttribute('style') === 'padding:3px' && !div.hasAttribute('data-ionseo-style') && [...w.document.styleSheets].every((s) => !s.disabled), 'CSS przywrócony bez przeładowania');
    w.Element.prototype.getBoundingClientRect = function () { return { width: 10, height: 10, top: 0, left: 0, right: 10, bottom: 10 }; };
    const o = D.outline('deprecated');
    assertTrue(o.ok && o.total === 1 && IonSEO.Highlighter.state().counts['dev-outline'] === 1, 'obrys przestarzałych znaczników: <font>');
    assertTrue(D.outline('landmarks').total === 4, 'obrys landmarków: header, nav, main, footer');
    assertEqual(D.outline('nieznany').ok, false, 'nieznany rodzaj obrysu odrzucony');
    const info = D.info();
    assertTrue(info.cookies.length === 1 && info.cookies[0].name === 'sesja' && info.cookies[0].length === 8 && !JSON.stringify(info).includes('tajna123'), 'cookies: tylko nazwa i długość wartości');
    assertTrue(info.metas.some((m) => m.key === 'name=viewport') && info.links.some((l) => l.rel === 'canonical') && info.styles.some((s) => s.party === 'inline'), 'meta, link, style');
  }

  suite('Panel — zakładka Audyt, raport, migawki, hreflang, wyniki rozszerzone, Narzędzia');
  {
    const pages = {
      [PAGE_URL]: PAGE,
      'https://sklep.pl/de/turbo': `<html><head><link rel="alternate" hreflang="pl" href="${PAGE_URL}"></head></html>`,
      'https://shop.example.com/en/turbo': '<html><head><title>EN</title></head></html>',
    };
    const browser = createFakeBrowser({ pages, granted: ['https://sklep.pl/*'] });
    browser.local.data.ionseo_rules = [{ id: 'opis', name: 'Opis kategorii ≥ 50 znaków', selector: '.opis-kategorii', check: 'lengthMin', value: 50, severity: 'warning' }];
    const tabId = await browser.openTab(PAGE_URL);
    const { w, doc, P, blobs, readBlob } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis && P.state.a11yFacts), 'analiza + fakty dostępności (hook po skanie)');
    const before = browser.fetchLog.length;
    P.switchView('audit');
    assertTrue(!doc.getElementById('audit-results').classList.contains('ion-hidden'), 'zakładka Audyt widoczna');
    const score = doc.querySelector('.ion-score-value').textContent;
    assertTrue(/^\d+$/.test(score) && P.state.audit.score === Number(score), `wynik audytu ${score}/100`);
    const problemRows = [...doc.querySelectorAll('#audit-list .ion-audit-row')];
    assertTrue(doc.getElementById('audit-filter').value === 'problems' && problemRows.length > 0 && problemRows.every((r) => r.classList.contains('st-fail') || r.classList.contains('st-warn')) && !!doc.querySelector('#audit-list .ion-audit-rest button'), 'v1.4.1 (U-08): domyślnie tylko błędy i ostrzeżenia + „Pokaż wszystkie reguły”');
    assertTrue(!doc.querySelector('#audit-list .ion-audit-row .ion-badge') && /Waga reguły w wyniku: [123]/.test(problemRows[0].title), 'v1.4.1: waga reguły tylko w podpowiedzi');
    assertTrue(/sprawdzono \d+ z \d+ reguł/.test(doc.querySelector('.ion-audit-coverage').textContent), 'v1.4.1 (F-02a): pokrycie audytu obok wyniku');
    doc.querySelector('#audit-list .ion-audit-rest button').click();
    const rows = [...doc.querySelectorAll('#audit-list .ion-audit-row')];
    assertTrue(rows.length >= 40, `lista reguł (${rows.length})`);
    const custom = P.state.audit.results.find((r) => r.custom);
    assertTrue(custom && custom.status === 'fail' && custom.title.startsWith('Opis kategorii'), 'reguła użytkownika z storage.local sprawdzona w DOM strony');
    assertEqual(browser.fetchLog.length, before, 'audyt bez żądań sieciowych');
    const na = rows.find((li) => li.dataset.rule === 'http-status');
    na.click();
    assertEqual(P.state.view, 'http', 'klik w „brak danych” → zakładka, która je zbiera');
    P.switchView('audit');
    doc.querySelector('#audit-list [data-rule="img-alt"]').click();
    const tw = browser.tabWindow(tabId);
    assertTrue(await waitFor(() => tw.IonSEO.Highlighter.state().counts.audit === 2), 'klik w regułę → podświetlenie obrazów bez alt (2: obraz w linku i #noalt)');
    doc.getElementById('audit-profile').value = 'ecommerce';
    doc.getElementById('audit-profile').dispatchEvent(new w.Event('change'));
    assertTrue(await waitFor(() => P.state.audit && P.state.audit.profile === 'ecommerce' && browser.local.data.ionseo_settings.auditProfile === 'ecommerce'), 'zmiana profilu zapisana w Ustawieniach');
    assertTrue(!!doc.querySelector('#audit-list [data-rule="p-product-schema"]'), 'reguły profilu sklepu w liście');
    assertTrue(doc.getElementById('a11y-list').textContent.includes('Przyciski bez dostępnej nazwy: 1'), 'karta dostępności');
    assertTrue(doc.getElementById('overview-summary').textContent.includes('/100 (sklep internetowy)'), 'Przegląd: wynik audytu z profilem');

    // Raport do druku (storage.session + karta rozszerzenia) i strona raportu.
    const created = browser.stats.created.length;
    doc.getElementById('btn-report-open').click();
    assertTrue(await waitFor(() => browser.session.data.ionseo_report && browser.stats.created.length === created + 1), 'raport: dane w storage.session, nowa karta');
    assertEqual(browser.stats.created.at(-1), 'chrome-extension://test/popup/report.html', 'karta popup/report.html');
    const rp = new JSDOM(read('popup/report.html'), { runScripts: 'outside-only', url: 'chrome-extension://test/popup/report.html' });
    rp.window.chrome = browser.api;
    addWebApis(rp.window);
    for (const s of rp.window.document.querySelectorAll('script')) rp.window.eval(fs.readFileSync(path.resolve(path.join(ROOT, 'popup'), s.getAttribute('src')), 'utf8'));
    assertEqual(await rp.window.IonReport.ready, 'rendered', 'strona raportu renderuje dane');
    const rdoc = rp.window.document;
    assertTrue(rdoc.querySelector('.ion-report h1').textContent === 'Raport SEO strony — Ion SEO' && rdoc.querySelector('.score b').textContent.endsWith('/100'), 'raport: nagłówek i wynik');
    assertTrue([...rdoc.querySelectorAll('h2')].map((h) => h.textContent).includes('Hreflang') && rdoc.body.textContent.includes('en-UK'), 'raport: sekcja hreflang');
    assertTrue(!rdoc.querySelector('.ion-report script') && rdoc.querySelector('style').textContent.includes('@page'), 'raport: bez skryptów w treści, styl druku');
    let printed = 0;
    rp.window.print = () => printed++;
    rdoc.getElementById('btn-print').click();
    assertEqual(printed, 1, '„Drukuj / PDF” → window.print()');
    doc.getElementById('btn-report-html').click();
    assertTrue(await waitFor(() => blobs.length === 1), 'raport .html do Pobranych');
    const html = await readBlob(blobs[0]);
    assertTrue(html.startsWith('<!doctype html>') && !/<script/i.test(html) && html.includes('Buty Turbo'), 'plik .html bez skryptów');
    doc.getElementById('btn-report-copy').click();
    await sleep(10);
    assertTrue(P.state && doc.getElementById('report-status').textContent === 'Skopiowano.', 'raport Markdown do schowka');

    // Migawki: zapis, zmiana strony, porównanie.
    doc.getElementById('btn-snap-save').click();
    assertTrue(await waitFor(() => (browser.local.data.ionseo_snapshots || []).length === 1 && doc.querySelectorAll('#snap-list .ion-snap').length === 1), 'migawka zapisana i na liście');
    const saved = browser.local.data.ionseo_snapshots[0];
    assertTrue(saved.title.startsWith('Buty Turbo') && saved.auditScore !== null && !JSON.stringify(saved).includes('<html'), 'migawka: skrót analizy, bez HTML');
    tw.document.title = 'Buty Turbo — nowy title';
    tw.document.getElementById('h1').textContent = 'Buty Turbo 2';
    await P.analyze();
    doc.querySelector('#snap-list .ion-snap button').click();
    const diffText = doc.getElementById('snap-diff').textContent;
    assertTrue(diffText.includes('Buty Turbo — nowy title') && diffText.includes('+ Buty Turbo 2') && diffText.includes('− Buty Turbo'), 'porównanie z bieżącą: title i H1', diffText.slice(0, 200));

    // Hreflang: wpisy, problemy, linki zwrotne (inna domena tylko po zgodzie, jedno okno).
    P.switchView('indexing');
    assertTrue(doc.getElementById('idx-hreflang').textContent.includes('en-UK') && doc.getElementById('idx-hreflang-findings').textContent.includes('nieznany kod regionu'), 'karta hreflang: en-UK → błąd regionu');
    const f0 = browser.fetchLog.length;
    doc.getElementById('btn-hreflang-check').click();
    assertTrue(await waitFor(() => P.state.hreflangReturn), 'linki zwrotne sprawdzone');
    const ret = Object.fromEntries(P.state.hreflangReturn.rows.map((r) => [r.url, r.verdict]));
    assertDeepEqual(ret, { 'https://shop.example.com/en/turbo': 'blocked', 'https://sklep.pl/de/turbo': 'ok' }, 'de (ta sama domena): link zwrotny „pl” OK; en (inna domena): bez zgody');
    assertTrue(!browser.fetchLog.slice(f0).some((f) => f.url.includes('example.com')), 'domena bez zgody: zero żądań');
    const reqs = browser.stats.permissionRequests.length;
    doc.getElementById('btn-hreflang-allow').click();
    assertTrue(await waitFor(() => P.state.hreflangReturn.rows.every((r) => r.verdict !== 'blocked')), 'po zgodzie sprawdzona druga domena');
    assertEqual(browser.stats.permissionRequests.length, reqs + 1, 'jedno okno zgody');
    assertEqual(P.state.hreflangReturn.rows.find((r) => r.url.includes('example.com')).verdict, 'no-return', 'en: brak linku zwrotnego');
    assertTrue(P.state.analysis.hreflang.findings.some((f) => f.id === 'hreflang-no-return'), 'problem „brak linku zwrotnego” w analizie (audyt, raport)');

    // Wyniki rozszerzone + słownik schema.org leniwie.
    P.switchView('schema');
    assertTrue(doc.getElementById('schema-rich').textContent.includes('Product') && doc.getElementById('rich-meta').textContent.includes('bez słownika'), 'karta wyników rozszerzonych: Product, bez słownika');
    assertTrue(!w.IonSEO.SchemaVocab, 'słownik NIE jest wczytany przy starcie panelu');
    assertTrue(doc.getElementById('schema-rrt').href.startsWith('https://search.google.com/test/rich-results?url=') && doc.getElementById('schema-rrt').target === '_blank', 'Rich Results Test: link (wyjątek na kliknięcie)');
    // jsdom nie wczytuje <script src> — symulujemy onload wczytaniem pliku z paczki.
    const head = doc.head;
    const orig = head.appendChild.bind(head);
    head.appendChild = (node) => {
      const r = orig(node);
      if (node.tagName === 'SCRIPT') {
        assertEqual(node.getAttribute('src'), '../shared/seo/schemaorgVocab.js', 'dynamiczny <script> = słownik z paczki');
        w.eval(read('shared/seo/schemaorgVocab.js'));
        setTimeout(() => node.onload(), 0);
      }
      return r;
    };
    doc.getElementById('btn-rich-vocab').click();
    assertTrue(await waitFor(() => P.state.analysis.rich.vocabVersion === '30.1'), 'po kliknięciu słownik 30.1 i ponowna walidacja');
    assertTrue(doc.getElementById('schema-rich').textContent.includes('„kolorek” nie istnieje w schema.org'), 'nieznana właściwość wykryta słownikiem');

    // Narzędzia: CSS off/on, obrys, informacje, zoom.
    P.switchView('tools');
    await sleep(10);
    doc.getElementById('btn-tools-css').click();
    assertTrue(await waitFor(() => doc.getElementById('btn-tools-css').getAttribute('aria-pressed') === 'true' && [...tw.document.styleSheets].every((s) => s.disabled)), 'Wyłącz CSS → arkusze strony wyłączone');
    doc.getElementById('btn-tools-css').click();
    assertTrue(await waitFor(() => [...tw.document.styleSheets].every((s) => !s.disabled)), 'Przywróć CSS');
    doc.getElementById('tools-outline-kind').value = 'tables';
    doc.getElementById('btn-tools-outline').click();
    assertTrue(await waitFor(() => P.state.highlighted === 'dev-outline' && doc.getElementById('tools-status').textContent.includes('z 1')), 'obrys tabel');
    doc.getElementById('btn-tools-info').click();
    assertTrue(await waitFor(() => !doc.getElementById('tools-info-out').classList.contains('ion-hidden') && doc.getElementById('tools-metas').textContent.includes('name=viewport')), 'informacje o stronie');
    await P.toolsZoom(150);
    assertEqual(browser.tabs.get(tabId).zoom, 1.5, 'powiększenie 150% przez tabs.setZoom');
    assertEqual(doc.getElementById('tools-zoom-value').textContent, '150%', 'wartość powiększenia w panelu');
    assertTrue(browser.fetchLog.filter((f) => f.from === 'panel' && !f.url.includes('example.com')).length === 0, 'narzędzia i audyt bez żądań z panelu (poza zatwierdzonym hreflang)');

    suite('Ustawienia — progi (F-CFG-01) i reguły użytkownika (F-CFG-02)');
    const opt = await bootOptions(browser);
    opt.doc.getElementById('th-titleMax').value = '40';
    opt.doc.getElementById('th-titleMin').value = '999';
    await opt.O.saveThresholds();
    const th = browser.local.data.ionseo_settings.thresholds;
    assertTrue(th.titleMax === 40 && th.titleMin === 40, 'zapis progów z przycięciem (min ≤ max)');
    assertTrue(await waitFor(() => P.state.settings.thresholds.titleMax === 40 && P.state.audit.results.find((r) => r.id === 'title-length').status === 'warn'), 'otwarty panel przelicza audyt z nowym progiem (storage.onChanged)');
    assertTrue(P.state.analysis.meta.title.tooShortChars, 'Przegląd też używa progu (Meta.analyze z limitami: min 40 znaków)');
    opt.doc.getElementById('rules-input').value = '[{"id":"x","selector":"div[","check":"exists"}]';
    const r1 = await opt.O.saveRules();
    assertTrue(!r1.saved && opt.doc.getElementById('rules-errors').textContent.includes('niepoprawny albo za długi selektor'), 'błędna reguła nie jest zapisana, błąd z numerem reguły');
    assertEqual(browser.local.data.ionseo_rules.length, 1, 'poprzednie reguły zostały');
    opt.doc.getElementById('btn-rules-example').click();
    const r2 = await opt.O.saveRules();
    assertTrue(r2.saved && browser.local.data.ionseo_rules.length === 3, 'przykład zapisany (3 reguły)');
    assertTrue(await waitFor(() => P.state.customRules.length === 3), 'panel wczytuje nowe reguły');
    assertTrue(opt.doc.getElementById('data-info').textContent.includes('Migawki: 1'), 'Ustawienia: liczba migawek');
    opt.doc.getElementById('btn-snapshots-clear').click();
    assertTrue(await waitFor(() => (browser.local.data.ionseo_snapshots || []).length === 0), 'usunięcie wszystkich migawek');
    opt.doc.getElementById('snapshots-max').value = '1000';
    opt.doc.getElementById('snapshots-max').dispatchEvent(new opt.w.Event('change'));
    assertTrue(await waitFor(() => browser.local.data.ionseo_settings.snapshotsMax === 200), 'retencja migawek przycięta do 200');
  }
};
