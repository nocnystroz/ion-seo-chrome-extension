/*
 * Ion SEO — reguły audytu on-page (F-OVR-05, v0.5.0): ~50 reguł ogólnych +
 * reguły profili (sklep, blog, firma lokalna). Każda reguła ma kategorię,
 * wagę (1–3), klucz nazwy w shared/strings.js i funkcję check(ctx) →
 * { status: pass | warn | fail | na, detail:[msgKey, …params], ids:[…] }.
 *
 * Zasada: reguła NIGDY sama nie uruchamia żądań. Gdy brakuje danych (HTTP i
 * robots.txt, SSR vs CSR, statusy linków, pomiar wydajności), zwraca „na” z
 * podpowiedzią, co kliknąć — i nie liczy się do wyniku (shared/seo/audit.js).
 * Progi z Ustawień (F-CFG-01): ctx.th. Wersja zestawu: VERSION (R10).
 *
 * ctx = { a (P.buildAnalysis), http, ssr, perf, links (statusy linków),
 *         th (progi), profile, resources, cache, cookies (v1.1.0: wyniki
 *         zakładek Zasoby / Cache / Ciasteczka — bez nich „brak danych”) }
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const VERSION = '2026-12-20';
  const CATEGORIES = ['meta', 'indexing', 'content', 'links', 'images', 'schema', 'social', 'render', 'perf', 'resources', 'cache', 'privacy', 'a11y', 'profile'];

  const pass = (detail, ids) => ({ status: 'pass', detail: detail || null, ids: ids || [] });
  const warn = (detail, ids) => ({ status: 'warn', detail: detail || null, ids: ids || [] });
  const fail = (detail, ids) => ({ status: 'fail', detail: detail || null, ids: ids || [] });
  const na = (key) => ({ status: 'na', detail: [key || 'adNa'], ids: [] });
  // v1.6.2 (WL-06): wynik wstępny — pass / warn z niepełnych danych (bez „Sprawdź HTTP”) zmieni się po dociągnięciu danych,
  // więc nie trafia do migawki przed / po (fail jest pewny i zostaje). Znacznik `partial` czyta Audit.compactResults.
  const prelim = (out, isPrelim) => (isPrelim && (out.status === 'pass' || out.status === 'warn') ? Object.assign(out, { partial: true }) : out);

  const ids = (list) => (list || []).map((x) => x.id).filter(Boolean);
  const shortType = (t) => String(t || '').replace(/^https?:\/\/(www\.)?schema\.org\//i, '');
  const hasType = (a, names) => a.schema.types.some((x) => names.includes(shortType(x.type)));
  const richNodes = (a, names) => ((a.rich && a.rich.nodes) || []).filter((n) => n.types.some((t) => names.includes(t)) || (n.family && names.includes(n.family)));
  const filled = (v) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length);
  const og = (a, key) => (a.social.og.find((x) => x.key === `og:${key}`) || {}).value;
  const tw = (a, key) => (a.social.twitter.find((x) => x.key === `twitter:${key}`) || {}).value;
  const cwv = (name) => (ctx) => {
    if (!ctx.perf) return na('adNeedPerf');
    const m = ctx.perf.metrics[name];
    if (!m) return na(name === 'INP' ? 'adNeedInteraction' : 'adNeedPerf');
    const v = IonSEO.Perf ? IonSEO.Perf.format(name, m.value) : String(m.value);
    const lcpIds = name === 'LCP' && ctx.perf.lcpId ? [ctx.perf.lcpId] : [];
    return m.rating === 'good' ? pass(['adValue', v], lcpIds) : m.rating === 'poor' ? fail(['adValue', v], lcpIds) : warn(['adValue', v], lcpIds);
  };
  // v1.1.0: reguły z wyników zakładek Zasoby / Cache / Ciasteczka (F-RES-03/04, F-CCH-03, F-CKI-03).
  const budget = (key) => ({ resources }) => {
    if (!resources) return na('adNeedResources');
    const b = resources.budgets.find((x) => x.key === key);
    // v1.6.2 (WL-13): budżety wagi z > 10% żądań o nieznanym rozmiarze (brak Timing-Allow-Origin) = „brak pełnych danych”, nie „OK”.
    if (b.atLeast && !b.over && b.unknown > 0.1 * Math.max(1, resources.totals.requests)) return { status: 'na', detail: ['adBudgetUnknown', b.unknown, resources.totals.requests], ids: [] };
    const detail = b.atLeast ? ['adBudgetAtLeast', b.value, b.limit, b.unknown] : ['adBudget', b.value, b.limit];
    return b.over ? warn(detail) : pass(detail);
  };
  const resIssue = (name, failOver) => ({ resources }) => {
    if (!resources) return na('adNeedResources');
    const list = resources.issues[name];
    const els = ids(list.map((x) => ({ id: x.elementId || (x.elementIds || [])[0] })));
    if (!list.length) return pass();
    return list.length > failOver ? fail(['adCount', list.length], els) : warn(['adCount', list.length], els);
  };
  const ruleHits = (part, idsList) => (part ? part.findings.filter((f) => idsList.includes(f.id)) : []);
  const cacheRule = (idsList) => ({ cache }) => {
    if (!cache) return na('adNeedCache');
    if (!cache.checked) return na('adNeedCacheHeaders');
    const hits = ruleHits(cache, idsList);
    const n = hits.reduce((s, f) => s + (f.params[1] || 0), 0);
    return n ? warn(['adCount', n]) : pass();
  };
  const cookieRule = (idsList, severe, apiOnly) => ({ cookies }) => {
    if (!cookies) return na('adNeedCookies');
    if (apiOnly && cookies.source !== 'api') return na('adNeedCookiesApi');
    const hits = ruleHits(cookies, idsList);
    if (!hits.length) return pass();
    const names = hits.map((f) => f.params[2] || f.params[0]).filter(Boolean).join(', ');
    return severe ? fail(['adValue', names]) : warn(['adValue', names]);
  };

  const a11yCheck = (id) => (ctx) => {
    const c = ctx.a.a11y && ctx.a.a11y.checks ? ctx.a.a11y.checks.find((x) => x.id === id) : null;
    if (!c) return na('adNeedAnalysis');
    return { status: c.status, detail: [c.msgKey, ...c.params], ids: c.ids };
  };

  const RULES = [
    // ---------- meta ----------
    { id: 'title-present', cat: 'meta', weight: 3, titleKey: 'arTitlePresent', check: ({ a }) => (a.meta.title.text ? pass(['adValue', a.meta.title.text]) : fail()) },
    {
      id: 'title-length', cat: 'meta', weight: 2, titleKey: 'arTitleLength', params: (th) => [th.titleMin, th.titleMax],
      check: ({ a, th }) => {
        const n = a.meta.title.chars;
        if (!a.meta.title.text) return na('adNoTitle');
        return n >= th.titleMin && n <= th.titleMax ? pass(['adChars', n]) : warn(['adChars', n]);
      },
    },
    { id: 'title-px', cat: 'meta', weight: 1, titleKey: 'arTitlePx', params: (th) => [th.titleMaxPx], check: ({ a }) => (!a.meta.title.text ? na('adNoTitle') : a.meta.title.tooLongPx ? warn(['adPx', a.meta.title.px]) : pass(['adPx', a.meta.title.px])) },
    { id: 'title-single', cat: 'meta', weight: 1, titleKey: 'arTitleSingle', check: ({ a }) => (a.meta.title.count > 1 ? warn(['adCount', a.meta.title.count]) : pass()) },
    { id: 'desc-present', cat: 'meta', weight: 2, titleKey: 'arDescPresent', check: ({ a }) => (a.meta.description.text ? pass() : warn()) },
    {
      id: 'desc-length', cat: 'meta', weight: 1, titleKey: 'arDescLength', params: (th) => [th.descMin, th.descMax],
      check: ({ a, th }) => {
        const n = a.meta.description.chars;
        if (!a.meta.description.text) return na('adNoDescription');
        return n >= th.descMin && n <= th.descMax && !a.meta.description.tooLongPx ? pass(['adChars', n]) : warn(['adCharsPx', n, a.meta.description.px]);
      },
    },
    { id: 'desc-single', cat: 'meta', weight: 1, titleKey: 'arDescSingle', check: ({ a }) => (a.meta.description.count > 1 ? warn(['adCount', a.meta.description.count]) : pass()) },
    { id: 'viewport', cat: 'meta', weight: 2, titleKey: 'arViewport', check: ({ a }) => (a.meta.viewport ? pass(['adValue', a.meta.viewport]) : fail()) },
    { id: 'charset', cat: 'meta', weight: 1, titleKey: 'arCharset', check: ({ a }) => (a.meta.charset ? pass(['adValue', a.meta.charset]) : warn()) },
    { id: 'lang', cat: 'meta', weight: 1, titleKey: 'arLang', check: ({ a }) => (a.meta.lang ? pass(['adValue', a.meta.lang]) : warn()) },

    // ---------- indeksacja ----------
    {
      id: 'noindex', cat: 'indexing', weight: 3, titleKey: 'arNoindex',
      check: ({ a, http }) => {
        const header = http && http.headers && IonSEO.UrlStatus && IonSEO.UrlStatus.headerNoindex(http.headers.xRobots);
        if (a.meta.noindex) return fail(['adNoindexMeta']);
        if (header) return fail(['adNoindexHeader']);
        // v1.6.1 (WL-05): jedno źródło prawdy — powód z Indexability (noindex w surowym HTML usunięty przez JS, unavailable_after).
        const g = a.indexing && a.indexing.bots && a.indexing.bots.find((b) => b.bot.id === 'googlebot');
        const blocker = g && g.reasons.find((r) => r.blocking && (r.code.startsWith('idx-noindex-') || r.code === 'idx-unavailable-after'));
        if (blocker) return fail([blocker.code === 'idx-unavailable-after' ? 'adUnavailableAfter' : 'adNoindexRaw']);
        return http ? pass() : prelim(pass(['adPartialHttp']), true);
      },
    },
    { id: 'canonical-present', cat: 'indexing', weight: 2, titleKey: 'arCanonicalPresent', check: ({ a }) => (a.meta.canonical.status === 'missing' ? warn() : pass(['adValue', a.meta.canonical.href])) },
    {
      id: 'canonical-valid', cat: 'indexing', weight: 2, titleKey: 'arCanonicalValid',
      check: ({ a, http }) => {
        const c = a.meta.canonical;
        if (c.status === 'missing') return na('adNoCanonical');
        const f = a.meta.findings.map((x) => x.id);
        const early = !http || !http.doc; // WL-06: bez surowego HTML i nagłówków wynik jest wstępny
        if (f.includes('canonical-multiple') || f.includes('canonical-in-body')) return fail(['adCanonicalBroken']);
        if (c.status === 'other') return prelim(warn(['adCanonicalOther', c.href]), early);
        if (f.includes('canonical-relative') || f.includes('canonical-scheme') || a.canonical.findings.some((x) => x.severity === 'error' || x.severity === 'warning')) return prelim(warn(['adCanonicalConflict']), early);
        return prelim(pass(['adCanonicalSelf']), early);
      },
    },
    {
      id: 'http-status', cat: 'indexing', weight: 3, titleKey: 'arHttpStatus',
      check: ({ a, http }) => {
        // v1.4.1 (F-01): bez „Sprawdź HTTP” — status nawigacji ze skanu (bez sieci).
        const navOnly = a && a.scan && a.scan.nav && a.scan.nav.responseStatus;
        if ((!http || !http.doc) && navOnly) return navOnly >= 400 ? fail(['adValue', navOnly]) : prelim(pass(['adValue', navOnly]), true);
        if (!http || !http.doc) return na('adNeedHttp');
        const d = http.doc;
        const status = (d.nav && d.nav.responseStatus) || (d.ok ? d.status : null);
        if (!status) return na('adNeedHttp');
        if (status >= 400) return fail(['adValue', status]);
        if (d.redirected) return warn(['adRedirected', d.finalUrl]);
        return pass(['adValue', status]);
      },
    },
    {
      id: 'robots-allowed', cat: 'indexing', weight: 3, titleKey: 'arRobotsAllowed',
      check: ({ a, http }) => {
        if (!http || !http.robots || http.robots.state === 'not-fetched') return na('adNeedHttp');
        if (http.robots.state === 'unknown') return na('adRobotsUnknown');
        const g = a.indexing.bots.find((b) => b.bot.id === 'googlebot');
        if (!g || g.robots.allowed === null) return na('adNeedHttp');
        return g.robots.allowed ? pass() : fail(g.robots.rule ? ['adRobotsRule', g.robots.rule.path, g.robots.rule.line] : null);
      },
    },
    {
      id: 'hreflang', cat: 'indexing', weight: 2, titleKey: 'arHreflang',
      check: ({ a, http }) => {
        const h = a.hreflang;
        if (!h || !h.entries.length) return na('adNoHreflang');
        const early = !http || !http.doc; // WL-06: nagłówki Link i linki zwrotne dochodzą po „Sprawdź HTTP”
        if (h.findings.some((f) => f.severity === 'error')) return fail(['adCount', h.findings.filter((f) => f.severity === 'error').length]);
        if (h.findings.some((f) => f.severity === 'warning') || !h.selfRef) return prelim(warn(h.selfRef ? null : ['adHreflangNoSelf']), early);
        return prelim(pass(['adCount', h.entries.length]), early);
      },
    },
    { id: 'url-hygiene', cat: 'indexing', weight: 1, titleKey: 'arUrlHygiene', check: ({ a }) => (a.url.findings.length ? warn(['adCount', a.url.findings.length]) : pass()) },

    // ---------- treść i nagłówki ----------
    { id: 'h1-present', cat: 'content', weight: 3, titleKey: 'arH1Present', check: ({ a }) => (a.headings.counts[1] ? pass() : fail()) },
    { id: 'h1-single', cat: 'content', weight: 1, titleKey: 'arH1Single', check: ({ a }) => (a.headings.counts[1] > 1 ? warn(['adCount', a.headings.counts[1]], ids(a.headings.headings.filter((h) => h.level === 1))) : pass()) },
    { id: 'headings-order', cat: 'content', weight: 1, titleKey: 'arHeadingsOrder', check: ({ a }) => { const s = a.headings.headings.filter((h) => h.issues.includes('skip')); return s.length ? warn(['adCount', s.length], ids(s)) : pass(); } },
    { id: 'headings-empty', cat: 'content', weight: 1, titleKey: 'arHeadingsEmpty', check: ({ a }) => { const s = a.headings.headings.filter((h) => h.issues.includes('empty')); return s.length ? warn(['adCount', s.length], ids(s)) : pass(); } },
    { id: 'words-min', cat: 'content', weight: 2, titleKey: 'arWordsMin', params: (th) => [th.minWords], check: ({ a, th }) => (a.scan.words >= th.minWords ? pass(['adWords', a.scan.words]) : warn(['adWords', a.scan.words])) },

    // ---------- linki ----------
    { id: 'links-internal', cat: 'links', weight: 2, titleKey: 'arLinksInternal', check: ({ a }) => (a.links.summary.internal ? pass(['adCount', a.links.summary.internal]) : warn()) },
    { id: 'links-crawlable', cat: 'links', weight: 2, titleKey: 'arLinksCrawlable', check: ({ a }) => { const f = a.links.findings.find((x) => x.id === 'links-uncrawlable'); return f ? warn(['adCount', a.links.summary.uncrawlable], f.elementIds) : pass(); } },
    { id: 'links-anchor-empty', cat: 'links', weight: 1, titleKey: 'arLinksAnchorEmpty', check: ({ a }) => { const f = a.links.findings.find((x) => x.id === 'links-empty-anchor'); return f ? warn(['adCount', a.links.summary.emptyAnchor], f.elementIds) : pass(); } },
    { id: 'links-generic', cat: 'links', weight: 1, titleKey: 'arLinksGeneric', check: ({ a }) => (a.links.genericIds.length > 3 ? warn(['adCount', a.links.genericIds.length], a.links.genericIds) : pass(['adCount', a.links.genericIds.length])) },
    { id: 'links-broken', cat: 'links', weight: 3, titleKey: 'arLinksBroken', check: ({ links }) => (!links ? na('adNeedLinkStatus') : links.brokenIds.length ? fail(['adCount', links.counts['client-error'] + links.counts['server-error'] + links.counts.network], links.brokenIds) : pass(['adChecked', links.checked])) },
    { id: 'links-redirects', cat: 'links', weight: 1, titleKey: 'arLinksRedirects', check: ({ links }) => (!links ? na('adNeedLinkStatus') : links.counts.redirect ? warn(['adCount', links.counts.redirect], links.redirectIds) : pass()) },
    { id: 'links-mixed-rel', cat: 'links', weight: 1, titleKey: 'arLinksMixedRel', check: ({ a }) => { const f = a.links.findings.find((x) => x.id === 'links-dup-mixed-rel'); return f ? warn(['adCount', f.params[0]], f.elementIds) : pass(); } },

    // ---------- obrazy ----------
    { id: 'img-alt', cat: 'images', weight: 2, titleKey: 'arImgAlt', check: ({ a }) => { const l = a.images.images.filter((i) => i.issues.includes('no-alt')); return !a.images.summary.total ? na('adNoImages') : l.length ? fail(['adCount', l.length], ids(l)) : pass(); } },
    { id: 'img-dims', cat: 'images', weight: 1, titleKey: 'arImgDims', check: ({ a }) => { const l = a.images.images.filter((i) => i.issues.includes('no-dims')); return !a.images.summary.total ? na('adNoImages') : l.length ? warn(['adCount', l.length], ids(l)) : pass(); } },
    { id: 'img-broken', cat: 'images', weight: 2, titleKey: 'arImgBroken', check: ({ a }) => { const l = a.images.images.filter((i) => i.issues.includes('broken')); return !a.images.summary.total ? na('adNoImages') : l.length ? fail(['adCount', l.length], ids(l)) : pass(); } },
    {
      id: 'img-weight', cat: 'images', weight: 1, titleKey: 'arImgWeight', params: (th) => [th.maxImageKb],
      check: ({ a, th }) => {
        if (!a.images.summary.total) return na('adNoImages');
        if (!a.images.summary.bytesKnown) return na('adNoBytes');
        const l = a.images.images.filter((i) => typeof i.bytes === 'number' && i.bytes > th.maxImageKb * 1024);
        return l.length ? warn(['adCount', l.length], ids(l)) : pass();
      },
    },
    { id: 'img-oversized', cat: 'images', weight: 1, titleKey: 'arImgOversized', check: ({ a }) => { const l = a.images.images.filter((i) => i.issues.includes('oversized')); return !a.images.summary.total ? na('adNoImages') : l.length ? warn(['adCount', l.length], ids(l)) : pass(); } },

    // ---------- dane strukturalne ----------
    { id: 'schema-present', cat: 'schema', weight: 1, titleKey: 'arSchemaPresent', check: ({ a }) => (a.schema.types.length ? pass(['adValue', a.schema.types.map((x) => shortType(x.type)).slice(0, 6).join(', ')]) : warn()) },
    { id: 'jsonld-valid', cat: 'schema', weight: 3, titleKey: 'arJsonldValid', check: ({ a }) => { const b = a.schema.jsonld.filter((x) => x.error); return !a.schema.jsonld.length ? na('adNoJsonld') : b.length ? fail(['adCount', b.length]) : pass(['adCount', a.schema.jsonld.length]); } },
    {
      id: 'rich-required', cat: 'schema', weight: 2, titleKey: 'arRichRequired',
      check: ({ a }) => {
        const r = a.rich;
        if (!r || !r.nodes.length) return na('adNoRichTypes');
        const errs = r.nodes.reduce((n, x) => n + x.issues.filter((i) => i.severity === 'error').length, 0);
        const warns = r.nodes.reduce((n, x) => n + x.issues.filter((i) => i.severity === 'warning').length, 0);
        return errs ? fail(['adRichErrors', errs, warns]) : warns ? warn(['adRichWarnings', warns]) : pass(['adCount', r.nodes.length]);
      },
    },

    // ---------- social ----------
    {
      id: 'og-basic', cat: 'social', weight: 1, titleKey: 'arOgBasic',
      check: ({ a }) => {
        const miss = ['title', 'description', 'image', 'url'].filter((k) => !og(a, k)).map((k) => `og:${k}`);
        return miss.length ? warn(['adMissing', miss.join(', ')]) : pass();
      },
    },
    { id: 'twitter-card', cat: 'social', weight: 1, titleKey: 'arTwitterCard', check: ({ a }) => (tw(a, 'card') ? pass(['adValue', tw(a, 'card')]) : warn()) },

    // ---------- renderowanie (SSR vs CSR) ----------
    {
      id: 'ssr-h1', cat: 'render', weight: 2, titleKey: 'arSsrH1',
      check: ({ ssr }) => (!ssr ? na('adNeedSsr') : ssr.report.reasons.includes('botRiskH1') ? fail() : ssr.report.h1.rendered.length ? pass() : na('adNoH1')),
    },
    {
      id: 'ssr-content', cat: 'render', weight: 2, titleKey: 'arSsrContent',
      check: ({ ssr }) => {
        if (!ssr) return na('adNeedSsr');
        const p = ssr.report.words.pct;
        if (p === null) return na('adNoText');
        return p >= 80 ? pass(['adPct', p]) : p >= 50 ? warn(['adPct', p]) : fail(['adPct', p]);
      },
    },
    {
      id: 'ssr-links', cat: 'render', weight: 1, titleKey: 'arSsrLinks',
      check: ({ ssr }) => {
        if (!ssr) return na('adNeedSsr');
        const p = ssr.report.links.pct;
        if (p === null) return na('adNoLinks');
        return p >= 80 ? pass(['adPct', p]) : p >= 50 ? warn(['adPct', p]) : fail(['adPct', p]);
      },
    },
    { id: 'ssr-meta', cat: 'render', weight: 2, titleKey: 'arSsrMeta', check: ({ ssr }) => (!ssr ? na('adNeedSsr') : ['botRiskTitle', 'botRiskCanonical', 'botRiskRobots'].some((r) => ssr.report.reasons.includes(r)) ? fail() : pass()) },

    // ---------- wydajność (ta sesja) ----------
    { id: 'cwv-lcp', cat: 'perf', weight: 2, titleKey: 'arCwvLcp', check: cwv('LCP') },
    { id: 'cwv-cls', cat: 'perf', weight: 2, titleKey: 'arCwvCls', check: cwv('CLS') },
    { id: 'cwv-inp', cat: 'perf', weight: 1, titleKey: 'arCwvInp', check: cwv('INP') },

    // ---------- zasoby (F-RES-03/04, v1.1.0) ----------
    { id: 'res-budget-requests', cat: 'resources', weight: 1, titleKey: 'arResBudgetRequests', params: (th) => [th.resMaxRequests], check: budget('resMaxRequests') },
    { id: 'res-budget-weight', cat: 'resources', weight: 2, titleKey: 'arResBudgetWeight', params: (th) => [th.resMaxKb], check: budget('resMaxKb') },
    { id: 'res-budget-js', cat: 'resources', weight: 2, titleKey: 'arResBudgetJs', params: (th) => [th.resMaxJsKb], check: budget('resMaxJsKb') },
    { id: 'res-budget-third', cat: 'resources', weight: 1, titleKey: 'arResBudgetThird', params: (th) => [th.resMaxThirdDomains], check: budget('resMaxThirdDomains') },
    { id: 'res-blocking', cat: 'resources', weight: 2, titleKey: 'arResBlocking', check: resIssue('blocking', 3) },
    { id: 'res-compression', cat: 'resources', weight: 2, titleKey: 'arResCompression', check: resIssue('uncompressed', 0) },
    { id: 'res-duplicates', cat: 'resources', weight: 1, titleKey: 'arResDuplicates', check: resIssue('duplicates', 2) },
    { id: 'res-oversized', cat: 'resources', weight: 1, titleKey: 'arResOversized', check: resIssue('oversized', 3) },
    { id: 'res-lazy', cat: 'resources', weight: 1, titleKey: 'arResLazy', check: resIssue('noLazy', 5) },

    // ---------- cache (F-CCH-03, v1.1.0) ----------
    { id: 'cch-static', cat: 'cache', weight: 2, titleKey: 'arCchStatic', check: cacheRule(['cch-static-short', 'cch-static-no-policy', 'cch-static-no-store']) },
    { id: 'cch-html', cat: 'cache', weight: 1, titleKey: 'arCchHtml', check: cacheRule(['cch-html-long', 'cch-vary-star']) },
    { id: 'cch-validators', cat: 'cache', weight: 1, titleKey: 'arCchValidators', check: cacheRule(['cch-no-validator', 'cch-html-no-validator']) },

    // ---------- ciasteczka (F-CKI-03, v1.1.0) ----------
    { id: 'cki-secure', cat: 'privacy', weight: 2, titleKey: 'arCkiSecure', check: cookieRule(['cki-no-secure', 'cki-samesite-none-insecure', 'cki-host-prefix', 'cki-secure-prefix'], true, true) },
    { id: 'cki-httponly', cat: 'privacy', weight: 2, titleKey: 'arCkiHttpOnly', check: cookieRule(['cki-session-no-httponly'], false, true) },
    { id: 'cki-samesite', cat: 'privacy', weight: 1, titleKey: 'arCkiSameSite', check: cookieRule(['cki-no-samesite'], false, true) },
    { id: 'cki-size', cat: 'privacy', weight: 1, titleKey: 'arCkiSize', check: ({ cookies }) => (!cookies ? na('adNeedCookies') : ruleHits(cookies, ['cki-too-big']).length ? fail() : ruleHits(cookies, ['cki-header-big']).length ? warn(['adBytes', cookies.headerBytes]) : pass(['adBytes', cookies.headerBytes])) },
    { id: 'cki-lifetime', cat: 'privacy', weight: 1, titleKey: 'arCkiLifetime', check: cookieRule(['cki-long-tracking'], false, true) },
    { id: 'cki-url-session', cat: 'privacy', weight: 2, titleKey: 'arCkiUrlSession', check: ({ cookies }) => (!cookies ? na('adNeedCookies') : cookies.urlSession.length ? fail(['adValue', cookies.urlSession.map((x) => x.name).join(', ')]) : pass()) },

    // ---------- dostępność (F-A11Y-01) ----------
    { id: 'a11y-link-name', cat: 'a11y', weight: 1, titleKey: 'arA11yLinkName', check: a11yCheck('a11y-link-name') },
    { id: 'a11y-button-name', cat: 'a11y', weight: 1, titleKey: 'arA11yButtonName', check: a11yCheck('a11y-button-name') },
    { id: 'a11y-labels', cat: 'a11y', weight: 1, titleKey: 'arA11yLabels', check: a11yCheck('a11y-labels') },
    { id: 'a11y-main', cat: 'a11y', weight: 1, titleKey: 'arA11yMain', check: a11yCheck('a11y-main') },
    { id: 'a11y-zoom', cat: 'a11y', weight: 1, titleKey: 'arA11yZoom', check: a11yCheck('a11y-zoom') },
    { id: 'a11y-iframe-title', cat: 'a11y', weight: 1, titleKey: 'arA11yIframe', check: a11yCheck('a11y-iframe-title') },

    // ---------- profile (F-CFG-02) ----------
    { id: 'p-product-schema', cat: 'profile', weight: 3, profiles: ['ecommerce'], titleKey: 'arPProduct', check: ({ a }) => (hasType(a, ['Product', 'ProductGroup']) ? pass() : fail()) },
    {
      id: 'p-product-offer', cat: 'profile', weight: 2, profiles: ['ecommerce'], titleKey: 'arPProductOffer',
      check: ({ a }) => {
        const nodes = richNodes(a, ['Product']);
        if (!nodes.length) return na('adNoProduct');
        const ok = nodes.some((n) => [].concat(n.data.offers || []).some((o) => o && typeof o === 'object' && (filled(o.price) || filled(o.lowPrice)) && filled(o.priceCurrency)));
        return ok ? pass() : fail();
      },
    },
    { id: 'p-breadcrumbs', cat: 'profile', weight: 1, profiles: ['ecommerce', 'blog'], titleKey: 'arPBreadcrumbs', check: ({ a }) => (hasType(a, ['BreadcrumbList']) ? pass() : warn()) },
    { id: 'p-article-schema', cat: 'profile', weight: 3, profiles: ['blog'], titleKey: 'arPArticle', check: ({ a }) => (hasType(a, ['Article', 'BlogPosting', 'NewsArticle', 'TechArticle']) ? pass() : fail()) },
    {
      id: 'p-article-author', cat: 'profile', weight: 2, profiles: ['blog'], titleKey: 'arPAuthor',
      check: ({ a }) => {
        const nodes = richNodes(a, ['Article']);
        const metaAuthor = (a.scan.metas || []).some((m) => (m.name || '').toLowerCase() === 'author' && filled(m.content));
        return nodes.some((n) => filled(n.data.author)) || metaAuthor ? pass() : warn();
      },
    },
    { id: 'p-article-date', cat: 'profile', weight: 1, profiles: ['blog'], titleKey: 'arPDate', check: ({ a }) => { const nodes = richNodes(a, ['Article']); return !nodes.length ? na('adNoArticle') : nodes.some((n) => filled(n.data.datePublished)) ? pass() : warn(); } },
    {
      id: 'p-local-business', cat: 'profile', weight: 3, profiles: ['local'], titleKey: 'arPLocal',
      check: ({ a }) => (richNodes(a, ['LocalBusiness']).length ? pass() : hasType(a, ['Organization']) ? warn(['adOrgOnly']) : fail()),
    },
    {
      id: 'p-local-phone', cat: 'profile', weight: 2, profiles: ['local'], titleKey: 'arPPhone',
      check: ({ a }) => {
        const tel = a.links.links.some((l) => /^tel:/i.test(l.href || '')) || ((a.rich && a.rich.nodes) || []).some((n) => filled(n.data.telephone));
        return tel ? pass() : warn();
      },
    },
    {
      id: 'p-local-address', cat: 'profile', weight: 1, profiles: ['local'], titleKey: 'arPAddress',
      check: ({ a }) => (((a.rich && a.rich.nodes) || []).some((n) => n.data.address && typeof n.data.address === 'object') ? pass() : warn()),
    },
  ];

  function forProfile(profile) {
    return RULES.filter((r) => !r.profiles || r.profiles.includes(profile));
  }

  /*
   * v1.5.0 (U-10, F-04, D-172): teksty reguły wyprowadzone z titleKey `arXxx`:
   *   apXxx — nazwa jako PROBLEM (status fail / warn; te same podstawienia co arXxx),
   *   awXxx — „dlaczego to ważne”, afXxx — „co zrobić” (raport dla klienta / developera).
   * tests/v150.test.js pilnuje, że każda reguła ma komplet w PL i EN.
   */
  function adviceKeys(titleKey) {
    const m = /^ar([A-Z][A-Za-z0-9]*)$/.exec(String(titleKey || ''));
    return m ? { problem: `ap${m[1]}`, why: `aw${m[1]}`, fix: `af${m[1]}` } : null;
  }

  IonSEO.AuditRules = { VERSION, CATEGORIES, RULES, forProfile, shortType, adviceKeys };
})(typeof window !== 'undefined' ? window : self);
