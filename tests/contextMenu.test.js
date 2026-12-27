/*
 * background/contextMenu.js: 9 pozycji pod „Ion SEO ▸”, idempotentne
 * removeAll → create (2× onInstalled + onStartup bez duplikatów), konteksty,
 * routing kliknięć, sidePanel.open PRZED zapisem do storage, akcja w
 * storage.session + broadcast, tytuły w języku z ustawień.
 */
const { suite, assertEqual, assertDeepEqual, assertTrue } = require('./helpers');
const { createFakeBrowser, loadServiceWorker, waitFor, sleep } = require('./fakeBrowser');

module.exports = async function run() {
  const browser = createFakeBrowser({ pages: { 'https://przyklad.pl/': '<p>x</p>' } });
  const { IonSEO, cleanup } = loadServiceWorker(browser);
  const CM = IonSEO.ContextMenu;
  try {
    suite('contextMenu — rejestracja idempotentna');
    await browser.fireInstalled();
    await browser.fireInstalled();
    await browser.fireStartup();
    assertDeepEqual(browser.menus.errors, [], 'brak błędów „duplicate id” po 2× onInstalled + onStartup');
    assertEqual([...browser.menus.items.values()].filter((i) => !(i.contexts || []).includes('action')).length, 13, 'korzeń + 9 pozycji + 3 separatory (bez duplikatów)');
    assertEqual(browser.menus.log.filter((e) => e[0] === 'removeAll').length, 3, 'każda rejestracja zaczyna się od removeAll');
    const children = [...browser.menus.items.values()].filter((i) => i.parentId === CM.ROOT_ID);
    assertEqual(children.length, 12, '9 pozycji + 3 separatory w podmenu „Ion SEO ▸”');
    // v1.0.1 (PG-04): kolejność wg zadań i separatory między grupami.
    assertDeepEqual(children.map((i) => i.id.replace('ion-seo-', '')), ['analyze-page', 'pick', 'sep-element', 'ssr-element', 'element-source', 'sep-target', 'check-link', 'trace-link', 'check-image', 'sep-selection', 'analyze-selection', 'ngrams-selection'], 'kolejność: strona — ten element — link/obraz — zaznaczenie');
    assertTrue(children.filter((i) => i.type === 'separator').every((i) => !i.title), 'separatory: type "separator", bez tytułu');
    assertEqual(browser.menus.items.get('ion-seo-ssr-element').title, 'Ten element: SSR vs CSR', 'krótsze nazwy bez nawiasów');
    assertEqual(browser.menus.items.get(CM.ROOT_ID).title, 'Ion SEO', 'korzeń: „Ion SEO”');
    assertTrue(children.every((i) => i.id.startsWith('ion-seo-')), 'id z prefiksem ion-seo-');
    assertTrue(
      [...browser.menus.items.values()].filter((i) => !(i.contexts || []).includes('action')).every((i) => JSON.stringify(i.documentUrlPatterns) === JSON.stringify(['http://*/*', 'https://*/*'])),
      'documentUrlPatterns: tylko http/https'
    );
    assertDeepEqual(browser.menus.items.get('ion-seo-check-image').contexts, ['image'], '„Sprawdź ten obraz” tylko na obrazie');
    assertDeepEqual(browser.menus.items.get('ion-seo-trace-link').contexts, ['link'], '„Śledź przekierowania” tylko na linku');
    assertDeepEqual(browser.menus.items.get('ion-seo-ngrams-selection').contexts, ['selection'], '„N-gramy z zaznaczenia” tylko przy zaznaczeniu');
    assertTrue(!browser.menus.items.get(CM.ROOT_ID).contexts.includes('action'), 'brak kontekstu action (menu ikony)');
    assertEqual(browser.menus.items.get('ion-seo-pick').title, 'Wskaż element', 'tytuły PL domyślnie');

    suite('contextMenu — kliknięcie: panel, storage.session, broadcast');
    const tabId = await browser.openTab('https://przyklad.pl/');
    browser.eventLog.length = 0;
    await browser.clickMenu(
      { menuItemId: 'ion-seo-analyze-selection', frameId: 0, pageUrl: 'https://przyklad.pl/', selectionText: 'Ala ma kota' },
      { id: tabId, windowId: 1, url: 'https://przyklad.pl/' }
    );
    const openIdx = browser.eventLog.findIndex((e) => e[0] === 'sidePanel.open');
    const setIdx = browser.eventLog.findIndex((e) => e[0] === 'storage.session.set');
    assertTrue(openIdx >= 0 && setIdx > openIdx, 'sidePanel.open wywołane PRZED pierwszym await (zapis do storage)');
    const pending = browser.session.data[IonSEO.MENU_PENDING_KEY];
    assertTrue(!!pending, 'akcja zapisana w storage.session (ionseo_menu_pending)');
    assertEqual(pending.kind, 'analyze-selection', 'akcja: kind');
    assertEqual(pending.selectionText, 'Ala ma kota', 'akcja: selectionText z menu (działa bez content scriptu)');
    assertEqual(pending.tabId, tabId, 'akcja: tabId');
    assertTrue(typeof pending.id === 'string' && pending.id.startsWith('analyze-selection:'), 'akcja: unikalne id');
    assertTrue(browser.runtimeMessages.some((m) => m.type === IonSEO.MSG.MENU_ACTION && m.action.id === pending.id), 'broadcast MENU_ACTION do otwartego panelu');

    await browser.clickMenu({ menuItemId: 'ion-seo-check-link', linkUrl: 'https://cel.pl/x', frameId: 3, frameUrl: 'https://ramka.pl/' }, { id: tabId, windowId: 1 });
    const linkAction = browser.session.data[IonSEO.MENU_PENDING_KEY];
    assertEqual(linkAction.linkUrl, 'https://cel.pl/x', 'akcja linku: linkUrl');
    assertEqual(linkAction.frameId, 3, 'akcja: frameId ramki z kliknięcia');
    assertEqual(linkAction.frameUrl, 'https://ramka.pl/', 'akcja: frameUrl');
    assertTrue(linkAction.id !== pending.id, 'każde kliknięcie ma nowe id');

    const before = browser.sidePanel.opens.length;
    assertEqual(await CM.handleClick({ menuItemId: 'obce-id' }, { id: tabId, windowId: 1 }), null, 'nieznane id → null');
    assertEqual(CM.routeClick({ menuItemId: 'ion-seo-pick' }, null), null, 'brak karty → null');
    assertEqual(browser.sidePanel.opens.length, before, 'nieznane id nie otwiera panelu');
    const long = CM.routeClick({ menuItemId: 'ion-seo-ngrams-selection', selectionText: 'x'.repeat(20000) }, { id: 1, windowId: 1 });
    assertEqual(long.selectionText.length, 10000, 'selectionText przycięty do 10 000 znaków');

    suite('contextMenu — język z ustawień');
    await browser.api.storage.local.set({ ionseo_settings: { lang: 'en' } });
    assertTrue(await waitFor(() => browser.menus.items.get('ion-seo-pick') && browser.menus.items.get('ion-seo-pick').title === 'Pick element'), 'zmiana języka → menu przerejestrowane po angielsku');
    await sleep(5);
    assertDeepEqual(browser.menus.errors, [], 'przerejestrowanie bez duplikatów');

    // v1.0.1 (UX-2b): wyłączone moduły → bez pozycji PPM; separatory nie na brzegach ani obok siebie.
    suite('contextMenu — moduły (shared/modules.js)');
    const reg = browser.menus.log.filter((e) => e[0] === 'removeAll').length;
    await browser.api.storage.local.set({ ionseo_settings: { lang: 'pl', modules: { ssr: false, ajax: false, indexing: false } } });
    assertTrue(await waitFor(() => browser.menus.log.filter((e) => e[0] === 'removeAll').length > reg && !browser.menus.items.has('ion-seo-ssr-element')), 'zmiana modułów → menu przerejestrowane');
    await sleep(5);
    const ids = () => [...browser.menus.items.values()].filter((i) => i.parentId === CM.ROOT_ID).map((i) => i.id.replace('ion-seo-', ''));
    assertDeepEqual(ids(), ['analyze-page', 'pick', 'sep-target', 'check-link', 'check-image', 'sep-selection', 'analyze-selection', 'ngrams-selection'], 'bez SSR, AJAX i śledzenia przekierowań; z dwóch separatorów obok siebie zostaje późniejszy (konteksty następnej grupy)');
    await browser.api.storage.local.set({ ionseo_settings: { lang: 'pl', modules: { content: false } } });
    assertTrue(await waitFor(() => !browser.menus.items.has('ion-seo-ngrams-selection')), 'wyłączona Treść → bez pozycji zaznaczenia');
    await sleep(5);
    assertTrue(ids()[ids().length - 1] !== 'sep-selection' && !ids().includes('sep-selection'), 'separator nie zostaje na końcu menu');
    const all = { lang: 'pl', modules: { content: false, ssr: false, ajax: false, indexing: false, schema: false, perf: false, audit: false, devtools: false } };
    assertDeepEqual(CM.visibleItems(all).map((i) => i.id.replace('ion-seo-', '')), ['analyze-page', 'pick', 'sep-target', 'check-link', 'check-image'], 'preset minimalny: Przegląd + Element (moduły zablokowane)');
    assertTrue(CM.visibleItems(all).every((it, i, arr) => it.type !== 'separator' || (i > 0 && i < arr.length - 1 && arr[i - 1].type !== 'separator')), 'separatory tylko pomiędzy pozycjami');
    assertEqual(CM.routeClick({ menuItemId: 'ion-seo-ssr-element' }, { id: tabId, windowId: 1 }, { modules: { ssr: false } }), null, 'routeClick pozycji wyłączonego modułu → null');
    assertEqual(CM.routeClick({ menuItemId: 'ion-seo-sep-target' }, { id: tabId, windowId: 1 }), null, 'separator nie jest akcją');
    const pendingBefore = browser.session.data[IonSEO.MENU_PENDING_KEY];
    assertEqual(await CM.handleClick({ menuItemId: 'ion-seo-ngrams-selection', selectionText: 'x' }, { id: tabId, windowId: 1 }), null, 'kliknięcie starej pozycji wyłączonego modułu (menu przed przerejestrowaniem) → brak akcji');
    assertTrue(browser.session.data[IonSEO.MENU_PENDING_KEY] === pendingBefore, 'brak zapisu akcji wyłączonego modułu');
    await browser.api.storage.local.set({ ionseo_settings: { lang: 'pl' } });
    assertTrue(await waitFor(() => [...browser.menus.items.values()].filter((i) => !(i.contexts || []).includes('action')).length === 13), 'włączenie modułów przywraca wszystkie pozycje');

    suite('Skrót klawiszowy „Wskaż element” (commands, PG-05)');
    browser.eventLog.length = 0;
    await browser.fireCommand('pick-element', { id: tabId, windowId: 1, url: 'https://przyklad.pl/' });
    const cmdAction = browser.session.data[IonSEO.MENU_PENDING_KEY];
    assertTrue(cmdAction && cmdAction.kind === 'pick' && cmdAction.tabId === tabId && cmdAction.frameId === 0, 'pick-element → akcja „pick” jak PPM „Wskaż element”');
    const oi = browser.eventLog.findIndex((e) => e[0] === 'sidePanel.open');
    assertTrue(oi >= 0 && browser.eventLog.findIndex((e) => e[0] === 'storage.session.set') > oi, 'skrót: sidePanel.open przed pierwszym await');
    assertTrue(browser.runtimeMessages.some((m) => m.type === IonSEO.MSG.MENU_ACTION && m.action.id === cmdAction.id), 'skrót: broadcast MENU_ACTION');
    assertEqual(await CM.handleCommand('nieznana', { id: tabId, windowId: 1 }), null, 'nieznana komenda → null');
  } finally {
    cleanup();
  }
};
