/*
 * Mapa AJAX (v0.3.0): prawdziwe hooki MAIN (netHook.js, domHook.js) i
 * mutationLog.js (ISOLATED) na fixture'ach tests/fixtures/ajax/* serwowanych
 * przez lokalny serwer (tests/server/ajaxServer.js). jsdom wykonuje skrypty
 * strony (runScripts:'dangerously', resources:'usable'), sieć jest prawdziwa
 * (HTTP i WebSocket na 127.0.0.1). Hooki startują przed skryptami strony —
 * jak w Chromium po „Przeładuj z nagrywaniem” (spike S7, D-53).
 *
 * Kryterium v0.3.0 (02-ROADMAP): T1 przypisuje właściwe żądanie z pewnością
 * ≥ „średnia” w ≥ 90% elementów CSR; T2 „wysoka” dla vanilla/jQuery.
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertTrue, assertDeepEqual, loadContentScripts } = require('./helpers');
const { isolatedWorld, runMain } = require('./worlds');
const { startAjaxServer } = require('./server/ajaxServer');

const FIX = path.join(__dirname, 'fixtures', 'ajax');
const EXPECTED = JSON.parse(fs.readFileSync(path.join(FIX, 'expected.json'), 'utf8'));
const ISO_FILES = ['shared/messaging.js', 'content/mutationLog.js'];
const MAIN_FILES = ['content/main/netHook.js', 'content/main/domHook.js'];
const SCAN_FILES = ['shared/seo/textStats.js', 'shared/seo/signatures.js', 'shared/seo/schema.js', 'content/selectorEngine.js', 'content/pageScan.js'];
const PANEL_FILES = ['shared/seo/textStats.js', 'shared/seo/schema.js', 'shared/seo/ssrMatch.js', 'shared/seo/ssrClassify.js', 'shared/seo/correlate.js', 'shared/seo/netRecords.js'];
const RANK = { high: 3, medium: 2, low: 1 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// EventSource dla jsdom (go nie ma): strumień z fetch Node, zdarzenia „message”.
function installEventSource(w) {
  const ETP = w.EventTarget.prototype;
  class EventSource extends w.EventTarget {
    constructor(url) {
      super();
      this.url = new URL(url, w.location.href).href;
      this.readyState = 0;
      this._h = null;
      this._ctl = new AbortController();
      globalThis.fetch(this.url, { signal: this._ctl.signal }).then(async (res) => {
        this.readyState = 1;
        ETP.dispatchEvent.call(this, new w.Event('open'));
        const dec = new TextDecoder();
        let buf = '';
        for await (const chunk of res.body) {
          buf += dec.decode(chunk, { stream: true });
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
            if (data && this.readyState !== 2) ETP.dispatchEvent.call(this, new w.MessageEvent('message', { data }));
          }
        }
      }).catch(() => {});
    }
    get onmessage() {
      return this._h;
    }
    set onmessage(f) {
      if (this._h) ETP.removeEventListener.call(this, 'message', this._h);
      this._h = typeof f === 'function' ? f : null;
      if (this._h) ETP.addEventListener.call(this, 'message', this._h);
    }
    close() {
      this.readyState = 2;
      this._ctl.abort();
    }
  }
  w.EventSource = EventSource;
}

function fakeChrome() {
  return { runtime: { onMessage: { addListener() {} }, sendMessage() {}, lastError: null, getManifest: () => ({ version: '0.3.0' }) } };
}

/*
 * Nagranie jednego fixture'a: ISOLATED start → MAIN hooki → parsowanie i
 * skrypty strony → stabilizacja → skan DOM → snapshot.
 * opts.hooks=false — tryb „bez hooków sieci” (tylko MutationObserver).
 */
