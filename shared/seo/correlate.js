/*
 * Ion SEO — korelacja żądanie → element (F-NET-02, 01 §6.7). Czysta logika
 * bez chrome.* i bez DOM (testowalna w Node), liczona w panelu.
 *
 * Wejście:
 *  records — żądania z hooka (content/main/netHook.js przez mutationLog.js),
 *            z Resource Timing i zrekonstruowane (F-NET-05): {id, kind, method,
 *            url, start, headersAt, end, contentType, body, messages[], source};
 *  items   — elementy z wyniku SSR vs CSR (shared/seo/ssrClassify.js) z id;
 *  info    — {id → {first, t2:[reqId], scripts:[url]}} z MutationObserver.
 *
 * Metody (każda atrybucja ma `method` i `confidence` — UI zawsze je pokazuje):
 *  T1 dopasowanie treści (trzon): liście JSON (bez kluczy i __typename; dla
 *     GraphQL tylko `data`), tekst HTML bez script/style/komentarzy, ciągi z
 *     RSC, wiadomości WS/SSE (każda z własnym czasem). Identyczne ciała są
 *     jednym źródłem. Shingle 3-tokenowe z IDF (df = liczba RÓŻNYCH ciał),
 *     shingle nieobecne w żadnym ciele ważą jak najrzadsze (max IDF), wynik =
 *     pokrycie × wyłączność. Krótkie teksty (< 3 tokeny) i adresy (href/src)
 *     tylko po wartości dokładnej. „Wysoka” wymaga ≥ 2 rzadkich shingli albo
 *     pełnego dopasowania wartości, dominacji (drugi < ½ najlepszego) i
 *     znanego czasu pojawienia się. Warunek czasowy: odpowiedź (nagłówki /
 *     wiadomość) przed pojawieniem się elementu (+50 ms), żądanie wysłane
 *     przed nim.
 *  T3 (v1.4.0, eksperyment) wywołanie odroczone (setTimeout, rAF, MessageChannel…)
 *     z kontekstem żądania — podnosi zgodne T1 o jeden poziom, samo nic nie przypisuje;
 *  T2 synchroniczny handler XHR/WS/SSE (mutacje zrobione w handlerze) —
 *     „wysoka”, o ile treść jej nie przeczy; sprzeczność → „średnia” + konflikt.
 *  T4 okno czasowe — jedyne żądanie z treścią zakończone ≤ 300 ms przed
 *     pojawieniem się elementu, gdy T1 nic nie dało. Zawsze „niska”,
 *     etykieta „zbieżność czasowa” (kandydat, nie dowód).
 *  script-stack (F-NET-06) — skrypt, który wstawił element SEO (stos z
 *     content/main/domHook.js); „średnia” tylko dla skryptu wstawionego
 *     dynamicznie (JSONP) i obecnego w rejestrze, inaczej sama informacja.
 * Uwagi z review DeepSeek (D-58): grupowanie identycznych ciał, max IDF dla
 * nieznanych shingli, adresy po wartości z originem, tylko `data` z GraphQL,
 * T2 nie nadpisuje sprzecznej treści, T4 jako kandydat.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const LIMITS = { leaves: 20000, depth: 40, leafChars: 2000, exactChars: 300, shingles: 400000, items: 20000 };
  const TOL_MS = 50;
  const T4_WINDOW_MS = 300;
  const MIN_SCORE = 0.15;
  const SKIP_KEYS = new Set(['__typename', 'extensions', '__ref', 'cursor', 'pageInfo']);
  const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

  function decodeEntities(s) {
    return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+|#39);/gi, (m, e) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
      }
      return ENTITY[e.toLowerCase()] !== undefined ? ENTITY[e.toLowerCase()] : m;
    });
  }

  function norm(s) {
    return decodeEntities(String(s || ''))
      .normalize('NFC')
      .toLowerCase()
      .replace(/[\s\u00a0]+/g, ' ')
      .trim();
  }

  function tokens(s) {
    return norm(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  }

  function stripHtml(s) {
    return String(s)
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<template[\s\S]*?<\/template>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ');
  }

  // Tekst z fragmentu HTML: kawałki między znacznikami + href/src.
  function htmlLeaves(html, add, addUrl) {
    const clean = stripHtml(html);
    for (const m of clean.matchAll(/\b(?:href|src)\s*=\s*["']([^"']{1,2000})["']/gi)) addUrl(decodeEntities(m[1]));
    const text = clean.replace(/<br\s*\/?>/gi, ' ').split(/<[^>]*>/);
    let block = [];
    for (const piece of text) {
      const t = decodeEntities(piece).replace(/\s+/g, ' ').trim();
      if (t) {
        add(t);
        block.push(t);
      }
    }
    // Cały tekst fragmentu też — element bywa złożony z kilku węzłów.
    if (block.length > 1) add(block.join(' '));
  }

  const LOOKS_HTML = /<([a-z][a-z0-9-]*)\b[^>]*>/i;
  const LOOKS_URL = /^(https?:\/\/|\/(?!\/)|\.\.?\/)[^\s]*$/i;

  /*
   * Liście z jednego ciała: add(text) dla tekstu, addUrl(u) dla adresów.
   * Zwraca rodzaj: json | graphql | jsonp | rsc | html | text | none.
   */
  function extract(body, contentType, url, add, addUrl) {
    const s = String(body || '');
    if (!s.trim()) return 'none';
    const ct = String(contentType || '').toLowerCase();
    let count = 0;
    const leaf = (v) => {
      if (count++ > LIMITS.leaves) return;
      const str = String(v).slice(0, LIMITS.leafChars);
      if (LOOKS_URL.test(str.trim())) addUrl(str.trim());
      if (LOOKS_HTML.test(str)) htmlLeaves(str, add, addUrl);
      else add(str);
    };
    const walk = (v, depth) => {
      if (depth > LIMITS.depth || count > LIMITS.leaves) return;
      if (typeof v === 'string') leaf(v);
      else if (typeof v === 'number' && Number.isFinite(v)) add(String(v), true);
      else if (Array.isArray(v)) for (const x of v) walk(x, depth + 1);
      else if (v && typeof v === 'object') {
        // Wartości prymitywne obiektu razem (np. „nazwa + cena” w jednym <li>).
        const prim = [];
        for (const [k, x] of Object.entries(v)) {
          if (SKIP_KEYS.has(k)) continue;
          if (typeof x === 'string' && !LOOKS_URL.test(x.trim()) && !LOOKS_HTML.test(x)) prim.push(x);
          else if (typeof x === 'number' && Number.isFinite(x)) prim.push(String(x));
          walk(x, depth + 1);
        }
        if (prim.length > 1) add(prim.join(' '));
      }
    };
    const tryJson = (text) => {
      try {
        return { ok: true, v: JSON.parse(text) };
      } catch {
        return { ok: false };
      }
    };
    const trimmed = s.trim();
    // JSONP: callback({...}) — bez regexu z leniwą grupą (ReDoS na długich
    // ciągach spacji w ciele odpowiedzi strony): prefiks kotwiczony, koniec
    // przez lastIndexOf. Ten sam kształt wyniku co RegExp.exec ([, środek]).
    const jsonp = (() => {
      const head = /^[\w$.]+\s*\(/.exec(trimmed);
      if (!head) return null;
      let end = trimmed.length;
      if (trimmed[end - 1] === ';') end--;
      while (end > 0 && /\s/.test(trimmed[end - 1])) end--;
      if (trimmed[end - 1] !== ')') return null;
      return [trimmed, trimmed.slice(head[0].length, end - 1).trim()];
    })();
    if (/json|graphql/.test(ct) || /^[[{]/.test(trimmed)) {
      const j = tryJson(trimmed);
      if (j.ok) {
        const gql = j.v && typeof j.v === 'object' && !Array.isArray(j.v) && 'data' in j.v && (/graphql/i.test(url || '') || 'errors' in j.v || /graphql/.test(ct));
        walk(gql ? j.v.data : j.v, 0);
        return gql ? 'graphql' : 'json';
      }
      // NDJSON
      const lines = trimmed.split(/\n+/).map(tryJson);
      if (lines.length > 1 && lines.every((l) => l.ok)) {
        for (const l of lines) walk(l.v, 0);
        return 'json';
      }
    }
    if (jsonp && /^[[{"]/.test(jsonp[1])) {
      const j = tryJson(jsonp[1]);
      if (j.ok) {
        walk(j.v, 0);
        return 'jsonp';
      }
    }
    if (/x-component/.test(ct) || /^\d+:[A-Z["$]/m.test(trimmed)) {
      // RSC (flight): ciągi w cudzysłowach bez referencji modułów.
      for (const m of trimmed.matchAll(/"((?:[^"\\]|\\.){4,2000})"/g)) {
        let v;
        try {
          v = JSON.parse(`"${m[1]}"`);
        } catch {
          continue;
        }
        if (/^\$|static\/chunks|\.js$|^[A-Z]{1,3}\d*$/.test(v)) continue;
        leaf(v);
      }
      return 'rsc';
    }
    if (/html|xml/.test(ct) || /^</.test(trimmed)) {
      htmlLeaves(trimmed, add, addUrl);
      return 'html';
    }
    if (/javascript|ecmascript/.test(ct)) return 'none'; // kod skryptu to nie treść
    for (const line of trimmed.split(/\n+/)) if (line.trim()) leaf(line);
    return 'text';
  }

  function canonUrl(u, base) {
    try {
      const x = new URL(String(u).trim(), base || undefined);
      if (!/^https?:$/.test(x.protocol)) return null;
      x.hash = '';
      return x.origin.toLowerCase() + x.pathname.replace(/\/+$/, '') + x.search;
    } catch {
      return null;
    }
  }

  function hashStr(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
    return h.toString(16) + ':' + s.length;
  }

  // Jednostki treści rekordu: ciało albo pojedyncze wiadomości WS/SSE.
  function units(r) {
    if (r.messages && r.messages.length) return r.messages.filter((m) => typeof m.data === 'string').map((m) => ({ body: m.data, t: m.t, ct: '' }));
    if (typeof r.body === 'string') return [{ body: r.body, t: r.headersAt !== undefined && r.headersAt !== null ? r.headersAt : r.end, ct: r.contentType }];
    return [];
  }

  /*
   * Indeks źródeł. Źródło = różna treść (identyczne ciała, np. powtórzony
   * prefetch, łączymy; czas = najwcześniejszy).
   */
  function buildIndex(records, opts = {}) {
    const base = opts.baseUrl || null;
    const sources = [];
    const byHash = new Map();
    const shingles = new Map(); // shingle → Map(srcIdx → minT)
    const exact = new Map(); // wartość → Map(srcIdx → minT)
    let shingleCount = 0;
    const put = (map, k, idx, t) => {
      let m = map.get(k);
      if (!m) {
        m = new Map();
        map.set(k, m);
      }
      const cur = m.get(idx);
      if (cur === undefined || (t !== null && (cur === null || t < cur))) m.set(idx, t);
    };
    for (const r of records || []) {
      for (const u of units(r)) {
        const h = hashStr(u.body);
        let idx = byHash.get(h);
        const t = typeof u.t === 'number' ? u.t : null;
        if (idx === undefined) {
          idx = sources.length;
          byHash.set(h, idx);
          sources.push({ ids: [r.id], kind: null, t, start: typeof r.start === 'number' ? r.start : null, leaves: 0 });
          const src = sources[idx];
          src.kind = extract(u.body, u.ct || r.contentType, r.url, (text, isNum) => {
            const n = norm(text);
            if (!n) return;
            src.leaves++;
            const tk = tokens(n);
            if (n.length <= LIMITS.exactChars && (n.length >= 2 || isNum)) {
              put(exact, 'v:' + n, idx, t);
              const joined = tk.join(' ');
              if (joined && joined !== n) put(exact, 'v:' + joined, idx, t);
            }
            for (let i = 0; i + 3 <= tk.length && shingleCount < LIMITS.shingles; i++) {
              put(shingles, tk.slice(i, i + 3).join(' '), idx, t);
              shingleCount++;
            }
          }, (url) => {
            const c = canonUrl(url, base);
            if (c) put(exact, 'u:' + c, idx, t);
          });
        } else {
          const src = sources[idx];
          if (!src.ids.includes(r.id)) src.ids.push(r.id);
          if (t !== null && (src.t === null || t < src.t)) src.t = t;
          if (typeof r.start === 'number' && (src.start === null || r.start < src.start)) src.start = r.start;
        }
      }
    }
    return { sources, shingles, exact, N: sources.length, truncated: shingleCount >= LIMITS.shingles };
  }

  // Źródło dopuszczalne czasowo dla elementu, który pojawił się w `first`.
  function timeOk(src, t, first) {
    if (first === null || first === undefined) return true;
    if (src.start !== null && src.start > first + TOL_MS) return false;
    return t === null || t <= first + TOL_MS;
  }

  function idf(index, df) {
    return Math.log(1 + index.N / Math.max(1, df));
  }

  // T1 dla tekstu: {idx → {score, rare, matched}}.
  function scoreText(index, text, first) {
    const tk = tokens(text);
    const out = new Map();
    if (!index.N || !tk.length) return { out, tokens: tk.length, mode: 'none' };
    const full = norm(text);
    const exactHit = full.length <= LIMITS.exactChars ? index.exact.get('v:' + full) : null;
    if (tk.length < 3) {
      if (!exactHit || full.length < 4) return { out, tokens: tk.length, mode: 'exact' };
      const ok = [...exactHit].filter(([idx, t]) => timeOk(index.sources[idx], t, first));
      for (const [idx] of ok) out.set(idx, { score: 1 / ok.length, rare: 0, exact: true, df: ok.length });
      return { out, tokens: tk.length, mode: 'exact' };
    }
    const seen = new Set();
    const maxW = idf(index, 1);
    let total = 0;
    const acc = new Map();
    for (let i = 0; i + 3 <= tk.length; i++) {
      const sh = tk.slice(i, i + 3).join(' ');
      if (seen.has(sh)) continue;
      seen.add(sh);
      const post = index.shingles.get(sh);
      const ok = post ? [...post].filter(([idx, t]) => timeOk(index.sources[idx], t, first)) : [];
      const w = ok.length ? idf(index, ok.length) : maxW;
      total += w;
      for (const [idx] of ok) {
        const a = acc.get(idx) || { w: 0, excl: 0, n: 0, rare: 0 };
        a.w += w;
        a.excl += 1 / ok.length;
        a.n++;
        if (ok.length <= 2) a.rare++;
        acc.set(idx, a);
      }
    }
    for (const [idx, a] of acc) {
      const coverage = a.w / total;
      const exclusivity = a.excl / a.n;
      const isExact = !!(exactHit && exactHit.has(idx));
      out.set(idx, { score: Math.min(1, coverage * exclusivity), rare: a.rare, exact: isExact, coverage, exclusivity, df: null });
    }
    const best = Math.max(0, ...[...out.values()].map((x) => x.score));
    if (best < 0.5) {
      const lc = leafCover(index, tk, first);
      if (lc.size) {
        for (const [idx, v] of lc) if (!out.has(idx) || out.get(idx).score < v.score) out.set(idx, v);
        return { out, tokens: tk.length, shingles: seen.size, mode: 'leaves' };
      }
    }
    return { out, tokens: tk.length, shingles: seen.size, mode: 'shingles' };
  }

  /*
   * Pokrycie liśćmi: blok złożony z kilku krótkich wartości (menu z nazw,
   * „nazwa + cena”) — okna do 8 tokenów, które są CAŁYMI wartościami w
   * odpowiedzi. Wynik = pokryte tokeny / wszystkie × średnia wyłączność;
   * zawsze co najwyżej „średnia”.
   */
  function leafCover(index, tk, first) {
    const per = new Map(); // idx → {covered:Set, excl:[]}
    for (let i = 0; i < tk.length; i++) {
      for (let j = Math.min(tk.length, i + 8); j > i; j--) {
        const k = tk.slice(i, j).join(' ');
        if (k.length < 3) continue;
        const post = index.exact.get('v:' + k);
        if (!post) continue;
        const ok = [...post].filter(([idx, t]) => timeOk(index.sources[idx], t, first));
        for (const [idx] of ok) {
          const p = per.get(idx) || { covered: new Set(), excl: [] };
          let added = 0;
          for (let x = i; x < j; x++) if (!p.covered.has(x)) {
            p.covered.add(x);
            added++;
          }
          if (added) p.excl.push(1 / ok.length);
          per.set(idx, p);
        }
        if (ok.length) break;
      }
    }
    const out = new Map();
    for (const [idx, p] of per) {
      const excl = p.excl.reduce((a, b) => a + b, 0) / p.excl.length;
      out.set(idx, { score: Math.min(1, (p.covered.size / tk.length) * excl), rare: 0, exact: false, leaves: p.excl.length, df: null, cover: true });
    }
    return out;
  }

  function scoreUrl(index, u, base, first) {
    const c = canonUrl(u, base);
    const out = new Map();
    const post = c ? index.exact.get('u:' + c) : null;
    if (!post) return out;
    const ok = [...post].filter(([idx, t]) => timeOk(index.sources[idx], t, first));
    for (const [idx] of ok) out.set(idx, { score: 1 / ok.length, df: ok.length });
    return out;
  }

  const RANK = { high: 3, medium: 2, low: 1 };
  const capConf = (c, max) => (RANK[c] > RANK[max] ? max : c);

  // Najlepsze źródło T1 elementu (tekst + atrybuty) z pewnością.
  function t1(index, item, first, base) {
    const fields = [];
    // Tekst do dopasowania: item.text (np. surowy JSON-LD z PageScan) albo
    // wartość z SSR vs CSR; obraz — alt, a adres osobno.
    const text = typeof item.text === 'string' ? (item.kind === 'jsonld' ? jsonldText(item.text) : item.text) : item.kind === 'image' ? item.alt || '' : item.kind === 'canonical' || item.kind === 'hreflang' ? '' : item.value;
    if (text) fields.push({ attr: item.kind === 'image' ? 'alt' : 'text', res: scoreText(index, text, first) });
    const urls = [];
    if (item.kind === 'link' && item.href) urls.push(['href', item.href]);
    if (item.kind === 'image' && item.value) urls.push(['src', item.value]);
    if ((item.kind === 'canonical' || item.kind === 'hreflang') && item.value) urls.push(['href', item.value]);
    const urlRes = urls.map(([attr, u]) => ({ attr, res: scoreUrl(index, u, base, first) }));
    const textRes = fields[0] ? fields[0].res : null;
    const ranked = textRes ? [...textRes.out].sort((a, b) => b[1].score - a[1].score) : [];
    let best = ranked[0];
    let attr = fields[0] ? fields[0].attr : 'text';
    let viaUrl = false;
    if (!best || best[1].score < MIN_SCORE) {
      // Sam adres (href/src) — nigdy „wysoka” (link nawigacji bywa w wielu odpowiedziach).
      for (const f of urlRes) {
        const r = [...f.res].sort((a, b) => b[1].score - a[1].score)[0];
        if (r && (!best || r[1].score > best[1].score)) {
          best = r;
          attr = f.attr;
          viaUrl = true;
        }
      }
    }
    if (!best || best[1].score < MIN_SCORE) return null;
    const [idx, s] = best;
    const second = viaUrl ? 0 : ranked.find((x) => x[0] !== idx);
    const secondScore = second ? second[1].score : 0;
    const dominant = secondScore < 0.5 * s.score;
    let conf = s.score >= 0.8 ? 'high' : s.score >= 0.5 ? 'medium' : 'low';
    if (conf === 'high' && (!dominant || !(s.rare >= 2 || s.exact))) conf = 'medium';
    if (!dominant && conf === 'medium' && s.score < 0.65) conf = 'low';
    if (viaUrl || attr === 'alt') conf = capConf(conf, 'medium');
    if (textRes && textRes.mode === 'exact') conf = capConf(conf, s.df > 1 ? 'low' : 'medium');
    if (s.cover) conf = capConf(conf, 'medium');
    if (first === null || first === undefined) conf = capConf(conf, 'medium');
    // Atrybut wskazuje na to samo źródło — wzmacnia, na inne — konflikt.
    const conflicts = [];
    let support = false;
    if (!viaUrl) {
      for (const f of urlRes) {
        const r = [...f.res].sort((a, b) => b[1].score - a[1].score)[0];
        if (!r) continue;
        if (r[0] === idx) support = true;
        else conflicts.push({ attr: f.attr, requestId: index.sources[r[0]].ids[0] });
      }
    }
    return { idx, score: Math.round(s.score * 100) / 100, confidence: conf, attr, dominant, support, conflicts, rare: s.rare || 0, exact: !!s.exact, second: Math.round(secondScore * 100) / 100 };
  }

  // JSON-LD: wartości bez kluczy schema (@type, @context).
  function jsonldText(raw) {
    try {
      const out = [];
      const walk = (v) => {
        if (typeof v === 'string') {
          if (!/^https?:\/\/schema\.org/i.test(v)) out.push(v);
        } else if (typeof v === 'number') out.push(String(v));
        else if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (k !== '@context' && k !== '@type') walk(x);
      };
      walk(JSON.parse(raw));
      return out.join(' ');
    } catch {
      return String(raw || '');
    }
  }

  const CONTENT_KINDS = new Set(['fetch', 'xhr', 'ws', 'sse', 'script', 'resource']);

  /*
   * correlate({records, items, info, baseUrl}) →
   *   {items: [{id, kind, origin, first, attribution|null, scripts, candidates}],
   *    byRequest: {reqId → [itemId]}, stats}
   * Elementy do atrybucji: klasy „CSR dodany” i „SSR zmieniony” (01 §6.7);
   * pozostałe dostają tylko czas (oś czasu F-SSR-05).
   */
  function correlate({ records = [], items = [], info = {}, baseUrl = null, scriptRecords = [] } = {}) {
    const index = buildIndex(records, { baseUrl });
    const recById = new Map(records.map((r) => [r.id, r]));
    const dynScripts = new Map();
    for (const r of records) if (r.kind === 'script' && r.dynamic) dynScripts.set(canonUrl(r.url, baseUrl), r.id);
    for (const s of scriptRecords) if (s && !s.parser && s.id) dynScripts.set(canonUrl(s.url, baseUrl), s.id);
    const out = [];
    const byRequest = {};
    const stats = { total: 0, attributed: 0, byMethod: {}, byConfidence: { high: 0, medium: 0, low: 0 } };
    const link = (reqId, itemId) => {
      (byRequest[reqId] = byRequest[reqId] || []).push(itemId);
    };
    for (const it of items.slice(0, LIMITS.items)) {
      if (!it) continue;
      // Singletony (title, meta, canonical) nie mają id elementu — klucz syntetyczny.
      const key = it.id || `${it.kind}:${it.key || ''}:${it.value || ''}`;
      const inf = info[key] || {};
      const first = typeof inf.first === 'number' ? inf.first : null;
      const row = { id: key, elementId: it.id || null, key: it.key || null, kind: it.kind, origin: it.origin, value: it.value, first, via: inf.via || null, attribution: null, scripts: Array.isArray(inf.scripts) ? inf.scripts : [], candidates: [] };
      const eligible = it.origin === 'csr-added' || it.origin === 'ssr-modified';
      if (eligible) {
        stats.total++;
        let att = null;
        const m1 = t1(index, it, first, baseUrl);
        if (m1) att = { requestId: index.sources[m1.idx].ids[0], also: index.sources[m1.idx].ids.slice(1), method: 'T1-content', confidence: m1.confidence, score: m1.score, attr: m1.attr, evidence: { rare: m1.rare, exact: m1.exact, second: m1.second, support: m1.support }, conflicts: m1.conflicts };
        // T2: handler żądania wykonał mutację.
        const t2 = (Array.isArray(inf.t2) ? inf.t2 : []).filter((id) => recById.has(id));
        if (t2.length === 1) {
          const rid = t2[0];
          const agrees = att && (att.requestId === rid || (att.also || []).includes(rid));
          if (!att || att.confidence !== 'high' || agrees) {
            const conflicts = att && !agrees ? [{ method: 'T1-content', requestId: att.requestId }] : [];
            att = { requestId: rid, also: [], method: 'T2-sync', confidence: 'high', score: 1, attr: 'text', evidence: { t1: agrees ? att.score : null }, conflicts };
          } else {
            att.confidence = 'medium';
            att.conflicts = att.conflicts.concat([{ method: 'T2-sync', requestId: rid }]);
          }
        } else if (t2.length > 1 && att) att.evidence.t2 = t2;
        // T3 (v1.4.0, eksperyment D-144): wywołanie odroczone z kontekstem żądania.
        // Tylko PODNOSI pewność zgodnego T1 o jeden poziom; samo nie przypisuje.
        const t3 = (Array.isArray(inf.t3) ? inf.t3 : []).filter((id) => recById.has(id));
        // Po T2: T3 nie może zablokować silniejszego T2 (review v1.4.0); dotyczy tylko przypisań T1.
        if (att && att.method === 'T1-content' && t3.length === 1) {
          const rid = t3[0];
          if (att.requestId === rid || (att.also || []).includes(rid)) {
            const up = { low: 'medium', medium: 'high' }[att.confidence];
            att.evidence.t3 = rid;
            if (up) {
              att.evidence.t3Raised = att.confidence;
              att.confidence = up;
              stats.t3Raised = (stats.t3Raised || 0) + 1;
            }
          } else att.evidence.t3Conflict = rid;
        }
        // script-stack: dynamiczny <script> (JSONP), który wstawił element.
        if (!att && row.scripts.length) {
          for (const u of row.scripts) {
            const rid = dynScripts.get(canonUrl(u, baseUrl));
            if (rid) {
              att = { requestId: rid, also: [], method: 'script-stack', confidence: 'medium', score: null, attr: 'text', evidence: { script: u }, conflicts: [] };
              break;
            }
          }
        }
        // T4: zbieżność czasowa — jedyne żądanie z treścią tuż przed elementem.
        if (!att && first !== null) {
          const near = records.filter((r) => CONTENT_KINDS.has(r.kind) && r.kind !== 'script' && typeof r.end === 'number' && r.end <= first + TOL_MS && r.end >= first - T4_WINDOW_MS && !r.error);
          if (near.length === 1) att = { requestId: near[0].id, also: [], method: 'T4-time', confidence: 'low', score: null, attr: 'text', evidence: { ms: Math.round(first - near[0].end) }, conflicts: [] };
          else if (near.length > 1) row.candidates = near.slice(0, 5).map((r) => r.id);
        }
        if (att) {
          row.attribution = att;
          stats.attributed++;
          stats.byMethod[att.method] = (stats.byMethod[att.method] || 0) + 1;
          stats.byConfidence[att.confidence]++;
          link(att.requestId, key);
        }
      }
      out.push(row);
    }
    return { items: out, byRequest, stats, index: { sources: index.sources.length, truncated: index.truncated } };
  }

  // Fragment odpowiedzi z dopasowaniem (karta „Skąd pochodzi ten element”).
  function excerpt(record, text, max = 240) {
    const body = record && (typeof record.body === 'string' ? record.body : (record.messages || []).map((m) => m.data || '').join('\n'));
    if (!body) return null;
    const tk = tokens(text).slice(0, 6);
    const lower = body.toLowerCase();
    for (let n = Math.min(3, tk.length); n >= 1; n--) {
      for (let i = 0; i + n <= tk.length; i++) {
        const probe = tk.slice(i, i + n).join(' ');
        if (probe.length < 3) continue;
        const at = lower.indexOf(probe);
        if (at >= 0) {
          const from = Math.max(0, at - Math.floor(max / 3));
          return { text: (from > 0 ? '…' : '') + body.slice(from, from + max) + (from + max < body.length ? '…' : ''), at: at - from + (from > 0 ? 1 : 0), length: probe.length };
        }
      }
    }
    return { text: body.slice(0, max) + (body.length > max ? '…' : ''), at: -1, length: 0 };
  }

  const itemKey = (it) => it.id || `${it.kind}:${it.key || ''}:${it.value || ''}`;

  /*
   * Przygotowanie wejścia z wyniku SSR vs CSR i danych content scriptu:
   *  - JSON-LD dostaje surowy tekst z PageScan (jsonld: [{id, raw}]);
   *  - singletony z <head> (title, meta, canonical) — czas i skrypt z
   *    `heads` (mutationLog.headInfo) parowane po rodzaju, kluczu, wartości.
   */
  function run({ records = [], ssrItems = [], info = {}, heads = [], jsonld = [], baseUrl = null, scripts = [] } = {}) {
    const raw = new Map(jsonld.map((j) => [j.id, j.raw]));
    const items = ssrItems
      .filter((it) => it.origin !== 'ssr-removed')
      .map((it) => (it.kind === 'jsonld' && raw.has(it.id) ? Object.assign({}, it, { text: raw.get(it.id) }) : it));
    const merged = Object.assign({}, info);
    for (const it of items) {
      if (it.id || !['title', 'meta', 'canonical'].includes(it.kind)) continue;
      const h = heads.find((x) => x.kind === it.kind && (it.kind !== 'meta' || x.key === String(it.key || '').toLowerCase()) && norm(x.value) === norm(it.value));
      if (h) merged[itemKey(it)] = h;
    }
    return correlate({ records, items, info: merged, baseUrl, scriptRecords: scripts });
  }

  IonSEO.Correlate = {
    run,
    itemKey, LIMITS, TOL_MS, T4_WINDOW_MS, norm, tokens, extract, buildIndex, scoreText, canonUrl, correlate, excerpt, jsonldText };
})(typeof window !== 'undefined' ? window : self);
