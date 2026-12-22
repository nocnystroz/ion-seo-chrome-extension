/*
 * v1.0.1 — dane strukturalne „po ludzku” (F-SCH-04…07): shared/seo/schemaView.js
 * (karty 13 typów + generyczny, status z walidatora, graf @id, zgodność z treścią,
 * podsumowanie) i panel popup/modules/schemaViews.js (przełącznik Karty · Drzewo ·
 * Kod zapamiętany, textContent, obraz dopiero po kliknięciu, makieta z zastrzeżeniem,
 * SVG grafu, klik w węzeł → karta).
 */
const fs = require('fs');
const path = require('path');
const { suite, assertEqual, assertTrue, assertDeepEqual, loadContentScripts } = require('./helpers');
const { createFakeBrowser, waitFor, sleep } = require('./fakeBrowser');
const { bootPanel } = require('./popup.test.js');

const ROOT = path.join(__dirname, '..');
const FILES = ['shared/messaging.js', 'shared/strings.js', 'shared/seo/textStats.js', 'shared/seo/schema.js', 'shared/seo/richResults.js', 'shared/seo/schemaView.js'];
const jsonld = (...data) => ({ jsonld: data.map((d, i) => ({ index: i + 1, id: `0:${i + 1}`, data: d, raw: JSON.stringify(d) })), microdata: [], rdfa: [] });

const C = { '@context': 'https://schema.org' };
const TYPES = {
  product: Object.assign({}, C, { '@type': 'Product', name: 'But Turbo', image: 'https://sklep.pl/i.jpg', sku: 'T-1', gtin13: '5901234123457', brand: { '@type': 'Brand', name: 'Ion' }, aggregateRating: { '@type': 'AggregateRating', ratingValue: '4.4', reviewCount: '12' }, offers: { '@type': 'Offer', price: '399.00', priceCurrency: 'PLN', availability: 'https://schema.org/InStock' } }),
  article: Object.assign({}, C, { '@type': 'NewsArticle', headline: 'Jak biegać', author: [{ '@type': 'Person', name: 'Anna' }], datePublished: '2026-01-02', publisher: { '@type': 'Organization', name: 'Gazeta' } }),
  faq: Object.assign({}, C, { '@type': 'FAQPage', mainEntity: [{ '@type': 'Question', name: 'Jak dobrać rozmiar?', acceptedAnswer: { '@type': 'Answer', text: '<p>Zmierz stopę.</p>' } }] }),
  howto: Object.assign({}, C, { '@type': 'HowTo', name: 'Sznurowanie', totalTime: 'PT5M', step: [{ '@type': 'HowToStep', text: 'Przewlecz' }, { '@type': 'HowToSection', itemListElement: [{ '@type': 'HowToStep', name: 'Zawiąż', text: 'Podwójnie' }] }] }),
  breadcrumb: Object.assign({}, C, { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 2, name: 'Buty', item: 'https://sklep.pl/buty' }, { '@type': 'ListItem', position: 1, name: 'Sklep', item: 'https://sklep.pl/' }] }),
  localbusiness: Object.assign({}, C, { '@type': 'Restaurant', name: 'Bistro', telephone: '+48 1', address: { '@type': 'PostalAddress', streetAddress: 'Polna 1', addressLocality: 'Gdańsk' }, openingHoursSpecification: [{ dayOfWeek: 'https://schema.org/Monday', opens: '09:00', closes: '17:00' }], sameAs: ['https://facebook.com/bistro', 'javascript:alert(1)'] }),
  event: Object.assign({}, C, { '@type': 'Event', name: 'Bieg', startDate: '2026-12-31', location: { '@type': 'Place', name: 'Stadion', address: 'Gdańsk' } }),
  recipe: Object.assign({}, C, { '@type': 'Recipe', name: 'Owsianka', totalTime: 'PT1H30M', recipeIngredient: ['płatki', 'mleko'], aggregateRating: { ratingValue: 9, bestRating: 10 } }),
  job: Object.assign({}, C, { '@type': 'JobPosting', title: 'Kierowca', hiringOrganization: { '@type': 'Organization', name: 'Trans' }, datePosted: '2026-01-01', baseSalary: { '@type': 'MonetaryAmount', currency: 'PLN', value: { '@type': 'QuantitativeValue', minValue: 5000, maxValue: 7000 } } }),
  video: Object.assign({}, C, { '@type': 'VideoObject', name: 'Film', thumbnailUrl: 'https://cdn.pl/t.jpg', duration: 'PT2M5S', uploadDate: '2026-01-01' }),
  review: Object.assign({}, C, { '@type': 'Review', itemReviewed: { '@type': 'Product', name: 'Skarpety' }, reviewRating: { '@type': 'Rating', ratingValue: 3 }, author: { '@type': 'Person', name: 'Jan' } }),
  website: Object.assign({}, C, { '@type': 'WebSite', url: 'https://sklep.pl/', potentialAction: { '@type': 'SearchAction', target: 'https://sklep.pl/s?q={search_term_string}' } }),
  person: Object.assign({}, C, { '@type': 'Person', name: 'Anna Nowak', jobTitle: 'Trenerka', worksFor: { '@type': 'Organization', name: 'Klub' } }),
  generic: Object.assign({}, C, { '@type': 'Course', name: 'Kurs biegania', provider: { '@type': 'Organization', name: 'Klub' }, inLanguage: 'pl' }),
};

