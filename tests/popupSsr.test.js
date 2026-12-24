/*
 * Panel (v0.2.0): zakładka „SSR vs CSR” end-to-end na fałszywej przeglądarce.
 * Karty to JSDOM z PRAWDZIWYM JS fixture'ów (tests/fixtures/ssr, scripts:true),
 * content scripty i panel to prawdziwe pliki wtyczki. Sprawdza: żądania
 * (tylko po kliknięciu, tylko ta sama domena / panel po zgodzie), etykietę
 * źródła i ostrzeżenia, klasy, nakładkę z legendą i tooltipem, znaczniki w
 * Nagłówkach/Schema/Linkach/Przeglądzie/GEO, raport bota (Markdown), diff,
 * źródło vs DOM, sandbox, wariant „jak bot”, A/B, zakres elementu i PPM
 * „SSR vs CSR dla tego elementu”.
 */
const fs = require('fs');
const path = require('path');
const { suite, assertEqual, assertDeepEqual, assertTrue } = require('./helpers');
const { createFakeBrowser, waitFor, sleep } = require('./fakeBrowser');
const { bootPanel, resetListeners } = require('./popup.test.js');

const FIX = path.join(__dirname, 'fixtures', 'ssr');
const fixture = (name) => fs.readFileSync(path.join(FIX, `${name}.html`), 'utf8');

async function openFixture(browser, url) {
  const tabId = await browser.openTab(url);
  await waitFor(() => browser.tabWindow(tabId) && browser.tabWindow(tabId).__ionFixtureDone);
  return tabId;
}

