/*
 * Ion SEO — werdykt indeksowalności (F-OVR-02) i dyrektywy robots per bot
 * (F-IDX-03). Czysta logika na wynikach innych modułów:
 *  - meta robots z wyrenderowanego DOM (shared/seo/meta.js),
 *  - meta robots z surowego HTML (shared/seo/rawDoc.js),
 *  - X-Robots-Tag (shared/seo/httpHeaders.js),
 *  - status dokumentu: PerformanceNavigationTiming.responseStatus nawigacji
 *    (Chrome 109+) albo status re-fetcha,
 *  - robots.txt (shared/seo/robotsTxt.js), canonical (shared/seo/canonical.js).
 * Bez danych HTTP (przed „Sprawdź HTTP i robots.txt”) werdykt jest
 * częściowy (`partial: true`) — liczony tylko z DOM.
 *
 * Wiele dyrektyw łączymy jak Google: wygrywa najbardziej restrykcyjna.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const PREVIEW_ORDER = { none: 0, standard: 1, large: 2 };
  const SOFT404_RE = /(^|[^\p{L}\p{N}])(404|not found|page not found|nie znaleziono|nie odnaleziono|strona nie istnieje|nie ma takiej strony|brak strony)([^\p{L}\p{N}]|$)/iu;

  function reason(code, severity, msgKey, params, blocking) {
    return { id: code, code, severity, msgKey, params: params || [], blocking: !!blocking };
  }

  // Lista dyrektyw → najbardziej restrykcyjne wartości.
  function summarize(list) {
    const d = { noindex: false, nofollow: false, noarchive: false, nosnippet: false, noimageindex: false, notranslate: false, indexifembedded: false, maxSnippet: null, maxImagePreview: null, maxVideoPreview: null, unavailableAfter: null };
    for (const raw of list || []) {
      const x = String(raw).trim().toLowerCase();
      const [name, ...rest] = x.split(':');
      const value = rest.join(':').trim();
      if (x === 'noindex' || x === 'none') d.noindex = true;
      if (x === 'nofollow' || x === 'none') d.nofollow = true;
      if (x === 'noarchive' || x === 'nocache') d.noarchive = true;
      if (x === 'nosnippet') d.nosnippet = true;
      if (x === 'noimageindex') d.noimageindex = true;
      if (x === 'notranslate') d.notranslate = true;
      if (x === 'indexifembedded') d.indexifembedded = true;
      if (name === 'max-snippet' && /^-?\d+$/.test(value)) {
        const n = parseInt(value, 10);
        // -1 = bez limitu; 0 = jak nosnippet. Najmniejsza nieujemna wygrywa.
        if (d.maxSnippet === null || (n >= 0 && (d.maxSnippet < 0 || n < d.maxSnippet))) d.maxSnippet = n;
      }
      if (name === 'max-video-preview' && /^-?\d+$/.test(value)) {
        const n = parseInt(value, 10);
        if (d.maxVideoPreview === null || (n >= 0 && (d.maxVideoPreview < 0 || n < d.maxVideoPreview))) d.maxVideoPreview = n;
      }
      if (name === 'max-image-preview' && value in PREVIEW_ORDER) {
        if (d.maxImagePreview === null || PREVIEW_ORDER[value] < PREVIEW_ORDER[d.maxImagePreview]) d.maxImagePreview = value;
      }
      if (name === 'unavailable_after' && value) {
        const t = Date.parse(value);
        if (!Number.isNaN(t) && (d.unavailableAfter === null || t < d.unavailableAfter)) d.unavailableAfter = t;
      }
    }
    return d;
  }

  // Źródła dyrektyw (tabela w zakładce Indeksacja).
  function sources(meta, http) {
    const out = [];
    for (const r of meta.robots) out.push({ source: 'dom', name: r.name, content: r.content, directives: r.directives });
    if (http && http.raw) for (const r of http.raw.robots) out.push({ source: 'raw', name: r.name, content: r.content, directives: r.directives });
    if (http && http.headers) for (const g of http.headers.xRobots) out.push({ source: 'header', name: g.ua || '*', content: g.directives.join(', '), directives: g.directives });
    return out;
  }

  function applicable(src, bot) {
    if (src.source === 'header') return src.name === '*' || bot.meta.includes(src.name);
    return src.name === 'robots' || bot.meta.includes(src.name);
  }

  // v1.6.2 (WL-16): „możliwy soft 404” tylko na krótkiej stronie (< 250 słów) i przy wyraźnym sygnale: fraza błędu NA POCZĄTKU title / H1,
  // albo „404” obok słowa „błąd / error / not found / nie znaleziono”, albo „404” w krótkim (≤ 4 słowa) title / H1.
  // („Peugeot 404 — historia modelu”, „Nie znaleziono lepszej ceny?” na zwykłej stronie nie są alarmem.)
  const SOFT_LEAD_RE = /^[^\p{L}\p{N}]*(page not found|not found|nie znaleziono|nie odnaleziono|strona nie istnieje|nie ma takiej strony|brak strony)(?![\p{L}\p{N}])/iu;
  const SOFT_404_RE = /(^|[^\p{L}\p{N}])404([^\p{L}\p{N}]|$)/u;
  const SOFT_ERR_RE = /(błąd|blad|error|not found|nie znaleziono)/i;
  function softSignal(s) {
    const text = String(s || '').trim();
    if (!text) return false;
    if (SOFT_LEAD_RE.test(text)) return true;
    if (!SOFT_404_RE.test(text)) return false;
    return SOFT_ERR_RE.test(text) || text.split(/\s+/).length <= 4;
  }
  function softTitle(scan, meta) {
    if (!((scan.words || 0) < 250)) return null;
    const h1 = (scan.headings || []).find((h) => h.level === 1);
    return [meta.title.text, h1 ? h1.text : ''].find((s) => softSignal(s)) || null;
  }

  function evaluateBot(bot, ctx) {
    const { scan, meta, http, canonical, now, srcs } = ctx;
    const reasons = [];
    const pick = (source) => summarize(srcs.filter((s) => s.source === source && applicable(s, bot)).flatMap((s) => s.directives));
    const dom = pick('dom');
    const raw = http && http.raw ? pick('raw') : null;
    const header = http && http.headers ? pick('header') : null;
    const doc = http && http.doc;

    let status = null;
    if (doc) {
      const navStatus = doc.nav && doc.nav.responseStatus;
      status = navStatus || (doc.ok ? doc.status : null);
      if (!doc.ok) reasons.push(reason('idx-fetch-failed', 'info', 'idxFetchFailed', [doc.message || doc.error || '']));
      if (status >= 400) reasons.push(reason('idx-status', 'error', 'idxStatus', [status], true));
      if (navStatus && doc.ok && navStatus !== doc.status) reasons.push(reason('idx-status-mismatch', 'warning', 'idxStatusMismatch', [navStatus, doc.status]));
      if (doc.ok && doc.redirected) reasons.push(reason('idx-redirect', 'error', 'idxRedirect', [doc.finalUrl], true));
    } else {
      // v1.4.1 (F-01, D-153): bez „Sprawdź HTTP” — status nawigacji z pageScan
      // (Navigation Timing, bez sieci). Nieznany = null, nigdy „200”.
      const navStatus = scan && scan.nav && scan.nav.responseStatus;
      if (navStatus) {
        status = navStatus;
        if (status >= 400) reasons.push(reason('idx-status', 'error', 'idxStatus', [status], true));
      }
    }
    if (header && header.noindex) reasons.push(reason('idx-noindex-header', 'error', 'idxNoindexHeader', [], true));
    if (dom.noindex && raw && !raw.noindex) reasons.push(reason('idx-noindex-js', 'error', 'idxNoindexJs', [], true));
    else if (dom.noindex) reasons.push(reason('idx-noindex-meta', 'error', 'idxNoindexMeta', [], true));
    if (raw && raw.noindex && !dom.noindex) reasons.push(reason('idx-noindex-raw', 'error', 'idxNoindexRaw', [], true));
    const all = summarize([].concat(...srcs.filter((s) => applicable(s, bot)).map((s) => s.directives)));
    if (all.unavailableAfter !== null && all.unavailableAfter < now) reasons.push(reason('idx-unavailable-after', 'error', 'idxUnavailableAfter', [new Date(all.unavailableAfter).toISOString().slice(0, 10)], true));

    let robots = { allowed: null, reason: 'not-fetched', rule: null };
    if (http && http.robots) {
      robots = IonSEO.RobotsTxt.evaluate(http.robots, scan.url, bot.tokens);
      if (robots.reason === 'unknown') reasons.push(reason('idx-robots-unknown', 'info', 'idxRobotsUnknown'));
      if (robots.allowed === false) {
        if (robots.reason === 'unreachable') reasons.push(reason('idx-robots-unreachable', 'error', 'idxRobotsUnreachable', [], true));
        else reasons.push(reason('idx-robots-blocked', 'error', 'idxRobotsBlocked', [robots.rule ? robots.rule.path : '', robots.rule ? robots.rule.line : ''], true));
        if (all.noindex) reasons.push(reason('idx-noindex-unseen', 'warning', 'idxNoindexUnseen'));
      }
    }
    if (canonical && canonical.status === 'other') reasons.push(reason('idx-canonicalised', 'warning', 'idxCanonicalised', [canonical.effective], true));
    const soft = softTitle(scan, meta);
    // „przy statusie 200” tylko, gdy status jest ZNANY; nieznany → osobny tekst.
    if (soft && status === 200) reasons.push(reason('idx-soft-404', 'warning', 'idxSoft404', [soft]));
    else if (soft && status === null) reasons.push(reason('idx-soft-404', 'warning', 'idxSoft404Unknown', [soft]));
    // Inne dyrektywy w surowym HTML niż po renderowaniu (JS zmienia meta robots).
    if (raw && JSON.stringify(raw) !== JSON.stringify(dom) && !reasons.some((r) => r.code === 'idx-noindex-js' || r.code === 'idx-noindex-raw')) {
      reasons.push(reason('idx-raw-dom-diff', 'warning', 'idxRawDomDiff'));
    }

    const blocking = reasons.filter((r) => r.blocking);
    const onlyRobots = blocking.length > 0 && blocking.every((r) => r.code === 'idx-robots-blocked' || r.code === 'idx-robots-unreachable');
    return {
      bot,
      verdict: !blocking.length ? 'indexable' : onlyRobots ? 'blocked' : 'not-indexable',
      status,
      reasons,
      directives: all,
      dom,
      raw,
      header,
      robots,
    };
  }

  /*
   * evaluate({ scan, meta, http, canonical, now }) → { partial, bots:[…], sources, nosnippet, findings }
   * http = { doc, raw, headers, robots } albo null.
   */
  function evaluate({ scan, meta, http, canonical, now }) {
    const srcs = sources(meta, http);
    const ctx = { scan, meta, http, canonical, now: now || Date.now(), srcs };
    const bots = IonSEO.Bots.searchBots().map((bot) => evaluateBot(bot, ctx));
    const partial = !http || !http.doc || !http.doc.ok || !http.robots || http.robots.state === 'not-fetched' || http.robots.state === 'unknown';
    // Lista problemów (Przegląd): powody dla Googlebota bez duplikatów z
    // meta.js (noindex w meta, canonical na inny adres).
    const google = bots.find((b) => b.bot.id === 'googlebot');
    const findings = google ? google.reasons.filter((r) => r.code !== 'idx-noindex-meta' && r.code !== 'idx-canonicalised').map((r) => ({ id: r.id, severity: r.severity, msgKey: r.msgKey, params: r.params })) : [];
    return { partial, bots, sources: srcs, nosnippet: scan.nosnippet || 0, findings };
  }

  IonSEO.Indexability = { summarize, sources, evaluate, SOFT404_RE };
})(typeof window !== 'undefined' ? window : self);