async function record(base, name, opts = {}) {
  const url = `${base}/ajax/${name}`;
  const html = await (await globalThis.fetch(url)).text();
  let iso = null;
  let origFetch = null;
  const dom = new JSDOM(html, {
    url,
    runScripts: 'dangerously',
    resources: 'usable',
    pretendToBeVisual: true,
    beforeParse(w) {
      w.console.log = () => {};
      w.console.error = () => {};
      w.fetch = origFetch = (input, init) => globalThis.fetch(new URL(typeof input === 'string' ? input : input.url, w.location.href).href, init);
      w.MessageChannel = globalThis.MessageChannel;
      for (const k of ['TextDecoder', 'TextEncoder']) if (!w[k]) w[k] = globalThis[k];
      installEventSource(w);
      if (!w.CSS || !w.CSS.escape) w.CSS = { escape: (s) => String(s).replace(/([^\w-])/g, '\\$1') };
      // jsdom przed parsowaniem nie ma jeszcze <html> (Chrome na document_start
      // już ma — spike S7), więc tu MAIN rusza pierwszy i czeka na „hello”
      // z tokenem; druga kolejność (ISOLATED → atrybut) — test w recorder.test.js.
      if (opts.hooks !== false) runMain(w, MAIN_FILES);
      iso = isolatedWorld(w, fakeChrome());
      iso.run(ISO_FILES);
      iso.IonSEO.NetRec.start('record', { t3: !!opts.t3 });
    },
  });
  const w = dom.window;
  const wait = async (pred, ms = 3000) => {
    for (let t = 0; t < ms && !pred(); t += 10) await sleep(10);
    return pred();
  };
  if (EXPECTED[name] && EXPECTED[name].scroll) {
    await wait(() => w.__ionFixtureReady);
    w.dispatchEvent(new w.Event('scroll'));
  }
  const done = await wait(() => w.__ionFixtureDone);
  const NetRec = iso.IonSEO.NetRec;
  await wait(() => NetRec.status().pending === 0, 1000);
  await sleep(30);
  const hookedFetch = { wrapped: w.fetch !== origFetch, name: w.fetch.name, toStringNative: w.fetch.toString() === origFetch.toString() };
  iso.run(SCAN_FILES);
  const scan = iso.IonSEO.PageScan.scan({ frameId: 0 });
  const text = iso.IonSEO.PageScan.scanText({});
  NetRec.stop();
  const snapshot = NetRec.snapshot();
  return { dom, w, iso, html, url, done, scan, text, snapshot, NetRec, origFetch, hookedFetch };
}

function pathOf(u) {
  try {
    return new URL(u).pathname;
  } catch {
    return u;
  }
}

async function analyzeFixture(panel, base, name, opts = {}) {
  const IonSEO = panel.IonSEO;
  const rec = await record(base, name, opts);
  const raw = IonSEO.SsrMatch.fromRawHtml(rec.html, rec.url, panel.window.DOMParser);
  const rendered = IonSEO.SsrMatch.fromScan(rec.scan, rec.text);
  const ssr = IonSEO.SsrClassify.classify(raw, rendered);
  let records = IonSEO.NetRecords.merge(rec.snapshot);
  const reconstructedUrls = [];
  if (opts.reconstruct) {
    // F-NET-05: ponowny GET kandydatów (test: fetch Node = content script tej samej domeny).
    for (const c of IonSEO.NetRecords.reconstructCandidates(records, new URL(rec.url).origin)) {
      const res = await globalThis.fetch(c.url);
      const out = { ok: true, status: res.status, text: await res.text(), headers: { 'content-type': res.headers.get('content-type') } };
      const i = records.findIndex((r) => r.id === c.id);
      records[i] = IonSEO.NetRecords.reconstructed(records[i], out);
      reconstructedUrls.push(pathOf(c.url));
    }
  }
  const ids = ssr.items.filter((x) => x.id).map((x) => x.id);
  const info = rec.NetRec.elementInfo(ids);
  const heads = rec.NetRec.headInfo();
  const corr = IonSEO.Correlate.run({ records, ssrItems: ssr.items, info, heads, jsonld: rec.scan.jsonld, baseUrl: rec.url });
  const byId = new Map(records.map((r) => [r.id, r]));
  return { rec, ssr, records, corr, byId, reconstructedUrls };
}

