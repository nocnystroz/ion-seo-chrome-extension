/*
 * Ion SEO — HAR 1.2 jako czysta logika (v1.2.0):
 *  F-HAR-01 build()     — HAR z nagrania „Przeładuj z nagrywaniem”: Resource
 *                         Timing (content/resScan.js) + hook fetch/XHR/WS
 *                         (content/main/netHook.js) + — przy włączonym trybie
 *                         zaawansowanym — nagłówki żądań i odpowiedzi z
 *                         webRequest (background/harCapture.js). Bez webRequest
 *                         to „HAR z ograniczeniami” (brak nagłówków odpowiedzi,
 *                         metody i statusu zasobów spoza hooka) — oznaczone w
 *                         `log.comment` i `log._ionSeo.limited`;
 *  F-HAR-02 redact()    — redakcja przed zapisem (domyślnie WŁĄCZONA): ciała
 *                         odpowiedzi, sekrety i dane osobowe w adresach,
 *                         nagłówki wrażliwe, ciasteczka; preview() = co zniknie;
 *  F-HAR-03 parse()     — import HAR z DevTools / innych narzędzi, czysto
 *                         lokalnie: limit rozmiaru i głębokości PRZED
 *                         JSON.parse, bez eval, kopiowanie wyłącznie znanych pól
 *                         do nowych obiektów (bez prototype pollution), limity
 *                         wpisów, nagłówków i długości napisów; treść odpowiedzi
 *                         (content.text) z importu NIE jest przechowywana;
 *           toAnalysis()— wejście dla Zasobów / wodospadu (Resources.analyze),
 *                         audytu cache (CacheAudit.analyze) i ciasteczek
 *                         (Cookies.analyze, bez wartości);
 *  F-HAR-04 compare()   — porównanie dwóch HAR / nagrań (przed / po).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const LIMITS = { maxBytes: 50 * 1024 * 1024, maxDepth: 40, maxEntries: 5000, maxPages: 50, maxHeaders: 150, maxTotalHeaders: 200000, maxUrl: 8192, maxName: 200, maxValue: 4096, maxCookies: 100 };
  const REDACTED = '[redacted]';
  // v1.6.1 (WK-01): wzorce sekretów są w JEDNYM miejscu — shared/seo/netRecords.js (NetRecords.SENSITIVE_HEADER / isSensitiveHeader).
  const NRX = () => {
    if (!IonSEO.NetRecords) throw new Error('Ion SEO: shared/seo/netRecords.js musi być załadowany przed har.js');
    return IonSEO.NetRecords;
  };
  const URL_HEADERS = /^(location|referer|content-location|link)$/i;
  const JWT_RE = /^eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*$/;
  const hasEmail = (s) => NRX().hasEmail(s);
  const PII_PARAM = /^(e-?mail|mail|email_?address|phone|tel|telefon|mobile|first_?name|last_?name|full_?name|imie|nazwisko|surname|address|adres|pesel)$/i;
  const WR_TYPES = { main_frame: 'document', sub_frame: 'document', stylesheet: 'stylesheet', script: 'script', image: 'image', font: 'font', xmlhttprequest: 'xhr', media: 'media', websocket: 'websocket', ping: 'ping', csp_report: 'other', object: 'other', other: 'other' };
  const RES_TO_INIT = { document: 'navigation', stylesheet: 'css', script: 'script', image: 'img', font: 'font', xhr: 'xmlhttprequest', fetch: 'fetch', media: 'video', ping: 'beacon', websocket: 'other', eventsource: 'fetch', manifest: 'link', texttrack: 'track', other: 'other' };

  const own = (o, k) => o !== null && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : typeof v === 'number' && Number.isFinite(v) ? String(v).slice(0, n) : '');
  const num = (v, d = -1) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  // Liczby z importu w rozsądnych granicach: rozmiar ≤ 10 GB, czas ≤ 1 h; poniżej −1 = nieznane (−1).
  const size = (v, d = -1) => Math.min(1e10, Math.max(-1, num(v, d)));
  const ms = (v, d = -1) => Math.min(3.6e6, Math.max(-1, num(v, d)));
  const noHash = (u) => String(u || '').replace(/#.*$/, '');
  const round = (v) => (v < 0 ? -1 : Math.round(v * 1000) / 1000);
  const iso = (ms) => new Date(Math.round(ms)).toISOString();
  const hostOf = (u) => {
    try {
      return new URL(u).hostname.toLowerCase();
    } catch {
      return '';
    }
  };

  function queryString(url) {
    try {
      return [...new URL(url).searchParams].slice(0, 100).map(([name, value]) => ({ name, value }));
    } catch {
      return [];
    }
  }

  // Nagłówki jako lista {name, value} (wejście: lista webRequest albo obiekt).
  function headerList(h) {
    if (!h) return [];
    if (Array.isArray(h)) return h.filter((x) => x && typeof x.name === 'string').map((x) => ({ name: x.name, value: String(x.value === undefined ? '' : x.value) }));
    return Object.entries(h).map(([name, value]) => ({ name, value: String(value) }));
  }
  const headerValue = (list, name) => {
    const x = (list || []).find((y) => y.name.toLowerCase() === name);
    return x ? x.value : null;
  };

  function statusParts(line, status) {
    const m = /^(HTTP\/[\d.]+)\s+\d{3}\s*(.*)$/i.exec(String(line || ''));
    return { httpVersion: m ? m[1].toUpperCase() : '', statusText: m ? m[2].slice(0, 100) : '' };
  }

  // Fazy z wpisu Resource Timing (ms) → timings HAR; −1 = nieznane.
  function rtTimings(e) {
    const t = { blocked: -1, dns: -1, connect: -1, ssl: -1, send: 0, wait: 0, receive: 0 };
    const dur = Math.max(0, num(e.duration, 0));
    if (num(e.requestStart, 0) > 0 && num(e.responseStart, 0) > 0) {
      const start = num(e.startTime, 0);
      const dns = Math.max(0, num(e.domainLookupEnd, 0) - num(e.domainLookupStart, 0));
      const connect = Math.max(0, num(e.connectEnd, 0) - num(e.connectStart, 0));
      t.dns = round(dns);
      t.connect = round(connect);
      t.blocked = round(Math.max(0, num(e.requestStart, 0) - start - dns - connect));
      t.wait = round(Math.max(0, num(e.responseStart, 0) - num(e.requestStart, 0)));
      t.receive = round(Math.max(0, num(e.responseEnd, 0) - num(e.responseStart, 0)));
    } else t.receive = round(dur); // bez Timing-Allow-Origin znamy tylko całość
    return t;
  }

  // Rozmiary z Resource Timing; zasób innej domeny bez TAO = nieznany (−1), nie 0.
  function rtSizes(e) {
    const transfer = num(e.transferSize, 0);
    const encoded = num(e.encodedBodySize, 0);
    const decoded = num(e.decodedBodySize, 0);
    const known = transfer > 0 || encoded > 0 || decoded > 0;
    const cached = e.deliveryType === 'cache' || (transfer === 0 && encoded > 0);
    return { known, cached, transfer: known ? transfer : -1, bodySize: known ? (cached ? 0 : encoded) : -1, size: known ? decoded || encoded : -1, compression: known && decoded > encoded ? decoded - encoded : 0 };
  }

  function rtType(e) {
    const P = IonSEO.Perf;
    const t = P ? P.typeOf(e) : 'other';
    return { document: 'document', script: 'script', css: 'stylesheet', img: 'image', font: 'font', fetch: e.initiatorType === 'fetch' ? 'fetch' : 'xhr', media: 'media' }[t] || 'other';
  }

  // Resource Timing → pola własne wpisu: blokowanie renderowania (Chrome) i typ inicjatora (link, css, script, img…).
  const BLOCKING_VALUES = /^(blocking|non-blocking|in_body_parser_blocking)$/;
  function rtExtras(rt, e) {
    if (typeof rt.renderBlockingStatus === 'string' && BLOCKING_VALUES.test(rt.renderBlockingStatus)) e._renderBlocking = rt.renderBlockingStatus;
    if (typeof rt.initiatorType === 'string' && /^[a-z-]{1,30}$/.test(rt.initiatorType)) e._ionInitiatorType = rt.initiatorType;
  }

  // Opis elementu LCP: tylko znane, krótkie pola (adres http/https).
  function cleanLcp(x) {
    if (!x || typeof x !== 'object') return null;
    const url = str(x.url, LIMITS.maxUrl);
    return { url: /^https?:\/\//i.test(url) ? url : '', tag: str(x.tag, 20).toLowerCase(), loading: str(x.loading, 20).toLowerCase(), fetchPriority: str(x.fetchPriority, 20).toLowerCase(), size: Math.max(0, num(x.size, 0)) };
  }

  /*
   * build({url, title, res, records, wr, version, comment, limitedComment}) → HAR (wewnętrzny, przed redakcją).
   *  res     — wynik RES_SCAN (timeOrigin, nav, resources, paints),
   *  records — rekordy hooka (czasy względem timeOrigin, nagłówki już zredagowane w hooku),
   *  wr      — wpisy webRequest (background/harCapture.js) albo null → „HAR z ograniczeniami”.
   */
  function build(input) {
    input = input || {};
    const res = input.res || {};
    const records = (input.records || []).filter((r) => r && typeof r.url === 'string');
    const wr = Array.isArray(input.wr) && input.wr.length ? input.wr : null;
    const T0 = num(res.timeOrigin, 0) > 0 ? res.timeOrigin : num(input.startedAt, Date.now());
    const pageId = 'page_1';
    const entries = [];
    const used = new Set();
    // Hook: kolejka rekordów per adres (ten sam adres może być pobrany kilka razy).
    const hookBy = new Map();
    for (const r of records) {
      const k = noHash(r.finalUrl || r.url);
      if (!hookBy.has(k)) hookBy.set(k, []);
      hookBy.get(k).push(r);
    }
    const takeHook = (url, method) => {
      const list = hookBy.get(noHash(url));
      if (!list) return null;
      const i = list.findIndex((r) => !used.has(r) && (!method || !r.method || r.method === method));
      if (i < 0) return null;
      used.add(list[i]);
      return list[i];
    };
    // Resource Timing: kolejka per adres (rozmiary dla wpisów webRequest).
    const rtBy = new Map();
    for (const e of res.resources || []) {
      const k = noHash(e.name);
      if (!rtBy.has(k)) rtBy.set(k, []);
      rtBy.get(k).push(e);
    }
    const takeRt = (url) => {
      const list = rtBy.get(noHash(url));
      return list && list.length ? list.shift() : null;
    };
    const hookContent = (h, entry) => {
      if (!h) return;
      entry.response.content.mimeType = entry.response.content.mimeType || h.contentType || '';
      if (typeof h.body === 'string') {
        entry.response.content.text = h.body;
        if (entry.response.content.size < 0) entry.response.content.size = typeof h.size === 'number' ? h.size : h.body.length;
      }
      if (h.gql && h.gql.op) entry._graphqlOperation = h.gql.op;
    };
    const blank = (url, method) => ({
      pageref: pageId,
      startedDateTime: iso(T0),
      time: 0,
      request: { method: method || 'GET', url, httpVersion: '', cookies: [], headers: [], queryString: queryString(url), headersSize: -1, bodySize: method && method !== 'GET' && method !== 'HEAD' ? -1 : 0 },
      response: { status: 0, statusText: '', httpVersion: '', cookies: [], headers: [], content: { size: -1, mimeType: '' }, redirectURL: '', headersSize: -1, bodySize: -1 },
      cache: {},
      timings: { blocked: -1, dns: -1, connect: -1, ssl: -1, send: 0, wait: 0, receive: 0 },
    });

    if (wr) {
      // Pełny HAR: lista żądań z webRequest (także przekierowania i zasoby bez hooka).
      const sorted = wr.slice().sort((a, b) => num(a.start, 0) - num(b.start, 0));
      for (const w of sorted) {
        const e = blank(w.url, w.method);
        const start = num(w.start, T0);
        e.startedDateTime = iso(start);
        e.request.headers = headerList(w.requestHeaders);
        e.response.status = num(w.status, 0);
        Object.assign(e.response, statusParts(w.statusLine, w.status));
        e.response.headers = headerList(w.responseHeaders);
        e.response.redirectURL = w.redirectUrl || headerValue(e.response.headers, 'location') || '';
        e.response.content.mimeType = (headerValue(e.response.headers, 'content-type') || '').slice(0, 200);
        e.request.httpVersion = e.response.httpVersion;
        const send = num(w.sendAt, -1);
        const fb = num(w.firstByteAt, -1);
        const end = num(w.end, start);
        e.timings.blocked = send >= start ? round(send - start) : -1;
        e.timings.wait = fb >= 0 && send >= 0 && fb >= send ? round(fb - send) : 0;
        e.timings.receive = fb >= 0 && end >= fb ? round(end - fb) : round(Math.max(0, end - start));
        e.time = round(Math.max(0, end - start));
        e._resourceType = WR_TYPES[w.type] || 'other';
        if (w.ip) e.serverIPAddress = String(w.ip).slice(0, 64);
        if (w.fromCache) e._fromCache = 'disk';
        if (w.error) e._error = String(w.error).slice(0, 100);
        e._ionSource = 'webRequest';
        if (!e.response.redirectURL && !w.error) {
          const rt = w.type === 'main_frame' ? null : takeRt(w.url);
          if (rt) {
            rtExtras(rt, e);
            const s = rtSizes(rt);
            if (s.known) {
              e.response.content.size = s.size;
              e.response.bodySize = s.bodySize;
              e._transferSize = s.transfer;
              if (s.compression) e.response.content.compression = s.compression;
            }
          } else if (w.type === 'main_frame' && res.nav) {
            const s = rtSizes(res.nav);
            if (s.known) {
              e.response.content.size = s.size;
              e.response.bodySize = s.bodySize;
              e._transferSize = s.transfer;
            }
          }
          if (w.type === 'xmlhttprequest') hookContent(takeHook(w.url, w.method), e);
        }
        if (e.response.content.size < 0) e.response.content.size = 0;
        entries.push(e);
      }
    } else {
      // HAR z ograniczeniami: dokument + Resource Timing + rekordy hooka.
      const pushRt = (rt, type) => {
        const url = rt.name;
        const h = type === 'xhr' || type === 'fetch' ? takeHook(url) : null;
        const e = blank(url, h ? h.method : 'GET');
        e.startedDateTime = iso(T0 + num(rt.startTime, 0));
        e.time = round(Math.max(0, num(rt.duration, 0)));
        e.timings = rtTimings(Object.assign({ startTime: 0 }, rt));
        const s = rtSizes(rt);
        e.response.content.size = s.size;
        e.response.bodySize = s.bodySize;
        if (s.known) e._transferSize = s.transfer;
        if (s.compression) e.response.content.compression = s.compression;
        if (s.cached) e._fromCache = 'disk';
        e.response.status = num(rt.responseStatus, 0) > 0 ? rt.responseStatus : 0;
        e._resourceType = type;
        e._ionSource = 'resource-timing';
        if (type !== 'document') rtExtras(rt, e);
        if (rt.nextHopProtocol) e.response.httpVersion = e.request.httpVersion = String(rt.nextHopProtocol).toUpperCase().slice(0, 20);
        if (h) {
          e.request.headers = headerList(h.headers);
          if (h.status) e.response.status = h.status;
          e._ionSource = 'hook+resource-timing';
          hookContent(h, e);
        }
        if (e.response.content.size < 0) e.response.content.size = 0;
        entries.push(e);
      };
      if (res.nav) pushRt(Object.assign({}, res.nav, { name: res.nav.name || input.url, startTime: 0 }), 'document');
      for (const rt of res.resources || []) if (/^https?:/i.test(rt.name || '')) pushRt(rt, rtType(rt));
      // Rekordy hooka bez wpisu Resource Timing (WebSocket, EventSource, żądania po buforze RT).
      for (const r of records) {
        if (used.has(r)) continue;
        const e = blank(r.url, r.method === 'WS' ? 'GET' : r.method);
        const st = num(r.start, 0);
        e.startedDateTime = iso(T0 + st);
        const end = num(r.end, num(r.headersAt, st));
        e.time = round(Math.max(0, end - st));
        e.timings.wait = r.headersAt ? round(Math.max(0, r.headersAt - st)) : 0;
        e.timings.receive = r.headersAt && end >= r.headersAt ? round(end - r.headersAt) : 0;
        e.request.headers = headerList(r.headers);
        e.response.status = num(r.status, 0);
        e._resourceType = r.kind === 'ws' ? 'websocket' : r.kind === 'sse' ? 'eventsource' : r.kind === 'xhr' ? 'xhr' : 'fetch';
        e._ionSource = 'hook';
        hookContent(r, e);
        if (e.response.content.size < 0) e.response.content.size = 0;
        if (r.error) e._error = String(r.error).slice(0, 100);
        entries.push(e);
      }
    }
    entries.sort((a, b) => Date.parse(a.startedDateTime) - Date.parse(b.startedDateTime));
    const nav = res.nav || {};
    const page = { startedDateTime: iso(T0), id: pageId, title: String(input.title || input.url || '').slice(0, 300), pageTimings: { onContentLoad: num(nav.domContentLoadedEventEnd, 0) > 0 ? round(nav.domContentLoadedEventEnd) : -1, onLoad: num(nav.loadEventEnd, 0) > 0 ? round(nav.loadEventEnd) : -1 } };
    // Ścieżka do LCP (pola własne „_”, dozwolone w HAR 1.2): FCP i LCP z RES_SCAN, zasób i element LCP (bez treści).
    const pt = res.paints || {};
    if (num(pt.fcp, 0) > 0) page.pageTimings._fcp = round(pt.fcp);
    if (num(pt.lcp, 0) > 0) {
      page.pageTimings._lcp = round(pt.lcp);
      page._lcp = cleanLcp({ url: pt.lcpUrl, tag: pt.lcpEl && pt.lcpEl.tag, loading: pt.lcpEl && pt.lcpEl.loading, fetchPriority: pt.lcpEl && pt.lcpEl.fetchPriority, size: pt.lcpEl && pt.lcpEl.size });
    }
    const limited = !wr;
    return {
      log: {
        version: '1.2',
        creator: { name: 'Ion SEO', version: String(input.version || '') },
        pages: [page],
        entries,
        comment: limited ? String(input.limitedComment || 'HAR with limitations') : String(input.comment || ''),
        _ionSeo: { limited, sources: [...new Set(entries.map((e) => e._ionSource))], url: noHash(input.url || ''), capturedAt: new Date().toISOString(), redacted: false },
      },
    };
  }

  // ---------- F-HAR-02: redakcja ----------

  // Adres: sekrety (NetRecords.redactUrl) + wartości z e-mailem / JWT + parametry danych osobowych.
  function redactUrl(url, stat) {
    const NR = IonSEO.NetRecords;
    let out = NR ? NR.redactUrl(url) : String(url || '');
    let x;
    try {
      x = new URL(out);
    } catch {
      return out;
    }
    let changed = out !== url;
    for (const k of [...x.searchParams.keys()]) {
      const v = x.searchParams.get(k);
      if (v === REDACTED) continue;
      if (PII_PARAM.test(k) || hasEmail(v) || JWT_RE.test(v)) {
        x.searchParams.set(k, REDACTED);
        changed = true;
      }
    }
    if (hasEmail(decodeURIComponentSafe(x.pathname))) {
      x.pathname = x.pathname.replace(/[^/]*(@|%40)[^/]*/g, 'redacted');
      changed = true;
    }
    if (changed && stat) stat.urls++;
    return changed ? x.href.replace(/%5Bredacted%5D/g, REDACTED) : out;
  }
  function decodeURIComponentSafe(s) {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  }

  /*
   * redact(har, {on}) → {har (nowa kopia), report:{headers:{name: n}, atCapture:{name: n},
   *   urls, bodies, bodyBytes, cookies, postData}}. on=false: kopia bez zmian (z raportem,
   *   co BY zniknęło). Wartości oznaczone już w hooku/SW jako „[redacted]” zostają (nie da się ich odtworzyć).
   */
  function redact(har, opts) {
    const on = !opts || opts.on !== false;
    const report = { headers: {}, atCapture: {}, urls: 0, bodies: 0, bodyBytes: 0, cookies: 0, postData: 0 };
    const src = (har && har.log) || { entries: [] };
    const entries = [];
    const bump = (map, name) => (map[name] = (map[name] || 0) + 1);
    for (const e of src.entries || []) {
      const c = JSON.parse(JSON.stringify(e));
      const stat = { urls: 0 };
      const doHeaders = (list) =>
        (list || []).map((hd) => {
          const name = hd.name.toLowerCase();
          if (hd.value === REDACTED) {
            bump(report.atCapture, name);
            return hd;
          }
          // WK-01: po nazwie ALBO po wartości (Bearer/Basic/Digest, JWT, e-mail) — niezależnie od nazwy nagłówka.
          if (NRX().isSensitiveHeader(name, hd.value) || (!URL_HEADERS.test(name) && hasEmail(hd.value))) {
            bump(report.headers, name);
            return on ? { name: hd.name, value: REDACTED } : hd;
          }
          if (URL_HEADERS.test(name)) {
            const v = redactUrl(hd.value, stat);
            return on ? { name: hd.name, value: v } : hd;
          }
          return hd;
        });
      if (c._initiator && c._initiator.url) {
        const iu = redactUrl(c._initiator.url, stat);
        if (on) c._initiator.url = iu;
      }
      c.request.headers = doHeaders(c.request.headers);
      c.response.headers = doHeaders(c.response.headers);
      const u = redactUrl(c.request.url, stat);
      const r = c.response.redirectURL ? redactUrl(c.response.redirectURL, stat) : '';
      report.urls += stat.urls;
      if (on) {
        c.request.url = u;
        c.request.queryString = queryString(u);
        c.response.redirectURL = r;
      }
      const ck = (c.request.cookies || []).length + (c.response.cookies || []).length;
      if (ck) report.cookies += ck;
      if (c.request.postData) report.postData++;
      if (typeof c.response.content.text === 'string') {
        report.bodies++;
        report.bodyBytes += c.response.content.text.length;
      }
      if (on) {
        c.request.cookies = [];
        c.response.cookies = [];
        if (c.request.postData) {
          delete c.request.postData;
          c.request.bodySize = -1;
        }
        if (typeof c.response.content.text === 'string') {
          delete c.response.content.text;
          delete c.response.content.encoding;
          c.response.content.comment = 'removed by Ion SEO redaction';
        }
      }
      entries.push(c);
    }
    // WK-01: tytuł strony bywa surowym adresem (strona bez <title>) — przez redactUrl.
    const pages = JSON.parse(JSON.stringify(src.pages || []));
    if (on) for (const pg of pages) if (pg && typeof pg.title === 'string' && /^https?:\/\//i.test(pg.title.trim())) pg.title = redactUrl(pg.title.trim());
    if (on) for (const pg of pages) if (pg && pg._lcp && pg._lcp.url) pg._lcp.url = redactUrl(pg._lcp.url);
    const out = { log: Object.assign({}, src, { entries, pages, _ionSeo: Object.assign({}, src._ionSeo || {}, { redacted: on }) }) };
    if (on && out.log._ionSeo.url) out.log._ionSeo.url = redactUrl(out.log._ionSeo.url);
    return { har: out, report };
  }

  const preview = (har) => redact(har, { on: true }).report;

  // ---------- F-HAR-03: import ----------

  // Głębokość zagnieżdżenia JSON liczona na tekście (przed parse, bez rekurencji).
  function jsonDepth(text, limit) {
    let depth = 0;
    let max = 0;
    let inStr = false;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (inStr) {
        if (c === 92) i++; // \
        else if (c === 34) inStr = false;
        continue;
      }
      if (c === 34) inStr = true;
      else if (c === 123 || c === 91) {
        depth++;
        if (depth > max) max = depth;
        if (max > limit) return max;
      } else if (c === 125 || c === 93) depth--;
    }
    return max;
  }

  function cleanHeaders(list, warn) {
    if (!Array.isArray(list)) return [];
    if (list.length > LIMITS.maxHeaders) warn.headers++;
    const out = [];
    for (const h of list.slice(0, LIMITS.maxHeaders)) {
      if (!h || typeof h !== 'object') continue;
      warn.totalHeaders++;
      const name = str(own(h, 'name') ? h.name : '', LIMITS.maxName);
      if (!name) continue;
      out.push({ name, value: str(own(h, 'value') ? h.value : '', LIMITS.maxValue) });
    }
    return out;
  }

  // Ciasteczka z importu: atrybuty BEZ wartości (prywatność — tylko długość).
  function cleanCookies(list) {
    if (!Array.isArray(list)) return [];
    return list.slice(0, LIMITS.maxCookies).filter((c) => c && typeof c === 'object' && typeof c.name === 'string').map((c) => ({
      name: str(c.name, LIMITS.maxName),
      valueLength: typeof c.value === 'string' ? c.value.length : 0,
      path: str(c.path, 500),
      domain: str(c.domain, 300),
      expires: str(c.expires, 60),
      httpOnly: c.httpOnly === true,
      secure: c.secure === true,
      sameSite: str(c.sameSite, 20),
    }));
  }

  // _initiator z DevTools: {type, url, lineNumber} albo {type:'script', stack:{callFrames:[{url}]}} — tylko typ i adres http/https.
  function cleanInitiator(x) {
    if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
    const type = str(own(x, 'type') ? x.type : '', 20);
    let url = str(own(x, 'url') ? x.url : '', LIMITS.maxUrl);
    if (!url && own(x, 'stack') && x.stack && typeof x.stack === 'object' && Array.isArray(x.stack.callFrames)) {
      const f = x.stack.callFrames.find((c) => c && typeof c === 'object' && typeof c.url === 'string' && c.url);
      if (f) url = str(f.url, LIMITS.maxUrl);
    }
    if (url && !/^https?:\/\//i.test(url)) url = '';
    if (!type && !url) return null;
    const out = { type: /^[a-z-]*$/i.test(type) ? type : 'other' };
    if (url) out.url = url;
    return out;
  }

  /*
   * parse(text, {bytes, name}) → {ok, har, warnings:[{key, params}], error?, errorParams?}
   * Wynik ma strukturę jak build() (te same funkcje analizy), log._ionSeo.imported = true.
   */
  function parse(text, opts) {
    opts = opts || {};
    const fail = (error, params) => ({ ok: false, error, errorParams: params || [], warnings: [] });
    const bytes = typeof opts.bytes === 'number' ? opts.bytes : String(text || '').length;
    if (bytes > LIMITS.maxBytes) return fail('harErrTooBig', [Math.round(LIMITS.maxBytes / 1048576)]);
    if (typeof text !== 'string' || !text.trim()) return fail('harErrEmpty');
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // BOM z edytorów Windows
    const depth = jsonDepth(text, LIMITS.maxDepth);
    if (depth > LIMITS.maxDepth) return fail('harErrDepth', [LIMITS.maxDepth]);
    let raw;
    try {
      raw = JSON.parse(text);
    } catch {
      return fail('harErrJson');
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !own(raw, 'log') || !raw.log || typeof raw.log !== 'object') return fail('harErrNoLog');
    const L = raw.log;
    if (!own(L, 'entries') || !Array.isArray(L.entries)) return fail('harErrNoEntries');
    const warnings = [];
    const version = str(own(L, 'version') ? L.version : '', 10);
    if (version !== '1.2' && version !== '1.1') warnings.push({ key: 'harWarnVersion', params: [version || '—'] });
    const warn = { headers: 0, skipped: 0, bodies: 0, totalHeaders: 0 };
    const pages = [];
    for (const p of (Array.isArray(L.pages) ? L.pages : []).slice(0, LIMITS.maxPages)) {
      if (!p || typeof p !== 'object') continue;
      const id = str(p.id, 100);
      const st = Date.parse(str(p.startedDateTime, 40));
      if (!id) continue;
      const pt = p.pageTimings && typeof p.pageTimings === 'object' ? p.pageTimings : {};
      const page = { startedDateTime: Number.isFinite(st) ? new Date(st).toISOString() : '', id, title: str(p.title, 300), pageTimings: { onContentLoad: num(pt.onContentLoad), onLoad: num(pt.onLoad) } };
      // Pola własne Ion SEO (nagranie zapisane wcześniej): FCP, LCP i element LCP.
      if (ms(pt._fcp) > 0) page.pageTimings._fcp = ms(pt._fcp);
      if (ms(pt._lcp) > 0) page.pageTimings._lcp = ms(pt._lcp);
      if (own(p, '_lcp')) {
        const l = cleanLcp(p._lcp);
        if (l) page._lcp = l;
      }
      pages.push(page);
    }
    if (Array.isArray(L.pages) && L.pages.length > LIMITS.maxPages) warnings.push({ key: 'harWarnPages', params: [LIMITS.maxPages] });
    const entries = [];
    if (L.entries.length > LIMITS.maxEntries) warnings.push({ key: 'harWarnEntries', params: [LIMITS.maxEntries, L.entries.length] });
    for (const e of L.entries.slice(0, LIMITS.maxEntries)) {
      if (!e || typeof e !== 'object' || !e.request || typeof e.request !== 'object' || !e.response || typeof e.response !== 'object') {
        warn.skipped++;
        continue;
      }
      const rq = e.request;
      const rs = e.response;
      const url = str(rq.url, LIMITS.maxUrl);
      const st = Date.parse(str(e.startedDateTime, 40));
      let parsedOk = false;
      try {
        parsedOk = /^(https?|wss?):$/.test(new URL(url).protocol);
      } catch {
        parsedOk = false;
      }
      if (!parsedOk || !Number.isFinite(st) || warn.totalHeaders > LIMITS.maxTotalHeaders) {
        warn.skipped++;
        continue;
      }
      const content = rs.content && typeof rs.content === 'object' ? rs.content : {};
      if (typeof content.text === 'string' && content.text.length) warn.bodies++;
      const tm = e.timings && typeof e.timings === 'object' ? e.timings : {};
      const out = {
        pageref: str(e.pageref, 100),
        startedDateTime: new Date(st).toISOString(),
        time: Math.max(0, ms(e.time, 0)),
        request: { method: str(rq.method, 12).toUpperCase() || 'GET', url, httpVersion: str(rq.httpVersion, 20), cookies: cleanCookies(rq.cookies), headers: cleanHeaders(rq.headers, warn), queryString: [], headersSize: num(rq.headersSize), bodySize: num(rq.bodySize) },
        response: { status: Math.max(0, Math.min(999, Math.round(num(rs.status, 0)))), statusText: str(rs.statusText, 100), httpVersion: str(rs.httpVersion, 20), cookies: cleanCookies(rs.cookies), headers: cleanHeaders(rs.headers, warn), content: { size: size(content.size, 0), mimeType: str(content.mimeType, 200) }, redirectURL: str(rs.redirectURL, LIMITS.maxUrl), headersSize: size(rs.headersSize), bodySize: size(rs.bodySize) },
        cache: {},
        timings: { blocked: ms(tm.blocked), dns: ms(tm.dns), connect: ms(tm.connect), ssl: ms(tm.ssl), send: Math.max(0, ms(tm.send, 0)), wait: Math.max(0, ms(tm.wait, 0)), receive: Math.max(0, ms(tm.receive, 0)) },
      };
      if (num(content.compression, 0) > 0) out.response.content.compression = content.compression;
      out.request.queryString = queryString(url);
      if (typeof e._resourceType === 'string') out._resourceType = str(e._resourceType, 30).toLowerCase();
      if (typeof e._transferSize === 'number' && e._transferSize >= 0) out._transferSize = size(e._transferSize, 0);
      if (typeof e._fromCache === 'string') out._fromCache = str(e._fromCache, 20);
      if (typeof e.serverIPAddress === 'string') out.serverIPAddress = str(e.serverIPAddress, 64);
      if (typeof e._error === 'string') out._error = str(e._error, 100);
      if (typeof e._renderBlocking === 'string' && BLOCKING_VALUES.test(e._renderBlocking)) out._renderBlocking = e._renderBlocking;
      if (typeof e._priority === 'string' && /^[A-Za-z]{1,20}$/.test(e._priority)) out._priority = e._priority;
      if (typeof e._ionInitiatorType === 'string' && /^[a-z-]{1,30}$/.test(e._ionInitiatorType)) out._ionInitiatorType = e._ionInitiatorType;
      const ini = cleanInitiator(e._initiator);
      if (ini) out._initiator = ini;
      entries.push(out);
    }
    if (warn.skipped) warnings.push({ key: 'harWarnSkipped', params: [warn.skipped] });
    if (warn.headers) warnings.push({ key: 'harWarnHeaders', params: [LIMITS.maxHeaders] });
    if (warn.bodies) warnings.push({ key: 'harWarnBodies', params: [warn.bodies] });
    if (!entries.length) return Object.assign(fail('harErrNoValidEntries'), { warnings });
    entries.sort((a, b) => Date.parse(a.startedDateTime) - Date.parse(b.startedDateTime));
    const creator = L.creator && typeof L.creator === 'object' ? { name: str(L.creator.name, 100), version: str(L.creator.version, 40) } : { name: '', version: '' };
    return { ok: true, warnings, har: { log: { version: version || '1.2', creator, pages, entries, comment: str(L.comment, 500), _ionSeo: { imported: true, name: str(opts.name, 200), limited: false, url: '' } } } };
  }

  // ---------- analiza (Zasoby, wodospad, cache, ciasteczka) ----------

  function resourceType(e) {
    if (e._resourceType) return e._resourceType;
    const m = String(e.response.content.mimeType || '').toLowerCase();
    if (/html/.test(m)) return 'document';
    if (/css/.test(m)) return 'stylesheet';
    if (/javascript|ecmascript/.test(m)) return 'script';
    if (/^image\//.test(m)) return 'image';
    if (/font|woff/.test(m)) return 'font';
    if (/json|xml/.test(m)) return 'xhr';
    if (/^(video|audio)\//.test(m)) return 'media';
    return 'other';
  }

  // Obiekt bez prototypu: nazwy nagłówków z pliku („constructor”, „__proto__”) nie kolidują z Object.prototype.
  function headersObj(list) {
    const out = Object.create(null);
    for (const h of list || []) {
      const k = h.name.toLowerCase();
      out[k] = out[k] !== undefined ? `${out[k]}, ${h.value}` : h.value;
    }
    return out;
  }

  // Strony HAR (pageref) z liczbą wpisów — do wyboru w UI.
  function pagesOf(har) {
    const L = har.log;
    const counts = new Map();
    for (const e of L.entries) counts.set(e.pageref || '', (counts.get(e.pageref || '') || 0) + 1);
    const out = (L.pages || []).filter((p) => counts.has(p.id)).map((p) => ({ id: p.id, title: p.title, entries: counts.get(p.id) }));
    if (counts.has('')) out.push({ id: '', title: '', entries: counts.get('') });
    return out;
  }

  function entriesOf(har, pageref) {
    const list = har.log.entries;
    if (pageref === undefined || pageref === null) {
      const pages = pagesOf(har);
      if (pages.length) pageref = pages[0].id;
    }
    return list.filter((e) => (e.pageref || '') === (pageref || ''));
  }

  // Wpis HAR → wpis „jak Resource Timing” (ms względem startu strony).
  function toRt(e, t0) {
    const start = Date.parse(e.startedDateTime) - t0;
    const t = e.timings;
    const pre = [t.blocked, t.dns, t.connect].filter((x) => x > 0).reduce((a, b) => a + b, 0);
    const known = t.wait > 0 || t.receive > 0;
    const requestStart = known ? start + pre + Math.max(0, t.send) : 0;
    const responseStart = known ? requestStart + Math.max(0, t.wait) : 0;
    const fromCache = !!e._fromCache || e.response.status === 304;
    const bodySize = e.response.bodySize >= 0 ? e.response.bodySize : -1;
    const size = e.response.content.size >= 0 ? e.response.content.size : 0;
    const transfer = typeof e._transferSize === 'number' ? e._transferSize : bodySize >= 0 ? bodySize + Math.max(0, e.response.headersSize) : 0;
    const type = resourceType(e);
    return {
      name: e.request.url,
      initiatorType: RES_TO_INIT[type] || 'other',
      transferSize: e._fromCache ? 0 : Math.max(0, transfer),
      encodedBodySize: bodySize > 0 ? bodySize : e._fromCache ? Math.max(0, size - (e.response.content.compression || 0)) : 0,
      decodedBodySize: size,
      startTime: Math.max(0, start),
      duration: Math.max(0, e.time),
      domainLookupStart: known && t.dns >= 0 ? start + Math.max(0, t.blocked) : 0,
      domainLookupEnd: known && t.dns >= 0 ? start + Math.max(0, t.blocked) + t.dns : 0,
      connectStart: known && t.connect >= 0 ? start + Math.max(0, t.blocked) + Math.max(0, t.dns) : 0,
      connectEnd: known && t.connect >= 0 ? start + Math.max(0, t.blocked) + Math.max(0, t.dns) + t.connect : 0,
      requestStart,
      responseStart,
      responseEnd: known ? responseStart + Math.max(0, t.receive) : 0,
      deliveryType: fromCache && e._fromCache ? 'cache' : null,
      responseStatus: e.response.status,
      renderBlockingStatus: e._renderBlocking || null,
      // v1.8.0: pola dla ścieżki do LCP i wodospadu w HAR (IonSEO.LoadPath); Resources.analyze ich nie używa.
      priority: e._priority || '',
      initiator: e._initiator ? { type: e._initiator.type || '', url: e._initiator.url || '' } : e._ionInitiatorType ? { type: e._ionInitiatorType, url: '', rt: true } : null,
      cacheControl: headerValue(e.response.headers, 'cache-control') || '',
      fromCacheKind: e._fromCache || '',
    };
  }

  /*
   * toAnalysis(har, pageref) → { url, scan (Resources.analyze), cache (CacheAudit.analyze),
   *   cookies (Cookies.analyze: source 'api', bez wartości), entries }
   */
  function toAnalysis(har, pageref) {
    const list = entriesOf(har, pageref).filter((e) => /^https?:/i.test(e.request.url));
    const doc = list.find((e) => resourceType(e) === 'document' && e.response.status >= 200 && e.response.status < 300) || list.find((e) => resourceType(e) === 'document') || list[0] || null;
    const page = (har.log.pages || []).find((p) => p.id === (pageref || (doc && doc.pageref))) || null;
    const t0 = page && page.startedDateTime ? Date.parse(page.startedDateTime) : list.length ? Date.parse(list[0].startedDateTime) : 0;
    const url = doc ? doc.request.url : '';
    const nav = doc ? Object.assign(toRt(doc, t0), { startTime: 0, initiatorType: 'navigation', loadEventEnd: page ? page.pageTimings.onLoad : -1, domContentLoadedEventEnd: page ? page.pageTimings.onContentLoad : -1 }) : null;
    const resources = list.filter((e) => e !== doc && !e.response.redirectURL && !(e.response.status >= 300 && e.response.status < 400)).map((e) => toRt(e, t0));
    const headers = {};
    for (const e of list) if (e.response.headers.length) headers[e.request.url] = { status: e.response.status, headers: headersObj(e.response.headers) };
    // Ciasteczka: response.cookies + nagłówki Set-Cookie (atrybuty, bez wartości).
    const jar = new Map();
    for (const e of list) {
      const host = hostOf(e.request.url);
      const sets = (e.response.cookies || []).map((c) => Object.assign({ host }, c));
      for (const h of e.response.headers) if (h.name.toLowerCase() === 'set-cookie') for (const line of String(h.value).split(/\n/)) sets.push(Object.assign({ host }, parseSetCookie(line)));
      for (const c of sets) {
        if (!c || !c.name) continue;
        const domain = c.domain ? (c.domain.startsWith('.') ? c.domain : '.' + c.domain) : host;
        const exp = c.maxAge !== undefined ? Date.parse(e.startedDateTime) / 1000 + c.maxAge : c.expires ? Date.parse(c.expires) / 1000 : NaN;
        const ss = String(c.sameSite || '').toLowerCase();
        jar.set(JSON.stringify([domain, c.path || '/', c.name]), { name: c.name, value: '', domain, hostOnly: !c.domain, path: c.path || '/', secure: !!c.secure, httpOnly: !!c.httpOnly, sameSite: ss === 'none' ? 'no_restriction' : ss === 'lax' ? 'lax' : ss === 'strict' ? 'strict' : 'unspecified', session: !Number.isFinite(exp), expirationDate: Number.isFinite(exp) ? exp : undefined });
      }
    }
    const pt = page ? page.pageTimings || {} : {};
    const paint = { fcp: pt._fcp > 0 ? pt._fcp : null, lcp: pt._lcp > 0 ? pt._lcp : null, lcpUrl: page && page._lcp ? page._lcp.url : '', lcpEl: page && page._lcp ? page._lcp : null };
    const redirects = list.filter((e) => e.response.status >= 300 && e.response.status < 400 && e.response.redirectURL && doc && Date.parse(e.startedDateTime) <= Date.parse(doc.startedDateTime)).length;
    return { url, title: page ? page.title : '', paint, redirects, scan: { url, nav, resources, elements: [], dom: {} }, cache: { url, nav, resources, headers }, cookies: { source: 'api', url, cookies: [...jar.values()], urls: list.map((e) => e.request.url) }, entries: list };
  }

  function parseSetCookie(line) {
    const parts = String(line || '').split(';');
    const first = parts.shift() || '';
    const i = first.indexOf('=');
    if (i <= 0) return null;
    const out = { name: first.slice(0, i).trim().slice(0, LIMITS.maxName) };
    for (const p of parts) {
      const [k, ...rest] = p.split('=');
      const key = k.trim().toLowerCase();
      const v = rest.join('=').trim();
      if (key === 'domain') out.domain = v.slice(0, 300);
      else if (key === 'path') out.path = v.slice(0, 500);
      else if (key === 'expires') out.expires = v.slice(0, 60);
      else if (key === 'max-age' && /^-?\d+$/.test(v)) out.maxAge = Number(v);
      else if (key === 'secure') out.secure = true;
      else if (key === 'httponly') out.httpOnly = true;
      else if (key === 'samesite') out.sameSite = v.slice(0, 20);
    }
    return out;
  }

  // ---------- podsumowanie i F-HAR-04: porównanie ----------

  function summarize(har, pageref) {
    const A = toAnalysis(har, pageref);
    const TP = IonSEO.ThirdParty;
    const pageHost = hostOf(A.url);
    const byType = {};
    const domains = new Set();
    const third = new Set();
    let transfer = 0;
    let decoded = 0;
    let errors = 0;
    let fromCache = 0;
    let redirects = 0;
    const urls = new Map();
    const cache = new Map();
    for (const e of A.entries) {
      const type = resourceType(e);
      byType[type] = (byType[type] || 0) + 1;
      const h = hostOf(e.request.url);
      if (h) {
        domains.add(h);
        if (TP ? !TP.isFirstParty(h, pageHost) : h !== pageHost) third.add(h);
      }
      transfer += typeof e._transferSize === 'number' ? e._transferSize : Math.max(0, e.response.bodySize);
      decoded += Math.max(0, e.response.content.size);
      if (e.response.status >= 400 || (e.response.status === 0 && e._error)) errors++;
      if (e._fromCache || e.response.status === 304) fromCache++;
      if (e.response.status >= 300 && e.response.status < 400 && e.response.redirectURL) redirects++;
      const k = noHash(e.request.url);
      urls.set(k, (urls.get(k) || 0) + 1);
      const cc = headerValue(e.response.headers, 'cache-control');
      if (cc !== null && !cache.has(k)) cache.set(k, cc);
    }
    return { url: A.url, title: A.title, requests: A.entries.length, transfer, decoded, domains: [...domains].sort(), third: [...third].sort(), byType, errors, fromCache, redirects, urls, cache, limited: !!(har.log._ionSeo && har.log._ionSeo.limited) };
  }

  function compare(harA, harB, pageA, pageB) {
    const a = summarize(harA, pageA);
    const b = summarize(harB, pageB);
    const delta = (x, y) => ({ a: x, b: y, diff: y - x, pct: x > 0 ? Math.round(((y - x) / x) * 1000) / 10 : null });
    const minus = (x, y) => x.filter((v) => !y.includes(v));
    const keysA = [...a.urls.keys()];
    const keysB = [...b.urls.keys()];
    const added = keysB.filter((k) => !a.urls.has(k));
    const removed = keysA.filter((k) => !b.urls.has(k));
    const types = [...new Set(Object.keys(a.byType).concat(Object.keys(b.byType)))].sort().map((t) => ({ type: t, a: a.byType[t] || 0, b: b.byType[t] || 0 }));
    const cacheChanges = [];
    for (const [k, cc] of a.cache) if (b.cache.has(k) && b.cache.get(k) !== cc && cacheChanges.length < 200) cacheChanges.push({ url: k, a: cc, b: b.cache.get(k) });
    for (const k of keysB) if (a.urls.has(k) && !a.cache.has(k) && b.cache.has(k) && cacheChanges.length < 200) cacheChanges.push({ url: k, a: '', b: b.cache.get(k) });
    return {
      a: { url: a.url, title: a.title, limited: a.limited },
      b: { url: b.url, title: b.title, limited: b.limited },
      metrics: { requests: delta(a.requests, b.requests), transfer: delta(a.transfer, b.transfer), decoded: delta(a.decoded, b.decoded), domains: delta(a.domains.length, b.domains.length), third: delta(a.third.length, b.third.length), errors: delta(a.errors, b.errors), fromCache: delta(a.fromCache, b.fromCache), redirects: delta(a.redirects, b.redirects) },
      domainsAdded: minus(b.domains, a.domains),
      domainsRemoved: minus(a.domains, b.domains),
      thirdAdded: minus(b.third, a.third),
      thirdRemoved: minus(a.third, b.third),
      urlsAdded: added.length,
      urlsRemoved: removed.length,
      sampleAdded: added.slice(0, 50),
      sampleRemoved: removed.slice(0, 50),
      types,
      cacheChanges,
    };
  }

  // Wiersze tabeli wpisów (podgląd i eksport CSV); adresy przez redactUrl.
  function rows(har, pageref) {
    return entriesOf(har, pageref).map((e, i) => ({
      n: i + 1,
      method: e.request.method,
      url: redactUrl(e.request.url),
      status: e.response.status || '',
      type: resourceType(e),
      mime: e.response.content.mimeType,
      size: e.response.content.size >= 0 ? e.response.content.size : '',
      transfer: typeof e._transferSize === 'number' ? e._transferSize : e.response.bodySize >= 0 ? e.response.bodySize : '',
      time: Math.round(e.time),
      cacheControl: headerValue(e.response.headers, 'cache-control') || '',
      fromCache: e._fromCache ? e._fromCache : '',
      headers: e.request.headers.length + e.response.headers.length,
      source: e._ionSource || (har.log._ionSeo && har.log._ionSeo.imported ? 'import' : ''),
    }));
  }

  IonSEO.Har = { LIMITS, REDACTED, build, redact, preview, redactUrl, parse, jsonDepth, pagesOf, entriesOf, toAnalysis, summarize, compare, rows, resourceType, headerList, parseSetCookie };
})(typeof window !== 'undefined' ? window : self);
