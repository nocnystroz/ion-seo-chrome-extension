/*
 * v1.6.1 „Wiarygodny werdykt i prywatność” — testy regresji z raportu weryfikacji (WL / WU / WK).
 * Każdy blok odtwarza błąd z 1.6.0 (przed poprawką asercje padały), potem sprawdza kryterium akceptacji.
 *  WK-02 limit czasu i „Anuluj” żądań, WL-01 robots.txt „nieznany” ≠ „zablokowany”, WL-02 trasa SPA z innym statusem,
 *  WL-05 reguła noindex = werdykt, WL-07 parametry śledzące, WU-01 raport klienta, WL-03/04 baner i zgody,
 *  WK-01/06 redakcja HAR i e-mail, WK-03 limit storage, WK-04/05 żądania z „Markdown” i „bez JS”,
 *  WU-02/03/05/06/07/18, WL-08.
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertDeepEqual, assertTrue } = require('./helpers');
const { createFakeBrowser, waitFor, sleep, addWebApis } = require('./fakeBrowser');
const { bootPanel, resetListeners } = require('./popup.test.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function sandbox(files, url) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only', url: url || 'https://sklep.test/' });
  addWebApis(dom.window);
  for (const f of files) dom.window.eval(read(f));
  return dom.window;
}

function nodeLoad(files) {
  const self = {};
  for (const f of files) new Function('self', read(f))(self);
  return self;
}

const PAGE = '<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Buty do biegania — sklep</title><meta name="description" content="Buty do biegania — lekkie, amortyzowane, z darmową dostawą w 24 godziny i zwrotem do 30 dni od zakupu."></head><body><main><h1>Buty do biegania</h1><p>Opis.</p><a href="/a">A</a><a href="/b">B</a></main></body></html>';

// Wyjątek w jednym bloku (np. brak funkcji, której poprawka jeszcze nie istnieje) jest jedną porażką tego bloku —
// pozostałe bloki lecą dalej (ta sama zasada co w tests/run.js, WK-10).
async function guarded(title, fn) {
  suite(title);
  try {
    await fn();
  } catch (err) {
    assertTrue(false, 'blok przerwany wyjątkiem', String((err && err.stack) || err).split('\n').slice(0, 2).join(' | '));
  }
}

module.exports = async function run() {
  // ---------------- WK-02: HttpRead — limit czasu, anulowanie, kolejka ----------------
  await guarded('v1.6.1 WK-02 — fetchResource: limit czasu i sygnał anulowania (także gdy fetch ignoruje signal)', async () => {
    const w = sandbox(['shared/httpRead.js']);
    const H = w.IonSEO.HttpRead;
    assertDeepEqual([H.TIMEOUT_MS.default, H.TIMEOUT_MS.status], [20000, 10000], 'limity: 20 s dokument / robots / sitemap, 10 s statusy — w jednym miejscu');
    const hang = () => new Promise(() => {});
    const t0 = Date.now();
    const r = await H.fetchResource(hang, 'https://sklep.test/robots.txt', { timeoutMs: 120 });
    assertTrue(!r.ok && r.error === 'timeout' && Date.now() - t0 < 1500, `fetch bez odpowiedzi (i bez obsługi signal) → error:'timeout' po limicie (${Date.now() - t0} ms)`);
    const ctl = new w.AbortController();
    setTimeout(() => ctl.abort(), 60);
    const a = await H.fetchResource(hang, 'https://sklep.test/', { timeoutMs: 5000, signal: ctl.signal });
    assertTrue(!a.ok && a.error === 'aborted', 'zewnętrzne anulowanie → error:\'aborted\' (nie czeka na limit)');
    const pre = new w.AbortController();
    pre.abort();
    assertEqual((await H.fetchResource(hang, 'https://sklep.test/', { signal: pre.signal })).error, 'aborted', 'sygnał już anulowany → od razu aborted');
    const stuckBody = async () => ({ status: 200, headers: new w.Headers(), url: 'https://sklep.test/', body: { getReader: () => ({ read: () => new Promise(() => {}), cancel: async () => {} }) } });
    const b = await H.fetchResource(stuckBody, 'https://sklep.test/', { timeoutMs: 120 });
    assertTrue(!b.ok && b.error === 'timeout', 'limit obejmuje też odczyt ciała (połączenie przyjęte, ciało nie przychodzi)');
    const fine = await H.fetchResource(async () => ({ status: 200, headers: new w.Headers({ 'content-type': 'text/plain' }), url: 'https://sklep.test/', arrayBuffer: async () => new TextEncoder().encode('ok').buffer }), 'https://sklep.test/', { timeoutMs: 120 });
    assertTrue(fine.ok && fine.text === 'ok', 'szybka odpowiedź bez zmian');
    await sleep(200);
    assertTrue(fine.ok, 'timer limitu posprzątany po sukcesie');
  });

  await guarded('v1.6.1 WK-02 — Queue.cancel() kończy run() od razu, wynik wiszącego zadania jest pomijany', async () => {
    const w = sandbox(['shared/queue.js']);
    const results = [];
    const q = w.IonSEO.Queue.create(['a', 'b', 'c'], (it) => (it === 'b' ? new Promise((r) => setTimeout(() => r({ late: true }), 400)) : Promise.resolve({ ok: it })), { concurrency: 2, delayMs: 0, onResult: (it) => results.push(it) });
    const p = q.run();
    setTimeout(() => q.cancel(), 50);
    const t0 = Date.now();
    const out = await p;
    assertTrue(out.cancelled && Date.now() - t0 < 300, `run() po cancel() wraca od razu (${Date.now() - t0} ms), nie po 400 ms wiszącego zadania`);
    await sleep(450);
    assertTrue(!results.includes('b'), 'późny wynik zadania anulowanego nie trafia do onResult', results.join(','));
  });

  // ---------------- WL-01: robots.txt „nieznany” ----------------
  await guarded('v1.6.1 WL-01 — błąd pobrania robots.txt = „nieznany”, nie „zablokowany”', async () => {
    const w = sandbox(['shared/seo/robotsTxt.js']);
    const R = w.IonSEO.RobotsTxt;
    for (const error of ['network', 'timeout', 'aborted']) {
      const st = R.fromFetch({ ok: false, error, url: 'https://sklep.test/robots.txt' });
      const ev = R.evaluate(st, 'https://sklep.test/a', ['googlebot']);
      assertTrue(st.state === 'unknown' && ev.allowed === null && ev.reason === 'unknown', `błąd „${error}” → stan unknown, allowed:null`);
    }
    const s503 = R.fromFetch({ ok: true, status: 503, url: 'u', headers: {}, text: '' });
    assertTrue(s503.state === 'unreachable' && R.evaluate(s503, 'https://sklep.test/a', ['googlebot']).allowed === false, '503 nadal „nieosiągalny” (zakaz wszystkiego, RFC 9309)');
    assertEqual(R.fromFetch({ ok: true, status: 429, url: 'u', headers: {}, text: '' }).state, 'unreachable', '429 nadal „nieosiągalny”');
  });

  await guarded('v1.6.1 WL-01 — panel: robots.txt przekierowany na inną domenę i robots.txt bez odpowiedzi (werdykt wstępny, reguła „nie sprawdzono”)', async () => {
    for (const variant of ['xredirect', 'hang']) {
      const url = 'https://sklep.test/';
      const robots = variant === 'hang' ? { hang: true } : { redirect: 'https://cdn.obce.test/robots.txt' };
      const browser = createFakeBrowser({ pages: { [url]: PAGE, 'https://sklep.test/robots.txt': robots }, granted: ['https://sklep.test/*'] });
      await browser.openTab(url);
      const { doc, P, w } = await bootPanel(browser);
      assertTrue(await waitFor(() => P.state.analysis), `${variant}: analiza`);
      w.IonSEO.HttpRead.TIMEOUT_MS.default = 1000;
      const tab = [...browser.tabs.values()][0];
      tab.dom.window.IonSEO.HttpRead.TIMEOUT_MS.default = 1000;
      const t0 = Date.now();
      doc.getElementById('btn-overview-http').click();
      assertTrue(await waitFor(() => P.state.http), `${variant}: „Sprawdź HTTP” kończy się`);
      const http = P.state.http;
      const a = P.state.analysis;
      const g = a.indexing.bots.find((b) => b.bot.id === 'googlebot');
      assertTrue(http.robots.state === 'unknown', `${variant}: stan robots = unknown`, http.robots.state);
      assertTrue(g.verdict === 'indexable' && a.indexing.partial && !g.reasons.some((r) => r.id === 'idx-robots-unreachable' || r.code === 'idx-robots-unreachable'), `${variant}: werdykt „indeksowalna — wstępnie”, brak idx-robots-unreachable`);
      const rule = P.auditFor().results.find((r) => r.id === 'robots-allowed');
      assertEqual(rule && rule.status, 'na', `${variant}: reguła robots-allowed = na`);
      if (variant === 'hang') {
        const txt = doc.getElementById('ov-http-status').textContent;
        assertTrue(Date.now() - t0 < 4000 && /robots\.txt: brak odpowiedzi w 1 s/.test(txt), `${variant}: komunikat „robots.txt: brak odpowiedzi w N s” (${Date.now() - t0} ms)`, txt);
      }
      resetListeners(browser);
    }
  });

  // ---------------- WK-02: „Anuluj”, pasek w Przeglądzie, statusy linków ----------------
  await guarded('v1.6.1 WK-02 — „Sprawdź HTTP” z wiszącym robots.txt: pasek w Przeglądzie, „Anuluj” przywraca przycisk w ≤ 1 s', async () => {
    const url = 'https://sklep.test/';
    const browser = createFakeBrowser({ pages: { [url]: PAGE, 'https://sklep.test/robots.txt': { hang: true } }, granted: ['https://sklep.test/*'] });
    await browser.openTab(url);
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.LONG_OP_CANCEL_MS = 0;
    const btn = doc.getElementById('btn-overview-http');
    btn.click();
    assertTrue(await waitFor(() => P.state.httpRunning && doc.querySelector('#view-overview .ion-op .ion-op-cancel')), 'pasek z „Anuluj” stoi w widoku Przegląd (nie w ukrytym widoku HTTP)');
    assertTrue(btn.disabled, 'przycisk „Sprawdź HTTP” wyłączony w trakcie');
    await waitFor(() => browser.fetchHangs.length > 0);
    const t0 = Date.now();
    doc.querySelector('#view-overview .ion-op .ion-op-cancel').click();
    assertTrue(await waitFor(() => !btn.disabled && !P.state.httpRunning, 5000), 'po „Anuluj” przycisk znów aktywny');
    assertTrue(Date.now() - t0 <= 1000, `„Anuluj” przywraca przycisk w ≤ 1 s (${Date.now() - t0} ms)`);
    assertTrue(!doc.querySelector('#view-overview .ion-op') && doc.getElementById('ov-http-status').textContent.length > 0, 'pasek zdjęty, status pokazuje „anulowano”');
    resetListeners(browser);
  });

  await guarded('v1.6.1 WK-02 / WU-06 — statusy linków: limit czasu per adres, „Zatrzymaj” kończy od razu, przerysowanie w trakcie nie rzuca', async () => {
    const url = 'https://sklep.test/';
    const browser = createFakeBrowser({ pages: { [url]: PAGE, 'https://sklep.test/a': { hang: true }, 'https://sklep.test/b': '<p>b</p>' }, granted: ['https://sklep.test/*'] });
    await browser.openTab(url);
    const { doc, P, w } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    [...browser.tabs.values()][0].dom.window.IonSEO.HttpRead.TIMEOUT_MS.status = 700;
    P.switchView('links');
    doc.getElementById('btn-lst-run').click();
    assertTrue(await waitFor(() => P.linkStatusFor() && P.linkStatusFor().running && P.linkStatusFor().rows.length >= 1), 'sprawdzanie trwa, jeden adres gotowy, drugi wisi');
    let err = null;
    try {
      P.linkStatusView.render();
    } catch (e) {
      err = e;
    }
    assertTrue(!err, 'WU-06: przerysowanie Linków w trakcie sprawdzania nie rzuca wyjątku', err && err.message);
    assertTrue(await waitFor(() => P.linkStatusFor().summary, 6000), 'WK-02: sprawdzanie kończy się po limicie czasu adresu (≤ 11 s w produkcji)');
    const row = P.linkStatusFor().rows.find((r) => r.target.url.endsWith('/a'));
    assertTrue(row && row.result.error === 'timeout' && /limit czasu/.test(doc.getElementById('lst-table').textContent), 'wiersz „limit czasu”');
    // zatrzymanie przy wiszącym adresie
    const browser2 = createFakeBrowser({ pages: { [url]: PAGE, 'https://sklep.test/a': { hang: true }, 'https://sklep.test/b': { hang: true } }, granted: ['https://sklep.test/*'] });
    await browser2.openTab(url);
    const p2 = await bootPanel(browser2);
    assertTrue(await waitFor(() => p2.P.state.analysis), 'analiza (2)');
    p2.P.switchView('links');
    p2.doc.getElementById('btn-lst-run').click();
    assertTrue(await waitFor(() => browser2.fetchHangs.length >= 1), 'żądanie wisi');
    const t0 = Date.now();
    p2.doc.getElementById('btn-lst-stop').click();
    assertTrue(await waitFor(() => !p2.P.linkStatusFor().running), '„Zatrzymaj” kończy sprawdzanie');
    assertTrue(Date.now() - t0 < 1000 && p2.P.linkStatusFor().summary, `bez czekania na wiszące żądanie (${Date.now() - t0} ms), z podsumowaniem`);
    void w;
    resetListeners(browser);
    resetListeners(browser2);
  });

  // ---------------- pomocnik: panel + opcjonalne „Sprawdź HTTP” ----------------
  async function panelFor(url, pages, { http = true, settings } = {}) {
    const browser = createFakeBrowser({ pages, granted: [new URL(url).origin + '/*'] });
    if (settings) browser.local.data.ionseo_settings = settings;
    await browser.openTab(url);
    const ctx = await bootPanel(browser);
    await waitFor(() => ctx.P.state.analysis);
    if (http) {
      ctx.doc.getElementById('btn-overview-http').click();
      await waitFor(() => ctx.P.state.http);
    }
    const g = () => ctx.P.state.analysis.indexing.bots.find((b) => b.bot.id === 'googlebot');
    const rule = (id) => ctx.P.auditFor().results.find((r) => r.id === id);
    return Object.assign(ctx, { browser, g, rule, codes: () => g().reasons.map((r) => r.code) });
  }
  const navStub = (name, status) => (w) => {
    w.performance.getEntriesByType = (t) => (t === 'navigation' ? [{ name, responseStatus: status, type: 'navigate', loadEventEnd: 0, redirectCount: 0 }] : []);
  };

  // ---------------- WL-02 ----------------
  await guarded('v1.6.1 WL-02 — trasa SPA po pushState: liczy się status ponownego pobrania bieżącego adresu', async () => {
    const U = 'https://sklep.test/';
    const A = await panelFor(U, { [U]: { html: PAGE, setup: (w) => { navStub(U, 200)(w); w.history.pushState({}, '', '/duch'); } }, 'https://sklep.test/duch': { status: 404, html: '<h1>404</h1>' }, 'https://sklep.test/robots.txt': { body: 'User-agent: *\nAllow: /\n' } });
    const doc = A.P.state.http && A.P.state.http.doc;
    assertTrue(doc && doc.status === 404 && doc.nav && doc.nav.responseStatus === null && doc.nav.spaRoute === true, 'serwer: 404 dla trasy po pushState; status nawigacji pierwszego dokumentu (200) odrzucony (spaRoute)', JSON.stringify(doc && doc.nav));
    assertTrue(A.g().verdict === 'not-indexable' && A.g().status === 404, 'werdykt = nieindeksowalna, status 404 (nie „indeksowalna” + „404” naraz)', A.g().verdict + ' ' + A.g().status);
    assertTrue(!A.codes().includes('idx-status-mismatch') && A.codes().includes('idx-status'), 'bez fałszywego „status nawigacji ≠ ponowne pobranie”, z powodem idx-status');
    assertEqual(A.rule('http-status').status, 'fail', 'reguła http-status = fail (404)');
    resetListeners(A.browser);

    const B = await panelFor(U, { [U]: { html: PAGE, setup: (w) => { navStub(U, 404)(w); w.history.pushState({}, '', '/ok'); } }, 'https://sklep.test/ok': { status: 200, html: PAGE }, 'https://sklep.test/robots.txt': { body: 'User-agent: *\nAllow: /\n' } });
    assertTrue(B.g().verdict === 'indexable' && B.g().status === 200 && B.rule('http-status').status === 'pass', 'powłoka z 404 po pushState na poprawny adres (200) = indeksowalna, status 200');
    resetListeners(B.browser);
  });

  // ---------------- WL-05 ----------------
  await guarded('v1.6.1 WL-05 — reguła noindex = werdykt Indexability (noindex w surowym HTML usunięty przez JS)', async () => {
    const U = 'https://sklep.test/n';
    const raw = PAGE.replace('</head>', '<meta name="robots" content="noindex"></head>');
    const A = await panelFor(U, { [U]: { html: raw, setup: (w) => w.document.querySelector('meta[name=robots]').remove() }, 'https://sklep.test/robots.txt': { body: 'User-agent: *\nAllow: /\n' } });
    assertTrue(A.g().verdict === 'not-indexable' && A.codes().includes('idx-noindex-raw'), 'werdykt: nieindeksowalna (noindex w surowym HTML)');
    assertEqual(A.rule('noindex').status, 'fail', 'reguła noindex = fail (przed poprawką: pass, 95/100)');
    resetListeners(A.browser);

    // spójność: każdy powód blokujący Googlebota ma regułę audytu ≠ pass
    const scenarios = [
      ['404', 'https://sklep.test/s1', { 'https://sklep.test/s1': { status: 404, html: PAGE } }, ['http-status']],
      ['redirect', 'https://sklep.test/s2', { 'https://sklep.test/s2': { redirect: '/s2-nowy' }, 'https://sklep.test/s2-nowy': PAGE }, ['http-status']],
      ['robots', 'https://sklep.test/s3', { 'https://sklep.test/s3': PAGE, 'https://sklep.test/robots.txt': { body: 'User-agent: *\nDisallow: /s3\n' } }, ['robots-allowed']],
      ['unavailable_after', 'https://sklep.test/s4', { 'https://sklep.test/s4': PAGE.replace('</head>', '<meta name="robots" content="unavailable_after: 2020-01-01"></head>') }, ['noindex']],
      ['canonical', 'https://sklep.test/s5?page=2', { 'https://sklep.test/s5?page=2': PAGE.replace('</head>', '<link rel="canonical" href="https://sklep.test/s5"></head>') }, ['canonical-valid']],
    ];
    for (const [name, url, pages, rules] of scenarios) {
      const S = await panelFor(url, Object.assign({ 'https://sklep.test/robots.txt': { body: 'User-agent: *\nAllow: /\n' } }, pages));
      const blockers = S.g().reasons.filter((r) => r.blocking);
      assertTrue(blockers.length > 0 && S.g().verdict !== 'indexable', `${name}: Googlebot ma powód blokujący`, S.g().verdict);
      assertTrue(rules.some((id) => S.rule(id).status !== 'pass' && S.rule(id).status !== 'na'), `${name}: istnieje reguła audytu ≠ pass (${rules.join(', ')})`);
      resetListeners(S.browser);
    }
  });

  // ---------------- WL-07 ----------------
  await guarded('v1.6.1 WL-07 — adres z parametrami śledzącymi i canonical bez nich = poprawnie', async () => {
    const robots = { body: 'User-agent: *\nAllow: /\n' };
    const withCanon = (href) => PAGE.replace('</head>', `<link rel="canonical" href="${href}"></head>`);
    const U = 'https://sklep.test/utm?utm_source=news&utm_medium=mail&gclid=abc&srsltid=xyz';
    const A = await panelFor(U, { [U]: withCanon('https://sklep.test/utm'), 'https://sklep.test/robots.txt': robots });
    assertEqual(A.P.state.analysis.meta.canonical.status, 'self', 'canonical (meta) = self mimo parametrów śledzących');
    assertEqual(A.P.state.analysis.canonical.status, 'self', 'canonical (spójność) = self');
    assertTrue(A.g().verdict === 'indexable' && !A.codes().includes('idx-canonicalised'), 'strona z utm_* / gclid / srsltid = indeksowalna, bez idx-canonicalised');
    assertEqual(A.rule('canonical-valid').status, 'pass', 'reguła canonical-valid = pass');
    assertTrue(A.P.state.analysis.meta.findings.some((f) => f.id === 'canonical-tracking' && f.severity === 'info') && !A.P.state.analysis.meta.findings.some((f) => f.id === 'canonical-other'), 'wpis informacyjny o parametrach śledzących, bez „canonical-other”');
    resetListeners(A.browser);
    const U2 = 'https://sklep.test/lista?page=2';
    const B = await panelFor(U2, { [U2]: withCanon('https://sklep.test/lista'), 'https://sklep.test/robots.txt': robots });
    assertTrue(B.P.state.analysis.meta.canonical.status === 'other' && B.g().verdict === 'not-indexable' && B.codes().includes('idx-canonicalised'), '?page=2 z canonical na stronę 1 nadal „inny adres” / nieindeksowalna');
    resetListeners(B.browser);
    const L = sandbox(['shared/seo/links.js']).IonSEO.Links;
    assertTrue(L.TRACKING_PARAMS.test('srsltid') && L.sameIgnoringTracking('https://a.pl/x?utm_source=1&b=2', 'https://a.pl/x?b=2') && !L.sameIgnoringTracking('https://a.pl/x?page=2', 'https://a.pl/x'), 'Links.TRACKING_PARAMS zna srsltid; sameIgnoringTracking odróżnia ?page=2');
  });

  // ---------------- WU-01 ----------------
  await guarded('v1.6.1 WU-01 — raport: powód braku indeksacji w ramce pod nagłówkiem i w „Priorytet wysoki” (oba szablony)', async () => {
    const robots = { body: 'User-agent: *\nAllow: /\n' };
    const U = 'https://sklep.test/produkt?page=2';
    const page = PAGE.replace('</head>', '<link rel="canonical" href="https://sklep.test/produkt"></head>');
    const A = await panelFor(U, { [U]: page, 'https://sklep.test/robots.txt': robots }, { http: false });
    for (const tpl of ['client', 'dev']) {
      const d = A.P.reportData({ template: tpl });
      assertTrue(/^Google nie zaindeksuje tej strony: .*adres/.test(d.indexBlock) && d.indexBlock.includes('https://sklep.test/produkt'), `${tpl}: ramka „Google nie zaindeksuje tej strony: …” z powodem`, d.indexBlock);
      const high = d.recommendations.find((g) => g.key === 'high');
      const item = high && high.items.find((i) => i.id === 'canonical-valid');
      assertTrue(!!item, `${tpl}: reguła canonical-valid w „Priorytet wysoki”`);
      assertTrue(item && /zaindeksuje tamten adres zamiast tego/.test(item.why) && /ustaw canonical na jej własny adres/.test(item.fix), `${tpl}: własne „dlaczego” i „co zrobić” dla canonical na inny adres`);
      const html = A.w.IonSEO.ReportHtml.standalone(d);
      assertTrue(html.indexOf('index-block') > 0 && /Google nie zaindeksuje tej strony/.test(html), `${tpl}: ramka w HTML raportu`);
      assertTrue(A.w.IonSEO.ReportHtml.markdown(d).split('\n').findIndex((l) => l.includes('Google nie zaindeksuje')) < A.w.IonSEO.ReportHtml.markdown(d).split('\n').findIndex((l) => /Wynik|Score/.test(l)), `${tpl}: w Markdown ramka przed wynikiem`);
    }
    const idx = A.w.IonSEO.ReportHtml.standalone(A.P.reportData({ template: 'client' }));
    assertTrue(idx.indexOf('Google nie zaindeksuje tej strony') < idx.indexOf('/100'), 'klient: powód jest przed wynikiem „xx/100” (pierwszy ekran)');
    resetListeners(A.browser);
    // strona 404
    const N = await panelFor('https://sklep.test/brak', { 'https://sklep.test/brak': { status: 404, html: PAGE }, 'https://sklep.test/robots.txt': robots });
    const dn = N.P.reportData({ template: 'client' });
    assertTrue(/404/.test(dn.indexBlock), 'strona 404: ramka z powodem (status 404)', dn.indexBlock);
    resetListeners(N.browser);
    // po WL-07: strona z samym utm_* nie dostaje ramki
    const U3 = 'https://sklep.test/utm2?utm_source=x';
    const C = await panelFor(U3, { [U3]: PAGE.replace('</head>', '<link rel="canonical" href="https://sklep.test/utm2"></head>'), 'https://sklep.test/robots.txt': robots }, { http: false });
    assertEqual(C.P.reportData({ template: 'client' }).indexBlock, '', 'strona z samym utm_* — bez ramki');
    resetListeners(C.browser);
  });

  // ---------------- WL-03: etykiety przycisków banera ----------------
  const { loadContentScripts, CONTENT_FILES } = require('./helpers');
  const PRIV = ['shared/seo/thirdParty.js', 'shared/seo/cmp.js', 'shared/seo/trackers.js', 'shared/seo/banner.js', 'shared/seo/netRecords.js', 'shared/seo/privacy.js'];
  const CHROME = { runtime: { getManifest: () => ({ version: '1.6.1' }), sendMessage: () => {}, onMessage: { addListener: () => {} } } };
  const rect = (el, w, h, top = 600) => { el.getBoundingClientRect = () => ({ width: w, height: h, top, left: 0, right: w, bottom: top + h, x: 0, y: top }); };
  function scanBannerHtml(html) {
    const { window: w } = loadContentScripts(`<div id="cookie-banner" class="cookie-banner">${html}</div>`, CONTENT_FILES, 'https://sklep.test/', CHROME);
    for (const f of PRIV.concat(['content/privacyScan.js'])) w.eval(read(f));
    rect(w.document.getElementById('cookie-banner'), 1280, 160);
    for (const b of w.document.querySelectorAll('button')) rect(b, 200, 44);
    const scan = w.IonSEO.PrivacyScan.scan();
    const bn = w.IonSEO.Banner.assess({ banner: scan.banner, reopen: scan.reopen, hasCmp: true, needConsent: 0 });
    return { w, scan, items: Object.fromEntries(bn.items.map((x) => [x.id, x])) };
  }

  await guarded('v1.6.1 WL-03 — etykiety odmowy i akceptacji (PL / EN / DE), tabela ≥ 40 etykiet', async () => {
    const B = sandbox(['shared/seo/cmp.js']).IonSEO.Cmp.BTN;
    const kind = (t) => (B.reject.test(t) ? 'reject' : B.accept.test(t) ? 'accept' : B.settings.test(t) ? 'settings' : null);
    const table = [
      ['Odmowa', 'reject'], ['Odmów', 'reject'], ['Odmów wszystkich', 'reject'], ['Nie wyrażam zgody', 'reject'], ['Kontynuuj bez akceptacji', 'reject'], ['Akceptuj tylko niezbędne', 'reject'], ['Zaakceptuj tylko niezbędne', 'reject'],
      ['Odrzuć opcjonalne', 'reject'], ['Odrzuć wszystkie', 'reject'], ['Odrzuć', 'reject'], ['Reject non-essential', 'reject'], ['Reject all', 'reject'], ['Reject optional cookies', 'reject'], ['No, thanks', 'reject'], ['No thanks', 'reject'], ['Decline', 'reject'],
      ['Only necessary', 'reject'], ['Continue without accepting', 'reject'], ['Alle ablehnen', 'reject'], ['Nur notwendige', 'reject'], ['Nein danke', 'reject'], ['Tylko niezbędne', 'reject'], ['Zezwól tylko na niezbędne', 'reject'],
      ['Akceptuj', 'accept'], ['Rozumiem', 'accept'], ['Zgoda', 'accept'], ['Zgadzam się', 'accept'], ['Zaakceptuj wszystkie pliki cookie', 'accept'], ['Akceptuj wszystkie', 'accept'], ['Zezwól na wszystkie', 'accept'], ['I accept', 'accept'], ['Accept all cookies', 'accept'],
      ['Accept all', 'accept'], ['Allow all', 'accept'], ['I agree', 'accept'], ['OK', 'accept'], ['Got it', 'accept'], ['Alle akzeptieren', 'accept'], ['Einverstanden', 'accept'],
      ['Ustawienia', 'settings'], ['Zobacz preferencje', 'settings'], ['Zezwól na wybór', 'settings'], ['Manage preferences', 'settings'],
      ['Polityka prywatności', null], ['Dowiedz się więcej', null], ['Zamknij', null],
    ];
    const bad = table.filter(([t, k]) => kind(t) !== k).map(([t, k]) => `${t}→${kind(t)} (oczekiwano ${k})`);
    assertTrue(table.length >= 40 && bad.length === 0, `${table.length} etykiet sklasyfikowanych zgodnie z oczekiwaniem`, bad.join('; '));
  });

  await guarded('v1.6.1 WL-03 — baner z „Odmowa” / „Odmów” ma przycisk odrzucenia; baner z samym „Akceptuj” nadal ryzyko; nieznana etykieta = wskazówka', async () => {
    const a = scanBannerHtml('Ta strona używa ciasteczek. <button>Odmowa</button><button>Zezwól na wybór</button><button>Zezwól na wszystkie</button>');
    assertTrue(a.items['bnr-reject'] && a.items['bnr-reject'].level === 'fact' && !a.items['bnr-no-reject'], 'Cookie Banner: „Odmowa / Zezwól na wybór / Zezwól na wszystkie” → fakt bnr-reject');
    const b = scanBannerHtml('Ta strona używa ciasteczek. <button>Akceptuj</button><button>Odmów</button><button>Zobacz preferencje</button>');
    assertTrue(b.items['bnr-reject'] && !b.items['bnr-no-reject'], 'Complianz: „Akceptuj / Odmów / Zobacz preferencje” → fakt bnr-reject');
    const c = scanBannerHtml('Ta strona używa ciasteczek. <button>Akceptuj</button><button>Zobacz preferencje</button>');
    assertTrue(c.items['bnr-no-reject'] && c.items['bnr-no-reject'].level === 'risk', 'sam „Akceptuj” (+ ustawienia) nadal ryzyko');
    const d = scanBannerHtml('Ta strona używa ciasteczek. <button>Akceptuj</button><button>Wyłącznie dla działania serwisu</button>');
    assertTrue(d.items['bnr-no-reject'] && d.items['bnr-no-reject'].level === 'hint' && d.items['bnr-no-reject'].msgKey === 'bnrRejectUnsure' && d.items['bnr-no-reject'].params[0].includes('Wyłącznie dla działania serwisu'), 'przycisk niesklasyfikowany → „sprawdź ręcznie” (hint) z listą etykiet', JSON.stringify(d.items['bnr-no-reject']));
    const e = scanBannerHtml('Ta strona używa ciasteczek. <button>Akceptuj</button><button>Polityka prywatności</button>');
    assertTrue(e.items['bnr-no-reject'] && e.items['bnr-no-reject'].level === 'risk', 'przycisk polityki prywatności nie jest „nierozpoznanym przyciskiem odrzucenia”');
  });

  // ---------------- WL-04: zgoda z wcześniejszej wizyty ----------------
  await guarded('v1.6.1 WL-04 — „usługi przed zgodą”: decyzja zapisana wcześniej (ciasteczka i klucze Web Storage) → wskazówka, nie ryzyko', async () => {
    const RES = [
      { name: 'https://www.google-analytics.com/g/collect?v=2', startTime: 400, initiatorType: 'beacon' },
      { name: 'https://connect.facebook.net/en_US/fbevents.js', startTime: 500, initiatorType: 'script' },
    ];
    const FIX = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', 'privacy', `${n}.html`), 'utf8');
    const perf = (w) => {
      w.PerformanceObserver = { supportedEntryTypes: ['resource', 'navigation', 'first-input'] };
      w.performance.getEntriesByType = (t) => (t === 'resource' ? RES : t === 'first-input' ? [] : t === 'navigation' ? [{ type: 'navigate' }] : []);
    };
    const run = (fixture, setup, extra) => {
      const { window: w } = loadContentScripts(FIX(fixture), CONTENT_FILES, 'https://sklep.test/', CHROME);
      for (const f of PRIV.concat(['content/privacyScan.js'])) w.eval(read(f));
      perf(w);
      if (setup) setup(w);
      const scan = w.IonSEO.PrivacyScan.scan();
      return w.IonSEO.Privacy.analyze(Object.assign({ scan, probe: { globals: [], tcf: false, dataLayer: { length: 0, consent: [] } } }, extra || {}));
    };
    const visible = (w) => { const el = w.document.querySelector('#CybotCookiebotDialog, .cky-consent-container, #onetrust-banner-sdk, .cmplz-cookiebanner, #didomi-host'); if (el) rect(el, 600, 200, 400); };
    const risk = (r) => r.items.find((x) => x.id === 'trk-before-consent');
    const stored = (r) => r.items.find((x) => x.id === 'trk-timing-stored');
    const cases = [
      ['cookie_notice_accepted (CookieYes)', 'cookieyes', (w) => { visible(w); w.document.cookie = 'cookie_notice_accepted=true; path=/'; }],
      ['FCCDCF (Funding Choices)', 'cookiebot', (w) => { visible(w); w.document.cookie = 'FCCDCF=x; path=/'; }],
      ['klucz Web Storage uc_user_interaction (Usercentrics, pusty host shadow)', 'usercentrics', (w) => { w.document.getElementById('usercentrics-root').attachShadow({ mode: 'open' }); w.localStorage.setItem('uc_user_interaction', 'true'); }],
      ['pusty host shadow bez żadnego klucza (baner niewidoczny)', 'usercentrics', (w) => { w.document.getElementById('usercentrics-root').attachShadow({ mode: 'open' }); }],
    ];
    for (const [name, fixture, setup] of cases) {
      const r = run(fixture, setup);
      assertTrue(!risk(r) && stored(r) && stored(r).level === 'hint', `${name} → hint:trk-timing-stored, bez ryzyka`, JSON.stringify(r.items.filter((x) => x.area === 'trackers').map((x) => x.id + ':' + x.level)));
    }
    const k = run('usercentrics', (w) => { w.document.getElementById('usercentrics-root').attachShadow({ mode: 'open' }); w.localStorage.setItem('uc_user_interaction', 'sekret-wartosc'); });
    assertTrue(!JSON.stringify(k.beforeConsent).includes('sekret-wartosc') && k.beforeConsent.decisionCookies.includes('uc_user_interaction'), 'tylko NAZWA klucza Web Storage, bez wartości');
    // widoczny baner bez decyzji — nadal ryzyko; tryb czysty — nadal ryzyko
    const vis = run('cookiebot', (w) => visible(w));
    assertTrue(risk(vis) && risk(vis).level === 'risk', 'widoczny baner bez decyzji → nadal ryzyko');
    const fresh = run('cookiebot', (w) => { visible(w); w.document.cookie = 'CookieConsent=1; path=/'; }, { fresh: true });
    assertTrue(risk(fresh) && fresh.beforeConsent.status === 'fresh', 'tryb czysty (test zgód) → nadal ryzyko mimo ciasteczka decyzji');
    // shadow z widocznym potomkiem = widoczny
    const shadowVisible = run('usercentrics', (w) => {
      const root = w.document.getElementById('usercentrics-root');
      const sh = root.attachShadow({ mode: 'open' });
      sh.innerHTML = '<div role="dialog"><p>Wir verwenden Cookies.</p><button>Accept All</button></div>';
      rect(root, 600, 200, 400);
      rect(sh.querySelector('div'), 600, 200, 400);
    });
    assertTrue(risk(shadowVisible), 'shadow host z widocznym potomkiem = widoczny baner → ryzyko bez zmian');
  });

  // ---------------- WK-01: redakcja HAR ----------------
  await guarded('v1.6.1 WK-01 — redakcja HAR: adresy (fragment OAuth, client_secret, ;jsessionid…), nagłówki po nazwie i po wartości, tytuł strony', async () => {
    const w = sandbox(['shared/seo/netRecords.js', 'shared/seo/har.js']);
    const H = w.IonSEO.Har;
    const urls = [
      'https://a.pl/cb#access_token=SEKRET1&token_type=bearer', 'https://a.pl/x?code=SEKRET2&state=SEKRET2b', 'https://a.pl/x?auth=SEKRET3', 'https://a.pl/x?sig=SEKRET4', 'https://a.pl/x?Signature=SEKRET5&X-Amz-Credential=SEKRET6',
      'https://a.pl/x?apikey=SEKRET7&API_KEY=SEKRET8&key=SEKRET9', 'https://a.pl/x?password=SEKRET10&pwd=SEKRET11&pass=SEKRET12', 'https://a.pl/x?sid=SEKRET13&PHPSESSID=SEKRET14&jsessionid=SEKRET15',
      'https://a.pl/x;jsessionid=SEKRET16?a=1', 'https://a.pl/reset/SEKRET17abcdef0123456789abcdef0123456789', 'https://a.pl/x?hash=SEKRET18&nonce=SEKRET19&otp=SEKRET20', 'https://a.pl/x?bearer=SEKRET23&client_secret=SEKRET24&refresh=SEKRET25&id_token=SEKRET26&session_id=SEKRET27',
    ];
    const leaks = urls.map((u) => H.redactUrl(u, { urls: 0 })).filter((o) => /SEKRET/.test(o));
    assertDeepEqual(leaks, [], 'żaden adres nie zachowuje sekretu (skrypt kontrolny z przeglądu: zero „LEAK”)');
    assertEqual(H.redactUrl('https://a.pl/produkty?page=2&sort=cena#opis'), 'https://a.pl/produkty?page=2&sort=cena#opis', 'zwykły adres bez zmian (fragment bez „=” zostaje)');
    assertEqual(H.redactUrl('https://a.pl/x?a=1').includes('a=1'), true, 'nieszkodliwe parametry zostają');

    const names = ['X-Authorization', 'X-Auth', 'X-JWT', 'X-WP-Nonce', 'X-CSRF', 'X-Credential', 'X-Access-Key', 'Ocp-Apim-Subscription-Key', 'x-functions-key', 'X-Sentry-Auth', 'Authentication', 'X-Forwarded-For', 'X-Real-IP'];
    const harmless = ['Sec-WebSocket-Key', 'X-Requested-With', 'If-None-Match', 'x-id', 'Accept'];
    const mk = (extra) => ({ log: { entries: [{ request: { url: 'https://a.pl/?ok=1', headers: names.concat(harmless).map((n) => ({ name: n, value: 'SEKRET' })).concat(extra), cookies: [], queryString: [] }, response: { headers: [{ name: 'Location', value: 'https://a.pl/cb#access_token=SEKRETLOC' }], cookies: [], content: {}, redirectURL: '' } }], pages: [{ title: 'https://a.pl/?token=SEKRETPAGE', id: 'p' }, { title: 'Sklep — start', id: 'q' }] } });
    const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk';
    const out = H.redact(mk([{ name: 'X-Custom-One', value: 'Bearer abc.def.ghi' }, { name: 'X-Custom-Two', value: JWT }, { name: 'X-Custom-Three', value: 'Basic dXNlcjpwYXNz' }, { name: 'X-Mail', value: 'jan.kowalski@firma.pl' }]), { on: true }).har;
    const hd = Object.fromEntries(out.log.entries[0].request.headers.map((h) => [h.name, h.value]));
    assertDeepEqual(names.filter((n) => hd[n] !== '[redacted]'), [], 'wszystkie nagłówki wrażliwe po nazwie zredagowane');
    assertDeepEqual(['X-Custom-One', 'X-Custom-Two', 'X-Custom-Three', 'X-Mail'].filter((n) => hd[n] !== '[redacted]'), [], 'Bearer / Basic / JWT / e-mail zredagowane po WARTOŚCI, niezależnie od nazwy');
    assertDeepEqual(harmless.filter((n) => hd[n] !== 'SEKRET'), [], 'nieszkodliwe (Sec-WebSocket-Key, X-Requested-With, If-None-Match, x-id, Accept) zostają');
    assertTrue(!JSON.stringify(out).includes('SEKRETLOC') && !JSON.stringify(out).includes('SEKRETPAGE'), 'Location z fragmentem OAuth i tytuł strony będący adresem zredagowane');
    assertEqual(out.log.pages[1].title, 'Sklep — start', 'zwykły tytuł strony bez zmian');

    // jedna definicja wzorca: har.js i harCapture.js nie mają własnej kopii, netHook.js (świat MAIN) — kopia o równym źródle
    const src = read('shared/seo/netRecords.js');
    const lit = (text, name) => (new RegExp(`const ${name} = (/.*/[a-z]*);`).exec(text) || [])[1];
    assertTrue(!/const SENSITIVE(_HEADER)? = \//.test(read('shared/seo/har.js')) && !/const SENSITIVE(_HEADER)? = \//.test(read('background/harCapture.js')), 'har.js i harCapture.js: bez własnej kopii wzorca nagłówków wrażliwych');
    assertTrue(lit(src, 'SENSITIVE_HEADER') && lit(src, 'SENSITIVE_HEADER') === lit(read('content/main/netHook.js'), 'SENSITIVE'), 'netHook.js: wzorzec nagłówków = ten z netRecords.js (równość źródła)');
    assertTrue(lit(src, 'SECRET_VALUE') && lit(src, 'SECRET_VALUE') === lit(read('content/main/netHook.js'), 'SECRET_VALUE'), 'netHook.js: wzorzec wartości sekretnych = ten z netRecords.js');
    assertTrue(/IonSEO\.NetRecords\.isSensitiveHeader/.test(read('background/harCapture.js')) && /netRecords\.js/.test(read('background/background.js')), 'harCapture.js używa NetRecords (importScripts w background.js)');
  });

  await guarded('v1.6.1 WK-06 — e-mail: jedna funkcja liniowa; długie adresy nie zawieszają panelu', async () => {
    // Natywny URL Node (jak w Chrome) — URL z jsdom jest o rząd wielkości wolniejszy i zafałszowałby pomiar.
    const w = nodeLoad(['shared/seo/netRecords.js', 'shared/seo/har.js', 'shared/seo/thirdParty.js', 'shared/seo/cmp.js', 'shared/seo/trackers.js', 'shared/seo/privacy.js']);
    const NR = w.IonSEO.NetRecords;
    assertTrue(NR.hasEmail('jan.kowalski@firma.pl') && NR.hasEmail('x%40firma.com') && !NR.hasEmail('brak-maila') && !NR.hasEmail('a@b') && !NR.hasEmail(''), 'hasEmail: rozpoznaje e-mail, także %40; nie zgłasza fałszywych');
    const long = 'a'.repeat(8192);
    let t0 = Date.now();
    for (let i = 0; i < 20; i++) NR.hasEmail(long);
    assertTrue((Date.now() - t0) / 20 < 5, `hasEmail na 8192 znakach < 5 ms (${(Date.now() - t0) / 20} ms)`);
    // Najlepszy z 3 pomiarów — test budżetu czasu nie może zależeć od chwilowego obciążenia maszyny (WK-09).
    const best = (fn) => Math.min(...[0, 1, 2].map(() => { const t = Date.now(); fn(); return Date.now() - t; }));
    const pii = best(() => w.IonSEO.Privacy.piiInUrl(`https://t.example/c?d=${long}`));
    assertTrue(pii < 50, `Privacy.piiInUrl na adresie 8 KB < 50 ms (${pii} ms; przed poprawką ok. 900 ms)`);
    const entries = Array.from({ length: 1000 }, (_, i) => ({ request: { url: `https://t.example/c${i}?d=${'a'.repeat(2000)}`, headers: [], cookies: [], queryString: [] }, response: { headers: [], cookies: [], content: {}, redirectURL: '' } }));
    const ms = best(() => w.IonSEO.Har.redact({ log: { entries, pages: [] } }, { on: true }));
    assertTrue(ms < 500, `Har.redact(): 1000 wpisów × 2000 znaków w ${ms} ms (budżet 500 ms; przed poprawką ok. 77 s)`);
    assertTrue(w.IonSEO.Har.redactUrl('https://x.pl/?u=jan.kowalski%40firma.pl').includes('[redacted]') && w.IonSEO.Privacy.piiInUrl('https://x.pl/?q=jan@firma.pl').email === true, 'e-mail w adresie nadal wykrywany i redagowany');
  });

  // ---------------- WK-03: limit storage.session ----------------
  await guarded('v1.6.1 WK-03 — Storage.set zwraca false przy odrzuconym zapisie; plan zapisu nagrania bez ciał, gdy brak miejsca', async () => {
    const browser = createFakeBrowser({ pages: { 'https://sklep.pl/': PAGE }, granted: ['https://sklep.pl/*'], sessionQuota: 5000 });
    await browser.openTab('https://sklep.pl/');
    const { w, P } = await bootPanel(browser);
    const S = P.Storage;
    assertEqual(await S.set('maly', 'x', 'session'), true, 'zapis mieszczący się w limicie → true');
    assertEqual(await S.set('duzy', 'x'.repeat(9000), 'session'), false, 'zapis ponad limit (fake z limitem 5000 B jak storage.session) → false');
    assertTrue(!('duzy' in browser.session.data) && (await S.get('duzy', null, 'session')) === null, 'wartość nie została zapisana (odczyt = null)');
    assertTrue((await S.bytesInUse(null, 'session')) > 0 && (await S.bytesInUse('maly', 'session')) > 0, 'bytesInUse: cały obszar i jeden klucz');
    const NR = w.IonSEO.NetRecords;
    const recs = [{ url: 'https://sklep.pl/api/a', kind: 'fetch', body: 'x'.repeat(1500), status: 200 }, { url: 'https://sklep.pl/api/b', kind: 'fetch', body: 'y'.repeat(1500), status: 200 }];
    const free = NR.planStorage(recs, { bodies: true, usedByOthers: 0 });
    assertTrue(free.bodies === true && free.note === '' && free.store.records.every((r) => typeof r.body === 'string'), 'jest miejsce → ciała zapisane');
    const full = NR.planStorage(recs, { bodies: true, usedByOthers: 10485760 - 1000 });
    assertTrue(full.bodies === false && full.note === 'netPersistNoBodies' && full.store.records.every((r) => r.body === undefined && r.bodyDropped), 'brak miejsca (inne nagrania zajmują sesję) → zapis BEZ ciał z komunikatem');
    assertEqual(NR.SESSION_BUDGET, 4 * 1024 * 1024, 'budżet jednego nagrania 4 MB (było 8 MB)');
    resetListeners(browser);
  });

  await guarded('v1.6.1 WK-03 — tryb czysty i czyszczenie danych: kopia się nie zapisała → clearSiteData NIE jest wołane', async () => {
    const SECRET = 'S3CR3T-sesja-42';
    const COOKIES = [{ name: 'PHPSESSID', value: SECRET, domain: 'sklep.pl', hostOnly: true, path: '/', secure: true, httpOnly: true, sameSite: 'lax', session: true }];
    const url = 'https://sklep.pl/produkt';
    const browser = createFakeBrowser({ pages: { [url]: PAGE }, granted: ['https://sklep.pl/*'], cookies: COOKIES, grantedApis: ['cookies', 'browsingData'], sessionQuota: 3000 });
    await browser.openTab(url);
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('cookies');
    assertTrue(await waitFor(() => P.cookiesFor() && P.cookiesFor().source === 'api'), 'tryb pełny ciasteczek');
    // Zajmujemy storage.session innymi danymi (np. nagraniami innych kart), tak że kopia nie ma szans się zmieścić.
    browser.session.data.zajete = 'z'.repeat(2800);
    const run = P.cleanRun();
    assertTrue(await waitFor(() => doc.querySelector('#clean-confirm [data-confirm="yes"]')), 'potwierdzenie trybu czystego');
    doc.querySelector('#clean-confirm [data-confirm="yes"]').click();
    const res = await run;
    assertEqual(res, null, 'cleanRun przerwany (null)');
    assertTrue(/Nie udało się zapisać kopii — operacja wstrzymana/.test(doc.getElementById('clean-status').textContent), 'komunikat „Nie udało się zapisać kopii — operacja wstrzymana”', doc.getElementById('clean-status').textContent);
    assertTrue(browser.stats.browsingData.length === 0 && [...browser.cookieJar.values()].some((c) => c.name === 'PHPSESSID'), 'clearSiteData nie wołane, ciasteczka nietknięte');
    // Zakładka Cookies: usunięcie jednego ciasteczka bez kopii też wstrzymane.
    const before = [...browser.cookieJar.keys()].length;
    const clearing = P.cookiesClearDomain();
    assertTrue(await waitFor(() => doc.querySelector('#cki-confirm [data-confirm="yes"]')), 'potwierdzenie czyszczenia domeny');
    doc.querySelector('#cki-confirm [data-confirm="yes"]').click();
    const out = await clearing;
    assertTrue((out === null || out === undefined) && [...browser.cookieJar.keys()].length === before, 'czyszczenie domeny w Ciasteczkach bez kopii — wstrzymane', String(out));
    resetListeners(browser);
  });

  // ---------------- WK-04: „Kopiuj jako Markdown” bez nowych żądań ----------------
  await guarded('v1.6.1 WK-04 — migawka HTML do Markdown: klon w dokumencie bezwładnym, żadnych nowych żądań (leniwe obrazy)', async () => {
    const lazy = Array.from({ length: 5 }, (_, i) => `<img data-src="https://img.obce.test/p${i}.jpg" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="p${i}">`).join('');
    const { window: w } = loadContentScripts(`<html><head><title>Leniwe</title></head><body><main><h1>Leniwe obrazy</h1>${lazy}<p>Tekst.</p></main></body></html>`, CONTENT_FILES, 'https://sklep.test/lazy', CHROME);
    const live = w.document;
    const touched = [];
    const orig = w.Element.prototype.setAttribute;
    w.Element.prototype.setAttribute = function (name, value) {
      if (this.tagName === 'IMG' && /^src$/i.test(name) && this.ownerDocument === live) touched.push(String(value));
      return orig.call(this, name, value);
    };
    const res = w.IonSEO.HtmlSnapshot.snapshotDocument();
    assertTrue(res.ok && touched.length === 0, `nic nie ustawia src na obrazach należących do żywego dokumentu (${touched.length} ustawień → pobrań)`, touched.join(','));
    assertTrue(res.html.includes('src="https://img.obce.test/p0.jpg"') && res.html.includes('src="https://img.obce.test/p4.jpg"'), 'Markdown nadal dostaje adresy z data-src (jako src)');
    const el = w.IonSEO.HtmlSnapshot.snapshotElement('main');
    assertTrue(el.ok && el.html.includes('https://img.obce.test/p2.jpg'), 'migawka elementu też z dokumentu bezwładnego');
    assertTrue(live.querySelectorAll('img[data-src]').length === 5 && live.querySelector('img').getAttribute('src').startsWith('data:'), 'żywa strona nietknięta');
    const src = read('content/htmlSnapshot.js');
    assertTrue(/createHTMLDocument\(''\)/.test(src) && /importNode\(source, true\)/.test(src) && !/cloneNode\(true\)/.test(src), 'test statyczny: createHTMLDocument + importNode, bez cloneNode żywego drzewa');
  });

  // ---------------- WK-05: podgląd „bez JS” ----------------
  await guarded('v1.6.1 WK-05 — podgląd „bez JS” (sandbox): bez noscript, ramek, preload i meta http-equiv; CSP frame-src none', async () => {
    const SV = sandbox(['shared/seo/sourceView.js']).IonSEO.SourceView;
    const html = `<!doctype html><html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"><meta http-equiv="refresh" content="5;url=/x"><meta http-equiv="Set-Cookie" content="a=b"><link rel="stylesheet" href="/s.css"><link rel="preload" href="/preload.gif" as="image"><link rel="prefetch" href="/pf.html"><link rel="dns-prefetch" href="//t.obce.test"><link rel="preconnect" href="https://t.obce.test"><link rel="modulepreload" href="/m.js"></head><body><noscript><img src="https://t.obce.test/pixel.gif?src=NOSCRIPT-PIXEL"><iframe src="https://t.obce.test/ns.html?id=GTM-NOSCRIPT"></iframe></noscript><iframe src="https://t.obce.test/frame.html"></iframe><h1>Tytuł</h1><img src="/hero.jpg"><script>alert(1)</script></body></html>`;
    const out = SV.sandboxDoc(html, 'https://sklep.test/');
    assertTrue(!/noscript|pixel\.gif|ns\.html|frame\.html|preload|prefetch|preconnect|modulepreload|NOSCRIPT/i.test(out), 'brak noscript / ramek / preload / prefetch / preconnect w dokumencie podglądu');
    assertTrue(!/http-equiv="refresh"|Set-Cookie/i.test(out) && /http-equiv="Content-Type"/i.test(out), 'meta http-equiv: zostaje tylko content-type (poza naszym CSP)');
    assertTrue(/frame-src 'none'/.test(out) && /script-src 'none'/.test(out), "CSP z frame-src 'none'");
    assertTrue(out.includes('/s.css') && out.includes('/hero.jpg') && out.includes('<h1>Tytuł</h1>') && !/<script/i.test(out), 'układ strony zachowany: CSS i obrazy zostają, skrypty usunięte');
    assertTrue(/domen zewnętrznych/.test(sandbox(['shared/strings.js']).IonSEO.STR.pl.ssrSandboxHint) && /external domains/.test(sandbox(['shared/strings.js']).IonSEO.STR.en.tipSsrSandbox), 'opis przycisku (PL / EN) mówi o domenach zewnętrznych');
    assertTrue(/podgląd „bez JS”[^\n]*domen zewnętrznych/.test(read('docs/PRIVACY.md')) && /“no JS” preview[^\n]*external domains/.test(read('docs/PRIVACY.md')), 'docs/PRIVACY.md: podgląd „bez JS” — także z domen zewnętrznych');
  });

  // ---------------- WL-08 ----------------
  await guarded('v1.6.1 WL-08 — hreflang: zwrot przez x-default albo drugi kod tego samego adresu nie jest „niezgodnym kodem”', async () => {
    const H = sandbox(['shared/seo/textStats.js', 'shared/seo/meta.js', 'shared/seo/httpHeaders.js', 'shared/seo/rawDoc.js', 'shared/seo/urlStatus.js', 'shared/seo/langDetect.js', 'shared/seo/hreflang.js']);
    const HL = H.IonSEO.Hreflang;
    const page = (links) => `<!doctype html><html lang="en"><head><title>x</title>${links}</head><body></body></html>`;
    const run = (html, extra) => HL.checkReturn(Object.assign({ pageUrl: 'https://a.pl/x', canonical: 'https://a.pl/x', selfCode: 'pl', target: { url: 'https://a.pl/en/x', code: 'en' }, res: { ok: true, status: 200, url: 'https://a.pl/en/x', finalUrl: 'https://a.pl/en/x', headers: {}, text: html }, DOMParserCtor: H.DOMParser }, extra || {}));
    assertEqual(run(page('<link rel="alternate" hreflang="x-default" href="https://a.pl/x"><link rel="alternate" hreflang="pl" href="https://a.pl/x">')).verdict, 'ok', 'pierwszy wpis zwrotny to x-default, dalej poprawny „pl” → ok (przed poprawką: code-mismatch)');
    assertEqual(run(page('<link rel="alternate" hreflang="x-default" href="https://a.pl/x">')).verdict, 'ok', 'sam x-default wskazujący na nas → ok');
    assertEqual(run(page('<link rel="alternate" hreflang="pl-PL" href="https://a.pl/x">'), { selfCodes: ['pl', 'pl-PL'], selfCode: 'pl' }).verdict, 'ok', 'strona ma dwa kody (pl + pl-PL) tego samego adresu, wersja zwrotna wskazuje pl-PL → ok');
    assertEqual(run(page('<link rel="alternate" hreflang="PL" href="https://a.pl/x">')).verdict, 'ok', 'wielkość liter bez znaczenia');
    assertEqual(run(page('<link rel="alternate" hreflang="de" href="https://a.pl/x">'), { selfCode: 'en' }).verdict, 'code-mismatch', '„en” vs „de” nadal niezgodność');
    const sa = sandbox(['shared/seo/hreflang.js']).IonSEO.Hreflang;
    const an = sa.analyze({ pageUrl: 'https://a.pl/x', canonical: 'https://a.pl/x', html: [{ lang: 'pl', href: 'https://a.pl/x', abs: 'https://a.pl/x' }, { lang: 'pl-PL', href: 'https://a.pl/x', abs: 'https://a.pl/x' }, { lang: 'en', href: 'https://a.pl/en', abs: 'https://a.pl/en' }], header: [] });
    assertDeepEqual(an.selfCodes, ['pl', 'pl-PL'], 'analyze() zbiera wszystkie własne kody strony (selfCodes)');
  });

  // ---------------- WU-02 ----------------
  await guarded('v1.6.1 WU-02 — „Pełny audyt”: nieudany krok = komunikat „częściowy”, nie „gotowy”; lista „Uruchomi:” zostaje', async () => {
    const url = 'https://sklep.test/offline';
    const browser = createFakeBrowser({ pages: { [url]: { html: PAGE, fail: true }, 'https://sklep.test/robots.txt': { fail: true }, 'https://sklep.test/llms.txt': { fail: true } }, granted: ['https://sklep.test/*'] });
    await browser.openTab(url);
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    const st = () => doc.getElementById('full-audit-status').textContent;
    await P.fullAudit();
    assertTrue(/Pełny audyt częściowy — nie udało się: .*HTTP i robots\.txt.*Wynik \d+\/100/.test(st()) && !/gotowy/.test(st()), 'komunikat „Pełny audyt częściowy — nie udało się: HTTP i robots.txt…”', st());
    assertTrue(!/Failed to fetch/.test(doc.body.textContent.replace(/\s+/g, ' ').match(/Błąd pobierania[^.]*\./) ? doc.body.textContent.replace(/\s+/g, ' ').match(/Błąd pobierania[^.]*\./)[0] : ''), 'surowy angielski „Failed to fetch” nie trafia do polskiego UI');
    assertTrue(doc.getElementById('http-status').textContent.includes('Brak połączenia albo serwer odrzucił żądanie.'), 'status HTTP: „Brak połączenia albo serwer odrzucił żądanie.”', doc.getElementById('http-status').textContent);
    assertTrue(/HTTP i robots\.txt/.test(doc.getElementById('full-audit-steps').textContent), 'lista „Uruchomi:” nadal zawiera krok HTTP (nie jest pusta po porażce)', doc.getElementById('full-audit-steps').textContent);
    assertTrue(!(P.httpFor(P.state.scan) && P.httpFor(P.state.scan).doc.ok), 'rekord z błędem nie liczy się jako „dane HTTP już są”');
    // powrót sieci: ponowne uruchomienie ponawia krok i kończy „gotowy”
    browser.local.data.x = 1;
    resetListeners(browser);
    const ok = createFakeBrowser({ pages: { [url]: PAGE, 'https://sklep.test/robots.txt': { body: 'User-agent: *\nAllow: /\n' } }, granted: ['https://sklep.test/*'] });
    await ok.openTab(url);
    const c2 = await bootPanel(ok);
    assertTrue(await waitFor(() => c2.P.state.analysis), 'analiza (sieć działa)');
    await c2.P.fullAudit();
    assertTrue(/Pełny audyt gotowy: \d+\/100/.test(c2.doc.getElementById('full-audit-status').textContent), 'po pełnym sukcesie: „Pełny audyt gotowy”', c2.doc.getElementById('full-audit-status').textContent);
    resetListeners(ok);
  });

  // ---------------- WU-03 ----------------
  await guarded('v1.6.1 WU-03 — link „Google: kontrolki treści…” w karcie GEO: automatyczna podpowiedź z domeną, nie surowy klucz', async () => {
    const robots = { body: 'User-agent: *\nAllow: /\n' };
    const A = await panelFor('https://sklep.test/geo', { 'https://sklep.test/geo': PAGE, 'https://sklep.test/robots.txt': robots });
    A.P.switchView('indexing');
    const link = [...A.doc.querySelectorAll('#view-indexing a[href]')].find((x) => /gen-ai-controls/.test(x.getAttribute('href')));
    assertTrue(!!link, 'link do dokumentacji Google w karcie GEO jest');
    const T = A.w.IonSEO.Tooltip;
    assertEqual(link && link.dataset.tip, undefined, 'link nie ma własnego (nieistniejącego) klucza data-tip');
    assertTrue(link && T.tipText(link).startsWith('Otwiera w nowej karcie: developers.google.com'), 'podpowiedź = „Otwiera w nowej karcie: developers.google.com…” (automatyczna, D-191)', link && T.tipText(link));
    resetListeners(A.browser);
  });

  // ---------------- WU-05 ----------------
  await guarded('v1.6.1 WU-05 — żadna karta nie pokazuje „✅ Brak wykrytych problemów” obok błędu / ostrzeżenia (wszystkie widoki)', async () => {
    const U = 'https://sklep.pl/buty/turbo';
    const SCHEMA = { '@context': 'https://schema.org', '@type': 'Product', name: 'But Turbo', image: '/img/but.jpg', offers: { '@type': 'Offer', price: '399.00', priceCurrency: 'PLN' } };
    const HTML = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Buty Turbo – sklep Biegacz z butami do biegania po asfalcie</title><meta name="description" content="Buty Turbo do biegania po asfalcie: amortyzacja, lekkość i trwałość. Sprawdź rozmiary, opinie biegaczy i darmową dostawę w 24 godziny."><link rel="canonical" href="${U}"><link rel="alternate" hreflang="pl" href="${U}"><link rel="alternate" hreflang="en-UK" href="https://shop.example.com/en/turbo"><script type="application/ld+json">${JSON.stringify(SCHEMA)}</script></head><body><main><h1>Buty Turbo</h1><p>Opis butów do biegania.</p><img src="/x.jpg"><a href="/a">A</a></main></body></html>`;
    const A = await panelFor(U, { [U]: HTML, 'https://sklep.pl/robots.txt': { body: 'User-agent: *\nAllow: /\n' } });
    const NONE = A.w.IonSEO.STR.pl.findingsNone;
    const BAD = '.ion-finding.error, .ion-finding.warning, .ion-badge.err, .ion-badge.warn';
    const offenders = [];
    const views = Object.keys(A.P.views);
    for (const v of views) {
      A.P.switchView(v);
      await sleep(30);
      for (const card of A.doc.querySelectorAll('.ion-card')) {
        if (card.closest('.ion-hidden')) continue;
        if (card.textContent.includes(NONE) && card.querySelector(BAD)) offenders.push(`${v}: ${(card.querySelector('.ion-card-title') || {}).textContent}`);
      }
    }
    assertDeepEqual(offenders, [], `0 kart z „✅ Brak wykrytych problemów” i błędem / ostrzeżeniem jednocześnie (${views.length} widoków)`);
    A.P.switchView('indexing');
    assertTrue(!/Brak wykrytych problemów/.test(A.doc.getElementById('idx-i18n').textContent) || A.doc.getElementById('idx-i18n').querySelector('.ion-finding'), 'podsekcja „Język strony” ma zdanie zakresowe');
    A.P.switchView('schema');
    const sf = A.doc.getElementById('schema-findings').textContent;
    assertTrue(!/Brak wykrytych problemów/.test(sf), 'podsumowanie Schema: bez „✅ Brak wykrytych problemów”', sf);
    resetListeners(A.browser);
  });

  // ---------------- WU-07 / WU-18 ----------------
  await guarded('v1.6.1 WU-07 — dymek nie wraca po kliknięciu (przebudowa pod nieruchomym kursorem); wraca po ruchu ≥ 4 px', async () => {
    const browser = createFakeBrowser({ pages: { 'https://sklep.pl/': PAGE }, granted: ['https://sklep.pl/*'] });
    await browser.openTab('https://sklep.pl/');
    const { doc, w, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    const T = w.IonSEO.Tooltip;
    const D = T.DELAY;
    const tip = () => doc.getElementById('ion-tip');
    const ev = (type, el, init) => { const e = new w.MouseEvent(type, Object.assign({ bubbles: true, cancelable: true }, init || {})); Object.defineProperty(e, 'pointerType', { value: 'mouse' }); el.dispatchEvent(e); };
    const a = doc.getElementById('btn-nav-analyze');
    ev('pointermove', a, { clientX: 10, clientY: 10 });
    ev('pointerdown', a, { clientX: 10, clientY: 10 });
    // przebudowa: świeży element pod tym samym kursorem dostaje pointerover BEZ ruchu myszy
    const fresh = doc.getElementById('btn-overview-http');
    ev('pointerover', fresh);
    await sleep(D.hover + 150);
    assertTrue(!tip() || tip().hidden, 'po kliknięciu, bez ruchu myszy: 0 widocznych dymków po 150 ms i po opóźnieniu (przed poprawką wracał)');
    ev('pointermove', fresh, { clientX: 12, clientY: 11 });
    ev('pointerover', fresh);
    await sleep(D.hover + 150);
    assertTrue(!tip() || tip().hidden, 'ruch < 4 px nie zwalnia blokady');
    ev('pointermove', fresh, { clientX: 30, clientY: 10 });
    ev('pointerover', fresh);
    await sleep(D.hover + 150);
    assertTrue(tip() && !tip().hidden, 'ruch ≥ 4 px zwalnia blokadę — dymek wraca (technika D-191 / D-192 bez zmian)');
    ev('pointerout', fresh, { relatedTarget: doc.body });
    await sleep(D.hideGrace + 40);
    // pointerout z klikniętego elementu też zwalnia
    ev('pointerdown', a, { clientX: 10, clientY: 10 });
    ev('pointerout', a, { relatedTarget: doc.body });
    ev('pointerover', fresh);
    await sleep(D.hover + 150);
    assertTrue(tip() && !tip().hidden, 'pointerout z klikniętego elementu zwalnia blokadę');
    resetListeners(browser);
  });

  await guarded('v1.6.1 WU-18 — dymek z klawiatury nie znika, gdy Tab przewija panel; z myszą przewinięcie nadal chowa', async () => {
    const browser = createFakeBrowser({ pages: { 'https://sklep.pl/': PAGE }, granted: ['https://sklep.pl/*'] });
    await browser.openTab('https://sklep.pl/');
    const { doc, w, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    const tip = () => doc.getElementById('ion-tip');
    const btn = doc.getElementById('btn-nav-palette');
    doc.body.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    btn.focus();
    assertTrue(tip() && !tip().hidden, 'fokus z klawiatury: dymek widoczny');
    // Tab przewija panel do elementu: scroll po fokusie
    doc.dispatchEvent(new w.Event('scroll'));
    await sleep(60);
    assertTrue(tip() && !tip().hidden && doc.activeElement === btn, 'po scroll wywołanym fokusem dymek zostaje (przeliczona pozycja)');
    w.dispatchEvent(new w.Event('resize'));
    await sleep(60);
    assertTrue(tip() && !tip().hidden, 'resize z fokusem na elemencie — dymek zostaje');
    btn.blur();
    assertTrue(tip().hidden, 'utrata fokusu chowa dymek');
    // mysz: przewinięcie chowa
    const ev = (type, el) => { const e = new w.MouseEvent(type, { bubbles: true, cancelable: true }); Object.defineProperty(e, 'pointerType', { value: 'mouse' }); el.dispatchEvent(e); };
    const m = new w.MouseEvent('pointermove', { bubbles: true, clientX: 500, clientY: 5 });
    btn.dispatchEvent(m);
    ev('pointerover', btn);
    await sleep(w.IonSEO.Tooltip.DELAY.hover + 120);
    assertTrue(tip() && !tip().hidden, 'mysz: dymek widoczny');
    doc.dispatchEvent(new w.Event('scroll'));
    assertTrue(tip().hidden, 'mysz: przewinięcie nadal chowa dymek (D-191 bez zmian)');
    resetListeners(browser);
  });
};
