/*
 * Ion SEO — parser i tester robots.txt zgodny z RFC 9309 (F-HTTP-04).
 * Czysta logika (bez DOM i chrome.*).
 *
 * Zasady RFC 9309, które implementujemy:
 *  - grupa = jedna lub więcej kolejnych linii user-agent + reguły; kilka grup
 *    dla tego samego bota łączymy (§2.2.1);
 *  - bot wybiera grupę po DOKŁADNYM tokenie produktu (bez rozróżniania
 *    wielkości liter), w razie braku — grupę „*”; bez żadnej grupy wolno
 *    wszystko (§2.2.1). Boty z kilkoma tokenami (np. Googlebot-Image →
 *    googlebot) sprawdzamy w kolejności z shared/seo/bots.js;
 *  - reguła z najdłuższym dopasowaniem (długość wzorca w oktetach) wygrywa;
 *    przy remisie allow > disallow (§2.2.2); puste „Disallow:” nic nie robi;
 *  - „*” = dowolny ciąg, „$” na końcu = koniec ścieżki (§2.2.3);
 *  - porównanie po normalizacji percent-encoding (znaki spoza ASCII →
 *    UTF-8 %XX, %xx → %XX);
 *  - /robots.txt jest zawsze dozwolony (§2.2.2);
 *  - odpowiedź 4xx = „niedostępny” → wolno wszystko; 5xx / błąd sieci =
 *    „nieosiągalny” → zakaz wszystkiego (§2.3.1.3–4); parsujemy pierwsze
 *    500 KiB (§2.5).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const MAX_BYTES = 500 * 1024;
  // Literówki tolerowane przez Google (oznaczamy je ostrzeżeniem).
  const KEY_ALIASES = {
    'user-agent': 'user-agent', useragent: 'user-agent', 'user_agent': 'user-agent',
    allow: 'allow', disallow: 'disallow', disalow: 'disallow', dissallow: 'disallow', dissalow: 'disallow', disallaw: 'disallow', 'dis-allow': 'disallow',
    sitemap: 'sitemap', 'site-map': 'sitemap', 'crawl-delay': 'crawl-delay',
  };

  function utf8Length(s) {
    return new global.TextEncoder().encode(s).length;
  }

  function clipBytes(s, max) {
    if (utf8Length(s) <= max) return { text: s, clipped: false };
    let lo = 0;
    let hi = s.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (utf8Length(s.slice(0, mid)) <= max) lo = mid;
      else hi = mid - 1;
    }
    return { text: s.slice(0, lo), clipped: true };
  }

  // Token produktu z wartości user-agent: „Googlebot/2.1 (+http…)” → „googlebot”.
  function productToken(value) {
    const v = String(value || '').trim();
    if (v.startsWith('*')) return '*';
    const m = /^[A-Za-z_-]+/.exec(v);
    return m ? m[0].toLowerCase() : '';
  }

  /*
   * parse(text) → { groups:[{agents:[{value, token, line}], rules:[{type, path, line}], crawlDelay, line}],
   *   sitemaps:[{url, line}], warnings:[{code, line, text}], clipped, lines }
   */
  function parse(input) {
    let src = String(input == null ? '' : input);
    if (src.charCodeAt(0) === 0xfeff) src = src.slice(1);
    const { text, clipped } = clipBytes(src, MAX_BYTES);
    const lines = text.split(/\r\n|\r|\n/);
    const groups = [];
    const sitemaps = [];
    const warnings = [];
    let current = null;
    let agentRun = false; // poprzednia istotna linia to user-agent
    lines.forEach((raw, i) => {
      const line = i + 1;
      const body = raw.replace(/#.*$/, '').trim();
      if (!body) return;
      const m = /^([A-Za-z_-]+)\s*:\s*(.*)$/.exec(body);
      if (!m) {
        warnings.push({ code: 'unparsable', line, text: raw.slice(0, 200) });
        return;
      }
      const rawKey = m[1].toLowerCase();
      const key = KEY_ALIASES[rawKey];
      const value = m[2].trim();
      if (!key) {
        warnings.push({ code: 'unknown-key', line, text: raw.slice(0, 200) });
        return;
      }
      if (key !== rawKey) warnings.push({ code: 'key-typo', line, text: raw.slice(0, 200) });
      if (key === 'user-agent') {
        if (!current || !agentRun) {
          current = { agents: [], rules: [], crawlDelay: null, line };
          groups.push(current);
        }
        current.agents.push({ value, token: productToken(value), line });
        agentRun = true;
        return;
      }
      if (key === 'sitemap') {
        if (value) sitemaps.push({ url: value, line });
        return;
      }
      if (!current) {
        agentRun = false;
        warnings.push({ code: 'rule-outside-group', line, text: raw.slice(0, 200) });
        return;
      }
      // v1.6.2 (WL-14): Google ignoruje Crawl-delay — nie rozdziela on grupy User-agent (agentRun zostaje); wartość zapisujemy.
      if (key === 'crawl-delay') {
        current.crawlDelay = value;
        return;
      }
      agentRun = false;
      if (value && !value.startsWith('/') && !value.startsWith('*')) warnings.push({ code: 'rule-no-slash', line, text: raw.slice(0, 200) });
      current.rules.push({ type: key, path: value, line });
    });
    return { groups, sitemaps, warnings, clipped, lines: lines.length };
  }

  // Normalizacja percent-encoding (bez dekodowania znaków zarezerwowanych).
  function normalizePath(s) {
    let out = '';
    const str = String(s || '');
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === '%' && /^[0-9a-f]{2}$/i.test(str.slice(i + 1, i + 3))) {
        out += '%' + str.slice(i + 1, i + 3).toUpperCase();
        i += 2;
        continue;
      }
      const code = str.codePointAt(i);
      // Poza ASCII, znaki sterujące/spacja i znaki, które URL() koduje w ścieżce.
      if (code > 0x7e || code < 0x21 || '"<>`{}|\\^'.includes(ch)) {
        const c = String.fromCodePoint(code);
        out += encodeURIComponent(c);
        if (code > 0xffff) i++;
        continue;
      }
      out += ch;
    }
    return out;
  }

  // Dopasowanie wzorca RFC 9309 (`*` = dowolny ciąg, `$` na końcu = koniec
  // ścieżki) BEZ RegExp: robots.txt i ścieżki pochodzą od strony, a wzorzec
  // „/*a*a*a…b” dawał w regexie wykładnicze nawroty (ReDoS). Zachłanne
  // dopasowanie z jednym punktem powrotu (klasyczny algorytm wildcard) — O(n·m).
  function matches(pattern, path) {
    const anchored = pattern.endsWith('$');
    const p = (anchored ? pattern.slice(0, -1) : pattern).replace(/\*+/g, '*');
    const s = String(path);
    let i = 0; // pozycja w ścieżce
    let j = 0; // pozycja we wzorcu
    let star = -1;
    let mark = 0;
    while (i < s.length) {
      if (j < p.length && p[j] !== '*' && p[j] === s[i]) {
        i++;
        j++;
      } else if (j < p.length && p[j] === '*') {
        star = j++;
        mark = i;
      } else if (j >= p.length && !anchored) {
        return true; // wzorzec wyczerpany = dopasowanie prefiksu
      } else if (star >= 0) {
        j = star + 1;
        i = ++mark;
      } else return false;
    }
    while (j < p.length && p[j] === '*') j++;
    return j >= p.length;
  }

  // Grupa dla bota: pierwszy token z listy, który ma grupę; potem „*”.
  function selectGroup(parsed, tokens) {
    for (const token of (tokens || []).map((x) => String(x).toLowerCase()).concat('*')) {
      const gs = parsed.groups.filter((g) => g.agents.some((a) => a.token === token));
      if (gs.length) {
        return { token, rules: [].concat(...gs.map((g) => g.rules)), lines: gs.map((g) => g.line), crawlDelay: gs.map((g) => g.crawlDelay).find((d) => d) || null };
      }
    }
    return null;
  }

  function pathOf(url) {
    try {
      const u = new URL(url);
      return { path: u.pathname + u.search, pathname: u.pathname };
    } catch {
      const p = String(url || '/');
      return { path: p, pathname: p.replace(/\?.*$/, '') };
    }
  }

  /*
   * test(parsed, url, tokens) → { allowed, reason:'robots-file'|'no-group'|'no-match'|'rule',
   *   group: token|null, rule:{type, path, line}|null }
   */
  function test(parsed, url, tokens) {
    const { path, pathname } = pathOf(url);
    if (pathname === '/robots.txt') return { allowed: true, reason: 'robots-file', group: null, rule: null };
    const g = selectGroup(parsed, tokens);
    if (!g) return { allowed: true, reason: 'no-group', group: null, rule: null };
    const target = normalizePath(path);
    let best = null;
    for (const r of g.rules) {
      if (!r.path) continue; // puste Disallow/Allow = brak reguły
      const pattern = normalizePath(r.path);
      if (!matches(pattern, target)) continue;
      const len = utf8Length(pattern);
      if (!best || len > best.len || (len === best.len && r.type === 'allow' && best.rule.type === 'disallow')) best = { rule: r, len };
    }
    return { allowed: !best || best.rule.type === 'allow', reason: best ? 'rule' : 'no-match', group: g.token, rule: best ? best.rule : null, crawlDelay: g.crawlDelay };
  }

  /*
   * Stan po pobraniu (wynik HttpRead.fetchResource albo null):
   * 'ok' (2xx) | 'unavailable' (4xx → wolno wszystko) |
   * 'unreachable' (odpowiedź 5xx / 429 → zakaz wszystkiego) |
   * 'unknown' (v1.6.1, WL-01: pobranie nie powiodło się po stronie przeglądarki — błąd sieci, CORS po
   * przekierowaniu robots.txt na inny origin, limit czasu, anulowanie; Googlebot za przekierowaniem
   * podąża, więc to NIE jest „zakaz wszystkiego”; werdykt częściowy) | 'not-fetched'.
   */
  function fromFetch(res) {
    if (!res) return { state: 'not-fetched', parsed: null };
    if (!res.ok) return { state: 'unknown', parsed: null, error: res.error || 'network', url: res.url };
    const base = { status: res.status, url: res.url, finalUrl: res.finalUrl, redirected: res.redirected, truncated: !!res.truncated, contentType: (res.headers && res.headers['content-type']) || '' };
    if (res.status >= 200 && res.status < 300) return Object.assign(base, { state: 'ok', parsed: parse(res.text), text: res.text });
    if (res.status === 429 || res.status >= 500) return Object.assign(base, { state: 'unreachable', parsed: null });
    if (res.status >= 400) return Object.assign(base, { state: 'unavailable', parsed: null });
    return Object.assign(base, { state: 'unreachable', parsed: null }); // 1xx/3xx bez celu
  }

  // Wynik dla bota z uwzględnieniem stanu pliku.
  function evaluate(robots, url, tokens) {
    if (!robots || robots.state === 'not-fetched') return { allowed: null, reason: 'not-fetched', group: null, rule: null };
    if (robots.state === 'unavailable') return { allowed: true, reason: 'unavailable', group: null, rule: null };
    if (robots.state === 'unknown') return { allowed: null, reason: 'unknown', group: null, rule: null };
    if (robots.state === 'unreachable') return { allowed: false, reason: 'unreachable', group: null, rule: null };
    return test(robots.parsed, url, tokens);
  }

  IonSEO.RobotsTxt = { MAX_BYTES, parse, productToken, normalizePath, matches, selectGroup, test, fromFetch, evaluate };
})(typeof window !== 'undefined' ? window : self);
