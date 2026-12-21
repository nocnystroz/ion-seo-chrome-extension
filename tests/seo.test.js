/*
 * shared/seo/* — czysta logika: szerokość snippetu (serpWidth), analiza
 * <head> (meta), nagłówki (headings), sygnatury CMS/frameworków, textStats.
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertDeepEqual, assertTrue } = require('./helpers');

const ROOT = path.join(__dirname, '..');

function loadSeo(files) {
  const self = {};
  for (const f of files) new Function('self', fs.readFileSync(path.join(ROOT, f), 'utf8'))(self);
  return self.IonSEO;
}

const SEO_FILES = ['shared/seo/textStats.js', 'shared/seo/serpWidth.js', 'shared/seo/meta.js', 'shared/seo/headings.js'];

module.exports = async function run() {
  const S = loadSeo(SEO_FILES);

  suite('textStats');
  assertEqual(S.TextStats.countWords('Ala ma kota, biało-czerwony don’t 2026 r.'), 7, 'słowa: polskie znaki, łącznik i apostrof w środku słowa, liczby');
  assertEqual(S.TextStats.normalizeSpace('  a \n\t b  '), 'a b', 'normalizacja białych znaków');
  assertEqual(S.TextStats.countWords(''), 0, 'pusty tekst = 0 słów');

  suite('serpWidth — tabela Arial (D-18)');
  const SW = S.SerpWidth;
  assertEqual(SW.measure('a', 1000), 556, 'szerokość „a” = 556/1000 em');
  assertEqual(SW.measure('ił', 1000), 444, 'wąskie i + ł (222 + 222)');
  assertEqual(SW.measure('ą', 1000), SW.measure('a', 1000), 'ą = a (NFD → litera bazowa)');
  assertEqual(SW.measure('Ł', 1000), 556, 'Ł ma własną szerokość (bez NFD)');
  assertEqual(SW.measure('W', 20), 18.88, 'W przy 20 px = 944 × 20 / 1000');
  assertEqual(SW.measure('漢', 1000), 1000, 'CJK = 1 em');
  const t60 = SW.evaluate('title', 'Buty do biegania – sklep');
  assertTrue(!t60.tooLongPx && !t60.truncated && t60.preview === 'Buty do biegania – sklep', 'krótki tytuł mieści się bez obcięcia');
  assertTrue(t60.tooShortChars, 'tytuł < 30 znaków = za krótki');
  const long = SW.evaluate('title', 'Wielki Mistrzowski Wyprzedażowy Wybór Wodoodpornych Wysokich Wygodnych Butów Wspinaczkowych');
  assertTrue(long.tooLongPx && long.px > 580, `bardzo szeroki tytuł > 580 px (${long.px})`);
  assertTrue(long.truncated && long.preview.endsWith(' …') && SW.measure(long.preview, 20) <= 580, 'podgląd obcięty do ≤ 580 px z „ …”');
  const longText = 'Wielki Mistrzowski Wyprzedażowy Wybór Wodoodpornych Wysokich Wygodnych Butów Wspinaczkowych';
  const head = long.preview.replace(/ …$/, '');
  assertTrue(longText.startsWith(head) && longText[head.length] === ' ', 'obcięcie na granicy słowa');
  const narrow = SW.evaluate('title', 'i'.repeat(70));
  assertTrue(narrow.tooLongChars && !narrow.tooLongPx, '70 wąskich znaków: za długi w znakach, ale nie w px');
  const d = SW.evaluate('description', 'x'.repeat(200));
  assertEqual(d.px, 1400, 'opis: 200 × 500 × 14 / 1000 = 1400 px');
  assertTrue(d.tooLongPx && d.tooLongChars, 'opis > 990 px i > 155 znaków');

  suite('meta.analyze — przypadki brzegowe');
  const base = { url: 'https://a.pl/x', lang: 'pl', titles: ['Tytuł strony testowej o butach do biegania'], metas: [{ name: 'description', content: 'Opis '.repeat(20) }, { name: 'viewport', content: 'w' }, { charset: 'utf-8' }], canonical: [], hreflang: [] };
  const ids = (r) => r.findings.map((f) => f.id);
  assertDeepEqual(ids(S.Meta.analyze(base)), ['canonical-missing'], 'poprawna strona bez canonical → tylko info');
  const self = S.Meta.analyze(Object.assign({}, base, { canonical: [{ href: 'https://a.pl/x#top', abs: 'https://a.pl/x#top', inBody: false }] }));
  assertEqual(self.canonical.status, 'self', 'canonical z #fragmentem = self');
  const other = S.Meta.analyze(Object.assign({}, base, { canonical: [{ href: 'https://a.pl/y', abs: 'https://a.pl/y', inBody: false }] }));
  assertDeepEqual(ids(other), ['canonical-other'], 'canonical na inny URL → ostrzeżenie');
  const none = S.Meta.analyze(Object.assign({}, base, { metas: base.metas.concat([{ name: 'googlebot', content: 'none' }]) }));
  assertTrue(none.noindex && none.nofollow, 'googlebot: none = noindex + nofollow');
  assertDeepEqual(S.Meta.parseRobots('NoIndex , max-snippet : 50'), ['noindex', 'max-snippet:50'], 'parseRobots: wielkość liter, spacje wokół „:”');
  const empty = S.Meta.analyze({ url: 'https://a.pl/', titles: [''], metas: [{ name: 'description', content: '   ' }], canonical: [], hreflang: [] });
  assertTrue(ids(empty).includes('title-missing') && ids(empty).includes('description-missing'), 'pusty <title> i pusty description = brak');
  assertTrue(empty.findings.every((f) => typeof f.msgKey === 'string' && Array.isArray(f.params)), 'każdy finding ma msgKey i params');

  suite('headings.analyze — drzewo, przeskoki, kopiowanie');
  const hs = [
    { id: '0:1', level: 1, text: 'A' },
    { id: '0:2', level: 3, text: 'B' },
    { id: '0:3', level: 2, text: 'C' },
    { id: '0:4', level: 3, text: 'D' },
    { id: '0:5', level: 1, text: 'E' },
  ];
  const H = S.Headings.analyze(hs);
  assertDeepEqual(H.headings.map((h) => h.issues.join(',')), ['', 'skip', '', '', ''], 'przeskok H1 → H3; powrót H3 → H2 to nie przeskok');
  assertDeepEqual(H.findings.map((f) => f.id), ['h1-multiple', 'heading-skip'], 'findings: wiele H1, przeskok');
  assertDeepEqual(H.findings[0].elementIds, ['0:1', '0:5'], 'finding wskazuje elementy (do podświetlenia)');
  assertDeepEqual(H.tree.map((n) => [n.id, n.children.map((c) => c.id)]), [['0:1', ['0:2', '0:3']], ['0:5', []]], 'drzewo: H3 i H2 pod pierwszym H1, drugi H1 osobno');
  assertDeepEqual(H.tree[0].children[1].children.map((c) => c.id), ['0:4'], 'drzewo: H3 pod H2');
  assertEqual(S.Headings.toMarkdown(hs.slice(0, 2), { title: 'T' }), 'Title: T\n\n- H1: A\n    - H3: B\n', 'Markdown: wcięcie wg poziomu');
  assertEqual(S.Headings.toTsv([{ level: 2, text: 'a\tb' }]), 'level\ttext\nH2\ta b\n', 'TSV: tabulatory w tekście zamienione na spację');
  assertEqual(S.Headings.analyze([{ id: 'x', level: 1, text: 'x'.repeat(71) }]).findings[0].id, 'h1-long', 'H1 > 70 znaków → info');
  assertEqual(S.Headings.analyze([{ id: 'x', level: 1, text: '', imgOnly: true, imgAlt: 'Logo', imgAltMissing: false }]).findings.length, 0, 'H1-obraz z alt nie jest pusty');

  suite('signatures — CMS i frameworki (z DOM)');
  const S2 = loadSeo(['shared/seo/signatures.js']);
  const detect = (html) => {
    const dom = new JSDOM(html);
    return S2.Signatures.detect(dom.window.document).map((x) => x.id);
  };
  assertDeepEqual(detect('<meta name="generator" content="WordPress 6.7"><body class="woocommerce-page woocommerce">'), ['wordpress', 'woocommerce'], 'WordPress + WooCommerce');
  assertDeepEqual(detect('<script src="//cdn.shopify.com/s/files/x.js"></script>'), ['shopify'], 'Shopify (cdn.shopify.com)');
  assertDeepEqual(detect('<script>self.__next_f.push([1,"x"])</script>'), ['nextjs'], 'Next.js App Router (self.__next_f)');
  assertDeepEqual(detect('<div id="__nuxt"></div><script>window.__NUXT__={}</script>'), ['nuxt'], 'Nuxt');
  assertDeepEqual(detect('<app-root ng-version="17.0.1"></app-root>'), ['angular'], 'Angular (ng-version)');
  assertDeepEqual(detect('<div data-v-1a2b3c4d></div>'), ['vue'], 'Vue (scoped data-v-*)');
  assertDeepEqual(detect('<script>var prestashop = {}</script>'), ['prestashop'], 'PrestaShop');
  assertDeepEqual(detect('<p>zwykła strona</p>'), [], 'zwykła strona → brak');
  const ev = S2.Signatures.detect(new JSDOM('<meta name="generator" content="Joomla! 5">').window.document)[0];
  assertEqual(ev.evidence, 'meta generator: Joomla! 5', 'dowód wykrycia czytelny dla człowieka');
  assertTrue(/^\d{4}-\d{2}$/.test(S2.Signatures.VERIFIED), 'sygnatury mają datę weryfikacji');
};
