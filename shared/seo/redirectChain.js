/*
 * Ion SEO — łańcuch przekierowań z webRequest (F-HTTP-03, F-HTTP-06; tryb
 * zaawansowany ADV, v0.6.0). Czysta logika bez chrome.*: składanie hopów ze
 * zdarzeń webRequest (onBeforeRequest → onBeforeRedirect* → onCompleted /
 * onErrorOccurred), łączenie nawigacji po stronie klienta (meta refresh, JS,
 * nagłówek Refresh), analiza (pętle, http↔https, przekierowania tymczasowe,
 * długość, status końcowy, hopy na domenach bez zgody) i badge.
 *
 * Używają: background/advanced.js (service worker — nasłuch, zapis w
 * storage.session) i panel (popup/modules/http.js, urlCheck.js).
 *
 * Prywatność: nagłówki odpowiedzi bez wartości Set-Cookie (i tak niewidoczne
 * bez 'extraHeaders', którego nie prosimy), limity liczby i długości. Dane
 * nie opuszczają przeglądarki.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const LIMITS = { hops: 30, headers: 60, headerValue: 1000, chainsPerTab: 6, clientHops: 5 };
  // Okno czasu, w którym kolejna nawigacja zainicjowana przez stronę po
  // załadowaniu poprzedniej uznajemy za przekierowanie po stronie klienta
  // (meta refresh / JS). To heurystyka: webRequest nie podaje przyczyny.
  const CLIENT_WINDOW_MS = 5000;
  // Google podąża za ≤ 10 przekierowaniami [W: Search Central, „Redirects”].
  const GOOGLE_MAX_HOPS = 10;
  const PERMANENT = new Set([301, 308]);
  const TEMPORARY = new Set([302, 303, 307]);

  function noHash(u) {
    return String(u || '').replace(/#.*$/, '');
  }

  function parse(u) {
    try {
      return new URL(u);
    } catch {
      return null;
    }
  }

  // Wzorzec zgody (jak IonSEO.Permissions.originFromUrl): http://host/*.
  function patternOf(url) {
    const u = parse(url);
    return u && /^https?:$/.test(u.protocol) ? `${u.protocol}//${u.hostname}/*` : null;
  }

  // Zakres zgody domenowej: wzorzec adresu jest wśród przyznanych originów.
  function inScope(url, granted) {
    const p = patternOf(url);
    if (!p) return false;
    return granted instanceof Set ? granted.has(p) : (granted || []).includes(p);
  }

  /*
   * Nagłówki odpowiedzi webRequest [{name, value}] → {nazwa: wartość}
   * (małe litery, wielokrotne łączone „, ”). Set-Cookie → same nazwy ciasteczek.
   */
  function sanitizeHeaders(list) {
    const out = {};
    let n = 0;
    for (const h of list || []) {
      if (!h || !h.name) continue;
      const name = String(h.name).toLowerCase();
      let value = String(h.value === undefined ? '' : h.value);
      if (name === 'set-cookie') value = value.split(/\n/).map((c) => c.split('=')[0].trim() + '=…').join(', ');
      value = value.slice(0, LIMITS.headerValue);
      if (out[name] !== undefined) out[name] = (out[name] + ', ' + value).slice(0, LIMITS.headerValue);
      else {
        if (n >= LIMITS.headers) continue;
        out[name] = value;
        n++;
      }
    }
    return out;
  }

  function statusLineCode(line) {
    const m = /\s(\d{3})(\s|$)/.exec(String(line || ''));
    return m ? Number(m[1]) : null;
  }

  // ---------- składanie łańcucha ze zdarzeń ----------

  function start(details, meta = {}) {
    return {
      id: String(details.requestId),
      kind: meta.kind || 'navigation',
      tabId: typeof details.tabId === 'number' ? details.tabId : -1,
      method: details.method || 'GET',
      initiator: details.initiator || null,
      startedAt: details.timeStamp || Date.now(),
      completedAt: null,
      pending: { url: noHash(details.url), ts: details.timeStamp || Date.now() },
      hops: [],
      complete: false,
      error: null,
      truncated: false,
    };
  }

  // Kolejne onBeforeRequest tego samego requestId (nowy hop po przekierowaniu).
  function request(chain, details) {
    if (!chain.pending || noHash(chain.pending.url) !== noHash(details.url)) chain.pending = { url: noHash(details.url), ts: details.timeStamp || Date.now() };
    else chain.pending.ts = details.timeStamp || chain.pending.ts;
    return chain;
  }

  function hopFrom(chain, details) {
    const ts = details.timeStamp || Date.now();
    return {
      url: noHash(details.url),
      status: typeof details.statusCode === 'number' ? details.statusCode : statusLineCode(details.statusLine),
      statusLine: details.statusLine ? String(details.statusLine).slice(0, 200) : '',
      headers: sanitizeHeaders(details.responseHeaders),
      ms: chain.pending ? Math.max(0, Math.round(ts - chain.pending.ts)) : null,
      fromCache: !!details.fromCache,
      ip: details.ip || null,
      kind: 'http',
    };
  }

  function push(chain, hop) {
    if (chain.hops.length >= LIMITS.hops) {
      chain.truncated = true;
      return;
    }
    chain.hops.push(hop);
  }

  function redirect(chain, details) {
    const hop = hopFrom(chain, details);
    hop.location = details.redirectUrl ? String(details.redirectUrl) : (hop.headers.location ? new URL(hop.headers.location, details.url).href : null);
    push(chain, hop);
    chain.pending = hop.location ? { url: noHash(hop.location), ts: details.timeStamp || Date.now() } : null;
    return chain;
  }

  function complete(chain, details) {
    push(chain, hopFrom(chain, details));
    chain.pending = null;
    chain.complete = true;
    chain.completedAt = details.timeStamp || Date.now();
    return chain;
  }

  function fail(chain, details) {
    const hop = { url: noHash((chain.pending && chain.pending.url) || details.url), status: null, statusLine: '', headers: {}, ms: chain.pending ? Math.max(0, Math.round((details.timeStamp || Date.now()) - chain.pending.ts)) : null, kind: 'http', error: String(details.error || 'net::ERR_FAILED').slice(0, 120) };
    push(chain, hop);
    chain.pending = null;
    chain.complete = true;
    chain.error = hop.error;
    chain.completedAt = details.timeStamp || Date.now();
    return chain;
  }

  /*
   * Zamknięcie łańcucha, który utknął (kolejny hop na domenie bez zgody —
   * Chrome nie dostarcza nam jego zdarzeń). Ostatni znany adres = Location.
   */
  function finalize(chain, granted, now) {
    if (chain.complete) return chain;
    if (chain.pending) {
      const hidden = !inScope(chain.pending.url, granted);
      push(chain, { url: chain.pending.url, status: null, statusLine: '', headers: {}, ms: null, kind: 'http', hidden, error: hidden ? null : 'incomplete' });
    }
    chain.pending = null;
    chain.complete = true;
    chain.completedAt = now || Date.now();
    return chain;
  }

  // ---------- łączenie nawigacji (przekierowania po stronie klienta) ----------

  function originOf(u) {
    const p = parse(u);
    return p ? p.origin : null;
  }

  function lastHop(chain) {
    return chain && chain.hops.length ? chain.hops[chain.hops.length - 1] : null;
  }

  function refreshTarget(headers, base) {
    const v = headers && headers.refresh;
    if (!v) return null;
    const m = /^\s*(\d+(?:\.\d+)?)\s*(?:[;,]\s*(?:url\s*=\s*)?['"]?([^'"]*)['"]?)?\s*$/i.exec(String(v));
    if (!m) return null;
    try {
      return { delay: Number(m[1]), url: m[2] ? new URL(m[2], base).href : null };
    } catch {
      return { delay: Number(m[1]), url: null };
    }
  }

  /*
   * Czy nawigacja `next` wygląda na przekierowanie klienta po `prev`:
   * zainicjowana przez stronę z originu końcowego adresu `prev`, ≤ 5 s po
   * zakończeniu, a `prev` skończyło się dokumentem 2xx. Nagłówek Refresh
   * w odpowiedzi `prev` wskazujący adres `next` = pewne ('refresh-header').
   */
  function clientLink(prev, next) {
    const last = lastHop(prev);
    if (!last || !prev.complete || !(last.status >= 200 && last.status < 300)) return null;
    const first = next.hops[0] || (next.pending ? { url: next.pending.url } : null);
    if (!first) return null;
    const rt = refreshTarget(last.headers, last.url);
    if (rt && rt.url && noHash(rt.url) === noHash(first.url)) return 'refresh-header';
    const gap = (next.startedAt || 0) - (prev.completedAt || 0);
    if (next.initiator && next.initiator === originOf(last.url) && gap >= 0 && gap <= CLIENT_WINDOW_MS) return 'client';
    return null;
  }

  /*
   * Ostatni łańcuch nawigacji karty razem z poprzednimi, połączonymi
   * przekierowaniem klienta. chains — chronologicznie. → {chains:[…], links:[kind]}
   */
  function navigationFor(chains, url) {
    const list = (chains || []).filter((c) => c.kind === 'navigation' && c.hops.length);
    if (!list.length) return null;
    let end = list.length - 1;
    if (url) {
      const i = list.map((c) => noHash((lastHop(c) || {}).url)).lastIndexOf(noHash(url));
      if (i >= 0) end = i;
    }
    const out = [list[end]];
    const links = [];
    for (let i = end; i > 0 && out.length <= LIMITS.clientHops; i--) {
      const kind = clientLink(list[i - 1], list[i]);
      if (!kind) break;
      out.unshift(list[i - 1]);
      links.unshift(kind);
    }
    return { chains: out, links };
  }

  /*
   * Spłaszczenie: hopy kolejnych łańcuchów; ostatni hop łańcucha, po którym
   * nastąpiło przekierowanie klienta, dostaje location = pierwszy adres
   * następnego i clientKind ('refresh-header' | 'meta-refresh' | 'js' | 'client').
   */
  function flatten(parts, links) {
    const hops = [];
    parts.forEach((c, i) => {
      c.hops.forEach((h, j) => {
        const hop = Object.assign({}, h);
        if (j === c.hops.length - 1 && i < parts.length - 1 && parts[i + 1].hops[0]) {
          hop.location = parts[i + 1].hops[0].url;
          hop.clientKind = links[i] || 'client';
        }
        hops.push(hop);
      });
    });
    return hops;
  }

  // ---------- analiza ----------

  function finding(id, severity, msgKey, params) {
    return { id, severity, msgKey, params: params || [] };
  }

  /*
   * analyze(hops, {error, truncated}) → { hops, redirects, finalUrl, finalStatus,
   *   loop, mixed:{downgrade, upgrade}, temporary, hidden:[host], client, findings }
   */
  function analyze(hops, opts = {}) {
    const list = (hops || []).slice();
    const redirectHops = list.filter((h) => (h.status >= 300 && h.status < 400 && h.location) || h.clientKind);
    const last = list[list.length - 1] || null;
    const seen = new Map();
    let loop = /TOO_MANY_REDIRECTS/i.test(String(opts.error || (last && last.error) || ''));
    let loopUrl = null;
    for (const h of list) {
      const k = noHash(h.url);
      if (seen.has(k) && (h.status >= 300 || h.clientKind || seen.get(k).status >= 300)) {
        loop = true;
        loopUrl = loopUrl || k;
      }
      seen.set(k, h);
    }
    const downgrade = [];
    const upgrade = [];
    for (let i = 0; i < list.length - 1; i++) {
      const a = parse(list[i].url);
      const b = parse(list[i + 1].url);
      if (!a || !b) continue;
      if (a.protocol === 'https:' && b.protocol === 'http:') downgrade.push(i + 1);
      if (a.protocol === 'http:' && b.protocol === 'https:') upgrade.push(i + 1);
    }
    const temporary = redirectHops.filter((h) => TEMPORARY.has(h.status)).map((h) => h.status);
    const hidden = [...new Set(list.filter((h) => h.hidden).map((h) => (parse(h.url) || {}).hostname).filter(Boolean))];
    const client = redirectHops.filter((h) => h.clientKind).map((h) => h.clientKind);
    const n = redirectHops.length;
    const findings = [];
    if (loop) findings.push(finding('adv-loop', 'error', 'findAdvLoop', [loopUrl || (last && last.url) || '']));
    if (n > GOOGLE_MAX_HOPS) findings.push(finding('adv-too-many', 'error', 'findAdvTooMany', [n, GOOGLE_MAX_HOPS]));
    else if (n >= 3) findings.push(finding('adv-long', 'warning', 'findAdvLong', [n]));
    else if (n > 0) findings.push(finding('adv-redirects', 'info', 'findAdvRedirects', [n]));
    if (downgrade.length) findings.push(finding('adv-downgrade', 'error', 'findAdvDowngrade', [downgrade.length]));
    if (upgrade.length && n > 1) findings.push(finding('adv-upgrade', 'info', 'findAdvUpgrade'));
    if (temporary.length) findings.push(finding('adv-temporary', 'warning', 'findAdvTemporary', [[...new Set(temporary)].join(', ')]));
    if (client.length) findings.push(finding('adv-client', 'warning', 'findAdvClient', [client.length]));
    if (hidden.length) findings.push(finding('adv-hidden', 'warning', 'findAdvHidden', [hidden.join(', ')]));
    if (last && !last.hidden && !loop) {
      if (last.error) findings.push(finding('adv-error', 'error', 'findAdvError', [last.error]));
      else if (last.status >= 400) findings.push(finding('adv-final-error', 'error', 'findAdvFinalError', [last.status]));
      else if (last.status >= 300 && !last.location) findings.push(finding('adv-no-location', 'error', 'findAdvNoLocation', [last.status]));
    }
    if (opts.truncated) findings.push(finding('adv-truncated', 'info', 'findAdvTruncated', [LIMITS.hops]));
    return {
      hops: list,
      redirects: n,
      finalUrl: last ? last.url : null,
      finalStatus: last ? last.status : null,
      loop,
      mixed: { downgrade: downgrade.length, upgrade: upgrade.length },
      temporary,
      hidden,
      client,
      permanentOnly: n > 0 && redirectHops.every((h) => PERMANENT.has(h.status)),
      findings,
    };
  }

  /*
   * Badge na ikonie (F-HTTP-06): status ≥ 400 → kod, pętla → „LOOP”,
   * noindex w X-Robots-Tag → „NI”, przekierowania → „R<n>”, inaczej pusto.
   * → {text, color, parts} (parts = kody hopów do podpowiedzi).
   */
  function badge(result) {
    if (!result || !result.hops.length) return { text: '', color: null, parts: [] };
    const last = result.hops[result.hops.length - 1];
    const parts = result.hops.map((h) => (h.hidden ? '?' : h.error ? 'ERR' : h.clientKind ? `${h.status || ''}→JS/meta` : String(h.status || '?')));
    const xr = String((last.headers && last.headers['x-robots-tag']) || '');
    if (result.loop) return { text: 'LOOP', color: '#b3261e', parts, critical: true };
    if (last.error || last.status >= 400) return { text: last.error ? 'ERR' : String(last.status), color: '#b3261e', parts, critical: true };
    if (/(^|[\s,:])(noindex|none)\b/i.test(xr)) return { text: 'NI', color: '#b26a00', parts };
    if (result.redirects > 0) return { text: `R${Math.min(result.redirects, 99)}`, color: '#1a5fb4', parts };
    return { text: '', color: null, parts };
  }

  // Adres przekierowania klienta z odpowiedzi HTML (meta refresh, literał JS) —
  // dla „Śledź przekierowania linku”. raw = IonSEO.RawDoc.parse(), headers = obiekt.
  function clientTarget(raw, headers, base) {
    const rt = refreshTarget(headers, base);
    if (rt && rt.url && rt.delay <= 10) return { url: noHash(rt.url), kind: 'refresh-header', delay: rt.delay };
    for (const m of (raw && raw.metaRefresh) || []) {
      if (m.url && m.delay <= 10) {
        try {
          return { url: noHash(new URL(m.url, base).href), kind: 'meta-refresh', delay: m.delay };
        } catch {
          /* zły adres */
        }
      }
    }
    for (const j of (raw && raw.jsRedirects) || []) {
      const lit = /^(['"`])([^'"`]{1,500})\1$/.exec(String(j.target || '').trim().replace(/\)$/, ''));
      if (!lit) continue;
      try {
        const u = new URL(lit[2], base);
        if (/^https?:$/.test(u.protocol)) return { url: noHash(u.href), kind: 'js', delay: 0 };
      } catch {
        /* nie adres */
      }
    }
    return null;
  }

  /*
   * v1.7.2 (F-04, D-266): redakcja łańcucha przed zapisem do storage.session i przy KAŻDYM eksporcie (CSV / JSON / XLSX).
   * Adresy i Location przechodzą przez NetRecords.redactUrl (parametry-sekrety, userinfo, fragment z parametrami, segmenty-tokeny),
   * nagłówki przez NetRecords.isSensitiveHeader (jak w HAR i raportach); w wartościach pozostałych nagłówków (Refresh, Link,
   * Content-Location…) zamieniamy parametry wyglądające na sekret. Wartości ciasteczek nigdy: Set-Cookie ma już same nazwy
   * (sanitizeHeaders), a Cookie / Set-Cookie są wrażliwe z nazwy. Bez NetRecords (nie powinno się zdarzyć) — fail-closed:
   * adresy bez zapytania i fragmentu, nagłówki wyzerowane.
   */
  function redactUrlSafe(u) {
    if (u === null || u === undefined || u === '') return u;
    const N = IonSEO.NetRecords;
    return N ? N.redactUrl(u) : String(u).replace(/[?#].*$/, '');
  }
  function redactText(v) {
    const N = IonSEO.NetRecords;
    const str = String(v === null || v === undefined ? '' : v);
    if (!N) return str.replace(/[?#].*$/, '');
    return str.replace(/([?&;#])([A-Za-z0-9_.\-[\]]+)=([^&#\s<>"',;]*)/g, (m, sep, k) => (N.SECRET_PARAM.test(k) ? `${sep}${k}=[redacted]` : m));
  }
  function redactHeaderMap(h) {
    const N = IonSEO.NetRecords;
    if (!N) return {};
    const out = {};
    for (const [k, v] of Object.entries(h || {})) {
      if (N.isSensitiveHeader(k, v)) {
        out[k] = '[redacted]';
        continue;
      }
      // Location / Content-Location zostają w postaci surowej (także względnej); sekrety w zapytaniu i fragmencie zamienia
      // redactText, a pełny adres bezwzględny dodatkowo redactUrl (userinfo, segmenty-tokeny).
      let val = redactText(String(v));
      if (/^https?:\/\//i.test(val)) val = N.redactUrl(val);
      out[k] = val;
    }
    return out;
  }
  function redactHop(h) {
    if (!h || typeof h !== 'object') return h;
    const o = Object.assign({}, h);
    if (o.url) o.url = redactUrlSafe(o.url);
    if (o.location) o.location = redactUrlSafe(o.location);
    if (o.finalUrl) o.finalUrl = redactUrlSafe(o.finalUrl);
    if (o.headers) o.headers = redactHeaderMap(h.headers);
    if (typeof o.statusLine === 'string') o.statusLine = redactText(o.statusLine);
    return o;
  }
  function redactChain(chain) {
    if (!chain || typeof chain !== 'object') return chain === undefined ? null : chain;
    const c = Object.assign({}, chain);
    if (Array.isArray(chain.hops)) c.hops = chain.hops.map(redactHop);
    if (chain.pending && chain.pending.url) c.pending = Object.assign({}, chain.pending, { url: redactUrlSafe(chain.pending.url) });
    return c;
  }
  function redactDeep(v) {
    if (typeof v === 'string') return /^https?:\/\//i.test(v) ? redactUrlSafe(v) : redactText(v);
    if (Array.isArray(v)) return v.map(redactDeep);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redactDeep(x)]));
    return v;
  }
  // Wynik analyze() (hopy, finalUrl, problemy z adresami w parametrach) → kopia bez sekretów, do eksportu.
  function redactResult(result) {
    if (!result || typeof result !== 'object') return result === undefined ? null : result;
    const o = Object.assign({}, result);
    if (Array.isArray(result.hops)) o.hops = result.hops.map(redactHop);
    if (result.finalUrl) o.finalUrl = redactUrlSafe(result.finalUrl);
    if (Array.isArray(result.findings)) o.findings = redactDeep(result.findings);
    return o;
  }

  IonSEO.RedirectChain = {
    LIMITS,
    CLIENT_WINDOW_MS,
    GOOGLE_MAX_HOPS,
    patternOf,
    inScope,
    sanitizeHeaders,
    start,
    request,
    redirect,
    complete,
    fail,
    finalize,
    refreshTarget,
    clientLink,
    navigationFor,
    flatten,
    analyze,
    badge,
    clientTarget,
    redactChain,
    redactResult,
    redactHop,
  };
})(typeof window !== 'undefined' ? window : self);
