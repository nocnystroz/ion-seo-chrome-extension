/*
 * v1.7.3 — HAR: przebieg wczytywania zamiast powtórzenia zakładek Zasoby / Cache.
 *  - shared/seo/har.js: FCP / LCP / element LCP w pageTimings._fcp/_lcp i page._lcp, _renderBlocking
 *    i _ionInitiatorType z Resource Timing; import _initiator / _priority z DevTools (sanityzacja),
 *    redakcja adresów w _initiator i _lcp;
 *  - shared/seo/loadPath.js: ścieżka do LCP (etapy jak web-vitals, zasoby w etapach, wskazówki),
 *    wodospad (znaczniki, przerwy sieci, filtr „krytyczne”, grupy po domenie), łańcuch inicjatorów
 *    WYŁĄCZNIE z _initiator;
 *  - panel: karta „Ścieżka do LCP” i „Wodospad wczytywania”, filtr, szczegóły wiersza, brak tabeli cache.
 */
const { suite, assertEqual, assertTrue, assertDeepEqual, loadContentScripts } = require('./helpers');
const { createFakeBrowser, waitFor } = require('./fakeBrowser');
const { bootPanel } = require('./popup.test.js');

const PURE = ['shared/seo/perf.js', 'shared/seo/thirdParty.js', 'shared/seo/resources.js', 'shared/seo/cacheAudit.js', 'shared/seo/netRecords.js', 'shared/seo/har.js', 'shared/seo/loadPath.js'];
const T0 = Date.UTC(2026, 11, 26, 9, 0, 0);
const TOKEN = 'tok-SEKRET-987';

// Nagranie: TTFB 80, CSS blokujące 90–300, obraz LCP odkryty późno (500) przez JS, LCP 900; przerwa sieci 320–500.
const RES = {
  timeOrigin: T0,
  nav: { name: 'https://sklep.test/', initiatorType: 'navigation', transferSize: 12000, encodedBodySize: 11500, decodedBodySize: 40000, requestStart: 5, responseStart: 80, responseEnd: 120, duration: 1000, loadEventEnd: 1000, domContentLoadedEventEnd: 350 },
  resources: [
    { name: 'https://sklep.test/style.css', initiatorType: 'link', transferSize: 8300, encodedBodySize: 8000, decodedBodySize: 30000, startTime: 90, duration: 210, requestStart: 95, responseStart: 200, responseEnd: 300, responseStatus: 200, renderBlockingStatus: 'blocking' },
    { name: 'https://sklep.test/app.js', initiatorType: 'script', transferSize: 20000, encodedBodySize: 19000, decodedBodySize: 60000, startTime: 100, duration: 220, requestStart: 110, responseStart: 210, responseEnd: 320, responseStatus: 200, renderBlockingStatus: 'non-blocking' },
    { name: `https://sklep.test/hero.webp?token=${TOKEN}`, initiatorType: 'img', transferSize: 150000, encodedBodySize: 149000, decodedBodySize: 149000, startTime: 500, duration: 250, requestStart: 510, responseStart: 560, responseEnd: 750, responseStatus: 200, renderBlockingStatus: 'non-blocking' },
    { name: 'https://www.googletagmanager.com/gtm.js?id=GTM-X', initiatorType: 'script', transferSize: 0, encodedBodySize: 0, decodedBodySize: 0, startTime: 950, duration: 60 },
  ],
  paints: { fcp: 320, lcp: 900, lcpUrl: `https://sklep.test/hero.webp?token=${TOKEN}`, lcpEl: { tag: 'img', loading: 'lazy', fetchPriority: '', size: 120000 } },
};

