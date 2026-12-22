/*
 * v0.6.0 (S12) — F-SCH-02 pełna walidacja danych strukturalnych:
 * shared/seo/richResults.js (21 rodzin + Merchant listing + 3 wycofane typy,
 * RDFa, typy wartości i enumeracje, rangeIncludes ze słownika, odwołania @id,
 * zgodność z widoczną treścią), słownik schema.org (scripts/build-schemaorg-vocab.js
 * → shared/seo/schemaorgVocab.js) oraz panel: „Sprawdź zgodność z widoczną
 * treścią”, filtr wagi, „Pokaż na stronie” (Microdata/RDFa → element, JSON-LD →
 * bloki z widocznymi danymi), eksport z kodem, wartością i stanem reguł.
 */
const fs = require('fs');
const path = require('path');
const { suite, assertEqual, assertTrue, assertDeepEqual, loadContentScripts } = require('./helpers');
const { createFakeBrowser, waitFor, sleep } = require('./fakeBrowser');
const { bootPanel } = require('./popup.test.js');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const FILES = ['shared/messaging.js', 'shared/strings.js', 'shared/seo/textStats.js', 'shared/seo/schema.js', 'shared/seo/richResults.js', 'shared/seo/schemaorgVocab.js'];

const jsonld = (...data) => ({ jsonld: data.map((d, i) => ({ index: i + 1, id: `0:${i + 1}`, data: d })), microdata: [], rdfa: [] });
const codes = (n, sev) => n.issues.filter((i) => !sev || i.severity === sev).map((i) => `${i.code}:${i.prop}`);

const PAGE_URL = 'https://sklep.pl/buty/turbo';
const PRODUCT = { '@context': 'https://schema.org', '@type': 'Product', name: 'But Turbo', image: 'https://sklep.pl/i.jpg', offers: { '@type': 'Offer', price: '399.00', priceCurrency: 'PLN', availability: 'https://schema.org/InStock' } };
const FAQ = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: [{ '@type': 'Question', name: 'Jak dobrać rozmiar?', acceptedAnswer: { '@type': 'Answer', text: '<p>Zmierz stopę wieczorem.</p>' } }, { '@type': 'Question', name: 'Czy jest darmowa dostawa?', acceptedAnswer: { '@type': 'Answer', text: 'Tak, od 200 zł.' } }] };
const PAGE = `<!doctype html><html lang="pl"><head><title>But Turbo</title>
<script type="application/ld+json">${JSON.stringify(PRODUCT)}</script>
<script type="application/ld+json">${JSON.stringify(FAQ)}</script></head><body>
<main><h1>But Turbo</h1><p id="cena">Cena: 399,00 zł</p>
<h2>Jak dobrać rozmiar?</h2><p>Zmierz stopę wieczorem.</p>
<div vocab="https://schema.org/" typeof="Event" id="ev"><span property="name">Bieg Turbo</span> <span property="startDate">2026-12-31</span></div>
<div itemscope itemtype="https://schema.org/Product" id="md"><span itemprop="name">Skarpety</span></div></main></body></html>`;

