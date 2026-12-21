/*
 * content/pageScan.js + content/highlighter.js w jsdom na fixture'ach
 * tests/fixtures/onpage/*.html (oczekiwane wartości: *.expected.json).
 * Pliki ładowane jak przy chrome.scripting.executeScript (CONTENT_FILES),
 * analiza — prawdziwe moduły shared/seo/* z panelu.
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertDeepEqual, assertTrue, CONTENT_FILES } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures', 'onpage');
const ANALYSIS_FILES = ['shared/seo/serpWidth.js', 'shared/seo/meta.js', 'shared/seo/headings.js', 'shared/seo/links.js', 'shared/seo/images.js', 'shared/seo/social.js'];

function loadFixture(name, url) {
  const html = fs.readFileSync(path.join(FIX, `${name}.html`), 'utf8');
  return loadHtml(html, url);
}

function loadHtml(html, url) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url });
  const w = dom.window;
  w.console.log = () => {};
  if (!w.CSS || !w.CSS.escape) w.CSS = { escape: (s) => String(s).replace(/([^\w-])/g, '\\$1') };
  const sent = [];
  const listeners = [];
  w.chrome = {
    runtime: {
      getManifest: () => ({ version: 'test' }),
      sendMessage: (m, cb) => {
        sent.push(m);
        if (cb) cb();
      },
      lastError: null,
      onMessage: { addListener: (fn) => listeners.push(fn) },
    },
  };
  for (const f of CONTENT_FILES.concat(ANALYSIS_FILES)) w.eval(fs.readFileSync(path.join(ROOT, f), 'utf8'));
  const send = (msg) => new Promise((resolve) => {
    for (const fn of listeners) fn(msg, {}, resolve);
  });
  return { w, doc: w.document, IonSEO: w.IonSEO, sent, send };
}

function headingLine(h) {
  return `H${h.level} ${h.text}${h.issues.length ? ` [${h.issues.join(',')}]` : ''}`;
}

function project(scan, IonSEO) {
  const meta = IonSEO.Meta.analyze(scan);
  const hd = IonSEO.Headings.analyze(scan.headings);
  return {
    url: scan.url,
    meta: {
      titleCount: meta.title.count,
      titleChars: meta.title.chars,
      descriptionCount: meta.description.count,
      canonicalStatus: meta.canonical.status,
      lang: meta.lang,
      hreflang: meta.hreflang.length,
      noindex: meta.noindex,
      findings: meta.findings.map((f) => f.id),
    },
    headings: { list: hd.headings.map(headingLine), counts: [1, 2, 3, 4, 5, 6].map((n) => hd.counts[n]), findings: hd.findings.map((f) => f.id) },
    frameworks: scan.frameworks.map((f) => f.id),
    words: scan.words,
    ...projectS2(scan, IonSEO, meta),
  };
}

const counted = (list, key) => list.map((x) => `${x[key]}×${x.count}`);

function projectS2(scan, IonSEO, meta) {
  const L = IonSEO.Links.analyze(scan);
  const I = IonSEO.Images.analyze(scan);
  const S = IonSEO.Schema.analyze(scan);
  const So = IonSEO.Social.analyze(scan, meta);
  const sum = I.summary;
  return {
    links: L.summary,
    pseudo: L.pseudo.map((p) => `${p.tag}:${p.reason}:${p.section}`),
    linkFindings: L.findings.map((f) => f.id),
    duplicates: L.duplicateGroups.map((g) => ({ key: g.key, count: g.count, kind: g.kind, inMain: g.inMain, sections: g.sections, anchors: counted(g.anchors, 'anchor'), rels: g.rels, variants: g.variants.length, flags: g.flags })),
    duplicatesWithTracking: IonSEO.Links.analyze(scan, { ignoreTracking: false }).duplicateGroups.map((g) => `${g.key}×${g.count}`),
    images: { total: sum.total, noAlt: sum.noAlt, emptyAlt: sum.emptyAlt, noDims: sum.noDims, formats: I.images.map((i) => i.format), findings: I.findings.map((f) => f.id) },
    schema: { types: counted(S.types, 'type'), dangling: S.graph.dangling, findings: S.findings.map((f) => f.id) },
    social: { og: So.og.length, twitter: So.twitter.length, findings: So.findings.map((f) => f.id) },
  };
}

module.exports = async function run() {
  for (const [name, url] of [['basic', 'https://biegacz.pl/buty/asfalt/'], ['problems', 'https://przyklad.test/strona'], ['duplicates', 'https://sklep.test/kategoria/']]) {
    suite(`pageScan — fixture onpage/${name}.html`);
    const expected = JSON.parse(fs.readFileSync(path.join(FIX, `${name}.expected.json`), 'utf8'));
    const p = loadFixture(name, url);
    const res = await p.send({ type: p.IonSEO.MSG.SCAN_PAGE, frameId: 0 });
    assertTrue(res && res.ok, 'SCAN_PAGE → ok');
    const scan = res.scan;
    assertDeepEqual(JSON.parse(JSON.stringify(scan)), scan, 'PageScan jest w pełni serializowalny (JSON)');
    const got = project(scan, p.IonSEO);
    for (const key of Object.keys(expected)) assertDeepEqual(got[key], expected[key], `${key} zgodne z ${name}.expected.json`);
    assertTrue(scan.headings.every((h) => p.IonSEO.PageScan.resolve(h.id) && /^H[1-6]$/.test(p.IonSEO.PageScan.resolve(h.id).tagName)), 'każde id nagłówka wskazuje element (rejestr)');
    assertTrue(typeof scan.durationMs === 'number' && scan.domNodes > 10, `czas skanu i liczba węzłów (${scan.domNodes} węzłów, ${scan.durationMs} ms)`);
  }

  suite('pageScan — przypadki brzegowe');
  {
    const p = loadHtml('<html><head><title>T</title></head><body><svg><title>Ikona</title></svg><x-card></x-card><h1>Widoczny</h1></body></html>', 'https://a.pl/');
    const host = p.doc.querySelector('x-card');
    host.attachShadow({ mode: 'open' }).innerHTML = '<h2>W cieniu</h2>';
    const closed = p.doc.createElement('div');
    p.doc.body.appendChild(closed);
    closed.attachShadow({ mode: 'closed' }).innerHTML = '<h2>Zamknięty</h2>';
    const scan = p.IonSEO.PageScan.scan({ frameId: 3 });
    assertDeepEqual(scan.titles, ['T'], 'SVG <title> nie jest tytułem strony');
    assertDeepEqual(scan.headings.map((h) => [h.text, h.inShadow]), [['W cieniu', true], ['Widoczny', false]], 'nagłówki z otwartego shadow root (w kolejności dokumentu), zamknięty niedostępny');
    assertTrue(scan.headings.every((h) => h.id.startsWith('3:')), 'id elementu z prefiksem frameId');
    const again = p.IonSEO.PageScan.scan({ frameId: 0 });
    assertEqual(p.IonSEO.PageScan.resolve(scan.headings[0].id), null, 'nowa analiza czyści rejestr (stare id nieważne)');
    assertTrue(!!p.IonSEO.PageScan.resolve(again.headings[0].id), 'nowe id działa');
    const big = loadHtml('<body>' + '<h2>x</h2>'.repeat(1005) + '</body>', 'https://a.pl/');
    const bs = big.IonSEO.PageScan.scan();
    assertTrue(bs.headings.length === 1000 && bs.truncated.headings === true, 'limit 1000 nagłówków z flagą truncated');
  }

  suite('pageScan — CSS background-image na żądanie (F-IMG-03)');
  {
    const p = loadHtml('<div id="hero" style="background-image:url(\'/img/hero.jpg\'), linear-gradient(red, blue)"></div><p>bez tła</p>', 'https://a.pl/x/');
    p.IonSEO.PageScan.scan();
    const res = await p.send({ type: p.IonSEO.MSG.SCAN_BACKGROUNDS });
    assertTrue(res.ok && res.backgrounds.items.length === 1, 'jeden element z obrazem w tle');
    const bg = res.backgrounds.items[0];
    assertDeepEqual([bg.tag, bg.urls, bg.bytes], ['div', ['https://a.pl/img/hero.jpg'], null], 'adres absolutny, gradient pominięty, waga nieznana');
    assertTrue(p.IonSEO.PageScan.resolve(bg.id) === p.doc.getElementById('hero'), 'id elementu do podświetlenia');
  }

  suite('highlighter — nakładka w zamkniętym Shadow DOM');
  {
    const p = loadFixture('basic', 'https://biegacz.pl/buty/asfalt/');
    const scan = p.IonSEO.PageScan.scan();
    const H = p.IonSEO.Highlighter;
    // jsdom nie liczy układu — podstawiamy prostokąty nagłówków.
    scan.headings.forEach((h, i) => {
      const el = p.IonSEO.PageScan.resolve(h.id);
      el.getBoundingClientRect = () => ({ left: 10, top: 40 + i * 50, width: 300, height: 30, right: 310, bottom: 70 + i * 50 });
    });
    const items = scan.headings.map((h) => ({ id: h.id, label: `H${h.level}`, kind: `h${h.level}` }));
    const res = await p.send({ type: p.IonSEO.MSG.HIGHLIGHT, group: 'headings', items: items.concat([{ id: '0:99999', label: 'x' }]) });
    assertDeepEqual([res.ok, res.shown, res.missing], [true, 4, 1], 'HIGHLIGHT: 4 boksy, nieznane id policzone jako brak');
    const host = p.doc.querySelector(H.HOST_TAG);
    assertTrue(!!host && host.parentNode === p.doc.documentElement, 'host <ion-seo-overlay> pod <html>');
    assertEqual(host.shadowRoot, null, 'shadow root zamknięty (niewidoczny dla strony)');
    assertTrue(/pointer-events:none/.test(host.getAttribute('style')) && /position:fixed/.test(host.getAttribute('style')), 'host: fixed + pointer-events:none');
    assertEqual(H.state().visible, 4, 'wszystkie 4 boksy widoczne (prostokąty w viewport)');
    const labels = H.labels('headings');
    assertDeepEqual(labels.map((l) => l.textContent), ['H1', 'H2', 'H3', 'H2'], 'etykiety boksów (textContent)');
    let pageClicks = 0;
    p.doc.addEventListener('click', () => pageClicks++);
    labels[1].dispatchEvent(new p.w.MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
    const clicked = p.sent.find((m) => m.type === p.IonSEO.MSG.ELEMENT_CLICKED);
    assertDeepEqual(clicked && [clicked.id, clicked.group], [scan.headings[1].id, 'headings'], 'klik w etykietę → ELEMENT_CLICKED {id, group}');
    assertEqual(pageClicks, 0, 'klik w etykietę nie dociera do listenerów strony');
    host.remove();
    await new Promise((r) => setTimeout(r, 5));
    assertTrue(host.isConnected && H.state().recreated === 1, 'strona usunęła hosta → odtworzony (MutationObserver)');
    for (let i = 0; i < 4; i++) {
      host.remove();
      await new Promise((r) => setTimeout(r, 5));
    }
    assertEqual(H.state().recreated, 3, 'odtwarzanie najwyżej 3 razy');
    p.doc.documentElement.appendChild(host);
    let scrolled = null;
    const target = p.IonSEO.PageScan.resolve(scan.headings[2].id);
    target.scrollIntoView = (o) => { scrolled = o; };
    const sc = await p.send({ type: p.IonSEO.MSG.SCROLL_TO_ELEMENT, id: scan.headings[2].id });
    assertTrue(sc.ok && scrolled && scrolled.block === 'center', 'SCROLL_TO_ELEMENT → scrollIntoView({block:center}) + puls');
    assertEqual(H.state().counts.__pulse, 1, 'boks pulsujący pokazany');
    await p.send({ type: p.IonSEO.MSG.CLEAR_HIGHLIGHT, group: 'headings' });
    assertTrue(!('headings' in H.state().counts), 'CLEAR_HIGHLIGHT usuwa grupę');
    await new Promise((r) => setTimeout(r, 1700));
    assertTrue(!H.state().tracking, 'po zgaśnięciu pulsu nakładka przestaje śledzić scroll (brak timerów)');
    p.w.close();
  }

  suite('content.js — karta elementu z danymi SEO (F-PCK-04)');
  {
    const p = loadFixture('basic', 'https://biegacz.pl/buty/asfalt/');
    const main = p.doc.querySelector('main');
    const d = p.IonSEO.Content.describeElement(main);
    assertDeepEqual(d.seo.links, { total: 3, internal: 1, external: 2, nofollow: 1 }, 'linki w <main>: wewn./zewn./nofollow (www = ta sama domena)');
    assertDeepEqual([d.seo.images.total, d.seo.images.noAlt, d.seo.headingsInside], [2, 0, 4], 'obrazy i nagłówki w elemencie');
    assertEqual(p.IonSEO.Content.describeElement(p.doc.querySelector('h2')).seo.headingLevel, 2, 'poziom nagłówka');
  }
};
