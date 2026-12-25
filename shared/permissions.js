/*
 * Ion SEO — zgody na domeny (chrome.permissions.*). Źródło: IonScrape
 * (shared/permissions.js) + warianty www/bez www i http/https (01 F-UI-05).
 *
 * Żadna domena nie jest dostępna na stałe domyślnie. Jednorazowa analiza po
 * kliknięciu ikony/PPM korzysta z grantu `activeTab` (decyzja Q1); trwała
 * zgoda per domena jest potrzebna dopiero do funkcji, które działają bez
 * świeżego gestu (proaktywne wstrzyknięcie, nagrywanie, fetch).
 * chrome.permissions.request musi paść w geście użytkownika.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  // "https://example.com/strona" -> "https://example.com/*" (null dla chrome:// itd.)
  function originFromUrl(url) {
    try {
      const u = new URL(url);
      if (!/^https?:$/.test(u.protocol)) return null;
      return `${u.protocol}//${u.hostname}/*`;
    } catch {
      return null;
    }
  }

  function hostnameFromUrl(url) {
    try {
      const u = new URL(url);
      return /^https?:$/.test(u.protocol) ? u.hostname : null;
    } catch {
      return null;
    }
  }

  function hostnameFromOrigin(origin) {
    try {
      return new URL(String(origin).replace(/\*$/, '')).hostname;
    } catch {
      return String(origin).replace(/^https?:\/\//, '').replace(/\/\*$/, '');
    }
  }

  // Konkretna nazwa hosta, bez wieloznaczników. Bez tej walidacji wpisanie
  // "*" albo "*.com" poprosiłoby o dostęp do WSZYSTKICH stron (takie wzorce
  // są zadeklarowane w optional_host_permissions) i ominęło whitelistę.
  const HOSTNAME_RE = /^(localhost|(\d{1,3}\.){3}\d{1,3}|(?=.{1,253}$)(?:[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63})$/i;

  function isValidHostname(hostname) {
    return typeof hostname === 'string' && !hostname.includes('*') && HOSTNAME_RE.test(hostname);
  }

  function cleanHostname(input) {
    return String(input || '')
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/[/?#].*$/, '')
      .replace(/:\d+$/, '');
  }

  // Drugi wariant hosta: www.example.com <-> example.com. null dla IP,
  // localhost i hostów jednoczłonowych.
  function wwwVariant(hostname) {
    if (!isValidHostname(hostname) || hostname === 'localhost' || /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname)) return null;
    if (hostname.startsWith('www.')) return hostname.slice(4).includes('.') ? hostname.slice(4) : null;
    return 'www.' + hostname;
  }

  // Wzorce http+https dla hosta (opcjonalnie także dla wariantu www).
  // [] = odrzucenie (wildcard, protokół inny niż http/s, śmieci).
  function originsForHostname(hostname, { includeWww = false } = {}) {
    const clean = cleanHostname(hostname);
    if (!isValidHostname(clean)) return [];
    const hosts = [clean];
    const alt = includeWww ? wwwVariant(clean) : null;
    if (alt) hosts.push(alt);
    const out = [];
    for (const h of hosts) out.push(`https://${h}/*`, `http://${h}/*`);
    return out;
  }

  /*
   * v1.7.2 (F-02, D-262): jedno okno zgody nie może obejmować setek domen ani adresów z sieci lokalnej.
   * classifyHost(host) → '' (zwykła nazwa publiczna) albo powód pominięcia: 'localhost', 'local' (*.local, *.internal, *.lan,
   * *.home.arpa, host bez kropki), 'private' (127/8, 10/8, 172.16/12, 192.168/16, 169.254/16, 100.64/10, 0/8, ::1, fc00::/7,
   * fe80::/10), 'ip' (każdy inny literał IP).
   */
  const CONSENT_LIMIT = 10;
  function classifyHost(host) {
    const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
    if (!h) return '';
    if (h.includes(':')) {
      const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(h);
      if (mapped) return classifyHost(mapped[1]) || 'ip';
      if (h === '::1' || h === '::') return 'private';
      const first = parseInt(h.split(':')[0] || '0', 16);
      if (Number.isFinite(first) && ((first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80)) return 'private';
      return 'ip';
    }
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
    if (m) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      if (a === 127 || a === 10 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127)) return 'private';
      return 'ip';
    }
    if (h === 'localhost' || h.endsWith('.localhost')) return 'localhost';
    if (!h.includes('.') || /\.(local|internal|lan)$/.test(h) || h.endsWith('.home.arpa')) return 'local';
    return '';
  }
  const isLocalHost = (host) => !!classifyHost(host);

  /*
   * planOrigins(origins, { limit, includeLocal, exempt }) → { all, selected, rest, local, skippedLocal }
   * selected = ≤ limit pierwszych originów do jednego okna zgody; rest = reszta (kolejne okna); skippedLocal = adresy
   * lokalne / IP pominięte (bez opt-inu). exempt = originy zawsze dozwolone (np. host bieżącej karty — strona developerska).
   */
  function planOrigins(origins, { limit = CONSENT_LIMIT, includeLocal = false, exempt = [] } = {}) {
    const all = [...new Set((origins || []).filter(Boolean))];
    const ex = new Set(exempt || []);
    const isLocal = (o) => !ex.has(o) && isLocalHost(hostnameFromOrigin(o));
    const local = all.filter(isLocal);
    const pool = includeLocal ? all : all.filter((o) => !isLocal(o));
    return { all, selected: pool.slice(0, limit), rest: pool.slice(limit), local, skippedLocal: includeLocal ? [] : local };
  }

  function contains(origins) {
    return new Promise((resolve) => {
      chrome.permissions.contains({ origins }, (granted) => {
        void chrome.runtime.lastError;
        resolve(!!granted);
      });
    });
  }

  function request(origins) {
    return new Promise((resolve) => {
      chrome.permissions.request({ origins }, (granted) => {
        void chrome.runtime.lastError;
        resolve(!!granted);
      });
    });
  }

  function remove(origins) {
    return new Promise((resolve) => {
      chrome.permissions.remove({ origins }, (removed) => {
        void chrome.runtime.lastError;
        resolve(!!removed);
      });
    });
  }

  // v0.6.0: opcjonalne uprawnienia API (tryb zaawansowany: 'webRequest').
  // request — wyłącznie w geście użytkownika (Ustawienia).
  function apiCall(method, name) {
    return new Promise((resolve) => {
      try {
        chrome.permissions[method]({ permissions: [name] }, (res) => {
          void chrome.runtime.lastError;
          resolve(!!res);
        });
      } catch {
        resolve(false);
      }
    });
  }
  const containsApi = (name) => apiCall('contains', name);
  const requestApi = (name) => apiCall('request', name);
  const removeApi = (name) => apiCall('remove', name);

  function getAll() {
    return new Promise((resolve) => {
      chrome.permissions.getAll((result) => resolve((result && result.origins) || []));
    });
  }

  IonSEO.Permissions = {
    HOSTNAME_RE,
    CONSENT_LIMIT,
    classifyHost,
    isLocalHost,
    planOrigins,
    originFromUrl,
    hostnameFromUrl,
    hostnameFromOrigin,
    isValidHostname,
    cleanHostname,
    wwwVariant,
    originsForHostname,
    contains,
    request,
    remove,
    getAll,
    containsApi,
    requestApi,
    removeApi,
  };
})(typeof window !== 'undefined' ? window : self);
