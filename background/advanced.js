/*
 * Ion SEO — tryb zaawansowany (ADV, v0.6.0): nasłuch webRequest w service
 * workerze. F-HTTP-03 (pełny łańcuch przekierowań nawigacji karty i „Śledź
 * przekierowania linku”), F-HTTP-06 (badge przy nawigacji).
 *
 * Zasady (D-02, D-78…D-81):
 *  - `webRequest` jest wyłącznie w optional_permissions; prosi o nie
 *    Ustawienia w geście, po wyłączeniu Ustawienia wołają permissions.remove;
 *  - listenery istnieją tylko, gdy Chrome dał uprawnienie (chrome.webRequest
 *    jest wtedy zdefiniowane) — rejestrujemy je synchronicznie przy starcie
 *    workera (MV3 budzi uśpiony SW tylko dla listenerów z pierwszego obiegu);
 *  - każde zdarzenie przechodzi przez bramkę: ADV włączone w ustawieniach
 *    ORAZ adres w zakresie zgody domenowej (przyznane originy z
 *    permissions.getAll). Spoza zakresu nic nie zapisujemy (nawet adresu),
 *    poza Location hopu już zapisanego (to wartość nagłówka hosta ze zgodą);
 *  - nagrania hopów karty: storage.session `ionseo_hops_<tabId>` (≤ 6
 *    łańcuchów), czyszczone przy zamknięciu karty i przy wyłączeniu ADV;
 *    nic nie trafia do storage.local ani poza urządzenie;
 *  - bez 'blocking' i bez 'extraHeaders' (Set-Cookie, Cookie niewidoczne);
 *  - Chrome (sprawdzone w Chromium 14x) zaczyna dostarczać zdarzenia
 *    webRequest dopiero po ponownym załadowaniu wtyczki, jeśli uprawnienie
 *    przyznano w trakcie działania (D-93): flaga `ionseo_adv_restart` w
 *    storage.session (znika sama przy przeładowaniu wtyczki / restarcie
 *    przeglądarki) — do tego czasu panel i Ustawienia mówią „wymaga
 *    ponownego uruchomienia”. Pierwsze dostarczone zdarzenie kasuje flagę.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  const RC = () => IonSEO.RedirectChain;

  const EVENTS = ['onBeforeRequest', 'onBeforeRedirect', 'onCompleted', 'onErrorOccurred'];
  const FILTER = { urls: ['http://*/*', 'https://*/*'], types: ['main_frame', 'xmlhttprequest'] };
  const TRACE_TTL_MS = 60000;
  const STALE_MS = 15000;
  const hopsKey = (tabId) => 'ionseo_hops_' + tabId;
  const RESTART_KEY = 'ionseo_adv_restart';
  IonSEO.ADV_RESTART_KEY = RESTART_KEY;
  IonSEO.hopsSessionKey = hopsKey;

  const live = new Map(); // requestId → łańcuch w toku
  // Łańcuchy zamknięte hopem na domenie bez zgody: jeśli kolejny hop wraca na
  // domenę ze zgodą, Chrome przyśle onBeforeRequest z tym samym requestId —
  // wtedy łańcuch jest wznawiany (http → https bez zgody → http).
  const resumable = new Map(); // requestId → {chain, at}
  const traces = new Map(); // token → {url, at, chains:[]}
  const stats = { events: 0, ignored: 0, recorded: 0 }; // diagnostyka (testy, Chromium)
  let attached = null; // {fn per event} — gdy listenery są dodane
  let enabled = false; // ustawienie adv
  let granted = new Set(); // przyznane wzorce originów (zakres zgody)
  let ready = null; // Promise wczytania ustawień i zgód
  let writeChain = Promise.resolve();

  const wr = () => (global.chrome && chrome.webRequest) || null;
  const extOrigin = () => {
    try {
      return chrome.runtime.getURL('').replace(/\/$/, '');
    } catch {
      return null;
    }
  };

  // ADV działa tylko przy włączonym ustawieniu I module „Indeksacja i HTTP”
  // (v1.0.1, UX-2b) — wyłączony moduł = brak nasłuchu, hopów i badge.
  function advOn(settings) {
    if (!settings || settings.adv !== true) return false;
    return !IonSEO.Modules || IonSEO.Modules.isOn(settings, 'indexing');
  }

  async function refreshGranted() {
    const all = await new Promise((resolve) => chrome.permissions.getAll((r) => resolve(r || {})));
    granted = new Set((all.origins || []).filter((o) => /^https?:\/\/[^*/]+\/\*$/.test(o)));
    return all;
  }

  // v1.2.0: uprawnienie webRequest jest potrzebne, gdy ADV jest włączone i używa go
  // choć jeden włączony moduł (Indeksacja — łańcuchy; HAR i Cache — nagłówki, harCapture.js).
  function permissionWanted(settings) {
    if (!settings || settings.adv !== true) return false;
    return !IonSEO.Modules || !IonSEO.Modules.unusedPermissions(settings).includes('webRequest');
  }

  async function load() {
    const [settings] = await Promise.all([IonSEO.Storage.getSettings(), refreshGranted()]);
    enabled = advOn(settings);
    if (IonSEO.setLang) IonSEO.setLang(settings.lang); // podpowiedź badge w języku UI
    return permissionWanted(settings);
  }

  // ---------- zapis (storage.session) ----------

  function persist(tabId, chain) {
    writeChain = writeChain.then(async () => {
      if (!enabled) return;
      const key = hopsKey(tabId);
      const cur = (await IonSEO.Storage.get(key, null, 'session')) || { chains: [] };
      const chains = cur.chains.filter((c) => c.id !== chain.id).concat([strip(chain)]);
      await IonSEO.Storage.set(key, { chains: chains.slice(-RC().LIMITS.chainsPerTab), at: Date.now() }, 'session');
    }).catch(() => {});
    return writeChain;
  }

  // Do storage.session trafia kopia BEZ pending / trace i ZREDAGOWANA (F-04): adresy, Location i nagłówki z tokenami nie zostają na dysku sesji.
  function strip(chain) {
    const c = RC().redactChain(chain);
    delete c.pending;
    delete c.trace;
    return c;
  }

  // ---------- badge (F-HTTP-06) ----------

  // Od v1.7.0 nie wołamy chrome.action — zgłaszamy propozycję „adv” jedynemu właścicielowi plakietki
  // (background/badge.js, kolejka priorytetów D-252) i podajemy mu wartości łańcucha dla plakietki z Ustawień.
  function setBadge(tabId, chain) {
    if (typeof tabId !== 'number' || tabId < 0 || !IonSEO.Badge) return Promise.resolve(null);
    const R = RC();
    const res = R.analyze(chain.hops, { error: chain.error, truncated: chain.truncated });
    const b = R.badge(res);
    const t = IonSEO.t || ((k) => k);
    const offer = IonSEO.Badge.offer(tabId, 'adv', b.text ? { text: b.text, color: b.color, critical: !!b.critical, title: t('advBadgeTitle', b.parts.join(' → ')) } : null);
    const vals = IonSEO.Badge.setValues(tabId, 'nav', IonSEO.BadgeLib.fromChain(res));
    return Promise.all([offer, vals]);
  }

  function clearBadge(tabId) {
    if (typeof tabId !== 'number' || tabId < 0 || !IonSEO.Badge) return Promise.resolve(null);
    return Promise.all([IonSEO.Badge.offer(tabId, 'adv', null), IonSEO.Badge.setValues(tabId, 'nav', null)]);
  }

  /*
   * Chrome kasuje badge karty przy zatwierdzeniu nawigacji (commit), które
   * następuje PO onCompleted dokumentu — więc badge ustawiamy ponownie po
   * tabs.onUpdated status:'complete' (background.js) z ostatniego łańcucha.
   */
  const badgeFor = new Map(); // tabId → ostatni zakończony łańcuch nawigacji
  async function applyBadge(tabId) {
    if (!enabled || typeof tabId !== 'number') return null;
    let chain = badgeFor.get(tabId) || null;
    if (!chain) {
      const data = await IonSEO.Storage.get(hopsKey(tabId), null, 'session');
      chain = data && data.chains ? data.chains.filter((c) => c.kind === 'navigation').pop() || null : null;
    }
    if (chain) await setBadge(tabId, chain);
    return chain;
  }

  // ---------- zdarzenia ----------

  // Żądanie ze strony wtyczki (initiator = origin rozszerzenia; tabId −1 w
  // panelu bocznym, id karty w trybie pełnej karty ⤢ — sprawdzone w Chromium)
  // pasujące do rozpoczętego „Śledź przekierowania”.
  function traceFor(details) {
    if (details.type !== 'xmlhttprequest' || details.initiator !== extOrigin()) return null;
    const url = String(details.url).replace(/#.*$/, '');
    let best = null;
    for (const [token, tr] of traces) {
      if (Date.now() - tr.at > TRACE_TTL_MS) {
        traces.delete(token);
        continue;
      }
      if (tr.url === url && (!best || tr.at > best.at)) best = tr;
    }
    return best;
  }

  function onEvent(name, details) {
    stats.events++;
    // Zdarzenia płyną — przeładowanie wtyczki nie jest już potrzebne.
    if (stats.events === 1) IonSEO.Storage.removeKeys([RESTART_KEY], 'session');
    const chain = live.get(details.requestId);
    // Bramka: ADV włączone + adres w zakresie zgody. Dla łańcucha w toku
    // adres spoza zakresu kończy łańcuch (hop „ukryty”) — bez jego danych.
    if (!enabled || !RC().inScope(details.url, granted)) {
      stats.ignored++;
      if (chain && enabled) end(chain, RC().finalize(chain, granted));
      return;
    }
    const R = RC();
    if (name === 'onBeforeRequest') {
      if (chain) return void R.request(chain, details);
      const paused = resumable.get(details.requestId);
      if (paused) {
        resumable.delete(details.requestId);
        Object.assign(paused.chain, { complete: false, completedAt: null });
        live.set(details.requestId, R.request(paused.chain, details));
        return;
      }
      let kind = null;
      let trace = null;
      if (details.type === 'main_frame' && details.tabId >= 0) kind = 'navigation';
      else if ((trace = traceFor(details))) kind = 'trace';
      if (!kind) return void stats.ignored++;
      const c = R.start(details, { kind });
      c.trace = trace;
      live.set(details.requestId, c);
      if (kind === 'navigation') {
        badgeFor.delete(details.tabId);
        clearBadge(details.tabId);
      }
      return;
    }
    if (!chain) return void stats.ignored++;
    stats.recorded++;
    if (name === 'onBeforeRedirect') {
      R.redirect(chain, details);
      // Następny hop na domenie bez zgody — Chrome nie przyśle jego zdarzeń.
      if (chain.pending && !R.inScope(chain.pending.url, granted)) end(chain, R.finalize(chain, granted));
    } else if (name === 'onCompleted') end(chain, R.complete(chain, details));
    else if (name === 'onErrorOccurred') end(chain, R.fail(chain, details));
  }

  function end(chain) {
    live.delete(chain.id);
    const last = chain.hops[chain.hops.length - 1];
    if (last && last.hidden && !chain.error) {
      resumable.set(chain.id, { chain, at: Date.now() });
      for (const [id, r] of resumable) if (Date.now() - r.at > STALE_MS) resumable.delete(id);
    }
    if (chain.kind === 'trace') {
      const tr = chain.trace;
      if (tr) tr.chains = tr.chains.filter((c) => c.id !== chain.id).concat([strip(chain)]);
      return;
    }
    persist(chain.tabId, chain);
    badgeFor.set(chain.tabId, chain);
    setBadge(chain.tabId, chain);
  }

  // Łańcuchy, które utknęły (np. karta zamknięta w trakcie) — zamknij.
  function sweep() {
    const now = Date.now();
    for (const c of [...live.values()]) if (now - c.startedAt > STALE_MS) end(RC().finalize(c, granted, now));
  }

  // ---------- listenery ----------

  function attach() {
    const api = wr();
    if (!api || attached) return !!attached;
    attached = {};
    for (const name of EVENTS) {
      const fn = (details) => {
        if (ready) ready.then(() => onEvent(name, details));
        else onEvent(name, details);
      };
      const extra = name === 'onBeforeRedirect' || name === 'onCompleted' ? ['responseHeaders'] : undefined;
      try {
        if (extra) api[name].addListener(fn, FILTER, extra);
        else api[name].addListener(fn, FILTER);
        attached[name] = fn;
      } catch (err) {
        console.debug('Ion SEO: webRequest.' + name + ':', err && err.message);
      }
    }
    return true;
  }

  function detach() {
    const api = wr();
    if (attached && api) {
      for (const [name, fn] of Object.entries(attached)) {
        try {
          api[name].removeListener(fn);
        } catch {
          /* uprawnienie już cofnięte */
        }
      }
    }
    attached = null;
    live.clear();
    resumable.clear();
    traces.clear();
  }

  function isAttached() {
    const api = wr();
    return !!(attached && api && EVENTS.every((n) => !attached[n] || api[n].hasListener(attached[n])));
  }

  // Usuwa nagrane hopy wszystkich kart i badge (wyłączenie ADV).
  async function clearAll() {
    const all = await new Promise((resolve) => chrome.storage.session.get(null, (r) => resolve(r || {})));
    const keys = Object.keys(all).filter((k) => k.startsWith('ionseo_hops_'));
    await Promise.all(keys.map((k) => clearBadge(Number(k.slice('ionseo_hops_'.length)))));
    badgeFor.clear();
    if (keys.length) await IonSEO.Storage.removeKeys(keys, 'session');
    return keys.length;
  }

  function hasPermission() {
    return new Promise((resolve) => {
      try {
        chrome.permissions.contains({ permissions: ['webRequest'] }, (ok) => {
          void chrome.runtime.lastError;
          resolve(!!ok);
        });
      } catch {
        resolve(false);
      }
    });
  }

  /*
   * Start workera. Synchronicznie: listenery, jeśli Chrome dał uprawnienie.
   * Asynchronicznie: ustawienia i zgody; uprawnienie bez włączonego ADV albo
   * bez modułu, który go używa (niespójność, np. po wyczyszczeniu ustawień) →
   * oddajemy je (wariant zachowawczy).
   */
  function init() {
    if (wr()) attach();
    ready = load()
      .then(async (wanted) => {
        if (!wanted && (await hasPermission())) {
          detach();
          await new Promise((resolve) => chrome.permissions.remove({ permissions: ['webRequest'] }, () => resolve(void chrome.runtime.lastError)));
        }
      })
      .catch(() => {})
      .then(() => {
        ready = null;
      });
    return ready;
  }

  // permissions.onAdded / onRemoved, storage.onChanged (z background.js).
  async function onPermissionsAdded(p) {
    if (p && (p.permissions || []).includes('webRequest')) {
      // Uprawnienie przyznane w trakcie działania: Chrome dostarczy zdarzenia
      // dopiero po przeładowaniu wtyczki (D-93). Listenery i tak dodajemy.
      if (!stats.events) await IonSEO.Storage.set(RESTART_KEY, true, 'session');
      await load();
      attach();
    }
    if (p && (p.origins || []).length) await refreshGranted();
  }

  async function onPermissionsRemoved(p) {
    if (p && (p.permissions || []).includes('webRequest')) {
      detach();
      enabled = false;
      await clearAll();
      // Cofnięte np. w chrome://extensions → ustawienie też wyłączone.
      const s = await IonSEO.Storage.getSettings();
      if (s.adv) await IonSEO.Storage.updateSettings({ adv: false });
    }
    if (p && (p.origins || []).length) await refreshGranted();
  }

  async function onSettingsChanged(before, after) {
    const was = advOn(before);
    enabled = advOn(after);
    if (was && !enabled) {
      detach();
      await clearAll();
    } else if (enabled && wr()) attach();
  }

  // ---------- komunikaty z panelu ----------

  async function getHops(tabId) {
    if (ready) await ready;
    sweep();
    const perm = await hasPermission();
    const restart = perm && (await IonSEO.Storage.get(RESTART_KEY, false, 'session')) === true;
    const data = (await IonSEO.Storage.get(hopsKey(tabId), null, 'session')) || { chains: [] };
    return { ok: true, active: enabled && perm && isAttached() && !restart, enabled, permission: perm, restart, chains: data.chains || [] };
  }

  async function traceBegin(url) {
    if (ready) await ready;
    const perm = await hasPermission();
    const restart = perm && (await IonSEO.Storage.get(RESTART_KEY, false, 'session')) === true;
    if (!enabled || !perm || !isAttached() || restart) return { ok: true, active: false, enabled, permission: perm, restart };
    const token = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    traces.set(token, { url: String(url).replace(/#.*$/, ''), at: Date.now(), chains: [] });
    return { ok: true, active: true, token };
  }

  async function traceEnd(token) {
    const tr = traces.get(token);
    if (!tr) return { ok: false, error: 'no-trace' };
    // Łańcuchy w toku tego śledzenia (np. hop na domenie bez zgody).
    for (const c of [...live.values()]) if (c.trace === tr) end(RC().finalize(c, granted));
    traces.delete(token);
    return { ok: true, chains: tr.chains };
  }

  IonSEO.Advanced = {
    EVENTS,
    FILTER,
    stats,
    permissionWanted,
    init,
    attach,
    detach,
    isAttached,
    clearAll,
    hasPermission,
    getHops,
    traceBegin,
    traceEnd,
    onPermissionsAdded,
    onPermissionsRemoved,
    onSettingsChanged,
    applyBadge,
    forgetTab: (tabId) => badgeFor.delete(tabId),
    state: () => ({ enabled, attached: isAttached(), granted: [...granted], live: live.size, traces: traces.size }),
  };
})(typeof window !== 'undefined' ? window : self);
