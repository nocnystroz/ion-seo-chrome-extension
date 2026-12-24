/*
 * Ion SEO — nagłówki żądań i odpowiedzi z webRequest dla JEDNEJ karty na czas
 * jednego przeładowania (v1.2.0): F-HAR-01 (pełny HAR) i F-CCH-01 (pełna
 * polityka cache wszystkich zasobów, nie tylko dokumentu).
 *
 * Zasady (D-126, D-127, uzupełnienie D-78…D-80):
 *  - wyłącznie przy włączonym trybie zaawansowanym (`adv:true`) i module HAR
 *    albo Cache; webRequest jest nadal tylko w optional_permissions;
 *  - zbieranie tylko dla karty „uzbrojonej” z panelu (HAR_ARM, w geście
 *    „Przeładuj z nagrywaniem” / „Odczytaj nagłówki”), TTL 90 s, ≤ 2000 wpisów;
 *  - każde zdarzenie przechodzi przez bramkę: uzbrojona karta ORAZ adres w
 *    zakresie zgody domenowej (Chrome i tak dostarcza zdarzenia tylko dla
 *    hostów z dostępem); spoza zakresu nic nie zapisujemy;
 *  - bez 'blocking', 'extraHeaders' i requestBody: Cookie, Set-Cookie
 *    (i część nagłówków ustawianych przez sieć) są dla wtyczki niewidoczne;
 *    wartości nagłówków wrażliwych (Authorization, *token*, *key*…) są
 *    redagowane JUŻ PRZY ZAPISIE — nie da się ich potem „odredagować”;
 *  - stan w pamięci SW + storage.session `ionseo_harw_<tabId>` (przeżywa
 *    uśpienie SW), kasowany po odbiorze przez panel, zamknięciu karty i
 *    wyłączeniu trybu; nic w storage.local ani poza urządzeniem.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const FILTER = { urls: ['http://*/*', 'https://*/*'] };
  const TTL_MS = 90000;
  const MAX_ENTRIES = 2000;
  const MAX_HEADERS = 100;
  const MAX_VALUE = 2000;
  const KEY = (tabId) => 'ionseo_harw_' + tabId;
  // v1.6.1 (WK-01): wzorzec nagłówków wrażliwych — jedna definicja w shared/seo/netRecords.js (importScripts w background.js).
  const sensitive = (name, value) => IonSEO.NetRecords.isSensitiveHeader(name, value);
  IonSEO.harSessionKey = KEY;

  const armed = new Map(); // tabId → {at, purpose, entries: Map(id → wpis), order:[], dropped}
  const stats = { events: 0, recorded: 0, ignored: 0 };
  let attached = null;
  let granted = new Set();
  let settingsOn = false;
  let saveTimer = null;

  const wr = () => (global.chrome && chrome.webRequest) || null;
  const RC = () => IonSEO.RedirectChain;

  // Tryb zaawansowany + moduł HAR albo Cache włączony.
  function wantedBy(settings) {
    if (!settings || settings.adv !== true) return false;
    const M = IonSEO.Modules;
    return !M || M.isOn(settings, 'har') || M.isOn(settings, 'cache');
  }

  async function refresh() {
    const [settings, all] = await Promise.all([IonSEO.Storage.getSettings(), new Promise((resolve) => chrome.permissions.getAll((r) => resolve(r || {})))]);
    settingsOn = wantedBy(settings);
    granted = new Set((all.origins || []).filter((o) => /^https?:\/\/[^*/]+\/\*$/.test(o)));
    return settingsOn;
  }

  function headers(list) {
    const out = [];
    for (const h of (list || []).slice(0, MAX_HEADERS)) {
      if (!h || typeof h.name !== 'string') continue;
      const value = h.value !== undefined ? String(h.value) : h.binaryValue ? '[binary]' : '';
      out.push({ name: h.name.slice(0, 200), value: sensitive(h.name, value) ? '[redacted]' : value.slice(0, MAX_VALUE) });
    }
    return out;
  }

  function gate(d) {
    const cap = armed.get(d.tabId);
    if (!cap) return null;
    if (Date.now() - cap.at > TTL_MS) {
      armed.delete(d.tabId);
      return null;
    }
    if (!settingsOn || !RC().inScope(d.url, granted)) return null;
    return cap;
  }

  function persistSoon() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      // v1.6.3 (WK-12): odrzucony zapis (limit storage.session) nie jest już połykany — nagranie dostaje znacznik „niepełne”;
      // dopóki SW żyje, wpisy w pamięci są kompletne, po restarcie SW panel dowie się o braku z `incomplete`.
      for (const [tabId, cap] of armed) {
        IonSEO.Storage.set(KEY(tabId), serialize(cap), 'session').then(
          (ok) => {
            if (!ok) {
              cap.persistFailed = true;
              stats.persistFailed = (stats.persistFailed || 0) + 1;
            }
          },
          () => {
            cap.persistFailed = true;
          }
        );
      }
    }, 400);
  }

  function serialize(cap) {
    return { at: cap.at, purpose: cap.purpose, dropped: cap.dropped, persistFailed: !!cap.persistFailed, entries: cap.order.map((id) => cap.entries.get(id)).filter(Boolean) };
  }

  // Bieżący wpis żądania (po przekierowaniu — nowy wpis z tym samym requestId).
  const cur = (cap, d) => cap.entries.get(`${d.requestId}:${cap.hop.get(d.requestId) || 0}`);

  function onEvent(name, d) {
    stats.events++;
    if (stats.events === 1 && IonSEO.ADV_RESTART_KEY) IonSEO.Storage.removeKeys([IonSEO.ADV_RESTART_KEY], 'session');
    const cap = gate(d);
    if (!cap) return void stats.ignored++;
    if (name === 'onBeforeRequest') {
      if (cur(cap, d) && !cur(cap, d).redirected) return;
      if (cap.order.length >= MAX_ENTRIES) return void cap.dropped++;
      const id = `${d.requestId}:${cap.hop.get(d.requestId) || 0}`;
      cap.entries.set(id, { url: String(d.url).replace(/#.*$/, '').slice(0, 8192), method: String(d.method || 'GET').slice(0, 12), type: String(d.type || 'other'), start: d.timeStamp, initiator: d.initiator ? String(d.initiator).slice(0, 300) : '', frameId: d.frameId });
      cap.order.push(id);
      stats.recorded++;
      return persistSoon();
    }
    const e = cur(cap, d);
    if (!e) return void stats.ignored++;
    if (name === 'onSendHeaders') {
      e.sendAt = d.timeStamp;
      e.requestHeaders = headers(d.requestHeaders);
    } else if (name === 'onResponseStarted') {
      e.firstByteAt = d.timeStamp;
    } else if (name === 'onBeforeRedirect' || name === 'onCompleted') {
      e.end = d.timeStamp;
      e.status = d.statusCode;
      e.statusLine = d.statusLine ? String(d.statusLine).slice(0, 200) : '';
      e.responseHeaders = headers(d.responseHeaders);
      e.fromCache = !!d.fromCache;
      if (d.ip) e.ip = String(d.ip).slice(0, 64);
      if (!e.firstByteAt) e.firstByteAt = d.timeStamp;
      if (name === 'onBeforeRedirect') {
        e.redirectUrl = String(d.redirectUrl || '').replace(/#.*$/, '').slice(0, 8192);
        e.redirected = true;
        // Następny hop to nowy wpis HAR (tak zapisuje DevTools); zacznie się od onBeforeRequest.
        cap.hop.set(d.requestId, (cap.hop.get(d.requestId) || 0) + 1);
        if (cap.order.length < MAX_ENTRIES) {
          const id = `${d.requestId}:${cap.hop.get(d.requestId)}`;
          cap.entries.set(id, { url: e.redirectUrl, method: e.method === 'POST' && [301, 302, 303].includes(d.statusCode) ? 'GET' : e.method, type: e.type, start: d.timeStamp, initiator: e.initiator, frameId: e.frameId });
          cap.order.push(id);
        } else cap.dropped++;
      }
    } else if (name === 'onErrorOccurred') {
      e.end = d.timeStamp;
      e.error = String(d.error || 'error').slice(0, 100);
    }
    persistSoon();
  }

  const EVENTS = [
    ['onBeforeRequest', undefined],
    ['onSendHeaders', ['requestHeaders']],
    ['onResponseStarted', undefined],
    ['onBeforeRedirect', ['responseHeaders']],
    ['onCompleted', ['responseHeaders']],
    ['onErrorOccurred', undefined],
  ];

  function attach() {
    const api = wr();
    if (!api || attached) return !!attached;
    attached = {};
    for (const [name, extra] of EVENTS) {
      const fn = (d) => onEvent(name, d);
      try {
        if (extra) api[name].addListener(fn, FILTER, extra);
        else api[name].addListener(fn, FILTER);
        attached[name] = fn;
      } catch (err) {
        console.debug('Ion SEO: webRequest.' + name + ' (HAR):', err && err.message);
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
          /* uprawnienie cofnięte */
        }
      }
    }
    attached = null;
  }

  const isAttached = () => {
    const api = wr();
    return !!(attached && api && Object.entries(attached).every(([n, fn]) => api[n].hasListener(fn)));
  };

  async function clearAll() {
    armed.clear();
    const all = await new Promise((resolve) => chrome.storage.session.get(null, (r) => resolve(r || {})));
    const keys = Object.keys(all).filter((k) => k.startsWith('ionseo_harw_'));
    if (keys.length) await IonSEO.Storage.removeKeys(keys, 'session');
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

  // Stan dla panelu: czy pełne nagłówki są możliwe (i dlaczego nie).
  async function status() {
    await refresh();
    const perm = await hasPermission();
    const restart = perm && (await IonSEO.Storage.get(IonSEO.ADV_RESTART_KEY, false, 'session')) === true;
    const reason = !settingsOn ? 'adv-off' : !perm ? 'no-permission' : restart ? 'restart' : !isAttached() ? 'not-attached' : null;
    return { ok: true, active: !reason, reason };
  }

  // HAR_ARM {tabId, purpose} — przed tabs.reload z panelu.
  async function arm(tabId, purpose) {
    if (typeof tabId !== 'number') return { ok: false, error: 'no-tab' };
    const st = await status();
    if (!st.active) return Object.assign(st, { armed: false });
    armed.set(tabId, { at: Date.now(), purpose: purpose === 'cache' ? 'cache' : 'har', entries: new Map(), order: [], hop: new Map(), dropped: 0 });
    await IonSEO.Storage.removeKeys([KEY(tabId)], 'session');
    return { ok: true, active: true, armed: true };
  }

  // HAR_TAKE {tabId} — wpisy dla panelu; po odbiorze kasowane (pamięć i storage.session).
  async function take(tabId) {
    const cap = armed.get(tabId);
    armed.delete(tabId);
    const restored = !cap; // SW zasnął w trakcie nagrania: mapa „armed” pusta, wpisy tylko z ostatniego udanego zapisu
    let data = cap ? serialize(cap) : await IonSEO.Storage.get(KEY(tabId), null, 'session');
    await IonSEO.Storage.removeKeys([KEY(tabId)], 'session');
    if (!data) return { ok: true, entries: [], found: false };
    const entries = data.entries || [];
    // v1.6.3 (WK-12): „nagranie niepełne” — zapis do storage.session się nie powiódł albo po restarcie SW są żądania bez końca.
    const incomplete = !!data.persistFailed || (restored && entries.some((e) => e && !e.end && !e.error));
    return { ok: true, found: true, entries, dropped: data.dropped || 0, incomplete };
  }

  function init() {
    if (wr()) attach();
    return refresh().catch(() => false);
  }

  async function onSettingsChanged(before, after) {
    const was = wantedBy(before);
    settingsOn = wantedBy(after);
    if (was && !settingsOn) await clearAll();
    if (settingsOn && wr()) attach();
  }

  async function onPermissionsAdded(p) {
    if (p && (p.permissions || []).includes('webRequest')) attach();
    await refresh();
  }

  async function onPermissionsRemoved(p) {
    if (p && (p.permissions || []).includes('webRequest')) {
      detach();
      await clearAll();
    }
    await refresh();
  }

  function forgetTab(tabId) {
    armed.delete(tabId);
    IonSEO.Storage.removeKeys([KEY(tabId)], 'session');
  }

  IonSEO.HarCapture = { FILTER, TTL_MS, MAX_ENTRIES, EVENTS: EVENTS.map((e) => e[0]), stats, init, attach, detach, isAttached, status, arm, take, clearAll, onSettingsChanged, onPermissionsAdded, onPermissionsRemoved, forgetTab, wantedBy, state: () => ({ armed: [...armed.keys()], attached: isAttached(), settingsOn, persistFailed: [...armed.values()].some((c) => c.persistFailed) }) };
})(typeof window !== 'undefined' ? window : self);
