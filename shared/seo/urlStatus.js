/*
 * Ion SEO — statusy adresów jako czysta logika (v0.4.0):
 *  - F-LNK-02: cele linków ze strony (unikalne adresy, kategorie statusu,
 *    podsumowanie, lista zepsutych do podświetlenia),
 *  - PPM „Sprawdź ten link / obraz” (F-UI-04): opis jednej odpowiedzi,
 *  - F-HTTP-05: wiersz listy URL z surowego HTML (status, finalny URL,
 *    X-Robots-Tag, canonical, meta robots, title, H1, werdykt).
 *
 * Same żądania wykonuje popup/modules/fetcher.js (HEAD, przy błędzie GET;
 * ta sama domena przez content script, inne po zgodzie — jedno okno).
 * Pośrednich hopów przekierowań fetch nie pokazuje (01 §6.11): mamy tylko
 * „było przekierowanie” i adres końcowy; pełny łańcuch to tryb ADV (v0.6).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const MAX_TARGETS = 500;
  const CATEGORIES = ['ok', 'redirect', 'client-error', 'server-error', 'network', 'blocked'];

  function noHash(url) {
    return String(url || '').replace(/#.*$/, '');
  }

  // HEAD nie zawsze działa: 405/501 (metoda niedozwolona), część serwerów
  // daje 403/404 tylko dla HEAD, a niektóre zrywają połączenie. Każdy
  // wynik ≥ 400 albo błąd sieci potwierdzamy GET-em (z krótkim limitem).
  function needsGetFallback(res) {
    if (!res || res.error === 'needs-permission' || res.error === 'bad-url' || res.error === 'cross-origin') return false;
    if (res.ok === false) return true;
    return typeof res.status === 'number' && res.status >= 400;
  }

  function category(res) {
    if (!res) return 'network';
    if (res.error === 'needs-permission') return 'blocked';
    if (res.ok === false || !res.status) return 'network';
    if (res.status >= 500) return 'server-error';
    if (res.status >= 400) return 'client-error';
    if (res.redirected || (res.status >= 300 && res.status < 400)) return 'redirect';
    return 'ok';
  }

  /*
   * describe(res) → { url, status, finalUrl, redirected, category, method,
   *   contentType, contentLength, xRobots, ms, error, origin }
   */
  function describe(res, url) {
    const r = res || {};
    const h = r.headers || {};
    const len = parseInt(h['content-length'], 10);
    return {
      url: r.url || url || '',
      status: typeof r.status === 'number' ? r.status : null,
      finalUrl: r.finalUrl || null,
      redirected: !!r.redirected && noHash(r.finalUrl) !== noHash(r.url || url),
      category: category(r),
      method: r.method || null,
      contentType: h['content-type'] ? String(h['content-type']).split(';')[0].trim() : null,
      contentLength: Number.isFinite(len) ? len : null,
      xRobots: h['x-robots-tag'] || null,
      ms: typeof r.ms === 'number' ? r.ms : null,
      error: r.ok === false ? r.error || 'network' : null,
      origin: r.origin || null,
    };
  }

  /*
   * targets(links, {scope:'internal'|'all', max}) — unikalne adresy http(s)
   * celów linków (bez #fragmentu) z id wystąpień na stronie.
   * → { list:[{url, internal, ids, count}], skipped (ponad limit) }
   */
  function targets(links, opts = {}) {
    const max = opts.max || MAX_TARGETS;
    const map = new Map();
    for (const l of links || []) {
      if (l.kind !== 'internal' && l.kind !== 'external') continue;
      if (opts.scope !== 'all' && l.kind !== 'internal') continue;
      const url = noHash(l.abs);
      if (!/^https?:\/\//i.test(url)) continue;
      let t = map.get(url);
      if (!t) {
        t = { url, internal: l.kind === 'internal', ids: [], count: 0 };
        map.set(url, t);
      }
      t.count++;
      if (l.id) t.ids.push(l.id);
    }
    const all = [...map.values()];
    return { list: all.slice(0, max), skipped: Math.max(0, all.length - max), total: all.length };
  }

  function finding(id, severity, msgKey, params, elementIds) {
    const f = { id, severity, msgKey, params: params || [] };
    if (elementIds && elementIds.length) f.elementIds = elementIds;
    return f;
  }

  /*
   * summarize(rows) — rows: [{target, result:describe()}] → { counts,
   *   brokenIds, redirectIds, blockedOrigins, findings }
   */
  function summarize(rows) {
    const counts = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
    const brokenIds = [];
    const redirectIds = [];
    const blocked = new Set();
    let brokenTargets = 0;
    for (const { target, result } of rows || []) {
      counts[result.category]++;
      if (result.category === 'client-error' || result.category === 'server-error' || result.category === 'network') {
        brokenTargets++;
        brokenIds.push(...target.ids);
      }
      if (result.category === 'redirect') redirectIds.push(...target.ids);
      if (result.category === 'blocked' && result.origin) blocked.add(result.origin);
    }
    const findings = [];
    if (brokenTargets) findings.push(finding('links-broken', 'error', 'findLinksBroken', [brokenTargets, brokenIds.length], brokenIds));
    if (counts.redirect) findings.push(finding('links-redirect', 'warning', 'findLinksRedirect', [counts.redirect], redirectIds));
    if (blocked.size) findings.push(finding('links-blocked', 'info', 'findLinksBlocked', [counts.blocked, blocked.size]));
    return { counts, brokenIds, redirectIds, blockedOrigins: [...blocked], findings, checked: (rows || []).length };
  }

  const NOINDEX = (d) => d.includes('noindex') || d.includes('none');

  // X-Robots-Tag ogólny albo dla Googlebota.
  function headerNoindex(xRobotsGroups) {
    return (xRobotsGroups || []).some((g) => (!g.ua || /^googlebot$/i.test(g.ua)) && NOINDEX(g.directives));
  }

  /*
   * pageRow(res, url, DOMParserCtor) — F-HTTP-05: wiersz listy URL.
   * res = wynik HttpRead.fetchResource (GET, kind 'page') albo błąd.
   * Werdykt (uproszczony, bez robots.txt): error | not-found (≥ 400) |
   * redirect | noindex | canonicalised | non-html | indexable.
   */
  function pageRow(res, url, DOMParserCtor) {
    const d = describe(res, url);
    const row = Object.assign(d, { title: '', titleChars: 0, description: '', h1: [], metaRobots: '', canonical: '', canonicalStatus: 'missing', hreflang: 0, words: null, verdict: 'error', reasons: [] });
    if (!res || res.ok === false) {
      row.reasons.push(res && res.error === 'needs-permission' ? 'needs-permission' : 'fetch-failed');
      row.verdict = res && res.error === 'needs-permission' ? 'blocked' : 'error';
      return row;
    }
    const base = res.finalUrl || url;
    const headers = IonSEO.HttpHeaders.analyze(res.headers || {}, base);
    const html = /html/i.test(d.contentType || 'text/html');
    if (html && res.text) {
      const raw = IonSEO.RawDoc.parse(res.text, base, DOMParserCtor);
      row.title = raw.title;
      row.titleChars = IonSEO.TextStats.normalizeSpace(raw.title).length;
      row.description = raw.description;
      row.h1 = raw.h1;
      row.metaRobots = raw.robots.map((r) => `${r.name}: ${r.content}`).join(' · ');
      row.hreflang = raw.hreflang.length;
      row.words = raw.words;
      const c = raw.canonical[0] || headers.canonical[0];
      if (c) {
        row.canonical = c.abs;
        row.canonicalStatus = IonSEO.Meta.sameUrl(c.abs, base) ? 'self' : 'other';
      }
      if (raw.robots.some((r) => (r.name === 'robots' || r.name === 'googlebot') && NOINDEX(r.directives))) row.reasons.push('noindex-meta');
    }
    if (headerNoindex(headers.xRobots)) row.reasons.push('noindex-header');
    if (d.status >= 400) row.reasons.push('status');
    if (d.redirected) row.reasons.push('redirect');
    if (row.canonicalStatus === 'other') row.reasons.push('canonical-other');
    if (!html) row.reasons.push('non-html');
    row.verdict = d.status >= 400 ? 'not-found' : d.redirected ? 'redirect' : row.reasons.some((r) => r.startsWith('noindex')) ? 'noindex' : row.canonicalStatus === 'other' ? 'canonicalised' : !html ? 'non-html' : 'indexable';
    return row;
  }

  IonSEO.UrlStatus = { MAX_TARGETS, CATEGORIES, noHash, needsGetFallback, category, describe, targets, summarize, headerNoindex, pageRow };
})(typeof window !== 'undefined' ? window : self);
