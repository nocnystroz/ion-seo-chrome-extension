/*
 * v1.4.0 — pozostałe funkcje z docs/01: grupowanie odmian PL (F-CNT-03),
 * TF-IDF vs konkurencja (F-CNT-04), indeks FOG (F-CNT-05), encje (F-CNT-06),
 * SERP Google (F-SERP-01/02), „jak Googlebot” przez regułę DNR (F-HTTP-07,
 * F-SSR-09), badge po analizie bez ADV (F-HTTP-06), CrUX Vis (F-CWV-04).
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertTrue, assertDeepEqual, CONTENT_FILES } = require('./helpers');
const { createFakeBrowser, loadServiceWorker, waitFor } = require('./fakeBrowser');
const { bootPanel } = require('./popup.test.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function loadSeo(files) {
  const w = new JSDOM('<!doctype html><html><body></body></html>', { url: 'chrome-extension://test/popup/popup.html', runScripts: 'outside-only' }).window;
  for (const f of files) w.eval(read(f));
  return w;
}

const ARTICLE = `<html lang="pl"><head><title>Buty do biegania — poradnik</title>
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Biegacz","url":"https://sklep.pl/"},{"@type":"Person","name":"Anna Nowak","sameAs":["https://pl.wikipedia.org/wiki/Anna_Nowak"]},{"@type":"Brand","name":"Halny"}]}</script>
</head><body><nav><a href="/">Start</a></nav><main><h1>Buty do biegania</h1>
<p>Buty do biegania wybieramy do nawierzchni. Dobre buty do biegania mają amortyzację. Firma Biegacz testowała butów do biegania kilkanaście par.</p>
<p>Butami do biegania po asfalcie zajmuje się Anna Nowak z Warszawy. Więcej w artykule o <a href="https://pl.wikipedia.org/wiki/Bieg_d%C5%82ugodystansowy">biegach długodystansowych</a> i <a href="https://www.wikidata.org/wiki/Q42">Douglas Adams</a>.</p>
</main><footer>Biegacz 2026</footer></body></html>`;

const COMP_A = `<html><head><title>A</title></head><body><nav>Menu sklepu</nav><main><h1>Jak wybrać buty do biegania</h1>
<p>Amortyzacja i drop butów to podstawa. Drop butów wpływa na technikę biegu.</p><ul><li>Drop butów 8 mm</li><li>Pianka amortyzacja</li></ul></main><footer>Stopka A</footer></body></html>`;
const COMP_B = `<html><head><title>B</title></head><body><article><h1>Buty biegowe</h1><p>Drop butów i amortyzacja decydują o wygodzie. Cholewka z siatki oddycha.</p><script>var x = "drop butów";</script></article></body></html>`;

module.exports = async function run() {
  const w = loadSeo(['shared/seo/textStats.js', 'shared/seo/stopwords-pl.js', 'shared/seo/stopwords-en.js', 'shared/seo/ngrams.js', 'shared/seo/stemPl.js', 'shared/seo/schema.js', 'shared/seo/entities.js', 'shared/seo/tfidf.js']);
  const S = w.IonSEO;

  suite('F-CNT-03 — grupowanie odmian (lekki stemmer PL, D-139)');
  const same = [
    ['buty', 'butów', 'butami', 'butach', 'buta'],
    ['bieganie', 'biegania', 'bieganiem', 'bieganiu'],
    ['sklep', 'sklepu', 'sklepie', 'sklepy', 'sklepów', 'sklepami', 'sklepach'],
    ['czerwony', 'czerwona', 'czerwone', 'czerwonych', 'czerwonego', 'czerwonej', 'czerwoną', 'czerwonymi'],
    ['jakość', 'jakości', 'jakością'],
    ['optymalizacja', 'optymalizacji', 'optymalizację', 'optymalizacją'],
    ['strona', 'strony', 'stronie', 'stron', 'stronę', 'stronach'],
    ['kupować', 'kupuje', 'kupują', 'kupował'],
    ['tani', 'tania', 'tanie', 'taniego', 'tanich'],
  ];
  for (const g of same) assertEqual(new Set(g.map(S.Stem.pl)).size, 1, `łączy: ${g.join(', ')} → ${S.Stem.pl(g[0])}`);
  const apart = [['but', 'butelka'], ['kot', 'kotlet'], ['las', 'laser'], ['biuro', 'biurowy'], ['sklep', 'sklepienie'], ['pies', 'psa']];
  assertTrue(apart.every(([a, b]) => S.Stem.pl(a) !== S.Stem.pl(b)), `nie łączy różnych słów (zachowawczo): ${apart.map((p) => p.join('/')).join(', ')}`);
  assertDeepEqual(['2026', 'SEO', 'nie', 'b2b'].map(S.Stem.pl), ['2026', 'seo', 'nie', 'b2b'], 'liczby, skrótowce i krótkie słowa bez zmian');
  assertDeepEqual(['shoes', 'boxes', 'categories', 'class', 'status', 'analysis'].map(S.Stem.en), ['shoe', 'box', 'category', 'class', 'status', 'analysis'], 'EN: tylko liczba mnoga');
  const N = S.Ngrams;
  const r = N.compute(['Buty do biegania są lekkie. Kupiłem butów do biegania dwie pary. Butami do biegania biegam.'], { stopwords: N.stopwordSet('pl'), stem: S.Stem.forLang('pl') });
  const g3 = r.groups[3].find((g) => g.key === 'but do biegan');
  assertTrue(g3 && g3.count === 3 && g3.variantCount === 3, `3-gram zgrupowany: ${g3 && g3.variants.map((v) => v.phrase).join(' | ')}`);
  assertTrue(r.grams[3].filter((g) => /do biegania$/.test(g.phrase)).length === 3, 'bez grupowania — trzy osobne frazy');
  const idx = N.stemIndex(N.fieldIndex({ title: 'Najlepsze buty do biegania', h1: ['Butów do biegania'] }), S.Stem.forLang('pl'));
  assertDeepEqual([N.presence(idx, 'but do biegan').title, N.presence(idx, 'but do biegan').h1], [true, true], 'obecność grupy w title / H1 po rdzeniach');

  suite('F-CNT-05 — indeks FOG-PL / Gunning FOG (D-138)');
  const easy = S.TextStats.analyze('Ala ma kota. Kot ma Alę. Dom jest duży.', 'pl');
  const hard = S.TextStats.analyze('Nieprawdopodobnie skomplikowane uwarunkowania instytucjonalne determinują długoterminowe konsekwencje makroekonomiczne transformacji gospodarczej w środkowoeuropejskich społeczeństwach postkomunistycznych.', 'pl');
  assertTrue(easy.fog < 7 && easy.fogLevel === 1, `prosty tekst: FOG ${easy.fog}, poziom ${easy.fogLevel}`);
  assertTrue(hard.fog >= 18 && hard.fogLevel === 6, `tekst specjalistyczny: FOG ${hard.fog}, poziom ${hard.fogLevel}`);
  assertEqual(easy.fog, Math.round(0.4 * (easy.words / easy.sentences + (100 * easy.longWords) / easy.words) * 10) / 10, 'wzór: 0,4 × (słowa/zdania + 100 × długie/słowa)');
  assertEqual(S.TextStats.analyze('', 'pl').fog, null, 'pusty tekst → brak indeksu');

  suite('F-CNT-06 — encje heurystycznie (D-140)');
  const doc = new JSDOM(ARTICLE).window.document;
  const raw = doc.querySelector('script[type="application/ld+json"]').textContent;
  const schema = S.Schema.analyze({ jsonld: [{ raw }], microdata: [], rdfa: [] });
  const text = [...doc.querySelectorAll('main p')].map((p) => p.textContent).join('\n');
  const links = [...doc.querySelectorAll('a')].map((a, i) => ({ id: `0:${i + 1}`, abs: new URL(a.getAttribute('href'), 'https://sklep.pl/').href, text: a.textContent }));
  const ent = S.Entities.build({ nouns: S.TextStats.properNouns(text, 100), schema, links });
  const by = (n) => ent.entities.find((e) => e.key === n);
  assertTrue(by('anna nowak') && by('anna nowak').sources.join(',') === 'text,schema' && by('anna nowak').wiki.length === 1 && by('anna nowak').wiki[0].viaSameAs, 'Anna Nowak: treść + schema, Wikipedia z sameAs');
  assertTrue(by('biegacz') && by('biegacz').types.includes('Organization') && by('biegacz').sources.includes('text'), 'Biegacz: Organization potwierdzona w treści');
  assertTrue(by('bieg długodystansowy') && by('bieg długodystansowy').wiki[0].kind === 'wikipedia' && by('bieg długodystansowy').wiki[0].lang === 'pl' && by('bieg długodystansowy').linkIds.length === 1, 'link do Wikipedii → tytuł artykułu z adresu (zdekodowany)');
  assertTrue(by('douglas adams') && by('douglas adams').wiki[0].kind === 'wikidata' && by('douglas adams').wiki[0].title === 'Q42', 'link do Wikidata → Q-id, nazwa z anchora');
  assertTrue(ent.findings.some((f) => f.id === 'entity-no-sameas' && f.params[0] === 'Biegacz'), 'wskazówka: Organization bez sameAs');
  assertTrue(ent.findings.some((f) => f.id === 'entity-schema-not-in-text' && f.params[1].includes('Halny')), 'wskazówka: Brand z schema nieobecny w treści');
  assertEqual(S.Entities.wikiOf('https://pl.wikipedia.org/wiki/Specjalna:Szukaj'), null, 'strony specjalne Wikipedii pomijane');
  assertTrue(ent.stats.confirmed >= 2 && ent.stats.total === ent.entities.length, `statystyki: ${JSON.stringify(ent.stats)}`);

  suite('F-CNT-04 — TF-IDF vs konkurencja: treść główna i luki (D-141)');
  const exA = S.Tfidf.extractMain(S.Tfidf.parseHtml(COMP_A));
  const exB = S.Tfidf.extractMain(S.Tfidf.parseHtml(COMP_B));
  assertTrue(exA.source === 'main' && !exA.segments.join(' ').includes('Menu sklepu') && !exA.segments.join(' ').includes('Stopka'), 'treść główna: <main> bez nav/footer');
  assertTrue(exB.source === 'article' && !exB.segments.join(' ').includes('var x'), 'fallback <article>, bez <script>');
  assertEqual(exA.segments.filter((x) => x === 'Drop butów 8 mm').length, 1, 'zagnieżdżone bloki liczone raz');
  const mine = { id: 'mine', mine: true, segments: [...doc.querySelectorAll('main h1, main p')].map((p) => p.textContent) };
  const tf = S.Tfidf.analyze([mine, { id: 'a', segments: exA.segments }, { id: 'b', segments: exB.segments }], { stopwords: N.stopwordSet('pl'), stem: S.Stem.forLang('pl') });
  const row = (k) => tf.rows.find((x) => x.key === k);
  assertTrue(row('drop but') && row('drop but').gap && row('drop but').compDf === 2 && row('drop but').mine === 0, '„drop butów” u obu konkurentów, tu brak → luka');
  assertTrue(row('amortyzacj') && !row('amortyzacj').gap && row('amortyzacj').mine === 1, '„amortyzacja” jest na stronie → nie luka (odmiany zgrupowane)');
  assertTrue(tf.stats.compN === 2 && tf.stats.minDf === 2 && tf.stats.gaps >= 1, `statystyki: ${JSON.stringify(tf.stats)}`);
  assertTrue(tf.rows[0].compDf >= tf.rows[tf.rows.length - 1].compDf, 'kolejność: najpierw frazy u większej liczby konkurentów');
  const two = N.compute(['a b c d e f'], { stopwords: new Set(), maxN: 2, stem: (w) => w });
  assertTrue(two.grams[3].length === 0 && two.grams[2].length === 5 && two.groups[3].length === 0, 'maxN = 2: TF-IDF nie buduje 3- i 4-gramów');
  const huge = S.Tfidf.analyze([{ id: 'x', mine: true, segments: [Array.from({ length: 70000 }, (_, i) => `slowo${i % 50}`).join(' ')] }], { stopwords: new Set() });
  assertTrue(huge.stats.words[0] <= S.Tfidf.LIMITS.words, `jeden ogromny blok przycięty do limitu słów (${huge.stats.words[0]})`);

  suite('F-SERP-01/02 — odczyt strony wyników Google z fixture (D-142)');
  {
    const dom = new JSDOM(read('tests/fixtures/serp/google-pl.html'), { url: 'https://www.google.pl/search?q=buty+do+biegania&start=0', runScripts: 'outside-only', pretendToBeVisual: true });
    const pw = dom.window;
    pw.chrome = { runtime: { getManifest: () => ({ version: 'test' }), sendMessage: () => {}, lastError: null, onMessage: { addListener: () => {} } } };
    if (!pw.CSS || !pw.CSS.escape) pw.CSS = { escape: (s) => String(s).replace(/([^\w-])/g, '\\$1') };
    for (const f of CONTENT_FILES.concat(['content/serpScan.js'])) pw.eval(read(f));
    const sr = pw.IonSEO.SerpScan.scan();
    assertTrue(sr.isSerp && sr.query === 'buty do biegania', 'strona wyników i zapytanie');
    assertDeepEqual(sr.organic.map((o) => o.url), ['https://sklep-biegacza.example.com/buty-do-biegania', 'https://poradnik.example.com/jak-wybrac-buty', 'https://forum.example.com/watek/123'], 'organiczne: bez reklam, karuzeli, linków Google i duplikatów; /url?q= rozpakowane; #fragment pominięty');
    assertDeepEqual(sr.organic.map((o) => o.pos), [1, 2, 3], 'numeracja w kolejności na stronie');
    assertTrue(sr.organic[0].snippet.includes('Porównanie') && sr.organic[0].display.includes('sklep-biegacza'), 'opis i adres wyświetlany');
    assertEqual(sr.ads, 2, 'reklamy policzone osobno');
    assertDeepEqual(sr.paa.map((q) => q.question), ['Jakie buty do biegania dla początkujących?', 'Ile kosztują dobre buty do biegania?', 'Jak dobrać rozmiar butów do biegania?'], 'Podobne pytania (data-q) — bez rozwijania');
    assertDeepEqual(sr.related.map((r) => r.query), ['buty do biegania damskie', 'buty do biegania w terenie', 'buty do biegania ranking'], 'podobne wyszukiwania');
    assertTrue(sr.aio.present && sr.aio.domains.join(',') === 'wiki.example.com,poradnik.example.com', `przegląd od AI: domeny źródeł bez Google (${sr.aio.domains})`);
    assertTrue(sr.organic.every((o) => pw.IonSEO.PageScan.resolve(o.id)), 'wyniki zarejestrowane do numeracji na stronie');
    const other = new JSDOM('<p>x</p>', { url: 'https://www.google.pl/maps', runScripts: 'outside-only' }).window;
    other.chrome = pw.chrome;
    for (const f of CONTENT_FILES.concat(['content/serpScan.js'])) other.eval(read(f));
    assertEqual(other.IonSEO.SerpScan.scan().isSerp, false, 'inna strona Google ≠ SERP');
    const isSerp = (u) => other.IonSEO.SerpScan.isSerp(new URL(u));
    assertDeepEqual(['https://www.google.com/search?q=a', 'https://www.google.co.uk/search?q=a', 'https://www.google.com.br/search?q=a', 'https://google.evil.co/search?q=a', 'https://www.google.pl.evil.com/search?q=a'].map(isSerp), [true, true, true, false, false], 'tylko prawdziwe domeny Google (review: „google.evil.co” ≠ SERP)');
    assertTrue(!/\.click\(|fetch\(|XMLHttpRequest|scrollIntoView|dispatchEvent/.test(read('content/serpScan.js').replace(/\/\*[\s\S]*?\*\//g, '')), 'serpScan: bez kliknięć, żądań i przewijania');
  }

  suite('Panel — SERP: odczyt, numeracja, „Wyślij do listy URL / TF-IDF” bez żądań');
  {
    const serpUrl = 'https://www.google.pl/search?q=buty+do+biegania';
    const browser = createFakeBrowser({ pages: { [serpUrl]: read('tests/fixtures/serp/google-pl.html') }, granted: ['https://www.google.pl/*'] });
    await browser.openTab(serpUrl);
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza karty Google');
    P.switchView('serp');
    doc.getElementById('btn-serp-scan').click();
    assertTrue(await waitFor(() => P.serp.data && P.serp.data.organic.length === 3), 'odczyt wyników po kliknięciu');
    assertEqual(doc.querySelectorAll('#serp-table tbody tr').length, 3, 'tabela wyników');
    assertTrue(doc.getElementById('serp-paa').textContent.includes('początkujących') && doc.getElementById('serp-aio').textContent.includes('wiki.example.com'), 'PAA i domeny przeglądu od AI w panelu');
    doc.getElementById('btn-serp-numbers').click();
    assertTrue(await waitFor(() => /3/.test(doc.getElementById('serp-action-status').textContent)), 'numeracja na stronie (nakładka)');
    const before = browser.fetchLog.length;
    doc.getElementById('serp-top').value = '3';
    doc.getElementById('btn-serp-to-batch').click();
    assertTrue(await waitFor(() => P.state.view === 'batch' && doc.getElementById('batch-input').value.split('\n').length === 3), '„Wyślij do listy URL” wypełnia listę i przełącza widok');
    P.switchView('serp');
    doc.getElementById('btn-serp-to-tfidf').click();
    assertTrue(await waitFor(() => P.state.view === 'content' && doc.getElementById('tfidf-input').value.includes('forum.example.com')), '„Wyślij do TF-IDF” wypełnia pole w widoku Treść');
    assertEqual(browser.fetchLog.length, before, 'wysłanie do listy / TF-IDF bez żadnego żądania');
    assertTrue(P.serpRows().length === 3 && P.serpFeatureRows().length === 8, 'eksport: wyniki i moduły SERP');
  }

  suite('Panel — Treść: FOG, grupowanie odmian, encje, TF-IDF (jedno okno zgody, bez cookies)');
  {
    const pages = { 'https://sklep.pl/poradnik': ARTICLE, 'https://konkurent-a.pl/buty': COMP_A, 'https://konkurent-b.pl/buty': COMP_B, 'https://konkurent-b.pl/brak': { status: 404, html: 'brak' } };
    const browser = createFakeBrowser({ pages, granted: ['https://sklep.pl/*'] });
    await browser.openTab('https://sklep.pl/poradnik');
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('content');
    assertTrue(await waitFor(() => P.state.text && doc.getElementById('content-stats').textContent.includes('FOG-PL')), 'statystyki: indeks FOG-PL (przybliżony)');
    const group = doc.querySelector('#ngram-widget .ngram-group');
    group.checked = true;
    group.dispatchEvent(new doc.defaultView.Event('change'));
    doc.querySelector('#ngram-widget [data-n="3"]').click();
    assertTrue(await waitFor(() => P.contentNgramRows().some((r) => r.n === 3 && r.variantCount >= 3)), 'n-gramy zgrupowane: „buty / butów / butami do biegania”');
    assertTrue(doc.querySelector('#ngram-widget').textContent.includes('butów do biegania ×1'), 'kolumna „Odmiany”');
    assertTrue(await waitFor(() => doc.getElementById('ent-summary').textContent.includes('Encje:')), 'karta Encje');
    assertTrue(P.entityRows().some((e) => e.name === 'Anna Nowak' && e.wiki.includes('wikipedia.org')), 'encja Anna Nowak z Wikipedią');
    doc.getElementById('tfidf-input').value = 'https://konkurent-a.pl/buty\nhttps://konkurent-b.pl/buty\nhttps://konkurent-b.pl/brak\nhttps://sklep.pl/poradnik';
    doc.getElementById('btn-tfidf-run').click();
    assertTrue(await waitFor(() => !doc.getElementById('btn-tfidf-allow').classList.contains('ion-hidden')), 'brak zgody na domeny konkurencji → „Zezwól”');
    assertEqual(browser.fetchLog.length, 0, 'przed zgodą zero żądań');
    const reqs = browser.stats.permissionRequests.length;
    doc.getElementById('btn-tfidf-allow').click();
    assertTrue(await waitFor(() => doc.getElementById('btn-tfidf-allow').classList.contains('ion-hidden')), 'zgoda przyznana');
    assertEqual(browser.stats.permissionRequests.length, reqs + 1, 'JEDNO okno zgody na obie domeny');
    doc.getElementById('btn-tfidf-run').click();
    assertTrue(await waitFor(() => P.tfidf.result), 'porównanie gotowe');
    assertTrue(browser.fetchLog.length === 3 && browser.fetchLog.every((f) => f.from === 'panel' && f.init.credentials === 'omit'), 'pobrane 3 adresy z panelu bez cookies (własna strona pominięta)');
    assertTrue(P.tfidf.docs.some((d) => !d.ok && /404/.test(d.error)), '404 pokazane jako niepobrane');
    assertTrue(P.tfidfRows().some((r) => r.phrase === 'drop butów' && r.status === 'luka'), 'luka „drop butów” w tabeli');
    assertTrue(!JSON.stringify(P.tfidfJson()).includes('Cholewka z siatki oddycha'), 'eksport JSON bez treści pobranych stron');
  }

  suite('F-HTTP-07 / F-SSR-09 — „jak Googlebot”: reguła DNR User-Agent tylko na czas pobrania (D-143)');
  {
    const url = 'https://sklep.pl/kat';
    const pages = (u, { ua } = {}) => {
      if (u === url) return ua && /Googlebot/.test(ua) ? '<html><head><title>Kat</title></head><body><main><h1>Wersja dla bota</h1><p>Prerender dla bota z pełną treścią kategorii.</p></main></body></html>' : '<html><head><title>Kat</title></head><body><main><h1>Wersja dla bota</h1><div id="app"></div></main></body></html>';
      if (u === 'https://sklep.pl/robots.txt') return { body: 'User-agent: *\nAllow: /\n' };
      return undefined;
    };
    const browser = createFakeBrowser({ pages, granted: ['https://sklep.pl/*'] });
    await browser.openTab(url);
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('render');
    doc.getElementById('ssr-variant').value = 'bot';
    doc.getElementById('ssr-variant').dispatchEvent(new doc.defaultView.Event('change'));
    assertEqual(doc.getElementById('ssr-ua').disabled, false, 'wybór UA aktywny dla wariantu „jak bot”');
    doc.getElementById('ssr-ua').value = 'googlebot';
    await P.runSsr({ variant: 'bot', ua: 'googlebot' });
    assertTrue(!doc.getElementById('btn-ssr-ua-allow').classList.contains('ion-hidden') && /declarativeNetRequest/.test(doc.getElementById('ssr-status').textContent), 'bez uprawnienia: komunikat i „Zezwól na User-Agent bota”, bez pobrania');
    assertEqual(browser.fetchLog.filter((f) => f.url === url && f.from === 'panel').length, 0, 'bez uprawnienia: zero żądań „jak bot”');
    doc.getElementById('btn-ssr-ua-allow').click();
    assertTrue(await waitFor(() => P.ssrFor() && P.ssrFor().ua === 'googlebot'), 'po przyznaniu: analiza z UA Googlebota');
    const last = browser.fetchLog.filter((f) => f.url === url && f.from === 'panel').pop();
    assertTrue(last && /Googlebot\/2\.1/.test(last.ua) && last.init.credentials === 'omit', 'żądanie z UA Googlebota (reguła DNR), bez cookies');
    assertEqual(browser.dnrRules.size, 0, 'reguła zdjęta zaraz po pobraniu');
    assertTrue(doc.getElementById('ssr-source').textContent.includes('Googlebot'), 'źródło: „z User-Agent: Googlebot”');
    assertTrue(P.ssrFor().warnings.some((x) => x.msgKey === 'ssrWarnRefetchBotUa'), 'ostrzeżenie: IP i TLS są Twoje (reverse DNS)');
    assertEqual(P.ssrJson().userAgent, 'googlebot', 'eksport JSON: UA bota');
    await P.runSsr({ variant: 'user' });
    assertTrue(P.ssrFor().compare.variants && P.ssrFor().warnings.some((x) => x.id === 'variants'), 'użytkownik vs Googlebot: porównanie wariantów (F-SSR-09)');
    const rule = JSON.parse(JSON.stringify(read('popup/modules/botUa.js').match(/condition: \{[^}]+\}/)[0]));
    assertTrue(/initiatorDomains: \[chrome\.runtime\.id\]/.test(rule) && /requestDomains: \[host\]/.test(rule) && !/tabIds/.test(rule), 'warunek reguły: tylko żądania tej wtyczki do hosta strony');
  }

  suite('F-HTTP-06 — badge po analizie bez trybu zaawansowanego (D-145)');
  {
    const url = 'https://sklep.pl/ukryta';
    const browser = createFakeBrowser({ pages: { [url]: '<html><head><title>Ukryta</title><meta name="robots" content="noindex"></head><body><h1>Ukryta</h1></body></html>' }, granted: ['https://sklep.pl/*'] });
    const sw = loadServiceWorker(browser);
    const tab = await browser.openTab(url);
    const tabId = typeof tab === 'number' ? tab : tab.id;
    let ctx = await bootPanel(browser);
    assertTrue(await waitFor(() => ctx.P.state.analysis), 'analiza (badge wyłączony w Ustawieniach)');
    await new Promise((r) => setTimeout(r, 30));
    assertTrue(!browser.badges.get(tabId) || !browser.badges.get(tabId).text, 'domyślnie: brak badge');
    browser.local.data.ionseo_settings = Object.assign({}, browser.local.data.ionseo_settings, { badgeAnalysis: true });
    ctx.P.state.settings = Object.assign({}, ctx.P.state.settings, { badgeAnalysis: true });
    await ctx.P.analyze();
    assertTrue(await waitFor(() => browser.badges.get(tabId) && browser.badges.get(tabId).text === 'NI'), 'włączone: „NI” po analizie strony z noindex');
    assertTrue(/noindex/.test(browser.badges.get(tabId).title), 'podpowiedź badge');
    assertEqual(ctx.P.analysisBadgeCode(null), '', 'bez analizy — pusty kod');
    sw.cleanup();
  }

  suite('F-CWV-04 — CrUX Vis (link na kliknięcie, origin)');
  {
    const browser = createFakeBrowser({ pages: { 'https://sklep.pl/a?x=1': '<html><head><title>A</title></head><body><h1>A</h1></body></html>' }, granted: ['https://sklep.pl/*'] });
    await browser.openTab('https://sklep.pl/a?x=1');
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('perf');
    const a = doc.getElementById('perf-crux');
    assertTrue(await waitFor(() => /cruxvis\.withgoogle\.com/.test(a.href)), 'link CrUX Vis');
    assertTrue(a.href.endsWith(encodeURIComponent('https://sklep.pl')) && a.target === '_blank' && /noreferrer/.test(a.rel), 'origin strony (bez ścieżki i zapytania), nowa karta, noreferrer');
  }
};
