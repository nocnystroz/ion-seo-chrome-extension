/*
 * v0.1.4 — treść: n-gramy (stop-words PL/EN, interpunkcja, liczby, gęstość,
 * obecność w title/H1), statystyki tekstu i nazwy własne, skan tekstu strony
 * (bloki, treść główna, treść ukryta, zakres elementu), migawka HTML i
 * konwersja do Markdown (Readability + Turndown z lib/).
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertDeepEqual, assertTrue, CONTENT_FILES } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function loadSeo() {
  const self = {};
  for (const f of ['shared/seo/textStats.js', 'shared/seo/stopwords-pl.js', 'shared/seo/stopwords-en.js', 'shared/seo/ngrams.js']) new Function('self', read(f))(self);
  return self.IonSEO;
}

function loadPage(html, url) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url });
  const w = dom.window;
  w.console.log = () => {};
  if (!w.CSS || !w.CSS.escape) w.CSS = { escape: (s) => String(s).replace(/([^\w-])/g, '\\$1') };
  w.chrome = { runtime: { getManifest: () => ({ version: 'test' }), sendMessage: () => {}, lastError: null, onMessage: { addListener: () => {} } } };
  for (const f of CONTENT_FILES) w.eval(read(f));
  return w;
}

module.exports = async function run() {
  const S = loadSeo();
  const N = S.Ngrams;

  suite('stop-words PL/EN');
  assertTrue(S.Stopwords.pl.size > 250 && S.Stopwords.en.size > 150, `listy: PL ${S.Stopwords.pl.size}, EN ${S.Stopwords.en.size}`);
  assertTrue(['się', 'że', 'który', 'oraz', 'do', 'w'].every((w) => S.Stopwords.pl.has(w)) && !S.Stopwords.pl.has('buty'), 'PL: słowa funkcyjne, bez słów treści');
  assertTrue(S.Stopwords.en.has("don't") && S.Stopwords.en.has('don’t') && S.Stopwords.en.has('the'), 'EN: także formy z apostrofem typograficznym');
  assertDeepEqual([N.langFor('pl-PL'), N.langFor('en'), N.langFor('de'), N.langFor(null)], ['pl', 'en', 'pl+en', 'pl+en'], 'język stop-słów z lang strony');

  suite('n-gramy 1–4');
  assertDeepEqual(N.chunks('Buty, czerwone! Biało-czerwone (nowe) – 2026 r.'), [['buty'], ['czerwone'], ['biało-czerwone'], ['nowe'], ['2026', 'r']], 'interpunkcja i myślnik dzielą frazy; łącznik w słowie zostaje; liczby to tokeny');
  const r = N.compute(['Buty do biegania po asfalcie. Dobre buty do biegania.'], { stopwords: N.stopwordSet('pl') });
  assertEqual(r.totalWords, 9, 'liczba słów (ze stop-słowami)');
  assertDeepEqual(r.grams[1].map((g) => [g.phrase, g.count]), [['biegania', 2], ['buty', 2], ['asfalcie', 1], ['dobre', 1]], 'unigramy bez stop-słów, sortowanie po liczbie i alfabecie');
  assertDeepEqual(r.grams[3].map((g) => [g.phrase, g.count]), [['buty do biegania', 2], ['biegania po asfalcie', 1]], '3-gramy: stop-słowo w środku dozwolone, na brzegu nie („dobre buty do”)');
  assertTrue(!r.grams[2].some((g) => g.phrase === 'do biegania') && !r.grams[2].some((g) => g.phrase === 'biegania po'), '2-gram nie zaczyna się ani nie kończy stop-słowem');
  assertTrue(!r.grams[2].some((g) => g.phrase === 'asfalcie dobre'), 'n-gram nie przekracza kropki');
  assertEqual(r.grams[3][0].density, 66.67, 'gęstość = 2 × 3 / 9 × 100');
  const withStop = N.compute(['Buty do biegania.'], { stopwords: N.stopwordSet('pl'), includeStopwords: true });
  assertTrue(withStop.grams[2].some((g) => g.phrase === 'do biegania') && withStop.grams[1].some((g) => g.phrase === 'do'), 'przełącznik „ze stop-słowami”');
  assertDeepEqual(N.compute(['iPhone 15 Pro i iPhone 15 Pro Max'], { stopwords: N.stopwordSet('pl'), minCount: 2 }).grams[3].map((g) => g.phrase), ['iphone 15 pro'], 'liczby w frazach; minCount');
  const idx = N.fieldIndex({ title: 'Buty do biegania – sklep Biegacz', description: 'Tanie buty.', h1: ['Buty do biegania po asfalcie'], h2: ['Amortyzacja'] });
  assertDeepEqual(N.presence(idx, 'buty do biegania'), { title: true, description: false, h1: true, h2: false }, 'obecność frazy w title/description/H1/H2');
  assertEqual(N.presence(idx, 'biegania sklep').title, false, 'fraza nie łączy się przez myślnik');

  suite('textStats — statystyki, zdania, nazwy własne');
  const T = S.TextStats;
  const st = T.analyze('Ala ma kota. Nieprawdopodobnie skomplikowane zagadnienie wymaga wyjaśnienia! Krótko.', 'pl');
  assertDeepEqual([st.words, st.sentences, st.avgSentenceWords], [9, 3, 3], 'słowa, zdania, średnia długość zdania');
  assertTrue(st.longWords === 4 && st.longWordsPct === 44.4, `długie słowa ≥ 4 sylaby: ${st.longWords} (${st.longWordsPct}%)`);
  assertEqual(st.longestSentences[0].text, 'Nieprawdopodobnie skomplikowane zagadnienie wymaga wyjaśnienia!', 'najdłuższe zdanie');
  assertDeepEqual([T.syllables('nie'), T.syllables('dziecko'), T.syllables('make', 'en'), T.syllables('information', 'en')], [1, 2, 1, 4], 'sylaby PL/EN (przybliżenie)');
  assertDeepEqual(T.properNouns('Wczoraj Jan Kowalski kupił buty w Decathlon. SEO to podstawa. Jan Kowalski wrócił. Buty są super.').map((e) => `${e.name}×${e.count}`), ['Jan Kowalski×2', 'Decathlon×1', 'SEO×1'], 'nazwy własne: bez słów z początku zdania, ze skrótowcami');

  suite('pageScan.scanText — bloki, treść główna, treść ukryta (F-CNT-01/08)');
  const url = 'https://biegacz.test/poradnik/buty';
  const w = loadPage(read('tests/fixtures/content/article.html'), url);
  const scan = w.IonSEO.PageScan.scan({ frameId: 0 });
  const tx = w.IonSEO.PageScan.scanText({ selector: '#artykul' });
  const byText = (s) => tx.blocks.find((b) => b.text.includes(s));
  assertEqual(tx.mainSource, 'main', 'treść główna: <main>');
  assertTrue(byText('muszą mieć dobrą amortyzację').main && !byText('Promocja na buty').main && !byText('Biegacz 2026').main && !byText('Sklep z butami').main, 'bloki w <main> = treść główna; aside/footer/nav nie');
  assertEqual(byText('Amortyzacja zależy').text, 'Amortyzacja zależy od pianki. Drop to różnica wysokości pięty i palców, a drop butów wpływa na technikę.', 'tekst linku w linii należy do akapitu');
  assertEqual(byText('Jan Kowalski').text, 'Jan Kowalski z firmy Biegacz testował buty przez rok.\nNowa linia po br.', '<br> = nowa linia w bloku');
  assertDeepEqual(['Rozmiar 42', 'Ukryty atrybutem', 'Ukryty stylem', 'Dekoracyjny'].map((s) => byText(s).hidden), ['details', 'hidden-attr', 'css', 'aria-hidden'], 'treść ukryta: zwinięte details, hidden, display:none, aria-hidden');
  assertEqual(byText('Tabela rozmiarów').hidden, null, '<summary> zwiniętego details jest widoczne');
  assertTrue(!tx.blocks.some((b) => b.text.includes('licznik')), 'bez treści <script>');
  assertTrue(byText('dobrą amortyzację').inScope && !byText('Świetne buty').inScope && tx.scopeFound, 'zakres #artykul: blok opinii poza zakresem (F-PCK-06)');
  assertTrue(tx.htmlChars > 1000 && !tx.truncated, 'długość HTML do ratio tekst/HTML');
  assertTrue(w.IonSEO.PageScan.resolve(byText('dobrą amortyzację').id).tagName === 'P', 'id bloku z rejestru PageScan (podświetlenie frazy)');
  const within = w.IonSEO.PageScan.idsWithin('#artykul');
  const linkId = (href) => scan.links.find((l) => l.href === href).id;
  assertTrue(within.found && within.ids.includes(linkId('/drop')) && !within.ids.includes(linkId('/opinie')) && within.ids.includes(scan.headings[0].id), 'idsWithin: link i H1 z artykułu, bez linku z opinii');
  assertDeepEqual(w.IonSEO.PageScan.idsWithin('#nie-ma'), { found: false, ids: [] }, 'idsWithin: brak elementu');

  suite('htmlSnapshot + htmlToMarkdown (Readability + Turndown, F-CNT-07)');
  const snapEl = w.IonSEO.HtmlSnapshot.snapshotElement('#artykul');
  assertTrue(snapEl.ok && snapEl.mode === 'element' && snapEl.html.includes('href="https://biegacz.test/drop"') && !snapEl.html.includes('<script'), 'migawka elementu: adresy absolutne, bez skryptów');
  const snapDoc = w.IonSEO.HtmlSnapshot.snapshotDocument();
  assertTrue(snapDoc.ok && !snapDoc.html.includes('window.licznik') && !snapDoc.html.includes('<style'), 'migawka strony: bez <script> i <style>');
  assertEqual(w.IonSEO.HtmlSnapshot.snapshotElement('#nie-ma').error, 'not-found', 'brak elementu → not-found');
  assertTrue(w.document.querySelector('script') && w.document.querySelector('style'), 'oryginalna strona nietknięta');
  const panel = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only', url: 'chrome-extension://test/popup/popup.html' }).window;
  for (const f of ['shared/strings.js', 'lib/readability.min.js', 'lib/turndown.min.js', 'lib/turndown-plugin-gfm.min.js', 'shared/htmlToMarkdown.js']) panel.eval(read(f));
  const mdEl = panel.IonSEO.HtmlToMarkdown.convert(snapEl);
  assertTrue(mdEl.markdown.includes('# Buty do biegania po asfalcie') && mdEl.markdown.includes('[drop butów](https://biegacz.test/drop)') && /-\s+lekkie buty do biegania/.test(mdEl.markdown), 'element → Markdown: nagłówek, link absolutny, lista');
  assertTrue(mdEl.markdown.startsWith(`Źródło: <${url}>`) && !mdEl.usedReadability, 'tryb elementu: bez Readability, ze źródłem');
  const mdPage = panel.IonSEO.HtmlToMarkdown.convert(snapDoc);
  assertTrue(mdPage.usedReadability && mdPage.markdown.includes('Amortyzacja') && !mdPage.markdown.includes('Promocja na buty zimowe'), 'strona → Readability wybiera artykuł (bez aside)');
};