// HAR z DevTools: _initiator (parser / script ze stosem), _priority, bez LCP.
function devtoolsHar() {
  const e = (url, mime, at, time, extra) => Object.assign({
    pageref: 'page_1', startedDateTime: new Date(T0 + at).toISOString(), time,
    request: { method: 'GET', url, httpVersion: 'h2', headers: [], queryString: [], cookies: [], headersSize: -1, bodySize: 0 },
    response: { status: 200, statusText: '', httpVersion: 'h2', headers: [{ name: 'cache-control', value: 'max-age=600' }], cookies: [], content: { size: 1000, mimeType: mime }, redirectURL: '', headersSize: -1, bodySize: 800 },
    cache: {}, timings: { blocked: 1, dns: -1, connect: -1, ssl: -1, send: 0, wait: Math.round(time / 2), receive: Math.round(time / 2) - 1 },
  }, extra);
  return {
    log: {
      version: '1.2', creator: { name: 'WebInspector', version: '537.36' },
      pages: [{ startedDateTime: new Date(T0).toISOString(), id: 'page_1', title: 'Sklep', pageTimings: { onContentLoad: 400, onLoad: 700 } }],
      entries: [
        e('https://sklep.test/', 'text/html', 0, 60, { _resourceType: 'document', _priority: 'VeryHigh', _initiator: { type: 'other' } }),
        e('https://sklep.test/main.css', 'text/css', 70, 80, { _resourceType: 'stylesheet', _priority: 'VeryHigh', _initiator: { type: 'parser', url: 'https://sklep.test/', lineNumber: 4 } }),
        e('https://sklep.test/loader.js', 'application/javascript', 75, 90, { _resourceType: 'script', _priority: 'Low', _initiator: { type: 'parser', url: 'https://sklep.test/' } }),
        e('https://sklep.test/font.woff2', 'font/woff2', 160, 50, { _resourceType: 'font', _priority: 'VeryHigh', _initiator: { type: 'parser', url: 'https://sklep.test/main.css' } }),
        e('https://cdn.obca.test/widget.js', 'application/javascript', 200, 120, { _resourceType: 'script', _priority: 'Low', _initiator: { type: 'script', stack: { callFrames: [{ functionName: 'x', url: 'https://sklep.test/loader.js', lineNumber: 1 }] } } }),
        e('https://sklep.test/evil.png', 'image/png', 600, 20, { _resourceType: 'image', _priority: 'Weird Prio!', _initiator: { type: 'parser', url: 'javascript:alert(1)' } }),
        e('https://sklep.test/arr.png', 'image/png', 610, 20, { _resourceType: 'image', _initiator: ['https://x.test/'] }),
      ],
    },
  };
}