const GRAPH = Object.assign({}, C, { '@graph': [
  { '@type': 'WebSite', '@id': 'https://s.pl/#site', name: 'Sklep', publisher: { '@id': 'https://s.pl/#org' } },
  { '@type': 'WebPage', '@id': 'https://s.pl/p#page', isPartOf: { '@id': 'https://s.pl/#site' }, mainEntity: { '@id': 'https://s.pl/p#product' } },
  { '@type': 'Product', '@id': 'https://s.pl/p#product', name: 'But', brand: { '@id': 'https://s.pl/#missing' } },
  { '@type': 'Organization', '@id': 'https://s.pl/#org', name: 'Firma', parentOrganization: { '@id': 'https://s.pl/#holding' } },
  { '@type': 'Organization', '@id': 'https://s.pl/#holding', name: 'Holding', subOrganization: { '@id': 'https://s.pl/#org' } },
  { '@type': 'Person', '@id': 'https://s.pl/#lonely', name: 'Samotny' },
] });

const PAGE_URL = 'https://sklep.pl/buty/turbo';
const XSS = { '@context': 'https://schema.org', '@type': 'Product', name: '<img src=x onerror=alert(1)> But', image: 'https://sklep.pl/foto.jpg', offers: { '@type': 'Offer', price: '399.00', priceCurrency: 'PLN' } };
const PAGE = `<!doctype html><html lang="pl"><head><title>But</title>
<script type="application/ld+json">${JSON.stringify(XSS)}</script>
<script type="application/ld+json">${JSON.stringify(GRAPH)}</script>
<script type="application/ld+json">${JSON.stringify(TYPES.faq)}</script></head><body>
<main><h1>But</h1><p>Cena: 399,00 zł</p></main></body></html>`;

