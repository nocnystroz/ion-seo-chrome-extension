/*
 * Ion SEO — moduł Ciasteczka jako czysta logika (F-CKI-01…04).
 *
 * Dwa źródła (F-CKI-01):
 *  - 'api'      — chrome.cookies.getAll (opcjonalne uprawnienie `cookies`):
 *                 pełne atrybuty, także HttpOnly i ciasteczka ramek innych domen;
 *  - 'document' — document.cookie z content scriptu: tylko nazwa=wartość,
 *                 BEZ HttpOnly i bez atrybutów (UI ostrzega).
 *
 * PRYWATNOŚĆ (zasada wydania v1.1.0): wartości ciasteczek nigdy nie trafiają do
 * logów, komunikatów diagnostycznych ani storage.local. Ten moduł zwraca
 * wartości wyłącznie tam, gdzie są niezbędne (pokaż/edytuj/eksport/kopia do
 * cofnięcia w storage.session); wiersze do tabeli mają `masked` i `length`.
 * `redact(list)` usuwa wartości (np. przed migawką lub raportem).
 *
 * F-CKI-03 (reguły audytu): Secure na https, SameSite=None bez Secure,
 * brak SameSite (domyślnie Lax w Chrome), żywotność > 13 mies. (praktyka
 * organów nadzorczych dla analityki; Chrome i tak przycina do 400 dni), rozmiar
 * > 4096 B, nagłówek Cookie > 8 KB, HttpOnly brak przy ciasteczku sesji,
 * identyfikator sesji w parametrze adresu, prefiksy __Host-/__Secure-.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const DAY = 86400;
  const MAX_COOKIE_BYTES = 4096;
  const MAX_HEADER_BYTES = 8192;
  const LONG_DAYS = 395; // ~13 miesięcy
  const SESSION_NAME_RE = /(^|[_-])(sess(ion)?(id)?|sid|auth|token|jwt|login|logged_in|remember)([_-]|$)|^(PHPSESSID|JSESSIONID|ASP\.NET_SessionId|connect\.sid|SESS[a-f0-9]+|SSESS[a-f0-9]+|wordpress_logged_in_\w+|wordpress_sec_\w+)$/i;
  const URL_SESSION_PARAMS = /^(PHPSESSID|JSESSIONID|jsessionid|sid|sessionid|session_id|sessid|zenid|osCsid|CFID|CFTOKEN|s)$/i;
  const SAMESITE = ['no_restriction', 'lax', 'strict', 'unspecified'];
  const IMPORT_LIMIT = 300;

  const bytes = (s) => {
    const str = String(s || '');
    let n = 0;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      n += c < 0x80 ? 1 : c < 0x800 ? 2 : c >= 0xd800 && c <= 0xdbff ? (i++, 4) : 3;
    }
    return n;
  };

  const mask = (value) => {
    const len = String(value || '').length;
    return len ? '•'.repeat(Math.min(8, len)) : '';
  };

  function hostOf(url) {
    try {
      return new URL(url).hostname.toLowerCase();
    } catch {
      return '';
    }
  }

  const site = (h) => (IonSEO.ThirdParty ? IonSEO.ThirdParty.site(h) : String(h || '').replace(/^www\./, ''));

  /*
   * v1.7.2 (F-01, D-261): domena ciasteczka to NAZWA HOSTA, nie dowolny napis. Dawniej `site()` tnął napis po kropkach
   * i brał dwie ostatnie etykiety, więc „bank.pl/.example.com” wyglądał na serwis example.com, adres składany z tej domeny
   * miał host bank.pl — ciasteczko lądowało na innej domenie niż karta. Teraz: po zdjęciu wiodącej kropki napis musi być
   * dokładnie hostem, który zwróci parser URL (małe litery, bez / ? # @ : \ spacji i sterujących), z poprawnymi etykietami
   * (≤ 63 znaki, bez pustych, bez myślnika na brzegu), całość ≤ 253. Zwraca hostname albo null.
   */
  function cleanDomain(domain) {
    if (typeof domain !== 'string') return null;
    const d = domain.startsWith('.') ? domain.slice(1) : domain;
    if (!d || d.length > 253) return null;
    if (d.includes(':')) {
      // Adres IPv6 (bez nawiasów w polu domain ciasteczka).
      if (!/^[0-9a-f:]{2,45}$/.test(d)) return null;
      try {
        return new URL(`https://[${d}]/`).hostname === `[${d}]` ? d : null;
      } catch {
        return null;
      }
    }
    if (!/^[a-z0-9_.-]+$/.test(d)) return null;
    const labels = d.split('.');
    if (labels.some((l) => !l || l.length > 63 || l.startsWith('-') || l.endsWith('-'))) return null;
    try {
      return new URL(`https://${d}/`).hostname === d ? d : null;
    } catch {
      return null;
    }
  }
  const urlHost = (d) => (d.includes(':') ? `[${d}]` : d);
  // Ścieżka ciasteczka: od „/”, bez zapytania, fragmentu, spacji, ukośnika wstecznego i znaków sterujących.
  const cleanPath = (p) => (typeof p === 'string' && p.startsWith('/') && !/[?#\s\\\u0000-\u001f\u007f]/.test(p) ? p : null);

  // document.cookie → [{name, value}] (bez atrybutów).
  function parseDocumentCookie(str) {
    const out = [];
    for (const part of String(str || '').split(';')) {
      const i = part.indexOf('=');
      const name = (i >= 0 ? part.slice(0, i) : part).trim();
      if (!name && i < 0) continue;
      out.push({ name, value: i >= 0 ? part.slice(i + 1).trim() : '' });
    }
    return out;
  }

  /*
   * normalize(raw, source, pageUrl, now) → wiersz:
   * { key, name, domain, hostOnly, path, secure, httpOnly, sameSite, session,
   *   expires (s|null), days (|null), size, length, masked, first, category,
   *   vendor, partitioned, storeId, value }
   * `value` zostaje w obiekcie tylko w pamięci panelu (pokaż/edytuj/eksport).
   */
  function normalize(raw, source, pageUrl, now) {
    const t = (now || Date.now()) / 1000;
    const pageHost = hostOf(pageUrl);
    const api = source === 'api';
    const domain = api ? String(raw.domain || '') : pageHost;
    const expires = api && !raw.session && typeof raw.expirationDate === 'number' ? raw.expirationDate : null;
    const cls = IonSEO.CookiePatterns ? IonSEO.CookiePatterns.classify(raw.name, domain, pageHost) : { category: 'unknown', vendor: '' };
    const value = String(raw.value || '');
    const row = {
      name: String(raw.name || ''),
      domain,
      hostOnly: api ? !!raw.hostOnly : true,
      path: api ? String(raw.path || '/') : null,
      secure: api ? !!raw.secure : null,
      httpOnly: api ? !!raw.httpOnly : false,
      sameSite: api ? (SAMESITE.includes(raw.sameSite) ? raw.sameSite : 'unspecified') : null,
      session: api ? !!raw.session : null,
      expires,
      days: expires === null ? null : Math.round(((expires - t) / DAY) * 10) / 10,
      size: bytes(raw.name) + bytes(value),
      length: value.length,
      masked: mask(value),
      first: !pageHost || site(domain.replace(/^\./, '')) === site(pageHost),
      category: cls.category,
      vendor: cls.vendor,
      partitioned: !!(api && raw.partitionKey),
      storeId: api ? raw.storeId || null : null,
      source,
      value,
    };
    row.key = `${row.domain}|${row.path || ''}|${row.name}|${row.partitioned ? 'p' : ''}`;
    return row;
  }

  /*
   * auditRow(row, ctx) → [{id, severity, msgKey, params}] — reguły F-CKI-03
   * dla jednego ciasteczka. ctx: {https:boolean}. Tryb 'document' ma tylko
   * reguły rozmiaru (atrybuty są nieznane).
   */
  function auditRow(row, ctx) {
    const out = [];
    const R = (id, severity, msgKey, params) => out.push({ id, severity, msgKey, params: params || [] });
    if (row.size > MAX_COOKIE_BYTES) R('cki-too-big', 'error', 'ckiTooBig', [row.size]);
    if (row.source !== 'api') return out;
    if (ctx && ctx.https && !row.secure) R('cki-no-secure', 'warning', 'ckiNoSecure');
    if (row.sameSite === 'no_restriction' && !row.secure) R('cki-samesite-none-insecure', 'error', 'ckiSameSiteNoneInsecure');
    if (row.sameSite === 'unspecified') R('cki-no-samesite', 'info', 'ckiNoSameSite');
    if (row.days !== null && row.days > LONG_DAYS && (row.category === 'analytics' || row.category === 'marketing')) R('cki-long-tracking', 'warning', 'ckiLongTracking', [Math.round(row.days)]);
    if (SESSION_NAME_RE.test(row.name) && !/csrf|xsrf/i.test(row.name) && row.category !== 'analytics' && row.category !== 'marketing' && !row.httpOnly) R('cki-session-no-httponly', 'warning', 'ckiSessionNoHttpOnly');
    if (/^__Host-/.test(row.name) && (!row.secure || row.path !== '/' || !row.hostOnly)) R('cki-host-prefix', 'error', 'ckiHostPrefix');
    if (/^__Secure-/.test(row.name) && !row.secure) R('cki-secure-prefix', 'error', 'ckiSecurePrefix');
    return out;
  }

  // Ciasteczka wysyłane dla adresu strony (domena + ścieżka + Secure) — do rozmiaru nagłówka Cookie.
  function sentFor(row, pageUrl) {
    let u;
    try {
      u = new URL(pageUrl);
    } catch {
      return false;
    }
    if (row.source !== 'api') return true;
    const h = u.hostname.toLowerCase();
    const d = row.domain.replace(/^\./, '').toLowerCase();
    if (row.hostOnly ? h !== d : !(h === d || h.endsWith('.' + d))) return false;
    if (row.secure && u.protocol !== 'https:') return false;
    const p = row.path || '/';
    return u.pathname === p || u.pathname.startsWith(p.endsWith('/') ? p : p + '/');
  }

  // Identyfikator sesji w parametrach adresu strony lub linków wewnętrznych.
  function sessionParams(urls) {
    const found = new Map();
    for (const raw of urls || []) {
      try {
        const u = new URL(raw);
        for (const [k] of u.searchParams) if (URL_SESSION_PARAMS.test(k) && k !== 's') found.set(k, (found.get(k) || 0) + 1);
        if (/;jsessionid=/i.test(u.pathname)) found.set('jsessionid', (found.get('jsessionid') || 0) + 1);
      } catch {
        /* pomijamy */
      }
    }
    return [...found].map(([name, count]) => ({ name, count }));
  }

  /*
   * analyze({cookies, source, url, urls, beforeConsent?}, now) → {
   *   source, rows, counts:{total, first, third, httpOnly, session, byCategory},
   *   headerBytes, findings, perRule, listVersion, listDate }
   */
  function analyze(input, now) {
    input = input || {};
    const source = input.source === 'api' ? 'api' : 'document';
    const url = input.url || '';
    const https = /^https:/i.test(url);
    const rows = (input.cookies || []).map((c) => normalize(c, source, url, now));
    rows.sort((a, b) => (a.first === b.first ? a.name.localeCompare(b.name) : a.first ? -1 : 1));
    const byCategory = {};
    for (const c of IonSEO.CookiePatterns ? IonSEO.CookiePatterns.CATEGORIES : ['unknown']) byCategory[c] = 0;
    const counts = { total: rows.length, first: 0, third: 0, httpOnly: 0, session: 0, byCategory };
    let headerBytes = 0;
    const perRule = new Map();
    for (const r of rows) {
      r.first ? counts.first++ : counts.third++;
      if (r.httpOnly) counts.httpOnly++;
      if (r.session) counts.session++;
      byCategory[r.category] = (byCategory[r.category] || 0) + 1;
      if (sentFor(r, url)) headerBytes += r.size + 2;
      r.findings = auditRow(r, { https });
      for (const f of r.findings) {
        const g = perRule.get(f.id) || { id: f.id, severity: f.severity, msgKey: f.msgKey, params: f.params, names: [] };
        g.names.push(r.name);
        perRule.set(f.id, g);
      }
    }
    const findings = [];
    for (const g of perRule.values()) findings.push({ id: g.id, severity: g.severity, msgKey: 'findCookieRule', params: [{ key: g.msgKey, params: g.params }, g.names.length, g.names.slice(0, 5).join(', ')] });
    if (headerBytes > MAX_HEADER_BYTES) findings.push({ id: 'cki-header-big', severity: 'warning', msgKey: 'findCookieHeaderBig', params: [headerBytes] });
    const sp = sessionParams(input.urls);
    if (sp.length) findings.push({ id: 'cki-url-session', severity: 'warning', msgKey: 'findCookieUrlSession', params: [sp.map((x) => x.name).join(', ')] });
    if (source === 'document') findings.push({ id: 'cki-document-mode', severity: 'info', msgKey: 'findCookieDocumentMode', params: [] });
    return { source, url, rows, counts, headerBytes, urlSession: sp, findings, perRule: [...perRule.values()], listVersion: IonSEO.CookiePatterns ? IonSEO.CookiePatterns.VERSION : 0, listDate: IonSEO.CookiePatterns ? IonSEO.CookiePatterns.DATE : '' };
  }

  // Bez wartości — do migawek, raportów, eksportu „bez wartości”.
  function redact(rows) {
    return (rows || []).map((r) => {
      const o = Object.assign({}, r);
      delete o.value;
      delete o.findings;
      return o;
    });
  }

  // chrome.cookies.Cookie → szczegóły dla chrome.cookies.set (przywrócenie 1:1).
  // v1.7.2 (F-01): URL powstaje WYŁĄCZNIE ze zwalidowanego hosta; niepoprawna domena / ścieżka → null.
  function toSetDetails(c) {
    const host = cleanDomain(String((c && c.domain) || ''));
    const path = cleanPath((c && c.path) || '/');
    if (!host || !path) return null;
    const d = { url: `${c.secure ? 'https' : 'http'}://${urlHost(host)}${path}`, name: String(c.name || ''), value: String(c.value || ''), path, secure: !!c.secure, httpOnly: !!c.httpOnly };
    if (!c.hostOnly && c.domain) d.domain = c.domain;
    if (SAMESITE.includes(c.sameSite)) d.sameSite = c.sameSite;
    if (!c.session && typeof c.expirationDate === 'number') d.expirationDate = c.expirationDate;
    if (c.storeId) d.storeId = c.storeId;
    if (c.partitionKey) d.partitionKey = c.partitionKey;
    return d;
  }

  // Szczegóły dla chrome.cookies.remove (null, gdy domena / ścieżka nie są poprawne).
  function toRemoveDetails(c) {
    const host = cleanDomain(String((c && c.domain) || ''));
    const path = cleanPath((c && c.path) || '/');
    if (!host || !path) return null;
    const d = { url: `${c.secure ? 'https' : 'http'}://${urlHost(host)}${path}`, name: String(c.name || '') };
    if (c.storeId) d.storeId = c.storeId;
    if (c.partitionKey) d.partitionKey = c.partitionKey;
    return d;
  }

  // Ciasteczko należy do serwisu strony (ta sama domena rejestrowa) — jedyny dozwolony zakres zapisu/usuwania.
  // v1.7.2 (F-01): domena musi być poprawną nazwą hosta (cleanDomain) i leżeć w serwisie strony z granicą kropki.
  function inScope(c, pageUrl) {
    const d = cleanDomain(String((c && c.domain) || ''));
    const ph = hostOf(pageUrl).replace(/^\[|\]$/g, '');
    if (!d || !ph) return false;
    const root = site(ph);
    return site(d) === root && (d === root || d.endsWith('.' + root));
  }

  const exportJson = (cookies, pageUrl, when) => ({ format: 'ion-seo-cookies', version: 1, exported: new Date(when || Date.now()).toISOString(), url: pageUrl, cookies: (cookies || []).map((c) => ({ name: c.name, value: c.value, domain: c.domain, hostOnly: !!c.hostOnly, path: c.path || '/', secure: !!c.secure, httpOnly: !!c.httpOnly, sameSite: SAMESITE.includes(c.sameSite) ? c.sameSite : 'unspecified', session: !!c.session, expirationDate: typeof c.expirationDate === 'number' ? c.expirationDate : undefined })) });

  /*
   * validateImport(json, pageUrl) → { ok, cookies:[set details], skipped:[{name, reason}], error }
   * Tylko ciasteczka serwisu bieżącej strony (inny serwis = pominięte),
   * limit 300, nazwa/wartość jako tekst, rozmiar ≤ 4096 B, ścieżka od „/”,
   * SameSite=None wymaga Secure, prefiksy __Host-/__Secure- jak w RFC 6265bis.
   */
  function validateImport(json, pageUrl) {
    let data = json;
    if (typeof json === 'string') {
      try {
        data = JSON.parse(json);
      } catch {
        return { ok: false, error: 'ckiImportBadJson', cookies: [], skipped: [] };
      }
    }
    const list = Array.isArray(data) ? data : data && Array.isArray(data.cookies) ? data.cookies : null;
    if (!list) return { ok: false, error: 'ckiImportBadFormat', cookies: [], skipped: [] };
    if (list.length > IMPORT_LIMIT) return { ok: false, error: 'ckiImportTooMany', cookies: [], skipped: [] };
    const pageHost = hostOf(pageUrl).replace(/^\[|\]$/g, '');
    const cookies = [];
    const skipped = [];
    const domains = [];
    let invalid = 0;
    for (const c of list) {
      const name = c && typeof c.name === 'string' ? c.name : null;
      if (!c || typeof c !== 'object' || name === null || typeof (c.value === undefined ? '' : c.value) !== 'string') {
        skipped.push({ name: name || '?', reason: 'ckiSkipShape' });
        continue;
      }
      if (/[;\s=]/.test(name)) {
        skipped.push({ name, reason: 'ckiSkipName' });
        continue;
      }
      // v1.7.2 (F-01): brak domeny = host strony; wszystko inne musi być poprawną nazwą hosta (a nie np. „bank.pl/.example.com”).
      const domain = c.domain === undefined || c.domain === null || c.domain === '' ? pageHost : c.domain;
      if (!cleanDomain(domain)) {
        skipped.push({ name, reason: 'ckiSkipBadDomain' });
        invalid++;
        continue;
      }
      if (!inScope({ domain }, pageUrl)) {
        skipped.push({ name, reason: 'ckiSkipDomain' });
        continue;
      }
      const path = c.path === undefined || c.path === null || c.path === '' ? '/' : cleanPath(c.path);
      if (!path) {
        skipped.push({ name, reason: 'ckiSkipShape' });
        continue;
      }
      const secure = !!c.secure;
      const sameSite = SAMESITE.includes(c.sameSite) ? c.sameSite : 'unspecified';
      if (sameSite === 'no_restriction' && !secure) {
        skipped.push({ name, reason: 'ckiSkipSameSite' });
        continue;
      }
      if ((/^__Host-/.test(name) && (!secure || path !== '/' || c.hostOnly === false)) || (/^__Secure-/.test(name) && !secure)) {
        skipped.push({ name, reason: 'ckiSkipPrefix' });
        continue;
      }
      if (bytes(name) + bytes(c.value || '') > MAX_COOKIE_BYTES) {
        skipped.push({ name, reason: 'ckiSkipSize' });
        continue;
      }
      const exp = typeof c.expirationDate === 'number' && Number.isFinite(c.expirationDate) ? c.expirationDate : undefined;
      const det = toSetDetails({ name, value: String(c.value || ''), domain, hostOnly: c.hostOnly !== false || /^__Host-/.test(name), path, secure, httpOnly: !!c.httpOnly, sameSite, session: exp === undefined, expirationDate: exp });
      if (!det) {
        skipped.push({ name, reason: 'ckiSkipBadDomain' });
        invalid++;
        continue;
      }
      const host = cleanDomain(domain);
      if (!domains.includes(host)) domains.push(host);
      cookies.push(det);
    }
    return { ok: true, cookies, skipped, invalid, domains };
  }

  IonSEO.Cookies = { cleanDomain, MAX_COOKIE_BYTES, MAX_HEADER_BYTES, LONG_DAYS, IMPORT_LIMIT, bytes, mask, parseDocumentCookie, normalize, auditRow, sentFor, sessionParams, analyze, redact, toSetDetails, toRemoveDetails, inScope, exportJson, validateImport };
})(typeof window !== 'undefined' ? window : self);