module.exports = async function run() {
  suite('Panel SSR vs CSR — CSR (React-like): żądania, źródło, klasy, nakładka');
  {
    const url = 'https://sklep.test/kurtki';
    const browser = createFakeBrowser({ pages: { [url]: { html: fixture('pure-csr'), scripts: true }, 'https://sklep.test/robots.txt': { body: 'User-agent: *\nAllow: /\n' } }, granted: ['https://sklep.test/*'] });
    const tabId = await openFixture(browser, url);
    const { doc, P, blobs, readBlob, copied } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza strony (DOM po JS)');
    P.switchView('render');
    assertTrue(!doc.getElementById('render-results').classList.contains('ion-hidden') && doc.getElementById('ssr-output').classList.contains('ion-hidden'), 'zakładka SSR vs CSR: przycisk analizy, bez wyników przed kliknięciem');
    assertEqual(browser.fetchLog.length, 0, 'przed kliknięciem: zero żądań');
    // PF-02 (D-125): etapy w statusie z czasem
    const stages = [];
    const statusEl = doc.getElementById('ssr-status');
    const mo = new doc.defaultView.MutationObserver(() => stages.push(statusEl.textContent));
    mo.observe(statusEl, { childList: true, characterData: true, subtree: true });
    doc.getElementById('btn-ssr-run').click();
    assertTrue(await waitFor(() => P.ssrFor()), '„Analizuj SSR vs CSR” → wynik');
    await sleep(0);
    mo.disconnect();
    const seen = stages.map((x) => (x.match(/^Etap (\d)\/4/) || [])[1]).filter(Boolean);
    assertDeepEqual([...new Set(seen)], ['1', '2', '3', '4'], 'PF-02: status przechodzi etapy 1/4 → 4/4 (odczyt → pobieranie → parsowanie → klasyfikacja)', JSON.stringify(stages));
    assertTrue(stages.some((x) => /pobieranie surowego HTML \(jak użytkownik\) \(\d+,\d s\)/.test(x)) && /Gotowe: .* Czas: \d+,\d s\./.test(statusEl.textContent), 'etap z czasem od startu; na końcu łączny czas', statusEl.textContent);
    assertDeepEqual(browser.fetchLog.map((f) => [f.from, f.url, f.init.credentials]), [['https://sklep.test', url, 'include']], 'jedno żądanie: dokument z content scriptu, ta sama domena, „jak użytkownik”');
    assertTrue(doc.getElementById('ssr-source').textContent.includes('ponowne pobranie „jak użytkownik”'), 'etykieta źródła surowego HTML');
    assertTrue(doc.getElementById('ssr-warnings').textContent.includes('Ponowne pobranie ≠ oryginał'), 'ostrzeżenie o rozbieżności re-fetcha zawsze widoczne');
    const chips = [...doc.querySelectorAll('#ssr-chips .ion-chip')].map((c) => c.textContent);
    assertTrue(chips.includes('CSR (dodany przez JS): 10') && chips.includes('SSR zmieniony przez JS: 1'), 'liczniki klas', chips.join(' | '));
    assertTrue(doc.getElementById('ssr-metrics').textContent.includes('100%'), 'metryka: 100% słów tylko po JS');
    assertEqual(doc.getElementById('ssr-filter-origin').value, 'diff', 'v1.4.1 (U-07): domyślny filtr „tylko różnice”');
    assertEqual(doc.querySelectorAll('#ssr-table tbody tr').length, Math.min(100, P.state.ssr.result.items.filter((x) => x.origin !== 'ssr').length), 'filtr „tylko różnice”: bez elementów klasy SSR');
    doc.getElementById('ssr-filter-origin').value = 'all';
    doc.getElementById('ssr-filter-origin').dispatchEvent(new doc.defaultView.Event('change'));
    const rows = [...doc.querySelectorAll('#ssr-table tbody tr')];
    assertTrue(rows.length === P.state.ssr.result.items.length && rows.some((r) => r.textContent.includes('Kurtki przeciwdeszczowe') && r.children[0].textContent === 'CSR'), 'tabela elementów z klasą');
    doc.getElementById('ssr-filter-origin').value = 'ssr-modified';
    doc.getElementById('ssr-filter-origin').dispatchEvent(new doc.defaultView.Event('change'));
    assertDeepEqual([...doc.querySelectorAll('#ssr-table tbody tr')].map((r) => r.children[1].textContent), ['Title'], 'filtr klasy: tylko title zmieniony przez JS');
    doc.getElementById('btn-ssr-highlight').click();
    const tw = browser.tabWindow(tabId);
    assertTrue(await waitFor(() => tw.IonSEO.Highlighter.state().counts.ssr > 0 && P.state.highlighted === 'ssr'), 'nakładka klas na stronie (i odpowiedź odebrana przez panel)');
    const st = tw.IonSEO.Highlighter.state();
    assertEqual(st.counts.ssr, P.state.ssr.result.items.filter((x) => x.id && ['heading', 'link', 'image', 'text'].includes(x.kind)).length, 'boksy dla nagłówków, linków, obrazów i bloków tekstu');
    assertTrue(st.legend.ssr && st.legend.ssr.length === 1 && st.legend.ssr[0].startsWith('CSR — CSR (dodany przez JS)'), 'legenda na stronie (kolory klas z licznikami)', JSON.stringify(st.legend));
    const label = tw.IonSEO.Highlighter.labels('ssr')[0];
    assertTrue(label.textContent === 'CSR' && /CSR \(dodany przez JS\) · Nagłówek · Pewność: wysoka/.test(label.title), 'etykieta + tooltip: klasa, rodzaj, pewność', label.title);
    doc.getElementById('btn-ssr-highlight').click();
    assertTrue(await waitFor(() => !tw.IonSEO.Highlighter.state().counts.ssr && !tw.IonSEO.Highlighter.state().legend.ssr), 'wyłączenie nakładki usuwa boksy i legendę');
    assertTrue(await waitFor(() => P.state.ssr.diff && P.state.ssr.diff.result), 'diff treści policzony');
    assertTrue(doc.querySelectorAll('#ssr-diff ins').length > 0 && !doc.querySelector('#ssr-diff del'), 'diff: same wstawienia (czysty CSR)');

    suite('Panel SSR vs CSR — znaczniki w innych zakładkach (F-HDR-04, F-SCH-03, F-LNK-01, F-OVR-01)');
    assertTrue([...doc.querySelectorAll('#headings-tree .ion-origin')].map((b) => b.textContent).every((x) => x === 'CSR') && doc.querySelectorAll('#headings-tree .ion-origin').length === 2, 'Nagłówki: znacznik CSR przy H1 i H2');
    assertTrue(doc.getElementById('schema-jsonld').textContent.includes('Pochodzenie: CSR (dodany przez JS)'), 'Schema: pochodzenie JSON-LD');
    P.switchView('links');
    assertTrue([...doc.querySelectorAll('#links-table tbody tr')].every((r) => r.lastChild.textContent === 'CSR'), 'Linki: kolumna Pochodzenie');
    const dd = (label) => { const dt = [...doc.querySelectorAll('#overview-summary dt')].find((d) => d.textContent === label); return dt && dt.nextElementSibling.textContent; };
    assertEqual(dd('SSR vs CSR'), '100% słów tylko po JS · ryzyko dla botów bez JS: wysokie', 'Przegląd: wynik SSR');

    suite('Panel SSR vs CSR — raport „Co widzi bot bez JS” (F-SSR-07) i eksport');
    P.switchView('render');
    assertTrue(doc.getElementById('ssr-bot').textContent.includes('wysokie') && doc.getElementById('ssr-bot').textContent.includes('H1 jest dostępny dopiero po JS.'), 'raport bota: ryzyko wysokie z powodami');
    doc.getElementById('btn-bot-copy-md').click();
    assertTrue(await waitFor(() => copied.length), 'raport bota → schowek');
    assertTrue(copied.at(-1).startsWith(`# Co widzi bot bez JS — ${url}`) && copied.at(-1).includes('| Title | Sklep |') && copied.at(-1).includes('Ponowne pobranie ≠ oryginał'), 'Markdown: tabela bez JS / po JS i źródło z ostrzeżeniem');
    doc.getElementById('btn-bot-md').click();
    assertTrue(await waitFor(() => browser.stats.downloads.some((d) => d.filename.includes('bot-bez-js') && d.filename.endsWith('.md'))), 'raport bota → plik .md (chrome.downloads)');
    doc.querySelector('[data-export-bar="ssr"] [data-format="csv"]').click();
    assertTrue(await waitFor(() => browser.stats.downloads.some((d) => d.filename.endsWith('.csv'))), 'eksport CSV tabeli SSR');
    const csv = (await readBlob(blobs.at(-1))).replace(/^\ufeff/, '').split('\r\n');
    assertTrue(csv[0] === 'Pochodzenie;Rodzaj;Wartość;W surowym HTML;Pewność;Zmienione;Uwagi' && csv.some((l) => l.startsWith('CSR (dodany przez JS);Nagłówek;Kurtki przeciwdeszczowe')), 'CSV: kolumny i wiersze');

    suite('Panel SSR vs CSR — źródło vs DOM (F-SSR-10) i sandbox „bez JS” (F-SSR-06)');
    doc.getElementById('btn-ssr-source').click();
    assertTrue(await waitFor(() => doc.querySelectorAll('#ssr-source-view .ion-src-line').length > 0), 'widok źródło vs DOM');
    assertTrue(doc.querySelector('#ssr-source-view .ion-src-i') && doc.getElementById('ssr-source-status').textContent.includes('różniących się'), 'linie tylko w DOM oznaczone');
    doc.getElementById('ssr-source-find').value = 'Dlaczego membrana';
    doc.getElementById('btn-ssr-find').click();
    assertTrue(doc.querySelector('#ssr-source-view .ion-src-hit').textContent.includes('Dlaczego membrana') && doc.getElementById('ssr-source-status').textContent === 'Wynik 1 z 1.', '„Znajdź w źródle”: skok do linii');
    doc.getElementById('btn-ssr-sandbox').click();
    assertTrue(await waitFor(() => doc.querySelectorAll('#ssr-sandbox iframe').length === 2), 'sandbox: ramka „bez JS” i migawka DOM');
    const frames = [...doc.querySelectorAll('#ssr-sandbox iframe')];
    assertTrue(frames.every((f) => f.getAttribute('sandbox') === '' && f.getAttribute('referrerpolicy') === 'no-referrer'), 'iframe sandbox="" (bez allow-scripts), no-referrer');
    assertTrue(frames.every((f) => !/<script/i.test(f.getAttribute('srcdoc')) && f.getAttribute('srcdoc').includes(`<base href="${url}">`)), 'srcdoc bez skryptów, z <base href>');
    assertTrue(!frames[0].getAttribute('srcdoc').includes('Kurtki przeciwdeszczowe') && frames[1].getAttribute('srcdoc').includes('Kurtki przeciwdeszczowe'), 'bez JS: pusty #root; migawka DOM: treść po JS');
    assertEqual(browser.fetchLog.length, 1, 'diff, źródło i sandbox bez dodatkowych żądań z wtyczki');

    suite('Panel SSR vs CSR — wariant „jak bot” (F-SSR-09 bez UA) i GEO per element (F-IDX-06)');
    doc.getElementById('ssr-variant').value = 'bot';
    doc.getElementById('ssr-variant').dispatchEvent(new doc.defaultView.Event('change'));
    assertTrue(await waitFor(() => P.ssrFor() && P.ssrFor().variant === 'bot'), 'przełączenie na „jak bot” → nowa analiza');
    const bot = browser.fetchLog.at(-1);
    assertDeepEqual([bot.from, bot.url, bot.init.credentials], ['panel', url, 'omit'], '„jak bot”: fetch z panelu, bez cookies');
    assertTrue(doc.getElementById('ssr-warnings').textContent.includes('dają te same klasy'), 'porównanie wariantów użytkownik vs bot');
    doc.getElementById('btn-overview-http').click();
    assertTrue(await waitFor(() => P.state.http), 'sprawdzenie HTTP');
    P.switchView('indexing');
    assertTrue(doc.getElementById('idx-geo').textContent.includes('Dopasowanie per element') && doc.getElementById('idx-geo').textContent.includes('0 z 2 (0%)'), 'GEO: udział treści i linków bez JS per element (z analizy SSR)');
    resetListeners(browser);
  }

  suite('Panel SSR vs CSR — hydratacja, ponowne użycie re-fetcha, zakres elementu, PPM');
  {
    const url = 'https://sklep.test/plecak';
    const browser = createFakeBrowser({ pages: { [url]: { html: fixture('hydrate-replace'), scripts: true } }, granted: ['https://sklep.test/*'] });
    const tabId = await openFixture(browser, url);
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    doc.getElementById('btn-overview-http').click();
    assertTrue(await waitFor(() => P.state.http), '„Sprawdź HTTP i robots.txt”');
    const n = browser.fetchLog.length;
    P.switchView('render');
    doc.getElementById('btn-ssr-run').click();
    assertTrue(await waitFor(() => P.ssrFor()), 'SSR vs CSR');
    assertEqual(browser.fetchLog.length, n, 'surowy HTML z „Sprawdź HTTP” użyty ponownie — bez drugiego żądania');
    const it = (v) => P.state.ssr.result.items.find((x) => x.value === v);
    assertTrue(it('Plecak Szczyt 30 l').origin === 'ssr' && it('Cena: 179 zł').origin === 'ssr-modified' && it('Polecane dla Ciebie').origin === 'csr-added', 'hydratacja: SSR / zmieniony / CSR');
    // Zakres elementu (F-PCK-06) obejmuje SSR vs CSR.
    const tw = browser.tabWindow(tabId);
    const section = tw.document.querySelector('section');
    section.id = 'polecane';
    tw.document.querySelector('section').dispatchEvent(new tw.MouseEvent('contextmenu', { bubbles: true }));
    await P.handleMenuAction({ id: 'ssr-el-1', kind: 'ssr-element', tabId, frameId: 0, at: Date.now() });
    assertTrue(await waitFor(() => doc.getElementById('el-ssr').textContent.includes('W środku: 2 elementów, 100% słów tylko po JS')), 'PPM „SSR vs CSR dla tego elementu”: podsumowanie sekcji w karcie elementu');
    assertEqual(doc.getElementById('menu-notice-text').textContent, 'SSR vs CSR dla wskazanego elementu — wynik w karcie elementu.', 'PPM: komunikat bez „pojawi się w wersji”');
    tw.document.querySelector('.cena').dispatchEvent(new tw.MouseEvent('contextmenu', { bubbles: true }));
    await P.handleMenuAction({ id: 'ssr-el-2', kind: 'ssr-element', tabId, frameId: 0, at: Date.now() });
    assertTrue(await waitFor(() => doc.getElementById('el-ssr').textContent.includes('SSR zmieniony przez JS') && doc.getElementById('el-ssr').textContent.includes('w surowym HTML: Cena: 199 zł')), 'PPM na cenie: zmieniony przez JS, wartość z surowego HTML');
    doc.getElementById('btn-el-scope').click();
    assertTrue(await waitFor(() => P.state.scope && P.state.scope.found), 'zakres ustawiony na element');
    P.switchView('render');
    assertDeepEqual([...doc.querySelectorAll('#ssr-table tbody tr')].map((r) => r.children[2].textContent), ['Cena: 179 zł'], 'zakres elementu w SSR: tylko elementy z kontenera');
    assertTrue(doc.getElementById('ssr-scope-note').textContent.startsWith('Zakres:'), 'informacja o zakresie');
    resetListeners(browser);
  }

  suite('Panel SSR vs CSR — A/B (drugie pobranie) i Service Worker');
  {
    const url = 'https://sklep.test/spiwor';
    let n = 0;
    const ab = fixture('ab-random');
    const pages = (u) => (u === url ? { html: n++ % 2 ? ab.replace('Wariant A:', 'Wariant B:') : ab, scripts: true } : undefined);
    const browser = createFakeBrowser({ pages, granted: ['https://sklep.test/*'] });
    await openFixture(browser, url);
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza (nawigacja: wariant A)');
    P.switchView('render');
    doc.getElementById('btn-ssr-second').click();
    assertTrue(await waitFor(() => P.ssrFor() && P.ssrFor().compare.ab), 'drugie pobranie');
    assertTrue(doc.getElementById('ssr-warnings').textContent.includes('Dwa pobrania różnią się'), 'ostrzeżenie A/B');
    const unstable = P.state.ssr.result.items.filter((x) => x.unstable);
    assertTrue(unstable.length === 1 && unstable[0].confidence === 'low' && /Wariant/.test(unstable[0].value), 'baner A/B niestabilny, pewność niska');
    assertTrue([...doc.querySelectorAll('#ssr-table tbody tr.ion-row-warn')].length === 1, 'wiersz niestabilny wyróżniony');
    resetListeners(browser);
  }
  {
    const url = 'https://sw.test/';
    const browser = createFakeBrowser({ pages: { [url]: fixture('pure-ssr') }, granted: ['https://sw.test/*'] });
    const tabId = await browser.openTab(url);
    await waitFor(() => browser.tabWindow(tabId));
    Object.defineProperty(browser.tabWindow(tabId).navigator, 'serviceWorker', { value: { controller: {} }, configurable: true });
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('render');
    doc.getElementById('btn-ssr-run').click();
    assertTrue(await waitFor(() => P.ssrFor()), 'SSR vs CSR');
    assertTrue(doc.getElementById('ssr-warnings').textContent.includes('Service Worker') && P.state.ssr.result.cap === 'medium', 'strona z SW: ostrzeżenie i pewność najwyżej średnia');
    resetListeners(browser);
  }

  suite('Panel SSR vs CSR — strona-wyzwanie i „jak bot” bez stałej zgody');
  {
    const url = 'https://waf.test/';
    const challenge = '<!doctype html><html><head><title>Just a moment...</title></head><body><script src="/cdn-cgi/challenge-platform/h/b/orchestrate/jsch/v1"></script></body></html>';
    let first = true;
    const pages = (u) => {
      if (u !== url) return undefined;
      if (first) {
        first = false;
        return fixture('pure-ssr');
      }
      return { html: challenge, status: 503, headers: { 'cf-mitigated': 'challenge' } };
    };
    const browser = createFakeBrowser({ pages });
    const tabId = await browser.openTab(url);
    await waitFor(() => browser.tabWindow(tabId));
    browser.grantActiveTab(tabId);
    const { doc, P } = await bootPanel(browser);
    assertEqual(P.state.access, 'temporary', 'dostęp jednorazowy (activeTab)');
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('render');
    doc.getElementById('btn-ssr-run').click();
    assertTrue(await waitFor(() => P.ssrFor()), 'activeTab wystarcza do „jak użytkownik” (ta sama domena)');
    assertTrue(doc.getElementById('ssr-warnings').textContent.includes('stronę-wyzwanie') && P.state.ssr.result.items.every((x) => x.confidence === 'low'), 'strona-wyzwanie: błąd, pewność niska dla wszystkich');
    // v1.0.1 (MS-01, U9): „Wynik niewiarygodny” zamiast wniosków; dane surowe pod „Pokaż mimo to”.
    const unrel = doc.getElementById('ssr-unreliable');
    assertTrue(!unrel.classList.contains('ion-hidden') && unrel.textContent.includes('Wynik niewiarygodny'), 'MS-01: karta „Wynik niewiarygodny”');
    assertTrue(doc.getElementById('ssr-output').classList.contains('ion-ssr-unreliable'), 'MS-01: wnioski (ryzyko dla botów, tabela) ukryte klasą');
    assertEqual(P.ssrReliable(), null, 'MS-01: wynik nie trafia do wniosków (Przegląd, audyt, GEO)');
    // v1.6.2 (WK-09): Przegląd nie jest aktywnym widokiem — jego odświeżenie czeka w kolejce bezczynności, więc czekamy na stan, nie na zegar.
    assertTrue(P.views.overview && (await waitFor(() => doc.getElementById('overview-summary').textContent.includes('wynik niewiarygodny'), 15000)), 'MS-01: Przegląd — „wynik niewiarygodny”');
    const ssrRules = P.auditFor().results.filter((r) => r.cat === 'render');
    assertTrue(ssrRules.length && ssrRules.every((r) => r.status === 'na'), 'MS-01: reguły SSR w audycie = brak danych', ssrRules.map((r) => r.status).join(','));
    assertTrue(P.ssrJson().unreliable === true && /UWAGA/.test(P.ssrJson().warning) && /UWAGA/.test(P.botReportMarkdown()), 'MS-01: eksport z ostrzeżeniem');
    doc.getElementById('btn-ssr-show-anyway').click();
    assertTrue(!doc.getElementById('ssr-output').classList.contains('ion-ssr-unreliable') && doc.getElementById('ssr-unreliable').textContent.includes('niewiarygodnego'), '„Pokaż dane mimo to” → dane widoczne z ostrzeżeniem');
    doc.getElementById('btn-ssr-show-anyway').click();
    assertTrue(doc.getElementById('ssr-output').classList.contains('ion-ssr-unreliable'), 'ponowne kliknięcie ukrywa dane');
    const before = browser.fetchLog.length;
    doc.getElementById('ssr-variant').value = 'bot';
    doc.getElementById('ssr-variant').dispatchEvent(new doc.defaultView.Event('change'));
    assertTrue(await waitFor(() => doc.getElementById('ssr-status').textContent.includes('wymaga stałej zgody')), '„jak bot” bez stałej zgody: komunikat');
    assertTrue(!doc.getElementById('btn-ssr-allow').classList.contains('ion-hidden') && browser.fetchLog.length === before, 'przycisk „Zezwól”, zero żądań z panelu');
    doc.getElementById('btn-ssr-allow').click();
    assertTrue(await waitFor(() => P.ssrFor() && P.ssrFor().variant === 'bot'), 'po zgodzie (natywne okno) → analiza „jak bot”');
    assertDeepEqual(browser.stats.permissionRequests.at(-1), ['https://waf.test/*', 'http://waf.test/*', 'https://www.waf.test/*', 'http://www.waf.test/*'], 'zgoda w geście: host + wariant www, http+https');
    resetListeners(browser);
  }
};
