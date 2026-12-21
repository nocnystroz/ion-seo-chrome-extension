/*
 * background/background.js na fałszywej przeglądarce: panel z
 * action.onClicked (bez openPanelOnActionClick), SET_TARGET_TAB,
 * injectIfApproved tylko na zatwierdzonych domenach, sync whitelisty,
 * sprzątanie stanu karty.
 */
const { suite, assertEqual, assertDeepEqual, assertTrue } = require('./helpers');
const { createFakeBrowser, loadServiceWorker, waitFor, sleep } = require('./fakeBrowser');

const PAGES = {
  'https://zatwierdzona.pl/': '<h1>OK</h1>',
  'https://obca.pl/': '<h1>Obca</h1>',
};

module.exports = async function run() {
  const browser = createFakeBrowser({ pages: PAGES, granted: ['https://zatwierdzona.pl/*'] });
  const { IonSEO, cleanup } = loadServiceWorker(browser);
  try {
    suite('background — panel boczny');
    assertDeepEqual(browser.sidePanel.behavior, { openPanelOnActionClick: false }, 'setPanelBehavior({openPanelOnActionClick:false}) — zachowuje grant activeTab');
    assertEqual(browser.listeners.action.length, 1, 'własny handler action.onClicked');
    const okTab = await browser.openTab('https://zatwierdzona.pl/');
    browser.runtimeMessages.length = 0;
    await browser.clickAction({ id: okTab, windowId: 1, url: 'https://zatwierdzona.pl/' });
    await sleep(5);
    assertDeepEqual(browser.sidePanel.opens.at(-1), { windowId: 1 }, 'klik w ikonę → sidePanel.open({windowId})');
    assertTrue(
      browser.runtimeMessages.some((m) => m.type === IonSEO.MSG.SET_TARGET_TAB && m.tabId === okTab),
      'po otwarciu panelu: SET_TARGET_TAB z kartą kliknięcia'
    );

    suite('background — SET_TARGET_TAB');
    browser.runtimeMessages.length = 0;
    await browser.activate(okTab);
    assertTrue(browser.runtimeMessages.some((m) => m.type === IonSEO.MSG.SET_TARGET_TAB && m.tabId === okTab), 'tabs.onActivated → SET_TARGET_TAB');

    suite('background — proaktywne wstrzyknięcie (F-UI-06)');
    assertTrue(await waitFor(() => browser.stats.injections.includes('https://zatwierdzona.pl/')), 'domena ze zgodą: content script wstrzyknięty po complete');
    const w = browser.tabWindow(okTab);
    assertTrue(w && w.IonSEO && w.IonSEO.__loaded, 'na stronie działa IonSEO (router załadowany)');
    browser.stats.injections.length = 0;
    await browser.openTab('https://obca.pl/');
    await sleep(20);
    assertDeepEqual(browser.stats.injections, [], 'domena bez zgody: brak wstrzyknięcia');
    assertEqual(await IonSEO.injectIfApproved(okTab, 'chrome://extensions'), false, 'chrome:// → bez wstrzyknięcia');
    assertTrue(browser.runtimeMessages.some((m) => m.type === IonSEO.MSG.TAB_UPDATED && m.tabId !== okTab), 'po załadowaniu karty (także bez zgody) → TAB_UPDATED do panelu');

    suite('background — synchronizacja whitelisty');
    await browser.api.permissions.request({ origins: ['https://nowa.pl/*', 'http://nowa.pl/*'] });
    assertTrue(await waitFor(() => browser.local.data.ionseo_domains && browser.local.data.ionseo_domains['nowa.pl']), 'permissions.onAdded → domena w whiteliście');
    await browser.revoke('https://nowa.pl/*');
    await sleep(10);
    assertEqual(browser.local.data.ionseo_domains['nowa.pl'].active, true, 'cofnięty tylko https — http nadal aktywny');
    await browser.revoke('http://nowa.pl/*');
    assertTrue(await waitFor(() => browser.local.data.ionseo_domains['nowa.pl'].active === false), 'cofnięcie obu protokołów (np. w chrome://extensions) → nieaktywna');

    suite('background — stan karty w storage.session');
    await browser.api.storage.session.set({ [IonSEO.tabSessionKey(okTab)]: { picked: { tag: 'h1' } } });
    await browser.api.tabs.remove(okTab);
    assertTrue(await waitFor(() => !(IonSEO.tabSessionKey(okTab) in browser.session.data)), 'tabs.onRemoved czyści ionseo_tab_<id>');

    // v1.0.1 (UX-2b): ADV działa tylko z włączonym modułem „Indeksacja i HTTP”.
    suite('background — moduł Indeksacja a tryb zaawansowany');
    await IonSEO.Advanced.onSettingsChanged({ adv: false }, { adv: true, modules: { indexing: false } });
    assertEqual(IonSEO.Advanced.state().enabled, false, 'adv:true + wyłączona Indeksacja → ADV nieaktywny');
    await IonSEO.Advanced.onSettingsChanged({ adv: true, modules: { indexing: false } }, { adv: true });
    assertEqual(IonSEO.Advanced.state().enabled, true, 'ponowne włączenie modułu → ADV aktywny (ustawienie adv)');
    await IonSEO.Advanced.onSettingsChanged({ adv: true }, { adv: false });
    assertEqual(browser.listeners.command.length, 1, 'chrome.commands.onCommand zarejestrowany synchronicznie (1×)');

    suite('background — uśpienie i ponowne uruchomienie SW');
    const again = loadServiceWorker(browser);
    assertEqual(browser.listeners.action.length, 1, 'nowa instancja rejestruje listenery synchronicznie (1× action)');
    assertEqual(browser.menus.clickListeners.length, 1, 'nowa instancja: 1× contextMenus.onClicked');
    again.cleanup();
  } finally {
    cleanup();
  }
};
