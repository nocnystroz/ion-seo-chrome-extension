/*
 * Ion SEO — moduł Cache jako czysta logika (F-CCH-02/03, F-CCH-06).
 *
 *  F-CCH-02 status z cache przeglądarki per zasób z Resource Timing:
 *           deliveryType 'cache' (Chrome 109+) albo transferSize 0 przy
 *           encodedBodySize > 0 = z pamięci podręcznej; oba 0 = „nieznany”
 *           (zasób z innej domeny bez Timing-Allow-Origin — szacunek, docs/04 §5);
 *  F-CCH-03 audyt polityki cache z nagłówków odpowiedzi, które mamy:
 *           dokument (re-fetch z zakładki HTTP) i zasoby pobrane ponownie na
 *           kliknięcie (HEAD, ta sama domena z content scriptu, inne domeny
 *           tylko ze zgodą). Bez nagłówków — tylko wnioski z Resource Timing.
 *  F-CCH-06 porównanie zimnego i ciepłego startu (dwa pomiary).
 *
 * Progi: statyczne (js/css/img/font/media) < 7 dni = ostrzeżenie; plik z
 * hashem w nazwie < 1 rok albo bez `immutable` = wskazówka; HTML z max-age
 * > 1 h bez no-cache = ostrzeżenie; `no-store` na statyku, `Vary: *`.
 * v1.2.0 (F-CCH-01, pełna polityka z nagłówków — re-fetch albo webRequest w
 * trybie zaawansowanym): s-maxage, stale-while-revalidate, Age > max-age
 * (kopia przeterminowana z cache pośredniego), `Vary` z User-Agent/Cookie na
 * statyku (rozbicie cache CDN), `private` na statyku, CDN MISS/BYPASS na
 * statyku, sam `Pragma: no-cache` bez Cache-Control (nagłówek z HTTP/1.0).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const DAY = 86400;
  const STATIC_MIN = 7 * DAY;
  const HASHED_MIN = 365 * DAY;
  const HTML_MAX = 3600;
  const STATIC_TYPES = new Set(['script', 'css', 'img', 'font', 'media']);
  const CDN_HEADERS = ['cf-cache-status', 'x-cache', 'x-cache-status', 'x-served-by', 'x-vercel-cache', 'x-nextjs-cache', 'x-proxy-cache', 'x-litespeed-cache', 'x-fastcgi-cache', 'x-drupal-cache', 'x-varnish', 'cdn-cache', 'x-akamai-cache-status', 'akamai-cache-status', 'x-amz-cf-pop', 'x-azure-ref'];

  // Cache-Control → {dyrektywa: wartość|true}; nazwy małymi literami.
  function parseCacheControl(value) {
    const out = {};
    for (const raw of String(value || '').split(',')) {
      const part = raw.slice(0, 2000).trim(); // WK-07: przycięcie i trim przed wyrażeniem (kwadratowe na białych znakach)
      const m = /^([a-z0-9-]+)\s*(?:=\s*"?([^",]*)"?)?$/i.exec(part);
      if (!m) continue;
      out[m[1].toLowerCase()] = m[2] === undefined ? true : m[2];
    }
    return out;
  }

  const header = (h, name) => {
    if (!h) return null;
    const v = h[name] !== undefined ? h[name] : h[name.toLowerCase()];
    return v === undefined || v === null ? null : String(v);
  };

  // Nazwa pliku z hashem treści: app.3f9a1c2b.js, main-AB12cd34.css, chunk.[hash].
  const HASHED_RE = /[.\-_~]([A-Za-z0-9]{8,})\.(m?js|css|woff2?|png|jpe?g|webp|avif|svg|gif)$/;
  function isHashed(url) {
    try {
      const m = HASHED_RE.exec(new URL(url).pathname);
      if (!m) return false;
      const h = m[1];
      const digits = (h.match(/\d/g) || []).length;
      const letters = h.length - digits;
      // hex z cyframi i literami (3f9a1c2b) — hash; nie „bootstrap5”, nie daty.
      if (/^[a-f0-9]+$/.test(h)) return digits > 0 && letters > 0;
      // v1.6.3 (WL-25): token mieszany (base36 / base64) to hash tylko przy ≥ 3 przejściach litera ↔ cyfra albo mieszanych
      // wielkościach liter z cyframi („december2026”, „nike2024”, „version12” mają jedno przejście i nie są hashem).
      if (digits < 2 || letters < 2) return false;
      const transitions = (h.match(/[A-Za-z]\d|\d[A-Za-z]/g) || []).length;
      return transitions >= 3 || (/[A-Z]/.test(h) && /[a-z]/.test(h));
    } catch {
      return false;
    }
  }

  /*
   * policy(headers, now) → { maxAge (s, s-maxage pomijamy dla przeglądarki),
   *   source:'max-age'|'expires'|'none', noStore, noCache, private, immutable,
   *   etag, lastModified, vary, age, cdn:[{name, value}] }
   */
  function policy(headers, now) {
    const cc = parseCacheControl(header(headers, 'cache-control'));
    const out = { cacheControl: header(headers, 'cache-control'), maxAge: null, source: 'none', noStore: !!cc['no-store'], noCache: !!cc['no-cache'], private: !!cc.private, immutable: !!cc.immutable, etag: !!header(headers, 'etag'), lastModified: !!header(headers, 'last-modified'), vary: header(headers, 'vary'), age: null, cdn: [], sMaxAge: null, swr: null, pragma: header(headers, 'pragma') };
    if (cc['s-maxage'] !== undefined && /^\d+$/.test(String(cc['s-maxage']))) out.sMaxAge = Number(cc['s-maxage']);
    if (cc['stale-while-revalidate'] !== undefined && /^\d+$/.test(String(cc['stale-while-revalidate']))) out.swr = Number(cc['stale-while-revalidate']);
    if (cc['max-age'] !== undefined && /^\d+$/.test(String(cc['max-age']))) {
      out.maxAge = Number(cc['max-age']);
      out.source = 'max-age';
    } else if (header(headers, 'expires')) {
      const exp = Date.parse(header(headers, 'expires'));
      const base = Date.parse(header(headers, 'date') || '') || now || Date.now();
      out.maxAge = Number.isFinite(exp) ? Math.max(0, Math.round((exp - base) / 1000)) : 0;
      out.source = 'expires';
    }
    const age = header(headers, 'age');
    if (age && /^\d+$/.test(age)) out.age = Number(age);
    for (const n of CDN_HEADERS) {
      const v = header(headers, n);
      if (v) out.cdn.push({ name: n, value: v.slice(0, 200) });
    }
    return out;
  }

  // Werdykt CDN z typowych nagłówków: HIT / MISS / inne / null.
  function cdnStatus(p) {
    for (const { value } of p.cdn) {
      const v = value.toUpperCase();
      if (/\bHIT\b/.test(v)) return 'HIT';
      if (/\b(MISS|EXPIRED|BYPASS|DYNAMIC|STALE|REVALIDATED|UPDATING)\b/.test(v)) return v.match(/\b(MISS|EXPIRED|BYPASS|DYNAMIC|STALE|REVALIDATED|UPDATING)\b/)[1];
    }
    return null;
  }

  // F-CCH-02: skąd przyszedł zasób w tej sesji.
  function deliveredFrom(e) {
    if (!e) return 'unknown';
    if (e.deliveryType === 'cache') return 'cache';
    const t = e.transferSize || 0;
    // 304: przesłane same nagłówki (kilkaset B), ciało z cache (encoded > transfer).
    if (t > 0) return (e.encodedBodySize || 0) > t && t <= 1024 ? 'revalidated' : 'network';
    if ((e.encodedBodySize || 0) > 0 || (e.decodedBodySize || 0) > 0) return 'cache';
    return 'unknown';
  }

  const fmtAge = (s) => (s === null ? '—' : s >= DAY ? `${Math.round(s / DAY)} d` : s >= 3600 ? `${Math.round(s / 3600)} h` : `${s} s`);

  /*
   * auditOne({url, type, headers, status}) → [{id, severity, msgKey, params}]
   * Reguły F-CCH-03. Tylko odpowiedzi 2xx (3xx/4xx mają własne zasady).
   */
  function auditOne(item) {
    const out = [];
    if (!item || !item.headers || (item.status && (item.status < 200 || item.status >= 300))) return out;
    const p = policy(item.headers);
    const t = item.type;
    const R = (id, severity, msgKey, params) => out.push({ id, severity, msgKey, params: params || [] });
    if (p.vary && p.vary.trim() === '*') R('cch-vary-star', 'warning', 'cchVaryStar');
    // Kopia z cache pośredniego starsza niż pozwala polityka (Age > s-maxage / max-age).
    const shared = p.sMaxAge !== null ? p.sMaxAge : p.maxAge;
    if (p.age !== null && shared !== null && shared > 0 && p.age > shared && !p.swr) R('cch-age-stale', 'info', 'cchAgeStale', [fmtAge(p.age), fmtAge(shared)]);
    if (!p.cacheControl && p.pragma && /no-cache/i.test(p.pragma)) R('cch-pragma-only', 'info', 'cchPragmaOnly');
    if (t === 'document') {
      if (p.maxAge !== null && p.maxAge > HTML_MAX && !p.noCache && !p.noStore) R('cch-html-long', 'warning', 'cchHtmlLong', [fmtAge(p.maxAge)]);
      if (!p.etag && !p.lastModified && !p.noStore) R('cch-html-no-validator', 'info', 'cchNoValidator');
      return out;
    }
    if (!STATIC_TYPES.has(t)) return out;
    if (p.noStore) {
      R('cch-static-no-store', 'warning', 'cchStaticNoStore');
      return out;
    }
    // no-cache = wolno przechowywać, ale każde użycie wymaga rewalidacji (304) — wskazówka, nie „krótki cache”.
    if (p.noCache) R('cch-static-revalidate', 'info', 'cchStaticRevalidate');
    else if (p.source === 'none') R('cch-static-no-policy', 'warning', 'cchStaticNoPolicy');
    else if (p.maxAge !== null && p.maxAge < STATIC_MIN) R('cch-static-short', 'warning', 'cchStaticShort', [fmtAge(p.maxAge)]);
    if (isHashed(item.url) && !p.noCache && p.maxAge !== null && p.maxAge >= STATIC_MIN && (p.maxAge < HASHED_MIN || !p.immutable)) R('cch-hashed-not-immutable', 'info', 'cchHashedImmutable', [fmtAge(p.maxAge)]);
    if (!p.etag && !p.lastModified && !(p.immutable && p.maxAge >= HASHED_MIN)) R('cch-no-validator', 'info', 'cchNoValidator');
    if (p.source === 'expires') R('cch-expires-only', 'info', 'cchExpiresOnly');
    if (p.vary && /user-agent|cookie/i.test(p.vary)) R('cch-vary-fragment', 'info', 'cchVaryFragment', [p.vary.slice(0, 80)]);
    if (p.private && !p.noStore) R('cch-private-static', 'info', 'cchPrivateStatic');
    const cdn = cdnStatus(p);
    if (cdn && cdn !== 'HIT' && !p.noCache && !p.private) R('cch-cdn-miss', 'info', 'cchCdnMiss', [cdn]);
    return out;
  }

  /*
   * analyze({resources, nav, url, headers:{[url]: {status, headers}}}) → {
   *   rows:[{url, type, from, transfer, policy?, cdn?, findings}],
   *   counts:{network, cache, revalidated, unknown}, checked, findings }
   */
  function analyze(input) {
    input = input || {};
    const Perf = IonSEO.Perf;
    const heads = input.headers || {};
    const rows = [];
    const counts = { network: 0, cache: 0, revalidated: 0, unknown: 0 };
    const all = [];
    const push = (url, type, e) => {
      const from = deliveredFrom(e);
      counts[from]++;
      const h = heads[url];
      const row = { url, type, from, transfer: e && e.transferSize > 0 ? e.transferSize : null, findings: [] };
      // Status znamy też bez nagłówków (HAR z ograniczeniami, Resource Timing) — nie gubimy go.
      if (e && e.responseStatus) row.status = e.responseStatus;
      if (h && h.headers) {
        row.status = h.status;
        row.policy = policy(h.headers);
        row.cdn = cdnStatus(row.policy);
        row.findings = auditOne({ url, type, headers: h.headers, status: h.status });
        for (const f of row.findings) all.push(Object.assign({ url }, f));
      }
      rows.push(row);
    };
    if (input.nav && input.url) push(input.url, 'document', input.nav);
    for (const e of input.resources || []) if (e && /^https?:/i.test(e.name || '')) push(e.name, Perf ? Perf.typeOf(e) : 'other', e);
    // Zbiorcze problemy (do listy problemów strony): jeden wpis na regułę z liczbą.
    const byId = new Map();
    for (const f of all) {
      const g = byId.get(f.id) || { id: f.id, severity: f.severity, msgKey: f.msgKey, params: f.params, count: 0, urls: [], seen: new Set() };
      if (g.seen.has(f.url)) continue; // ten sam adres pobrany dwa razy = jeden problem
      g.seen.add(f.url);
      g.count++;
      if (g.urls.length < 20) g.urls.push(f.url);
      byId.set(f.id, g);
    }
    // Nazwa reguły jako napis zagnieżdżony {key, params} (parametry pierwszego trafienia) — v1.2.0, wcześniej w UI był sam klucz.
    const findings = [...byId.values()].map((g) => ({ id: g.id, severity: g.severity, msgKey: 'findCacheRule', params: [{ key: g.msgKey, params: g.params }, g.count], urls: g.urls }));
    return { rows, counts, checked: rows.filter((r) => r.policy).length, findings };
  }

  // Kandydaci do re-fetchu nagłówków (F-CCH-03): statyczne zasoby http(s) + dokument, bez duplikatów.
  function headCandidates(input, limit) {
    const Perf = IonSEO.Perf;
    const seen = new Set();
    const out = [];
    for (const e of (input && input.resources) || []) {
      if (!e || !/^https?:/i.test(e.name || '')) continue;
      const type = Perf ? Perf.typeOf(e) : 'other';
      if (!STATIC_TYPES.has(type)) continue;
      const k = e.name.split('#')[0];
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ url: k, type });
      if (out.length >= (limit || 50)) break;
    }
    return out;
  }

  /*
   * F-CCH-06: compareStarts(cold, warm) — pomiary {requests, transfer, cached,
   * lcp, fcp, load}; różnica i odsetek bajtów zaoszczędzonych przez cache.
   */
  function summarizeRun(run) {
    const res = (run && run.resources) || [];
    let transfer = (run && run.nav && run.nav.transferSize) || 0;
    let cached = 0;
    for (const e of res) {
      const f = deliveredFrom(e);
      if (f === 'cache') cached++;
      if (e.transferSize > 0) transfer += e.transferSize;
    }
    const nav = (run && run.nav) || {};
    return { requests: res.length + (run && run.nav ? 1 : 0), transfer, cached, lcp: run && typeof run.lcp === 'number' ? Math.round(run.lcp) : null, fcp: run && typeof run.fcp === 'number' ? Math.round(run.fcp) : null, load: nav.loadEventEnd > 0 ? Math.round(nav.loadEventEnd) : null, ttfb: nav.responseStart > 0 ? Math.round(nav.responseStart) : null };
  }

  function compareStarts(cold, warm) {
    const c = summarizeRun(cold);
    const w = summarizeRun(warm);
    const diff = {};
    for (const k of ['requests', 'transfer', 'cached', 'lcp', 'fcp', 'load', 'ttfb']) diff[k] = c[k] === null || w[k] === null ? null : w[k] - c[k];
    const savedPct = c.transfer > 0 ? Math.round(((c.transfer - w.transfer) / c.transfer) * 100) : null;
    return { cold: c, warm: w, diff, savedPct, coldMode: (cold && cold.mode) || 'bypass' };
  }

  IonSEO.CacheAudit = { parseCacheControl, policy, cdnStatus, deliveredFrom, auditOne, analyze, headCandidates, summarizeRun, compareStarts, isHashed, fmtAge, STATIC_TYPES, CDN_HEADERS };
})(typeof window !== 'undefined' ? window : self);
