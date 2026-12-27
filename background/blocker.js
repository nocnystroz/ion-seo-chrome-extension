/*
 * Ion SEO — blokowanie kodów śledzących (v1.10.0): JEDYNY właściciel reguł dynamicznych DNR. Źródłem prawdy są
 * ustawienia (settings.block); panel, Ustawienia i menu ikony tylko je zmieniają i proszą Chrome o uprawnienia.
 * Ten plik nigdy o nic nie prosi. Stan dla UI: storage.session `ionseo_block_status` {ok, error, rules, at}.
 * Jak przy „Wyłącz JS”: tuż po przyznaniu uprawnienia Chromium potrafi zawiesić API do restartu wtyczki → 'restart'.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  const B = () => IonSEO.BlockList;
  const STATUS_KEY = 'ionseo_block_status';
  const TIMEOUT_MS = 3000;
  const COLOR = '#475467';

  let chain = Promise.resolve();
  const api = () => (global.chrome && chrome.declarativeNetRequest) || null;

  const contains = (req) =>
    new Promise((resolve) => {
      try {
        chrome.permissions.contains(req, (ok) => resolve((void chrome.runtime.lastError, !!ok)));
      } catch {
        resolve(false);
      }
    });

  const limited = (p) => Promise.race([p, new Promise((r) => setTimeout(() => r('restart'), TIMEOUT_MS))]);

  async function apply() {
    const block = B().normalize((await IonSEO.Storage.getSettings()).block);
    const d = api();
    const wanted = B().rules(block, chrome.runtime.id);
    let error = null;
    let count = 0;
    if (!d || typeof d.getDynamicRules !== 'function') {
      if (wanted.length) error = 'no-permission';
    } else {
      try {
        const current = await limited(d.getDynamicRules());
        if (current === 'restart') error = 'restart';
        else {
          const removeRuleIds = current.map((r) => r.id).filter((id) => id >= B().RULE_BASE);
          if (removeRuleIds.length || wanted.length) {
            const res = await limited(d.updateDynamicRules({ removeRuleIds, addRules: wanted }).then(() => 'ok'));
            if (res !== 'ok') error = 'restart';
          }
          if (!error) count = wanted.length;
        }
      } catch (e) {
        error = 'rule';
        console.debug('Ion SEO: blokada:', e && e.message);
      }
    }
    if (!error && wanted.length && !(await contains({ origins: B().origins(block.mode, block.sites) }))) error = 'no-host';
    const status = { ok: !error, error, rules: count, mode: block.mode, at: Date.now() };
    await IonSEO.Storage.set(STATUS_KEY, status, 'session');
    return status;
  }

  async function applyBadge(tabId, url) {
    const s = await IonSEO.Storage.getSettings();
    const st = await IonSEO.Storage.get(STATUS_KEY, null, 'session');
    if (IonSEO.setLang) IonSEO.setLang(s.lang);
    const on = !!url && (!st || st.ok) && B().activeFor(s.block, url);
    await IonSEO.Badge.offer(tabId, 'block', on ? { text: 'BLK', color: COLOR, title: IonSEO.t('blockBadgeTitle'), low: s.block.mode === 'all' } : null);
  }

  async function refreshBadges() {
    let tabs = [];
    try {
      tabs = (await chrome.tabs.query({})) || [];
    } catch {
      /* brak API */
    }
    for (const tab of tabs) await applyBadge(tab.id, tab.url);
  }

  // Zapisy po kolei: dwie szybkie zmiany nie nadpisują się w DNR.
  function sync() {
    const run = chain.then(async () => {
      const status = await apply();
      await refreshBadges();
      return status;
    });
    chain = run.catch(() => {});
    return run;
  }

  IonSEO.Blocker = { STATUS_KEY, sync, applyBadge };
})(typeof window !== 'undefined' ? window : self);
