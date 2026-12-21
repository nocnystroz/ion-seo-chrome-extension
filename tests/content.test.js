/*
 * Content script (overlay.js + content.js + selection.js) w jsdom: picker
 * (hover → highlight, klik → opis elementu, Esc, ↑/↓, Enter), strażnik
 * podwójnego wstrzyknięcia, PING, GET_SELECTION, element pod PPM.
 * jsdom nie implementuje elementFromPoint — podstawiamy go per test.
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertTrue, CONTENT_FILES } = require('./helpers');

const ROOT = path.join(__dirname, '..');

function loadPage(html, build) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://przyklad.test/oferta' });
  const w = dom.window;
  w.console.log = () => {};
  w.console.warn = () => {};
  if (!w.CSS || !w.CSS.escape) w.CSS = { escape: (s) => String(s).replace(/([^\w-])/g, '\\$1') };
  const listeners = [];
  const sent = [];
  w.chrome = {
    runtime: {
      getManifest: () => ({ version: '0.1.0' }),
      sendMessage: (msg, cb) => {
        sent.push(msg);
        if (cb) cb();
      },
      lastError: null,
      onMessage: { addListener: (fn) => listeners.push(fn) },
    },
  };
  if (build) build(w.document, w);
  const inject = () => {
    for (const f of CONTENT_FILES) w.eval(fs.readFileSync(path.join(ROOT, f), 'utf8'));
  };
  inject();
  const send = (msg) =>
    new Promise((resolve) => {
      let done = false;
      for (const fn of listeners) fn(msg, {}, (r) => { done = true; resolve(r); });
      if (!done) resolve(undefined);
    });
  return { w, doc: w.document, IonSEO: w.IonSEO, listeners, sent, send, inject };
}

function pointAt(w, el) {
  w.document.elementFromPoint = () => el;
}

function mouse(w, type, el) {
  pointAt(w, el);
  const ev = new w.MouseEvent(type, { bubbles: true, cancelable: true, clientX: 5, clientY: 5 });
  el.dispatchEvent(ev);
  return ev;
}

function key(w, k) {
  const ev = new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  w.document.body.dispatchEvent(ev);
  return ev;
}

module.exports = async function run() {
  suite('content.js — router i strażnik wstrzyknięcia');
  {
    const p = loadPage('<main><h1 id="h">Nagłówek</h1></main>');
    const res = await p.send({ type: p.IonSEO.MSG.PING });
    assertTrue(res && res.ok && res.version === '0.1.0', 'PING → ok + wersja');
    assertEqual(res.url, 'https://przyklad.test/oferta', 'PING zwraca adres ramki');
    p.inject();
    assertEqual(p.listeners.length, 2, 'ponowne wstrzyknięcie nie dubluje listenerów (router + mutationLog)');
    assertTrue(p.IonSEO.__loaded === true, 'flaga IonSEO.__loaded');
  }

  suite('Picker — hover, klik, opis elementu');
  {
    const p = loadPage(`<nav><a href="/a" class="menu-link" rel="nofollow">Link A</a></nav>
      <main><article><h2 class="title">Tytuł   artykułu</h2><p>Treść <b id="b">pogrubiona</b></p></article></main>`);
    const { w, doc, IonSEO } = p;
    // Strona przechwytuje kliknięcia na document — picker ma być pierwszy.
    let pageGotClick = false;
    doc.addEventListener('click', () => { pageGotClick = true; }, true);
    const res = await p.send({ type: IonSEO.MSG.START_PICK });
    assertTrue(res && res.ok, 'START_PICK → ok');
    assertTrue(IonSEO.Overlay.isActive(), 'overlay aktywny');
    assertTrue(doc.body.classList.contains('ion-seo-picking'), 'kursor crosshair (klasa na body)');
    const h2 = doc.querySelector('h2');
    mouse(w, 'mousemove', h2);
    const box = doc.getElementById('ion-seo-highlight-box');
    assertTrue(box && box.style.display === 'block', 'hover pokazuje ramkę podświetlenia');
    assertTrue(doc.getElementById('ion-seo-highlight-label').textContent.startsWith('h2.title'), 'etykieta z tagiem i klasą');
    const click = mouse(w, 'click', h2);
    assertTrue(click.defaultPrevented, 'klik w trybie wskazywania nie nawiguje (preventDefault)');
    assertTrue(!pageGotClick, 'listener strony (capture na document) nie dostał kliknięcia');
    await new Promise((r) => setTimeout(r, 5));
    const picked = p.sent.find((m) => m.type === IonSEO.MSG.ELEMENT_PICKED);
    assertTrue(!!picked, 'ELEMENT_PICKED wysłane do panelu');
    assertEqual(picked.element.tag, 'h2', 'opis: tag');
    assertTrue(doc.querySelector(picked.element.selector) === h2, 'opis: selektor CSS trafia w element');
    assertEqual(picked.element.xpath, '/html[1]/body[1]/main[1]/article[1]/h2[1]', 'opis: XPath');
    assertEqual(picked.element.text, 'Tytuł artykułu', 'opis: tekst ze znormalizowanymi spacjami');
    assertEqual(picked.element.attrs.class, 'title', 'opis: atrybuty');
    assertTrue(!IonSEO.Overlay.isActive(), 'po wyborze picker się wyłącza');
    assertTrue(box.style.display === 'none', 'ramka znika po wyborze');
  }

  suite('Picker — klawiatura (↑/↓, Enter, Esc)');
  {
    const p = loadPage('<main><section id="s"><p id="p">Akapit <b id="b">mocny</b></p></section></main>');
    const { w, doc, IonSEO } = p;
    await p.send({ type: IonSEO.MSG.START_PICK });
    mouse(w, 'mousemove', doc.getElementById('b'));
    key(w, 'ArrowUp');
    assertTrue(IonSEO.Overlay.current() === doc.getElementById('p'), '↑ = rodzic');
    key(w, 'ArrowUp');
    assertTrue(IonSEO.Overlay.current() === doc.getElementById('s'), '↑↑ = dziadek');
    key(w, 'ArrowDown');
    assertTrue(IonSEO.Overlay.current() === doc.getElementById('p'), '↓ wraca ścieżką w dół');
    key(w, 'Enter');
    await new Promise((r) => setTimeout(r, 5));
    const picked = p.sent.find((m) => m.type === IonSEO.MSG.ELEMENT_PICKED);
    assertEqual(picked && picked.element.attrs.id, 'p', 'Enter wybiera podświetlony element');

    await p.send({ type: IonSEO.MSG.START_PICK });
    const esc = key(w, 'Escape');
    await new Promise((r) => setTimeout(r, 5));
    assertTrue(esc.defaultPrevented, 'Esc przechwycony');
    assertTrue(p.sent.some((m) => m.type === IonSEO.MSG.PICK_CANCELLED), 'Esc → PICK_CANCELLED');
    assertTrue(!IonSEO.Overlay.isActive(), 'Esc wyłącza picker');

    await p.send({ type: IonSEO.MSG.START_PICK });
    await p.send({ type: IonSEO.MSG.STOP_PICK });
    assertTrue(!IonSEO.Overlay.isActive() && !doc.body.classList.contains('ion-seo-picking'), 'STOP_PICK sprząta');
  }

  suite('Picker — element w Shadow DOM');
  {
    const p = loadPage('<div><my-card></my-card></div>', (d) => {
      const root = d.querySelector('my-card').attachShadow({ mode: 'open' });
      root.innerHTML = '<p class="price">99 zł</p>';
    });
    const { w, doc, IonSEO } = p;
    const host = doc.querySelector('my-card');
    const inner = host.shadowRoot.querySelector('.price');
    host.shadowRoot.elementFromPoint = () => inner;
    await p.send({ type: IonSEO.MSG.START_PICK });
    pointAt(w, host);
    assertTrue(IonSEO.Overlay.deepElementFromPoint(1, 1) === inner, 'deepElementFromPoint schodzi do shadow root');
    mouse(w, 'click', host);
    await new Promise((r) => setTimeout(r, 5));
    const picked = p.sent.find((m) => m.type === IonSEO.MSG.ELEMENT_PICKED);
    assertTrue(picked && picked.element.inShadow, 'opis: inShadow');
    assertTrue(picked && picked.element.selector.includes(' >>> '), 'opis: selektor host >>> element');
    assertEqual(picked && picked.element.xpath, null, 'opis: XPath null w shadow');
  }

  suite('Zaznaczenie i element pod PPM');
  {
    const p = loadPage('<main><p id="t">Ala ma kota, a kot ma Alę.</p><img id="i" src="/x.png" alt="Kot"></main>');
    const { w, doc, IonSEO } = p;
    const range = doc.createRange();
    range.selectNodeContents(doc.getElementById('t'));
    w.getSelection().removeAllRanges();
    w.getSelection().addRange(range);
    const sel = await p.send({ type: IonSEO.MSG.GET_SELECTION });
    assertEqual(sel.text, 'Ala ma kota, a kot ma Alę.', 'GET_SELECTION zwraca zaznaczony tekst');
    assertEqual(sel.stats.words, 7, 'statystyki: liczba słów (z polskimi znakami)');
    const none = await p.send({ type: IonSEO.MSG.GET_CONTEXT_ELEMENT });
    assertEqual(none.ok, false, 'bez PPM: element nieznany');
    doc.getElementById('i').dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    const ctx = await p.send({ type: IonSEO.MSG.GET_CONTEXT_ELEMENT });
    assertTrue(ctx.ok && ctx.element.tag === 'img' && ctx.element.attrs.alt === 'Kot', 'po PPM: opis klikniętego obrazu');
  }

  suite('rawFetch.js — tylko origin strony (v0.1.3)');
  {
    const p = loadPage('<p>x</p>');
    const { w, IonSEO, listeners } = p;
    for (const [k, v] of Object.entries({ TextEncoder, TextDecoder, ReadableStream, DecompressionStream })) w[k] = v;
    const calls = [];
    w.fetch = async (url, init) => {
      calls.push([url, init.credentials]);
      const bytes = new TextEncoder().encode('User-agent: *\nDisallow: /');
      return { status: 200, url, redirected: false, headers: { forEach: (fn) => fn('text/plain', 'content-type') }, body: null, arrayBuffer: async () => bytes.buffer };
    };
    const sendAsync = (msg) => new Promise((resolve) => { for (const fn of listeners) fn(msg, {}, resolve); });
    const cross = await sendAsync({ type: IonSEO.MSG.FETCH_SAME_ORIGIN, url: 'https://inna.test/robots.txt', kind: 'robots' });
    assertTrue(cross.ok === false && cross.error === 'cross-origin' && calls.length === 0, 'adres z innej domeny odrzucony w content scripcie, bez żądania');
    const bad = await sendAsync({ type: IonSEO.MSG.FETCH_SAME_ORIGIN, url: 'http://[zły', kind: 'robots' });
    assertEqual(bad.error, 'bad-url', 'niepoprawny adres odrzucony');
    const robots = await sendAsync({ type: IonSEO.MSG.FETCH_SAME_ORIGIN, url: '/robots.txt#x', kind: 'robots' });
    assertTrue(robots.ok && robots.text.startsWith('User-agent') && calls[0][0] === 'https://przyklad.test/robots.txt' && calls[0][1] === 'omit', 'robots.txt: ścieżka względna → origin strony, bez #, bez cookies');
    w.history.replaceState(null, '', '/oferta?x=1#sekcja');
    const docRes = await sendAsync({ type: IonSEO.MSG.RAW_FETCH });
    assertTrue(docRes.ok && calls[1][0] === 'https://przyklad.test/oferta?x=1' && calls[1][1] === 'include', 'dokument: bieżący adres bez #, „jak użytkownik” (z cookies)');
    assertTrue(docRes.variant === 'user' && docRes.locationHref.endsWith('#sekcja') && docRes.swControlled === false && docRes.nav === null, 'wynik: wariant, adres karty, Service Worker, brak PerformanceNavigationTiming w jsdom');
    w.fetch = async () => { throw new TypeError('Failed to fetch'); };
    const fail = await sendAsync({ type: IonSEO.MSG.RAW_FETCH });
    assertTrue(fail.ok === false && fail.error === 'network', 'błąd sieci (np. CORS po przekierowaniu) → ok:false');
  }

  // v1.0.1 (UX-5: PG-01, PG-02, PG-03)
  suite('Nakładka — legenda dla każdej grupy, ✕, Esc; pasek pickera');
  {
    const p = loadPage('<main><h1 id="h1">Tytuł</h1><h2 id="h2a">A</h2><h2 id="h2b">B</h2></main>');
    const { w, doc, IonSEO } = p;
    const scan = (await p.send({ type: IonSEO.MSG.SCAN_PAGE, frameId: 0 })).scan;
    const items = scan.headings.map((h) => ({ id: h.id, label: `H${h.level}`, kind: `h${h.level}` }));
    const res = await p.send({ type: IonSEO.MSG.HIGHLIGHT, group: 'headings', items, ui: { title: 'Ion SEO: Nagłówki', close: 'Wyłącz podświetlenie' } });
    assertTrue(res.ok && res.shown === 3, 'nakładka nagłówków: 3 boksy');
    assertEqual(JSON.stringify(IonSEO.Highlighter.state().legend), JSON.stringify({ headings: ['H1 (1)', 'H2 (2)'] }), 'legenda zbudowana z etykiet pozycji (bez legendy z panelu)');
    const close = IonSEO.Highlighter.closeButton();
    assertTrue(close && close.textContent === '✕' && close.getAttribute('aria-label') === 'Wyłącz podświetlenie', '✕ w legendzie z opisem z panelu (ui.close)');
    close.click();
    assertTrue(!IonSEO.Highlighter.state().counts.headings && !Object.keys(IonSEO.Highlighter.state().legend).length, '✕ czyści nakładkę i legendę');
    assertTrue(p.sent.some((m) => m.type === IonSEO.MSG.OVERLAY_CLEARED && m.reason === 'close'), '✕ → OVERLAY_CLEARED {reason:"close"} do panelu');

    p.sent.length = 0;
    const idle = key(w, 'Escape');
    assertTrue(!idle.defaultPrevented && !p.sent.length, 'Esc bez aktywnej nakładki — nieprzechwycony, bez wiadomości');
    await p.send({ type: IonSEO.MSG.HIGHLIGHT, group: 'headings', items });
    const esc = key(w, 'Escape');
    assertTrue(!IonSEO.Highlighter.state().counts.headings, 'Esc na stronie czyści aktywną nakładkę');
    assertTrue(!esc.defaultPrevented && p.sent.some((m) => m.type === IonSEO.MSG.OVERLAY_CLEARED && m.reason === 'esc'), 'Esc → OVERLAY_CLEARED {reason:"esc"}, bez preventDefault');
    await p.send({ type: IonSEO.MSG.HIGHLIGHT, group: 'ssr', items: items.slice(0, 1), legend: [{ kind: 'csr-added', text: 'CSR (1)' }] });
    assertEqual(JSON.stringify(IonSEO.Highlighter.state().legend), JSON.stringify({ ssr: ['CSR (1)'] }), 'legenda z panelu ma pierwszeństwo');
    assertEqual(IonSEO.Highlighter.closeButton().getAttribute('aria-label'), 'Wyłącz podświetlenie', 'napisy ui zapamiętane dla kolejnych grup');
    IonSEO.Highlighter.scrollTo(items[1].id);
    assertTrue(!IonSEO.Highlighter.state().legend.__pulse, 'puls po przewinięciu bez legendy');
    p.sent.length = 0;
    await p.send({ type: IonSEO.MSG.START_PICK, hint: 'Kliknij element · Esc anuluj' });
    const bar = doc.getElementById(IonSEO.Overlay.HINT_ID);
    assertTrue(bar && bar.textContent === 'Kliknij element · Esc anuluj', 'picker: pasek instrukcji z tekstem z panelu');
    key(w, 'Escape');
    assertTrue(IonSEO.Highlighter.state().counts.ssr === 1, 'Esc przy aktywnym pickerze nie czyści nakładki (obsługuje go picker)');
    assertTrue(!p.sent.some((m) => m.type === IonSEO.MSG.OVERLAY_CLEARED) && p.sent.some((m) => m.type === IonSEO.MSG.PICK_CANCELLED), 'Esc w pickerze → tylko PICK_CANCELLED');
    assertTrue(!doc.getElementById(IonSEO.Overlay.HINT_ID), 'koniec pickera usuwa pasek instrukcji');
    await p.send({ type: IonSEO.MSG.START_PICK });
    assertTrue(!doc.getElementById(IonSEO.Overlay.HINT_ID), 'bez hint — bez paska');
    const h1 = doc.getElementById('h1');
    h1.getBoundingClientRect = () => ({ top: 4, left: 10, width: 100, height: 30, bottom: 34, right: 110 });
    mouse(w, 'mousemove', h1);
    assertEqual(doc.getElementById(IonSEO.Overlay.LABEL_ID).dataset.pos, 'below', 'etykieta pod boksem, gdy nad nim brak miejsca');
    await p.send({ type: IonSEO.MSG.STOP_PICK });
  }
};
