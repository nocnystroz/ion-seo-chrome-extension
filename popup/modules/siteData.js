/*
 * Ion SEO — wspólne operacje na danych strony dla zakładek Zasoby, Cache,
 * Ciasteczka i „Wyłącz JS” (v1.1.0):
 *  - opcjonalne uprawnienia (`cookies`, `browsingData`,
 *    `declarativeNetRequestWithHostAccess`): prośba WYŁĄCZNIE w geście
 *    (pierwsze wywołanie w obsłudze kliknięcia); oddanie (permissions.remove)
 *    w Ustawieniach → Uprawnienia opcjonalne i po wyłączeniu modułu;
 *  - potwierdzenie w panelu (P.confirmBox) — operacje destrukcyjne nigdy bez
 *    jawnego „Tak” i nigdy automatycznie (panel boczny nie pokazuje confirm());
 *  - ciasteczka serwisu strony przez chrome.cookies (tylko z uprawnieniem),
 *    kopia do cofnięcia ostatniej operacji WYŁĄCZNIE w storage.session
 *    (`ionseo_cookie_undo`; Chrome kasuje ją po sesji, przycisk „Usuń kopię”).
 *    Wartości ciasteczek nigdy nie trafiają do logów ani storage.local;
 *  - content/resScan.js wstrzykiwany na żądanie (jak content/cwv.js).
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { t, state } = P;

  P.RES_FILES = ['shared/seo/cmp.js', 'content/resScan.js'];
  P.UNDO_KEY = 'ionseo_cookie_undo';
  P.CLEAN_KEY = 'ionseo_clean_backup';

  // ---------- opcjonalne uprawnienia API ----------
  P.optPerm = {
    has: (name) => P.Permissions.containsApi(name),
    // Bez await przed wywołaniem — inaczej Chrome uzna, że gest wygasł.
    request: (name, origins) =>
      new Promise((resolve) => {
        try {
          const req = { permissions: [name] };
          if (origins && origins.length) req.origins = origins;
          chrome.permissions.request(req, (ok) => {
            void chrome.runtime.lastError;
            resolve(!!ok);
          });
        } catch {
          resolve(false);
        }
      }),
  };

  // Wzorce originu karty (http i https, z wariantem www jak w D-12) do jednej prośby z uprawnieniem API.
  P.tabOrigins = function tabOrigins() {
    if (!state.tab || !state.tab.url) return [];
    const host = P.Permissions.hostnameFromUrl(state.tab.url);
    return host ? P.Permissions.originsForHostname(host, { includeWww: true }) : [];
  };

  // ---------- potwierdzenie w panelu ----------
  // Zwraca Promise<boolean>. Jedno pytanie naraz w kontenerze; Esc = „Nie”.
  P.confirmBox = function confirmBox(container, { text, detail, yesKey = 'btnConfirmYes', noKey = 'btnConfirmNo', danger = true }) {
    container.textContent = '';
    return new Promise((resolve) => {
      const box = P.el('div', `ion-confirm${danger ? ' danger' : ''}`);
      box.setAttribute('role', 'alertdialog');
      const msg = P.el('p', 'ion-confirm-text', text);
      msg.id = `${container.id || 'confirm'}-text`;
      box.setAttribute('aria-labelledby', msg.id);
      box.appendChild(msg);
      if (detail) box.appendChild(P.el('p', 'ion-muted ion-wrap-anywhere', detail));
      const row = P.el('div', 'ion-actions');
      const yes = P.el('button', `ion-btn${danger ? ' danger' : ''}`, t(yesKey));
      yes.type = 'button';
      yes.dataset.confirm = 'yes';
      P.tip(yes, 'tipConfirmYes');
      const no = P.el('button', 'ion-btn secondary', t(noKey));
      no.type = 'button';
      no.dataset.confirm = 'no';
      P.tip(no, 'tipConfirmNo');
      const done = (v) => {
        container.textContent = '';
        resolve(v);
      };
      yes.addEventListener('click', () => done(true));
      no.addEventListener('click', () => done(false));
      box.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') done(false);
      });
      row.append(yes, no);
      box.appendChild(row);
      container.appendChild(box);
      no.focus();
    });
  };

  // Problemy z zakładek Zasoby / Cache / Ciasteczka trafiają do analizy (lista
  // problemów, odznaki, „Do poprawy”) bez ponownego skanu strony; audyt bierze
  // dane z P.auditContext.
  P.setExtraFindings = function setExtraFindings(part, findings) {
    const a = state.analysis;
    if (!a) return;
    a[part] = { findings: findings || [] };
    if (P.views.audit) P.views.audit.render(a);
    if (P.refreshNav) P.refreshNav();
    if (P.renderTodo) P.renderTodo(a);
  };

  // ---------- content/resScan.js ----------
  P.resSend = async function resSend(message) {
    if (!state.tab || !P.hasAccess()) return null;
    const tabId = state.tab.id;
    if (!state.contentReady) state.contentReady = await P.injectContent(tabId, 0);
    if (!state.contentReady) return null;
    let res = await P.sendToTab(message, 0);
    if (res) return res;
    try {
      await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, files: P.RES_FILES });
    } catch {
      return null;
    }
    res = await P.sendToTab(message, 0);
    return res;
  };

  // Strona ładuje się ponownie (przeładowanie z panelu) — czekamy na „complete”.
  P.reloadAndWait = function reloadAndWait(opts, timeoutMs = 20000) {
    const tabId = state.tab && state.tab.id;
    if (typeof tabId !== 'number') return Promise.resolve(false);
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => {
        if (done) return;
        done = true;
        chrome.tabs.onUpdated.removeListener(onUpd);
        clearTimeout(timer);
        resolve(v);
      };
      const onUpd = (id, info) => {
        if (id === tabId && info && info.status === 'complete') finish(true);
      };
      const timer = setTimeout(() => finish(false), timeoutMs);
      chrome.tabs.onUpdated.addListener(onUpd);
      Promise.resolve(chrome.tabs.reload(tabId, opts || {})).catch(() => finish(false));
    });
  };

  // ---------- ciasteczka (chrome.cookies, opcjonalne uprawnienie) ----------
  P.pageUrl = () => (state.scan && state.scan.url) || (state.tab && state.tab.url) || '';
  P.pageSite = () => {
    try {
      return IonSEO.ThirdParty.site(new URL(P.pageUrl()).hostname);
    } catch {
      return '';
    }
  };

  const keyOf = (c) => `${c.domain}|${c.path}|${c.name}|${c.partitionKey ? JSON.stringify(c.partitionKey) : ''}|${c.storeId || ''}`;

  // Ciasteczka serwisu strony (domena rejestrowa + subdomeny) i partycjonowane
  // dla tej strony (CHIPS, jeśli przeglądarka je obsługuje). Wymaga `cookies`
  // i zgody na hosty (Chrome zwraca tylko domeny, do których mamy dostęp).
  P.cookiesRead = async function cookiesRead() {
    if (!chrome.cookies) return null;
    const site = P.pageSite();
    if (!site) return [];
    const out = new Map();
    const add = (list) => {
      for (const c of list || []) out.set(keyOf(c), c);
    };
    try {
      add(await chrome.cookies.getAll({ domain: site }));
    } catch {
      /* brak dostępu */
    }
    try {
      add(await chrome.cookies.getAll({ url: P.pageUrl() }));
    } catch {
      /* brak dostępu */
    }
    try {
      // topLevelSite = schemat + domena rejestrowa (bez subdomeny), nie origin karty.
      add(await chrome.cookies.getAll({ partitionKey: { topLevelSite: `${new URL(P.pageUrl()).protocol}//${site}` } }));
    } catch {
      /* przeglądarka bez CHIPS w API */
    }
    return [...out.values()].filter((c) => IonSEO.Cookies.inScope(c, P.pageUrl()) || c.partitionKey);
  };

  // Kopia do cofnięcia OSTATNIEJ operacji (nadpisuje poprzednią). Tylko storage.session.
  // Zwraca true / false (Storage.set): false = kopii nie zapisano → operacji nieodwracalnej nie wolno zaczynać (WK-03).
  P.cookieBackup = function cookieBackup(cookies, labelKey) {
    return P.Storage.set(P.UNDO_KEY, { at: Date.now(), url: P.pageUrl(), site: P.pageSite(), labelKey, cookies: cookies.map((c) => Object.assign({}, c)) }, 'session');
  };
  P.cookieUndoInfo = async function cookieUndoInfo() {
    const b = await P.Storage.get(P.UNDO_KEY, null, 'session');
    return b && b.site === P.pageSite() ? b : null;
  };
  P.cookieUndoDrop = () => P.Storage.removeKeys([P.UNDO_KEY], 'session');

  P.cookiesRemove = async function cookiesRemove(list) {
    let n = 0;
    for (const c of list) {
      try {
        const d = IonSEO.Cookies.toRemoveDetails(c);
        if (d && (await chrome.cookies.remove(d))) n++;
      } catch {
        /* pojedyncze niepowodzenie nie przerywa */
      }
    }
    return n;
  };

  // Przywrócenie 1:1 (atrybuty, HttpOnly, partycja). Wygasłe pomijamy.
  P.cookiesSet = async function cookiesSet(list) {
    let n = 0;
    const now = Date.now() / 1000;
    for (const c of list) {
      const d = c.url ? c : IonSEO.Cookies.toSetDetails(c);
      if (!d) continue; // v1.7.2 (F-01): niepoprawna domena / ścieżka — nigdy nie budujemy adresu z niezwalidowanego napisu
      if (typeof d.expirationDate === 'number' && d.expirationDate <= now) continue;
      try {
        if (await chrome.cookies.set(d)) n++;
      } catch {
        /* np. ciasteczko odrzucone przez przeglądarkę */
      }
    }
    return n;
  };

  // Cofnięcie ostatniej operacji: usuń bieżące ciasteczka serwisu i przywróć kopię.
  P.cookieUndo = async function cookieUndo() {
    const b = await P.cookieUndoInfo();
    if (!b || !chrome.cookies) return null;
    const cur = (await P.cookiesRead()) || [];
    await P.cookiesRemove(cur);
    const restored = await P.cookiesSet(b.cookies);
    await P.cookieUndoDrop();
    return { restored, total: b.cookies.length };
  };
})();