module.exports = async function run() {
  const { IonSEO } = loadContentScripts('<p>x</p>', PURE);
  const H = IonSEO.Har;
  const LP = IonSEO.LoadPath;

  suite('v1.7.3 — HAR: build() zapisuje FCP / LCP, element LCP i blokowanie renderowania');
  const har = H.build({ url: 'https://sklep.test/', title: 'Sklep', res: RES, records: [], version: '1.7.3', limitedComment: 'ograniczony' });
  {
    const pg = har.log.pages[0];
    assertTrue(pg.pageTimings._fcp === 320 && pg.pageTimings._lcp === 900, 'pageTimings._fcp / _lcp (pola własne z „_”, dozwolone w HAR 1.2)');
    assertTrue(pg._lcp && pg._lcp.tag === 'img' && pg._lcp.loading === 'lazy' && /hero\.webp/.test(pg._lcp.url), 'page._lcp: adres i atrybuty elementu LCP (bez treści elementu)');
    const css = har.log.entries.find((e) => /style\.css/.test(e.request.url));
    assertTrue(css._renderBlocking === 'blocking' && css._ionInitiatorType === 'link', 'wpis: _renderBlocking i _ionInitiatorType z Resource Timing');
    assertTrue(har.log.entries.find((e) => /gtm\.js/.test(e.request.url))._renderBlocking === undefined, 'brak renderBlockingStatus → brak pola (nie zgadujemy)');
    assertTrue(H.build({ url: 'https://sklep.test/', res: Object.assign({}, RES, { paints: { fcp: null, lcp: null } }), records: [] }).log.pages[0]._lcp === undefined, 'bez LCP w pomiarze — brak page._lcp');
  }

  suite('v1.7.3 — LoadPath.lcpPath: etapy jak w web-vitals, zasoby w etapach, wskazówki');
  {
    const A = H.toAnalysis(har);
    assertTrue(A.paint.lcp === 900 && A.paint.fcp === 320 && /hero/.test(A.paint.lcpUrl), 'toAnalysis: paint z pageTimings i page._lcp');
    const L = LP.lcpPath(A);
    assertTrue(L.available && L.ttfb === 80 && L.lcp === 900, 'dostępna: TTFB z responseStart dokumentu, LCP z nagrania', JSON.stringify({ a: L.available, t: L.ttfb, l: L.lcp }));
    const ms = Object.fromEntries(L.stages.map((s) => [s.key, s.ms]));
    assertDeepEqual(ms, { ttfb: 80, delay: 430, load: 240, render: 150 }, 'TTFB 80 · opóźnienie 510−80 · pobieranie 750−510 · render 900−750');
    assertEqual(L.stages.reduce((a, s) => a + s.ms, 0), 900, 'suma etapów = LCP');
    assertEqual(L.dominant, 'delay', 'dominujący etap: opóźnienie startu zasobu');
    assertTrue(L.stages.find((s) => s.key === 'delay').over && L.stages.find((s) => s.key === 'render').over, 'opóźnienie i render ponad zalecany udział (~10%)');
    const delay = L.stages.find((s) => s.key === 'delay');
    assertTrue(delay.top[0] && /style\.css/.test(delay.top[0].url), 'w etapie opóźnienia najpierw zasób blokujący (style.css)', delay.top.map((r) => r.url).join(' '));
    assertTrue(delay.top.every((r) => r.type !== 'document' && !/hero/.test(r.url)), 'etap opóźnienia bez dokumentu i bez samego zasobu LCP');
    const keys = L.advice.map((a) => a.key);
    assertTrue(keys.includes('lpAdvDelay') && keys.includes('lpAdvLazy') && keys.includes('lpAdvDelayBlocking') && keys.includes('lpAdvFetchPriority'), 'wskazówki: odkrywalność, loading=lazy, blokujące przed startem, fetchpriority', keys.join(','));
    assertEqual(L.advice.find((a) => a.key === 'lpAdvDelay').params[0], 430, 'górna granica zysku = czas etapu (nie symulacja)');
    assertTrue(L.resource && L.resource.lcp && !L.text && !L.resourceMissing, 'zasób LCP znaleziony i oznaczony');
  }

  suite('v1.7.3 — LoadPath.lcpPath: tekst jako LCP, obraz bez wpisu, brak LCP');
  {
    const textHar = H.build({ url: 'https://sklep.test/', res: Object.assign({}, RES, { paints: { fcp: 320, lcp: 400, lcpUrl: '', lcpEl: { tag: 'h1' } } }), records: [] });
    const L = LP.lcpPath(H.toAnalysis(textHar));
    const ms = Object.fromEntries(L.stages.map((s) => [s.key, s.ms]));
    assertTrue(L.text && ms.delay === 0 && ms.load === 0 && ms.render === 320, 'tekst: brak etapów zasobu, render = LCP − TTFB', JSON.stringify(ms));
    assertTrue(L.advice.some((a) => a.key === 'lpAdvRenderText') && L.advice.some((a) => a.key === 'lpAdvRenderBlocking'), 'tekst: wskazówki o blokujących CSS/JS');
    const dataImg = H.build({ url: 'https://sklep.test/', res: Object.assign({}, RES, { paints: { fcp: 320, lcp: 400, lcpUrl: '', lcpEl: { tag: 'img' } } }), records: [] });
    const D = LP.lcpPath(H.toAnalysis(dataImg));
    assertTrue(D.resourceMissing && !D.text, 'obraz LCP bez adresu http (np. data:) → „brak wpisu”, nie „tekst”');
    const none = LP.lcpPath(H.toAnalysis(H.parse(JSON.stringify(devtoolsHar())).har));
    assertTrue(!none.available && none.reason === 'no-lcp', 'HAR z DevTools bez LCP → niedostępna, powód no-lcp');
  }

  suite('v1.7.3 — LoadPath.waterfall: znaczniki, przerwy sieci, filtr krytyczny, grupy');
  {
    const W = LP.waterfall(H.toAnalysis(har));
    assertDeepEqual(W.markers.map((m) => m.key), ['fcp', 'lcp', 'dcl', 'load'], 'znaczniki FCP, LCP, DCL, load');
    assertTrue(W.cutoff && W.cutoff.key === 'lcp' && W.cutoff.t === 900, 'próg „krytyczne”: LCP');
    assertTrue(W.gaps.length === 2 && W.gaps[0].start === 320 && W.gaps[0].end === 500 && W.gaps[1].ms === 200, 'przerwy sieci 320–500 i 750–950 ms wykryte', JSON.stringify(W.gaps));
    const gtm = W.rows.find((r) => /gtm\.js/.test(r.url));
    assertTrue(!gtm.known && gtm.end === 1010, 'zasób bez Timing-Allow-Origin: bez podziału na fazy (nie „samo pobieranie”)');
    const crit = W.rows.filter((r) => r.critical).map((r) => r.url.replace(/\?.*$/, '').split('/').pop());
    assertDeepEqual(crit, ['', 'style.css', 'app.js', 'hero.webp'], 'krytyczne: dokument, blokujące i zakończone przed LCP; GTM po LCP — nie');
    const css = W.rows.find((r) => /style\.css/.test(r.url));
    assertTrue(css.blocking === 'yes' && css.waitEnd === 200 && css.known, 'wiersz: blokowanie i koniec oczekiwania (responseStart)');
    assertTrue(W.groups.length === 2 && W.groups[0].host === 'sklep.test' && W.groups[0].first && !W.groups[1].first, 'grupy po domenie (własna, zewnętrzna)');
    assertTrue(W.blockingKnown, 'nagranie z Chrome: blokowanie znane');
  }

  suite('v1.7.3 — import DevTools: _initiator, _priority, łańcuch zależności, sanityzacja');
  {
    const res = H.parse(JSON.stringify(devtoolsHar()));
    assertTrue(res.ok, 'wczytany');
    const by = (re) => res.har.log.entries.find((e) => re.test(e.request.url));
    assertDeepEqual(by(/widget\.js/)._initiator, { type: 'script', url: 'https://sklep.test/loader.js' }, '_initiator ze stosu wywołań: tylko typ i adres');
    assertTrue(by(/evil\.png/)._initiator && !by(/evil\.png/)._initiator.url && by(/evil\.png/)._priority === undefined, 'adres javascript: w _initiator i dziwny _priority odrzucone');
    assertTrue(by(/arr\.png/)._initiator === undefined, '_initiator jako tablica — pominięty');
    assertTrue(by(/font\.woff2/)._initiator.lineNumber === undefined, 'bez pól spoza listy (lineNumber)');
    const A = H.toAnalysis(res.har);
    const C = LP.chain(A, 'https://sklep.test/font.woff2');
    assertTrue(C.available && C.steps.map((s) => s.url.split('/').pop()).join('>') === '>main.css>font.woff2', 'łańcuch: dokument → main.css → font.woff2', C.steps.map((s) => s.url).join(' > '));
    const C2 = LP.chain(A, 'https://cdn.obca.test/widget.js');
    assertEqual(C2.steps.length, 3, 'łańcuch skryptu: dokument → loader.js → widget.js');
    const W = LP.waterfall(A);
    const css = W.rows.find((r) => /main\.css/.test(r.url));
    const loader = W.rows.find((r) => /loader\.js/.test(r.url));
    assertTrue(css.blocking === 'inferred' && loader.blocking === 'no', 'blokowanie wnioskowane z priorytetu (CSS VeryHigh), skrypt Low — nie', `${css.blocking}/${loader.blocking}`);
    assertTrue(W.cutoff && W.cutoff.key === 'dcl', 'bez FCP / LCP próg krytycznych = DOMContentLoaded z pageTimings');
    const recorded = LP.chain(H.toAnalysis(har), RES.paints.lcpUrl);
    assertTrue(!recorded.available, 'nagranie wtyczki (bez _initiator) → łańcuch niedostępny, nie zgadujemy');
  }

  suite('v1.7.3 — redakcja i zapis: _initiator, _lcp; ponowny import zachowuje ścieżkę do LCP');
  {
    const imp = H.parse(JSON.stringify(devtoolsHar())).har;
    imp.log.entries[1]._initiator.url = `https://sklep.test/?token=${TOKEN}`;
    const red = H.redact(imp).har;
    assertTrue(!JSON.stringify(red).includes(TOKEN), 'token w _initiator.url zredagowany');
    const saved = H.redact(har).har;
    assertTrue(!JSON.stringify(saved).includes(TOKEN) && saved.log.pages[0]._lcp.url.includes('[redacted]'), 'page._lcp.url zredagowany przy zapisie');
    const back = H.parse(JSON.stringify(saved));
    assertTrue(back.ok && back.har.log.pages[0].pageTimings._lcp === 900 && back.har.log.pages[0]._lcp.tag === 'img', 'ponowny import zapisanego HAR: LCP i element zachowane');
    assertTrue(back.har.log.entries.some((e) => e._renderBlocking === 'blocking'), 'ponowny import: _renderBlocking zachowane');
    const evil = JSON.parse(JSON.stringify(saved));
    evil.log.pages[0]._lcp = { url: 'javascript:alert(1)', tag: '<script>', extra: 'x' };
    evil.log.pages[0].pageTimings._lcp = 'NaN';
    const ev = H.parse(JSON.stringify(evil));
    assertTrue(ev.ok && ev.har.log.pages[0]._lcp.url === '' && ev.har.log.pages[0].pageTimings._lcp === undefined && ev.har.log.pages[0]._lcp.extra === undefined, 'złośliwe _lcp: adres javascript: pusty, LCP nie-liczba pominięty, tylko znane pola');
  }

  suite('v1.7.3 — panel: ścieżka do LCP i wodospad wczytywania w zakładce HAR');
  {
    const browser = createFakeBrowser({ pages: { 'https://sklep.test/': '<title>Sklep</title><h1>Sklep</h1>' }, granted: ['https://sklep.test/*'] });
    await browser.openTab('https://sklep.test/');
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('har');
    const file = (obj, name) => ({ name, size: JSON.stringify(obj).length, text: async () => JSON.stringify(obj) });
    const fetches = browser.fetchLog.length;
    await P.harImportFile(file(H.redact(har).har, 'nagranie.har'));
    const lcp = doc.getElementById('har-lcp');
    assertTrue(lcp.textContent.includes('LCP: 900 ms') && lcp.querySelectorAll('.ion-hlp-btn').length === 4, 'karta „Ścieżka do LCP”: nagłówek i 4 etapy', lcp.textContent.slice(0, 160));
    assertTrue(lcp.querySelector('.ion-hlp-btn[aria-pressed="true"]').dataset.stage === 'delay' && lcp.querySelector('.ion-hlp-detail').textContent.includes('style.css'), 'domyślnie dominujący etap z listą zasobów');
    lcp.querySelector('.ion-hlp-btn[data-stage="ttfb"]').click();
    assertTrue(lcp.querySelector('.ion-hlp-btn[data-stage="ttfb"]').getAttribute('aria-pressed') === 'true' && lcp.querySelector('.ion-hlp-detail').textContent.includes('Serwer (TTFB)'), 'klik w etap → jego opis i zasoby');
    assertTrue(lcp.textContent.includes('loading="lazy"') && lcp.textContent.includes('Chrome nie udostępnia'), 'wskazówki i jawny brak danych o inicjatorach');
    const rows = () => doc.querySelectorAll('#har-wf .ion-hwf-row').length;
    assertEqual(rows(), 4, 'filtr „krytyczne” domyślnie: 4 z 5 wpisów (GTM po LCP ukryty)');
    assertTrue(doc.getElementById('har-wf-note').textContent.includes('4 z 5') && doc.getElementById('har-wf').textContent.includes('Sieć bezczynna'), 'licznik pokazanych i przerwa sieci');
    const cb = doc.getElementById('har-wf-critical');
    cb.checked = false;
    cb.dispatchEvent(new doc.defaultView.Event('change'));
    assertEqual(rows(), 5, 'filtr wyłączony: wszystkie wpisy');
    const row = [...doc.querySelectorAll('#har-wf .ion-hwf-row')].find((li) => li.textContent.includes('style.css'));
    row.click();
    const det = row.querySelector('.ion-hwf-detail');
    assertTrue(!det.classList.contains('ion-hidden') && det.textContent.includes('oczekiwanie') && det.textContent.includes('blokuje renderowanie') && row.getAttribute('aria-expanded') === 'true', 'klik w wiersz → szczegóły (fazy, blokowanie)', det.textContent.slice(0, 200));
    assertTrue(doc.querySelector('#har-wf .ion-hwf-row.lcp') && doc.querySelector('#har-wf .ion-hwf-row.lcp').textContent.includes('★'), 'zasób LCP oznaczony w wodospadzie');
    assertTrue(!/\b(lpAdv|harWf|lpStage)[A-Za-z]+/.test(doc.getElementById('view-har').textContent), 'bez surowych kluczy napisów');
    await P.harImportFile(file(devtoolsHar(), 'devtools.har'));
    assertTrue(doc.getElementById('har-lcp').textContent.includes('nie ma czasu LCP') && rows() > 0, 'import DevTools: komunikat zamiast ścieżki, wodospad działa');
    assertEqual(browser.fetchLog.length, fetches, 'analiza bez żądań sieciowych');

    suite('v1.7.3 — przegląd: klik w tytuł karty, dymki „brak dostępu” w Ciasteczkach');
    const card = doc.querySelector('#view-har #har-lcp').closest('.ion-card');
    const title = card.querySelector('.ion-card-title');
    await P.enhanceCards('har');
    const was = card.classList.contains('ion-collapsed');
    title.click();
    assertTrue(await waitFor(() => card.classList.contains('ion-collapsed') !== was), 'klik w tytuł karty zwija / rozwija kartę');
    const def = doc.createElement('span');
    def.className = 'ion-term-def';
    def.textContent = 'definicja';
    title.appendChild(def);
    const now = card.classList.contains('ion-collapsed');
    def.click();
    assertEqual(card.classList.contains('ion-collapsed'), now, 'klik w rozwiniętą definicję słowniczka nie zwija karty');
    P.switchView('cookies');
    assertTrue(await waitFor(() => P.cookiesFor() && els(doc, 'btn-cki-clear').disabled), 'Ciasteczka bez uprawnienia: przyciski wyłączone');
    assertEqual(els(doc, 'btn-cki-clear').parentElement.dataset.tip, 'tipCkiNoAccess', 'kontener samych wyłączonych przycisków: dymek z przyczyną');
    assertTrue(els(doc, 'btn-cki-add').parentElement.dataset.tip === undefined, 'kontener z działającym filtrem: bez mylącego dymka');
    assertEqual(els(doc, 'btn-cki-clear').dataset.tip, 'tipCkiNoAccess', 'przycisk: dymek z przyczyną');
  }
};
const els = (doc, id) => doc.getElementById(id);