module.exports = async function run() {
  const srv = await startAjaxServer();
  const base = `http://127.0.0.1:${srv.port}`;
  const panel = loadContentScripts('<html><body></body></html>', PANEL_FILES, 'chrome-extension://test/popup/popup.html');
  const C = panel.IonSEO.Correlate;
  const NR = panel.IonSEO.NetRecords;
  let eligible = 0;
  let correct = 0;
  const misses = [];
  try {
    suite('Correlate — ekstrakcja i indeks (czysta logika)');
    const leaves = [];
    const urls = [];
    const kind = C.extract('{"data":{"p":{"__typename":"Product","name":"Namiot Szczyt","url":"/p/1","html":"<b>Mocny</b> tropik"}}}', 'application/json', '/graphql', (t) => leaves.push(t), (u) => urls.push(u));
    assertEqual(kind, 'graphql', 'GraphQL rozpoznany po `data` i adresie');
    assertTrue(leaves.includes('Namiot Szczyt') && !leaves.includes('Product') && leaves.includes('Mocny tropik'), 'liście bez __typename, HTML w JSON jako tekst');
    assertDeepEqual(urls, ['/p/1'], 'adresy z JSON jako wartości dokładne');
    const rsc = [];
    C.extract('0:["$","h1",null,{"children":"Jak dobrać śpiwór"}]\n', 'text/x-component', '/rsc', (t) => rsc.push(t), () => {});
    assertTrue(rsc.includes('Jak dobrać śpiwór') && !rsc.includes('$'), 'RSC: ciągi z wierszy flight, bez referencji');
    const jp = [];
    assertEqual(C.extract('cb({"a":"Prognoza na weekend"});', 'application/javascript', '/x', (t) => jp.push(t), () => {}), 'jsonp', 'JSONP rozpoznany i rozpakowany');
    assertTrue(jp.includes('Prognoza na weekend'), 'JSONP: wartość z wnętrza wywołania');
    const tj0 = Date.now();
    C.extract('cb(' + ' '.repeat(100000) + 'x', 'application/javascript', '/x', () => {}, () => {});
    assertTrue(Date.now() - tj0 < 500, `JSONP: „cb(” + 100k spacji bez ReDoS (${Date.now() - tj0} ms)`);
    assertEqual(C.extract('var a=1;', 'text/javascript', '/x.js', () => {}, () => {}), 'none', 'kod skryptu nie jest treścią');
    const idx = C.buildIndex([
      { id: 'a', body: '{"x":"Dodaj do koszyka","n":"Latarka Świetlik 400"}', end: 10, start: 1 },
      { id: 'b', body: '{"x":"Dodaj do koszyka","n":"Kuchenka Płomyk Mini"}', end: 10, start: 1 },
      { id: 'c', body: '{"x":"Dodaj do koszyka","n":"Latarka Świetlik 400"}', end: 12, start: 2 },
    ]);
    assertEqual(idx.N, 2, 'identyczne ciała (powtórzony prefetch) = jedno źródło (review DeepSeek)');
    const items = [
      { id: '0:1', kind: 'text', origin: 'csr-added', value: 'Latarka Świetlik 400' },
      { id: '0:2', kind: 'text', origin: 'csr-added', value: 'Dodaj do koszyka' },
      { id: '0:3', kind: 'text', origin: 'ssr', value: 'Latarka Świetlik 400' },
      { id: '0:4', kind: 'text', origin: 'csr-added', value: 'Latarka Świetlik 400' },
    ];
    const res = C.correlate({ records: [{ id: 'a', kind: 'fetch', body: '{"x":"Dodaj do koszyka","n":"Latarka Świetlik 400"}', start: 1, headersAt: 90, end: 100 }, { id: 'b', kind: 'fetch', body: '{"x":"Dodaj do koszyka","n":"Kuchenka Płomyk Mini"}', start: 1, headersAt: 90, end: 100 }], items, info: { '0:1': { first: 120 }, '0:2': { first: 120 }, '0:4': { first: 5 } } });
    const at = (id) => res.items.find((x) => x.id === id).attribution;
    assertTrue(at('0:1') && at('0:1').requestId === 'a' && at('0:1').confidence !== 'low', 'unikalna nazwa → właściwe żądanie');
    assertTrue(!at('0:2') || at('0:2').confidence === 'low', 'napis wspólny dla wielu odpowiedzi → co najwyżej „niska”');
    assertEqual(at('0:3'), null, 'element SSR nie dostaje atrybucji (pochodzenie z porównania z raw)');
    assertEqual(at('0:4'), null, 'odpowiedź po pojawieniu się elementu nie mogła go wypełnić (warunek czasowy)');
    const t4 = C.correlate({ records: [{ id: 'z', kind: 'fetch', end: 100, start: 50, noBody: 'type' }], items: [{ id: '0:9', kind: 'text', origin: 'csr-added', value: 'Coś zupełnie innego tutaj' }], info: { '0:9': { first: 180 } } });
    assertEqual(t4.items[0].attribution && t4.items[0].attribution.method + '/' + t4.items[0].attribution.confidence, 'T4-time/low', 'T4: jedyne żądanie ≤ 300 ms przed elementem → „niska”, zbieżność czasowa');
    const t2conflict = C.correlate({ records: [{ id: 'a', kind: 'xhr', body: '{"t":"Spinner ładowania danych"}', start: 1, end: 5, headersAt: 4 }, { id: 'b', kind: 'xhr', body: '{"t":"Nagłówek kategorii z innego żądania"}', start: 1, end: 5, headersAt: 4 }], items: [{ id: '0:7', kind: 'heading', origin: 'csr-added', value: 'Nagłówek kategorii z innego żądania' }], info: { '0:7': { first: 10, t2: ['a'] } } });
    const a7 = t2conflict.items[0].attribution;
    assertTrue(a7.requestId === 'b' && a7.confidence === 'medium' && a7.conflicts.some((x) => x.method === 'T2-sync'), 'T2 nie nadpisuje sprzecznej treści: T1 wygrywa z obniżoną pewnością i konfliktem (review DeepSeek)');

    suite('NetRecords — redakcja, rekonstrukcja, budżet session');
    assertEqual(NR.redactUrl('https://a.pl/api?id=5&access_token=abc&key=k1'), 'https://a.pl/api?id=5&access_token=[redacted]&key=[redacted]', 'parametry-sekrety w URL zredagowane');
    assertDeepEqual(NR.redactHeaders({ authorization: 'Bearer x', 'content-type': 'json', cookie: 'a=1' }), { authorization: '[redacted]', 'content-type': 'json', cookie: '[redacted]' }, 'nagłówki Authorization/Cookie zredagowane');
    assertDeepEqual(NR.redactHeaders({ 'x-goog-api-key': 'k', apikey: 'k', 'x-signature': 's', 'x-content-type-options': 'nosniff' }), { 'x-goog-api-key': '[redacted]', apikey: '[redacted]', 'x-signature': '[redacted]', 'x-content-type-options': 'nosniff' }, 'nagłówki z kluczem API / podpisem zredagowane (v1.0.0)');
    const cands = NR.reconstructCandidates([
      { id: '1', kind: 'fetch', method: 'GET', url: 'https://a.pl/api/x' },
      { id: '2', kind: 'fetch', method: 'POST', url: 'https://a.pl/api/y' },
      { id: '3', kind: 'xhr', method: null, url: 'https://www.google-analytics.com/g/collect?v=2' },
      { id: '4', kind: 'script', url: 'https://a.pl/bundle.js', dynamic: false },
      { id: '5', kind: 'script', url: 'https://a.pl/api/jsonp?cb=f', dynamic: true },
      { id: '6', kind: 'fetch', method: 'GET', url: 'https://b.pl/api/z' },
      { id: '7', kind: 'fetch', method: 'GET', url: 'https://a.pl/api/w', body: '{}' },
      { id: '8', kind: 'ws', url: 'wss://a.pl/ws' },
    ], 'https://a.pl');
    assertDeepEqual(cands.map((c) => c.id + (c.sameOrigin ? '' : '*')), ['1', '5', '6*'], 'rekonstrukcja: tylko GET, bez trackerów, bundli wczytanych przez parser, WS i rekordów z ciałem; inna domena oznaczona');
    const big = NR.forStorage([{ id: 'a', url: 'https://a.pl/?token=x', body: 'x'.repeat(5000), headers: {} }, { id: 'b', url: 'https://a.pl/b', body: 'y'.repeat(100), headers: {} }], { budget: 2000 });
    assertTrue(!big.records[0].body && big.records[0].bodyDropped === 'budget' && big.records[1].body && /token=\[redacted\]/.test(big.records[0].url), 'storage.session: budżet (najpierw największe ciała) + redakcja URL');
    const nob = NR.forStorage([{ id: 'a', url: 'https://a.pl/', body: 'tajne', headers: {}, messages: [{ t: 1, data: 'x', size: 1 }] }], { bodies: false });
    assertTrue(!nob.records[0].body && !nob.records[0].messages[0].data && nob.records[0].bodyDropped, 'wyłączony zapis ciał → w session bez ciał i wiadomości');

    suite('Hooki MAIN + MutationObserver (prawdziwe skrypty strony, jsdom)');
    {
      const r = await record(base, 'xhr-innerhtml');
      const w = r.w;
      assertTrue(r.done, 'fixture wyrenderował się z hookami');
      assertEqual(w.document.documentElement.getAttribute('data-ionseo-net'), null, 'token usunięty z <html> przez MAIN (strona go nie widzi)');
      assertEqual(w.IonSEO, undefined, 'strona nie widzi window.IonSEO (świat ISOLATED)');
      assertTrue(r.hookedFetch.wrapped && r.hookedFetch.toStringNative && r.hookedFetch.name === r.origFetch.name, 'w trakcie nagrania fetch jest owinięty, a name i fetch.toString() są jak u oryginału (Function.prototype.toString celowo nietknięty)');
      const xr = r.snapshot.records.find((x) => x.kind === 'xhr');
      assertTrue(xr && xr.url === `${base}/api/promocje` && xr.status === 200 && /Promocje zimowe/.test(xr.body) && xr.end >= xr.start, 'XHR: metoda, URL, status, ciało, czasy');
      assertTrue(r.snapshot.status.mainReady && r.snapshot.status.mainHooks.includes('fetch') && r.snapshot.status.mainHooks.includes('xhr'), 'MAIN zgłosił gotowość i listę hooków');
      const XP = w.XMLHttpRequest.prototype;
      assertTrue(!Object.prototype.hasOwnProperty.call(XP, 'addEventListener') && w.fetch === r.origFetch, 'po „stop”: oryginalne fetch i XHR.addEventListener przywrócone');
      assertTrue(!/ionseo/i.test(Object.keys(w).join(',')), 'po „stop”: brak śladów w globalnych strony');
    }
    {
      // Wyłącznik „bez hooków sieci”: tylko MutationObserver, brak wrapperów.
      const r = await record(base, 'fetch-messagechannel', { hooks: false });
      assertTrue(r.done && r.snapshot.records.length === 0 && !r.snapshot.status.mainReady, '„bez hooków sieci”: strona działa, zero żądań z hooka, MAIN nieobecny');
      assertTrue(r.snapshot.status.mutations > 0, '„bez hooków sieci”: MutationObserver nadal zbiera czas pojawienia się');
    }
    {
      const r = await record(base, 'graphql');
      const g = r.snapshot.records.find((x) => /graphql/.test(x.url));
      assertTrue(g && g.method === 'POST' && g.gql && g.gql.op === 'Produkt' && !/variables|"77"/.test(JSON.stringify(g.gql)), 'GraphQL: operationName i początek zapytania, bez zmiennych');
      assertEqual(g.headers.authorization, '[redacted]', 'nagłówek Authorization zredagowany już w hooku');
      assertEqual(g.headers['content-type'], 'application/json', 'zwykłe nagłówki zostają');
    }
    {
      const r = await record(base, 'ws-list');
      const ws = r.snapshot.records.find((x) => x.kind === 'ws');
      assertTrue(ws && ws.messages && ws.messages.length === 3 && /Babią Górę/.test(ws.messages[0].data), 'WebSocket: wiadomości z czasem (≤ 200, ≤ 64 KB)');
    }
    {
      // Podrobione zdarzenie bez tokenu i z tokenem, ale złym kształtem.
      const r = await record(base, 'prefetch-unused');
      const before = r.snapshot.records.length;
      r.w.document.dispatchEvent(new r.w.CustomEvent('ionseo-net-' + '0'.repeat(32), { detail: JSON.stringify({ e: 'req', id: 'n99', kind: 'fetch', url: 'https://zlo.pl/', t: 1 }) }));
      assertEqual(r.NetRec.snapshot().records.length, before, 'zdarzenie z innym tokenem jest ignorowane');
      const tok = r.NetRec.state.token;
      r.NetRec.state.mode = 'record';
      r.w.document.dispatchEvent(new r.w.CustomEvent('ionseo-net-' + tok, { detail: JSON.stringify({ e: 'req', id: '<img>', kind: 'evil', url: 'x', t: 1 }) }));
      assertEqual(r.NetRec.snapshot().records.length, before, 'zły kształt (id, rodzaj) odrzucony — dane z MAIN niezaufane');
    }

    suite('Korelacja na fixture\'ach AJAX (kryterium ≥ 90% CSR z właściwym żądaniem ≥ „średnia”)');
    for (const [name, exp] of Object.entries(EXPECTED)) {
      if (name.startsWith('_')) continue;
      const a = await analyzeFixture(panel, base, name, { reconstruct: !!exp.reconstruct });
      assertTrue(a.rec.done, `${name}: fixture wyrenderował się`);
      const wanted = exp.requests || [exp.request];
      const rows = a.corr.items.filter((x) => x.origin === 'csr-added' || x.origin === 'ssr-modified');
      let ok = 0;
      let n = 0;
      for (const row of rows) {
        const att = row.attribution;
        const reqPath = att ? pathOf(a.byId.get(att.requestId).url) : null;
        const label = `${row.kind}:${String(row.value || '').slice(0, 40)}`;
        if ((exp.exempt || []).some((t) => String(row.value || '').includes(t))) {
          assertTrue(!att || att.confidence === 'low', `${name}: napis wspólny „${String(row.value).slice(0, 30)}” → co najwyżej „niska”`);
          continue;
        }
        n++;
        const good = att && wanted.includes(reqPath) && RANK[att.confidence] >= RANK[exp.min] && (!exp.method || att.method === exp.method);
        if (good) ok++;
        else misses.push(`${name} ${label} → ${att ? `${reqPath} ${att.method}/${att.confidence}` : 'brak'}`);
      }
      eligible += n;
      correct += ok;
      assertTrue(n > 0 && ok / n >= 0.9, `${name}: ${ok}/${n} elementów CSR z właściwym żądaniem (${wanted.join(', ')}) ≥ ${exp.min}${exp.method ? `, ${exp.method}` : ''}`);
      for (const bad of exp.never || []) {
        const ids = Object.entries(a.corr.byRequest).filter(([rid]) => pathOf(a.byId.get(rid).url) === bad).flatMap(([, v]) => v);
        assertEqual(ids.length, 0, `${name}: żądanie ${bad} (nieużyty prefetch) bez atrybucji`);
      }
      for (const t of exp.ssr || []) {
        const it = a.corr.items.find((x) => String(x.value || '').includes(t));
        assertTrue(it && it.origin === 'ssr' && !it.attribution, `${name}: „${t}” pozostaje SSR (hydratacja / lista z HTML) bez atrybucji`);
      }
      if (exp.reconstruct) assertTrue(a.reconstructedUrls.includes(exp.request), `${name}: rekonstrukcja ciała GET (F-NET-05) — ${exp.request}`);
      if (exp.graphqlOp) assertTrue(a.records.some((r) => r.gql && r.gql.op === exp.graphqlOp), `${name}: operacja GraphQL ${exp.graphqlOp} w rejestrze`);
      if (exp.scripts) {
        const j = a.corr.items.find((x) => x.kind === 'jsonld');
        assertTrue(j && j.scripts.some((u) => pathOf(u) === exp.scripts.jsonld), `${name}: JSON-LD wstawiony przez skrypt ${exp.scripts.jsonld} (stos z domHook, F-NET-06 / F-SCH-03)`);
      }
      const timeline = a.corr.items.filter((x) => typeof x.first === 'number');
      assertTrue(timeline.length >= rows.length * 0.9, `${name}: czas pojawienia się (oś czasu F-SSR-05) dla ${timeline.length} elementów`);
      a.rec.dom.window.close();
    }
    if (misses.length) console.log('    nietrafione:\n      ' + misses.join('\n      '));

    // v1.4.0 — eksperyment T3 (D-144): kontekst asynchroniczny tylko podnosi T1.
    suite('Mapa AJAX — T3: kontekst asynchroniczny (eksperyment, domyślnie wyłączony)');
    {
      const off = await analyzeFixture(panel, base, 'async-context');
      const offInfo = Object.values(off.rec.NetRec.elementInfo(off.ssr.items.filter((x) => x.id).map((x) => x.id)));
      assertTrue(offInfo.every((i) => !i.t3.length) && !off.corr.stats.t3Raised, 'bez ustawienia: brak danych T3 i podniesień');
      assertTrue(off.rec.NetRec.status().t3 === null, 'status: T3 wyłączone');
      off.rec.dom.window.close();
      const on = await analyzeFixture(panel, base, 'async-context', { t3: true });
      const st = on.rec.NetRec.status();
      assertTrue(Array.isArray(st.t3) && st.t3.includes('setTimeout') && st.t3.includes('requestAnimationFrame'), `MAIN owinął API odroczone: ${(st.t3 || []).join(', ')}`);
      const rows = on.corr.items.filter((x) => x.origin === 'csr-added' && x.elementId);
      const pathFor = (rid) => pathOf(on.byId.get(rid).url);
      const info = on.rec.NetRec.elementInfo(rows.map((x) => x.elementId));
      const withT3 = rows.filter((x) => info[x.elementId] && info[x.elementId].t3.length === 1);
      assertTrue(withT3.length >= 2, `elementy z kontekstem T3 (setTimeout → rAF): ${withT3.length}`);
      assertTrue(withT3.every((x) => info[x.elementId].t2.length === 0), 'mutacje poza handlerem — T2 ich nie widzi');
      const raised = rows.filter((x) => x.attribution && x.attribution.evidence && x.attribution.evidence.t3Raised);
      assertTrue(on.corr.stats.t3Raised >= 1 && raised.length === on.corr.stats.t3Raised, `T3 podniosło ${on.corr.stats.t3Raised} przypisań T1`);
      assertTrue(raised.every((x) => x.attribution.method === 'T1-content' && pathFor(x.attribution.requestId) === pathFor(info[x.elementId].t3[0])), 'podniesione tylko przypisania T1 zgodne z kontekstem T3 (metoda zostaje T1)');
      const names = rows.filter((x) => /Latarka|Kuchenka/.test(String(x.value)));
      assertTrue(names.length === 2 && names.every((x) => x.attribution && /\/api\/wspolne\/[ab]$/.test(pathFor(x.attribution.requestId))), 'nazwy produktów przypisane do właściwych żądań');
      const noT1 = on.corr.items.filter((x) => !x.attribution && x.elementId && info[x.elementId] && info[x.elementId].t3.length);
      assertTrue(noT1.every((x) => !x.attribution), 'T3 bez T1 nie tworzy przypisania');
      on.rec.NetRec.stop();
      let fired = false;
      on.rec.w.setTimeout(() => (fired = true), 0);
      await sleep(20);
      assertTrue(fired, 'po „stop” setTimeout strony działa normalnie');
      on.rec.dom.window.close();
    }
    assertTrue(eligible > 0 && correct / eligible >= 0.9, `RAZEM: ${correct}/${eligible} (${Math.round((100 * correct) / Math.max(1, eligible))}%) elementów CSR z właściwym żądaniem ≥ wymagana pewność (kryterium ≥ 90%)`);
  } finally {
    await srv.close();
  }
};
