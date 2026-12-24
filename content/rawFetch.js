/*
 * Ion SEO — ponowne pobranie dokumentu i plików z TEJ SAMEJ domeny (świat
 * ISOLATED; 01 §6.3 wariant A, F-HTTP-01/02/04, F-IDX-04/06).
 *
 * Content script działa w originie strony, więc żądania same-origin nie
 * wymagają zgody na domenę — wystarczy grant activeTab (01 F-OVR-02).
 * Żądania wychodzą WYŁĄCZNIE na gest użytkownika (przycisk w panelu albo
 * włączone w Ustawieniach automatyczne sprawdzanie, D-32) i wyłącznie do
 * originu strony — adres spoza originu jest odrzucany tutaj, w content
 * scripcie (inne domeny obsługuje panel po zgodzie: popup/modules/fetcher.js).
 *
 * Dokument: „jak użytkownik” (credentials:'include', przez SW strony — R1).
 * robots.txt / sitemap / llms.txt / cel canonical: bez cookies (jak bot).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const KINDS = {
    document: { max: 5 * 1024 * 1024, html: true, credentials: 'include' },
    page: { max: 2 * 1024 * 1024, html: true, credentials: 'omit' },
    robots: { max: 512 * 1024, credentials: 'omit' }, // RFC 9309 §2.5: ≥ 500 KiB
    llms: { max: 64 * 1024, credentials: 'omit' },
    sitemap: { max: 10 * 1024 * 1024, gunzip: true, credentials: 'omit' },
    // v0.3.0 F-NET-05: ponowny GET żądania strony (jak XHR strony: cookies tej domeny).
    net: { max: 2 * 1024 * 1024, credentials: 'include' },
    // v0.4.0 F-LNK-02 / F-HTTP-05: status adresu (HEAD, przy błędzie GET
    // z krótkim limitem) — bez cookies, jak bot.
    status: { max: 64 * 1024, credentials: 'omit', methods: ['HEAD', 'GET'], timeoutKey: 'status' },
  };

  // v1.6.1 (WK-02): żądania w toku, które panel może przerwać (FETCH_ABORT z identyfikatorem żądania).
  const inflight = new Map();
  function track(reqId) {
    if (!reqId) return { signal: undefined, done() {} };
    const ctl = new AbortController();
    inflight.set(String(reqId), ctl);
    return { signal: ctl.signal, done: () => inflight.delete(String(reqId)) };
  }
  function abort(reqId) {
    const ctl = inflight.get(String(reqId));
    if (ctl) ctl.abort();
    return !!ctl;
  }

  const doFetch = (url, init) => fetch(url, init);

  // PerformanceNavigationTiming nawigacji: status (Chrome 109+), liczba
  // przekierowań same-origin, typ nawigacji, adres dokumentu.
  function navigationInfo() {
    const nav = typeof performance.getEntriesByType === 'function' ? performance.getEntriesByType('navigation')[0] : null;
    if (!nav) return null;
    const ns = IonSEO.HttpRead.navigationStatus(nav, location.href); // WL-02: trasa SPA → status ponownego pobrania
    return {
      name: String(nav.name || ''),
      type: String(nav.type || ''),
      spaRoute: ns.spaRoute,
      redirectCount: typeof nav.redirectCount === 'number' ? nav.redirectCount : null,
      responseStatus: ns.responseStatus,
      transferSize: typeof nav.transferSize === 'number' ? nav.transferSize : null,
    };
  }

  async function fetchDocument(reqId) {
    const url = location.href.replace(/#.*$/, '');
    const spec = KINDS.document;
    const tr = track(reqId);
    let res;
    try {
      res = await IonSEO.HttpRead.fetchResource(doFetch, url, { credentials: spec.credentials, maxBytes: spec.max, html: true, timeoutMs: spec.timeoutKey ? IonSEO.HttpRead.TIMEOUT_MS[spec.timeoutKey] : undefined, signal: tr.signal });
    } finally {
      tr.done();
    }
    return Object.assign(res, {
      variant: 'user',
      locationHref: location.href,
      nav: navigationInfo(),
      swControlled: !!(navigator.serviceWorker && navigator.serviceWorker.controller),
    });
  }

  async function fetchSameOrigin(target, kind, method, reqId) {
    let u;
    try {
      u = new URL(String(target), location.href);
    } catch {
      return { ok: false, error: 'bad-url', url: String(target).slice(0, 300) };
    }
    if (u.origin !== location.origin) return { ok: false, error: 'cross-origin', url: u.href };
    u.hash = '';
    const spec = KINDS[kind] || KINDS.page;
    // HEAD tylko dla rodzajów, które na to pozwalają (statusy); reszta zawsze GET.
    const m = spec.methods && spec.methods.includes(method) ? method : 'GET';
    const tr = track(reqId);
    try {
      return await IonSEO.HttpRead.fetchResource(doFetch, u.href, { credentials: spec.credentials, maxBytes: spec.max, gunzip: !!spec.gunzip, html: !!spec.html, method: m, timeoutMs: spec.timeoutKey ? IonSEO.HttpRead.TIMEOUT_MS[spec.timeoutKey] : undefined, signal: tr.signal });
    } finally {
      tr.done();
    }
  }

  IonSEO.RawFetch = { KINDS, fetchDocument, fetchSameOrigin, navigationInfo, abort };
})(typeof window !== 'undefined' ? window : self);
