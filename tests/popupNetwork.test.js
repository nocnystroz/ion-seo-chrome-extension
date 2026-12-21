/*
 * Panel (v0.3.0): zakładka „Mapa AJAX” end-to-end na fałszywej przeglądarce
 * z PRAWDZIWYM service workerem (recorder.js), content scriptami, hookami MAIN
 * i panelem. Sprawdza: „Przeładuj z nagrywaniem” (rejestracja → reload →
 * nagranie → wyrejestrowanie), listę żądań, mapę elementów, klik żądanie ↔
 * elementy (F-NET-04), oś czasu (F-SSR-05), F-SCH-03, kartę elementu i PPM
 * „Skąd pochodzi ten element” (F-NET-03), obserwację na żywo, analizę po
 * fakcie + rekonstrukcję ciał GET (F-NET-05), storage.session (redakcja,
 * bez ciał), eksport bez ciał i z ostrzeżeniem.
 */
const fs = require('fs');
const path = require('path');
const { suite, assertEqual, assertTrue, assertDeepEqual } = require('./helpers');
const { createFakeBrowser, loadServiceWorker, waitFor, sleep } = require('./fakeBrowser');
const { bootPanel } = require('./popup.test.js');
const { API, GRAPHQL } = require('./server/ajaxServer');

const FIX = path.join(__dirname, 'fixtures', 'ajax');
const fixture = (name) => fs.readFileSync(path.join(FIX, `${name}.html`), 'utf8');

// fetch strony: dokument + API fixture'ów (Response z Node), z dziennikiem.
function pageSpec(name, log, extra = {}) {
  const html = fixture(name);
  return Object.assign({
    html,
    scripts: true,
    early(w) {
      w.fetch = async (input, init) => {
        const u = new URL(typeof input === 'string' ? input : input.url, w.location.href);
        log.push({ url: u.href, method: (init && init.method) || 'GET', credentials: init && init.credentials });
        const json = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
        if (u.pathname === '/graphql') return json(GRAPHQL);
        if (API[u.pathname]) return json(API[u.pathname]);
        if (u.pathname.startsWith('/ajax/')) return new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
        return new Response('404', { status: 404 });
      };
      if (extra.resources) w.performance.getEntriesByType = (type) => (type === 'resource' ? extra.resources(w) : []);
    },
  });
}

