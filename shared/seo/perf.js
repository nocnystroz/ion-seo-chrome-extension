/*
 * Ion SEO — wydajność strony jako czysta logika (F-CWV-01…03): progi Core
 * Web Vitals, ocena wartości, podsumowanie zasobów z Resource Timing
 * (liczba, bajty per typ, render-blocking, domeny zewnętrzne) i lista
 * problemów. Dane pochodzą z content/cwv.js (lib/web-vitals w świecie
 * ISOLATED) — z JEDNEJ sesji w tej przeglądarce, a nie z CrUX.
 *
 * Zasada uczciwości: `transferSize = 0` przy zasobie z innej domeny bez
 * nagłówka Timing-Allow-Origin oznacza „rozmiar nieznany”, a nie „0 B”;
 * zasób z pamięci podręcznej (transferSize 0, encodedBodySize > 0) liczymy
 * osobno jako „z cache”.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  // Progi „dobry / do poprawy” jak w web-vitals (LCPThresholds itd.).
  const THRESHOLDS = { LCP: [2500, 4000], CLS: [0.1, 0.25], INP: [200, 500], FCP: [1800, 3000], TTFB: [800, 1800] };
  const METRICS = ['LCP', 'CLS', 'INP', 'FCP', 'TTFB'];
  const TYPES = ['document', 'script', 'css', 'img', 'font', 'fetch', 'media', 'other'];
  const HEAVY_BYTES = 200 * 1024;
  const MAX_LARGEST = 20;

  function rate(name, value) {
    const th = THRESHOLDS[name];
    if (!th || typeof value !== 'number' || !Number.isFinite(value)) return null;
    return value <= th[0] ? 'good' : value <= th[1] ? 'needs-improvement' : 'poor';
  }

  // „1234.5” ms → „1,23 s”; CLS bez jednostki.
  function format(name, value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
    if (name === 'CLS') return value.toFixed(3);
    return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`;
  }

  function hostOf(url) {
    try {
      return new URL(url).hostname.toLowerCase();
    } catch {
      return '';
    }
  }

  const bare = (h) => String(h || '').replace(/^www\./, '');

  function extOf(url) {
    try {
      const m = /\.([a-z0-9]{2,5})$/i.exec(new URL(url).pathname);
      return m ? m[1].toLowerCase() : '';
    } catch {
      return '';
    }
  }

  // Typ zasobu: initiatorType + rozszerzenie (np. czcionka wczytana z CSS ma
  // initiatorType „css”, a <link rel=preload> — „link”).
  function typeOf(entry) {
    const it = String(entry.initiatorType || '').toLowerCase();
    const ext = extOf(entry.name);
    if (/^(woff2?|ttf|otf|eot)$/.test(ext)) return 'font';
    if (ext === 'css') return 'css';
    if (/^(m?js)$/.test(ext) && it !== 'fetch' && it !== 'xmlhttprequest') return 'script';
    if (/^(png|jpe?g|gif|webp|avif|svg|ico|bmp)$/.test(ext)) return 'img';
    if (/^(mp4|webm|mp3|ogg|m4a|m3u8|mpd)$/.test(ext)) return 'media';
    if (it === 'script') return 'script';
    if (it === 'css' || it === 'link') return 'css';
    if (it === 'img' || it === 'image' || it === 'imageset') return 'img';
    if (it === 'fetch' || it === 'xmlhttprequest' || it === 'beacon') return 'fetch';
    if (it === 'video' || it === 'audio' || it === 'track') return 'media';
    if (it === 'iframe' || it === 'frame' || it === 'navigation') return 'document';
    if (it === 'font') return 'font'; // v1.2.0: wpisy z importu HAR (_resourceType font)
    return 'other';
  }

  // 'network' (znany rozmiar transferu) | 'cache' | 'unknown' (brak TAO).
  function sizeKind(entry) {
    const t = entry.transferSize || 0;
    if (t > 0) return 'network';
    if ((entry.encodedBodySize || 0) > 0 || (entry.decodedBodySize || 0) > 0) return 'cache';
    return 'unknown';
  }

  /*
   * summarizeResources(entries, pageUrl, nav) → {
   *   count, bytes, unknownSize, cached, byType:[{type, count, bytes, unknown}],
   *   blocking:[{url, type, bytes, duration}], thirdParty:[{host, count, bytes, unknown}],
   *   largest:[{url, type, bytes}], heavy:[…], documentBytes }
   */
  function summarizeResources(entries, pageUrl, nav) {
    const pageHost = bare(hostOf(pageUrl));
    const byType = new Map(TYPES.map((t) => [t, { type: t, count: 0, bytes: 0, unknown: 0 }]));
    const third = new Map();
    const out = { count: 0, bytes: 0, unknownSize: 0, cached: 0, byType: [], blocking: [], thirdParty: [], largest: [], heavy: [], documentBytes: null };
    const sized = [];
    for (const e of entries || []) {
      if (!e || typeof e.name !== 'string' || !/^https?:/i.test(e.name)) continue;
      const type = typeOf(e);
      const kind = sizeKind(e);
      const bytes = kind === 'network' ? e.transferSize : 0;
      const row = byType.get(type);
      row.count++;
      row.bytes += bytes;
      out.count++;
      out.bytes += bytes;
      if (kind === 'unknown') {
        row.unknown++;
        out.unknownSize++;
      } else if (kind === 'cache') out.cached++;
      const host = hostOf(e.name);
      if (host && bare(host) !== pageHost) {
        const t = third.get(host) || { host, count: 0, bytes: 0, unknown: 0 };
        t.count++;
        t.bytes += bytes;
        if (kind === 'unknown') t.unknown++;
        third.set(host, t);
      }
      if (e.renderBlockingStatus === 'blocking') out.blocking.push({ url: e.name, type, bytes: kind === 'network' ? bytes : null, duration: Math.round(e.duration || 0) });
      const weight = kind === 'network' ? bytes : kind === 'cache' ? e.encodedBodySize || 0 : 0;
      if (weight > 0) sized.push({ url: e.name, type, bytes: weight, cached: kind === 'cache' });
    }
    if (nav && typeof nav.transferSize === 'number' && nav.transferSize > 0) {
      out.documentBytes = nav.transferSize;
      byType.get('document').count++;
      byType.get('document').bytes += nav.transferSize;
      out.count++;
      out.bytes += nav.transferSize;
    }
    sized.sort((a, b) => b.bytes - a.bytes);
    out.largest = sized.slice(0, MAX_LARGEST);
    out.heavy = sized.filter((x) => x.type === 'img' && x.bytes > HEAVY_BYTES);
    out.byType = [...byType.values()].filter((r) => r.count);
    out.thirdParty = [...third.values()].sort((a, b) => b.count - a.count || b.bytes - a.bytes);
    return out;
  }

  function finding(id, severity, msgKey, params, elementIds) {
    const f = { id, severity, msgKey, params: params || [] };
    if (elementIds && elementIds.length) f.elementIds = elementIds;
    return f;
  }

  /*
   * analyze(result) — result z content/cwv.js (CWV_RESULT) → {
   *   metrics: {LCP:{value, rating, …}|null, …}, resources, findings, hidden }
   */
  function analyze(result) {
    const metrics = {};
    for (const name of METRICS) {
      const m = result && result.metrics && result.metrics[name];
      metrics[name] = m && typeof m.value === 'number' ? Object.assign({}, m, { rating: m.rating || rate(name, m.value) }) : null;
    }
    // CLS: brak raportu przy wspieranym layout-shift = brak przesunięć układu.
    if (!metrics.CLS && result && result.supported && result.supported.includes('layout-shift') && metrics.FCP) {
      metrics.CLS = { value: 0, rating: 'good', noShifts: true };
    }
    const resources = summarizeResources(result ? result.resources : [], result ? result.url : '', result ? result.nav : null);
    const findings = [];
    for (const name of ['LCP', 'CLS', 'INP']) {
      const m = metrics[name];
      if (!m) continue;
      const ids = name === 'LCP' && result.lcpId ? [result.lcpId] : name === 'CLS' ? result.clsIds || [] : name === 'INP' && result.inpId ? [result.inpId] : [];
      if (m.rating === 'poor') findings.push(finding(`cwv-${name.toLowerCase()}-poor`, 'error', 'findCwvPoor', [name, format(name, m.value)], ids));
      else if (m.rating === 'needs-improvement') findings.push(finding(`cwv-${name.toLowerCase()}-ni`, 'warning', 'findCwvNi', [name, format(name, m.value)], ids));
    }
    for (const name of ['FCP', 'TTFB']) {
      const m = metrics[name];
      if (m && m.rating === 'poor') findings.push(finding(`cwv-${name.toLowerCase()}-poor`, 'warning', 'findCwvPoor', [name, format(name, m.value)]));
    }
    if (resources.blocking.length) findings.push(finding('perf-render-blocking', 'info', 'findRenderBlocking', [resources.blocking.length]));
    if (resources.heavy.length) findings.push(finding('perf-heavy-images', 'warning', 'findHeavyResources', [resources.heavy.length, Math.round(HEAVY_BYTES / 1024)]));
    // v1.6.0 (F-05 c): element LCP — wskazówki z atrybutów (web.dev „Optimize LCP”).
    const lcp = metrics.LCP;
    const el = lcp && lcp.el;
    const lcpIds = result && result.lcpId ? [result.lcpId] : [];
    if (el && el.isImg && String(el.loading || '').toLowerCase() === 'lazy') findings.push(finding('perf-lcp-lazy', 'warning', 'findLcpLazy', [lcp.target || el.tag], lcpIds));
    if (el && el.isImg && String(el.fetchPriority || '').toLowerCase() !== 'high' && lcp.url) findings.push(finding('perf-lcp-priority', 'info', 'findLcpPriority', [lcp.target || el.tag], lcpIds));
    if (el && el.bg) findings.push(finding('perf-lcp-css-bg', 'info', 'findLcpCssBg', [lcp.target || el.tag], lcpIds));
    if (el && lcp.url && !el.preload && (el.bg || (lcpParts(lcp) && lcpParts(lcp).parts[1].share >= 0.2))) findings.push(finding('perf-lcp-preload', 'info', 'findLcpPreload', [lcp.target || el.tag], lcpIds));
    if (result && result.hidden) findings.push(finding('perf-hidden', 'warning', 'findCwvHidden'));
    if (!metrics.INP) findings.push(finding('perf-no-inp', 'info', 'findCwvNoInp', [result && typeof result.interactions === 'number' ? result.interactions : 0]));
    return { metrics, resources, findings, hidden: !!(result && result.hidden), url: result ? result.url : '' };
  }

  /*
   * v1.6.0 (F-05 b): rozbicie LCP na 4 części (web-vitals attribution):
   * TTFB → opóźnienie wczytania zasobu → czas wczytania → opóźnienie renderowania.
   * lcpParts(m) → null | { total, sum, parts:[{key, value, share}] } (sum ≈ total)
   */
  const LCP_PART_KEYS = ['timeToFirstByte', 'resourceLoadDelay', 'resourceLoadDuration', 'elementRenderDelay'];
  function lcpParts(m) {
    if (!m || typeof m.value !== 'number' || !LCP_PART_KEYS.every((k) => typeof m[k] === 'number' && Number.isFinite(m[k]))) return null;
    const sum = LCP_PART_KEYS.reduce((acc, k) => acc + Math.max(0, m[k]), 0);
    const base = sum > 0 ? sum : 1;
    return { total: m.value, sum, parts: LCP_PART_KEYS.map((key) => ({ key, value: Math.max(0, m[key]), share: Math.max(0, m[key]) / base })) };
  }

  IonSEO.Perf = { THRESHOLDS, METRICS, TYPES, HEAVY_BYTES, LCP_PART_KEYS, rate, format, typeOf, sizeKind, summarizeResources, analyze, lcpParts };
})(typeof window !== 'undefined' ? window : self);
