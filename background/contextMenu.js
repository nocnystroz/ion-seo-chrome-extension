/*
 * Ion SEO — menu kontekstowe PPM „Ion SEO ▸” (F-UI-03, F-UI-04): rejestracja
 * i routing kliknięć w service workerze. Źródło: IonScrape
 * (background/captureMenu.js), rozszerzone do 9 pozycji z kontekstami.
 *
 * Uprawnienie: wyłącznie `contextMenus`. Kliknięcie w pozycję menu to gest
 * użytkownika, który daje jednorazowy grant `activeTab` dla karty i pozwala
 * otworzyć panel boczny (chrome.sidePanel.open, Chrome 116+). Samą akcję
 * wykonuje PANEL — worker tylko ją przekazuje.
 *
 * Odporność na uśpienie workera MV3:
 *  - menu tworzymy w onInstalled i onStartup przez removeAll() → create(),
 *    więc ponowna rejestracja nigdy nie dubluje pozycji;
 *  - listener onClicked jest rejestrowany SYNCHRONICZNIE w background.js;
 *  - akcja ma unikalne id i trafia do chrome.storage.session (panel mógł być
 *    zamknięty i dopiero się otwiera) ORAZ jest rozgłaszana do otwartego
 *    panelu; panel wykonuje każde id dokładnie raz (TTL 60 s).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  const t = (k) => (IonSEO.t ? IonSEO.t(k) : k);

  const PENDING_KEY = IonSEO.MENU_PENDING_KEY || 'ionseo_menu_pending';
  const ACTION_TTL_MS = 60000;
  const MAX_SELECTION = 10000;
  const ROOT_ID = 'ion-seo-root';

  // Konteksty „na stronie” (bez action — to menu ikony).
  const PAGE_CONTEXTS = ['page', 'frame', 'selection', 'link', 'image', 'editable'];
  const DOCUMENT_PATTERNS = ['http://*/*', 'https://*/*'];

  // `since` = wersja, w której akcja dostaje pełną funkcję (S0 pokazuje
  // w panelu dane z menu i informację „pojawi się w …”).
  // v1.0.1 (PG-04): kolejność wg zadań + separatory między grupami
  // [strona] — [ten element] — [link / obraz] — [zaznaczenie].
  const MENU = [
    { id: 'ion-seo-analyze-page', kind: 'analyze-page', titleKey: 'menuAnalyzePage', contexts: PAGE_CONTEXTS, since: '0.1.1' },
    { id: 'ion-seo-pick', kind: 'pick', titleKey: 'menuPick', contexts: PAGE_CONTEXTS, since: '0.1.0' },
    { id: 'ion-seo-sep-element', type: 'separator', contexts: PAGE_CONTEXTS },
    { id: 'ion-seo-ssr-element', kind: 'ssr-element', titleKey: 'menuSsrElement', contexts: PAGE_CONTEXTS, since: '0.2.0' },
    { id: 'ion-seo-element-source', kind: 'element-source', titleKey: 'menuElementSource', contexts: PAGE_CONTEXTS, since: '0.3.0' },
    { id: 'ion-seo-sep-target', type: 'separator', contexts: ['link', 'image'] },
    { id: 'ion-seo-check-link', kind: 'check-link', titleKey: 'menuCheckLink', contexts: ['link'], since: '0.4.0' },
    { id: 'ion-seo-trace-link', kind: 'trace-link', titleKey: 'menuTraceLink', contexts: ['link'], since: '0.6.0' },
    { id: 'ion-seo-check-image', kind: 'check-image', titleKey: 'menuCheckImage', contexts: ['image'], since: '0.4.0' },
    { id: 'ion-seo-sep-selection', type: 'separator', contexts: ['selection'] },
    { id: 'ion-seo-analyze-selection', kind: 'analyze-selection', titleKey: 'menuAnalyzeSelection', contexts: ['selection'], since: '0.1.4' },
    { id: 'ion-seo-ngrams-selection', kind: 'ngrams-selection', titleKey: 'menuNgramsSelection', contexts: ['selection'], since: '0.1.4' },
  ];
  const ACTIONS = MENU.filter((m) => m.type !== 'separator');

  function cm() {
    return global.chrome && chrome.contextMenus;
  }

  async function loadSettings() {
    if (!IonSEO.Storage) return null;
    try {
      return await IonSEO.Storage.getSettings();
    } catch {
      return null;
    }
  }

  const menuOn = (settings, kind) => !IonSEO.Modules || IonSEO.Modules.menuOn(settings, kind);

  // Pozycje widoczne przy danych ustawieniach (UX-2b: moduły): wyłączone
  // moduły znikają; separator tylko pomiędzy dwiema pozycjami (nie na brzegu,
  // nie dwa obok siebie).
  function visibleItems(settings) {
    const out = [];
    for (const item of MENU) {
      if (item.type === 'separator') {
        // Dwa separatory obok siebie → zostaje późniejszy: jego konteksty
        // odpowiadają następnej grupie (np. link/obraz), więc na zwykłej
        // stronie nie wisi na końcu menu.
        if (out.length && out[out.length - 1].type === 'separator') out[out.length - 1] = item;
        else if (out.length) out.push(item);
      } else if (menuOn(settings, item.kind)) out.push(item);
    }
    while (out.length && out[out.length - 1].type === 'separator') out.pop();
    return out;
  }

  // Idempotentna rejestracja: najpierw usuń wszystko, potem utwórz.
  async function registerMenus() {
    const api = cm();
    if (!api) return false;
    const settings = await loadSettings();
    if (settings && IonSEO.setLang) IonSEO.setLang(settings.lang);
    const items = visibleItems(settings);
    return new Promise((resolve) => {
      api.removeAll(() => {
        void chrome.runtime.lastError;
        api.create(
          { id: ROOT_ID, title: t('menuRoot'), contexts: PAGE_CONTEXTS, documentUrlPatterns: DOCUMENT_PATTERNS },
          () => void chrome.runtime.lastError
        );
        for (const item of items) {
          const props = item.type === 'separator'
            ? { id: item.id, parentId: ROOT_ID, type: 'separator', contexts: item.contexts, documentUrlPatterns: DOCUMENT_PATTERNS }
            : { id: item.id, parentId: ROOT_ID, title: t(item.titleKey), contexts: item.contexts, documentUrlPatterns: DOCUMENT_PATTERNS };
          api.create(props, () => void chrome.runtime.lastError);
        }
        // Szybkie akcje w menu ikony (kontekst action) wybrane w Ustawieniach — background/quickActions.js.
        if (IonSEO.QuickMenu) {
          IonSEO.QuickMenu.register(api, settings);
          IonSEO.QuickMenu.sync();
        }
        resolve(true);
      });
    });
  }

  function genId(kind, tabId, frameId) {
    return `${kind}:${tabId}:${frameId}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
  }

  // Kliknięcie w pozycję menu → opis akcji dla panelu (albo null).
  // `settings` (opcjonalnie): pozycja wyłączonego modułu → null (menu mogło
  // nie zdążyć się przerejestrować).
  function routeClick(info, tab, settings) {
    const item = ACTIONS.find((m) => m.id === (info && info.menuItemId));
    if (!item || !tab || typeof tab.id !== 'number') return null;
    if (settings && !menuOn(settings, item.kind)) return null;
    const frameId = typeof info.frameId === 'number' ? info.frameId : 0;
    const selection = typeof info.selectionText === 'string' ? info.selectionText.slice(0, MAX_SELECTION) : null;
    return {
      id: genId(item.kind, tab.id, frameId),
      kind: item.kind,
      menuItemId: item.id,
      tabId: tab.id,
      windowId: tab.windowId,
      frameId,
      frameUrl: frameId ? info.frameUrl || null : null,
      pageUrl: info.pageUrl || tab.url || null,
      linkUrl: info.linkUrl || null,
      srcUrl: info.srcUrl || null,
      selectionText: selection,
      at: Date.now(),
    };
  }

  // Wspólny przepływ PPM i skrótu klawiszowego (PG-05): panel otwierany
  // SYNCHRONICZNIE w obsłudze gestu (przed pierwszym await — inaczej Chrome
  // uzna, że gest wygasł), akcja do storage.session + broadcast.
  function dispatch(action, windowId) {
    let opened = null;
    try {
      opened = chrome.sidePanel && chrome.sidePanel.open ? chrome.sidePanel.open({ windowId }) : null;
    } catch (err) {
      console.debug('Ion SEO: nie udało się otworzyć panelu z menu:', err && err.message);
    }
    if (opened && opened.catch) opened.catch((err) => console.debug('Ion SEO: panel:', err && err.message));
    return (async () => {
      // Moduł mógł zostać wyłączony, zanim menu zdążyło się przerejestrować.
      const settings = await loadSettings();
      if (settings && !menuOn(settings, action.kind)) return null;
      if (chrome.storage && chrome.storage.session) {
        await chrome.storage.session.set({ [PENDING_KEY]: action });
      }
      // Już otwarty panel dostaje akcję od razu (zamknięty odczyta ją ze storage).
      chrome.runtime.sendMessage({ type: IonSEO.MSG.MENU_ACTION, action }, () => void chrome.runtime.lastError);
      return action;
    })();
  }

  function handleClick(info, tab) {
    const action = routeClick(info, tab);
    if (!action) return Promise.resolve(null);
    return dispatch(action, tab.windowId);
  }

  // Skrót „Wskaż element” (manifest commands: pick-element) = PPM „Wskaż element”.
  const COMMAND_ITEMS = { 'pick-element': 'ion-seo-pick' };
  function handleCommand(name, tab) {
    const menuItemId = COMMAND_ITEMS[name];
    if (!menuItemId) return Promise.resolve(null);
    return handleClick({ menuItemId, frameId: 0, pageUrl: (tab && tab.url) || null }, tab);
  }

  // v1.9.0: szybka akcja „Jakie technologie?” (menu ikony) — ten sam przepływ co PPM (panel w geście).
  function openTech(tab) {
    return dispatch({ id: genId('tech', tab.id, 0), kind: 'tech', menuItemId: null, tabId: tab.id, windowId: tab.windowId, frameId: 0, pageUrl: tab.url || null, at: Date.now() }, tab.windowId);
  }

  IonSEO.ContextMenu = {
    openTech,
    ROOT_ID,
    MENU,
    ACTIONS,
    COMMAND_ITEMS,
    PAGE_CONTEXTS,
    DOCUMENT_PATTERNS,
    PENDING_KEY,
    ACTION_TTL_MS,
    registerMenus,
    visibleItems,
    routeClick,
    handleClick,
    handleCommand,
  };
})(typeof window !== 'undefined' ? window : self);