module.exports = async function run() {
  suite('Mapa AJAX — „Przeładuj z nagrywaniem” (GraphQL + JSON-LD)');
  {
    const url = 'https://sklep.test/ajax/graphql';
    const log = [];
    const browser = createFakeBrowser({ pages: { [url]: pageSpec('graphql', log) }, granted: ['https://sklep.test/*'] });
    const sw = loadServiceWorker(browser);
    try {
      const tabId = await browser.openTab(url);
      const { doc, P, broadcast, blobs, readBlob } = await bootPanel(browser);
      assertTrue(await waitFor(() => P.state.analysis), 'analiza strony');
      P.switchView('network');
      assertTrue(!doc.getElementById('network-results').classList.contains('ion-hidden') && doc.getElementById('net-output').classList.contains('ion-hidden'), 'zakładka Mapa AJAX: przyciski, bez wyników przed kliknięciem');
      log.length = 0;
      doc.getElementById('btn-net-record').click();
      assertTrue(await waitFor(() => browser.stats.reloads.includes(tabId)), 'klik → REC_START → rejestracja skryptów i tabs.reload');
      const regs = browser.stats.registrations.map((r) => r.id);
      assertDeepEqual(regs, ['ion-seo-rec-iso', 'ion-seo-rec-main'], 'rejestracja ISOLATED + MAIN (document_start)');
      assertTrue(await waitFor(() => browser.tabWindow(tabId) && browser.tabWindow(tabId).__ionFixtureDone), 'strona po przeładowaniu wyrenderowana (z hookami)');
      assertTrue(await waitFor(async () => (await browser.api.scripting.getRegisteredContentScripts()).length === 0), 'po REC_HELLO: brak zarejestrowanych skryptów');
      broadcast({ type: P.MSG.TAB_UPDATED, tabId, active: true });
      assertTrue(await waitFor(() => P.state.net && P.state.net.mode === 'record', 4000), 'panel przejął nagranie po przeładowaniu');
      assertTrue(await waitFor(() => doc.getElementById('net-live-state').textContent.startsWith('Nagrywanie:')), 'stan nagrania na żywo (czas, żądania, mutacje)');
      doc.getElementById('btn-net-stop').click();
      assertTrue(await waitFor(() => P.netFor(), 4000), '„Zakończ i analizuj” → mapa AJAX');
      const tw = browser.tabWindow(tabId);
      assertTrue(tw.fetch.toString().includes('log.push'), 'po zakończeniu hook fetch zdjęty (oryginał strony)');
      assertDeepEqual(log.map((x) => [new URL(x.url).pathname, x.method]), [['/graphql', 'POST'], ['/ajax/graphql', 'GET']], 'żądania: GraphQL strony (1×) + jeden re-fetch dokumentu do SSR vs CSR');
      const n = P.netFor();
      const g = n.records.find((r) => /graphql/.test(r.url));
      assertTrue(g && g.source === 'hook' && g.gql.op === 'Produkt' && g.headers.authorization === '[redacted]', 'rejestr: GraphQL z hooka, operacja, Authorization zredagowany');
      const rows = [...doc.querySelectorAll('#net-table tbody tr')];
      assertTrue(rows.some((r) => r.textContent.includes('POST /graphql')), 'tabela żądań: POST /graphql');
      const map = [...doc.querySelectorAll('#net-map-table tbody tr')].map((r) => r.textContent);
      assertTrue(map.some((x) => x.includes('Namiot Szczyt 2-osobowy') && x.includes('POST /graphql') && x.includes('T1 dopasowanie treści')), 'mapa: H1 ← POST /graphql (T1)');
      assertTrue(n.result.items.filter((x) => x.attribution).every((x) => /graphql/.test(n.records.find((r) => r.id === x.attribution.requestId).url)), 'wszystkie przypisania wskazują GraphQL');
      assertTrue(doc.getElementById('net-summary').textContent.includes('nagranie od pierwszego bajtu') && doc.getElementById('net-summary').textContent.includes('nie dowód przyczynowy'), 'podsumowanie: źródło i ograniczenia zawsze widoczne');
      assertTrue(doc.querySelectorAll('#net-timeline .ion-tl-bar.req').length >= 1 && doc.querySelectorAll('#net-timeline .ion-tl-bar.el').length >= 2, 'oś czasu F-SSR-05: żądania i elementy');

      suite('Mapa AJAX — klik żądanie ↔ elementy (F-NET-04), Schema (F-SCH-03), karta elementu (F-NET-03)');
      rows.find((r) => r.textContent.includes('POST /graphql')).click();
      assertTrue(await waitFor(() => tw.IonSEO.Highlighter.state().counts.net >= 2), 'klik w żądanie → podświetlenie wypełnionych elementów na stronie');
      assertTrue(doc.getElementById('net-detail').textContent.includes('Wypełnione elementy') && doc.getElementById('net-detail').textContent.includes('[redacted]'), 'szczegóły żądania: elementy, nagłówki zredagowane');
      assertTrue(await waitFor(() => doc.getElementById('schema-jsonld').textContent.includes('Dane z żądania: POST /graphql')), 'Schema: JSON-LD ← żądanie (F-SCH-03; widok ukryty renderuje się w czasie bezczynności — PF-01)');
      const h1 = tw.document.querySelector('h1');
      P.onElementPicked(tw.IonSEO.Content.describeElement(h1), 0);
      assertTrue(await waitFor(() => doc.getElementById('el-source').textContent.includes('POST /graphql')), 'karta elementu: „Skąd pochodzi” → POST /graphql');
      assertTrue(doc.querySelector('#el-source mark') && doc.querySelector('#el-source mark').textContent.toLowerCase().includes('namiot'), 'fragment odpowiedzi z zaznaczonym dopasowaniem');

      suite('Mapa AJAX — prywatność: storage.session i eksport');
      const saved = browser.session.data[P.IonSEO ? '' : `ionseo_rec_${tabId}`] || browser.session.data[`ionseo_rec_${tabId}`];
      assertTrue(saved && saved.state === 'done' && saved.records.some((r) => /graphql/.test(r.url) && typeof r.body === 'string'), 'nagranie w storage.session (z ciałami — ustawienie domyślne)');
      assertTrue(!Object.keys(browser.local.data).some((k) => /rec|net/.test(k)) && !JSON.stringify(browser.local.data).includes('Namiot'), 'nic z nagrania w storage.local');
      doc.querySelector('[data-export-bar="network"] [data-format="csv"]').click();
      assertTrue(await waitFor(() => browser.stats.downloads.some((d) => d.filename.endsWith('.csv'))), 'eksport CSV żądań');
      const csv = await readBlob(blobs.at(-1));
      assertTrue(csv.includes('/graphql') && !csv.includes('Dwupowłokowy'), 'CSV bez ciał odpowiedzi (domyślnie)');
      assertTrue(doc.querySelector('#view-network .ion-finding.warning').textContent.includes('dane osobowe'), 'ostrzeżenie przed eksportem widoczne');
      doc.getElementById('net-export-bodies').checked = true;
      doc.querySelector('[data-export-bar="network"] [data-format="json"]').click();
      assertTrue(await waitFor(() => browser.stats.downloads.filter((d) => d.filename.endsWith('.json')).length === 1), 'eksport JSON');
      const json = JSON.parse(await readBlob(blobs.at(-1)));
      assertTrue(json.bodiesIncluded && json.requests.some((r) => (r.body || '').includes('Dwupowłokowy')) && json.elements.some((e) => e.attribution), 'JSON z ciałami tylko po świadomym zaznaczeniu');
      doc.getElementById('net-save-bodies').checked = false;
      doc.getElementById('net-save-bodies').dispatchEvent(new doc.defaultView.Event('change'));
      assertTrue(await waitFor(() => browser.local.data.ionseo_settings && browser.local.data.ionseo_settings.recBodies === false), 'wyłączenie zapisu ciał zapisane w ustawieniach');
      doc.getElementById('btn-net-analyze').click();
      assertTrue(await waitFor(() => browser.session.data[`ionseo_rec_${tabId}`].bodiesSaved === false), 'ponowna analiza: zapis bez ciał');
      assertTrue(!JSON.stringify(browser.session.data[`ionseo_rec_${tabId}`].records).includes('Dwupowłokowy'), 'storage.session bez ciał odpowiedzi');
    } finally {
      sw.cleanup();
    }
  }

  suite('Mapa AJAX — obserwacja na żywo (lazy-load po przewinięciu)');
  {
    const url = 'https://sklep.test/ajax/lazy-scroll';
    const log = [];
    const browser = createFakeBrowser({ pages: { [url]: pageSpec('lazy-scroll', log) }, granted: [] });
    const tabId = await browser.openTab(url);
    browser.grantActiveTab(tabId);
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis) && P.state.access === 'temporary', 'analiza z grantu activeTab (bez stałej zgody)');
    P.switchView('network');
    doc.getElementById('btn-net-live').click();
    assertTrue(await waitFor(() => P.state.net && P.state.net.mode === 'live'), '„Obserwuj na żywo” działa bez stałej zgody (etap 2)');
    assertDeepEqual(browser.stats.mainWorld, [url], 'hooki MAIN wstrzyknięte przez executeScript({world:"MAIN"}) — jeden raz');
    const tw = browser.tabWindow(tabId);
    tw.dispatchEvent(new tw.Event('scroll'));
    assertTrue(await waitFor(() => tw.__ionFixtureDone), 'lazy-load po przewinięciu');
    doc.getElementById('btn-net-stop').click();
    assertTrue(await waitFor(() => P.netFor(), 4000), 'zatrzymanie → mapa');
    const n = P.netFor();
    const att = n.result.items.filter((x) => x.attribution);
    assertTrue(att.length === 3 && att.every((x) => /strona\/2/.test(n.records.find((r) => r.id === x.attribution.requestId).url)), '3 nowe elementy listy ← GET /api/strona/2');
    assertTrue(n.result.items.filter((x) => x.origin === 'ssr').every((x) => !x.attribution), 'elementy z HTML bez atrybucji');
    assertTrue(doc.getElementById('net-timeline').textContent.includes('od chwili włączenia obserwacji'), 'oś czasu: tylko od włączenia obserwacji (uczciwa etykieta)');
  }

  suite('Mapa AJAX — po fakcie: Resource Timing + rekonstrukcja GET (F-NET-05), PPM „Skąd pochodzi”');
  {
    const url = 'https://sklep.test/ajax/prefetch-unused';
    const log = [];
    const resources = (w) => [
      { name: 'https://sklep.test/api/prefetch-nieuzywane', initiatorType: 'fetch', startTime: 5, responseStart: 8, responseEnd: 9, duration: 4, decodedBodySize: 120, transferSize: 300 },
      { name: 'https://sklep.test/api/uzywane', initiatorType: 'fetch', startTime: 45, responseStart: 50, responseEnd: 52, duration: 7, decodedBodySize: 140, transferSize: 320 },
      { name: 'https://www.google-analytics.com/g/collect?v=2', initiatorType: 'xmlhttprequest', startTime: 60, responseEnd: 70, duration: 10 },
    ];
    const browser = createFakeBrowser({ pages: { [url]: pageSpec('prefetch-unused', log, { resources }) }, granted: ['https://sklep.test/*'] });
    const tabId = await browser.openTab(url);
    await waitFor(() => browser.tabWindow(tabId) && browser.tabWindow(tabId).__ionFixtureDone);
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('network');
    log.length = 0;
    doc.getElementById('btn-net-analyze').click();
    assertTrue(await waitFor(() => P.netFor()), '„Analizuj mapę AJAX” po fakcie');
    const n = P.netFor();
    assertTrue(n.mode === 'after' && n.records.every((r) => r.source === 'resource-timing'), 'rejestr z Resource Timing (żądania sprzed wstrzyknięcia, bez ciał)');
    assertEqual(n.result.stats.attributed, 0, 'bez ciał brak przypisań (T4 wymaga czasu pojawienia się)');
    assertTrue(doc.getElementById('net-summary').textContent.includes('analiza po fakcie'), 'etykieta: analiza po fakcie');
    const list = doc.getElementById('net-reconstruct-list').textContent;
    assertTrue(list.includes('/api/uzywane') && list.includes('/api/prefetch-nieuzywane') && !list.includes('google-analytics'), 'lista do rekonstrukcji (potwierdzenie przed żądaniem), bez trackera analityki');
    assertEqual(log.filter((x) => /\/api\//.test(x.url)).length, 0, 'przed kliknięciem „Pobierz ponownie” zero żądań do API');
    doc.getElementById('btn-net-reconstruct').click();
    assertTrue(await waitFor(() => P.netFor() && P.netFor().result.stats.attributed > 0), 'rekonstrukcja → przypisania T1');
    assertDeepEqual(log.filter((x) => /\/api\//.test(x.url)).map((x) => [new URL(x.url).pathname, x.method, x.credentials]), [['/api/prefetch-nieuzywane', 'GET', 'include'], ['/api/uzywane', 'GET', 'include']], 'ponowne GET z content scriptu (ta sama domena), bez trackera');
    const n2 = P.netFor();
    const att = n2.result.items.filter((x) => x.attribution);
    assertTrue(att.every((x) => /\/api\/uzywane$/.test(n2.records.find((r) => r.id === x.attribution.requestId).url) && x.attribution.confidence !== 'high'), 'elementy ← /api/uzywane; bez czasu pojawienia się pewność co najwyżej „średnia”; nieużyty prefetch bez przypisań');
    assertTrue(doc.getElementById('net-table').textContent.includes('odtworzone'), 'tabela: oznaczenie „odtworzone”');

    // PPM „Skąd pochodzi ten element” na <p> z treścią z API.
    const tw = browser.tabWindow(tabId);
    const p = tw.document.querySelector('main p');
    p.dispatchEvent(new tw.MouseEvent('contextmenu', { bubbles: true }));
    const action = { id: 'element-source:1', kind: 'element-source', tabId, frameId: 0, at: Date.now() };
    await P.handleMenuAction(action);
    assertTrue(await waitFor(() => doc.getElementById('el-source').textContent.includes('/api/uzywane')), 'PPM „Skąd pochodzi ten element” → karta elementu z żądaniem');
    assertEqual(doc.getElementById('menu-notice-text').textContent, 'Skąd pochodzi element — zobacz kartę elementu.', 'PPM: komunikat bez „pojawi się w wersji”');
  }
};
