/*
 * Ion SEO — wrapper Promise-owy nad chrome.storage.local / .session.
 * Źródło: IonScrape (shared/storage.js), adaptacja kluczy (03-PLAN §5.2).
 * Nic stąd nie opuszcza przeglądarki.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const KEYS = {
    PRIVACY_ACCEPTED: 'ionseo_privacy_accepted',
    DOMAINS: 'ionseo_domains',
    SETTINGS: 'ionseo_settings',
    RULES: 'ionseo_rules', // v0.5.0: własne reguły audytu (F-CFG-02), ≤ 200 KB
    SNAPSHOTS: 'ionseo_snapshots', // v0.5.0: migawki (F-EXP-05), shared/history.js
    NAV: 'ionseo_nav', // v1.0.1: mega menu — { recent: [view], pinned: [view], intro: bool }; v1.8.0: fullPending — karta „Włącz pełne możliwości”
  };

  // csvDelimiter: „;” — Excel z polskimi ustawieniami regionalnymi (F-EXP-01).
  // autoFetch: po analizie sam pobierz dokument, robots.txt i llms.txt z tej
  // samej domeny (D-32; domyślnie wyłączone — żądania tylko po kliknięciu).
  // v0.3.0 (mapa AJAX): netHooks — hooki MAIN (fetch/XHR/WS/SSE, DOM API) w
  // obserwacji i nagrywaniu (false = „bez hooków sieci”, sam MutationObserver);
  // recBodies — zapis ciał odpowiedzi w storage.session (nigdy w local).
  // v0.4.0: queueConcurrency / queueDelayMs — kolejka statusów linków i
  // listy URL (shared/queue.js: 1–4 równoległe, odstęp per host 0–60 s).
  // v0.5.0 (F-CFG-01/02): thresholds — progi audytu i Przeglądu; auditProfile —
  // profil reguł (ogólny / sklep / blog / firma lokalna); snapshotsMax — retencja
  // migawek; rawVariant — domyślny wariant surowego HTML w SSR vs CSR.
  // v0.6.0: adv — tryb zaawansowany (webRequest, opcjonalne uprawnienie);
  // true tylko po świadomym włączeniu w Ustawieniach (D-78).
  // v1.0.1: theme — 'auto' (wg systemu) / 'light' / 'dark'; modules — { [id]: false } wyłączone moduły (shared/modules.js).
  const DEFAULT_THRESHOLDS = { titleMin: 30, titleMax: 60, titleMaxPx: 580, descMin: 70, descMax: 155, descMaxPx: 990, minWords: 300, maxImageKb: 200, resMaxRequests: 100, resMaxKb: 3000, resMaxJsKb: 1000, resMaxImgKb: 1500, resMaxThirdDomains: 10 };
  const THRESHOLD_LIMITS = { titleMin: [1, 200], titleMax: [10, 300], titleMaxPx: [200, 1200], descMin: [1, 400], descMax: [20, 600], descMaxPx: [300, 2000], minWords: [0, 5000], maxImageKb: [10, 5000], resMaxRequests: [5, 2000], resMaxKb: [100, 100000], resMaxJsKb: [10, 50000], resMaxImgKb: [10, 100000], resMaxThirdDomains: [0, 500] };
  const AUDIT_PROFILES = ['general', 'ecommerce', 'blog', 'local'];
  const RAW_VARIANTS = ['user', 'bot'];
  /*
   * v1.8.0 (D-274): settingsRev — wersja schematu zapisanych ustawień. Zapis bez tego klucza pochodzi sprzed 1.8.0:
   * wtedy `badgeOn: false` to najczęściej wartość domyślna dopisana przy dowolnym zapisie (Ustawienia zapisują cały obiekt),
   * a nie decyzja. Migracja: false + wartości plakietki niezmienione (chain / index / bez pary) → włączona (nowa domyślna);
   * false + zmienione wartości (użytkownik konfigurował plakietkę i ją wyłączył) → zostaje wyłączona. Od 1.8.0 każde
   * `false` w zapisie to świadomy wybór (domyślna jest true) i nie jest ruszane.
   */
  const SETTINGS_REV = 5; // 4 = v1.10.0 („block-site” w domyślnych akcjach); 5 = v1.12.0 (język wg przeglądarki)
  const DEFAULT_SETTINGS = { lang: IonSEO.defaultLang ? IonSEO.defaultLang() : 'en', csvDelimiter: ';', autoFetch: false, netHooks: true, recBodies: true, queueConcurrency: 2, queueDelayMs: 500, thresholds: DEFAULT_THRESHOLDS, auditProfile: 'general', snapshotsMax: 50, rawVariant: 'user', adv: false, theme: 'auto', modules: {}, netT3: false, badgeAnalysis: false, badgeOn: true, badgeMain: 'chain', badgeSecond: 'index', badgePair: false, quickActions: ['tech-detect', 'block-site', 'hard-reload', 'clear-cache', 'clear-cookies', 'show-headings', 'show-alts', 'show-noalt', 'show-internal', 'show-external', 'show-nofollow', 'css-off'], quickConfirm: true, block: { mode: 'off', sites: [], cats: { analytics: true, tagmanager: true, ads: true, recording: true } }, settingsRev: SETTINGS_REV };
  const LANGS = ['pl', 'en', 'de', 'fr', 'es', 'pt', 'it'];
  const CSV_DELIMITERS = [';', ','];
  const THEMES = ['auto', 'light', 'dark'];

  function area(name) {
    return global.chrome && chrome.storage && chrome.storage[name];
  }

  function get(key, fallback, areaName = 'local') {
    const a = area(areaName);
    if (!a) return Promise.resolve(fallback);
    return new Promise((resolve) => {
      a.get([key], (res) => resolve(res && res[key] !== undefined ? res[key] : fallback));
    });
  }

  // v1.6.1 (WK-03, D-213): set() zwraca true / false wg chrome.runtime.lastError (limit pamięci, zapis odrzucony) —
  // zgodne wstecz (wywołujący, którzy ignorują wartość, działają jak dotąd). Operacji nieodwracalnych nie wolno
  // zaczynać, gdy kopia do cofnięcia się nie zapisała.
  function set(key, value, areaName = 'local') {
    const a = area(areaName);
    if (!a) return Promise.resolve(false);
    return new Promise((resolve) => {
      try {
        a.set({ [key]: value }, () => {
          const err = global.chrome && chrome.runtime && chrome.runtime.lastError;
          resolve(!err);
        });
      } catch {
        resolve(false);
      }
    });
  }

  // Bajty w użyciu (cały obszar albo jeden klucz); null = nieznane (stara przeglądarka / brak API).
  function bytesInUse(key, areaName = 'local') {
    const a = area(areaName);
    if (!a || typeof a.getBytesInUse !== 'function') return Promise.resolve(null);
    return new Promise((resolve) => {
      try {
        a.getBytesInUse(key === undefined ? null : key, (n) => resolve(global.chrome && chrome.runtime && chrome.runtime.lastError ? null : n));
      } catch {
        resolve(null);
      }
    });
  }

  function removeKeys(keys, areaName = 'local') {
    const a = area(areaName);
    if (!a) return Promise.resolve();
    return new Promise((resolve) => {
      a.remove([].concat(keys), () => resolve());
    });
  }

  // ---- Bramka prywatności (jednorazowo) ----
  const isPrivacyAccepted = () => get(KEYS.PRIVACY_ACCEPTED, false);
  const setPrivacyAccepted = () => set(KEYS.PRIVACY_ACCEPTED, true);

  // ---- Whitelist domen: { [hostname]: { origin, grantedAt, active } } ----
  const getDomains = () => get(KEYS.DOMAINS, {});

  async function addDomain(hostname, origin) {
    const domains = await getDomains();
    domains[hostname] = { origin: origin || `https://${hostname}/*`, grantedAt: Date.now(), active: true };
    await set(KEYS.DOMAINS, domains);
    return domains;
  }

  async function deactivateDomain(hostname) {
    const domains = await getDomains();
    if (!domains[hostname] || domains[hostname].active === false) return domains;
    domains[hostname].active = false;
    await set(KEYS.DOMAINS, domains);
    return domains;
  }

  async function removeDomainRecord(hostname) {
    const domains = await getDomains();
    delete domains[hostname];
    await set(KEYS.DOMAINS, domains);
    return domains;
  }

  // ---- Ustawienia ----
  function clampInt(v, min, max, def) {
    const n = parseInt(v, 10);
    return Number.isNaN(n) ? def : Math.min(max, Math.max(min, n));
  }

  function migrateLegacy(raw) {
    if (!raw || typeof raw !== 'object' || raw.settingsRev >= SETTINGS_REV) return raw;
    const out = Object.assign({}, raw);
    // v1.12.0: „pl” zapisane jako dawna wartość domyślna → język przeglądarki, chyba że polski jest wśród jej języków.
    const ui = IonSEO.defaultLang ? IonSEO.defaultLang() : 'pl';
    const prefersPl = ((global.navigator && global.navigator.languages) || []).some((l) => /^pl/i.test(l));
    if (out.lang === 'pl' && ui !== 'pl' && !prefersPl) out.lang = ui;
    // v1.8.1: pusta lista sprzed 1.8.1 = dawna wartość domyślna → nowe domyślne; własny wybór zostaje.
    if (!(raw.settingsRev >= 3) && Array.isArray(out.quickActions) && !out.quickActions.length) delete out.quickActions;
    // v1.10.0: niezmieniona lista domyślna z 1.8.1–1.9.0 dostaje akcję blokady; własny wybór zostaje.
    if (raw.settingsRev === 3 && Array.isArray(out.quickActions) && [...out.quickActions].sort().join() === DEFAULT_SETTINGS.quickActions.filter((x) => x !== 'block-site').sort().join()) delete out.quickActions;
    if (raw.settingsRev !== undefined) return out;
    const untouched = (raw.badgeMain === undefined || raw.badgeMain === 'chain') && (raw.badgeSecond === undefined || raw.badgeSecond === 'index') && raw.badgePair !== true;
    if (out.badgeOn === false && untouched) out.badgeOn = true;
    return out;
  }

  function normalizeSettings(input) {
    const raw = migrateLegacy(input);
    const s = Object.assign({}, DEFAULT_SETTINGS, raw || {});
    if (!LANGS.includes(s.lang)) s.lang = DEFAULT_SETTINGS.lang;
    if (!CSV_DELIMITERS.includes(s.csvDelimiter)) s.csvDelimiter = DEFAULT_SETTINGS.csvDelimiter;
    // v1.7.2 (F-05): w zapisanych ustawieniach żyją tylko znane klucze (biała lista = DEFAULT_SETTINGS) — obcy klucz z importu / ręcznej edycji nie przeżyje.
    for (const k of Object.keys(s)) if (!Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, k)) delete s[k];
    s.autoFetch = s.autoFetch === true;
    s.netHooks = s.netHooks !== false;
    s.recBodies = s.recBodies !== false;
    s.adv = s.adv === true;
    // v1.4.0: eksperyment T3 w mapie AJAX (D-144) i badge po analizie bez ADV (F-HTTP-06, D-145) — domyślnie wyłączone.
    s.netT3 = s.netT3 === true;
    s.badgeAnalysis = s.badgeAnalysis === true;
    // v1.7.0 (D-251, D-253): plakietka z dwiema wartościami wybieranymi w Ustawieniach; od v1.8.0 domyślnie włączona (D-274).
    const bc = IonSEO.BadgeLib ? IonSEO.BadgeLib.config(s) : { on: s.badgeOn === true, main: DEFAULT_SETTINGS.badgeMain, second: DEFAULT_SETTINGS.badgeSecond, pair: s.badgePair === true };
    s.badgeOn = bc.on;
    s.badgeMain = bc.main;
    s.badgeSecond = bc.second;
    s.badgePair = bc.pair;
    // Szybkie akcje w menu ikony (shared/quickActions.js): domyślnie żadna; akcje usuwające dane — z potwierdzeniem drugim kliknięciem.
    s.quickActions = IonSEO.QuickActions ? IonSEO.QuickActions.normalize(s.quickActions) : Array.isArray(s.quickActions) ? [...new Set(s.quickActions.filter((x) => typeof x === 'string' && /^[a-z-]{1,32}$/.test(x)))].slice(0, 32) : [];
    s.quickConfirm = s.quickConfirm !== false;
    // v1.10.0: blokada kodów śledzących (shared/seo/blockList.js); strona bez tego pliku przechowuje wpis bez zmian.
    if (IonSEO.BlockList) s.block = IonSEO.BlockList.normalize(s.block);
    s.settingsRev = SETTINGS_REV;
    s.queueConcurrency = clampInt(s.queueConcurrency, 1, 4, DEFAULT_SETTINGS.queueConcurrency);
    s.queueDelayMs = clampInt(s.queueDelayMs, 0, 60000, DEFAULT_SETTINGS.queueDelayMs);
    const th = Object.assign({}, DEFAULT_THRESHOLDS, (raw && raw.thresholds) || {});
    s.thresholds = {};
    for (const [k, [min, max]] of Object.entries(THRESHOLD_LIMITS)) s.thresholds[k] = clampInt(th[k], min, max, DEFAULT_THRESHOLDS[k]);
    if (s.thresholds.titleMin > s.thresholds.titleMax) s.thresholds.titleMin = s.thresholds.titleMax;
    if (s.thresholds.descMin > s.thresholds.descMax) s.thresholds.descMin = s.thresholds.descMax;
    if (!AUDIT_PROFILES.includes(s.auditProfile)) s.auditProfile = DEFAULT_SETTINGS.auditProfile;
    if (!RAW_VARIANTS.includes(s.rawVariant)) s.rawVariant = DEFAULT_SETTINGS.rawVariant;
    s.snapshotsMax = clampInt(s.snapshotsMax, 5, 200, DEFAULT_SETTINGS.snapshotsMax);
    // v1.2.0 (D-122): tryb „Zakładki” usunięty — dawne ustawienie `ui` jest pomijane.
    delete s.ui;
    if (!THEMES.includes(s.theme)) s.theme = DEFAULT_SETTINGS.theme;
    // Tylko jawne „false” dla prostych id (pełna walidacja id: IonSEO.Modules.normalize).
    const mods = {};
    if (raw && raw.modules && typeof raw.modules === 'object') for (const [k, v] of Object.entries(raw.modules)) if (/^[a-z]{2,20}$/.test(k) && v === false) mods[k] = false;
    s.modules = IonSEO.Modules ? IonSEO.Modules.normalize(mods) : mods;
    return s;
  }

  async function getSettings() {
    return normalizeSettings(await get(KEYS.SETTINGS, null));
  }

  // Zapisy po kolei: dwa szybkie przełączniki (odczyt → zapis) nie mogą się
  // nadpisać (wykryte testem ustawień mapy AJAX, v0.3.0).
  let settingsChain = Promise.resolve();
  function updateSettings(patch) {
    const run = settingsChain.then(async () => {
      const next = normalizeSettings(Object.assign({}, await getSettings(), patch || {}));
      await set(KEYS.SETTINGS, next);
      return next;
    });
    settingsChain = run.catch(() => {});
    return run;
  }

  // ---- storage.session: stan per karta (czyszczony przy tabs.onRemoved) ----
  const getTabState = (tabId) => get(IonSEO.tabSessionKey(tabId), null, 'session');
  const setTabState = (tabId, value) => set(IonSEO.tabSessionKey(tabId), value, 'session');
  const clearTabState = (tabId) => removeKeys([IonSEO.tabSessionKey(tabId)], 'session');

  // ---- v1.0.1: nawigacja panelu (ostatnie / przypięte widoki, karta „Jak zacząć”) ----
  const NAV_RECENT = 3;
  const NAV_PINNED = 4;
  const viewId = (v) => typeof v === 'string' && /^[a-z]{2,20}$/.test(v);
  async function getNav() {
    const raw = await get(KEYS.NAV, null);
    const r = raw && typeof raw === 'object' ? raw : {};
    const uniq = (a, n) => [...new Set((Array.isArray(a) ? a : []).filter(viewId))].slice(0, n);
    return { recent: uniq(r.recent, NAV_RECENT), pinned: uniq(r.pinned, NAV_PINNED), intro: r.intro === true, introPending: r.introPending === true, fullPending: r.fullPending === true };
  }
  let navChain = Promise.resolve();
  function updateNav(fn) {
    const run = navChain.then(async () => {
      const next = fn(await getNav()) || {};
      await set(KEYS.NAV, next);
      return getNav();
    });
    navChain = run.catch(() => {});
    return run;
  }

  IonSEO.Storage = {
    KEYS,
    SETTINGS_REV,
    migrateLegacy,
    NAV_RECENT,
    NAV_PINNED,
    getNav,
    updateNav,
    THEMES,
    DEFAULT_SETTINGS,
    DEFAULT_THRESHOLDS,
    THRESHOLD_LIMITS,
    AUDIT_PROFILES,
    LANGS,
    CSV_DELIMITERS,
    get,
    set,
    bytesInUse,
    removeKeys,
    isPrivacyAccepted,
    setPrivacyAccepted,
    getDomains,
    addDomain,
    deactivateDomain,
    removeDomainRecord,
    normalizeSettings,
    getSettings,
    updateSettings,
    getTabState,
    setTabState,
    clearTabState,
  };
})(typeof window !== 'undefined' ? window : self);
