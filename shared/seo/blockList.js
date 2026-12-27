/*
 * Ion SEO — blokowanie kodów śledzących (v1.10.0): WŁASNA lista domen (MIT, bez obcych list filtrów) i czysta logika
 * reguł declarativeNetRequest. Wspólne dla service workera, panelu, Ustawień i testów; bez wywołań chrome.*.
 *
 *  - tryby: 'off' (domyślnie), 'list' (tylko strony z listy — initiatorDomains), 'all' (wszędzie);
 *  - blokujemy wyłącznie zasoby osadzone (nigdy main_frame): wejście na analytics.google.com itp. działa;
 *  - w trybie 'all' panele samych narzędzi (TOOL_SITES) i sama wtyczka są wyłączone z blokady;
 *  - Chrome (declarativeNetRequestWithHostAccess) wymaga dostępu do hosta ŻĄDANIA i strony, która je wysyła.
 *
 * Ograniczenia: tagowanie po stronie serwera i pod własną domeną strony (np. GTM Server-Side, proxy /collect)
 * nie jest rozpoznawane; lista nie jest wyczerpująca.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const MODES = ['off', 'list', 'all'];
  const RULE_BASE = 100000; // reguły DYNAMICZNE; sesyjne (jsOff: id karty, botUa) to osobna przestrzeń
  const MAX_SITES = 200;

  // Wpis: domena (z subdomenami) albo „domena/ścieżka” (urlFilter ||…).
  const CATEGORIES = {
    analytics: ['google-analytics.com', 'analytics.google.com/g/collect', 'google.com/g/collect', 'stats.g.doubleclick.net', 'matomo.cloud', 'plausible.io/api/event', 'plausible.io/js/', 'mc.yandex.ru', 'static.cloudflareinsights.com', 'mixpanel.com', 'mxpnl.com', 'api.segment.io', 'cdn.segment.com', 'amplitude.com', 'heapanalytics.com', 'hit.gemius.pl'],
    tagmanager: ['googletagmanager.com'],
    ads: ['googleadservices.com', 'googleads.g.doubleclick.net', 'ad.doubleclick.net', 'google.com/ccm/collect', 'google.com/pagead/', 'connect.facebook.net', 'facebook.com/tr', 'analytics.tiktok.com', 'px.ads.linkedin.com', 'snap.licdn.com', 'bat.bing.com', 'ct.pinterest.com', 's.pinimg.com/ct/', 'ads-twitter.com', 'analytics.twitter.com', 'criteo.com', 'criteo.net'],
    recording: ['hotjar.com', 'hotjar.io', 'clarity.ms', 'mouseflow.com', 'fullstory.com', 'smartlook.com', 'crazyegg.com', 'luckyorange.com', 'inspectlet.com', 'lr-ingest.io', 'lr-in.com'],
  };
  const CATS = Object.keys(CATEGORIES);
  const TOOL_SITES = ['analytics.google.com', 'tagmanager.google.com', 'tagassistant.google.com', 'ads.google.com', 'business.facebook.com', 'hotjar.com', 'clarity.microsoft.com', 'plausible.io', 'matomo.cloud', 'mixpanel.com', 'amplitude.com'];

  // „WWW.Sklep.pl/x” → „sklep.pl”; null dla śmieci i wieloznaczników.
  function normalizeHost(input) {
    let s = String(input || '').trim().toLowerCase();
    if (!s || s.includes('*')) return null;
    try {
      s = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(s) ? s : 'https://' + s).hostname;
    } catch {
      return null;
    }
    s = s.replace(/\.$/, '');
    if (s.startsWith('www.') && s.slice(4).includes('.')) s = s.slice(4);
    return /^([a-z0-9_-]+\.)+[a-z0-9-]{2,}$/.test(s) || s === 'localhost' ? s : null;
  }

  function normalize(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const sites = [...new Set((Array.isArray(r.sites) ? r.sites : []).map(normalizeHost).filter(Boolean))].slice(0, MAX_SITES).sort();
    const cats = {};
    for (const c of CATS) cats[c] = !(r.cats && r.cats[c] === false);
    return { mode: MODES.includes(r.mode) ? r.mode : 'off', sites, cats };
  }

  const within = (host, site) => host === site || host.endsWith('.' + site);
  const listed = (block, host) => {
    const h = normalizeHost(host);
    return h ? normalize(block).sites.find((s) => within(h, s)) || null : null;
  };

  // Czy blokada dotyczy strony o tym adresie (ustawienia; o uprawnieniach mówi status z SW).
  function activeFor(block, url) {
    let u;
    try {
      u = new URL(url);
    } catch {
      return false;
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const b = normalize(block);
    if (b.mode === 'off' || !CATS.some((c) => b.cats[c])) return false;
    if (b.mode === 'all') return !TOOL_SITES.some((s) => within(u.hostname, s));
    return !!listed(b, u.hostname);
  }

  function rules(block, extensionId) {
    const b = normalize(block);
    if (b.mode === 'off' || (b.mode === 'list' && !b.sites.length)) return [];
    const scope = b.mode === 'list' ? { initiatorDomains: b.sites } : { excludedInitiatorDomains: TOOL_SITES.concat(extensionId ? [extensionId] : []) };
    const entries = CATS.filter((c) => b.cats[c]).flatMap((c) => CATEGORIES[c]);
    const conditions = [];
    const domains = entries.filter((e) => !e.includes('/'));
    if (domains.length) conditions.push({ requestDomains: domains });
    for (const e of entries.filter((x) => x.includes('/'))) conditions.push({ urlFilter: '||' + e });
    return conditions.map((c, i) => ({ id: RULE_BASE + i, priority: 1, action: { type: 'block' }, condition: Object.assign(c, scope) }));
  }

  const patterns = (host) => [`https://*.${host}/*`, `http://*.${host}/*`];

  // Uprawnienia hostów: 'all' — wszystkie strony; 'list' — domeny trackerów + strony z listy (podane w `sites`).
  function origins(mode, sites) {
    if (mode === 'all') return ['https://*/*', 'http://*/*'];
    if (mode !== 'list') return [];
    const hosts = new Set(CATS.flatMap((c) => CATEGORIES[c]).map((e) => e.split('/')[0]));
    for (const s of sites || []) {
      const h = normalizeHost(s);
      if (h) hosts.add(h);
    }
    return [...hosts].flatMap((h) => (h === 'localhost' ? ['https://localhost/*', 'http://localhost/*'] : patterns(h)));
  }

  // Zmiana listy dla jednej strony: włączona → usuń; inaczej dodaj (tryb 'off' → 'list'). 'all' bez zmian.
  function toggleSite(block, host) {
    const b = normalize(block);
    const h = normalizeHost(host);
    if (!h || b.mode === 'all') return { block: b, added: false, changed: false, host: h };
    const hit = b.mode === 'list' ? listed(b, h) : null;
    if (hit) return { block: Object.assign(b, { sites: b.sites.filter((s) => s !== hit) }), added: false, changed: true, host: hit };
    return { block: normalize(Object.assign(b, { mode: 'list', sites: b.sites.concat(h) })), added: true, changed: true, host: h };
  }

  IonSEO.BlockList = { MODES, CATS, CATEGORIES, TOOL_SITES, RULE_BASE, MAX_SITES, normalizeHost, normalize, listed, activeFor, rules, origins, toggleSite };
})(typeof window !== 'undefined' ? window : self);
