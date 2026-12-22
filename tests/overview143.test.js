/*
 * v1.4.3 — konfigurowalny Przegląd (D-166…D-170):
 *  - model układu shared/overviewLayout.js (domyślne, migracja, presety, przesuwanie, segmenty, moduły);
 *  - panel: domyślny wygląd bez zmian i bez zapisu, tryb „Dostosuj” (przełączniki, ↑ ↓ z fokusem,
 *    Alt+strzałki, przeciąganie, presety, „Przywróć domyślne”, aria-live, Escape), rozdzielenie
 *    „Podsumowania”, ukryte karty bez pracy, karty z wyłączonych modułów, pasek krytyczny,
 *    trwałość po przeładowaniu, wiersz CWV bez pomiaru w tle, paleta Ctrl+K;
 *  - Ustawienia: lustro edytora i synchronizacja z panelem przez storage.onChanged.
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertDeepEqual, assertTrue } = require('./helpers');
const { createFakeBrowser, waitFor, sleep } = require('./fakeBrowser');
const { bootPanel } = require('./popup.test.js');
const { bootOptions } = require('./options.test.js');

const ROOT = path.join(__dirname, '..');
const FIX = fs.readFileSync(path.join(ROOT, 'tests/fixtures/onpage/basic.html'), 'utf8');
const URL1 = 'https://biegacz.pl/buty/asfalt/';
const NOINDEX = '<html lang="pl"><head><title>Strona ukryta przed Google — test</title><meta name="robots" content="noindex"><meta name="description" content="Opis strony z noindex do testu paska krytycznego."></head><body><main><h1>Ukryta</h1><p>Treść strony.</p></main></body></html>';

// Etykiety i kolejność wierszy Podsumowania z v1.4.2 (popup/modules/overview.js summaryRows).
const DEFAULT_LABELS = ['Audyt on-page', 'Indeksowalność (Googlebot)', 'Status HTTP', 'X-Robots-Tag', 'Title', 'Description', 'Meta robots', 'Canonical', 'Język (lang)', 'Hreflang', 'H1', 'Nagłówki H1–H6', 'Słowa (cała strona)', 'Linki', 'Obrazy', 'Dane strukturalne', 'CMS / framework', 'SSR vs CSR'];

function loadModel() {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only', url: 'chrome-extension://test/popup/popup.html' });
  const w = dom.window;
  for (const f of ['shared/strings.js', 'shared/modules.js', 'shared/overviewLayout.js']) w.eval(fs.readFileSync(path.join(ROOT, f), 'utf8'));
  return w.IonSEO;
}

// Kolejność widocznych kart w #overview-results: „rows:id,id” dla Podsumowania, inaczej data-ov.
const cardOrder = (doc) => [...doc.querySelectorAll('#overview-results > [data-ov-seg], #overview-results > [data-ov]')]
  .filter((c) => !c.classList.contains('ion-hidden'))
  .map((c) => (c.dataset.ovSeg ? `rows:${c.dataset.ovRows}` : c.dataset.ov));
const dtLabels = (root) => [...root.querySelectorAll('dt')].map((d) => d.textContent);
const editorIds = (root) => [...root.querySelectorAll('[data-ov-item]')].map((li) => li.dataset.ovItem);

async function openPanel(browser) {
  const ctx = await bootPanel(browser);
  await waitFor(() => ctx.P.state.analysis);
  await sleep(20);
  return ctx;
}

module.exports = async function run() {
  // ---------------- model ----------------
  suite('v1.4.3 — model układu Przeglądu (shared/overviewLayout.js)');
  {
    const S = loadModel();
    const L = S.OverviewLayout;
    assertDeepEqual(L.IDS, ['audit', 'indexability', 'meta', 'headings', 'quick', 'schema', 'tech', 'ssr', 'cwv', 'serp', 'todo', 'findings', 'report'], '13 elementów w kolejności dotychczasowego Przeglądu (+ CWV)');
    assertDeepEqual(L.defaults().off, ['cwv', 'findings'], 'domyślnie wyłączone: wiersz CWV i — od v1.5.0 (U-09, D-178) — karta „Problemy”');
    for (const bad of [null, undefined, 'x', 42, {}, { order: 'a' }, []]) assertDeepEqual(L.normalize(bad), L.defaults(), `normalize(${JSON.stringify(bad)}) → układ domyślny`);
    const junk = L.normalize({ order: ['serp', 'meta', 'nieznany', 'meta', 7], off: ['meta', 'xyz'] });
    assertTrue(junk.order.length === 13 && junk.order.indexOf('serp') < junk.order.indexOf('meta') && junk.off.slice().sort().join() === 'cwv,findings,meta', 'nieznane id i duplikaty pominięte, kolejność zapisu zachowana (serp przed meta), off tylko znane (+ CWV i Problemy domyślnie)');
    const mig = L.normalize({ v: 1, order: ['report', 'audit', 'indexability', 'meta', 'headings', 'quick', 'schema', 'tech', 'ssr', 'serp', 'todo', 'findings'], off: [] });
    assertTrue(mig.order.indexOf('cwv') === mig.order.indexOf('ssr') + 1 && mig.off.includes('cwv'), 'element nieobecny w starszym zapisie → za domyślnym poprzednikiem, w stanie domyślnym (wyłączony)');
    assertEqual(mig.order.length, 13, 'po migracji komplet elementów');
    assertEqual(L.presetOf(L.defaults()), 'default', 'domyślny układ = preset „Domyślny”');
    for (const name of L.PRESET_NAMES) assertEqual(L.presetOf(L.fromPreset(name)), name, `fromPreset(${name}) rozpoznany przez presetOf`);
    assertDeepEqual(L.visible(L.fromPreset('minimal'), {}), ['indexability', 'meta', 'todo'], 'Minimalny: indeksowalność, meta, Do poprawy (v1.5.0, U-09)');
    assertDeepEqual(L.visible(L.fromPreset('developer'), {}), ['indexability', 'ssr', 'cwv', 'tech', 'meta', 'schema', 'todo', 'report'], 'Developer: SSR i CWV na górze');
    assertTrue(L.visible(L.fromPreset('auditor'), {})[0] === 'audit' && L.visible(L.fromPreset('auditor'), {}).includes('todo'), 'Audytor SEO: wynik audytu na górze, „Do poprawy”');
    assertTrue(!L.visible(L.fromPreset('content'), {}).includes('indexability') && L.visible(L.fromPreset('content'), {})[0] === 'meta', 'Content: meta, nagłówki, wskaźniki…');
    let l = L.setOn(L.defaults(), 'serp', false);
    assertTrue(!L.isOn(l, 'serp') && L.presetOf(l) === 'custom', 'wyłączenie karty → „Własny”');
    l = L.setOn(l, 'serp', true);
    assertEqual(L.presetOf(l), 'default', 'ponowne włączenie → znów „Domyślny” (liczy się kolejność widocznych)');
    assertDeepEqual(L.move(L.defaults(), 'audit', -1).order, L.defaults().order, 'pierwszy element ↑ — bez zmian (brzeg)');
    assertDeepEqual(L.move(L.defaults(), 'report', 1).order, L.defaults().order, 'ostatni element ↓ — bez zmian (brzeg)');
    assertDeepEqual(L.move(L.defaults(), 'meta', -1).order.slice(0, 3), ['audit', 'meta', 'indexability'], '↑ zamienia z poprzednikiem');
    assertDeepEqual(L.moveTo(L.defaults(), 'report', 0).order.slice(0, 2), ['report', 'audit'], 'moveTo (przeciąganie) na początek');
    assertDeepEqual(L.segments(['audit', 'meta', 'serp', 'headings', 'todo']), [{ kind: 'rows', ids: ['audit', 'meta'] }, { kind: 'card', id: 'serp' }, { kind: 'rows', ids: ['headings'] }, { kind: 'card', id: 'todo' }], 'sąsiednie wiersze → jedna karta Podsumowania; karta rozdziela');
    const off = { modules: { audit: false, ssr: false, content: false } };
    const vis = L.visible(L.defaults(), off);
    assertTrue(!vis.includes('audit') && !vis.includes('todo') && !vis.includes('ssr') && !vis.includes('headings') && !vis.includes('quick'), 'wyłączone moduły (Audyt, SSR, Treść) chowają swoje karty');
    assertTrue(vis.includes('indexability') && vis.includes('meta') && vis.includes('report') && vis.includes('serp'), 'karty rdzenia (moduł zablokowany Przegląd) zostają');
    assertTrue(L.ITEMS.filter((x) => x.module).every((x) => S.Modules.byId(x.module) && !S.Modules.byId(x.module).locked), 'każdy moduł elementu istnieje w shared/modules.js i da się go wyłączyć');
    assertTrue(L.byId('indexability').critical && !L.byId('indexability').module, 'Indeksowalność: element krytyczny rdzenia (bez modułu)');
    assertTrue(L.ITEMS.every((x) => S.STR.pl[x.labelKey] && S.STR.en[x.labelKey] && S.STR.pl[x.descKey] && S.STR.en[x.descKey]), 'nazwy i opisy elementów w PL i EN');
  }

  // ---------------- panel: domyślny wygląd ----------------
  suite('v1.4.3 — Przegląd: domyślny wygląd bez zmian, bez zapisu');
  {
    const browser = createFakeBrowser({ pages: { [URL1]: FIX }, granted: ['https://biegacz.pl/*'] });
    await browser.openTab(URL1);
    const { doc, P } = await openPanel(browser);
    assertDeepEqual(dtLabels(doc.getElementById('overview-summary')), DEFAULT_LABELS, 'Podsumowanie: te same 18 wierszy w tej samej kolejności co w v1.4.2');
    assertDeepEqual(cardOrder(doc), ['rows:audit,indexability,meta,headings,quick,schema,tech,ssr', 'serp', 'todo', 'report'], 'karty: Podsumowanie, Podgląd w Google, Do poprawy, Raport (Problemy domyślnie ukryte — U-09)');
    assertEqual(doc.querySelectorAll('#overview-results > [data-ov-seg="rows"]').length, 1, 'jedna karta Podsumowania');
    assertTrue(!('ionseo_overview' in browser.local.data), 'istniejący użytkownik: nic nie zapisano w storage.local (brak migracji = układ domyślny)');
    assertTrue(doc.getElementById('overview-critical').classList.contains('ion-hidden') && doc.getElementById('overview-empty').classList.contains('ion-hidden'), 'bez paska krytycznego i bez komunikatu „wszystko ukryte”');
    const btn = doc.getElementById('btn-overview-customize');
    assertEqual(btn.textContent, '✎ Dostosuj', 'przycisk „Dostosuj” w karcie Przeglądu');
    assertEqual(btn.getAttribute('aria-expanded'), 'false', 'aria-expanded=false, aria-controls=overview-customize');
    assertTrue(doc.getElementById('overview-customize').classList.contains('ion-hidden'), 'edytor domyślnie zamknięty');
    void P;
  }

  // ---------------- panel: tryb „Dostosuj” ----------------
  suite('v1.4.3 — tryb „Dostosuj”: przełączniki, ↑ ↓, Alt+strzałki, przeciąganie, aria-live');
  {
    const browser = createFakeBrowser({ pages: { [URL1]: FIX }, granted: ['https://biegacz.pl/*'] });
    await browser.openTab(URL1);
    const { doc, w, P } = await openPanel(browser);
    const btn = doc.getElementById('btn-overview-customize');
    btn.click();
    const card = doc.getElementById('overview-customize');
    assertTrue(!card.classList.contains('ion-hidden') && btn.getAttribute('aria-expanded') === 'true', 'klik „Dostosuj” otwiera edytor (aria-expanded=true)');
    assertEqual(doc.activeElement && doc.activeElement.id, 'ovp-preset', 'fokus na wyborze zestawu');
    assertEqual(doc.getElementById('ovp-preset').value, 'default', 'zestaw: Domyślny');
    assertDeepEqual(editorIds(card), P.overviewLayout().order, 'lista 13 elementów w kolejności układu');
    assertTrue(doc.getElementById('ovp-reset').disabled, '„Przywróć domyślne” nieaktywne przy układzie domyślnym');
    const live = doc.getElementById('ovp-live');
    assertEqual(live.getAttribute('role'), 'status', 'region komunikatów role=status');
    assertEqual(live.getAttribute('aria-live'), 'polite', 'aria-live=polite');
    const ups = [...card.querySelectorAll('[data-ov-move="up"]')];
    assertTrue(ups[0].disabled && !ups[1].disabled, 'pierwszy element: ↑ nieaktywne');
    assertEqual(card.querySelector('[data-ov-item="meta"] [data-ov-move="up"]').getAttribute('aria-label'), 'Przesuń wyżej: Meta', 'przycisk ↑ z nazwą elementu');
    assertTrue(card.querySelector('[data-ov-item="cwv"] input').checked === false, 'CWV domyślnie odznaczone');
    assertTrue(card.querySelectorAll('[data-ov-move]').length === 26 && [...card.querySelectorAll('[data-ov-move]')].every((b) => b.tagName === 'BUTTON'), '↑ ↓ to przyciski (osiągalne z klawiatury)');

    // przełącznik
    const serpBox = doc.getElementById('ovp-item-serp');
    serpBox.focus();
    serpBox.checked = false;
    serpBox.dispatchEvent(new w.Event('change', { bubbles: true }));
    await sleep(10);
    assertTrue(doc.querySelector('[data-ov="serp"]').classList.contains('ion-hidden'), 'odznaczenie → karta „Podgląd w Google” znika od razu');
    assertEqual(doc.getElementById('serp-preview').textContent, '', 'ukryta karta nie jest renderowana');
    assertDeepEqual(browser.local.data.ionseo_overview.off, ['serp', 'cwv', 'findings'].filter((x) => browser.local.data.ionseo_overview.order.includes(x)).sort((a, b) => browser.local.data.ionseo_overview.order.indexOf(a) - browser.local.data.ionseo_overview.order.indexOf(b)), 'zapis w storage.local ionseo_overview (off: serp, cwv, findings)');
    assertEqual(browser.local.data.ionseo_overview.v, 1, 'zapis z wersją formatu');
    assertEqual(live.textContent, '„Podgląd w Google” — ukryta w Przeglądzie.', 'aria-live: komunikat o ukryciu');
    assertEqual(doc.getElementById('ovp-preset').value, 'custom', 'zestaw → Własny');
    assertTrue(!doc.getElementById('ovp-reset').disabled, '„Przywróć domyślne” aktywne');
    assertEqual(doc.activeElement && doc.activeElement.id, 'ovp-item-serp', 'fokus zostaje na przełączniku po przerysowaniu');

    // ↑ z fokusem
    const metaUp = card.querySelector('[data-ov-item="meta"] [data-ov-move="up"]');
    metaUp.focus();
    metaUp.click();
    await sleep(10);
    assertDeepEqual(P.overviewLayout().order.slice(0, 3), ['audit', 'meta', 'indexability'], '↑ przenosi „Meta” nad „Indeksowalność”');
    assertEqual(live.textContent, '„Meta” — pozycja 2 z 13.', 'aria-live: nowa pozycja');
    const focused = doc.activeElement;
    assertTrue(focused && focused.dataset.ovMove === 'up' && focused.closest('[data-ov-item]').dataset.ovItem === 'meta', 'fokus zostaje na ↑ przesuniętego elementu');
    assertDeepEqual(dtLabels(doc.getElementById('overview-summary')).slice(0, 3), ['Audyt on-page', 'Title', 'Description'], 'Podsumowanie od razu w nowej kolejności');
    focused.click();
    await sleep(10);
    assertEqual(P.overviewLayout().order[0], 'meta', '„Meta” na pierwszym miejscu');
    assertTrue(doc.activeElement && doc.activeElement.dataset.ovMove === 'down' && doc.activeElement.closest('[data-ov-item]').dataset.ovItem === 'meta', 'na brzegu ↑ nieaktywne → fokus przechodzi na ↓ tego samego elementu');

    // Alt+↓ na przełączniku
    const metaBox = doc.getElementById('ovp-item-meta');
    metaBox.focus();
    metaBox.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }));
    await sleep(10);
    assertEqual(P.overviewLayout().order[1], 'meta', 'Alt+↓ na przełączniku przesuwa element');
    assertEqual(doc.activeElement && doc.activeElement.id, 'ovp-item-meta', 'fokus zostaje na przełączniku');

    // przeciąganie (HTML5 DnD): „Raport” nad „Wynik audytu”
    const li = (id) => card.querySelector(`[data-ov-item="${id}"]`);
    li('report').dispatchEvent(new w.MouseEvent('dragstart', { bubbles: true }));
    assertTrue(li('report').classList.contains('dragging'), 'dragstart: element oznaczony');
    li('audit').dispatchEvent(new w.MouseEvent('dragover', { bubbles: true, cancelable: true, clientY: -5 }));
    assertTrue(li('audit').classList.contains('drop-before'), 'dragover nad górną połową: znacznik „wstaw przed”');
    li('audit').dispatchEvent(new w.MouseEvent('drop', { bubbles: true, cancelable: true, clientY: -5 }));
    await sleep(10);
    const order = P.overviewLayout().order;
    assertEqual(order.indexOf('report'), order.indexOf('audit') - 1, 'drop: „Raport” tuż przed „Wynik audytu”');
    assertTrue(/^„Raport i eksport” — pozycja \d+ z 13\.$/.test(live.textContent), 'aria-live po przeciągnięciu', live.textContent);
    assertTrue(!card.querySelector('.dragging, .drop-before, .drop-after'), 'znaczniki przeciągania usunięte');
    assertEqual(cardOrder(doc).indexOf('report'), cardOrder(doc).findIndex((x) => x.startsWith('rows:') && x.includes('audit')) - 1, 'karta Raport w DOM przed kartą z wynikiem audytu');

    // Escape zamyka, fokus wraca
    doc.getElementById('ovp-reset').focus();
    card.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assertTrue(card.classList.contains('ion-hidden') && btn.getAttribute('aria-expanded') === 'false', 'Escape zamyka edytor');
    assertEqual(doc.activeElement, btn, 'fokus wraca na „Dostosuj”');
  }

  suite('v1.4.3 — rozdzielenie Podsumowania, presety, „Przywróć domyślne”, pusty stan');
  {
    const browser = createFakeBrowser({ pages: { [URL1]: FIX }, granted: ['https://biegacz.pl/*'] });
    await browser.openTab(URL1);
    const { doc, w, P } = await openPanel(browser);
    const L = w.IonSEO.OverviewLayout;
    await P.setOverviewLayout(L.moveTo(L.defaults(), 'serp', 3));
    assertDeepEqual(cardOrder(doc).slice(0, 3), ['rows:audit,indexability,meta', 'serp', 'rows:headings,quick,schema,tech,ssr'], 'karta między wierszami dzieli Podsumowanie na dwie karty');
    assertDeepEqual(dtLabels(doc.getElementById('overview-summary')), DEFAULT_LABELS.slice(0, 10), 'pierwsza karta (#overview-summary): audyt, indeksowalność, meta');
    const second = doc.getElementById('overview-summary-card-2');
    assertTrue(second && second.querySelector('.ion-card-title').textContent.includes('Podsumowanie (cd.)'), 'druga karta „Podsumowanie (cd.)” z własnym kluczem zwijania (id)');
    assertDeepEqual(dtLabels(second), DEFAULT_LABELS.slice(10), 'druga karta: nagłówki … SSR vs CSR');
    second.querySelector('dd[data-goto="headings"]').click();
    assertEqual(P.state.view, 'headings', 'wiersze w drugiej karcie prowadzą do zakładek jak dotąd');
    P.switchView('overview');

    doc.getElementById('btn-overview-customize').click();
    const sel = doc.getElementById('ovp-preset');
    sel.value = 'minimal';
    sel.dispatchEvent(new w.Event('change', { bubbles: true }));
    await sleep(10);
    assertDeepEqual(cardOrder(doc), ['rows:indexability,meta', 'todo'], 'preset Minimalny: Indeksowalność + Meta, Do poprawy');
    assertTrue(!doc.getElementById('overview-summary-card-2'), 'zbędna druga karta Podsumowania usunięta');
    assertTrue(doc.querySelector('[data-ov="findings"]').classList.contains('ion-hidden'), '„Problemy” ukryte');
    assertEqual(doc.getElementById('ovp-live').textContent, 'Zastosowano zestaw: Minimalny.', 'aria-live: zestaw');
    sel.value = 'developer';
    sel.dispatchEvent(new w.Event('change', { bubbles: true }));
    await sleep(10);
    assertDeepEqual(cardOrder(doc), ['rows:indexability,ssr,cwv,tech,meta,schema', 'todo', 'report'], 'preset Developer');
    assertTrue(dtLabels(doc.getElementById('overview-summary')).includes('Core Web Vitals'), 'wiersz CWV widoczny');
    // pusty stan
    for (const id of L.IDS) await P.setOverviewLayout(L.setOn(P.overviewLayout(), id, false));
    assertDeepEqual(cardOrder(doc), [], 'wszystko wyłączone → żadnej karty');
    assertTrue(!doc.getElementById('overview-empty').classList.contains('ion-hidden'), 'komunikat „Wszystkie karty Przeglądu są ukryte”');
    // reset
    doc.getElementById('ovp-reset').click();
    await sleep(10);
    assertTrue(!('ionseo_overview' in browser.local.data), '„Przywróć domyślne” usuwa zapis (stan jak przed pierwszą zmianą)');
    assertDeepEqual(cardOrder(doc), ['rows:audit,indexability,meta,headings,quick,schema,tech,ssr', 'serp', 'todo', 'report'], 'po resecie układ domyślny');
    assertEqual(doc.getElementById('ovp-live').textContent, 'Przywrócono domyślny układ Przeglądu.', 'aria-live: reset');
    assertEqual(doc.activeElement && doc.activeElement.id, 'ovp-preset', 'fokus po resecie na wyborze zestawu (przycisk staje się nieaktywny)');
    assertEqual(sel.value, 'default', 'zestaw: Domyślny');
  }

  suite('v1.4.3 — ukryte karty nie wykonują pracy, moduły, CWV bez pomiaru w tle');
  {
    const browser = createFakeBrowser({ pages: { [URL1]: FIX }, granted: ['https://biegacz.pl/*'] });
    await browser.openTab(URL1);
    const { doc, w, P } = await openPanel(browser);
    const L = w.IonSEO.OverviewLayout;
    let l = L.defaults();
    for (const id of ['audit', 'todo', 'findings', 'serp']) l = L.setOn(l, id, false);
    await P.setOverviewLayout(l);
    let audits = 0;
    let findingsRenders = 0;
    const origAudit = P.auditFor;
    const origFind = P.renderFindings;
    P.auditFor = (...a) => { audits++; return origAudit(...a); };
    P.renderFindings = (box, ...a) => { if (box === doc.getElementById('overview-findings')) findingsRenders++; return origFind(box, ...a); };
    P.views.overview.render(P.state.analysis);
    P.renderTodo(P.state.analysis);
    assertEqual(audits, 0, 'ukryty wynik audytu i „Do poprawy”: Przegląd nie liczy audytu');
    assertEqual(findingsRenders, 0, 'ukryte „Problemy”: lista nie jest budowana');
    l = L.setOn(l, 'audit', true);
    await P.setOverviewLayout(l);
    assertTrue(audits > 0, 'włączenie „Wyniku audytu” → audyt liczony od razu (bez ponownej analizy)');
    assertTrue(dtLabels(doc.getElementById('overview-summary'))[0] === 'Audyt on-page', 'wiersz audytu wraca');
    P.auditFor = origAudit;
    P.renderFindings = origFind;

    // CWV: włączony wiersz nie mierzy sam
    let measures = 0;
    const origMeasure = P.perfMeasure;
    P.perfMeasure = (...a) => { measures++; return origMeasure(...a); };
    await P.setOverviewLayout(L.setOn(P.overviewLayout(), 'cwv', true));
    const cwvDt = [...doc.querySelectorAll('#overview-summary dt')].find((d) => d.textContent === 'Core Web Vitals');
    assertTrue(cwvDt && cwvDt.nextElementSibling.textContent.startsWith('— (nie zmierzono'), 'wiersz CWV bez pomiaru: „nie zmierzono”');
    assertEqual(measures, 0, 'włączenie wiersza CWV nie uruchamia pomiaru (bez wstrzykiwania web-vitals)');
    assertEqual(cwvDt.nextElementSibling.dataset.goto, 'perf', 'klik w wiersz CWV prowadzi do Wydajności');
    P.state.perf = { tabId: P.state.tab.id, url: P.state.scan.url, result: {}, analysis: { metrics: { LCP: { value: 1234, rating: 'good' }, CLS: { value: 0.31, rating: 'poor' }, INP: null } }, at: Date.now() };
    assertTrue(P.refreshOverviewItem('cwv'), 'po pomiarze w Wydajności wiersz CWV odświeża się');
    const cwvDd = [...doc.querySelectorAll('#overview-summary dt')].find((d) => d.textContent === 'Core Web Vitals').nextElementSibling;
    assertTrue(/LCP .+ \(dobry\) · CLS .+ \(słaby\) · INP —/.test(cwvDd.textContent), 'wiersz CWV: LCP / CLS / INP z oceną', cwvDd.textContent);
    P.perfMeasure = origMeasure;
    P.state.perf = null;

    // moduły
    await browser.api.storage.local.set({ ionseo_settings: { lang: 'pl', modules: { audit: false, ssr: false } } });
    assertTrue(await waitFor(() => !dtLabels(doc.getElementById('overview-summary')).includes('SSR vs CSR')), 'wyłączony moduł SSR vs CSR → wiersz znika automatycznie');
    assertTrue(!dtLabels(doc.getElementById('overview-summary')).includes('Audyt on-page') && doc.getElementById('overview-todo-card').classList.contains('ion-hidden'), 'wyłączony moduł Audyt → wynik audytu i „Do poprawy” znikają');
    assertTrue(!!P.overviewLayout().order.length && L.isOn(P.overviewLayout(), 'audit'), 'układ użytkownika bez zmian (karta wróci po włączeniu modułu)');
    doc.getElementById('btn-overview-customize').click();
    const auditBox = doc.getElementById('ovp-item-audit');
    assertTrue(auditBox.disabled && auditBox.closest('[data-ov-item]').querySelector('.ion-ov-note').textContent.includes('Audyt i raporty'), 'edytor: przełącznik nieaktywny + „moduł wyłączony”', auditBox.closest('[data-ov-item]').querySelector('.ion-ov-note') && auditBox.closest('[data-ov-item]').querySelector('.ion-ov-note').textContent);
    assertTrue(!doc.getElementById('ovp-item-meta').disabled, 'element rdzenia aktywny');
    await browser.api.storage.local.set({ ionseo_settings: { lang: 'pl', modules: {} } });
    assertTrue(await waitFor(() => dtLabels(doc.getElementById('overview-summary')).includes('SSR vs CSR') && !doc.getElementById('ovp-item-audit').disabled), 'włączenie modułów → karty wracają, edytor odświeżony');
  }

  suite('v1.4.3 — stan krytyczny przy ukrytej Indeksowalności (D-168)');
  {
    const url = 'https://ukryta.pl/';
    const browser = createFakeBrowser({ pages: { [url]: NOINDEX }, granted: ['https://ukryta.pl/*'] });
    browser.local.data.ionseo_overview = { v: 1, order: ['audit', 'indexability', 'meta', 'headings', 'quick', 'schema', 'tech', 'ssr', 'cwv', 'serp', 'todo', 'findings', 'report'], off: ['indexability', 'cwv'] };
    await browser.openTab(url);
    const { doc, P } = await openPanel(browser);
    const bar = doc.getElementById('overview-critical');
    assertTrue(!dtLabels(doc.getElementById('overview-summary')).includes('Indeksowalność (Googlebot)'), 'zapisany układ wczytany po starcie: karta Indeksowalności ukryta');
    assertTrue(!bar.classList.contains('ion-hidden'), 'noindex przy ukrytej karcie → pasek ostrzeżenia widoczny');
    const txt = doc.getElementById('overview-critical-text').textContent;
    assertTrue(txt.startsWith('Uwaga — Googlebot: nieindeksowalna') && txt.includes('noindex') && txt.includes('„Indeksowalność i HTTP”'), 'pasek: werdykt, powód (noindex) i nazwa ukrytej karty', txt);
    assertEqual(bar.getAttribute('role'), 'status', 'pasek role=status');
    doc.getElementById('btn-overview-critical-show').click();
    assertTrue(await waitFor(() => bar.classList.contains('ion-hidden')), '„Pokaż kartę” → pasek znika');
    assertTrue(dtLabels(doc.getElementById('overview-summary')).includes('Indeksowalność (Googlebot)') && P.overviewShows('indexability'), 'karta Indeksowalności znów widoczna i zapisana');
    assertEqual(doc.activeElement && doc.activeElement.dataset.goto, 'indexing', 'fokus na wierszu indeksowalności');
  }
  {
    const browser = createFakeBrowser({ pages: { [URL1]: FIX }, granted: ['https://biegacz.pl/*'] });
    browser.local.data.ionseo_overview = { v: 1, order: ['indexability', 'meta'], off: ['indexability'] };
    await browser.openTab(URL1);
    const { doc } = await openPanel(browser);
    assertTrue(doc.getElementById('overview-critical').classList.contains('ion-hidden'), 'strona indeksowalna + ukryta karta → bez paska (brak stanu krytycznego)');
    assertEqual(cardOrder(doc)[0], 'rows:audit,meta,headings,quick,schema,tech,ssr', 'niepełny zapis uzupełniony: brakujące elementy na domyślnych miejscach (audyt na początku, CWV wyłączone)');
  }

  suite('v1.4.3 — trwałość po przeładowaniu, paleta Ctrl+K, wersja EN');
  {
    const browser = createFakeBrowser({ pages: { [URL1]: FIX }, granted: ['https://biegacz.pl/*'] });
    await browser.openTab(URL1);
    const first = await openPanel(browser);
    const L = first.w.IonSEO.OverviewLayout;
    await first.P.setOverviewLayout(L.setOn(L.setOn(L.moveTo(L.defaults(), 'findings', 0), 'serp', false), 'findings', true));
    const saved = JSON.stringify(browser.local.data.ionseo_overview);
    const second = await openPanel(browser);
    assertEqual(JSON.stringify(second.P.overviewLayout()), saved, 'nowy panel (przeładowanie) wczytuje ten sam układ');
    assertDeepEqual(cardOrder(second.doc).slice(0, 2), ['findings', 'rows:audit,indexability,meta,headings,quick,schema,tech,ssr'], 'przeładowany panel: „Problemy” na górze, bez podglądu w Google');
    // druga otwarta strona rozszerzenia dostaje zmianę przez storage.onChanged
    await second.P.setOverviewLayout(L.defaults());
    assertTrue(await waitFor(() => cardOrder(first.doc)[0].startsWith('rows:audit')), 'zmiana w jednym panelu → drugi otwarty panel odświeża układ (storage.onChanged)');
    // paleta
    const P = second.P;
    const doc = second.doc;
    await P.setOverviewLayout(L.setOn(L.defaults(), 'serp', false));
    P.openLauncher();
    const search = doc.getElementById('launcher-search');
    search.value = 'snippet podglad';
    search.dispatchEvent(new second.w.Event('input', { bubbles: true }));
    await sleep(10);
    assertTrue(!doc.querySelector('[data-card="serp-preview"]'), 'paleta: ukryta karta Przeglądu nie jest podpowiadana');
    search.value = 'dostosuj';
    search.dispatchEvent(new second.w.Event('input', { bubbles: true }));
    await sleep(10);
    const cmd = doc.querySelector('[data-cmd="btn-overview-customize"]');
    assertTrue(!!cmd, 'paleta: polecenie „Dostosuj”');
    cmd.click();
    await sleep(10);
    assertTrue(!doc.getElementById('overview-customize').classList.contains('ion-hidden'), 'polecenie z palety otwiera edytor Przeglądu');
  }
  {
    const browser = createFakeBrowser({ pages: { [URL1]: FIX }, granted: ['https://biegacz.pl/*'] });
    browser.local.data.ionseo_settings = { lang: 'en' };
    await browser.openTab(URL1);
    const { doc } = await openPanel(browser);
    doc.getElementById('btn-overview-customize').click();
    assertEqual(doc.getElementById('btn-overview-customize').textContent, '✎ Customise', 'EN: „Customise”');
    assertEqual(doc.querySelector('#overview-customize [data-ov-item="indexability"] .ion-ov-name').textContent, 'Indexability and HTTP', 'EN: nazwy elementów');
    assertEqual(doc.getElementById('ovp-reset').textContent, 'Restore defaults', 'EN: „Restore defaults”');
  }

  // ---------------- Ustawienia ----------------
  suite('v1.4.3 — Ustawienia → Przegląd: lustro edytora');
  {
    const browser = createFakeBrowser({});
    const { doc, w, O } = await bootOptions(browser);
    const card = doc.getElementById('overview-card');
    assertTrue(!!card && card.querySelector('.ion-section-title').textContent === 'Przegląd — zawartość', 'karta „Przegląd — zawartość” w Ustawieniach');
    const modulesCard = doc.getElementById('modules-card');
    assertTrue(modulesCard.nextElementSibling === card, 'karta zaraz po „Moduły”');
    assertDeepEqual(editorIds(card), w.IonSEO.OverviewLayout.IDS, 'ta sama lista elementów co w panelu');
    assertEqual(doc.getElementById('opt-ov-preset').value, 'default', 'zestaw Domyślny');
    const sel = doc.getElementById('opt-ov-preset');
    sel.value = 'auditor';
    sel.dispatchEvent(new w.Event('change', { bubbles: true }));
    await sleep(10);
    assertDeepEqual(w.IonSEO.OverviewLayout.visible(browser.local.data.ionseo_overview, {}), w.IonSEO.OverviewLayout.PRESETS.auditor, 'preset Audytor SEO zapisany w storage.local');
    assertEqual(doc.getElementById('opt-ov-live').textContent, 'Zastosowano zestaw: Audytor SEO.', 'aria-live w Ustawieniach');
    // zmiana z zewnątrz (panel) → lustro
    await browser.api.storage.local.set({ ionseo_overview: { v: 1, order: ['report', 'meta'], off: [] } });
    assertTrue(await waitFor(() => editorIds(card).indexOf('report') < editorIds(card).indexOf('meta')), 'zmiana z panelu → edytor w Ustawieniach odświeżony');
    // moduł wyłączony w Ustawieniach → uwaga w edytorze
    await O.setModule('perf', false);
    assertTrue(doc.getElementById('opt-ov-item-cwv').disabled && !!card.querySelector('[data-ov-item="cwv"] .ion-ov-note'), 'wyłączenie modułu Wydajność → CWV z uwagą „moduł wyłączony”');
    await O.setModule('perf', true);
    doc.getElementById('opt-ov-reset').click();
    await sleep(10);
    assertTrue(!('ionseo_overview' in browser.local.data), '„Przywróć domyślne” w Ustawieniach usuwa zapis');
    // zmiana języka przerysowuje edytor
    const lang = doc.getElementById('lang-select');
    lang.value = 'en';
    lang.dispatchEvent(new w.Event('change'));
    assertTrue(await waitFor(() => doc.querySelector('#overview-card .ion-section-title').textContent === 'Overview — contents'), 'EN: karta „Overview — contents”');
    assertEqual(doc.querySelectorAll('#opt-overview-editor .ion-ov-editor').length, 1, 'po przerysowaniu jeden edytor');
  }

  suite('v1.4.3 — pliki i paczka');
  {
    const html = fs.readFileSync(path.join(ROOT, 'popup/popup.html'), 'utf8');
    const opt = fs.readFileSync(path.join(ROOT, 'options/options.html'), 'utf8');
    assertTrue(html.indexOf('shared/overviewLayout.js') > html.indexOf('shared/storage.js') && html.indexOf('shared/overviewEditor.js') > html.indexOf('shared/overviewLayout.js'), 'panel ładuje model i edytor po storage.js');
    assertTrue(opt.includes('shared/overviewLayout.js') && opt.includes('shared/overviewEditor.js'), 'Ustawienia ładują ten sam model i edytor');
    const zip = fs.readFileSync(path.join(ROOT, 'scripts/build-zip.sh'), 'utf8');
    assertTrue(zip.includes('shared/overviewLayout.js shared/overviewEditor.js'), 'nowe pliki w REQUIRED build-zip.sh');
    const src = fs.readFileSync(path.join(ROOT, 'shared/overviewEditor.js'), 'utf8') + fs.readFileSync(path.join(ROOT, 'shared/overviewLayout.js'), 'utf8');
    assertTrue(!/innerHTML|fetch\(|XMLHttpRequest|chrome\.permissions/.test(src), 'model i edytor: bez innerHTML, sieci i uprawnień');
  }
};
