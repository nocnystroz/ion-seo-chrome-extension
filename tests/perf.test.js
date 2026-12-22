/*
 * v0.4.0 — wydajność (F-CWV-01…04): shared/seo/perf.js (progi, zasoby,
 * problemy), content/cwv.js z PRAWDZIWYM lib/web-vitals (build attribution)
 * na fałszywym PerformanceObserver w jsdom, oraz zakładka „Wydajność” w
 * panelu: wstrzyknięcie na żądanie, metryki, podświetlenie LCP/CLS, zasoby,
 * eksport, link PSI bez żądania.
 */
const { suite, assertEqual, assertTrue, assertDeepEqual, loadContentScripts, CONTENT_FILES } = require('./helpers');
const { createFakeBrowser, waitFor, sleep } = require('./fakeBrowser');
const { bootPanel } = require('./popup.test.js');

const PAGE_URL = 'https://sklep.pl/produkt';
const PAGE = `<html lang="pl"><head><title>Produkt</title></head><body><main>
  <h1 id="h1">Buty</h1><img id="hero" src="/hero.jpg" alt="Hero" width="800" height="400">
  <div id="banner">Baner, który przesuwa treść</div><p id="lead">Opis produktu.</p></main></body></html>`;

// Fałszywe Performance API: wpisy buforowane jak w Chrome (observe z
// buffered:true dostarcza je w osobnym zadaniu).
function fakePerformance(w, extra = {}) {
  const doc = w.document;
  w.PerformanceNavigationTiming = function PerformanceNavigationTiming() {};
  const navEntry = (o) => Object.assign(Object.create(w.PerformanceNavigationTiming.prototype), o);
  const entries = {
    navigation: [navEntry({ name: w.location.href, entryType: 'navigation', startTime: 0, fetchStart: 1, domainLookupStart: 1, domainLookupEnd: 2, connectStart: 2, connectEnd: 3, requestStart: 3, responseStart: 4, activationStart: 0, workerStart: 0, redirectStart: 0, domInteractive: 300, domContentLoadedEventStart: 350, domContentLoadedEventEnd: 360, loadEventEnd: 500, transferSize: 12000, type: 'navigate' })],
    paint: [{ name: 'first-contentful-paint', entryType: 'paint', startTime: 900 }],
    'largest-contentful-paint': [{ entryType: 'largest-contentful-paint', startTime: 3200, renderTime: 3200, loadTime: 3100, size: 320000, element: doc.getElementById('hero'), url: 'https://sklep.pl/hero.jpg', id: '' }],
    'layout-shift': [
      { entryType: 'layout-shift', startTime: 1200, value: 0.18, hadRecentInput: false, sources: [{ node: doc.getElementById('banner') }] },
      { entryType: 'layout-shift', startTime: 1500, value: 0.09, hadRecentInput: false, sources: [{ node: doc.getElementById('lead').firstChild }] },
    ],
    resource: [
      { name: 'https://sklep.pl/app.js', initiatorType: 'script', transferSize: 51200, encodedBodySize: 51000, decodedBodySize: 150000, duration: 120, startTime: 10, renderBlockingStatus: 'blocking' },
      { name: 'https://sklep.pl/style.css', initiatorType: 'link', transferSize: 0, encodedBodySize: 8000, decodedBodySize: 30000, duration: 2, startTime: 9, renderBlockingStatus: 'blocking' },
      { name: 'https://sklep.pl/hero.jpg', initiatorType: 'img', transferSize: 300000, encodedBodySize: 299000, decodedBodySize: 299000, duration: 800, startTime: 50, renderBlockingStatus: 'non-blocking' },
      { name: 'https://cdn.zewn.pl/font.woff2', initiatorType: 'css', transferSize: 0, encodedBodySize: 0, decodedBodySize: 0, duration: 30, startTime: 60 },
      { name: 'https://www.googletagmanager.com/gtm.js?id=GTM-1&token=tajny', initiatorType: 'script', transferSize: 90000, encodedBodySize: 89000, decodedBodySize: 250000, duration: 200, startTime: 70, renderBlockingStatus: 'non-blocking' },
    ],
  };
  Object.assign(entries, extra);
  w.performance.getEntriesByType = (t) => entries[t] || [];
  class FakePO {
    constructor(cb) {
      this.cb = cb;
    }
    observe({ type, buffered }) {
      if (buffered && entries[type]) setTimeout(() => this.cb({ getEntries: () => entries[type] }, this), 0);
    }
    disconnect() {}
    takeRecords() {
      return [];
    }
  }
  FakePO.supportedEntryTypes = ['navigation', 'paint', 'largest-contentful-paint', 'layout-shift', 'resource'];
  w.PerformanceObserver = FakePO;
  return entries;
}

