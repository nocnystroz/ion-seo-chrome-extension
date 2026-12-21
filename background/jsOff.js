/*
 * Ion SEO — F-DEV-06 „Wyłącz JS na tej karcie” (v1.1.0, spike D-114).
 *
 * Mechanizm: SESYJNA reguła declarativeNetRequest dla JEDNEJ karty (tabIds),
 * która dopisuje do odpowiedzi dokumentów (main_frame, sub_frame) nagłówek
 * `Content-Security-Policy: script-src 'none'`. Operacja `append` = osobna
 * polityka CSP obok polityki strony (obie obowiązują), więc istniejące CSP
 * strony nie jest osłabiane. Potem panel przeładowuje kartę.
 *
 * Uprawnienie: opcjonalne `declarativeNetRequestWithHostAccess` (bez
 * ostrzeżenia przy instalacji) + zgoda na domenę karty — panel prosi o oba
 * w jednym geście. Ten moduł NIGDY nie prosi o uprawnienia (SW nie ma gestu).
 *
 * Sprawdzone w Chromium (spike poza projektem): blokuje skrypty inline,
 * zewnętrzne, handlery on*, javascript:, srcdoc i ramki (same- i cross-origin)
 * także przy istniejącym CSP (nagłówek, nonce + strict-dynamic, meta);
 * content scripty wtyczki działają dalej (świat ISOLATED). Ograniczenia
 * (opisane w UI): <noscript> się NIE pokazuje (skrypty formalnie są
 * włączone — widok bez JS daje sandbox w zakładce SSR vs CSR); dokument
 * podany przez Service Workera strony z cache nie dostaje nagłówka (JS
 * działa); domeny bez zgody — bez zmian. Reguła działa w karcie także po
 * przejściu na inną domenę ze zgodą (wskaźnik w panelu i na ikonie).
 *
 * Cofnięcie: przełącznik w panelu, zamknięcie karty (tabs.onRemoved),
 * wyłączenie modułu / uprawnienia (JSOFF_RESET przed permissions.remove).
 * Reguły sesyjne Chrome kasuje sam przy restarcie przeglądarki i
 * przeładowaniu wtyczki. UWAGA (Chromium): po permissions.remove reguła
 * nadal działa, a API znika — dlatego zawsze najpierw RESET.
 *
 * Chromium: uprawnienie przyznane w trakcie działania — updateSessionRules
 * nie kończy się aż do ponownego uruchomienia wtyczki/przeglądarki (jak
 * webRequest, D-93). Po 3 s bez odpowiedzi zwracamy `restart` (panel pokazuje
 * przycisk „Uruchom ponownie wtyczkę”) i zapisujemy flagę w storage.session.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const PERMISSION = 'declarativeNetRequestWithHostAccess';
  const { state: STATE_KEY, restart: RESTART_KEY, stuck: STUCK_KEY } = IonSEO.JSOFF_KEYS;
  const CSP = "script-src 'none'";
  const TIMEOUT_MS = 3000;
  const BADGE = { text: 'NOJS', color: '#b42318' };

  const api = () => (global.chrome && chrome.declarativeNetRequest) || null;
  const ruleId = (tabId) => tabId; // id karty > 0 i unikalne w sesji przeglądarki
  const rule = (tabId) => ({
    id: ruleId(tabId),
    priority: 1,
    action: { type: 'modifyHeaders', responseHeaders: [{ header: 'Content-Security-Policy', operation: 'append', value: CSP }] },
    condition: { tabIds: [tabId], resourceTypes: ['main_frame', 'sub_frame'] },
  });

  const session = (key, fallback) => IonSEO.Storage.get(key, fallback, 'session');
  const setSession = (key, value) => IonSEO.Storage.set(key, value, 'session');

  function hasPermission() {
    return new Promise((resolve) => {
      try {
        chrome.permissions.contains({ permissions: [PERMISSION] }, (ok) => {
          void chrome.runtime.lastError;
          resolve(!!ok);
        });
      } catch {
        resolve(false);
      }
    });
  }

  // updateSessionRules z limitem czasu (Chromium: zawisa do restartu po przyznaniu w trakcie działania).
  function update(opts) {
    const d = api();
    if (!d) return Promise.resolve('no-api');
    return Promise.race([
      Promise.resolve()
        .then(() => d.updateSessionRules(opts))
        .then(() => 'ok', (e) => 'error:' + String((e && e.message) || e).slice(0, 120)),
      new Promise((r) => setTimeout(() => r('timeout'), TIMEOUT_MS)),
    ]);
  }

  async function setBadge(tabId, on) {
    if (!chrome.action || typeof tabId !== 'number') return;
    try {
      if (on) {
        await chrome.action.setBadgeText({ tabId, text: BADGE.text });
        await chrome.action.setBadgeBackgroundColor({ tabId, color: BADGE.color });
        await chrome.action.setTitle({ tabId, title: IonSEO.t('jsOffBadgeTitle') });
      } else {
        await chrome.action.setBadgeText({ tabId, text: '' });
        await chrome.action.setTitle({ tabId, title: IonSEO.t('extActionTitle') });
        if (IonSEO.Advanced) await IonSEO.Advanced.applyBadge(tabId);
      }
    } catch {
      /* karta zamknięta */
    }
  }

  async function set(tabId, on) {
    if (typeof tabId !== 'number' || tabId < 1) return { ok: false, error: 'bad-tab' };
    const st = await session(STATE_KEY, {});
    if (on) {
      if (IonSEO.Modules && IonSEO.Storage && !IonSEO.Modules.isOn(await IonSEO.Storage.getSettings(), 'devtools')) return { ok: false, error: 'module-off' };
      if (!(await hasPermission()) || !api()) return { ok: false, error: 'no-permission' };
      const r = await update({ removeRuleIds: [ruleId(tabId)], addRules: [rule(tabId)] });
      if (r === 'timeout') {
        await setSession(RESTART_KEY, true);
        return { ok: false, error: 'restart' };
      }
      if (r !== 'ok') return { ok: false, error: r };
      await setSession(RESTART_KEY, false);
      st[tabId] = { at: Date.now() };
      await setSession(STATE_KEY, st);
      await setBadge(tabId, true);
      return { ok: true, on: true };
    }
    if (api()) await update({ removeRuleIds: [ruleId(tabId)] });
    delete st[tabId];
    await setSession(STATE_KEY, st);
    await setBadge(tabId, false);
    return { ok: true, on: false };
  }

  // Wszystkie reguły tej wtyczki — przed oddaniem uprawnienia (Ustawienia, moduły).
  async function reset() {
    const d = api();
    const st = await session(STATE_KEY, {});
    if (d) {
      let ids = Object.keys(st).map(Number);
      try {
        ids = ids.concat((await Promise.race([d.getSessionRules(), new Promise((r) => setTimeout(() => r([]), TIMEOUT_MS))])).map((x) => x.id));
      } catch {
        /* brak API */
      }
      if (ids.length) await update({ removeRuleIds: [...new Set(ids)] });
    }
    for (const id of Object.keys(st)) await setBadge(Number(id), false);
    await setSession(STATE_KEY, {});
    return { ok: true, removed: Object.keys(st).length };
  }

  async function forgetTab(tabId) {
    const st = await session(STATE_KEY, {});
    if (api()) await update({ removeRuleIds: [ruleId(tabId)] });
    if (st[tabId]) {
      delete st[tabId];
      await setSession(STATE_KEY, st);
    }
    const stuck = await session(STUCK_KEY, {});
    if (stuck[tabId]) {
      delete stuck[tabId];
      await setSession(STUCK_KEY, stuck);
    }
  }

  // Uprawnienie cofnięte spoza wtyczki (chrome://extensions): API znika, a
  // reguła działa do zamknięcia karty / restartu — oznaczamy karty jako „utknięte”.
  async function onPermissionsRemoved(removed) {
    if (!removed || !(removed.permissions || []).includes(PERMISSION)) return;
    const st = await session(STATE_KEY, {});
    if (!Object.keys(st).length) return;
    const stuck = await session(STUCK_KEY, {});
    for (const id of Object.keys(st)) stuck[id] = true;
    await setSession(STUCK_KEY, stuck);
    await setSession(STATE_KEY, {});
  }

  // Po starcie SW: stan bez reguły (np. po przeładowaniu wtyczki) = wyłączony.
  async function reconcile() {
    const st = await session(STATE_KEY, {});
    const d = api();
    if (!Object.keys(st).length || !d) return;
    let rules = null;
    try {
      rules = await Promise.race([d.getSessionRules(), new Promise((r) => setTimeout(() => r(null), TIMEOUT_MS))]);
    } catch {
      rules = null;
    }
    if (!rules) return;
    const live = new Set(rules.map((r) => r.id));
    let changed = false;
    for (const id of Object.keys(st)) {
      if (!live.has(ruleId(Number(id)))) {
        delete st[id];
        changed = true;
      }
    }
    if (changed) await setSession(STATE_KEY, st);
  }

  async function applyBadge(tabId) {
    const st = await session(STATE_KEY, {});
    if (st[tabId]) await setBadge(tabId, true);
  }

  IonSEO.JsOff = { set, reset, forgetTab, onPermissionsRemoved, reconcile, applyBadge };
})(typeof window !== 'undefined' ? window : self);
