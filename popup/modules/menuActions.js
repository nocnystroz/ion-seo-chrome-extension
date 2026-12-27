/*
 * Ion SEO — wykonanie akcji z menu PPM w panelu (F-UI-03/04). Wzorzec:
 * IonScrape (captureStep.js: handleCaptureAction / consumePendingCapture).
 *
 * Akcja przychodzi dwiema drogami: broadcast MSG.MENU_ACTION (panel otwarty)
 * i chrome.storage.session[MENU_PENDING_KEY] (panel dopiero się otwiera).
 * Każde id wykonujemy DOKŁADNIE RAZ; akcje starsze niż TTL (60 s) pomijamy.
 */
(function () {
  const P = window.IonPanel;
  const { MSG, state, t } = P;
  const PENDING_KEY = window.IonSEO.MENU_PENDING_KEY;
  const ACTION_TTL_MS = 60000;

  // Kolejność i wersje jak w background/contextMenu.js (MENU[].since).
  const ACTIONS = {
    'analyze-page': { titleKey: 'menuAnalyzePage', since: '0.1.1' },
    'ssr-element': { titleKey: 'menuSsrElement', since: '0.2.0' },
    'element-source': { titleKey: 'menuElementSource', since: '0.3.0' },
    'trace-link': { titleKey: 'menuTraceLink', since: '0.6.0' },
    'check-link': { titleKey: 'menuCheckLink', since: '0.4.0' },
    'check-image': { titleKey: 'menuCheckImage', since: '0.4.0' },
    'ngrams-selection': { titleKey: 'menuNgramsSelection', since: '0.1.4' },
    'analyze-selection': { titleKey: 'menuAnalyzeSelection', since: '0.1.4' },
    pick: { titleKey: 'menuPick', since: '0.1.0' },
  };
  P.MENU_ACTIONS = ACTIONS;

  const handled = new Set();
  P.menuLog = []; // wykonane akcje (diagnostyka i testy)

  function clearPending(id) {
    if (!chrome.storage || !chrome.storage.session) return;
    chrome.storage.session.get([PENDING_KEY], (res) => {
      const cur = res && res[PENDING_KEY];
      if (cur && cur.id === id) chrome.storage.session.remove([PENDING_KEY]);
    });
  }

  function planned(kind) {
    const a = ACTIONS[kind];
    return t('actionPlanned', t(a.titleKey), a.since);
  }

  // Zwraca true, gdy element spod PPM jest znany (karta elementu pokazana).
  async function showContextElement(action, withPlannedNotice = true) {
    P.switchView('element');
    let res = null;
    if (P.hasAccess()) {
      // Bez zgody na domenę content script nie istniał w chwili PPM —
      // świeże wstrzyknięcie (grant activeTab z menu) nie zna elementu.
      if (!state.contentReady) state.contentReady = await P.injectContent(state.tab.id, action.frameId || 0);
      res = await P.sendToTab({ type: MSG.GET_CONTEXT_ELEMENT }, action.frameId || 0);
    }
    if (res && res.ok && res.element) {
      P.onElementPicked(res.element, action.frameId || 0);
      if (withPlannedNotice) P.setNotice(planned(action.kind));
      return true;
    }
    P.setNotice(t('actionNeedReclick') + (withPlannedNotice ? ' ' + planned(action.kind) : ''));
    return false;
  }

  // v0.2.0: PPM „SSR vs CSR dla tego elementu”. Klik w menu to gest
  // użytkownika — jeśli nie ma jeszcze surowego HTML dla tego adresu,
  // pobieramy go raz (re-fetch z tej samej domeny, D-44).
  async function ssrElement(action) {
    if (!(await showContextElement(action, false))) return false;
    if (action.frameId) {
      P.setNotice(t('elSsrFrameOnly'));
      return false;
    }
    if (!P.ssrFor()) {
      P.setNotice(t('ssrRunning'));
      await P.runSsr({ variant: 'user' });
    }
    await P.renderElementSsr();
    P.setNotice(P.ssrFor() ? t('ssrElementNotice') : t('ssrElementFailed'));
    return !!P.ssrFor();
  }

  // v0.3.0: PPM „Skąd pochodzi ten element” (F-NET-03). Klik w menu to gest —
  // bez mapy AJAX dla tego adresu analizujemy po fakcie (Resource Timing,
  // zapis hooków, jeśli trwała obserwacja; SSR vs CSR z jednym re-fetchem).
  async function elementSource(action) {
    if (!(await showContextElement(action, false))) return false;
    if (action.frameId) {
      P.setNotice(t('elSsrFrameOnly'));
      return false;
    }
    if (!P.netFor()) {
      P.setNotice(t('netAnalyzing'));
      await P.netAnalyze({ fresh: true });
    }
    await P.renderElementSource();
    P.setNotice(P.netFor() ? t('elSourceNotice') : t('elSourceFailed'));
    return !!P.netFor();
  }

  // `loaded` = karta właśnie załadowana przez handleMenuAction (loadForTab
  // sam uruchamia analizę, więc „Analizuj stronę” nie skanuje drugi raz).
  async function runAction(action, loaded = false) {
    const kind = action.kind;
    switch (kind) {
      case 'tech':
        P.setNotice(P.hasAccess() ? '' : t('analyzeNoAccess'));
        P.switchView('tech');
        return P.hasAccess() ? !!(await P.techScan()) : false;
      case 'pick':
        P.setNotice('');
        if (!P.hasAccess()) {
          state.pendingAction = action;
          P.setNotice(t('actionWaitingAccess', t(ACTIONS.pick.titleKey)));
          P.switchView('element');
          return false;
        }
        return P.startPick(action.frameId || 0);
      case 'analyze-selection':
      case 'ngrams-selection':
        // F-PCK-05: działa także bez dostępu do strony (info.selectionText).
        P.setNotice('');
        return P.showMenuSelection(action, kind === 'ngrams-selection');
      case 'analyze-page':
        P.switchView('overview');
        P.setNotice('');
        if (!P.hasAccess()) {
          state.pendingAction = action;
          P.setNotice(t('actionWaitingAccess', t(ACTIONS['analyze-page'].titleKey)));
          return false;
        }
        return !!(loaded && state.analysis ? state.analysis : await P.analyze());
      // v0.4.0: status adresu z menu (popup/modules/urlCheck.js). v0.6.0:
      // „Śledź przekierowania” — pełny łańcuch w trybie ADV, bez niego adres końcowy.
      case 'check-link':
      case 'check-image':
        P.setNotice('');
        return P.urlCheckFromMenu(action);
      case 'trace-link':
        P.setNotice('');
        return P.urlCheckFromMenu(action);
      case 'ssr-element':
        return ssrElement(action);
      case 'element-source':
        return elementSource(action);
      default:
        return false;
    }
  }

  // Zwraca true/false (wykonano) albo null (pominięto: duplikat/TTL/śmieci).
  P.handleMenuAction = async function handleMenuAction(action) {
    if (!action || !action.id || !(ACTIONS[action.kind] || action.kind === 'tech') || handled.has(action.id)) return null;
    if (Date.now() - (action.at || 0) > ACTION_TTL_MS) {
      clearPending(action.id);
      return null;
    }
    handled.add(action.id);
    P.menuLog.push(action.id);
    clearPending(action.id);
    const switching = !state.tab || state.tab.id !== action.tabId;
    if (switching) await P.loadForTab(action.tabId);
    return runAction(action, switching);
  };

  P.consumePendingMenuAction = function consumePendingMenuAction() {
    if (!chrome.storage || !chrome.storage.session) return Promise.resolve(null);
    return new Promise((resolve) => {
      chrome.storage.session.get([PENDING_KEY], (res) => resolve((res && res[PENDING_KEY]) || null));
    }).then((action) => (action ? P.handleMenuAction(action) : null));
  };

  // Po „Zezwól” — dokończ akcję, która czekała na dostęp.
  P.resumePendingAction = function resumePendingAction() {
    const a = state.pendingAction;
    state.pendingAction = null;
    if (a && P.hasAccess() && state.tab && state.tab.id === a.tabId) return runAction(a);
    return null;
  };
})();