module.exports = async function run() {
  const { IonSEO } = loadContentScripts('<p>x</p>', FILES);
  const SV = IonSEO.SchemaView;
  const R = IonSEO.RichResults;
  const one = (d) => {
    const schema = jsonld(d);
    const rich = R.validate(schema);
    const e = SV.entities(schema, rich)[0];
    return { e, c: SV.card(e, SV.buildIndex(schema)), rich };
  };
  const field = (c, key) => (c.fields.find((f) => f.labelKey === key) || {});

  suite('schemaView — karty 13 typów + generyczna (F-SCH-04)');
  {
    let x = one(TYPES.product).c;
    assertTrue(x.kind === 'product' && x.title === 'But Turbo' && field(x, 'schFPrice').value === '399.00 PLN' && field(x, 'schFAvailability').valueKey === 'schAvailInStock' && field(x, 'schFBrand').value === 'Ion' && field(x, 'schFGtin').value === '5901234123457' && x.image === 'https://sklep.pl/i.jpg', 'Product: nazwa, cena+waluta, dostępność, marka, GTIN, obraz');
    assertTrue(x.rating && x.rating.value === '4.4' && x.rating.count === '12' && x.rating.stars === 4.5, 'Product: ocena 4,4 / 5, 12 opinii, 4,5 gwiazdki');
    x = one(TYPES.article).c;
    assertTrue(x.kind === 'article' && x.title === 'Jak biegać' && field(x, 'schFAuthor').value === 'Anna' && field(x, 'schFPublisher').value === 'Gazeta' && x.mock.kind === 'article', 'Article (NewsArticle): tytuł, autor, wydawca, makieta');
    x = one(TYPES.faq).c;
    assertDeepEqual(x.list.items, [{ title: 'Jak dobrać rozmiar?', text: 'Zmierz stopę.' }], 'FAQPage: pytanie → odpowiedź (bez znaczników HTML)');
    x = one(TYPES.howto).c;
    assertTrue(x.list.kind === 'steps' && x.list.items.length === 2 && x.list.items[1].title === 'Zawiąż' && field(x, 'schFTotalTime').value.key === 'schDurMS', 'HowTo: kroki (także z sekcji), czas 5 min');
    x = one(TYPES.breadcrumb).c;
    assertDeepEqual(x.list.items.map((i) => i.title), ['Sklep', 'Buty'], 'BreadcrumbList: ścieżka posortowana po position');
    x = one(TYPES.localbusiness).c;
    assertTrue(x.kind === 'localbusiness' && field(x, 'schFAddress').value === 'Polna 1, Gdańsk' && x.list.kind === 'hours' && x.list.items[0].title === 'Monday 09:00–17:00', 'LocalBusiness (Restaurant): adres, godziny');
    assertDeepEqual(x.sameAs, [{ url: 'https://facebook.com/bistro', host: 'facebook.com' }], 'sameAs: tylko http(s) (javascript: odrzucony)');
    x = one(TYPES.event).c;
    assertTrue(x.kind === 'event' && field(x, 'schFLocation').value === 'Stadion — Gdańsk' && field(x, 'schFStart').value === '2026-12-31', 'Event: miejsce i data');
    x = one(TYPES.recipe).c;
    assertTrue(x.kind === 'recipe' && x.list.kind === 'ingredients' && x.rating.stars === 4.5 && JSON.stringify(field(x, 'schFTotalTime').value) === JSON.stringify({ key: 'schDurHM', params: [1, 30] }), 'Recipe: składniki, ocena 9/10 → 4,5 gwiazdki, czas 1 h 30 min');
    x = one(TYPES.job).c;
    assertTrue(x.kind === 'job' && x.title === 'Kierowca' && field(x, 'schFHiringOrg').value === 'Trans' && field(x, 'schFSalary').value === '5000–7000 PLN', 'JobPosting: firma, widełki');
    x = one(TYPES.video).c;
    assertTrue(x.kind === 'video' && x.image === 'https://cdn.pl/t.jpg' && JSON.stringify(field(x, 'schFDuration').value) === JSON.stringify({ key: 'schDurMS', params: [2, 5] }), 'VideoObject: miniatura, czas 2 min 5 s');
    x = one(TYPES.review).c;
    assertTrue(x.kind === 'review' && x.title === 'Skarpety' && x.rating.value === '3' && x.rating.stars === 3, 'Review: oceniany obiekt, gwiazdki z reviewRating');
    x = one(TYPES.website).c;
    assertTrue(x.kind === 'website' && x.target === 'https://sklep.pl/s?q={search_term_string}', 'WebSite: SearchAction');
    x = one(TYPES.person).c;
    assertTrue(x.kind === 'person' && field(x, 'schFJobTitle').value === 'Trenerka' && field(x, 'schFWorksFor').value === 'Klub', 'Person: stanowisko, pracodawca');
    x = one(TYPES.generic).c;
    assertTrue(x.kind === 'generic' && field(x, 'schFName').value === 'Kurs biegania' && x.fields.some((f) => f.label === 'provider' && f.value === 'Klub') && field(x, 'schFLanguage').value === 'pl', 'typ bez karty: generyczna lista (znane pola po polsku, reszta po nazwie)');
    assertDeepEqual(SV.duration('P1DT2H'), { h: 26, m: 0, s: 0 }, 'ISO 8601: P1DT2H = 26 h');
    assertEqual(SV.duration('zła'), null, 'niepoprawny czas → null');
  }

  suite('schemaView — status z walidatora, zgodność, podsumowanie (F-SCH-05, F-SCH-07)');
  {
    assertEqual(SV.status(one(TYPES.product).e.rich), 'warn', 'Product bez zalecanych pól → ⚠');
    assertEqual(SV.status(one(Object.assign({}, C, { '@type': 'Product' })).e.rich), 'error', 'Product bez nazwy → ✖');
    assertEqual(SV.status(one(TYPES.howto).e.rich), 'deprecated', 'HowTo → typ wycofany');
    assertEqual(SV.status(one(TYPES.person).e.rich), 'none', 'Person → bez wyniku rozszerzonego');
    const ok = one(Object.assign({}, C, { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'A', item: 'https://a.pl/' }, { '@type': 'ListItem', position: 2, name: 'B', item: 'https://a.pl/b' }] }));
    assertEqual(SV.status(ok.e.rich), 'ok', 'kompletne okruszki → ✔');
    const schema = jsonld(TYPES.product, TYPES.faq);
    let rich = R.validate(schema);
    let list = SV.entities(schema, rich);
    assertEqual(SV.compliance(list[0], rich)[0].status, 'unchecked', 'bez odczytu treści → „nie sprawdzono”');
    const vis = { blocks: [{ id: 'b1', text: 'But Turbo', hidden: false }, { id: 'b2', text: 'Cena 199 zł', hidden: false }], headings: [{ id: 'h1', level: 1, text: 'But Turbo' }], links: [] };
    rich = R.validate(schema, null, { visible: vis });
    list = SV.entities(schema, rich);
    const cp = SV.compliance(list[0], rich);
    assertTrue(cp.some((c) => c.status === 'mismatch' && c.msgKey === 'schCmpPrice' && c.params[0] === '399.00') && cp.some((c) => c.status === 'ok' && c.elementIds.length), 'cena w danych ≠ na stronie → „niezgodne” prostym językiem; nazwa widoczna → podświetlenie');
    const cf = SV.compliance(list[1], rich);
    assertTrue(cf.some((c) => c.status === 'missing' && c.msgKey === 'schCmpQuestion') && cf.some((c) => c.msgKey === 'schCmpAnswer'), 'FAQ: pytanie i odpowiedź niewidoczne');
    assertEqual(SV.compliance({ source: 'Microdata', el: 'e1' }, rich)[0].status, 'dom', 'Microdata/RDFa: dane w elementach strony');
    assertDeepEqual(SV.summary(list, rich), { entities: 2, eligible: 1, errors: rich.counts.error, warnings: rich.counts.warning }, 'podsumowanie: encje, kwalifikujące się (FAQ wycofane — nie kwalifikuje się), błędy, ostrzeżenia');
  }

  suite('schemaView — graf @id (F-SCH-06)');
  {
    const g = SV.graph(jsonld(GRAPH));
    assertEqual(g.main, 'https://s.pl/p#product', 'encja główna: WebPage.mainEntity → Product');
    assertDeepEqual(g.nodes.filter((n) => n.orphan).map((n) => n.id), ['https://s.pl/#lonely'], 'osierocona encja (Person bez powiązań)');
    assertTrue(g.cycles.some((c) => c.includes('https://s.pl/#org') && c.includes('https://s.pl/#holding')), 'pętla Organization ↔ Organization');
    assertDeepEqual(g.unresolved.map((u) => [u.id, u.prop]), [['https://s.pl/#missing', 'brand']], 'nierozwiązane @id z nazwą pola');
    assertTrue(g.edges.some((e) => e.from === 'https://s.pl/#site' && e.to === 'https://s.pl/#org' && e.prop === 'publisher'), 'krawędź z nazwą właściwości');
    assertEqual(g.nodes.find((n) => n.main).level, 0, 'encja główna na poziomie 0');
    const anon = SV.graph(jsonld(TYPES.person, TYPES.event));
    assertEqual(anon.noIdCount, 2, 'encje bez @id policzone');
    const big = SV.graph(jsonld(Object.assign({}, C, { '@graph': Array.from({ length: 80 }, (_, i) => ({ '@type': 'Thing', '@id': `#n${i}`, name: `N${i}` })) })));
    assertTrue(big.truncated && big.nodes.length === SV.MAX_GRAPH, `limit ${SV.MAX_GRAPH} węzłów z flagą przycięcia`);
  }

  suite('Panel — Karty · Drzewo · Kod, textContent, obraz po kliknięciu, makieta, graf');
  {
    const browser = createFakeBrowser({ pages: { [PAGE_URL]: PAGE }, granted: ['https://sklep.pl/*'] });
    await browser.openTab(PAGE_URL);
    const { doc, P, images, w } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis && doc.querySelector('#schema-cards .ion-sch-card')), 'karty encji wyrenderowane');
    P.switchView('schema');
    const pressed = () => [...doc.querySelectorAll('#schema-view-switch [aria-pressed="true"]')].map((b) => b.dataset.schemaView);
    assertDeepEqual(pressed(), ['cards'], 'domyślnie widok Karty');
    assertTrue(!doc.getElementById('schema-cards').closest('.ion-sch-pane').classList.contains('ion-hidden') && doc.getElementById('schema-jsonld').closest('.ion-sch-pane').classList.contains('ion-hidden'), 'Karty widoczne, Drzewo ukryte');
    assertTrue(doc.getElementById('schema-summary').textContent.includes('Encje: ') && /kwalifikują się do wyników rozszerzonych: \d/.test(doc.getElementById('schema-summary').textContent), 'podsumowanie na górze zakładki');
    const prodCard = [...doc.querySelectorAll('#schema-cards .ion-sch-card')].find((c) => c.textContent.includes('onerror'));
    assertTrue(prodCard && !prodCard.querySelector('img') && prodCard.querySelector('.ion-sch-title').textContent.startsWith('<img'), 'wstrzyknięty <img onerror> w nazwie = tekst, nie element');
    assertEqual(images.length, 0, 'zero new Image() przed kliknięciem');
    const loadBtn = [...prodCard.querySelectorAll('button')].find((b) => b.textContent === 'Wczytaj obraz');
    loadBtn.click();
    assertEqual(images.length, 1, 'dokładnie jedno żądanie obrazu po kliknięciu');
    assertEqual(images[0].referrerPolicy, 'no-referrer', 'obraz bez referera');
    assertTrue(prodCard.textContent.includes('Orientacyjnie — Google nie gwarantuje') && prodCard.querySelector('.ion-sch-serp'), 'makieta wyniku Google z zastrzeżeniem');
    assertTrue(prodCard.querySelector('.ion-badge.warn, .ion-badge.err, .ion-badge.ok') && /spełnia wymagane|brakuje/.test(prodCard.textContent), 'znacznik statusu z walidatora');
    const svg = doc.querySelector('#schema-graph svg');
    assertTrue(svg && svg.querySelectorAll('g.ion-sch-node').length === 8 && svg.querySelector('g.ion-sch-node.main') && svg.querySelector('g.ion-sch-node.orphan'), 'SVG: 8 węzłów (6 z @graph + 2 bloki bez @id), encja główna, osierocona');
    assertTrue(doc.getElementById('schema-graph-notes').textContent.includes('Pętla') && doc.getElementById('schema-graph-notes').textContent.includes('#missing'), 'ostrzeżenia grafu: pętla, nierozwiązane @id');
    const prodNode = [...svg.querySelectorAll('g.ion-sch-node')].find((g) => g.dataset.nodeId === 'https://s.pl/p#product');
    prodNode.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    const target = [...doc.querySelectorAll('#schema-cards .ion-sch-card')].find((c) => c.classList.contains('ion-flash'));
    assertTrue(target && target.querySelector('.ion-sch-title').textContent === 'But', 'klik w węzeł → mignięcie właściwej karty');
    const cmp = prodCard.querySelector('.ion-sch-cmp');
    // v1.5.0 (D-180): jeden przycisk na górze widoku Schema zamiast przycisku w każdej karcie encji.
    assertTrue(cmp && cmp.textContent.includes('Nie sprawdzono') && ![...cmp.querySelectorAll('button')].some((b) => /zgodno/i.test(b.textContent)), 'zgodność: „nie sprawdzono” bez przycisku w karcie');
    const topBtn = doc.getElementById('btn-rich-visible');
    assertTrue(topBtn && topBtn.closest('.ion-card') === doc.getElementById('schema-summary').closest('.ion-card') && doc.querySelectorAll('#view-schema button').length === [...doc.querySelectorAll('#view-schema button')].filter((b) => b.id !== 'btn-rich-visible' && !/zgodno/i.test(b.textContent)).length + 1, 'jeden przycisk „Sprawdź zgodność” — w pierwszej karcie Schema');
    topBtn.click();
    assertTrue(await waitFor(() => P.state.analysis.rich.visibleChecked), 'przycisk na górze uruchamia sprawdzenie zgodności');
    const faqCard = [...doc.querySelectorAll('#schema-cards .ion-sch-card')].find((c) => c.textContent.includes('Jak dobrać rozmiar?'));
    assertTrue(/Pytania „jak dobrać rozmiar\?” nie widać na stronie/i.test(faqCard.textContent), 'FAQ: zdanie po ludzku o niewidocznym pytaniu');
    // Przełącznik zapamiętany.
    doc.querySelector('#schema-view-switch [data-schema-view="code"]').click();
    await sleep(5);
    assertEqual(browser.local.data.ionseo_schema_view, 'code', 'wybór widoku zapisany w storage.local');
    assertTrue(!doc.getElementById('schema-code').closest('.ion-sch-pane').classList.contains('ion-hidden') && doc.querySelectorAll('#schema-code pre').length === 3, 'Kod: 3 bloki surowe');
    const again = await bootPanel(browser);
    assertTrue(await waitFor(() => again.P.state.analysis), 'drugi panel: analiza');
    assertDeepEqual([...again.doc.querySelectorAll('#schema-view-switch [aria-pressed="true"]')].map((b) => b.dataset.schemaView), ['code'], 'po ponownym otwarciu: widok Kod');
  }
};