module.exports = async function run() {
  const { IonSEO, window: w } = loadContentScripts('<p>x</p>', FILES);
  const R = IonSEO.RichResults;
  const V = IonSEO.SchemaVocab;

  suite('Słownik schema.org 30.1 — zakresy wartości i enumeracje (scripts/build-schemaorg-vocab.js)');
  {
    const src = read('shared/seo/schemaorgVocab.js');
    assertTrue(V.version === '30.1' && Object.keys(V.types).length > 900 && Object.keys(V.props).length > 1500, 'wersja 30.1: > 900 typów, > 1500 właściwości');
    assertTrue(V.ranges.availability.includes('ItemAvailability') && V.ranges.price.includes('Number') && V.ranges.startDate.includes('Date'), 'rangeIncludes: availability → ItemAvailability, price → Number, startDate → Date');
    assertTrue(!V.ranges.name && !V.ranges.alternateName, 'zakres „tylko Text” pominięty (oszczędność miejsca)');
    assertTrue(V.enums.ItemAvailability.includes('InStock') && V.enums.EventStatusType.includes('EventCancelled') && V.enums.OfferItemCondition.includes('NewCondition'), 'członkowie enumeracji: InStock, EventCancelled, NewCondition');
    assertTrue(src.length < 200 * 1024, `rozmiar słownika < 200 KB (${Math.round(src.length / 1024)} KB)`);
    assertTrue(/rangeIncludes/.test(read('scripts/build-schemaorg-vocab.js')) && /RĘCZNIE/.test(read('scripts/build-schemaorg-vocab.js')), 'skrypt generujący: rangeIncludes, uruchamiany ręcznie');
    for (const [k, list] of Object.entries(R.ENUMS)) assertDeepEqual(list.filter((m) => !V.enums[k].includes(m)), [], `wbudowana lista ${k} zgodna ze słownikiem`);
  }

  suite('richResults — nowe typy (S12), Merchant listing, typy wycofane');
  {
    assertEqual(Object.keys(R.TYPES).length, 24, '24 rodziny: 21 z regułami + HowTo, ClaimReview, SpecialAnnouncement (wycofane)');
    const one = (d, vocab) => R.validate(jsonld(d), vocab).nodes[0];
    const app = one({ '@type': 'MobileApplication', name: 'Biegacz', offers: { '@type': 'Offer', priceCurrency: 'PLN' } });
    assertTrue(app.family === 'SoftwareApplication' && codes(app, 'error').includes('required:offers.price') && codes(app, 'error').includes('required:aggregateRating|review'), 'SoftwareApplication (alias MobileApplication): wymagane offers.price i ocena');
    const ds = one({ '@type': 'Dataset', name: 'Pogoda', description: 'Za krótko' });
    assertTrue(ds.family === 'Dataset' && codes(ds, 'info').includes('length:description') && !codes(ds, 'error').length, 'Dataset: opis < 50 znaków → informacja o długości');
    const qa = one({ '@type': 'QAPage', mainEntity: { '@type': 'Question', name: 'Jak?', acceptedAnswer: { '@type': 'Answer', text: 'Tak.' } } });
    assertDeepEqual(codes(qa, 'error'), ['required:mainEntity.answerCount'], 'QAPage: brak answerCount');
    const prof = one({ '@type': 'ProfilePage', mainEntity: { '@type': 'Person' }, dateCreated: 'wczoraj' });
    assertTrue(codes(prof, 'error').includes('required:mainEntity.name') && codes(prof, 'warning').includes('date:dateCreated'), 'ProfilePage: mainEntity.name wymagane, data ISO');
    const post = one({ '@type': 'DiscussionForumPosting', author: { '@type': 'Person', name: 'Ola' }, datePublished: '2026-01-02' });
    assertDeepEqual(codes(post, 'error'), ['required:text|image|video'], 'DiscussionForumPosting: wymagane text, image albo video');
    assertEqual(R.validate(jsonld({ '@type': 'ImageObject', contentUrl: 'https://a.pl/x.jpg', width: 10 })).nodes.length, 0, 'ImageObject bez metadanych licencji: reguły nie dotyczą (bez szumu dla Yoast @graph)');
    const img = one({ '@type': 'ImageObject', creditText: 'Fot. Ola' });
    assertTrue(img.family === 'ImageObject' && codes(img, 'error').includes('required:contentUrl'), 'ImageObject z licencją: contentUrl wymagany');
    const emp = one({ '@type': 'EmployerAggregateRating', ratingValue: 4 });
    assertTrue(codes(emp, 'error').includes('required:itemReviewed') && codes(emp, 'error').includes('required:ratingCount|reviewCount'), 'EmployerAggregateRating: itemReviewed i liczba ocen');
    const vr = one({ '@type': 'VacationRental', name: 'Domek', identifier: 'd1', image: 'https://a.pl/d.jpg', latitude: '52.1', longitude: 'dużo', containsPlace: { '@type': 'Accommodation' } });
    assertTrue(codes(vr, 'error').includes('required:containsPlace.occupancy') && codes(vr, 'error').includes('number:longitude'), 'VacationRental: occupancy wymagane, longitude nie liczba (zły typ wymaganego = błąd)');
    const mv = one({ '@type': 'Movie', name: 'Film' });
    assertDeepEqual(codes(mv, 'error'), ['required:image'], 'Movie: image wymagany');
    const howto = R.validate(jsonld({ '@type': 'HowTo', name: 'Jak zawiązać buty' }));
    assertTrue(howto.nodes[0].deprecated === 'richDeprecatedHowTo' && !howto.nodes[0].issues.length && howto.findings.some((f) => f.id === 'rich-deprecated'), 'HowTo: wycofany przez Google — bez reguł, informacja');
    assertTrue(howto.nodes[0].rulesDate === '2023-09' && R.validate(jsonld(PRODUCT)).nodes[0].rulesDate === '2026-09' && R.RULES_DATE === '2026-12', 'data reguł per typ (HowTo 2023-09, Product 2026-09 — v1.6.0) i globalna');
    assertTrue(Object.values(R.TYPES).every((d) => d.doc) && R.validate(jsonld(PRODUCT)).nodes[0].docUrl === R.DOCS + 'product-snippet', 'każdy typ ma link do dokumentacji Google');

    const merchant = one({ '@type': 'Product', name: 'But', offers: { '@type': 'Offer', price: 399 } });
    assertTrue(merchant.profiles.some((p) => p.rule === 'MerchantListing') && merchant.issues.some((i) => i.rule === 'MerchantListing' && i.severity === 'error' && i.prop === 'offers.priceCurrency|priceSpecification.priceCurrency'), 'Product z Offer → także Merchant listing: priceCurrency wymagane (błąd)');
    assertTrue(merchant.issues.filter((i) => i.prop === 'image').length === 1 && merchant.issues.find((i) => i.prop === 'image').severity === 'error', 'image: zalecane w snippet, wymagane w Merchant listing → jeden wpis, błąd');
    const agg = one({ '@type': 'Product', name: 'But', offers: { '@type': 'AggregateOffer', lowPrice: 100, priceCurrency: 'PLN' } });
    assertTrue(!agg.profiles.length && !codes(agg, 'error').length, 'AggregateOffer: tylko product snippet (bez Merchant listing)');
  }

  suite('richResults — typy wartości, enumeracje, rangeIncludes');
  {
    const prod = (offers) => R.validate(jsonld({ '@type': 'Product', name: 'But', image: 'https://a.pl/i.jpg', offers: Object.assign({ '@type': 'Offer', priceCurrency: 'PLN' }, offers) })).nodes[0];
    assertTrue(codes(prod({ price: '399 zł' }), 'error').includes('number:offers.price'), 'price „399 zł” → błąd (zły typ wymaganego)');
    assertTrue(!codes(prod({ price: '399.00' })).some((c) => c.startsWith('number')) && !codes(prod({ price: 399 })).some((c) => c.startsWith('number')), 'price 399.00 i 399 → OK');
    assertTrue(codes(prod({ price: 1, availability: 'Dostępny' }), 'warning').includes('enum:offers.availability'), 'availability spoza ItemAvailability → ostrzeżenie');
    assertTrue(!codes(prod({ price: 1, availability: 'InStock' })).some((c) => c.startsWith('enum')) && !codes(prod({ price: 1, availability: 'http://schema.org/OutOfStock' })).some((c) => c.startsWith('enum')), 'availability: krótka nazwa i pełny URL schema.org → OK');
    assertTrue(codes(prod({ price: 1, priceCurrency: 'zł' }), 'error').includes('currency:offers.priceCurrency'), 'priceCurrency „zł” → błąd (wymagane w Merchant listing)');
    assertTrue(R.checkValue('pierwszy', ['Integer']).code === 'number' && R.checkValue(1.5, ['Integer']).code === 'integer' && R.checkValue('2', ['Integer']) === null, 'Integer: tekst / ułamek / „2”');
    const ev = R.validate(jsonld({ '@type': 'Event', name: 'Bieg', startDate: '2026-12-31', location: { '@type': 'Place', address: 'Warszawa' }, eventStatus: 'Odwołane' }), V).nodes[0];
    assertTrue(codes(ev, 'warning').includes('enum:eventStatus'), 'Event: eventStatus spoza EventStatusType (ze słownikiem)');
    const bk = R.validate(jsonld({ '@type': 'Book', name: 'X', numberOfPages: 'dużo', isFamilyFriendly: 'tak' }), V).nodes[0];
    assertTrue(!bk.family && codes(bk, 'warning').includes('number:numberOfPages') && codes(bk, 'warning').includes('boolean:isFamilyFriendly'), 'typ bez reguł Google (Book): zakresy ze słownika — Integer i Boolean');
    const art = R.validate(jsonld({ '@type': 'Article', headline: 'X', author: 'Jan Kowalski', publisher: { '@type': 'Offer' } }), V).nodes[0];
    assertTrue(codes(art, 'info').includes('text-for-object:author') && codes(art, 'warning').includes('range:publisher'), 'Article: author jako tekst (podpowiedź), publisher typu Offer (zły zakres)');
    const ok = R.validate(jsonld(PRODUCT), V).nodes[0];
    assertDeepEqual(codes(ok, 'error'), [], 'poprawny Product ze słownikiem: bez błędów');
  }

  suite('richResults — odwołania @id i konflikty');
  {
    const graph = { '@context': 'https://schema.org', '@graph': [
      { '@type': 'Product', '@id': '#p', name: 'But', image: 'https://a.pl/i.jpg', offers: { '@id': '#o' }, review: { '@id': '#r' } },
      { '@type': 'Offer', '@id': '#o', price: '10.00', priceCurrency: 'PLN' },
      { '@type': 'Review', '@id': '#r', author: { '@type': 'Person', name: 'Ola' }, reviewRating: { '@type': 'Rating', ratingValue: 5 } },
    ] };
    const v = R.validate(jsonld(graph));
    const p = v.nodes.find((n) => n.family === 'Product');
    assertDeepEqual(codes(p, 'error'), [], 'offers {"@id":"#o"} rozwiązane z @graph — cena i waluta znalezione');
    assertTrue(!v.nodes.some((n) => n.family === 'Review'), 'Review wskazana przez Product: bez reguł samodzielnej recenzji (brak fałszywego itemReviewed)');
    const dang = R.validate(jsonld({ '@type': 'Product', name: 'But', offers: { '@id': '#brak' } })).nodes[0];
    assertTrue(codes(dang, 'info').includes('id-unresolved:offers'), 'odwołanie @id bez węzła → informacja');
    const conf = R.validate(jsonld({ '@type': 'Organization', '@id': '#x', name: 'A' }, { '@type': 'Product', '@id': '#x', name: 'B', review: { '@type': 'Review' } }));
    assertTrue(conf.idConflicts.length === 1 && conf.findings.some((f) => f.id === 'rich-id-conflict'), 'ten sam @id z różnymi typami → konflikt');
  }

  suite('richResults — RDFa (vocab, prefix, CURIE schema:) i Microdata z elementem');
  {
    const doc = new w.DOMParser().parseFromString(`<body>
      <div vocab="https://schema.org/" typeof="Product" id="a"><span property="name">But</span></div>
      <div prefix="s: http://schema.org/ og: http://ogp.me/ns#" typeof="s:Event" id="b"><span property="s:name">Bieg</span><span property="og:title">x</span></div>
      <div typeof="schema:Recipe" id="c"><span property="schema:name">Placek</span></div>
      <div prefix="foaf: http://xmlns.com/foaf/0.1/" typeof="foaf:Person" id="d"><span property="foaf:name">Ola</span></div>
      <div itemscope itemtype="https://schema.org/Product" id="m"><span itemprop="name">Mikro</span></div></body>`, 'text/html');
    const ref = (el) => `0:${el.id}`;
    const schema = { jsonld: [], microdata: IonSEO.Schema.extractMicrodata(doc, ref), rdfa: IonSEO.Schema.extractRdfa(doc, ref) };
    const v = R.validate(schema);
    const by = (src, fam) => v.nodes.find((n) => n.source === src && n.family === fam);
    assertTrue(by('RDFa', 'Product') && codes(by('RDFa', 'Product'), 'error').includes('one-of:offers|review|aggregateRating') && by('RDFa', 'Product').el === '0:a', 'RDFa vocab=schema.org: Product walidowany, element do podświetlenia');
    const evn = by('RDFa', 'Event');
    assertTrue(evn && evn.data.name === 'Bieg' && !('og:title' in evn.data) && codes(evn, 'error').includes('required:startDate'), 'RDFa prefix s: → Event (og:title pominięte)');
    assertTrue(by('RDFa', 'Recipe') && by('RDFa', 'Recipe').el === '0:c', 'RDFa CURIE schema:Recipe bez deklaracji prefiksu');
    assertTrue(!v.nodes.some((n) => n.types.includes('Person')), 'RDFa innego słownika (foaf:Person) pominięte');
    assertTrue(by('Microdata', 'Product').el === '0:m', 'Microdata: element do podświetlenia');
  }
  {
    // v1.0.0 (przegląd bezpieczeństwa, D-97): nazwy właściwości ze strony jak pola Object.prototype
    const doc = new w.DOMParser().parseFromString(`<body>
      <div itemscope itemtype="https://schema.org/Product" id="m"><span itemprop="constructor">a</span><span itemprop="__proto__">b</span><span itemprop="toString">c</span><span itemprop="name">N</span></div>
      <div vocab="https://schema.org/" typeof="Product" id="r"><span property="constructor">a</span><span property="__proto__">b</span><span property="name">R</span></div></body>`, 'text/html');
    const ref = (el) => `0:${el.id}`;
    let micro = null;
    let rdfa = null;
    let err = null;
    try {
      micro = IonSEO.Schema.extractMicrodata(doc, ref);
      rdfa = IonSEO.Schema.extractRdfa(doc, ref);
    } catch (e) {
      err = e;
    }
    assertTrue(!err && Array.isArray(micro[0].props.constructor) && micro[0].props.name[0] === 'N', 'itemprop="constructor"/"toString" nie przerywa skanu (własne pola)');
    assertTrue(Object.getPrototypeOf(micro[0].props) === Object.prototype && Object.prototype.hasOwnProperty.call(micro[0].props, '__proto__'), 'itemprop="__proto__" = zwykłe pole, prototyp bez zmian');
    const v = R.validate({ jsonld: [], microdata: micro, rdfa });
    const rn = v.nodes.find((n) => n.source === 'RDFa');
    assertTrue(rn && Object.getPrototypeOf(rn.data) === Object.prototype && rn.data.name === 'R', 'RDFa property="__proto__" nie podmienia prototypu obiektu walidacji');
  }
  {
    let v = null;
    try {
      v = R.validate(jsonld({ '@context': 'https://schema.org', '@type': 'constructor', toString: 'x' }, { '@context': 'https://schema.org', '@type': 'Product', name: 'P', constructor: 'x', hasOwnProperty: 'y' }), V);
    } catch (e) {
      v = null;
    }
    const prod = v && v.nodes.find((n) => n.family === 'Product');
    assertTrue(!!v && !v.nodes.some((n) => n.family === 'constructor') && prod && codes(prod).includes('vocab-prop:constructor') && codes(prod).includes('vocab-prop:hasOwnProperty'), 'JSON-LD: @type „constructor” i właściwości z Object.prototype = nieznane w słowniku, bez wyjątku');
  }

  suite('richResults — zgodność z widoczną treścią');
  {
    const visible = { blocks: [{ id: '0:1', text: 'But Turbo' }, { id: '0:2', text: 'Cena: 1 399,00 zł' }, { id: '0:3', text: 'Jak dobrać rozmiar?' }, { id: '0:4', text: 'Zmierz stopę wieczorem.' }, { id: '0:9', text: 'Ukryta odpowiedź', hidden: 'css' }], headings: [{ id: '0:1', level: 1, text: 'But Turbo' }], links: [{ id: '0:5', text: 'Sklep' }, { id: '0:6', text: 'Buty' }] };
    assertDeepEqual(R.numbersIn('1 299,00 zł i 1,299.00 oraz 399.-'), [1299, 1299, 399], 'liczby z tekstu: „1 299,00”, „1,299.00”, „399.-”');
    const p = R.validate(jsonld(Object.assign({}, PRODUCT, { offers: Object.assign({}, PRODUCT.offers, { price: '1399.00' }) })), null, { visible });
    assertTrue(p.visibleChecked && !codes(p.nodes[0]).some((c) => /visible/.test(c)) && ['0:1', '0:2'].every((id) => p.nodes[0].visibleIds.includes(id)), 'Product: nazwa i cena widoczne → bloki do podświetlenia');
    const p2 = R.validate(jsonld(Object.assign({}, PRODUCT, { name: 'But Ultra' })), null, { visible });
    assertTrue(codes(p2.nodes[0], 'warning').includes('not-visible:name') && codes(p2.nodes[0], 'warning').includes('price-not-visible:offers.price') && p2.findings.some((f) => f.id === 'rich-visible'), 'Product: inna nazwa i cena 399 niewidoczne → ostrzeżenia');
    const f = R.validate(jsonld(FAQ), null, { visible }).nodes[0];
    assertDeepEqual(codes(f).filter((c) => c.startsWith('not-visible')), ['not-visible:mainEntity[2].name', 'not-visible:mainEntity[2].acceptedAnswer.text'], 'FAQ: pytanie 1 i odpowiedź z HTML widoczne, pytanie 2 nie');
    const bc = R.validate(jsonld({ '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Sklep', item: 'https://a.pl/' }, { '@type': 'ListItem', position: 2, name: 'Kurtki', item: 'https://a.pl/k' }, { '@type': 'ListItem', position: 3, name: 'Model X' }] }), null, { visible }).nodes[0];
    assertTrue(codes(bc, 'warning').includes('not-visible:itemListElement[2].name') && codes(bc, 'info').includes('not-visible:itemListElement[3].name') && bc.visibleIds.includes('0:5'), 'okruszki: „Sklep” jako link, „Kurtki” niewidoczne (ostrzeżenie), ostatni — informacja');
    const ar = R.validate(jsonld({ '@type': 'Article', headline: 'Zupełnie inny tytuł' }), null, { visible }).nodes[0];
    assertTrue(codes(ar, 'info').includes('headline-h1:headline'), 'Article: headline ≠ H1 → informacja');
    assertTrue(!R.validate(jsonld(PRODUCT)).visibleChecked, 'bez odczytu tekstu zgodność niesprawdzana (bez fałszywych ostrzeżeń)');
  }

  suite('Panel — wyniki rozszerzone: zgodność z treścią, filtr, „Pokaż na stronie”, eksport');
  {
    const browser = createFakeBrowser({ pages: { [PAGE_URL]: PAGE }, granted: ['https://sklep.pl/*'] });
    const tabId = await browser.openTab(PAGE_URL);
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis && P.state.analysis.rich), 'analiza z walidacją');
    P.switchView('schema');
    const rich = P.state.analysis.rich;
    assertTrue(!rich.visibleChecked && doc.getElementById('rich-meta').textContent.includes('niesprawdzona'), 'start: zgodność z treścią niesprawdzona (meta)');
    assertTrue(rich.nodes.some((n) => n.source === 'RDFa' && n.family === 'Event') && rich.nodes.some((n) => n.source === 'Microdata' && n.el), 'panel: RDFa (Event) i Microdata z elementem');
    const f0 = browser.fetchLog.length;
    doc.getElementById('btn-rich-visible').click();
    assertTrue(await waitFor(() => P.state.analysis.rich.visibleChecked), 'po kliknięciu: zgodność sprawdzona');
    assertEqual(browser.fetchLog.length, f0, 'zgodność z treścią bez żądań sieciowych');
    const faq = P.state.analysis.rich.nodes.find((n) => n.family === 'FAQPage');
    assertTrue(codes(faq, 'warning').includes('not-visible:mainEntity[2].name') && doc.getElementById('schema-rich').textContent.includes('nie występuje w widocznej treści'), 'FAQ: drugie pytanie niewidoczne — w karcie');
    const prod = P.state.analysis.rich.nodes.find((n) => n.family === 'Product' && n.source === 'JSON-LD');
    assertTrue(prod.visibleIds.length >= 2 && !codes(prod).some((c) => /visible/.test(c)), 'Product JSON-LD: nazwa (H1) i cena „399,00 zł” widoczne');
    // Filtr: tylko błędy.
    doc.getElementById('rich-filter').value = 'error';
    doc.getElementById('rich-filter').dispatchEvent(new doc.defaultView.Event('change'));
    assertTrue(![...doc.querySelectorAll('#schema-rich .ion-finding')].some((li) => li.classList.contains('warning')), 'filtr „tylko błędy” ukrywa ostrzeżenia');
    doc.getElementById('rich-filter').value = 'all';
    // „Pokaż na stronie”: JSON-LD → widoczne bloki; Microdata → element.
    const tw = browser.tabWindow(tabId);
    assertTrue(await P.richShowNode(prod), 'Pokaż na stronie (JSON-LD → bloki z danymi)');
    const st = tw.IonSEO.Highlighter.state();
    assertTrue(st.counts.rich >= 2 && P.state.highlighted === 'rich', 'nakładka: grupa „rich” z blokami nazwy i ceny', JSON.stringify(st.counts));
    const md = P.state.analysis.rich.nodes.find((n) => n.source === 'Microdata');
    await P.richShowNode(md);
    assertEqual(tw.IonSEO.Highlighter.state().counts.rich, 1, 'Microdata → dokładnie jeden element');
    const btns = [...doc.querySelectorAll('#schema-rich button')].filter((b) => b.textContent === 'Pokaż na stronie');
    assertTrue(btns.length >= 3, 'przycisk „Pokaż na stronie” przy węzłach z elementem');
    // Eksport: kolumny i JSON.
    const rows = P.richRows();
    const price = rows.find((r) => r.code === 'recommended' && r.rule === 'Product'); // v1.6.0: brand zalecane tylko w Merchant listing
    assertTrue(rows.every((r) => 'code' in r && 'value' in r && r.rulesDate) && price && price.rule === 'Product', 'eksport: kod, wartość, stan reguł, reguła');
    const ev = rows.find((r) => r.source.startsWith('RDFa') && r.code === 'required');
    assertTrue(!!ev, 'eksport: problem z RDFa');
    const js = P.richJson(P.state.analysis);
    assertTrue(js.rulesVersion === 4 && js.visibleChecked && js.nodes.every((n) => n.data && n.issues), 'JSON: pełny wynik (wersja reguł, dane, problemy)');
    await sleep(5);
  }
};
