/*
 * v1.0.1 — nawigacja panelu i paczki UX (docs/UX-AUDYT.md) na PRAWDZIWYM
 * popup.html w jsdom: mega menu (☰ Narzędzia, kafle w 5 sekcjach, wyszukiwarka,
 * Ctrl+K / „/”, Esc, fokus), Ostatnie / Przypięte (storage.local), podzakładki
 * grupy (strzałki), lewy pasek w pełnej karcie, fallback na dawne zakładki,
 * moduły (wyłączony moduł znika z menu, palety i zakładek; widok niedostępny),
 * polecenia palety (lokalne wykonywane, sieciowe tylko fokus), zaślepka „brak
 * dostępu” (ON-01), puste stany (ON-02), przyciski w trakcie pobierania
 * (MS-03), pasek nakładki i OVERLAY_CLEARED (PG-01), „Do poprawy” (IA-02),
 * „Kopiuj jako zadanie” (IS-02), karta „Jak zacząć” (ON-05), tryb ciemny
 * (A11-02), Ustawienia → Moduły / Nawigacja i oddawanie webRequest.
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertDeepEqual, assertTrue } = require('./helpers');
const { createFakeBrowser, waitFor, sleep } = require('./fakeBrowser');
const { bootPanel, resetListeners } = require('./popup.test.js');

const ROOT = path.join(__dirname, '..');
const PAGE = `<html lang="pl"><head><title>Buty do biegania — sklep</title></head><body><main><h1>Buty</h1><h3>Bez H2</h3>
  <p>Najlepsze buty na asfalt i do lasu.</p><a href="/kontakt">kliknij tutaj</a><img src="/b.jpg"></main></body></html>`;

const key = (doc, k, opts = {}) => doc.activeElement.dispatchEvent(new doc.defaultView.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, opts)));
const visible = (el) => !!el && !el.classList.contains('ion-hidden');

async function bootOptions(browser) {
  const html = fs.readFileSync(path.join(ROOT, 'options/options.html'), 'utf8');
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'chrome-extension://test/options/options.html' });
  const w = dom.window;
  Object.defineProperty(w, 'innerWidth', { value: 400, configurable: true });
  w.chrome = browser.api;
  for (const src of [...w.document.querySelectorAll('script')].map((s) => s.getAttribute('src'))) w.eval(fs.readFileSync(path.resolve(path.join(ROOT, 'options'), src), 'utf8'));
  await waitFor(() => w.IonOptions && w.IonOptions.ready);
  await w.IonOptions.ready;
  return { w, doc: w.document, O: w.IonOptions };
}

module.exports = async function run() {
  suite('Nawigacja v1.0.1 — mega menu (☰ Narzędzia), wyszukiwarka, Ctrl+K, Esc, fokus');
  {
    const browser = createFakeBrowser({ pages: { 'https://sklep.pl/': PAGE }, granted: ['https://sklep.pl/*'] });
    await browser.openTab('https://sklep.pl/');
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    assertTrue(doc.body.classList.contains('ion-ui-launcher'), 'domyślnie tryb „launcher” (menu narzędzi)');
    // PF-01 (D-124): lazy render — bieżący widok od razu, ukryte w kolejce (bezczynność / przełączenie)
    P.renderViews(P.state.analysis);
    const pend = P.pendingViews();
    assertTrue(pend.includes('links') && pend.includes('schema') && !pend.includes('overview'), 'PF-01: po analizie od razu tylko bieżący widok, ukryte w kolejce', pend.join(','));
    P.switchView('links');
    assertTrue(!P.pendingViews().includes('links') && doc.querySelectorAll('#view-links tbody tr').length > 0, 'przełączenie na widok z kolejki renderuje go od razu');
    assertTrue(await waitFor(() => P.pendingViews().length === 0), 'reszta widoków wyrenderowana w czasie bezczynności');
    P.switchView('overview');
    assertTrue(!!doc.getElementById('nav-bar') && doc.getElementById('nav-crumb').textContent === 'Przegląd › Przegląd', 'pasek: okruszek grupa › widok');
    assertEqual(doc.querySelectorAll('.ion-tab, .ion-tabs, [id^="tab-"]').length, 0, 'v1.2.0 (D-122): dawne zakładki usunięte z DOM (zostaje menu narzędzi i podzakładki)');
    const btn = doc.getElementById('btn-launcher');
    btn.focus();
    btn.click();
    const launcher = doc.getElementById('launcher');
    assertTrue(visible(launcher) && btn.getAttribute('aria-expanded') === 'true' && launcher.getAttribute('role') === 'dialog', 'klik ☰ → nakładka role=dialog, aria-expanded');
    assertEqual(doc.activeElement && doc.activeElement.id, 'launcher-search', 'fokus w polu wyszukiwania');
    const secs = [...doc.querySelectorAll('#launcher-results .ion-launcher-sec')].map((s) => s.textContent).filter((x) => x !== 'Ostatnie' && x !== 'Przypięte');
    assertDeepEqual(secs, ['Przegląd', 'Treść', 'Indeksacja i HTTP', 'Technika i wydajność', 'Pracownia'], '5 sekcji kafli');
    assertEqual(doc.querySelectorAll('#launcher-results .ion-tiles:not(.compact) [data-tile]').length, 23, '23 kafle (wszystkie widoki, v1.1.0: + Zasoby, Cache, Ciasteczka; v1.2.0: + HAR, Prywatność; v1.4.0: + SERP)');
    const tileH = doc.querySelector('[data-tile="headings"]');
    assertTrue(tileH.textContent.includes('Nagłówki') && tileH.textContent.includes('Drzewo H1–H6') && tileH.querySelector('svg'), 'kafel: ikona SVG + nazwa + opis');
    assertTrue(!!doc.querySelector('[data-tile="headings"] .ion-nav-badge'), 'kafel z licznikiem problemów (H3 bez H2)');
    key(doc, 'Escape');
    assertTrue(!visible(launcher) && doc.activeElement === btn, 'Esc zamyka i przywraca fokus na ☰');

    // Ctrl+K = paleta (ta sama wyszukiwarka), szukanie po PL i EN, Enter
    doc.body.focus();
    doc.dispatchEvent(new doc.defaultView.KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }));
    assertTrue(visible(launcher), 'Ctrl+K otwiera menu');
    const search = doc.getElementById('launcher-search');
    search.value = 'robots';
    search.dispatchEvent(new doc.defaultView.Event('input'));
    assertTrue([...doc.querySelectorAll('#launcher-results [data-tile]')].some((b) => b.dataset.tile === 'indexing'), 'szukanie „robots” → kafel Indeksacja');
    search.value = 'headings';
    search.dispatchEvent(new doc.defaultView.Event('input'));
    assertTrue(doc.querySelector('#launcher-results [data-tile="headings"]'), 'szukanie po angielsku („headings”) w UI PL');
    key(doc, 'ArrowDown');
    key(doc, 'Enter');
    assertTrue(!visible(launcher) && P.state.view === 'headings' && visible(doc.getElementById('view-headings')), '↓ + Enter → widok Nagłówki');
    assertTrue(doc.getElementById('nav-crumb').textContent === 'Treść › Nagłówki', 'okruszek po zmianie widoku');

    // „/” poza polem tekstowym też otwiera; wpisanie w polu nie
    doc.body.focus();
    doc.body.dispatchEvent(new doc.defaultView.KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true }));
    assertTrue(visible(launcher), '„/” otwiera menu');
    P.closeLauncher();
    const linksSearch = doc.getElementById('links-search');
    linksSearch.dispatchEvent(new doc.defaultView.KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true }));
    assertTrue(!visible(launcher), '„/” w polu wyszukiwania linków — zwykły znak');

    // Fokus uwięziony (Tab z ostatniego → pierwszy)
    P.openLauncher();
    const focusables = [...launcher.querySelectorAll('button, input')];
    focusables.at(-1).focus();
    key(doc, 'Tab');
    assertTrue(doc.activeElement === focusables[0] || launcher.contains(doc.activeElement), 'Tab nie wychodzi poza menu');
    P.closeLauncher();

    // Podzakładki grupy + strzałki; Alt+1…5 grupy
    P.switchView('indexing');
    const subs = [...doc.querySelectorAll('#nav-sub [role="tab"]')].map((b) => b.dataset.subview);
    assertDeepEqual(subs, ['indexing', 'http', 'render'], 'podzakładki „Indeksacja i HTTP”: Indeksacja · HTTP · SSR vs CSR');
    doc.getElementById('subtab-indexing').focus();
    key(doc, 'ArrowRight');
    assertTrue(P.state.view === 'http' && doc.activeElement.dataset.subview === 'http', '→ w podzakładkach: HTTP (fokus przeniesiony)');
    doc.body.dispatchEvent(new doc.defaultView.KeyboardEvent('keydown', { key: '4', altKey: true, bubbles: true, cancelable: true }));
    assertEqual(P.state.view, 'perf', 'Alt+4 → pierwszy widok grupy Technika (Wydajność)');
    P.switchView('overview');

    // Ostatnie / Przypięte (storage.local, ionseo_nav)
    P.openLauncher();
    doc.querySelector('[data-tile="schema"]').parentElement.querySelector('.ion-tile-pin').click();
    assertTrue(await waitFor(() => (browser.local.data.ionseo_nav || {}).pinned && browser.local.data.ionseo_nav.pinned.includes('schema')), 'gwiazdka → przypięte w storage.local');
    const recent = browser.local.data.ionseo_nav.recent;
    assertTrue(recent[0] === 'overview' && recent.includes('perf') && recent.length <= 3, 'ostatnie 3 widoki zapamiętane', recent.join(','));
    assertTrue([...doc.querySelectorAll('#launcher-results .ion-launcher-sec')].map((s) => s.textContent).slice(0, 2).join('|') === 'Przypięte|Ostatnie', 'w menu wiersze „Przypięte” i „Ostatnie” nad sekcjami');
    P.closeLauncher();

    // Polecenia palety: lokalne wykonywane, sieciowe → tylko fokus na przycisku (bez żądania)
    P.openLauncher({ query: 'wylacz css' });
    const cmd = doc.querySelector('#launcher-results [data-cmd="btn-tools-css"]');
    assertTrue(!!cmd, 'paleta: polecenie „Wyłącz CSS” (bez polskich znaków w zapytaniu)');
    cmd.click();
    assertTrue(await waitFor(() => doc.getElementById('btn-tools-css').getAttribute('aria-pressed') === 'true'), 'polecenie lokalne wykonane (CSS wyłączony na stronie)');
    assertEqual(P.state.view, 'tools', 'polecenie przełącza widok');
    await P.toolsToggleCss();
    const before = browser.fetchLog.length;
    P.openLauncher({ query: 'sprawdz http' });
    doc.querySelector('#launcher-results [data-cmd="btn-http-check"]').click();
    await sleep(30);
    assertTrue(P.state.view === 'http' && doc.activeElement.id === 'btn-http-check' && browser.fetchLog.length === before, 'polecenie sieciowe: tylko fokus na przycisku, zero żądań');
    resetListeners(browser);
  }

  suite('Nawigacja v1.0.1 — pełna karta (lewy pasek), fallback „zakładki”, moduły');
  {
    const browser = createFakeBrowser({ pages: { 'https://a.pl/': PAGE }, granted: ['https://a.pl/*'] });
    const tabId = await browser.openTab('https://a.pl/');
    const full = await bootPanel(browser, { search: `?tabId=${tabId}`, width: 1200 });
    const side = [...full.doc.querySelectorAll('#nav-side .ion-side-item')];
    assertTrue(side.length === 23 && full.doc.querySelector('#nav-side [aria-current="page"]').dataset.side === 'overview', 'pełna karta: lewy pasek z 23 widokami, bieżący oznaczony');
    full.doc.querySelector('#nav-side [data-side="links"]').click();
    assertEqual(full.P.state.view, 'links', 'klik w pasku bocznym przełącza widok');
    resetListeners(browser);

    // v1.2.0 (D-122): dawne ustawienie ui:'tabs' jest ignorowane — zawsze menu narzędzi.
    browser.local.data.ionseo_settings = { ui: 'tabs' };
    const tabs = await bootPanel(browser);
    assertTrue(tabs.doc.body.classList.contains('ion-ui-launcher') && !tabs.doc.body.classList.contains('ion-ui-tabs') && !tabs.doc.querySelector('.ion-tabs'), 'stare ustawienie „Zakładki” → menu narzędzi (tryb usunięty)');
    assertTrue(!('ui' in tabs.P.state.settings), 'ustawienie `ui` pominięte przy odczycie');
    tabs.doc.dispatchEvent(new tabs.w.KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
    assertTrue(visible(tabs.doc.getElementById('launcher')), 'Ctrl+K otwiera menu');
    tabs.P.closeLauncher();
    tabs.P.switchView('schema');
    assertTrue(tabs.doc.getElementById('view-schema').getAttribute('aria-labelledby') === 'subtab-schema' && tabs.doc.getElementById('subtab-schema').getAttribute('aria-selected') === 'true', 'panel widoku nazwany przez podzakładkę (ARIA tabpanel ↔ tab)');
    resetListeners(browser);

    browser.local.data.ionseo_settings = { modules: { ajax: false, perf: false, overview: false } };
    const m = await bootPanel(browser);
    assertTrue(await waitFor(() => m.P.state.analysis), 'analiza z wyłączonymi modułami');
    m.P.openLauncher();
    const tiles = [...m.doc.querySelectorAll('#launcher-results .ion-tiles:not(.compact) [data-tile]')].map((b) => b.dataset.tile);
    assertTrue(!tiles.includes('network') && !tiles.includes('perf') && tiles.includes('overview') && tiles.length === 21, 'wyłączone moduły (Mapa AJAX, Wydajność) znikają z menu; Przegląd zablokowany', tiles.join(','));
    m.doc.getElementById('launcher-search').value = 'mapa ajax';
    m.doc.getElementById('launcher-search').dispatchEvent(new m.w.Event('input'));
    assertTrue(!m.doc.querySelector('[data-cmd="btn-net-analyze"]') && !m.doc.querySelector('[data-tile="network"]'), 'paleta: brak poleceń wyłączonego modułu');
    m.P.closeLauncher();
    m.P.switchView('render');
    assertTrue(!m.doc.getElementById('subtab-network') && !m.doc.getElementById('subtab-perf'), 'podzakładki wyłączonych modułów nie są renderowane');
    m.P.switchView('perf');
    assertEqual(m.P.state.view, 'overview', 'widok wyłączonego modułu → Przegląd');
    const tw = browser.tabWindow(tabId);
    assertTrue(!tw.webVitals, 'Wydajność wyłączona: web-vitals nie wstrzyknięte');
    m.P.switchView('perf');
    await sleep(30);
    assertTrue(!tw.webVitals && m.P.state.view === 'overview', 'przełączenie na wyłączony widok nie wstrzykuje skryptów modułu');
    resetListeners(browser);
  }

  suite('v1.2.0 — IA-04: zwijane karty, skoki do sekcji, stan per widok (D-123)');
  {
    const browser = createFakeBrowser({ pages: { 'https://karty.pl/': PAGE }, granted: ['https://karty.pl/*'] });
    await browser.openTab('https://karty.pl/');
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('links');
    const sec = doc.getElementById('view-links');
    assertTrue(await waitFor(() => sec.querySelectorAll('.ion-card-toggle').length >= 4), 'karty widoku Linki mają przycisk zwijania');
    const toggles = [...sec.querySelectorAll('.ion-card-toggle')];
    assertTrue(toggles.every((b) => b.getAttribute('aria-expanded') === 'true' && /^Zwiń: /.test(b.getAttribute('aria-label')) && b.textContent === ''), 'domyślnie rozwinięte; nazwa „Zwiń: <tytuł>”, bez zmiany tekstu tytułu');
    const jumps = sec.querySelector(':scope > .ion-card-jumps');
    assertTrue(jumps && jumps.getAttribute('role') === 'navigation' && jumps.querySelectorAll('.ion-card-jump').length >= 4, 'pasek skoków do sekcji (≥ 4 karty)');
    const card = toggles[1].closest('.ion-card');
    const key = card.dataset.cardKey;
    toggles[1].click();
    assertTrue(card.classList.contains('ion-collapsed') && toggles[1].getAttribute('aria-expanded') === 'false' && /^Rozwiń: /.test(toggles[1].getAttribute('aria-label')), 'klik → karta zwinięta (aria-expanded=false)');
    assertTrue(await waitFor(() => (browser.local.data.ionseo_cards || {}).links && browser.local.data.ionseo_cards.links.includes(key)), 'stan zwinięcia zapisany per widok (storage.local, sam klucz karty)');
    assertTrue(!JSON.stringify(browser.local.data.ionseo_cards).includes('karty.pl'), 'bez danych strony w stanie kart');
    resetListeners(browser);
    const again = await bootPanel(browser);
    assertTrue(await waitFor(() => again.P.state.analysis), 'ponowne otwarcie panelu');
    again.P.switchView('links');
    const card2 = () => again.doc.querySelector(`#view-links .ion-card[data-card-key="${key}"]`);
    assertTrue(await waitFor(() => card2() && card2().classList.contains('ion-collapsed')), 'po ponownym otwarciu karta nadal zwinięta');
    again.doc.querySelector(`#view-links .ion-card-jump[data-jump="${key}"]`).click();
    assertTrue(await waitFor(() => !card2().classList.contains('ion-collapsed')), 'skok do sekcji rozwija zwiniętą kartę');
    assertTrue(await waitFor(() => !(browser.local.data.ionseo_cards || {}).links), 'rozwinięcie usuwa wpis');
    resetListeners(browser);
  }

  suite('UX-1 — zaślepka „brak dostępu”, etykieta „Analizuj”, przyciski w trakcie pobierania');
  {
    const browser = createFakeBrowser({ pages: { 'https://obca.pl/': PAGE } });
    await browser.openTab('https://obca.pl/');
    const { doc, P } = await bootPanel(browser);
    const gate = doc.querySelector('#access-banner .ion-gate');
    assertTrue(!!gate && doc.body.classList.contains('ion-no-access'), 'brak dostępu: jeden ekran-zaślepka, nawigacja i zakładki ukryte');
    assertEqual(gate.querySelectorAll('button').length, 1, 'zaślepka: dokładnie jeden przycisk („Zezwól”)');
    assertTrue(gate.textContent.includes('Ion SEO nie widzi tej karty') && gate.querySelector('details summary').textContent === 'Dlaczego?', 'co się stało + „Dlaczego?”');
    assertTrue(doc.getElementById('btn-analyze').disabled && doc.getElementById('btn-analyze').textContent === 'Analizuj', 'bez dostępu: „Analizuj” nieaktywny (nie „Analizuj ponownie”)');
    assertTrue(!P.openLauncher(), 'bez dostępu menu się nie otwiera');
    resetListeners(browser);
  }
  {
    const browser = createFakeBrowser({ pages: { 'https://sklep.pl/': PAGE, 'https://sklep.pl/robots.txt': { body: 'User-agent: *\nAllow: /\n' } }, granted: ['https://sklep.pl/*'] });
    await browser.openTab('https://sklep.pl/');
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    assertTrue(doc.getElementById('btn-analyze').textContent.includes('ponownie') && !doc.getElementById('btn-analyze').disabled, 'po analizie: „Analizuj ponownie”');
    assertTrue(doc.querySelector('#access-banner .ion-context-bar') && !doc.querySelector('#access-banner .ion-gate'), 'z dostępem: kompaktowy pasek kontekstu');
    const empty = doc.getElementById('render-placeholder');
    assertTrue(empty.classList.contains('ion-empty') && empty.querySelector('.ion-empty-title').textContent === 'SSR vs CSR' && empty.querySelectorAll('button').length === 1, 'ON-02: pusty stan z tytułem, zdaniem i jedną akcją');
    P.switchView('http');
    const btn = doc.getElementById('btn-http-check');
    const before = browser.fetchLog.length;
    btn.click();
    assertTrue(btn.disabled && btn.getAttribute('aria-busy') === 'true' && btn.classList.contains('ion-busy'), 'MS-03: w trakcie — disabled + aria-busy + spinner');
    btn.click();
    assertTrue(await waitFor(() => !btn.disabled && P.state.http), 'po zakończeniu przycisk znów aktywny');
    const docFetches = browser.fetchLog.slice(before).filter((f) => f.url === 'https://sklep.pl/').length;
    assertEqual(docFetches, 1, 'drugi klik w trakcie nie wysłał drugiego żądania');
    resetListeners(browser);
  }

  suite('UX-4/5/8 — „Do poprawy”, pasek nakładki, „Kopiuj jako zadanie”, „Jak zacząć”, tryb ciemny');
  {
    const browser = createFakeBrowser({ pages: { 'https://sklep.pl/': PAGE }, granted: ['https://sklep.pl/*'] });
    const tabId = await browser.openTab('https://sklep.pl/');
    browser.local.data.ionseo_settings = { theme: 'dark' };
    const { doc, P, copied } = await bootPanel(browser, { accepted: false });
    assertEqual(doc.documentElement.dataset.theme, 'dark', 'A11-02: motyw „ciemny” z Ustawień → html[data-theme=dark]');
    doc.getElementById('btn-privacy-accept').click();
    assertTrue(await waitFor(() => P.state.analysis), 'analiza po bramce');
    assertTrue(visible(doc.getElementById('intro-card')), 'ON-05: po bramce karta „Jak zacząć”');
    doc.getElementById('btn-intro-close').click();
    assertTrue(await waitFor(() => (browser.local.data.ionseo_nav || {}).intro === true) && !visible(doc.getElementById('intro-card')), '„Nie pokazuj więcej” zapamiętane');
    const todo = [...doc.querySelectorAll('#overview-todo .ion-audit-row')];
    assertTrue(todo.length > 0 && todo.every((li) => /st-(fail|warn)/.test(li.className)), 'IA-02: Przegląd → „Do poprawy” (tylko fail/warn z audytu)');
    todo[0].querySelector('.ion-task-btn').click();
    assertTrue(await waitFor(() => copied.length && /^- \[ \] \*\*/.test(copied.at(-1)) && copied.at(-1).includes('https://sklep.pl/')), 'IS-02: „Kopiuj jako zadanie” → Markdown z adresem', copied.at(-1));
    P.switchView('headings');
    doc.getElementById('btn-headings-highlight').click();
    const bar = doc.getElementById('overlay-bar');
    assertTrue(await waitFor(() => visible(bar) && bar.textContent.includes('Nagłówki')), 'PG-01: pasek „Nakładka na stronie: Nagłówki” w panelu');
    const tw = browser.tabWindow(tabId);
    const sent = tw.IonSEO.Highlighter.state();
    assertTrue(sent.counts.headings > 0, 'nakładka na stronie');
    for (const fn of [...browser.listeners.runtime]) fn({ type: P.MSG.OVERLAY_CLEARED, reason: 'esc' }, { tab: { id: tabId }, frameId: 0 }, () => {});
    assertTrue(!visible(bar) && P.state.highlighted === null && doc.getElementById('btn-headings-highlight').getAttribute('aria-pressed') === 'false', 'OVERLAY_CLEARED (Esc/✕ na stronie) → panel odznacza przełącznik');
    for (const fn of [...browser.listeners.runtime]) fn({ type: P.MSG.OVERLAY_CLEARED }, { tab: { id: 999 }, frameId: 0 }, () => {});
    doc.getElementById('btn-headings-highlight').click();
    assertTrue(await waitFor(() => visible(bar)), 'ponowne podświetlenie');
    doc.getElementById('btn-overlay-off').click();
    assertTrue(await waitFor(() => !visible(bar) && !tw.IonSEO.Highlighter.state().counts.headings), '„Wyłącz” w pasku panelu czyści nakładkę na stronie');
    assertTrue(doc.querySelector('.ion-header .ion-settings-btn'), 'IA-06: ⚙ w nagłówku panelu');
    resetListeners(browser);
  }

  suite('Ustawienia v1.0.1 — Moduły (presety, zablokowane, oddanie webRequest), Nawigacja i motyw');
  {
    const browser = createFakeBrowser({ grantedApis: ['webRequest'] });
    browser.local.data.ionseo_settings = { adv: true };
    const { doc, O } = await bootOptions(browser);
    const rows = [...doc.querySelectorAll('#modules-list .ion-module')];
    assertEqual(rows.length, 17, '17 modułów z opisem (v1.1.0: + Zasoby, Cache, Ciasteczka; v1.2.0: + HAR, Prywatność; v1.4.0: + SERP)');
    assertTrue(doc.getElementById('module-overview').disabled && doc.getElementById('module-overview').checked, 'Przegląd zablokowany (zawsze włączony)');
    assertEqual(doc.getElementById('modules-preset').value, 'all', 'preset: Wszystko');
    const box = doc.getElementById('module-indexing');
    box.checked = false;
    box.dispatchEvent(new doc.defaultView.Event('change'));
    assertTrue(await waitFor(() => (browser.local.data.ionseo_settings.modules || {}).indexing === false), 'wyłączenie modułu zapisane (modules.indexing=false)');
    await sleep(50);
    assertTrue(browser.local.data.ionseo_settings.adv === true && browser.hasApi('webRequest'), 'v1.2.0: webRequest nadal używają moduły HAR i Cache — bez oddania uprawnienia');
    for (const id of ['har', 'cache']) {
      const b = doc.getElementById(`module-${id}`);
      b.checked = false;
      b.dispatchEvent(new doc.defaultView.Event('change'));
      await waitFor(() => (browser.local.data.ionseo_settings.modules || {})[id] === false);
    }
    assertTrue(await waitFor(() => browser.local.data.ionseo_settings.adv === false), 'po wyłączeniu ostatniego modułu z webRequest: najpierw adv:false (SW zdejmuje listenery)');
    assertTrue(await waitFor(() => doc.getElementById('modules-status').textContent.includes('webRequest')), 'webRequest zwrócone (permissions.remove)');
    assertEqual(doc.getElementById('modules-preset').value, 'custom', 'stan = „Własny”');
    const preset = doc.getElementById('modules-preset');
    preset.value = 'minimal';
    preset.dispatchEvent(new doc.defaultView.Event('change'));
    assertTrue(await waitFor(() => Object.keys(browser.local.data.ionseo_settings.modules || {}).length === 15), 'preset „Minimalny”: 15 modułów wyłączonych (Przegląd i Element zostają)');
    browser.local.data.ionseo_snapshots = [{ id: 1 }];
    await O.clearModuleData('audit');
    assertTrue(!('ionseo_snapshots' in browser.local.data), '„Wyczyść dane modułu” Audyt → migawki usunięte');
    assertTrue(!doc.getElementById('ui-mode'), 'v1.2.0 (D-122): brak wyboru nawigacji w Ustawieniach');
    const theme = doc.getElementById('theme-select');
    theme.value = 'dark';
    theme.dispatchEvent(new doc.defaultView.Event('change'));
    assertTrue(await waitFor(() => browser.local.data.ionseo_settings.theme === 'dark' && !('ui' in browser.local.data.ionseo_settings)), 'motyw zapisany (bez `ui`)');
    assertEqual(doc.documentElement.dataset.theme, 'dark', 'Ustawienia też w trybie ciemnym');
  }
};
