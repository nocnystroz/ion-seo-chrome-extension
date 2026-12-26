/*
 * Ion SEO — przebieg wczytywania z HAR (v1.8.0), czysta logika bez DOM i bez sieci:
 *  lcpPath   — „ścieżka do LCP”: TTFB → opóźnienie startu zasobu LCP → pobieranie
 *              → opóźnienie renderowania (te same definicje co web-vitals attribution),
 *              zasoby aktywne w każdym etapie i wskazówki; górna granica zysku etapu
 *              to sam czas etapu (nie symulacja — reszta strony może go zjeść);
 *  waterfall — wiersze z fazą oczekiwania i pobierania, znaczniki FCP / LCP /
 *              DOMContentLoaded / load, grupy po domenie, przerwy bez ruchu sieci,
 *              filtr „krytyczne” (blokujące albo zakończone przed LCP);
 *  chain     — łańcuch inicjatorów zasobu LCP WYŁĄCZNIE z pola _initiator
 *              (HAR z DevTools). Strona nie udostępnia wtyczce inicjatora bez
 *              uprawnienia `debugger` — nagranie Ion SEO zna tylko typ inicjatora
 *              z Resource Timing (link, css, script, img…), co jest jawnie oznaczone.
 * Wejście: wynik IonSEO.Har.toAnalysis (scan.nav, scan.resources jak Resource Timing + paint).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const GAP_MIN_MS = 100; // krótsze przerwy to szum planowania sieci
  const STAGE_TOP = 5;
  const CHAIN_MAX = 8;
  // web.dev „Optimize LCP”: zalecany udział etapów dla LCP z obrazem (TTFB ~40%, opóźnienie < 10%, pobieranie ~40%, render < 10%).
  const IDEAL = { ttfb: 40, delay: 10, load: 40, render: 10 };

  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const r1 = (v) => Math.round(v * 10) / 10;
  const noHash = (u) => String(u || '').replace(/#.*$/, '');
  const hostOf = (u) => {
    try {
      return new URL(u).hostname.toLowerCase();
    } catch {
      return '';
    }
  };
  const TP = () => IonSEO.ThirdParty;
  const typeOf = (e) => (IonSEO.Perf ? IonSEO.Perf.typeOf(e) : 'other');

  // Blokowanie renderowania: 'yes' (Chrome: renderBlockingStatus), 'inferred' (z priorytetu DevTools), 'no', 'unknown'.
  function blockingOf(e, type) {
    if (e.renderBlockingStatus === 'blocking') return 'yes';
    if (e.renderBlockingStatus === 'non-blocking' || e.renderBlockingStatus === 'in_body_parser_blocking') return 'no';
    const p = String(e.priority || '').toLowerCase();
    if (p) {
      if ((type === 'css' && p === 'veryhigh') || (type === 'script' && (p === 'veryhigh' || p === 'high'))) return 'inferred';
      return 'no';
    }
    return type === 'css' || type === 'script' ? 'unknown' : 'no';
  }

  function rowOf(e, i, pageHost, isNav) {
    const type = isNav ? 'document' : typeOf(e);
    const start = Math.max(0, num(e.startTime));
    const dur = Math.max(0, num(e.duration));
    const end = num(e.responseEnd) > 0 ? Math.max(start, num(e.responseEnd)) : start + dur;
    // Fazy znane tylko, gdy jest czas oczekiwania (zasób innej domeny bez Timing-Allow-Origin ma w HAR samo „receive”).
    const known = num(e.requestStart) > 0 && num(e.responseStart) > start;
    // Oczekiwanie = kolejka + DNS + połączenie + czekanie na pierwszy bajt; reszta = pobieranie.
    const waitEnd = known ? Math.min(end, Math.max(start, num(e.responseStart))) : null;
    const host = hostOf(e.name);
    const first = TP() ? TP().isFirstParty(host, pageHost) : host === pageHost;
    const cached = e.deliveryType === 'cache' || !!e.fromCacheKind || e.responseStatus === 304;
    return {
      i,
      url: e.name,
      host,
      first,
      type,
      start: r1(start),
      end: r1(end),
      waitEnd: waitEnd === null ? null : r1(waitEnd),
      requestStart: num(e.requestStart) > 0 ? num(e.requestStart) : start,
      known,
      blocking: isNav ? 'no' : blockingOf(e, type),
      cached,
      transfer: num(e.transferSize) > 0 ? num(e.transferSize) : null,
      size: num(e.decodedBodySize) > 0 ? num(e.decodedBodySize) : null,
      status: num(e.responseStatus) || null,
      priority: e.priority || '',
      initiator: e.initiator || null,
      cacheControl: e.cacheControl || '',
      lcp: false,
      critical: false,
    };
  }

  const isBlocking = (r) => r.blocking === 'yes' || r.blocking === 'inferred';
  const overlap = (r, a, b) => Math.max(0, Math.min(r.end, b) - Math.max(r.start, a));

  function rowsOf(A) {
    const scan = (A && A.scan) || {};
    const pageHost = hostOf(scan.url || A.url || '');
    const rows = [];
    if (scan.nav && typeof scan.nav.name === 'string') rows.push(rowOf(Object.assign({}, scan.nav, { startTime: 0 }), 0, pageHost, true));
    for (const e of scan.resources || []) if (e && typeof e.name === 'string' && /^https?:/i.test(e.name)) rows.push(rowOf(e, rows.length, pageHost, false));
    rows.sort((a, b) => a.start - b.start || a.i - b.i);
    rows.forEach((r, i) => (r.i = i));
    return rows;
  }

  function times(A, rows) {
    const nav = (A && A.scan && A.scan.nav) || null;
    const paint = (A && A.paint) || {};
    const ttfb = nav && num(nav.responseStart) > 0 ? r1(num(nav.responseStart)) : null;
    const dcl = nav && num(nav.domContentLoadedEventEnd) > 0 ? r1(nav.domContentLoadedEventEnd) : null;
    const load = nav && num(nav.loadEventEnd) > 0 ? r1(nav.loadEventEnd) : null;
    const fcp = num(paint.fcp) > 0 ? r1(paint.fcp) : null;
    const lcp = num(paint.lcp) > 0 ? r1(paint.lcp) : null;
    const end = Math.max(1, ...rows.map((r) => r.end), dcl || 0, load || 0, fcp || 0, lcp || 0);
    return { ttfb, dcl, load, fcp, lcp, end: r1(end) };
  }

  // Zasób LCP: pierwszy wpis o tym adresie, który zaczął się przed LCP.
  function lcpRow(A, rows, T) {
    const url = noHash((A.paint && A.paint.lcpUrl) || '');
    if (!url) return null;
    const same = rows.filter((r) => noHash(r.url) === url);
    return same.find((r) => T.lcp === null || r.start <= T.lcp) || same[0] || null;
  }

  /*
   * lcpPath(A) → { available, reason?, lcp, ttfb, text, resourceMissing, resource, stages:[{key, start, end, ms, pct, over, top:[row]}],
   *               dominant, advice:[{key, params}], redirects }
   */
  function lcpPath(A, rowsIn) {
    const rows = rowsIn || rowsOf(A);
    const T = times(A, rows);
    if (T.lcp === null) return { available: false, reason: 'no-lcp' };
    if (T.ttfb === null) return { available: false, reason: 'no-ttfb', lcp: T.lcp };
    const lcp = T.lcp;
    const ttfb = Math.min(T.ttfb, lcp);
    const res = lcpRow(A, rows, T);
    const wantUrl = !!(A.paint && A.paint.lcpUrl);
    let delay = 0;
    let load = 0;
    let reqStart = ttfb;
    let respEnd = ttfb;
    if (res) {
      // web-vitals: requestStart (albo startTime bez TAO) i responseEnd zasobu, przycięte do [TTFB, LCP].
      reqStart = Math.min(lcp, Math.max(ttfb, res.requestStart || res.start));
      respEnd = Math.min(lcp, Math.max(reqStart, res.end));
      delay = reqStart - ttfb;
      load = respEnd - reqStart;
    }
    const render = Math.max(0, lcp - ttfb - delay - load);
    const raw = [['ttfb', 0, ttfb], ['delay', ttfb, ttfb + delay], ['load', ttfb + delay, ttfb + delay + load], ['render', lcp - render, lcp]];
    const doc = rows.find((r) => r.type === 'document') || null;
    const stages = raw.map(([key, s, e]) => {
      const ms = Math.max(0, e - s);
      let top;
      if (key === 'ttfb') top = doc ? [doc] : [];
      else if (key === 'load') top = res ? [res] : [];
      else {
        top = rows.filter((r) => r !== doc && r !== res && overlap(r, s, e) > 0);
        top.sort((a, b) => Number(isBlocking(b)) - Number(isBlocking(a)) || overlap(b, s, e) - overlap(a, s, e));
        top = top.slice(0, STAGE_TOP);
      }
      const pct = lcp > 0 ? Math.round((ms / lcp) * 100) : 0;
      return { key, start: r1(s), end: r1(e), ms: Math.round(ms), pct, over: !!res && (key === 'delay' || key === 'render') && pct > IDEAL[key], top, inFlight: key === 'ttfb' || key === 'load' ? top.length : rows.filter((r) => r !== doc && r !== res && overlap(r, s, e) > 0).length };
    });
    const dominant = stages.slice().sort((a, b) => b.ms - a.ms)[0].key;
    if (res) {
      res.lcp = true;
    }
    const advice = [];
    const add = (key, ...params) => advice.push({ key, params });
    const st = Object.fromEntries(stages.map((s) => [s.key, s]));
    const redirects = num(A.redirects);
    if (st.ttfb.pct >= 40 || dominant === 'ttfb') {
      add('lpAdvTtfb', st.ttfb.ms);
      if (redirects) add('lpAdvRedirects', redirects);
    }
    if (res) {
      const el = (A.paint && A.paint.lcpEl) || {};
      const blockersBefore = rows.filter((r) => isBlocking(r) && r.end > ttfb && r.start < reqStart).length;
      if (st.delay.over || dominant === 'delay') {
        add('lpAdvDelay', st.delay.ms);
        if (el.loading === 'lazy') add('lpAdvLazy');
        if (res.initiator && /^(css)$/i.test(res.initiator.type)) add('lpAdvCssBg');
        else if (el.tag && el.tag !== 'img' && el.tag !== 'image' && el.tag !== 'video') add('lpAdvCssBg');
        if (blockersBefore) add('lpAdvDelayBlocking', blockersBefore);
        if (el.fetchPriority !== 'high' && String(res.priority || '').toLowerCase() !== 'high' && String(res.priority || '').toLowerCase() !== 'veryhigh') add('lpAdvFetchPriority');
      }
      if (st.load.pct >= 40 || dominant === 'load') add(res.first ? 'lpAdvLoad' : 'lpAdvLoadThird', st.load.ms, res.transfer ? Math.round(res.transfer / 102.4) / 10 : '—');
    }
    if (st.render.over || dominant === 'render' || (!res && st.render.ms > 0)) {
      const after = res ? respEnd : ttfb;
      const blockersAfter = rows.filter((r) => isBlocking(r) && r.end > after && r.start < lcp).length;
      const fonts = rows.filter((r) => r.type === 'font' && r.end > after && r.start < lcp).length;
      add(res ? 'lpAdvRender' : 'lpAdvRenderText', st.render.ms);
      if (blockersAfter) add('lpAdvRenderBlocking', blockersAfter);
      if (!res && fonts) add('lpAdvRenderFont', fonts);
    }
    const elInfo = (A.paint && A.paint.lcpEl) || null;
    const imgTag = !!(elInfo && /^(img|image|video)$/.test(elInfo.tag || ''));
    // text: element tekstowy (bez zasobu); resourceMissing: obraz bez wpisu w HAR (np. data:, albo poza nagraniem).
    return { available: true, lcp, ttfb, text: !wantUrl && !imgTag, resourceMissing: (wantUrl && !res) || (!wantUrl && imgTag), resource: res, stages, dominant, advice, redirects, el: elInfo };
  }

  // Przerwy, w których żaden wpis nie był w toku (po TTFB, do ostatniego wpisu).
  function gapsOf(rows, from) {
    const iv = rows.map((r) => [r.start, Math.max(r.start, r.end)]).sort((a, b) => a[0] - b[0]);
    const gaps = [];
    let cur = null;
    for (const [s, e] of iv) {
      if (!cur) {
        cur = [s, e];
        continue;
      }
      if (s > cur[1]) {
        if (s - cur[1] >= GAP_MIN_MS && cur[1] >= from) gaps.push({ start: r1(cur[1]), end: r1(s), ms: Math.round(s - cur[1]) });
        cur = [s, e];
      } else cur[1] = Math.max(cur[1], e);
    }
    return gaps;
  }

  /*
   * waterfall(A) → { rows, groups:[{host, first, category, operator, rows, count, transfer, start, end, critical}], markers:[{key, t}],
   *                  gaps, cutoff:{key, t}|null, end, blockingKnown, path }
   */
  function waterfall(A) {
    const rows = rowsOf(A);
    const T = times(A, rows);
    const path = lcpPath(A, rows);
    const markers = [['fcp', T.fcp], ['lcp', T.lcp], ['dcl', T.dcl], ['load', T.load]].filter(([, v]) => v !== null).map(([key, t]) => ({ key, t }));
    const cutoff = T.lcp !== null ? { key: 'lcp', t: T.lcp } : T.fcp !== null ? { key: 'fcp', t: T.fcp } : T.dcl !== null ? { key: 'dcl', t: T.dcl } : null;
    for (const r of rows) r.critical = r.type === 'document' || r.lcp || isBlocking(r) || (cutoff !== null && r.end <= cutoff.t);
    const by = new Map();
    for (const r of rows) {
      const k = r.host || '—';
      if (!by.has(k)) {
        const cls = r.first || !TP() ? { category: '', operator: '' } : TP().classify(r.url);
        by.set(k, { host: k, first: r.first, category: cls.category, operator: cls.operator, rows: [], count: 0, transfer: 0, start: r.start, end: r.end, critical: 0 });
      }
      const g = by.get(k);
      g.rows.push(r);
      g.count++;
      g.transfer += r.transfer || 0;
      g.start = Math.min(g.start, r.start);
      g.end = Math.max(g.end, r.end);
      if (r.critical) g.critical++;
    }
    const groups = [...by.values()].sort((a, b) => a.start - b.start);
    return { rows, groups, markers, gaps: gapsOf(rows, T.ttfb || 0), cutoff, end: T.end, times: T, blockingKnown: rows.some((r) => r.blocking === 'yes' || r.blocking === 'inferred' || (r.blocking === 'no' && (r.type === 'css' || r.type === 'script'))), path };
  }

  /*
   * chain(A, url) → { available, source, steps:[{url, type, start, end}] } — od dokumentu do zasobu,
   * tylko z _initiator (HAR z DevTools). Bez tego pola: available=false (nie zgadujemy).
   */
  function chain(A, url, rowsIn) {
    const rows = rowsIn || rowsOf(A);
    const any = rows.some((r) => r.initiator && r.initiator.url && !r.initiator.rt);
    if (!any) return { available: false, steps: [] };
    const byUrl = new Map();
    for (const r of rows) if (!byUrl.has(noHash(r.url))) byUrl.set(noHash(r.url), r);
    const steps = [];
    const seen = new Set();
    let cur = byUrl.get(noHash(url)) || null;
    while (cur && steps.length < CHAIN_MAX && !seen.has(cur.url)) {
      seen.add(cur.url);
      steps.unshift({ url: cur.url, type: cur.type, start: cur.start, end: cur.end, initiatorType: cur.initiator ? cur.initiator.type : '' });
      const next = cur.initiator && cur.initiator.url ? noHash(cur.initiator.url) : '';
      cur = next ? byUrl.get(next) || null : null;
    }
    return { available: true, source: 'har-initiator', steps };
  }

  IonSEO.LoadPath = { GAP_MIN_MS, IDEAL, rowsOf, lcpPath, waterfall, chain, blockingOf };
})(typeof window !== 'undefined' ? window : self);
