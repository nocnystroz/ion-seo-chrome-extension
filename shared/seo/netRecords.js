/*
 * Ion SEO — rejestr żądań strony (F-NET-01, F-NET-05) jako czysta logika:
 * scalenie zapisu hooka z Resource Timing i dynamicznymi <script>, wybór
 * adresów do rekonstrukcji ciał (ponowny GET), redakcja przed zapisem i
 * eksportem, przycinanie do budżetu storage.session.
 *
 * Prywatność (D-56): ciała odpowiedzi mogą zawierać dane osobowe. Żyją w
 * pamięci panelu i — jeśli użytkownik nie wyłączy — w storage.session karty
 * (nigdy w storage.local, migawkach ani eksporcie bez jawnego zaznaczenia).
 * Wartości nagłówków Authorization/Cookie/tokenów są redagowane już w hooku;
 * tutaj dodatkowo parametry URL wyglądające na sekrety (token, key, sig…)
 * — w zapisie i eksporcie, nie w pamięci (rekonstrukcja potrzebuje adresu).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const SESSION_BUDGET = 8 * 1024 * 1024; // 03-PLAN §5.2: ionseo_rec_<tabId> ≤ 8 MB
  const RECONSTRUCT_MAX = 30;
  const SECRET_PARAM = /^(access_?token|id_?token|refresh_?token|token|auth|authorization|api_?key|apikey|key|secret|password|passwd|pwd|session|sessionid|sid|sig|signature|code|jwt|x-amz-signature|x-amz-credential)$/i;
  const SENSITIVE_HEADER = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key|x-auth-token|x-csrf-token|x-xsrf-token)$|token|secret|session|passw|api[-_]?key|key$|signature/i;
  // Adresy, których ponowne pobranie wysłałoby zdarzenie analityki/reklamy.
  const TRACKER = /google-analytics\.com|googletagmanager\.com|doubleclick\.net|googlesyndication|facebook\.(com|net)\/tr|connect\.facebook|hotjar|clarity\.ms|segment\.(io|com)|mixpanel|sentry\.io|amplitude|newrelic|nr-data|bat\.bing|\/collect\b|\/beacon\b|\/pixel\b|\/track(ing)?\b|\/analytics\b|\/log(ging)?\b|\/events?\b/i;
  const CONTENT_INITIATORS = new Set(['fetch', 'xmlhttprequest', 'script', 'other']);

  function redactUrl(u) {
    let x;
    try {
      x = new URL(String(u));
    } catch {
      return String(u || '');
    }
    let changed = false;
    for (const k of [...x.searchParams.keys()]) {
      if (SECRET_PARAM.test(k)) {
        x.searchParams.set(k, '[redacted]');
        changed = true;
      }
    }
    if (x.username || x.password) {
      x.username = '';
      x.password = '';
      changed = true;
    }
    return changed ? x.href.replace(/%5Bredacted%5D/g, '[redacted]') : x.href;
  }

  function redactHeaders(h) {
    const out = {};
    for (const [k, v] of Object.entries(h || {})) out[k] = SENSITIVE_HEADER.test(k) ? '[redacted]' : v;
    return out;
  }

  const noHash = (u) => String(u || '').replace(/#.*$/, '');

  /*
   * Rekordy do widoku i korelacji: żądania z hooka (pełne), wpisy Resource
   * Timing bez odpowiednika w hooku (sprzed wstrzyknięcia, bez ciał) oraz
   * dynamiczne <script src> (JSONP, tagi). Każdy z `source`.
   */
  function merge(snapshot, extra = []) {
    const hook = (snapshot && snapshot.records) || [];
    const out = hook.map((r) => Object.assign({}, r, { source: r.source || 'hook' }));
    const seen = new Map();
    for (const r of out) seen.set(noHash(r.finalUrl || r.url), (seen.get(noHash(r.finalUrl || r.url)) || 0) + 1);
    let n = 0;
    const dyn = new Map();
    for (const s of (snapshot && snapshot.scripts) || []) if (!s.parser) dyn.set(noHash(s.url), s);
    for (const e of (snapshot && snapshot.resources) || []) {
      const key = noHash(e.url);
      const left = seen.get(key) || 0;
      if (left > 0 && (e.initiator === 'fetch' || e.initiator === 'xmlhttprequest')) {
        seen.set(key, left - 1);
        // Hook ma żądanie — uzupełniamy tylko rozmiar transferu z RT.
        const r = out.find((x) => noHash(x.finalUrl || x.url) === key && x.transfer === undefined);
        if (r) r.transfer = e.transfer;
        continue;
      }
      if (!CONTENT_INITIATORS.has(e.initiator) && !dyn.has(key)) continue;
      const kind = e.initiator === 'script' ? 'script' : e.initiator === 'xmlhttprequest' ? 'xhr' : e.initiator === 'fetch' ? 'fetch' : 'resource';
      const s = dyn.get(key);
      out.push({ id: 'rt' + (++n).toString(36), kind, method: kind === 'script' || kind === 'resource' ? 'GET' : null, url: e.url, start: e.start, headersAt: e.headersAt, end: e.end, size: e.size, transfer: e.transfer, status: e.status, contentType: e.contentType || '', source: 'resource-timing', dynamic: !!s, initiator: e.initiator });
      if (s) dyn.delete(key);
    }
    // Dynamiczne skrypty bez wpisu RT (np. jsdom albo bufor RT przepełniony).
    for (const s of dyn.values()) out.push({ id: 'sc' + (++n).toString(36), kind: 'script', method: 'GET', url: s.url, start: s.t, end: null, source: 'mutation', dynamic: true });
    for (const r of extra) out.push(r);
    return out.sort((a, b) => (a.start || 0) - (b.start || 0));
  }

  /*
   * F-NET-05: które żądania bez ciała warto pobrać ponownie. Tylko GET (dla
   * wpisów RT metoda jest nieznana — zakładamy GET dla fetch/XHR/skryptów),
   * bez trackerów analityki, bez WS/SSE, bez skryptów wczytanych przez parser
   * (bundle), maks. 30. `pageOrigin` decyduje, czy wystarczy content script
   * (ta sama domena), czy potrzebna zgoda na domenę (needsPermission).
   */
  function reconstructCandidates(records, pageOrigin) {
    const out = [];
    const seen = new Set();
    for (const r of records || []) {
      if (out.length >= RECONSTRUCT_MAX) break;
      if (typeof r.body === 'string' || r.reconstructed || r.error) continue;
      if (r.kind === 'ws' || r.kind === 'sse' || r.kind === 'resource') continue;
      if (r.method && r.method !== 'GET') continue;
      if (r.kind === 'script' && !r.dynamic) continue;
      if (r.noBody === 'type' && r.kind !== 'script') continue; // hook wie, że to nie tekst
      let u;
      try {
        u = new URL(r.url);
      } catch {
        continue;
      }
      if (!/^https?:$/.test(u.protocol) || TRACKER.test(u.href) || seen.has(noHash(u.href))) continue;
      seen.add(noHash(u.href));
      out.push({ id: r.id, url: noHash(u.href), kind: r.kind, sameOrigin: u.origin === pageOrigin, origin: u.origin });
    }
    return out;
  }

  // Zrekonstruowane ciało w miejscu oryginału (to samo id i czas, znacznik).
  function reconstructed(rec, res) {
    return Object.assign({}, rec, {
      body: String(res.text || '').slice(0, 2 * 1024 * 1024),
      bodyTruncated: !!res.truncated,
      contentType: (res.headers && res.headers['content-type']) || rec.contentType || '',
      reconstructedStatus: res.status,
      reconstructed: true,
      source: 'reconstructed',
      reconstructedAt: Date.now(),
    });
  }

  /*
   * Kopia do storage.session: adresy i nagłówki zredagowane, ciała tylko gdy
   * `bodies`, całość ≤ budżet (najpierw usuwamy największe ciała).
   */
  function forStorage(records, { bodies = true, budget = SESSION_BUDGET } = {}) {
    const list = (records || []).map((r) => {
      const c = Object.assign({}, r, { url: redactUrl(r.url), headers: redactHeaders(r.headers) });
      if (c.finalUrl) c.finalUrl = redactUrl(c.finalUrl);
      if (!bodies) {
        delete c.body;
        if (c.messages) c.messages = c.messages.map((m) => ({ t: m.t, size: m.size, bin: m.bin }));
        c.bodyDropped = typeof r.body === 'string' || !!(r.messages && r.messages.some((m) => m.data));
      }
      return c;
    });
    let size = JSON.stringify(list).length;
    if (size > budget) {
      const order = list.map((r, i) => [i, (r.body || '').length + (r.messages || []).reduce((a, m) => a + (m.data || '').length, 0)]).sort((a, b) => b[1] - a[1]);
      for (const [i, n] of order) {
        if (size <= budget || !n) break;
        delete list[i].body;
        if (list[i].messages) list[i].messages = list[i].messages.map((m) => ({ t: m.t, size: m.size, bin: m.bin }));
        list[i].bodyDropped = 'budget';
        size -= n;
      }
    }
    return { records: list, bytes: JSON.stringify(list).length, trimmed: size > budget };
  }

  // Wiersze eksportu (bez ciał, chyba że `bodies`).
  function exportRows(records, attribution, { bodies = false } = {}) {
    const by = (attribution && attribution.byRequest) || {};
    return (records || []).map((r) => {
      const row = {
        kind: r.kind,
        method: r.method || '',
        status: r.status === null || r.status === undefined ? '' : r.status,
        url: redactUrl(r.url),
        contentType: r.contentType || '',
        start: typeof r.start === 'number' ? Math.round(r.start) : '',
        duration: typeof r.start === 'number' && typeof r.end === 'number' ? Math.round(r.end - r.start) : '',
        size: r.size === null || r.size === undefined ? '' : r.size,
        source: r.source || '',
        elements: (by[r.id] || []).length,
        graphql: r.gql && r.gql.op ? r.gql.op : '',
      };
      if (bodies) row.body = typeof r.body === 'string' ? r.body : (r.messages || []).map((m) => m.data || '').join('\n');
      return row;
    });
  }

  function path(u) {
    try {
      const x = new URL(u);
      return x.pathname + x.search;
    } catch {
      return String(u || '');
    }
  }

  IonSEO.NetRecords = { SESSION_BUDGET, RECONSTRUCT_MAX, TRACKER, redactUrl, redactHeaders, merge, reconstructCandidates, reconstructed, forStorage, exportRows, path };
})(typeof window !== 'undefined' ? window : self);
