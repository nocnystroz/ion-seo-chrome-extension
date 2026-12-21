/*
 * Ion SEO — F-DEV-06 „Wyłącz JS na tej karcie” w zakładce Narzędzia (v1.1.0).
 * Panel prosi o opcjonalne `declarativeNetRequestWithHostAccess` + zgodę na
 * domenę karty JEDNYM oknem w geście, potem SW (background/jsOff.js) dodaje
 * sesyjną regułę CSP `script-src 'none'` dla tej karty, a panel przeładowuje
 * kartę. Wskaźnik: pasek „JS wyłączony” nad treścią panelu + badge NOJS na
 * ikonie. Cofnięcie: przycisk (tu albo na pasku), zamknięcie karty, wyłączenie
 * modułu Narzędzia / uprawnienia w Ustawieniach.
 */
(function () {
  const P = window.IonPanel;
  const { els, t, state, MSG } = P;
  const PERM = 'declarativeNetRequestWithHostAccess';

  const toSw = (msg) => new Promise((resolve) => chrome.runtime.sendMessage(msg, (r) => resolve((void chrome.runtime.lastError, r || null))));

  // Stan czytamy wprost z storage.session (zapisuje go SW) — bez komunikatu do SW przy każdym renderze.
  P.jsOffStatus = async function jsOffStatus() {
    if (!state.tab) return null;
    const id = state.tab.id;
    const K = window.IonSEO.JSOFF_KEYS;
    const [on, restart, stuck] = await Promise.all([P.Storage.get(K.state, {}, 'session'), P.Storage.get(K.restart, false, 'session'), P.Storage.get(K.stuck, {}, 'session')]);
    const st = { on: !!(on && on[id]), restart: restart === true, stuck: !!(stuck && stuck[id]) };
    if (!state.tab || state.tab.id !== id) return null;
    renderState(st);
    return st;
  };

  function renderState(st) {
    const on = !!(st && st.on);
    if (els.btnJsOff) {
      els.btnJsOff.textContent = t(on ? 'btnJsOn' : 'btnJsOff');
      els.btnJsOff.setAttribute('aria-pressed', on ? 'true' : 'false');
      els.btnJsOff.disabled = !state.tab || !P.hasAccess();
    }
    P.show(els.jsoffBar, on || !!(st && st.stuck));
    if (els.btnJsoffRestart) P.show(els.btnJsoffRestart, !!(st && st.restart));
    if (st && st.stuck) els.jsoffStatus.textContent = t('jsOffStuck');
  }

  // Włączenie: prośba o uprawnienie MUSI paść synchronicznie w obsłudze kliknięcia.
  function onToggle() {
    const tab = state.tab;
    if (!tab || !P.hasAccess()) {
      els.jsoffStatus.textContent = t('analyzeNoAccess');
      return Promise.resolve(null);
    }
    const on = els.btnJsOff.getAttribute('aria-pressed') !== 'true';
    if (!on) return set(false);
    return P.optPerm.request(PERM, P.tabOrigins()).then((granted) => {
      if (!granted) {
        els.jsoffStatus.textContent = t('permDenied', PERM);
        return null;
      }
      return set(true);
    });
  }

  async function set(on) {
    const tab = state.tab;
    const res = await toSw({ type: MSG.JSOFF_SET, tabId: tab.id, on });
    if (!res || !res.ok) {
      const restart = res && res.error === 'restart';
      els.jsoffStatus.textContent = t(restart ? 'jsOffRestart' : res && res.error === 'module-off' ? 'jsOffModuleOff' : 'jsOffFailed');
      renderState({ on: false, restart });
      return res;
    }
    els.jsoffStatus.textContent = t(on ? 'jsOffDone' : 'jsOnDone');
    renderState({ on: res.on });
    await chrome.tabs.reload(tab.id, { bypassCache: true });
    return res;
  }

  P.bindJsOffEvents = function bindJsOffEvents() {
    Object.assign(els, {
      btnJsOff: P.qs('#btn-jsoff'),
      jsoffStatus: P.qs('#jsoff-status'),
      btnJsoffRestart: P.qs('#btn-jsoff-restart'),
      jsoffBar: P.qs('#jsoff-bar'),
    });
    els.btnJsOff.addEventListener('click', () => P.busy(els.btnJsOff, onToggle));
    P.qs('#btn-jsoff-bar-on').addEventListener('click', () => state.tab && set(false));
    // Ponowne uruchomienie wtyczki (Chromium: reguły po przyznaniu w trakcie działania) — tylko na kliknięcie.
    els.btnJsoffRestart.addEventListener('click', () => chrome.runtime.reload());
  };
})();