module.exports = async function run() {
  suite('Wydajność — shared/seo/perf.js (progi, zasoby, problemy)');
  {
    const { IonSEO } = loadContentScripts('<p>x</p>', ['shared/seo/perf.js']);
    const Perf = IonSEO.Perf;
    assertDeepEqual(['LCP', 'CLS', 'INP'].map((n) => [Perf.rate(n, Perf.THRESHOLDS[n][0]), Perf.rate(n, Perf.THRESHOLDS[n][1]), Perf.rate(n, Perf.THRESHOLDS[n][1] + 1)]), [['good', 'needs-improvement', 'poor'], ['good', 'needs-improvement', 'poor'], ['good', 'needs-improvement', 'poor']], 'progi web-vitals: ≤ dobry, ≤ do poprawy, powyżej słaby (LCP 2,5/4 s, CLS 0,1/0,25, INP 200/500 ms)');
    assertEqual(Perf.rate('LCP', NaN), null, 'brak wartości → brak oceny');
    assertDeepEqual([Perf.format('LCP', 3200), Perf.format('TTFB', 412.4), Perf.format('CLS', 0.27)], ['3.20 s', '412 ms', '0.270'], 'formatowanie: s / ms / CLS bez jednostki');
    assertDeepEqual(['https://a.pl/f.woff2', 'https://a.pl/s.css?v=1', 'https://a.pl/x'].map((n, i) => Perf.typeOf({ name: n, initiatorType: ['css', 'link', 'fetch'][i] })), ['font', 'css', 'fetch'], 'typ: czcionka z CSS, styl z <link>, fetch');
    const R = Perf.summarizeResources([
      { name: 'https://a.pl/app.js', initiatorType: 'script', transferSize: 1000, encodedBodySize: 900, renderBlockingStatus: 'blocking' },
      { name: 'https://a.pl/c.css', initiatorType: 'link', transferSize: 0, encodedBodySize: 500 },
      { name: 'https://cdn.b.pl/f.woff2', initiatorType: 'css', transferSize: 0, encodedBodySize: 0 },
      { name: 'https://www.a.pl/big.jpg', initiatorType: 'img', transferSize: 300000, encodedBodySize: 299000 },
      { name: 'data:image/png;base64,AAA', initiatorType: 'img' },
    ], 'https://a.pl/strona', { transferSize: 5000 });
    assertEqual(R.count, 5, 'liczba żądań: 4 zasoby http(s) + dokument (data: pominięte)');
    assertEqual(R.bytes, 306000, 'transfer: tylko znane rozmiary (cache i brak TAO nie dodają bajtów)');
    assertTrue(R.unknownSize === 1 && R.cached === 1, 'cross-origin bez TAO = „nieznany”, transferSize 0 + encodedBodySize = „z cache”');
    assertDeepEqual(R.thirdParty.map((x) => x.host), ['cdn.b.pl'], 'domeny zewnętrzne: www tej samej domeny NIE jest zewnętrzne');
    assertTrue(R.blocking.length === 1 && R.blocking[0].url.endsWith('app.js'), 'render-blocking z renderBlockingStatus');
    assertTrue(R.heavy.length === 1 && R.largest[0].url.endsWith('big.jpg'), 'obraz > 200 KB w „ciężkich” i na górze największych');
    const A = Perf.analyze({ url: 'https://a.pl/', supported: ['layout-shift'], metrics: { LCP: { value: 4500 }, FCP: { value: 900, rating: 'good' } }, resources: [], lcpId: '0:7' });
    assertTrue(A.metrics.CLS && A.metrics.CLS.value === 0 && A.metrics.CLS.noShifts, 'CLS bez raportu przy wspieranym layout-shift = 0 (brak przesunięć)');
    assertTrue(A.findings.some((f) => f.id === 'cwv-lcp-poor' && f.elementIds[0] === '0:7') && A.findings.some((f) => f.id === 'perf-no-inp'), 'problemy: LCP słaby (z elementem do podświetlenia), brak interakcji dla INP');
  }

  suite('Wydajność — content/cwv.js z prawdziwym lib/web-vitals (attribution)');
  {
    const listeners = [];
    const chromeApi = { runtime: { getManifest: () => ({ version: '0.1.0' }), sendMessage: () => {}, onMessage: { addListener: (fn) => listeners.push(fn) } } };
    const { window: w, IonSEO } = loadContentScripts(PAGE, CONTENT_FILES, PAGE_URL, chromeApi);
    fakePerformance(w);
    // Ta sama droga co executeScript({files}) — kod w globalnym zasięgu karty.
    for (const f of ['lib/web-vitals.attribution.iife.js', 'content/cwv.js']) w.eval(fs.readFileSync(path.join(ROOT, f), 'utf8'));
    assertTrue(typeof w.webVitals.onLCP === 'function' && typeof w.webVitals.onINP === 'function', 'lib/web-vitals: globalny webVitals z onLCP/onCLS/onINP/onFCP/onTTFB');
    const ask = () => new Promise((resolve) => {
      let done = false;
      for (const fn of listeners) fn({ type: IonSEO.MSG.CWV_RESULT }, {}, (r) => { if (!done) { done = true; resolve(r); } });
      if (!done) resolve(null);
    });
    assertTrue(await waitFor(async () => { const r = await ask(); return r && r.metrics.LCP && r.metrics.CLS && r.metrics.FCP && r.metrics.TTFB; }), 'LCP, CLS, FCP i TTFB z buforowanych wpisów po wstrzyknięciu');
    const r = await ask();
    assertEqual(r.metrics.LCP.value, 3200, 'LCP = startTime wpisu (3,2 s)');
    assertEqual(r.metrics.LCP.rating, 'needs-improvement', 'ocena LCP z web-vitals: do poprawy');
    assertTrue(r.metrics.LCP.target && r.metrics.LCP.target.includes('hero') && r.metrics.LCP.url === 'https://sklep.pl/hero.jpg', 'atrybucja LCP: selektor elementu i adres zasobu');
    assertEqual(IonSEO.PageScan.resolve(r.lcpId), w.document.getElementById('hero'), 'lcpId wskazuje element LCP w rejestrze nakładki');
    assertEqual(Math.round(r.metrics.CLS.value * 100) / 100, 0.27, 'CLS = suma przesunięć w oknie sesji (0,18 + 0,09)');
    assertDeepEqual(r.clsIds.map((id) => IonSEO.PageScan.resolve(id).id), ['banner', 'lead'], 'źródła CLS: elementy (węzeł tekstowy → rodzic)');
    assertEqual(r.metrics.TTFB.value, 4, 'TTFB z navigation timing');
    assertTrue(!r.metrics.INP, 'INP bez interakcji — brak wartości (uczciwie)');
    assertTrue(r.resources.length === 5 && r.nav.transferSize === 12000, 'zasoby z Resource Timing + dokument');
    const nListeners = listeners.length;
    w.eval(fs.readFileSync(path.join(ROOT, 'content/cwv.js'), 'utf8'));
    assertEqual(listeners.length, nListeners, 'ponowne wstrzyknięcie cwv.js nie dodaje drugiego listenera (strażnik IonSEO.Cwv)');
    IonSEO.PageScan.scan({ frameId: 0 }); // nowa analiza czyści rejestr
    const r2 = await ask();
    assertEqual(IonSEO.PageScan.resolve(r2.lcpId), w.document.getElementById('hero'), 'po nowej analizie strony id LCP liczone na nowo (WeakRef)');
  }

  suite('Panel — zakładka „Wydajność” (wstrzyknięcie na żądanie, LCP/CLS, zasoby, PSI)');
  {
    const browser = createFakeBrowser({ pages: { [PAGE_URL]: { html: PAGE, setup: (w) => fakePerformance(w) } }, granted: ['https://sklep.pl/*'] });
    const tabId = await browser.openTab(PAGE_URL);
    const { doc, P, blobs, readBlob } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza strony');
    const injectedBefore = browser.stats.injections.length;
    const tw = browser.tabWindow(tabId);
    assertTrue(!tw.webVitals, 'przed otwarciem zakładki web-vitals NIE jest wstrzyknięte');
    P.switchView('perf');
    assertTrue(await waitFor(() => P.perfFor() && P.perfFor().analysis.metrics.LCP), 'otwarcie zakładki → wstrzyknięcie lib/web-vitals + cwv.js → metryki');
    assertEqual(browser.stats.injections.length, injectedBefore + 1, 'jedno wstrzyknięcie (pliki pomiaru)');
    // v1.0.1 (DN-02): metryki jako kafle — nazwa, wartość, ocena; atrybucja pod „Dlaczego?”.
    const rows = [...doc.querySelectorAll('#perf-metrics .ion-cwv-tile')].map((tile) => ['.ion-cwv-name', '.ion-cwv-value', '.ion-cwv-rating'].map((sel) => tile.querySelector(sel).textContent));
    assertDeepEqual(rows.map((r) => r[0]), ['LCP', 'CLS', 'INP', 'FCP', 'TTFB'], 'kafle: 5 metryk');
    assertTrue([...doc.querySelectorAll('#perf-metrics .ion-cwv-tile')].every((tile) => tile.querySelector('details.ion-cwv-why summary')), 'każdy kafel ma „Dlaczego?” (atrybucja zwinięta)');
    assertDeepEqual(rows[0], ['LCP', '3.20 s', 'do poprawy w tej sesji'], 'LCP 3,20 s — do poprawy (v1.6.0 F-05: „w tej sesji”)');
    assertDeepEqual(rows[1].slice(1), ['0.270', 'słaby w tej sesji'], 'CLS 0,270 — słaby (w tej sesji)');
    assertEqual(rows[2][2], 'brak interakcji', 'INP: brak interakcji');
    assertTrue([...doc.querySelectorAll('#perf-findings li')].some((li) => li.textContent.includes('CLS słabe')), 'lista problemów: CLS słabe');
    assertTrue(browser.fetchLog.length === 0 || !browser.fetchLog.some((f) => f.from === 'panel'), 'pomiar bez żądań sieciowych z panelu');
    doc.getElementById('btn-perf-lcp').click();
    assertTrue(await waitFor(() => tw.IonSEO.Highlighter.state().counts['perf-lcp'] === 1), 'Pokaż element LCP → 1 boks na stronie');
    assertTrue(await waitFor(() => doc.getElementById('btn-perf-lcp').getAttribute('aria-pressed') === 'true'), 'przycisk LCP wciśnięty');
    doc.getElementById('btn-perf-cls').click();
    assertTrue(await waitFor(() => tw.IonSEO.Highlighter.state().counts['perf-cls'] === 2 && !tw.IonSEO.Highlighter.state().counts['perf-lcp']), 'Pokaż źródła CLS → 2 boksy, LCP zgaszony (jedna grupa naraz)');
    assertTrue(await waitFor(() => P.state.highlighted === 'perf-cls'), 'panel: aktywna grupa „perf-cls”');
    doc.getElementById('btn-perf-cls').click();
    assertTrue(await waitFor(() => !tw.IonSEO.Highlighter.state().counts['perf-cls']), 'drugi klik gasi źródła CLS');
    const chips = doc.getElementById('perf-res-chips').textContent;
    assertTrue(chips.includes('Żądania: 6') && chips.includes('Rozmiar nieznany: 1') && chips.includes('Z cache: 1') && chips.includes('Blokujące: 2'), 'zasoby: 5 + dokument, nieznany (brak TAO), z cache, blokujące', chips);
    // v1.5.0 (U-13, D-179): tabele zasobów przeniesione do widoku Zasoby — w Wydajności skrót + przejście.
    const third = P.state.perf.analysis.resources.thirdParty.map((r) => r.host);
    assertDeepEqual(third, ['www.googletagmanager.com', 'cdn.zewn.pl'], 'domeny zewnętrzne (po liczbie żądań i bajtach) — w danych pomiaru');
    assertTrue(!doc.getElementById('perf-third') && !doc.getElementById('perf-largest') && !doc.getElementById('perf-blocking') && !doc.getElementById('perf-res-types'), 'U-13: bez kopii tabel z widoku Zasoby');
    assertTrue(!JSON.stringify(P.perfResourceRows()).includes('tajny'), 'adresy zasobów w eksporcie z redakcją parametrów (token=[redacted])');
    doc.getElementById('btn-perf-res-open').click();
    assertEqual(P.state.view, 'resources', 'U-13: „Otwórz Zasoby” → widok Zasoby');
    P.switchView('perf');
    const psi = doc.getElementById('perf-psi');
    assertEqual(psi.href, 'https://pagespeed.web.dev/report?url=' + encodeURIComponent(PAGE_URL), 'link PSI z adresem strony (otwiera się dopiero po kliknięciu)');
    assertTrue(psi.target === '_blank' && psi.rel.includes('noreferrer'), 'PSI w nowej karcie, noreferrer');
    doc.querySelector('[data-export-bar="perf"] [data-format="csv"]').click();
    assertTrue(await waitFor(() => blobs.length === 1), 'eksport CSV metryk');
    const csv = await readBlob(blobs[0]);
    assertTrue(csv.includes('LCP') && csv.includes('3.20 s') && csv.includes('do poprawy'), 'CSV: metryka, wartość, ocena');
    doc.querySelector('[data-export-bar="resources"] [data-format="json"]').click();
    assertTrue(await waitFor(() => blobs.length === 2), 'eksport JSON zasobów');
    const json = JSON.parse(await readBlob(blobs[1]));
    assertTrue(json.metrics.CLS.value > 0.26 && json.resources.count === 6, 'JSON: metryki + podsumowanie zasobów');
    // Nawigacja → wynik nieaktualny, kolejny pomiar bez ponownego wstrzyknięcia w nowym dokumencie.
    await P.loadForTab(tabId);
    assertTrue(!P.perfFor(), 'po ponownym wczytaniu karty wynik pomiaru wyczyszczony');
  }
};

const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
