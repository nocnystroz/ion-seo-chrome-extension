/*
 * Smoke + integracja panelu bocznego: PRAWDZIWY popup.html z modułami w jsdom
 * na fałszywej przeglądarce (karty to osobne JSDOM z prawdziwymi content
 * scriptami). Sprawdza: bramkę prywatności, banery dostępu (stała zgoda /
 * activeTab / brak / ukryty URL / niewspierana strona), ⤢ z ?tabId=,
 * stopkę, picker end-to-end, akcje PPM (dokładnie raz, TTL, z zamkniętym
 * panelem), przypiętą pełną kartę, język EN.
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertDeepEqual, assertTrue } = require('./helpers');
const { createFakeBrowser, waitFor, sleep, addWebApis } = require('./fakeBrowser');

const ROOT = path.join(__dirname, '..');

const PAGE = `<html><body><header><nav><a href="/kontakt" class="nav-link">Kontakt</a></nav></header>
  <main><h1 id="h1">Buty do biegania</h1><p class="lead">Najlepsze <b>buty</b> na asfalt.</p>
  <img id="img" src="/b.jpg" alt="But"></main></body></html>`;

async function bootPanel(browser, { search = '', width = 400, accepted = true, lang } = {}) {
  if (accepted) browser.local.data.ionseo_privacy_accepted = true;
  if (lang) browser.local.data.ionseo_settings = { lang };
  const html = fs.readFileSync(path.join(ROOT, 'popup/popup.html'), 'utf8');
  const dom = new JSDOM(html, {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    url: 'chrome-extension://test/popup/popup.html' + search,
  });
  const w = dom.window;
  Object.defineProperty(w, 'innerWidth', { value: width, configurable: true });
  w.chrome = browser.api;
  addWebApis(w);
  w.fetch = browser.panelFetch;
  const copied = [];
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async (v) => copied.push(v) }, configurable: true });
  const blobs = [];
  const revoked = [];
  w.URL.createObjectURL = (b) => { blobs.push(b); return `blob:panel/${blobs.length}`; };
  w.URL.revokeObjectURL = (u) => revoked.push(u);
  // Każde new Image() w panelu = żądanie sieciowe (D-23) — liczymy je.
  const images = [];
  const NativeImage = w.Image;
  w.Image = function () { const i = new NativeImage(); images.push(i); return i; };
  const scripts = [...w.document.querySelectorAll('script')].map((s) => s.getAttribute('src'));
  for (const src of scripts) w.eval(fs.readFileSync(path.resolve(path.join(ROOT, 'popup'), src), 'utf8'));
  // jsdom sam odpala DOMContentLoaded (raz) — czekamy na start aplikacji.
  await waitFor(() => w.IonPanel && w.IonPanel.ready);
  const mode = await w.IonPanel.ready;
  await sleep(10);
  const broadcast = (msg) => {
    for (const fn of [...browser.listeners.runtime]) fn(msg, { id: 'sw' }, () => {});
  };
  const readBlob = (b, asBuffer) => new Promise((resolve) => {
    const r = new w.FileReader();
    r.onload = () => resolve(r.result);
    if (asBuffer) r.readAsArrayBuffer(b);
    else r.readAsText(b);
  });
  return { w, doc: w.document, P: w.IonPanel, mode, copied, broadcast, blobs, revoked, images, readBlob };
}

function resetListeners(browser) {
  browser.listeners.runtime.length = 0;
}

module.exports = async function run() {
  suite('Panel — bramka prywatności');
  {
    const browser = createFakeBrowser({ pages: { 'https://sklep.pl/': PAGE }, granted: ['https://sklep.pl/*'] });
    await browser.openTab('https://sklep.pl/');
    const { doc, mode } = await bootPanel(browser, { accepted: false });
    assertEqual(mode, 'privacy-gate', 'pierwsze uruchomienie → bramka prywatności');
    assertEqual(doc.querySelector('.ion-privacy-gate h2').textContent, 'Zanim zaczniesz', 'bramka: napisy z strings.js');
    assertTrue(!doc.getElementById('access-banner'), 'przed akceptacją aplikacja nie startuje');
    doc.getElementById('btn-privacy-accept').click();
    assertTrue(await waitFor(() => doc.getElementById('access-banner')), 'po akceptacji start aplikacji');
    assertEqual(browser.local.data.ionseo_privacy_accepted, true, 'akceptacja zapisana w storage.local');
    assertTrue(!doc.querySelector('.ion-privacy-gate'), 'bramka znika');
  }

  suite('Panel — stała zgoda, layout, ⤢, stopka');
  {
    const browser = createFakeBrowser({ pages: { 'https://sklep.pl/': PAGE }, granted: ['https://sklep.pl/*'] });
    const tabId = await browser.openTab('https://sklep.pl/');
    const { doc, P } = await bootPanel(browser);
    assertEqual(P.state.access, 'granted', 'domena ze zgodą → access=granted');
    assertTrue(doc.querySelector('#access-banner .ion-banner.ok').textContent.includes('sklep.pl'), 'baner „Stały dostęp: sklep.pl”');
    assertTrue(P.state.contentReady, 'content script wstrzyknięty i odpowiada na PING');
    assertEqual(doc.getElementById('overview-url').textContent, 'https://sklep.pl/', 'Przegląd: adres karty');
    assertDeepEqual([...doc.querySelectorAll('.ion-view')].map((s) => s.id.replace('view-', '')), ['overview', 'audit', 'report', 'headings', 'links', 'images', 'schema', 'http', 'indexing', 'content', 'render', 'network', 'perf', 'resources', 'cache', 'cookies', 'serp', 'batch', 'tech', 'har', 'privacy', 'tools', 'element'], 'widoki (kolejność w DOM): Przegląd, Audyt, Raport, Nagłówki, Linki, Obrazy, Schema, HTTP, Indeksacja, Treść, SSR vs CSR, Mapa AJAX, Wydajność, Zasoby, Cache, Ciasteczka, SERP (v1.4.0), Lista URL, HAR, Prywatność, Narzędzia, Element');
    assertTrue(!doc.getElementById('view-overview').classList.contains('ion-hidden'), 'domyślnie widoczny Przegląd');
    P.switchView('element');
    assertTrue(doc.getElementById('view-overview').classList.contains('ion-hidden') && !doc.getElementById('view-element').classList.contains('ion-hidden'), 'przełączanie zakładek');
    const fsBtn = doc.querySelector('.ion-fullscreen-btn');
    assertTrue(!!fsBtn, 'w panelu jest przycisk ⤢');
    fsBtn.click();
    await sleep(10);
    assertEqual(browser.stats.created.at(-1), `chrome-extension://test/popup/popup.html?tabId=${tabId}`, '⤢ otwiera pełną kartę z ?tabId= karty docelowej');
    const links = [...doc.querySelectorAll('.ion-footer-links:not(.ion-footer-report) a')];
    assertDeepEqual(links.map((a) => a.textContent), ['Buy me a coffee ☕', 'Website', 'LinkedIn'], 'stopka: Buy me a coffee, Website, LinkedIn');
    assertEqual(links[0].href, 'https://buymeacoffee.com/m.slawinski', 'link Buy me a coffee');
    assertTrue(links[1].href.startsWith('https://ion301.com/') && links[1].href.includes('utm_source=ion-seo'), 'Website z utm_source=ion-seo');
    assertTrue(links.every((a) => a.target === '_blank' && a.rel.includes('noopener')), 'linki w nowej karcie, noopener');
    const report = [...doc.querySelectorAll('.ion-footer-report a')];
    assertTrue(report.length === 3 && report.shift().href.endsWith('/reviews') && report[0].href.startsWith('https://github.com/nocnystroz/ion-seo-chrome-extension/issues/new?') && report[1].href === 'https://ion301.com/pl/kontakt/', 'stopka: zgłoszenie błędu i kontakt z autorem');
    const issue = new URL(report[0].href).searchParams;
    assertTrue(/Ion SEO/.test(issue.get('title')) && /Ion SEO|Wersja|Version/.test(issue.get('title') + issue.get('body')) && !/example|https?:\/\//.test(issue.get('body')), 'zgłoszenie: wersja w treści, bez adresu strony');
    assertTrue(doc.querySelector('.ion-footer').textContent.includes('Built by Michael Slawinski'), '„Built by Michael Slawinski”');

    suite('Panel — picker end-to-end (panel → content → panel)');
    doc.getElementById('btn-pick').click();
    const tw = browser.tabWindow(tabId);
    assertTrue(await waitFor(() => tw.IonSEO.Overlay.isActive()), 'klik „Wskaż element” uruchamia picker na stronie');
    const injBefore = browser.stats.injections.length;
    assertTrue((await P.injectContent(tabId, 0)) && browser.stats.injections.length === injBefore && tw.IonSEO.Overlay.isActive(), 'działający content script nie jest wstrzykiwany ponownie (np. przez drugi panel) — picker trwa');
    assertTrue(!doc.getElementById('btn-pick-cancel').classList.contains('ion-hidden'), 'widoczny przycisk Anuluj');
    const h1 = tw.document.getElementById('h1');
    tw.document.elementFromPoint = () => h1;
    h1.dispatchEvent(new tw.MouseEvent('click', { bubbles: true, cancelable: true }));
    assertTrue(await waitFor(() => !doc.getElementById('element-card').classList.contains('ion-hidden')), 'karta elementu pokazana po wyborze');
    assertEqual(doc.getElementById('el-tag').textContent, 'h1', 'karta: tag');
    assertEqual(doc.getElementById('el-selector').textContent, '#h1', 'karta: selektor CSS');
    assertEqual(doc.getElementById('el-xpath').textContent, '//*[@id="h1"]', 'karta: XPath');
    assertEqual(doc.getElementById('el-text').textContent, 'Buty do biegania', 'karta: tekst');
    assertTrue(browser.session.data[`ionseo_tab_${tabId}`].picked.tag === 'h1', 'wybór zapisany per karta w storage.session');
    doc.querySelector('[data-copy="el-selector"]').click();
    await sleep(5);
    assertEqual(doc.getElementById('copy-status').textContent, 'Skopiowano.', 'Kopiuj → schowek');

    suite('Panel — akcje PPM (dokładnie raz, TTL)');
    const { broadcast } = { broadcast: (msg) => { for (const fn of [...browser.listeners.runtime]) fn(msg, { id: 'sw' }, () => {}); } };
    const action = { id: 'analyze-selection:x:1', kind: 'analyze-selection', tabId, frameId: 0, selectionText: 'Ala ma kota', at: Date.now() };
    await browser.api.storage.session.set({ ionseo_menu_pending: action });
    broadcast({ type: P.MSG.MENU_ACTION, action });
    broadcast({ type: P.MSG.MENU_ACTION, action });
    await sleep(20);
    await P.consumePendingMenuAction();
    assertEqual(P.menuLog.filter((id) => id === action.id).length, 1, 'ta sama akcja z broadcastu ×2 i storage → wykonana raz');
    assertEqual(doc.getElementById('selection-text').textContent, 'Ala ma kota', 'zaznaczony tekst z menu w karcie „Zaznaczony tekst”');
    assertEqual(doc.getElementById('selection-stats').textContent, '11 znaków · 3 słowa', 'statystyki zaznaczenia');
    assertTrue(doc.getElementById('menu-notice').classList.contains('ion-hidden'), 'v0.1.4: akcja z zaznaczenia działa w pełni (bez komunikatu „pojawi się w wersji”)');
    assertTrue([...doc.querySelectorAll('#selection-ngrams tbody tr')].map((r) => r.firstChild.textContent).includes('kota'), 'n-gramy zaznaczenia w karcie (stop-słowa „ma” pominięte)');
    assertTrue(await waitFor(() => !browser.session.data.ionseo_menu_pending), 'wykonana akcja usunięta ze storage.session');
    const old = { ...action, id: 'stara', at: Date.now() - 61000 };
    assertEqual(await P.handleMenuAction(old), null, 'akcja starsza niż 60 s (TTL) pominięta');
    assertEqual(await P.handleMenuAction({ id: 'z', kind: 'nieznana', tabId, at: Date.now() }), null, 'nieznany kind pominięty');
    await P.handleMenuAction({ id: 'l1', kind: 'check-link', tabId, linkUrl: 'https://cel.pl/', at: Date.now() });
    assertTrue(doc.getElementById('urlcheck-url').textContent === 'https://cel.pl/' && !doc.getElementById('btn-urlcheck-allow').classList.contains('ion-hidden'), 'v0.4.0: „Sprawdź ten link” w innej domenie bez zgody → adres w karcie i „Zezwól i sprawdź” (bez żądania)');
    assertTrue(!browser.fetchLog.some((f) => f.url.startsWith('https://cel.pl')), 'bez zgody zero żądań do cel.pl');
    // PPM na elemencie (content script był na stronie w chwili PPM).
    tw.document.getElementById('img').dispatchEvent(new tw.MouseEvent('contextmenu', { bubbles: true }));
    await P.handleMenuAction({ id: 's1', kind: 'ssr-element', tabId, frameId: 0, at: Date.now() });
    assertEqual(doc.getElementById('el-tag').textContent, 'img', 'PPM „SSR vs CSR dla tego elementu”: karta klikniętego obrazu');
    await P.handleMenuAction({ id: 'p1', kind: 'pick', tabId, frameId: 0, at: Date.now() });
    assertTrue(await waitFor(() => tw.IonSEO.Overlay.isActive()), 'PPM „Wskaż element” uruchamia picker');
    tw.document.body.dispatchEvent(new tw.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assertTrue(await waitFor(() => doc.getElementById('pick-status').textContent === 'Anulowano wskazywanie.'), 'Esc na stronie → panel: „Anulowano”');
    resetListeners(browser);
  }

  suite('Panel — analiza strony: Przegląd i Nagłówki (v0.1.1)');
  {
    const FIX = fs.readFileSync(path.join(ROOT, 'tests/fixtures/onpage/basic.html'), 'utf8');
    const url = 'https://biegacz.pl/buty/asfalt/';
    const browser = createFakeBrowser({ pages: { [url]: FIX }, granted: ['https://biegacz.pl/*'] });
    const tabId = await browser.openTab(url);
    const { doc, P, copied, broadcast } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'po otwarciu panelu z dostępem analiza rusza sama (D-21)');
    assertTrue(!doc.getElementById('overview-results').classList.contains('ion-hidden'), 'Przegląd: wyniki widoczne');
    const summary = [...doc.querySelectorAll('#overview-summary dt')].map((d) => d.textContent);
    assertDeepEqual(summary.slice(0, 8), ['Audyt on-page', 'Indeksowalność (Googlebot)', 'Status HTTP', 'X-Robots-Tag', 'Title', 'Description', 'Meta robots', 'Canonical'], 'podsumowanie: audyt (v0.5.0), werdykt, status, X-Robots-Tag, title, description, robots, canonical…');
    const dds0 = [...doc.querySelectorAll('#overview-summary dd')].map((d) => d.textContent);
    assertTrue(/^\d+\/100 \(ogólny\) · błędy: \d+ · ostrzeżenia: \d+ · sprawdzono \d+ z \d+ reguł$/.test(dds0[0]), 'Przegląd: wynik audytu z profilem i pokryciem (v1.4.1, F-02a)', dds0[0]);
    const dds = dds0.slice(1);
    assertEqual(dds[0], 'indeksowalna — wstępnie, bez sprawdzenia HTTP i robots.txt', 'werdykt bez pobrania HTTP: częściowy (tylko DOM)');
    assertEqual(dds[1], '— (nie pobrano)', 'status HTTP: nie pobrano (żądanie tylko po kliknięciu)');
    assertTrue(dds[3].startsWith('Buty do biegania po asfalcie – sklep Biegacz.pl') && dds[3].includes('47 znaków'), 'title z długością w znakach i px');
    assertTrue(dds[6].startsWith('na siebie'), 'canonical: na siebie');
    assertEqual(browser.fetchLog.length, 0, 'sama analiza nie wysyła żądań sieciowych (D-21/D-32)');
    assertTrue(dds0[summary.indexOf('CMS / framework')].includes('WordPress'), 'CMS: WordPress');
    assertEqual(doc.querySelector('#serp-preview .ion-serp-url').textContent, 'biegacz.pl › buty › asfalt', 'podgląd SERP: ścieżka');
    assertEqual(doc.querySelector('#serp-preview .ion-serp-title').textContent, 'Buty do biegania po asfalcie – sklep Biegacz.pl', 'podgląd SERP: tytuł bez obcięcia');
    // v1.5.0 (U-09, D-178): karta „Problemy” domyślnie ukryta (jedna lista: „Do poprawy”).
    assertTrue(P.allFindings(P.state.analysis).length === 0 && doc.querySelector('[data-ov="findings"]').classList.contains('ion-hidden'), 'poprawna strona: brak problemów; karta „Problemy” domyślnie ukryta');
    assertTrue(doc.getElementById('analyze-status').textContent.startsWith('Przeanalizowano'), 'status analizy');
    doc.querySelector('#overview-summary dt[data-goto="headings"]').click();
    assertEqual(P.state.view, 'headings', 'klik w wiersz H1 → zakładka Nagłówki');
    assertDeepEqual([...doc.querySelectorAll('#headings-counts .ion-chip')].map((c) => c.textContent).slice(0, 3), ['H1: 1', 'H2: 2', 'H3: 1'], 'liczniki H1–H6');
    const rows = [...doc.querySelectorAll('#headings-tree .ion-hrow')];
    assertDeepEqual(rows.map((r) => r.querySelector('.ion-htag').textContent), ['H1', 'H2', 'H3', 'H2'], 'drzewo: 4 nagłówki');
    assertTrue(rows[2].parentNode.parentNode === rows[1], 'drzewo: H3 zagnieżdżony pod H2');
    const tw = browser.tabWindow(tabId);
    const h3 = tw.document.querySelector('h3');
    let scrolled = false;
    h3.scrollIntoView = () => { scrolled = true; };
    rows[2].querySelector('.ion-hline').click();
    assertTrue(await waitFor(() => scrolled), 'klik w wiersz → przewinięcie strony do nagłówka');
    doc.getElementById('btn-headings-highlight').click();
    assertTrue(await waitFor(() => tw.IonSEO.Highlighter.state().counts.headings === 4), 'Podświetl → 4 boksy na stronie (nakładka)');
    await waitFor(() => doc.getElementById('btn-headings-highlight').textContent === '✖ Wyłącz podświetlenie'); // odpowiedź karty dociera do panelu po boksach na stronie
    assertEqual(doc.getElementById('btn-headings-highlight').textContent, '✖ Wyłącz podświetlenie', 'przełącznik zmienia napis');
    P.switchView('overview');
    broadcast({ type: P.MSG.ELEMENT_CLICKED, id: rows[3].dataset.elId, group: 'headings' });
    assertEqual(P.state.view, 'overview', 'ELEMENT_CLICKED spoza karty docelowej ignorowane');
    for (const fn of [...browser.listeners.runtime]) fn({ type: P.MSG.ELEMENT_CLICKED, id: rows[3].dataset.elId, group: 'headings' }, { tab: { id: tabId }, frameId: 0 }, () => {});
    assertTrue(P.state.view === 'headings' && rows[3].classList.contains('ion-flash'), 'klik w etykietę na stronie → zakładka Nagłówki i mignięcie wiersza');
    doc.getElementById('btn-headings-highlight').click();
    assertTrue(await waitFor(() => !('headings' in tw.IonSEO.Highlighter.state().counts)), 'ponowny klik wyłącza podświetlenie');
    doc.getElementById('btn-headings-copy-md').click();
    await sleep(5);
    assertTrue(copied.at(-1).startsWith('Title: Buty do biegania') && copied.at(-1).includes('  - H2: Jak wybrać buty?'), 'Kopiuj Markdown: title + drzewo H1–H6');
    doc.getElementById('btn-headings-copy-tsv').click();
    await sleep(5);
    assertTrue(copied.at(-1).startsWith('level\ttext\ntitle\t'), 'Kopiuj TSV');

    suite('Panel — PPM „Analizuj stronę” i karta elementu z SEO');
    tw.document.querySelector('h1').textContent = 'Nowy nagłówek po zmianie';
    await P.handleMenuAction({ id: 'ap1', kind: 'analyze-page', tabId, frameId: 0, at: Date.now() });
    assertEqual(P.state.view, 'overview', 'PPM „Analizuj stronę” → zakładka Przegląd');
    assertTrue(P.state.analysis.headings.headings[0].text === 'Nowy nagłówek po zmianie', 'PPM wykonał nową analizę (świeży DOM)');
    assertTrue(!doc.getElementById('menu-notice-text').textContent.includes('0.1.1'), 'bez komunikatu „pojawi się w wersji”');
    const main = tw.document.querySelector('main');
    main.dispatchEvent(new tw.MouseEvent('contextmenu', { bubbles: true }));
    await P.handleMenuAction({ id: 'pk2', kind: 'ssr-element', tabId, frameId: 0, at: Date.now() });
    const seo = [...doc.querySelectorAll('#el-seo dd')].map((d) => d.textContent);
    assertEqual(seo[3], '3 (wewn. 1 · zewn. 2 · nofollow 1)', 'karta elementu: linki wewnątrz <main>');
    assertEqual(seo[4], '2 (bez alt: 0)', 'karta elementu: obrazy wewnątrz');
    resetListeners(browser);
  }

  suite('Panel — Linki, duplikaty targetów (F-LNK-07), eksport (v0.1.2)');
  {
    const fix = (n) => fs.readFileSync(path.join(ROOT, `tests/fixtures/onpage/${n}.html`), 'utf8');
    const urlP = 'https://przyklad.test/strona';
    const urlD = 'https://sklep.test/kategoria/';
    const browser = createFakeBrowser({ pages: { [urlP]: fix('problems'), [urlD]: fix('duplicates') }, granted: ['https://przyklad.test/*', 'https://sklep.test/*'] });
    const tabD = await browser.openTab(urlD);
    const { doc, P, blobs, revoked, readBlob, w, images } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza strony z duplikatami');
    P.switchView('links');
    const chips = [...doc.querySelectorAll('#links-chips .ion-chip')].map((c) => c.textContent);
    assertTrue(chips.includes('wszystkie: 11') && chips.includes('zduplikowane cele linków: 3'), 'Linki: liczniki (11 linków, 3 grupy duplikatów)', chips.join(' | '));
    const rows = () => [...doc.querySelectorAll('#links-table tbody tr')];
    assertEqual(rows().length, 11, 'tabela: 11 wierszy');
    doc.getElementById('links-filter').value = 'duplicates';
    doc.getElementById('links-filter').dispatchEvent(new w.Event('change'));
    assertEqual(rows().length, 8, 'filtr „zduplikowane targety” → 8 linków');
    doc.getElementById('links-section').value = 'main';
    doc.getElementById('links-section').dispatchEvent(new w.Event('change'));
    assertEqual(rows().length, 4, 'filtr sekcji main → 4');
    doc.getElementById('links-filter').value = 'all';
    doc.getElementById('links-filter').dispatchEvent(new w.Event('change'));
    doc.getElementById('links-section').value = 'all';
    doc.getElementById('links-section').dispatchEvent(new w.Event('change'));
    const search = doc.getElementById('links-search');
    search.value = 'partner';
    search.dispatchEvent(new w.Event('input'));
    assertEqual(rows().length, 2, 'wyszukiwanie w adresie/anchorze');
    search.value = '';
    search.dispatchEvent(new w.Event('input'));
    const groups = [...doc.querySelectorAll('#dup-list .ion-dup')];
    assertEqual(groups.length, 3, 'raport duplikatów: 3 grupy');
    const g0 = groups[0];
    assertTrue(g0.querySelector('.ion-dup-key').textContent === 'sklep.test/kontakt' && g0.textContent.includes('×4'), 'grupa 1: sklep.test/kontakt ×4');
    const badges = [...g0.querySelectorAll('.ion-dup-head .ion-badge')].map((b) => b.textContent);
    assertDeepEqual(badges, ['wewnętrzne', 'różne anchory', 'sprzeczny rel (follow + nofollow)', 'wiele w treści głównej', 'warianty adresu'], 'flagi grupy');
    assertEqual(g0.querySelectorAll('.ion-dup-occ li').length, 4, '4 wystąpienia z sekcją i rel');
    doc.getElementById('dup-filter').value = 'mixedRel';
    doc.getElementById('dup-filter').dispatchEvent(new w.Event('change'));
    assertEqual(doc.querySelectorAll('#dup-list .ion-dup').length, 1, 'filtr flag: sprzeczny rel → 1 grupa');
    doc.getElementById('dup-filter').value = 'all';
    doc.getElementById('dup-filter').dispatchEvent(new w.Event('change'));
    const tw = browser.tabWindow(tabD);
    [...doc.querySelectorAll('#dup-list .ion-dup')][0].querySelector('.ion-actions button').click();
    assertTrue(await waitFor(() => tw.IonSEO.Highlighter.state().counts.duplicates === 4), 'Podświetl wystąpienia → 4 boksy na stronie');
    let scrolled = null;
    const footerLink = tw.document.querySelector('footer a');
    footerLink.scrollIntoView = () => { scrolled = footerLink; };
    [...doc.querySelectorAll('#dup-list .ion-dup')][0].querySelectorAll('.ion-dup-occ li')[3].click();
    assertTrue(await waitFor(() => scrolled === footerLink), 'klik w wystąpienie → przewinięcie do linku w stopce');
    const ign = doc.getElementById('dup-ignore-tracking');
    ign.checked = false;
    ign.dispatchEvent(new w.Event('change'));
    assertTrue(doc.querySelector('#dup-list .ion-dup').textContent.includes('×3'), 'bez pomijania utm_* grupa kontaktu ma 3 wystąpienia');
    ign.checked = true;
    ign.dispatchEvent(new w.Event('change'));

    // Eksport CSV duplikatów → chrome.downloads + blob; separator z Ustawień.
    doc.querySelector('[data-export-bar="duplicates"] [data-format="csv"]').click();
    assertTrue(await waitFor(() => browser.stats.downloads.length === 1), 'eksport CSV → chrome.downloads.download');
    const dl = browser.stats.downloads[0];
    assertTrue(/^ion-seo-sklep-test-duplikaty-linkow-\d{4}-\d{2}-\d{2}\.csv$/.test(dl.filename) && dl.saveAs === false, `nazwa pliku ${dl.filename}`);
    const csv = await readBlob(blobs[0]);
    const csvLines = csv.replace(/^\ufeff/, '').split('\r\n');
    assertEqual(csvLines[0].split(';')[0], 'Target (znormalizowany)', 'CSV: nagłówki po polsku, separator „;”');
    assertTrue(csvLines[1].startsWith('sklep.test/kontakt;4;internal;2;'), 'CSV: wiersz grupy');
    assertTrue(await waitFor(() => revoked.includes(dl.url)), 'blob: zwolniony po zakończeniu pobierania');
    await browser.api.storage.local.set({ ionseo_settings: { lang: 'pl', csvDelimiter: ',' } });
    doc.querySelector('[data-export-bar="links"] [data-format="csv"]').click();
    assertTrue(await waitFor(() => blobs.length === 2), 'drugi eksport');
    assertTrue((await readBlob(blobs[1])).replace(/^\ufeff/, '').startsWith('Anchor,Adres,Rodzaj'), 'separator „,” z Ustawień');
    doc.querySelector('[data-export-bar="links"] [data-format="json"]').click();
    assertTrue(await waitFor(() => blobs.length === 3), 'eksport JSON');
    const json = JSON.parse(await readBlob(blobs[2]));
    assertTrue(Array.isArray(json.links) && json.links[0].kind === 'internal' && 'targetKey' in json.links[0], 'JSON: surowe rekordy ze stałymi kluczami');
    doc.querySelector('[data-export-bar="report"] [data-format="xlsx"]').click();
    assertTrue(await waitFor(() => blobs.length === 4), 'raport XLSX');
    const wb = w.XLSX.read(new Uint8Array(await readBlob(blobs[3], true)), { type: 'array' });
    assertDeepEqual(wb.SheetNames, ['Podsumowanie', 'Audyt', 'Problemy', 'Indeksacja', 'Nagłówki HTTP', 'Nagłówki', 'Linki', 'Statusy linków', 'Duplikaty linków', 'Obrazy', 'Schema', 'Wyniki rozszerzone', 'SSR vs CSR', 'Mapa AJAX', 'Wydajność', 'Zasoby', 'Żądania', 'Cache', 'Ciasteczka', 'Social'], 'raport XLSX: 20 arkuszy (v1.1.0: + żądania, cache, ciasteczka bez wartości) (z audytem, indeksacją, nagłówkami HTTP, statusami linków, wynikami rozszerzonymi, SSR vs CSR, mapą AJAX bez ciał i wydajnością)');
    assertTrue(browser.stats.downloads[3].filename.endsWith('.xlsx'), 'plik .xlsx');
    doc.querySelector('[data-export-bar="report"] [data-format="md"]').click();
    assertTrue(await waitFor(() => blobs.length === 5), 'raport Markdown (.md)');
    const md = await readBlob(blobs[4]);
    assertTrue(md.startsWith('# Ion SEO — https://sklep.test/kategoria/') && md.includes('## Zduplikowane') === false && md.includes('🔁 Zduplikowane cele linków') && md.includes('| sklep.test/kontakt | 4 |'), 'Markdown: nagłówek, problemy, tabela duplikatów');

    suite('Panel — Obrazy, Schema i Social (v0.1.2)');
    P.state.tab && (await P.loadForTab(await browser.openTab(urlP)));
    assertTrue(await waitFor(() => P.state.analysis && P.state.analysis.meta.title.text === 'Za krótki'), 'analiza strony z problemami');
    P.switchView('images');
    assertEqual(doc.querySelectorAll('#images-table tbody tr').length, 5, 'Obrazy: 5 wierszy');
    doc.getElementById('images-filter').value = 'no-alt';
    doc.getElementById('images-filter').dispatchEvent(new w.Event('change'));
    assertEqual(doc.querySelectorAll('#images-table tbody tr').length, 3, 'filtr „bez alt” → 3');
    assertTrue(doc.getElementById('images-findings').textContent.includes('Obrazy bez atrybutu alt: 3.'), 'problem: obrazy bez alt');
    doc.getElementById('btn-images-bg').click();
    assertTrue(await waitFor(() => doc.getElementById('images-bg-status').textContent.startsWith('Elementy z obrazem w tle: 0')), 'skan background-image na żądanie');
    P.switchView('schema');
    const types = [...doc.querySelectorAll('#schema-types .ion-chip')].map((c) => c.textContent);
    assertDeepEqual(types, ['Person ×1 (RDFa)', 'Product ×1 (Microdata)', 'pozostałe typy (zagnieżdżone, inne słowniki): 1'], 'Schema: typy ze źródłem; zagnieżdżony Offer w chipie „pozostałe” (v1.4.1, F-15)');
    assertTrue(doc.getElementById('schema-jsonld').textContent.includes('Błąd parsowania'), 'błędny JSON-LD: komunikat z wierszem i kolumną');
    assertTrue(doc.querySelector('#schema-microdata .ion-json-key') && doc.getElementById('schema-microdata').textContent.includes('"Koszulka"'), 'Microdata jako drzewo');
    assertTrue(doc.getElementById('social-findings').textContent.includes('og:url (https://przyklad.test/inny-adres) różni się od canonical'), 'Social: og:url ≠ canonical');
    assertEqual(images.length, 0, 'og:image NIE jest wczytywany bez kliknięcia (D-23)');
    const ogBtn = doc.getElementById('btn-og-image');
    assertTrue(!ogBtn.classList.contains('ion-hidden'), 'przycisk „Wczytaj og:image” widoczny');
    ogBtn.click();
    assertTrue(images.length === 1 && images[0].src === 'https://przyklad.test/og.png' && images[0].referrerPolicy === 'no-referrer', 'po kliknięciu: jedno żądanie og:image (pełny URL, bez referera)');
    resetListeners(browser);
  }

  suite('Panel — HTTP i Indeksacja (v0.1.3): re-fetch, robots.txt, canonical, sitemap, zgoda na inne domeny');
  {
    const zlib = require('zlib');
    const url = 'https://sklep.test/buty';
    const html = `<!doctype html><html lang="pl"><head><title>Buty do biegania — sklep testowy z butami</title>
      <meta name="description" content="Opis sklepu z butami do biegania, wystarczająco długi, żeby nie było ostrzeżeń o długości opisu w testach.">
      <meta name="viewport" content="width=device-width"><meta charset="utf-8"><link rel="canonical" href="https://sklep.test/buty/"></head>
      <body><main><h1>Buty</h1><p>Treść strony o butach.</p><a href="/kontakt">Kontakt</a></main></body></html>`;
    const urlset = (locs) => `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${locs.map((l) => `<url><loc>${l}</loc><lastmod>2026-11-01</lastmod></url>`).join('')}</urlset>`;
    const pages = {
      [url]: {
        html,
        headers: { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'bingbot: noindex', link: '<https://sklep.test/buty/>; rel="canonical"', 'cf-ray': '8f0', server: 'cloudflare' },
        // „JavaScript” strony dopisuje noindex po załadowaniu (DOM ≠ surowy HTML).
        setup: (w) => w.document.head.insertAdjacentHTML('beforeend', '<meta name="robots" content="noindex">'),
      },
      'https://sklep.test/robots.txt': { body: 'User-agent: *\nDisallow: /koszyk\n\nUser-agent: GPTBot\nDisallow: /\n\nSitemap: https://sklep.test/sitemap_index.xml\nSitemap: https://cdn.obcy.test/s.xml\n' },
      'https://sklep.test/llms.txt': { body: '# Sklep testowy\n\n- [Buty](https://sklep.test/buty)\n' },
      'https://sklep.test/buty/': '<html><head><meta name="robots" content="noindex"></head><body>cel</body></html>',
      'https://sklep.test/sitemap_index.xml': { body: '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>https://sklep.test/sitemap-1.xml.gz</loc></sitemap></sitemapindex>', headers: { 'content-type': 'application/xml' } },
      'https://sklep.test/sitemap-1.xml.gz': { body: zlib.gzipSync(Buffer.from(urlset(['https://sklep.test/', url]))), headers: { 'content-type': 'application/x-gzip' } },
      'https://cdn.obcy.test/s.xml': { body: urlset(['https://sklep.test/inne']), headers: { 'content-type': 'application/xml' } },
    };
    const browser = createFakeBrowser({ pages, granted: ['https://sklep.test/*'] });
    const tabId = await browser.openTab(url);
    const { doc, P, w, blobs, readBlob } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza strony');
    assertEqual(browser.fetchLog.length, 0, 'przed kliknięciem: zero żądań sieciowych');
    doc.getElementById('btn-overview-http').click();
    assertTrue(await waitFor(() => P.state.http && P.state.analysis.indexing && !P.state.analysis.indexing.partial), '„Sprawdź HTTP i robots.txt” → pełny werdykt');
    const log = browser.fetchLog.map((f) => [f.from, f.url, f.init.credentials]);
    assertDeepEqual(log, [
      ['https://sklep.test', url, 'include'],
      ['https://sklep.test', 'https://sklep.test/robots.txt', 'omit'],
      ['https://sklep.test', 'https://sklep.test/llms.txt', 'omit'],
      ['https://sklep.test', 'https://sklep.test/buty/', 'omit'],
    ], 'żądania tylko z content scriptu, tylko do sklep.test: dokument (z cookies), robots.txt, llms.txt, cel canonical (bez cookies)');
    const dd = (label) => { const dt = [...doc.querySelectorAll('#overview-summary dt')].find((d) => d.textContent === label); return dt && dt.nextElementSibling.textContent; };
    assertTrue(dd('Indeksowalność (Googlebot)').startsWith('nieindeksowalna') && dd('Indeksowalność (Googlebot)').includes('noindex dodany przez JavaScript'), 'Przegląd: werdykt „nieindeksowalna” z powodem (noindex dodany przez JS)');
    assertEqual(dd('Status HTTP'), '200', 'Przegląd: status HTTP');
    assertEqual(dd('X-Robots-Tag'), 'bingbot: noindex', 'Przegląd: X-Robots-Tag z prefiksem bota');
    P.switchView('http');
    assertTrue(!doc.getElementById('http-results').classList.contains('ion-hidden'), 'HTTP: wyniki widoczne');
    assertTrue(doc.getElementById('http-doc').textContent.includes('ponowne pobranie „jak użytkownik”'), 'HTTP: etykieta źródła (re-fetch, R1)');
    assertDeepEqual([...doc.querySelectorAll('#http-cdn .ion-chip')].map((c) => c.textContent), ['Cloudflare'], 'HTTP: wykryty CDN');
    assertEqual(doc.querySelector('#http-headers tr:nth-child(2) td').textContent, 'x-robots-tag', 'HTTP: X-Robots-Tag pierwszy w tabeli nagłówków');
    P.switchView('indexing');
    const verdicts = [...doc.querySelectorAll('#idx-verdicts .ion-verdict')].map((v) => v.querySelector('.ion-badge').textContent);
    assertDeepEqual(verdicts, ['nieindeksowalna', 'nieindeksowalna'], 'Indeksacja: werdykt Googlebot i Bingbot');
    assertTrue(doc.getElementById('idx-verdicts').textContent.includes('noindex w nagłówku X-Robots-Tag'), 'Bingbot: noindex z X-Robots-Tag „bingbot:”');
    assertTrue(doc.getElementById('idx-canonical-findings').textContent.includes('Cel canonical ma noindex'), 'canonical: cel z noindex wykryty');
    const robotsRows = [...doc.querySelectorAll('#idx-robots tr')].map((r) => r.textContent);
    assertTrue(robotsRows.some((r) => r.startsWith('GPTBot') && r.includes('zablokowany')) && robotsRows.some((r) => r.startsWith('Googlebot') && r.includes('dozwolony')), 'robots.txt: GPTBot zablokowany, Googlebot dozwolony');
    doc.getElementById('robots-test-path').value = '/koszyk/1';
    doc.getElementById('btn-robots-test').click();
    assertTrue(doc.getElementById('robots-test-result').textContent.includes('zablokowany') && doc.getElementById('robots-test-result').textContent.includes('wiersz 2'), 'tester robots.txt: /koszyk/1 zablokowany (wiersz 2)');
    assertTrue(doc.getElementById('idx-geo').textContent.includes('Sklep testowy'), 'GEO: /llms.txt wykryty');
    doc.getElementById('btn-sitemap-check').click();
    assertTrue(await waitFor(() => P.state.sitemap), 'sitemapa sprawdzona');
    assertDeepEqual(P.state.sitemap.files.map((f) => [f.url.replace('https://', ''), f.kind, f.error]), [['sklep.test/sitemap_index.xml', 'index', null], ['cdn.obcy.test/s.xml', null, 'needs-permission'], ['sklep.test/sitemap-1.xml.gz', 'urlset', null]], 'indeks → .xml.gz rozpakowany; sitemapa z innej domeny czeka na zgodę');
    assertTrue(doc.getElementById('idx-sitemap').textContent.includes('Adres jest w sitemapie'), 'adres znaleziony w sitemapie (gzip)');
    assertTrue(!browser.fetchLog.some((f) => f.url.includes('cdn.obcy.test')), 'bez zgody: zero żądań do innej domeny');
    assertTrue(!doc.getElementById('idx-permission-card').classList.contains('ion-hidden') && doc.getElementById('idx-permission-text').textContent.includes('cdn.obcy.test'), 'baner zgody na cdn.obcy.test');
    doc.getElementById('btn-idx-allow').click();
    assertTrue(await waitFor(() => browser.fetchLog.some((f) => f.url === 'https://cdn.obcy.test/s.xml')), 'po zgodzie: sitemapa z innej domeny pobrana');
    assertDeepEqual(browser.stats.permissionRequests.at(-1), ['https://cdn.obcy.test/*'], 'jedno okno zgody dla brakującej domeny');
    const cdn = browser.fetchLog.find((f) => f.url === 'https://cdn.obcy.test/s.xml');
    assertDeepEqual([cdn.from, cdn.init.credentials], ['panel', 'omit'], 'inna domena: fetch z panelu, bez cookies');
    assertTrue(await waitFor(() => P.state.sitemap.files.some((f) => f.url.includes('cdn.obcy.test') && f.kind === 'urlset')) && doc.getElementById('idx-permission-card').classList.contains('ion-hidden'), 'baner zgody znika, plik z CDN sparsowany');
    doc.querySelector('[data-export-bar="indexing"] [data-format="csv"]').click();
    assertTrue(await waitFor(() => blobs.length === 1), 'eksport CSV indeksacji');
    const csv = (await readBlob(blobs[0])).replace(/^\ufeff/, '').split('\r\n');
    assertTrue(csv[0].startsWith('Bot;Kategoria;Werdykt') && csv.some((l) => l.startsWith('GPTBot;ai-training;;;disallow')), 'CSV: bot, kategoria, werdykt, robots.txt');

    suite('Panel — automatyczne sprawdzanie HTTP (D-32, Ustawienia)');
    await browser.api.storage.local.set({ ionseo_settings: { lang: 'pl', csvDelimiter: ';', autoFetch: true } });
    const before = browser.fetchLog.length;
    await P.loadForTab(tabId);
    assertTrue(await waitFor(() => P.state.http && P.state.analysis && !P.state.analysis.indexing.partial), 'autoFetch: po analizie pełny werdykt bez kliknięcia');
    const auto = browser.fetchLog.slice(before);
    assertTrue(auto.length === 4 && auto.every((f) => f.from === 'https://sklep.test'), 'autoFetch: tylko ta sama domena (dokument, robots, llms, cel canonical)');
    resetListeners(browser);
  }
  {
    // Grant jednorazowy (activeTab) wystarcza do żądań same-origin (content script).
    const browser = createFakeBrowser({ pages: { 'https://jednorazowa.test/': PAGE, 'https://jednorazowa.test/robots.txt': { status: 503, body: 'x' } } });
    const tabId = await browser.openTab('https://jednorazowa.test/');
    browser.grantActiveTab(tabId);
    const { doc, P } = await bootPanel(browser);
    assertEqual(P.state.access, 'temporary', 'dostęp jednorazowy');
    doc.getElementById('btn-http-check').click();
    assertTrue(await waitFor(() => P.state.http), 'activeTab: sprawdzenie HTTP działa bez zgody na domenę');
    assertEqual(P.state.http.robots.state, 'unreachable', 'robots.txt 503 → nieosiągalny');
    assertEqual(P.state.analysis.indexing.bots[0].verdict, 'blocked', 'RFC 9309: nieosiągalny robots.txt = zakaz wszystkiego');
    assertEqual(browser.stats.permissionRequests.length, 0, 'bez pytania o zgodę');
    resetListeners(browser);
  }

  suite('Panel — Treść: statystyki, n-gramy, podświetlenie frazy, Markdown (v0.1.4)');
  {
    const url = 'https://biegacz.test/poradnik/buty';
    const browser = createFakeBrowser({ pages: { [url]: fs.readFileSync(path.join(ROOT, 'tests/fixtures/content/article.html'), 'utf8') }, granted: ['https://biegacz.test/*'] });
    const tabId = await browser.openTab(url);
    const { doc, P, w, copied, blobs, readBlob } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza strony');
    assertEqual(P.state.text, null, 'tekst strony czytany dopiero po otwarciu zakładki Treść');
    assertEqual(doc.getElementById('content-scope').value, 'main', 'v1.4.1 (U-14): domyślny zakres Treści — treść główna');
    doc.getElementById('content-scope').value = 'page';
    P.switchView('content');
    assertTrue(await waitFor(() => P.state.text && doc.querySelector('#ngram-widget tbody tr')), 'zakładka Treść: skan tekstu i n-gramy');
    const stat = (label) => { const dt = [...doc.querySelectorAll('#content-stats dt')].find((d) => d.textContent === label); return dt && dt.nextElementSibling.textContent; };
    const wordsPage = parseInt(stat('Słowa'), 10);
    assertTrue(wordsPage > 60 && stat('Treść główna / cała strona').includes('(treść główna: <main>)'), `statystyki: ${wordsPage} słów, treść główna z <main>`);
    assertTrue(doc.getElementById('content-hidden').textContent.startsWith('Ukryte bloki: 4'), 'treść ukryta: 4 bloki (details, hidden, display:none, aria-hidden)');
    doc.querySelector('#ngram-widget [data-n="3"]').click();
    const rows3 = [...doc.querySelectorAll('#ngram-widget tbody tr')];
    const row = rows3.find((r) => r.firstChild.textContent === 'buty do biegania');
    assertTrue(row && row.children[1].textContent === '5' && row.children[4].textContent === '✓' && row.children[6].textContent === '✓', '3-gram „buty do biegania” ×5, obecny w title i H1');
    const tw = browser.tabWindow(tabId);
    row.click();
    assertTrue(await waitFor(() => tw.IonSEO.Highlighter.state().counts.phrase === 4), 'klik w frazę → 4 bloki podświetlone na stronie (bez ukrytych)');
    assertTrue(await waitFor(() => doc.getElementById('ngram-status').textContent.includes('„buty do biegania”: 4')), 'status podświetlenia frazy', doc.getElementById('ngram-status').textContent);
    doc.getElementById('content-scope').value = 'main';
    doc.getElementById('content-scope').dispatchEvent(new w.Event('change'));
    assertTrue(parseInt(stat('Słowa'), 10) < wordsPage, 'zakres „Treść główna”: mniej słów (bez nav/aside/footer)');
    doc.querySelector('[data-export-bar="ngrams"] [data-format="csv"]').click();
    assertTrue(await waitFor(() => blobs.length === 1), 'eksport n-gramów CSV');
    const csv = (await readBlob(blobs[0])).replace(/^\ufeff/, '').split('\r\n');
    assertTrue(csv[0] === 'n;Fraza;Liczba;Gęstość;Title;Desc.;H1;H2;Odmiany' && csv.some((l) => l.startsWith('3;buty do biegania;')), 'CSV: n, fraza, liczba, gęstość, obecność');
    doc.getElementById('btn-md-copy').click();
    assertTrue(await waitFor(() => copied.some((c) => c.startsWith('# Buty do biegania po asfalcie'))), 'Kopiuj jako Markdown → schowek (Readability + Turndown)');
    assertTrue(!copied.at(-1).includes('Promocja na buty zimowe') && doc.getElementById('md-status').textContent.includes('Readability wyodrębnił'), 'Markdown: treść główna bez aside');
    assertTrue(doc.getElementById('md-preview').textContent.startsWith('# Buty'), 'podgląd Markdown (textContent)');

    suite('Panel — zakres analizy do elementu (F-PCK-06) i Markdown elementu');
    const totalLinks = P.state.analysis.links.summary.total;
    doc.getElementById('btn-pick').click();
    assertTrue(await waitFor(() => tw.IonSEO.Overlay.isActive()), 'picker uruchomiony');
    const art = tw.document.getElementById('artykul');
    tw.document.elementFromPoint = () => art;
    art.dispatchEvent(new tw.MouseEvent('click', { bubbles: true, cancelable: true }));
    assertTrue(await waitFor(() => doc.getElementById('el-selector').textContent === '#artykul'), 'wskazano <article id="artykul">');
    doc.getElementById('btn-el-scope').click();
    assertTrue(await waitFor(() => P.state.scope && P.state.scope.found && P.state.analysis.scope), 'zakres ustawiony na element');
    assertTrue(!doc.getElementById('scope-bar').classList.contains('ion-hidden') && doc.getElementById('scope-text').textContent.includes('#artykul'), 'pasek zakresu widoczny');
    P.switchView('links');
    assertDeepEqual([...doc.querySelectorAll('#links-table tbody tr')].map((r) => r.children[1].textContent), ['https://biegacz.test/drop'], 'Linki: tylko link z artykułu');
    P.switchView('headings');
    assertDeepEqual([...doc.querySelectorAll('#headings-tree .ion-htag')].map((x) => x.textContent), ['H1', 'H2'], 'Nagłówki: tylko z artykułu (bez „Opinie”)');
    assertEqual(P.state.analysis.links.summary.total, totalLinks, 'Przegląd i lista problemów nadal dla całej strony');
    P.switchView('content');
    assertTrue(await waitFor(() => P.state.text && P.state.text.selector === '#artykul' && doc.getElementById('content-scope').value === 'element'), 'Treść: zakres „Wybrany element”');
    assertTrue(!doc.querySelector('#ngram-widget').textContent.includes('świetne'), 'n-gramy bez tekstu spoza elementu');
    doc.getElementById('btn-analyze').click();
    assertTrue(await waitFor(() => P.state.analysis && P.state.scope.ids.size > 0 && P.state.analysis.scope.links.links.length === 1), '„Analizuj ponownie”: zakres przeliczony na nowych id');
    doc.getElementById('btn-scope-clear').click();
    assertTrue(!P.state.scope && doc.getElementById('scope-bar').classList.contains('ion-hidden') && P.part(P.state.analysis, 'links').links.length === totalLinks, '✖ Cała strona: zakres usunięty');
    doc.getElementById('btn-el-md').click();
    assertTrue(await waitFor(() => doc.getElementById('copy-status').textContent === 'Skopiowano element jako Markdown.'), 'Kopiuj element jako Markdown');
    assertTrue(copied.at(-1).startsWith(`Źródło: <${url}>`) && copied.at(-1).includes('[drop butów](https://biegacz.test/drop)'), 'Markdown elementu: źródło i absolutne linki');
    resetListeners(browser);
  }

  suite('Panel — PPM „N-gramy z zaznaczenia” bez dostępu do strony i „Analizuj zaznaczony tekst” (F-PCK-05)');
  {
    const browser = createFakeBrowser({ pages: { 'https://obcy.test/': PAGE } });
    const tabId = await browser.openTab('https://obcy.test/');
    const { doc, P } = await bootPanel(browser);
    assertEqual(P.state.access, 'none', 'domena bez zgody i bez grantu');
    const ok = await P.handleMenuAction({ id: 'ng1', kind: 'ngrams-selection', tabId, frameId: 0, selectionText: 'Buty do biegania są lekkie. Buty do biegania Nike.', at: Date.now() });
    assertTrue(ok && !doc.getElementById('selection-card').classList.contains('ion-hidden'), 'karta zaznaczenia z tekstem z menu');
    doc.querySelector('#selection-ngrams [data-n="3"]').click();
    assertDeepEqual([...doc.querySelectorAll('#selection-ngrams tbody tr')].map((r) => `${r.firstChild.textContent}×${r.children[1].textContent}`), ['buty do biegania×2', 'biegania są lekkie×1'], 'n-gramy z info.selectionText bez content scriptu (w zaznaczeniu min. 1×)');
    assertTrue(doc.getElementById('selection-page-note').textContent.includes('Brak danych strony'), 'informacja: bez dostępu brak porównania z title/H1');
    assertTrue(doc.getElementById('selection-entities').textContent.includes('Nike'), 'nazwy własne heurystycznie');
    assertEqual(browser.stats.injections.length, 0, 'bez wstrzyknięcia i bez prośby o zgodę');
    resetListeners(browser);
  }
  {
    const browser = createFakeBrowser({ pages: { 'https://zgoda.test/': '<html lang="pl"><head><title>Buty do biegania</title></head><body><h1>Buty do biegania</h1><p id="a">Pierwsza linia o butach.</p><p id="b">Druga linia: buty do biegania.</p></body></html>' }, granted: ['https://zgoda.test/*'] });
    const tabId = await browser.openTab('https://zgoda.test/');
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza strony ze zgodą');
    const tw = browser.tabWindow(tabId);
    // jsdom nie wstawia nowych linii między blokami w Selection.toString() —
    // podstawiamy wynik w postaci, jaką zwraca Chrome.
    tw.getSelection = () => ({ toString: () => 'Pierwsza linia o butach.\nDruga linia: buty do biegania.' });
    await P.handleMenuAction({ id: 'as1', kind: 'analyze-selection', tabId, frameId: 0, selectionText: 'Pierwsza linia o butach. Druga linia: buty do biegania.', at: Date.now() });
    assertTrue(await waitFor(() => P.state.selection && !P.state.selection.fromMenu), 'przy dostępie: zaznaczenie z content scriptu');
    assertTrue(P.state.selection.text.includes('\n') && doc.getElementById('selection-note').textContent === 'Tekst zaznaczony na stronie (z podziałem linii).', 'zachowany podział linii');
    const r3 = [...doc.querySelectorAll('#selection-ngrams tbody tr')].find((r) => r.firstChild.textContent === 'linia');
    assertTrue(!!r3, 'n-gramy zaznaczenia');
    doc.querySelector('#selection-ngrams [data-n="3"]').click();
    const bdb = [...doc.querySelectorAll('#selection-ngrams tbody tr')].find((r) => r.firstChild.textContent === 'buty do biegania');
    assertTrue(bdb && bdb.children[4].textContent === '✓' && bdb.children[6].textContent === '✓', 'obecność frazy z zaznaczenia w title i H1 strony');
    assertTrue(doc.getElementById('selection-details').textContent.includes('Zdania'), 'statystyki zaznaczenia (zdania, czytelność)');
    resetListeners(browser);
  }

  suite('Panel — dostęp jednorazowy (activeTab, Q1) i „Zezwól na stałe”');
  {
    const browser = createFakeBrowser({ pages: { 'https://www.blog.pl/': PAGE } });
    const tabId = await browser.openTab('https://www.blog.pl/');
    browser.grantActiveTab(tabId);
    const { doc, P } = await bootPanel(browser);
    assertEqual(P.state.access, 'temporary', 'brak zgody + grant activeTab → access=temporary');
    assertTrue(P.state.contentReady, 'jednorazowa analiza: content script wstrzyknięty bez trwałej zgody');
    assertEqual(browser.stats.permissionRequests.length, 0, 'bez pytania o zgodę');
    const btn = doc.getElementById('btn-allow-domain');
    assertEqual(btn && btn.textContent, 'Zezwól na stałe', 'baner: „Zezwól na stałe”');
    btn.click();
    assertTrue(await waitFor(() => P.state.access === 'granted'), 'po zgodzie → access=granted');
    assertDeepEqual(
      browser.stats.permissionRequests[0],
      ['https://www.blog.pl/*', 'http://www.blog.pl/*', 'https://blog.pl/*', 'http://blog.pl/*'],
      'jedno okno zgody: http+https i wariant bez www'
    );
    assertTrue(browser.local.data.ionseo_domains['www.blog.pl'] && browser.local.data.ionseo_domains['blog.pl'], 'oba hosty w whiteliście');
    resetListeners(browser);
  }

  suite('Panel — brak dostępu, ukryty URL, strona niewspierana');
  {
    const browser = createFakeBrowser({ pages: { 'https://obca.pl/': PAGE } });
    await browser.openTab('https://obca.pl/');
    const { doc, P } = await bootPanel(browser);
    assertEqual(P.state.access, 'none', 'URL widoczny, bez zgody i grantu → none');
    assertEqual(doc.getElementById('btn-allow-domain').textContent, 'Zezwól', 'baner z „Zezwól”');
    const action = { id: 'pk', kind: 'pick', tabId: P.state.tab.id, frameId: 0, at: Date.now() };
    await P.handleMenuAction(action);
    assertTrue(doc.getElementById('menu-notice-text').textContent.includes('czeka na dostęp'), 'PPM bez dostępu: akcja czeka');
    doc.getElementById('btn-allow-domain').click();
    const tw = browser.tabWindow(P.state.tab.id);
    assertTrue(await waitFor(() => tw.IonSEO && tw.IonSEO.Overlay && tw.IonSEO.Overlay.isActive()), 'po „Zezwól” czekająca akcja PPM wykonana (picker)');
    resetListeners(browser);
  }
  {
    const browser = createFakeBrowser({ pages: { 'https://ukryta.pl/': PAGE }, hideUnapprovedUrls: true });
    await browser.openTab('https://ukryta.pl/');
    const { doc, P } = await bootPanel(browser);
    assertEqual(P.state.access, 'hidden', 'bez gestu URL ukryty → hidden');
    assertTrue(doc.getElementById('access-banner').textContent.includes('Kliknij ikonę Ion SEO'), 'baner „Kliknij ikonę”');
    assertTrue(!doc.getElementById('btn-allow-domain'), 'bez przycisku Zezwól (nie znamy domeny)');
    resetListeners(browser);
  }
  {
    const browser = createFakeBrowser({ pages: { 'chrome://extensions/': '<p>x</p>' } });
    await browser.openTab('chrome://extensions/');
    const { doc, P } = await bootPanel(browser);
    assertEqual(P.state.access, 'unsupported', 'chrome:// → unsupported');
    assertTrue(doc.getElementById('access-banner').textContent.includes('chrome://'), 'baner o niewspieranej stronie');
    resetListeners(browser);
  }

  suite('Panel — SET_TARGET_TAB i przypięta pełna karta');
  {
    const browser = createFakeBrowser({ pages: { 'https://a.pl/': PAGE, 'https://b.pl/': PAGE }, granted: ['https://a.pl/*', 'https://b.pl/*'] });
    const a = await browser.openTab('https://a.pl/');
    const b = await browser.openTab('https://b.pl/');
    const side = await bootPanel(browser);
    assertEqual(side.P.state.tab.id, b, 'panel celuje w aktywną kartę');
    for (const fn of [...browser.listeners.runtime]) fn({ type: side.P.MSG.SET_TARGET_TAB, tabId: a }, { id: 'test', tab: { id: b }, frameId: 0, url: 'https://b.pl/' }, () => {});
    await sleep(20);
    assertEqual(side.P.state.tab.id, b, 'SET_TARGET_TAB od content scriptu (sender.tab) ignorowane');
    side.broadcast({ type: side.P.MSG.SET_TARGET_TAB, tabId: a });
    assertTrue(await waitFor(() => side.P.state.tab && side.P.state.tab.id === a), 'SET_TARGET_TAB przełącza kartę docelową');
    resetListeners(browser);
    const full = await bootPanel(browser, { search: `?tabId=${a}`, width: 1200 });
    assertEqual(full.P.state.tab.id, a, 'pełna karta: cel z ?tabId=');
    assertTrue(full.doc.body.classList.contains('ion-tab-mode') && !full.doc.querySelector('.ion-fullscreen-btn'), 'tryb karty: bez ⤢');
    browser.tabWindow(a).document.body.insertAdjacentHTML('beforeend', '<h1>Po nawigacji</h1>');
    full.broadcast({ type: full.P.MSG.TAB_UPDATED, tabId: a, active: false });
    assertTrue(await waitFor(() => full.P.state.analysis && full.P.state.analysis.headings.headings.some((h) => h.text === 'Po nawigacji')), 'pełna karta: TAB_UPDATED swojej karty → nowa analiza');
    full.broadcast({ type: full.P.MSG.TAB_UPDATED, tabId: b, active: true });
    await sleep(20);
    assertEqual(full.P.state.tab.id, a, 'pełna karta: TAB_UPDATED innej (aktywnej) karty ignorowane');
    full.broadcast({ type: full.P.MSG.SET_TARGET_TAB, tabId: b });
    full.broadcast({ type: full.P.MSG.MENU_ACTION, action: { id: 'x', kind: 'analyze-page', tabId: b, at: Date.now() } });
    await sleep(20);
    assertEqual(full.P.state.tab.id, a, 'pełna karta ignoruje SET_TARGET_TAB');
    assertEqual(full.P.menuLog.length, 0, 'pełna karta nie wykonuje akcji PPM (robi to panel)');
    resetListeners(browser);
  }

  suite('Panel — język EN');
  {
    const browser = createFakeBrowser({ pages: { 'https://en.pl/': PAGE }, granted: ['https://en.pl/*'] });
    await browser.openTab('https://en.pl/');
    const { doc } = await bootPanel(browser, { lang: 'en' });
    assertEqual(doc.getElementById('nav-crumb').textContent, 'Overview › Overview', 'nawigacja po angielsku');
    assertEqual(doc.documentElement.lang, 'en', '<html lang="en">');
    assertEqual(doc.querySelector('.ion-fullscreen-btn').title, 'Open in a full tab', '⤢ title po angielsku');
    assertEqual(doc.getElementById('links-search').getAttribute('aria-label'), doc.getElementById('links-search').placeholder, 'aria-label pól też po angielsku');
    resetListeners(browser);
  }

  // v1.0.0: dostępność panelu (wzorzec ARIA tabs, klawiatura, nazwy pól)
  suite('Panel — dostępność (podzakładki, klawiatura, etykiety)');
  {
    const browser = createFakeBrowser({ pages: { 'https://a11y.pl/': PAGE }, granted: ['https://a11y.pl/*'] });
    await browser.openTab('https://a11y.pl/');
    const { w, doc, P } = await bootPanel(browser);
    // v1.2.0 (D-122): wzorzec ARIA tabs w podzakładkach grupy (dawne zakładki usunięte).
    P.switchView('headings');
    const list = doc.getElementById('nav-sub');
    const tabs = [...list.querySelectorAll('[role="tab"]')];
    assertTrue(list.tagName === 'DIV' && list.getAttribute('role') === 'tablist' && !!list.getAttribute('aria-label'), 'tablist podzakładek: div z aria-label (nie <nav>)');
    assertTrue(tabs.length >= 2 && tabs.every((b) => doc.getElementById(b.getAttribute('aria-controls'))), 'każda podzakładka ma aria-controls → panel');
    assertEqual(doc.getElementById('view-headings').getAttribute('aria-labelledby'), 'subtab-headings', 'panel ↔ podzakładka (aria-labelledby)');
    assertEqual(tabs.filter((b) => b.tabIndex === 0).length, 1, 'roving tabindex: jedna podzakładka w kolejności Tab');
    const cur = () => [...list.querySelectorAll('[role="tab"]')];
    const i0 = cur().findIndex((b) => b.tabIndex === 0);
    cur()[i0].focus();
    cur()[i0].dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    const after = cur();
    assertTrue(P.state.view === after[(i0 + 1) % after.length].dataset.subview && doc.activeElement === after[(i0 + 1) % after.length], '→ przechodzi do następnej podzakładki (fokus i wybór)');
    doc.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    assertEqual(P.state.view, cur()[cur().length - 1].dataset.subview, 'End → ostatnia podzakładka');
    doc.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    assertEqual(P.state.view, cur()[0].dataset.subview, '→ na ostatniej zawija do pierwszej');
    doc.getElementById('btn-analyze').click();
    assertTrue(await waitFor(() => P.state.analysis), 'analiza do testu wierszy');
    P.switchView('headings');
    const row = doc.querySelector('#view-headings .ion-hline');
    assertTrue(row && row.tabIndex === 0 && row.getAttribute('role') === 'button', 'wiersz nagłówka osiągalny z klawiatury (tabindex 0, role=button)');
    const unnamed = [...doc.querySelectorAll('input:not([type=hidden]), select, textarea')].filter((el) => !el.getAttribute('aria-label') && !el.closest('label') && !(el.id && doc.querySelector(`label[for="${el.id}"]`)));
    assertDeepEqual(unnamed.map((el) => el.id || el.className), [], 'każde pole formularza ma dostępną nazwę');
    assertTrue(doc.getElementById('access-banner').getAttribute('role') === 'status', 'baner dostępu ogłaszany (role=status)');
    resetListeners(browser);
  }
};

module.exports.bootPanel = bootPanel;
module.exports.resetListeners = resetListeners;
