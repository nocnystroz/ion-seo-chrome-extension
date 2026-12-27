/*
 * Ion SEO — karta „Włącz pełne możliwości” w panelu (v1.8.0, D-273).
 *
 *  - pokazywana przy pierwszym uruchomieniu (nav.fullPending, ustawiane po bramce prywatności), dopóki użytkownik nie
 *    wybierze „Włącz pełne możliwości” albo „Na razie pomiń”; nie pokazuje się, gdy tryb zaawansowany już działa;
 *  - jeden przycisk = jedno okno zgody Chrome: opcjonalne webRequest + stały dostęp do domeny bieżącej karty
 *    (IonSEO.AdvMode.enable — permissions.request synchronicznie w geście kliknięcia; ta sama logika co Ustawienia);
 *  - uczciwie o ponownym uruchomieniu (D-93): po zgodzie karta mówi, że dane webRequest popłyną po ponownym
 *    uruchomieniu wtyczki, i daje przycisk (chrome.runtime.reload() tylko na kliknięcie — zamyka panel);
 *  - bez nowych wymaganych uprawnień; odmowa w oknie Chrome = nic się nie zmienia.
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { state, t, Storage, Permissions } = P;
  const $ = (id) => document.getElementById(id);

  async function closeCard(focus) {
    P.show($('full-card'), false);
    await Storage.updateNav((n) => Object.assign({}, n, { fullPending: false }));
    if (focus && P.els.btnLauncher) P.els.btnLauncher.focus();
  }

  function render(st, extra) {
    const enable = $('btn-full-enable');
    const skip = $('btn-full-skip');
    const restart = $('btn-full-restart');
    const out = $('full-state');
    if (!enable) return;
    P.show(enable, !st.on);
    P.show(restart, !!st.restart);
    skip.textContent = st.on ? t('btnFullClose') : t('btnFullSkip');
    if (extra) out.textContent = extra;
    else if (st.restart) out.textContent = t('fullStateRestart');
    else if (st.on) out.textContent = t('fullStateOn');
    else out.textContent = '';
  }

  P.fullModeOrigins = function fullModeOrigins() {
    const host = state.hostname || '';
    return host && Permissions.isValidHostname(host) ? Permissions.originsForHostname(host, { includeWww: true }) : [];
  };

  function onEnable() {
    const origins = P.fullModeOrigins();
    // AdvMode.enable woła chrome.permissions.request od razu (gest kliknięcia) — nic asynchronicznego przed nim.
    return IonSEO.AdvMode.enable({ origins, settleMs: P.fullSettleMs }).then(async (res) => {
      if (!res.granted) {
        render(res, t('fullStateDenied'));
        return res;
      }
      await Storage.updateNav((n) => Object.assign({}, n, { fullPending: false }));
      // Dostęp do domeny przyznany razem z webRequest → panel działa jak po „Zezwól”.
      if (res.origins.length && state.tab && state.access !== 'granted') {
        state.access = 'granted';
        if (!state.contentReady) state.contentReady = await P.injectContent(state.tab.id, 0);
        P.renderAccess('granted');
      }
      render(res);
      // v1.9.0: w tym samym kroku pobierana jest baza technologii (GitHub); błąd nie blokuje reszty.
      if (P.techDbDownload) {
        const restart = $('btn-full-restart');
        P.show(restart, false); // restart przerwałby pobieranie
        await P.techDbDownload((text) => ($('full-state').textContent = text)).then((db) => {
          render(res);
          const extra = db.ok ? t('techDbDone', db.count) : t('techDbFailed', db.error);
          $('full-state').textContent = [$('full-state').textContent, extra].filter(Boolean).join(' ');
        });
      }
      return res;
    });
  }
  P.fullModeEnable = onEnable;

  P.mountFullMode = async function mountFullMode() {
    const card = $('full-card');
    if (!card) return;
    $('btn-full-enable').addEventListener('click', onEnable);
    $('btn-full-skip').addEventListener('click', () => closeCard(true));
    $('btn-full-restart').addEventListener('click', () => IonSEO.AdvMode.restartExtension());
    const nav = await Storage.getNav();
    const st = await IonSEO.AdvMode.status();
    P.show(card, nav.fullPending === true && !st.on);
    render(st);
    // SW ustawia / kasuje flagę restartu (D-93) — karta mówi prawdę także po fakcie.
    if (chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener(async (changes, area) => {
        if (area === 'session' && changes[IonSEO.AdvMode.RESTART_KEY] && !card.classList.contains('ion-hidden')) render(await IonSEO.AdvMode.status());
      });
    }
  };
})();
