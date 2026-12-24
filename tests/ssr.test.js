/*
 * SSR vs CSR (v0.2.0): klasyfikacja pochodzenia elementów na fixture'ach
 * tests/fixtures/ssr/* — strony renderowane po stronie klienta naprawdę
 * wykonują swój JS w jsdom (runScripts:'dangerously'), DOM skanują prawdziwe
 * content scripty (pageScan.js), surowy plik parsuje DOMParser jak w panelu.
 * Kryterium v0.2.0 (02-ROADMAP): 100% zgodności z *.expected.json.
 *
 * Aktualizacja oczekiwań po świadomej zmianie algorytmu:
 *   UPDATE_SSR=1 node tests/run.js   (potem przejrzyj diff plików ręcznie!)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertDeepEqual, assertTrue, loadContentScripts } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures', 'ssr');
const PAGE_FILES = ['shared/messaging.js', 'shared/seo/textStats.js', 'shared/seo/signatures.js', 'shared/seo/schema.js', 'content/selectorEngine.js', 'content/pageScan.js'];
const PANEL_FILES = ['shared/seo/textStats.js', 'shared/seo/schema.js', 'shared/seo/ssrMatch.js', 'shared/seo/ssrClassify.js', 'shared/seo/wordDiff.js', 'shared/seo/sourceView.js'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Strona po JS: jsdom wykonuje skrypty fixture'a, potem content scripty.
async function renderPage(html, url) {
  const dom = new JSDOM(html, { url, runScripts: 'dangerously', pretendToBeVisual: true });
  const w = dom.window;
  for (let i = 0; i < 100 && !w.__ionFixtureDone; i++) await sleep(5);
  if (!w.CSS || !w.CSS.escape) w.CSS = { escape: (s) => String(s).replace(/([^\w-])/g, '\\$1') };
  for (const f of PAGE_FILES) w.eval(fs.readFileSync(path.join(ROOT, f), 'utf8'));
  const scan = w.IonSEO.PageScan.scan({ frameId: 0 });
  const text = w.IonSEO.PageScan.scanText({});
  return { w, scan, text, done: !!w.__ionFixtureDone };
}

function panel() {
  return loadContentScripts('<html><body></body></html>', PANEL_FILES, 'chrome-extension://test/popup/popup.html');
}

function line(it) {
  const v = String(it.origin === 'ssr-removed' ? it.raw : it.value).replace(/\s+/g, ' ').slice(0, 70);
  return [it.kind, it.key || '', v, it.origin].concat(it.reason ? [it.reason] : []).join('|');
}

async function classifyFixture(IonSEO, w, name, rawOverride) {
  const url = `https://sklep.test/${name}`;
  const html = fs.readFileSync(path.join(FIX, `${name}.html`), 'utf8');
  const page = await renderPage(html, url);
  const raw = IonSEO.SsrMatch.fromRawHtml(rawOverride || html, url, w.DOMParser);
  const rendered = IonSEO.SsrMatch.fromScan(page.scan, page.text);
  const result = IonSEO.SsrClassify.classify(raw, rendered);
  return { page, raw, rendered, result, html };
}

module.exports = async function run() {
  const { window: w, IonSEO } = panel();
  const S = IonSEO.SsrMatch;
  const C = IonSEO.SsrClassify;

  suite('SsrMatch — normalizacja, tokeny, shingle, LCS, JSON-LD');
  assertEqual(S.norm('  Buty\u00a0do\n biegania '), 'Buty do biegania', 'norm: NBSP, nowe linie, trim');
  assertDeepEqual(S.tokens('Cena: 199 zł, „Żółw”!'), ['cena', '199', 'zł', 'żółw'], 'tokeny: litery PL, cyfry, bez interpunkcji');
  assertEqual(S.shingles(['a', 'b', 'c', 'd', 'e', 'f']).length, 2, '5-tokenowe shingle');
  assertDeepEqual(S.lcsPairs(['a', 'b', 'c', 'd'], ['a', 'x', 'c', 'd']), [[0, 0], [2, 2], [3, 3]], 'LCS sekwencji');
  assertDeepEqual(S.greedyPairs(['a', 'b', 'c', 'a'], ['b', 'c', 'x']), [[1, 0], [2, 1]], 'zachłanne parowanie dla bardzo długich list (rosnące indeksy)');
  const n1 = S.jsonldNodes('{"@context":"https://schema.org","@graph":[{"@type":"Organization","@id":"#o","name":"A"},{"@type":"WebSite","name":"B"}]}');
  const n2 = S.jsonldNodes('{"@graph":[{"name":"A","@id":"#o","@type":"Organization"},{"@type":"WebSite","name":" B "}],"@context":"https://schema.org"}');
  assertDeepEqual(n1.nodes.map((n) => n.hash), n2.nodes.map((n) => n.hash), 'JSON-LD: hash kanoniczny niezależny od kolejności kluczy i białych znaków');
  assertDeepEqual(n1.nodes.map((n) => n.key), ['id:#o', 'type:WebSite:B'], 'JSON-LD: @graph spłaszczony, klucz @id / @type+name');
  assertTrue(S.jsonldNodes('{ zły').parseError, 'JSON-LD z błędem składni');
  const segs = [];
  S.jsonLeaves('2:["$","h2",null,{"children":"Materiały i wykonanie"}]\n', segs, 0);
  assertTrue(segs.includes('Materiały i wykonanie') && !segs.includes('children'), 'RSC: linia „2:[…]” rozwinięta, wartości bez kluczy');
  assertDeepEqual(S.stringLiterals('a = {"klucz": "wartość \\u0105", b: "x"}'), ['wartość ą', 'x'], 'literały JS: bez kluczy, z odescapowaniem');
  const corpus = S.dataCorpus(new w.DOMParser().parseFromString('<script>var t = {"tekst": "Konfiguracja analityki strony"};</script><script>window.__INITIAL_STATE__ = {"p":{"name":"Produkt z danych stanu"}};</script>', 'text/html'));
  assertTrue(corpus.segments.includes('Produkt z danych stanu') && !corpus.segments.some((s) => s.includes('analityki')), 'korpus danych JS tylko ze znanych korzeni (__INITIAL_STATE__), bez dowolnych skryptów (review DeepSeek)');
  const pageScanSrc = fs.readFileSync(path.join(ROOT, 'content/pageScan.js'), 'utf8');
  const inline = [...pageScanSrc.match(/const INLINE = new Set\(\[([^\]]+)\]\)/)[1].matchAll(/'([A-Z]+)'/g)].map((m) => m[1]);
  assertDeepEqual(inline, [...S.INLINE], 'lista tagów „w linii” = content/pageScan.js (te same bloki po obu stronach)');

  suite('SsrMatch — pule surowego HTML (template, S:0, noscript)');
  const rawDoc = S.fromRawHtml('<html><head><title>T</title></head><body><h1>A</h1><noscript><h2>Bez JS</h2><p>Tekst dla przeglądarek bez JavaScriptu na stronie.</p></noscript><template id="t"><h2>Z szablonu</h2></template><div hidden id="S:0"><h3>Strumień</h3></div></body></html>', 'https://x.test/', w.DOMParser);
  assertDeepEqual(rawDoc.headings.map((h) => `${h.text}:${h.pool}`), ['A:main', 'Bez JS:noscript', 'Strumień:streamed', 'Z szablonu:streamed'], 'nagłówki: main / noscript (DOMParser bez scriptingu) / streamed (S:0, template.content)');
  assertDeepEqual(rawDoc.blocks.map((b) => b.pool), ['noscript'], 'bloki tekstu z noscript w osobnej puli');

  // ---------- fixture'y ----------
  const names = fs.readdirSync(FIX).filter((f) => f.endsWith('.html')).map((f) => f.replace(/\.html$/, '')).sort();
  suite(`Fixture'y SSR/CSR (${names.length}): 100% zgodności z expected.json`);
  const results = {};
  for (const name of names) {
    const r = await classifyFixture(IonSEO, w, name);
    results[name] = r;
    assertTrue(r.page.done, `${name}: JS fixture'a wykonany w jsdom`);
    const got = r.result.items.map(line).sort();
    const file = path.join(FIX, `${name}.expected.json`);
    if (process.env.UPDATE_SSR) fs.writeFileSync(file, JSON.stringify(got, null, 2) + '\n');
    const want = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
    assertDeepEqual(got, want, `${name}: klasy wszystkich elementów = expected.json`);
  }

  suite('Klasyfikacja — kluczowe przypadki (czytelnie)');
  const find = (name, kind, value, origin) => results[name].result.items.find((x) => x.kind === kind && (x.value === value || x.raw === value) && (!origin || x.origin === origin));
  assertTrue(results['pure-ssr'].result.items.every((x) => x.origin === 'ssr'), 'czysty SSR: wszystko „ssr”');
  assertTrue(results['pure-ssr'].result.items.every((x) => x.confidence === 'high'), 'czysty SSR: pewność wysoka');
  const csr = results['pure-csr'].result;
  assertTrue(find('pure-csr', 'heading', 'Kurtki przeciwdeszczowe', 'csr-added') && find('pure-csr', 'jsonld', 'Product', 'csr-added') && find('pure-csr', 'title', 'Kurtki przeciwdeszczowe – Sklep Turysta', 'ssr-modified'), 'CSR (React-like): H1, JSON-LD — CSR; title zmieniony przez JS');
  assertEqual(csr.summary.csrPct, 100, 'CSR: 100% słów tylko po JS');
  assertTrue(find('vue-csr', 'heading', 'Kurtki zimowe', 'ssr-modified') && find('vue-csr', 'heading', 'Kurtki zimowe').raw === '{{ tytul }}', 'Vue-like: H1 z zaślepką {{ tytul }} → zmieniony (w HTML jest zaślepka)');
  assertTrue(find('hydrate-replace', 'heading', 'Plecak Szczyt 30 l', 'ssr') && find('hydrate-replace', 'text', 'Cena: 179 zł', 'ssr-modified'), 'hydratacja z wymianą węzłów: H1 nadal SSR; cena zmieniona przez JS');
  assertTrue(find('hydrate-replace', 'heading', 'Polecane dla Ciebie', 'csr-added'), 'hydratacja: sekcja dopisana po stronie klienta → CSR');
  assertTrue(find('react-streaming', 'heading', 'Opinie klientów', 'ssr-streamed') && find('react-streaming', 'heading', 'Czy wysyłacie za granicę?', 'ssr-streamed'), 'React streaming: treść z S:0 i z <template> → strumieniowany');
  assertTrue(find('react-streaming', 'text', 'Ładowanie opinii klientów…', 'ssr-removed'), 'React streaming: fallback usunięty');
  assertTrue(find('next-data', 'text', 'Buty są lekkie i bardzo dobrze trzymają stopę na zakrętach.', 'js-data-only') && find('next-data', 'link', 'Buty trailowe', 'js-data-only'), 'Next __NEXT_DATA__: tekst i link tylko jako dane JS');
  assertTrue(find('next-data', 'heading', 'Opinie', 'csr-added'), 'Next: nagłówek spoza danych → CSR');
  assertTrue(find('rsc-flight', 'heading', 'Materiały i wykonanie', 'js-data-only') && find('rsc-flight', 'text', 'Cholewka z oddychającej siateczki, podeszwa z pianki EVA o wysokiej sprężystości.', 'js-data-only'), 'RSC self.__next_f: tylko dane JS');
  const faq = find('jsonld-gtm', 'jsonld', 'FAQPage');
  assertTrue(faq && faq.origin === 'csr-added' && faq.reason === 'gtm', 'JSON-LD dopisany „przez GTM” → CSR z wskazówką GTM (F-SCH-03)');
  assertTrue(find('jsonld-gtm', 'jsonld', 'Product', 'ssr-modified') && find('jsonld-gtm', 'jsonld', 'Organization', 'ssr'), 'JSON-LD: Product ze zmienioną ceną → zmieniony; Organization → SSR');
  assertTrue(find('noscript', 'image', 'https://sklep.test/img/a.jpg', 'ssr'), 'lazy data-src → src = SSR');
  assertDeepEqual(results.noscript.result.items.filter((x) => x.reason === 'noscript').map((x) => x.kind).sort(), ['image', 'link', 'text', 'text'], 'noscript: obraz, link i ich teksty „tylko bez JS” (SSR-usunięty/noscript)');
  assertTrue(find('title-rewrite', 'meta', '', 'ssr-removed') && find('title-rewrite', 'meta', '', 'ssr-removed').raw === 'noindex', 'robots noindex usunięty przez JS → SSR-usunięty');
  assertTrue(find('title-rewrite', 'canonical', 'https://sklep.test/namiot-dwojka', 'csr-added'), 'canonical dodany przez JS → CSR');
  const rel = find('links-csr', 'link', 'Blog', 'ssr-modified');
  assertDeepEqual(rel && rel.changed, ['rel'], 'link: rel nofollow dopisany przez JS → zmieniony [rel]');
  assertDeepEqual((find('links-csr', 'link', 'Promocje -50%', 'ssr-modified') || {}).changed, ['anchor'], 'link: anchor zmieniony przez JS → zmieniony [anchor]');
  assertEqual(results['links-csr'].result.items.filter((x) => x.kind === 'link' && x.origin === 'csr-added').length, 3, 'mega-menu po JS: 3 linki CSR');

  suite('A/B: drugie pobranie z innym wariantem → element niestabilny');
  {
    const a = results['ab-random'];
    const variantB = a.html.replace('Wariant A:', 'Wariant B:');
    const rawB = S.fromRawHtml(variantB, 'https://sklep.test/ab-random', w.DOMParser);
    const second = C.classify(rawB, a.rendered);
    const res = C.classify(a.raw, a.rendered);
    const cmp = C.compare(res, second, 'ab');
    C.applyCap(res, C.divergence({ info: { status: 200, headers: { 'content-type': 'text/html' } }, variant: 'user', raw: a.raw, rendered: a.rendered, html: a.html }));
    const banner = res.items.find((x) => x.kind === 'text' && /Wariant A/.test(x.value));
    assertTrue(cmp.differs === 1 && banner.unstable && banner.confidence === 'low', 'baner A/B: unstable, pewność niska');
    assertTrue(res.items.filter((x) => x.unstable).length === 1 && res.summary.unstable === 1, 'reszta strony stabilna');
  }

  suite('Rozbieżność re-fetcha (01 §6.3, R1) i pewność');
  {
    const base = { status: 200, headers: { 'content-type': 'text/html' }, redirected: false };
    const ids = (info, extra) => C.divergence(Object.assign({ info, variant: 'user', raw: { singles: [] }, rendered: {} }, extra || {})).map((x) => `${x.id}:${x.severity}`);
    assertDeepEqual(ids(base), ['refetch:info'], 'zawsze: etykieta „re-fetch ≠ oryginał”');
    assertDeepEqual(ids(Object.assign({}, base, { swControlled: true })), ['refetch:info', 'sw:warning'], 'strona z Service Workerem → ostrzeżenie');
    assertDeepEqual(ids(Object.assign({}, base, { swControlled: true }), { variant: 'bot' }), ['refetch:info'], 'wariant „jak bot” omija SW strony → bez ostrzeżenia SW');
    const challenge = C.divergence({ info: { status: 503, headers: { 'content-type': 'text/html', 'cf-mitigated': 'challenge' } }, variant: 'user', raw: { singles: [{ key: 'title', value: 'Just a moment...' }] }, rendered: {}, html: '<script src="/cdn-cgi/challenge-platform/h/b/orchestrate/jsch/v1"></script>' });
    assertTrue(challenge.some((x) => x.id === 'challenge' && x.severity === 'error'), 'strona-wyzwanie (cf-mitigated, „Just a moment…”) → błąd');
    assertTrue(challenge.some((x) => x.id === 'http-error'), 'status 503 → błąd');
    assertDeepEqual(ids(Object.assign({}, base, { status: 200, nav: { responseStatus: 404 } })), ['refetch:info', 'status:error'], 'status re-fetcha ≠ status nawigacji');
    assertDeepEqual(ids(Object.assign({}, base, { redirected: true, finalUrl: 'https://x/', truncated: true, bytes: 6e6, nav: { name: 'https://x/a', responseStatus: 200 }, locationHref: 'https://x/b' })), ['refetch:info', 'truncated:error', 'redirected:warning', 'history:warning'], 'przycięcie, przekierowanie, zmiana adresu przez history API');
    const r = results['pure-ssr'];
    const res = C.classify(r.raw, r.rendered);
    C.applyCap(res, C.divergence({ info: Object.assign({}, base, { swControlled: true }), variant: 'user', raw: r.raw, rendered: r.rendered }));
    assertTrue(res.cap === 'medium' && res.items.every((x) => x.confidence === 'medium'), 'ostrzeżenie → pewność wszystkich elementów najwyżej „średnia”');
    C.applyCap(res, challenge);
    assertTrue(res.items.every((x) => x.confidence === 'low'), 'błąd (wyzwanie) → pewność „niska”');
  }

  suite('Raport „Co widzi bot bez JS” (F-SSR-07) i element (PPM)');
  {
    const ssr = results['pure-ssr'];
    const rep = C.botReport(ssr.result, ssr.raw, ssr.rendered);
    assertTrue(rep.risk === 'low' && rep.words.pct === 100 && rep.links.pct === 100 && rep.h1.raw[0] === 'Buty do biegania', 'czysty SSR: ryzyko niskie, 100% słów i linków bez JS');
    const c = results['pure-csr'];
    const repC = C.botReport(c.result, c.raw, c.rendered);
    assertTrue(repC.risk === 'high' && repC.reasons.includes('botRiskH1') && repC.reasons.includes('botRiskWords') && repC.words.pct === 0, 'CSR: ryzyko wysokie (H1 i treść tylko po JS)');
    const t = results['title-rewrite'];
    assertTrue(C.botReport(t.result, t.raw, t.rendered).reasons.includes('botRiskRobots'), 'robots w HTML ≠ robots po JS → ryzyko');
    const h = results['hydrate-replace'];
    const h2 = h.result.items.find((x) => x.kind === 'heading' && x.value === 'Polecane dla Ciebie');
    const p2 = h.result.items.find((x) => x.kind === 'text' && /historii/.test(x.value));
    const el = C.forElement(h.result, { self: null, ancestor: null, within: [h2.id, p2.id] });
    assertTrue(el.summary.counts['csr-added'] === 2 && el.summary.csrPct === 100, 'zakres elementu: sekcja „Polecane” w 100% CSR');
    const one = C.forElement(h.result, { self: null, ancestor: p2.id, within: [] });
    assertTrue(one.item === p2 && one.viaAncestor, 'element bez własnego wpisu → klasa najbliższego przodka (blok)');
  }

  suite('WordDiff — Myers, diff treści dwupoziomowy, linie');
  {
    const D = IonSEO.WordDiff;
    assertDeepEqual(D.myers([1, 2, 3], [1, 2, 3], 10), [['e', 3]], 'identyczne → jeden przebieg „e”');
    assertDeepEqual(D.myers([1, 2, 3, 4], [1, 9, 3, 4, 5], 10), [['e', 1], ['d', 1], ['i', 1], ['e', 2], ['i', 1]], 'zamiana i dopisanie');
    assertDeepEqual(D.myers([], [1, 2], 10), [['i', 2]], 'pusty raw → same wstawienia');
    assertEqual(D.myers([1, 2, 3, 4], [5, 6, 7, 8], 2), null, 'limit D przekroczony → null (bez fałszywego „równe”)');
    const big = Array.from({ length: 3000 }, (_, i) => i);
    assertEqual(JSON.stringify(D.myers(big, big.concat([9999]), 10)), JSON.stringify([['e', 3000], ['i', 1]]), 'wspólny prefiks/sufiks przycinany przed Myersem');
    const d = D.diffBlocks(['Cena: 199 zł', 'Opis produktu.'], ['Cena: 179 zł', 'Opis produktu.', 'Nowa sekcja tylko po JS']);
    assertDeepEqual(d.segments, [{ op: 'eq', text: 'Cena:' }, { op: 'del', text: '199' }, { op: 'ins', text: '179' }, { op: 'eq', text: 'zł Opis produktu.' }, { op: 'ins', text: 'Nowa sekcja tylko po JS' }], 'diff treści: słowa wewnątrz zmienionego bloku + nowy blok');
    assertEqual(d.pctAfterJs, 60, '% słów tylko po JS = wstawione / słowa po JS (6/10)');
    const csrDiff = D.diffBlocks([], results['pure-csr'].rendered.blocks.map((b) => b.text));
    assertTrue(csrDiff.pctAfterJs === 100 && !csrDiff.coarse, 'czysty CSR: 100% słów po JS bez kosztu N·M');
    const lines = D.diffLines(['<html>', '<h1>A</h1>', '</html>'], ['<html>', '<h1>B</h1>', '<p>x</p>', '</html>']);
    assertDeepEqual(lines.runs, [['e', 1], ['d', 1], ['i', 2], ['e', 1]], 'diff linii źródło vs DOM');
  }

  suite('diffWorker.js — Web Worker (importScripts + postMessage)');
  {
    const posted = [];
    const ctx = { self: null, postMessage: (m) => posted.push(m), importScripts: (p) => vm.runInContext(fs.readFileSync(path.join(ROOT, 'shared/workers', p), 'utf8'), ctx) };
    ctx.self = ctx;
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'shared/workers/diffWorker.js'), 'utf8'), ctx);
    ctx.onmessage({ data: { id: 7, type: 'blocks', a: ['Ala ma kota'], b: ['Ala ma psa'] } });
    ctx.onmessage({ data: { id: 8, type: 'nieznany', a: [], b: [] } });
    assertTrue(posted[0].id === 7 && posted[0].ok && posted[0].result.inserted === 1, 'worker: diff bloków w odpowiedzi z tym samym id');
    assertTrue(posted[1].id === 8 && !posted[1].ok, 'worker: nieznany typ → błąd, bez wyjątku');
  }

  suite('Content script — id elementu dla PPM, serializacja DOM, legenda nakładki');
  {
    const files = ['shared/messaging.js', 'shared/seo/textStats.js', 'shared/seo/signatures.js', 'shared/seo/schema.js', 'content/selectorEngine.js', 'content/highlighter.js', 'content/pageScan.js'];
    const { window: pw, IonSEO: CS } = loadContentScripts('<html><body><main><p id="p">Akapit <b id="b">pogrubiony</b> tekst.</p><section id="s"><h2>Sekcja</h2><a href="/x">Link</a></section></main></body></html>', files);
    CS.PageScan.scan({ frameId: 0 });
    CS.PageScan.scanText({});
    const b = CS.PageScan.idsAround('#b');
    assertTrue(b.found && b.self === null && b.ancestor && CS.PageScan.resolve(b.ancestor).id === 'p', '<b> w akapicie: brak własnego id → przodek = blok akapitu');
    const sec = CS.PageScan.idsAround('#s');
    assertTrue(sec.self && sec.within.length === 3 && sec.within.includes(sec.self), 'sekcja: własne id (blok tekstu) + nagłówek i link w środku');
    assertTrue(!CS.PageScan.idsAround('#brak').found, 'brak elementu → found:false');
    CS.Highlighter.show('ssr', [{ id: sec.within[1], label: 'CSR', kind: 'csr-added' }], { legend: [{ kind: 'csr-added', text: 'CSR — dodany przez JS (1)' }] });
    assertDeepEqual(CS.Highlighter.state().legend, { ssr: ['CSR — dodany przez JS (1)'] }, 'legenda w zamkniętym shadow root nakładki');
    const dom = CS.PageScan.serializeDom();
    assertTrue(dom.ok && dom.html.includes('<h2>Sekcja</h2>') && !dom.html.includes('ion-seo-overlay') && pw.document.querySelector('ion-seo-overlay'), 'serializacja DOM bez hosta nakładki (strona nietknięta)');
    CS.Highlighter.clear('ssr');
    assertDeepEqual(CS.Highlighter.state().legend, {}, 'wyczyszczenie grupy usuwa legendę');
  }

  suite('SourceView — wydruk strukturalny i dokument sandboxa (F-SSR-06/10)');
  {
    const V = IonSEO.SourceView;
    const out = V.fromHtml('<!doctype html><html><head><title>T</title><script>var a=1;</script></head><body><main><h1>Tytuł</h1><p>A <b>B</b></p></main><ion-seo-overlay></ion-seo-overlay></body></html>', w.DOMParser);
    assertDeepEqual(out.lines, ['<!DOCTYPE html>', '<html>', '  <head>', '    <title>T</title>', '    <script>var a=1;</script>', '  </head>', '  <body>', '    <main>', '      <h1>Tytuł</h1>', '      <p>', '        A', '        <b>B</b>', '      </p>', '    </main>', '  </body>', '</html>'], 'jeden element na linię, krótki tekst w linii, nakładka pominięta');
    const sb = V.sandboxDoc('<html><head><meta http-equiv="refresh" content="0;url=/x"><script>alert(1)</script></head><body onload="x()"><a href="javascript:alert(1)">a</a><img src="/i.png" onerror="y()"><noscript><p>bez JS</p></noscript></body></html>', 'https://sklep.test/a/b', w.DOMParser);
    assertTrue(!/<script|http-equiv="refresh"|onload|onerror|javascript:/i.test(sb), 'sandbox: bez skryptów, meta refresh, on*, javascript:');
    assertTrue(/<base href="https:\/\/sklep\.test\/a\/b">/.test(sb) && /script-src 'none'/.test(sb), 'sandbox: <base href> strony i CSP script-src none');
    assertTrue(!/noscript|bez JS/i.test(sb), 'sandbox: <noscript> usunięty (v1.6.1, WK-05: piksele GTM / Meta nie mogą się wykonać w podglądzie)');
    assertTrue(/<base href="https:\/\/inny\.test\/baza\/">/.test(V.sandboxDoc('<head><base href="https://inny.test/baza/"></head>', 'https://sklep.test/', w.DOMParser)), 'sandbox: własny <base> strony zachowany (rozwiązany)');
  }
};
