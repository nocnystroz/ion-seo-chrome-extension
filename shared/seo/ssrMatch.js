/*
 * Ion SEO — SSR vs CSR, część 1: sprowadzenie surowego HTML-u (re-fetch,
 * DOMParser) i wyrenderowanego DOM-u (PageScan + bloki tekstu) do tej samej
 * struktury oraz narzędzia dopasowania (01 §6.4, F-SSR-02).
 *
 * Czysta logika, bez chrome.*. Surowy dokument z DOMParser jest bezwładny:
 * skrypty się nie wykonują, flaga scripting jest wyłączona, więc <noscript>
 * parsuje się jako znaczniki (pula „noscript”), a <template> trzyma treść w
 * template.content (pula „streamed”, podobnie jak ukryte kontenery
 * strumieniowania React `div[hidden][id^="S:"]`).
 *
 * Struktura strony (Side):
 *   { singles:[{key, value}], hreflang:[{lang, href}],
 *     headings:[{id, level, text, pool}], links:[{id, href, anchor, rel, internal, pool}],
 *     images:[{id, aliases[], primary, alt, pool}], jsonld:[{id, raw, nodes[], parseError, pool}],
 *     blocks:[{id, tag, text, hidden, pool}], data:{segments[], sources[]} (tylko raw),
 *     stylesheets, charset, gtm (tylko raw) }
 * pool: 'main' | 'streamed' | 'noscript' (rendered zawsze 'main').
 *
 * Korpus „danych JS” (klasa tylko-dane-JS) budujemy WYŁĄCZNIE ze znanych
 * korzeni (uwaga z review DeepSeek, 2026-12-20): script#__NEXT_DATA__,
 * <script type="application/json">, self.__next_f.push (RSC),
 * window.__NUXT__ / __INITIAL_STATE__ / __APOLLO_STATE__ / __PRELOADED_STATE__
 * / __remixContext. Dowolne literały z innych skryptów (analityka, konfiguracja)
 * nie trafiają do korpusu — inaczej tłumaczenia i konfiguracja dawałyby
 * fałszywe „tylko-dane-JS”. Bierzemy wartości, nie klucze.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const LIMITS = { blocks: 20000, blockChars: 20000, segments: 50000, segmentChars: 20000, dataDepth: 3, jsonld: 50 };
  // Tagi „w linii” — ta sama lista co w content/pageScan.js (test pilnuje równości).
  const INLINE = new Set(['A', 'ABBR', 'B', 'BDI', 'BDO', 'BIG', 'CITE', 'CODE', 'DATA', 'DEL', 'DFN', 'EM', 'FONT', 'I', 'INS', 'KBD', 'LABEL', 'MARK', 'NOBR', 'Q', 'S', 'SAMP', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'TT', 'U', 'VAR']);
  const SKIP = new Set(['SCRIPT', 'STYLE', 'SVG', 'IFRAME', 'OBJECT', 'CANVAS']);
  const HEADING_RE = /^h[1-6]$/i;
  const STATE_RE = /\b(?:window\.|self\.)?(__NUXT__|__INITIAL_STATE__|__APOLLO_STATE__|__PRELOADED_STATE__|__remixContext|__reactRouterContext)\s*=/;
  const SINGLE_META = /^(description|robots|googlebot|bingbot|og:.+|twitter:.+)$/;

  // ---------- normalizacja i tokeny ----------
  function norm(s) {
    let v = String(s === null || s === undefined ? '' : s);
    try {
      v = v.normalize('NFC');
    } catch {
      /* stary silnik */
    }
    return v.replace(/[\s\u00a0\u200b]+/g, ' ').trim();
  }

  function tokens(s) {
    return norm(s).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  }

  function shingles(toks, n = 5) {
    if (toks.length < n) return [];
    const out = [];
    for (let i = 0; i + n <= toks.length; i++) out.push(toks.slice(i, i + n).join(' '));
    return out;
  }

  function jaccard(a, b) {
    const A = new Set(a);
    const B = new Set(b);
    if (!A.size && !B.size) return 1;
    let inter = 0;
    for (const x of A) if (B.has(x)) inter++;
    return inter / (A.size + B.size - inter);
  }

  function absUrl(href, base) {
    if (href === null || href === undefined) return null;
    try {
      return new URL(String(href).trim(), base).href;
    } catch {
      return String(href);
    }
  }

  function firstSrcset(v) {
    const first = String(v || '').split(',')[0].trim().split(/\s+/)[0];
    return first || null;
  }

  function sameHost(url, base) {
    try {
      return new URL(url).hostname.replace(/^www\./, '') === new URL(base).hostname.replace(/^www\./, '');
    } catch {
      return false;
    }
  }

  // ---------- JSON-LD: kanoniczny hash węzła ----------
  function canon(v) {
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
    if (typeof v === 'string') return JSON.stringify(norm(v));
    return JSON.stringify(v);
  }

  function hash(s) {
    // FNV-1a 32-bit — wystarcza do porównań w obrębie jednej strony.
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16);
  }

  // Węzły bloku JSON-LD: @graph spłaszczony, tablica rozwinięta. Klucz węzła:
  // @id, inaczej @type (+ name), inaczej indeks.
  function jsonldNodes(raw) {
    let data;
    try {
      data = JSON.parse(IonSEO.Schema ? IonSEO.Schema.cleanRaw(raw) : raw);
    } catch {
      return { nodes: [], parseError: true, text: norm(raw) };
    }
    const list = [];
    const push = (n) => {
      if (Array.isArray(n)) n.forEach(push);
      else if (n && typeof n === 'object' && Array.isArray(n['@graph'])) {
        const ctx = n['@context'];
        n['@graph'].forEach((g) => push(g && typeof g === 'object' && ctx && !g['@context'] ? Object.assign({ '@context': ctx }, g) : g));
      } else if (n && typeof n === 'object') list.push(n);
    };
    push(data);
    const nodes = list.map((n, i) => {
      const type = [].concat(n['@type'] || []).join(',');
      return { key: n['@id'] ? `id:${n['@id']}` : type ? `type:${type}:${norm(n.name || '')}` : `idx:${i}`, type, hash: hash(canon(n)) };
    });
    return { nodes, parseError: false, text: norm(raw) };
  }

  // ---------- korpus danych JS ----------
  function stripTags(s) {
    return /<[a-z!/]/i.test(s) ? s.replace(/<[^>]*>/g, ' ') : s;
  }

  // Wartości tekstowe z obiektu JSON (bez kluczy); napisy wyglądające na JSON
  // (RSC: `1:["$","h2",…]`) rozwijamy rekurencyjnie do LIMITS.dataDepth.
  function jsonLeaves(v, out, depth) {
    if (out.length >= LIMITS.segments) return;
    if (typeof v === 'string') {
      const s = v.trim();
      const m = /^(?:[0-9a-z]{1,6}:)?([[{][\s\S]*)$/i.exec(s);
      if (m && depth < LIMITS.dataDepth) {
        try {
          jsonLeaves(JSON.parse(m[1]), out, depth + 1);
          return;
        } catch {
          /* zwykły tekst */
        }
      }
      // Kilka linii RSC w jednym napisie („0:…\n1:…”).
      if (depth < LIMITS.dataDepth && /\n[0-9a-z]{1,6}:[[{"]/i.test(s)) {
        for (const line of s.split('\n')) if (line.trim()) jsonLeaves(line, out, depth + 1);
        return;
      }
      const text = norm(stripTags(s));
      if (text && /[\p{L}]/u.test(text)) out.push(text.slice(0, LIMITS.segmentChars));
    } else if (Array.isArray(v)) {
      for (const x of v) jsonLeaves(x, out, depth);
    } else if (v && typeof v === 'object') {
      for (const k of Object.keys(v)) jsonLeaves(v[k], out, depth);
    }
  }

  // Literały "…" z kodu JS (bez kluczy obiektów: literał przed „:”).
  function stringLiterals(code) {
    const out = [];
    const re = /"((?:[^"\\\n]|\\.)*)"(\s*:)?/g;
    for (let m = re.exec(code); m; m = re.exec(code)) {
      if (m[2]) continue;
      try {
        out.push(JSON.parse(`"${m[1]}"`));
      } catch {
        /* niepoprawny literał */
      }
      if (out.length >= LIMITS.segments) break;
    }
    return out;
  }

  function dataCorpus(doc) {
    const segments = [];
    const sources = [];
    for (const s of doc.querySelectorAll('script')) {
      const type = String(s.getAttribute('type') || '').trim().toLowerCase();
      const code = String(s.textContent || '');
      if (!code.trim() || type === 'application/ld+json') continue;
      if (s.id === '__NEXT_DATA__' || type === 'application/json') {
        const kind = s.id === '__NEXT_DATA__' ? 'next-data' : s.id === '__NUXT_DATA__' ? 'nuxt-data' : 'json-island';
        try {
          jsonLeaves(JSON.parse(code), segments, 0);
          sources.push({ kind, name: s.id || '', bytes: code.length });
        } catch {
          sources.push({ kind, name: s.id || '', bytes: code.length, error: true });
        }
        continue;
      }
      if (type && !/(^|\/)(javascript|ecmascript|module)$/.test(type)) continue;
      if (/self\.__next_f\.push\s*\(/.test(code)) {
        const n = segments.length;
        for (const lit of stringLiterals(code)) jsonLeaves(lit, segments, 0);
        const prev = sources.find((x) => x.kind === 'rsc');
        if (prev) {
          prev.count++;
          prev.bytes += code.length;
        } else sources.push({ kind: 'rsc', name: 'self.__next_f', bytes: code.length, count: 1, segments: segments.length - n });
        continue;
      }
      const st = STATE_RE.exec(code);
      if (st) {
        const after = code.slice(st.index + st[0].length).trim().replace(/;\s*$/, '');
        let parsed = false;
        try {
          jsonLeaves(JSON.parse(after), segments, 0);
          parsed = true;
        } catch {
          for (const lit of stringLiterals(after)) jsonLeaves(lit, segments, 0);
        }
        sources.push({ kind: st[1] === '__NUXT__' ? 'nuxt' : 'state', name: st[1], bytes: code.length, json: parsed });
      }
    }
    return { segments: segments.slice(0, LIMITS.segments), sources };
  }

  // ---------- bloki tekstu (jak content/pageScan.js scanText) ----------
  // flow (opcjonalnie): teksty WSZYSTKICH bloków puli „main” z nagłówkami, w
  // kolejności dokumentu — wejście diffu treści (F-SSR-04).
  function blocksOf(root, pool, out, isStreamedEl, flow) {
    const order = [];
    const byBlock = new Map();
    const blockOf = (node, stop) => {
      let el = node.parentElement;
      while (el && el !== stop && INLINE.has(el.tagName.toUpperCase()) && el.parentElement && el.parentElement !== stop) el = el.parentElement;
      return el || null;
    };
    const walk = (node, curPool, stop) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 3) {
          const v = child.nodeValue;
          if (!v || !v.trim()) continue;
          const block = blockOf(child, stop) || stop;
          if (!block || !block.tagName) continue;
          let rec = byBlock.get(block);
          if (!rec) {
            if (order.length + out.length >= LIMITS.blocks) return;
            rec = { el: block, parts: [], pool: curPool };
            byBlock.set(block, rec);
            order.push(rec);
          }
          rec.parts.push(v);
        } else if (child.nodeType === 1) {
          const tag = child.tagName.toUpperCase();
          if (SKIP.has(tag)) continue;
          if (tag === 'NOSCRIPT') walk(child, 'noscript', child);
          else if (tag === 'TEMPLATE') {
            registerDsd(child);
            if (child.content) walk(child.content, isDsd(child) ? curPool : 'streamed', child);
          } else if (curPool === 'main' && isStreamedEl(child)) walk(child, 'streamed', child);
          else if (tag === 'BR') {
            const rec = byBlock.get(blockOf(child, stop) || stop);
            if (rec) rec.parts.push('\n');
          } else walk(child, curPool, stop);
        }
      }
    };
    walk(root, pool, null);
    for (const rec of order) {
      const tag = rec.el.tagName.toLowerCase();
      const text = norm(rec.parts.join(' ')).slice(0, LIMITS.blockChars);
      if (flow && text && rec.pool === 'main') flow.push(text);
      if (HEADING_RE.test(tag)) continue;
      if (text) out.push({ id: null, tag, text, hidden: null, pool: rec.pool });
    }
    return out;
  }

  // ---------- strona surowa ----------
  function isStreamedEl(el) {
    return el.hasAttribute && el.hasAttribute('hidden') && /^S:/.test(el.getAttribute('id') || '');
  }

  // v1.6.2 (WL-09): <template shadowrootmode> (deklaratywny shadow DOM) to treść widoczna bez JS — jej fragment
  // dziedziczy pulę elementu, w którym stoi szablon (a nie „streamed” jak szablon strumieniowania React).
  const DSD = new WeakMap(); // fragment template.content → element <template>
  const isDsd = (t) => !!(t.hasAttribute && (t.hasAttribute('shadowrootmode') || t.hasAttribute('shadowroot')));
  function registerDsd(tpl) {
    if (tpl.content && isDsd(tpl)) DSD.set(tpl.content, tpl);
  }

  function poolOf(el) {
    for (let n = el; n; n = n.parentNode) {
      if (n.nodeType === 11) {
        if (DSD.has(n)) {
          n = DSD.get(n); // dalej od elementu <template>
          if (n.nodeType === 1 && n.tagName.toUpperCase() === 'NOSCRIPT') return 'noscript';
          if (isStreamedEl(n)) return 'streamed';
          continue;
        }
        return 'streamed'; // template.content
      }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName.toUpperCase();
      if (tag === 'NOSCRIPT') return 'noscript';
      if (isStreamedEl(n)) return 'streamed';
    }
    return 'main';
  }

  // Wszystkie elementy pasujące do selektora — także wewnątrz <template>.
  function queryAll(doc, selector) {
    const out = [...doc.querySelectorAll(selector)];
    const tpls = [...doc.querySelectorAll('template')];
    while (tpls.length) {
      const t = tpls.shift();
      if (!t.content) continue;
      registerDsd(t);
      out.push(...t.content.querySelectorAll(selector));
      tpls.push(...t.content.querySelectorAll('template'));
    }
    return out;
  }

  function anchorOf(text, imgAlts, aria) {
    return norm(text) || norm(imgAlts) || norm(aria) || '';
  }

  function fromRawHtml(html, url, DOMParserCtor) {
    const Ctor = DOMParserCtor || global.DOMParser;
    const doc = new Ctor().parseFromString(String(html || ''), 'text/html');
    const baseEl = doc.querySelector('base[href]');
    const base = baseEl ? absUrl(baseEl.getAttribute('href'), url) : url;
    const side = { singles: [], hreflang: [], headings: [], links: [], images: [], jsonld: [], blocks: [], data: dataCorpus(doc) };
    const titleEl = [...doc.querySelectorAll('title')].find((t) => !t.closest('svg'));
    if (titleEl) side.singles.push({ key: 'title', value: norm(titleEl.textContent) });
    if (doc.documentElement && doc.documentElement.hasAttribute('lang')) side.singles.push({ key: 'lang', value: norm(doc.documentElement.getAttribute('lang')) });
    for (const m of doc.querySelectorAll('meta')) {
      if (poolOf(m) !== 'main') continue;
      const name = String(m.getAttribute('name') || m.getAttribute('property') || '').toLowerCase();
      if (SINGLE_META.test(name)) side.singles.push({ key: name, value: norm(m.getAttribute('content')) });
    }
    for (const l of doc.querySelectorAll('link[href]')) {
      if (poolOf(l) !== 'main') continue;
      const rel = String(l.getAttribute('rel') || '').toLowerCase().split(/\s+/);
      if (rel.includes('canonical')) side.singles.push({ key: 'canonical', value: absUrl(l.getAttribute('href'), base) });
      if (rel.includes('alternate') && l.hasAttribute('hreflang')) side.hreflang.push({ lang: String(l.getAttribute('hreflang')).toLowerCase(), href: absUrl(l.getAttribute('href'), base) });
    }
    side.stylesheets = doc.querySelectorAll('link[rel~="stylesheet" i]').length;
    const cs = doc.querySelector('meta[charset]');
    side.charset = cs ? String(cs.getAttribute('charset')).toLowerCase() : null;
    for (const h of queryAll(doc, 'h1,h2,h3,h4,h5,h6')) side.headings.push({ id: null, level: parseInt(h.tagName.slice(1), 10), text: norm(h.textContent), pool: poolOf(h) });
    for (const a of queryAll(doc, 'a,area')) {
      const href = a.getAttribute('href');
      const alts = [...a.querySelectorAll('img')].map((i) => i.getAttribute('alt') || '').join(' ');
      const abs = absUrl(href, base);
      side.links.push({ id: null, href: abs, anchor: anchorOf(a.textContent, alts, a.getAttribute('aria-label')), rel: relOf(a.getAttribute('rel')), internal: !!abs && sameHost(abs, url), pool: poolOf(a) });
    }
    for (const img of queryAll(doc, 'img')) {
      const aliases = ['src', 'data-src', 'data-lazy-src', 'data-original'].map((k) => img.getAttribute(k)).concat([firstSrcset(img.getAttribute('srcset')), firstSrcset(img.getAttribute('data-srcset'))]).filter((v) => v && !/^data:/i.test(v)).map((v) => absUrl(v, base));
      side.images.push({ id: null, aliases: [...new Set(aliases)], primary: aliases[0] || null, alt: img.hasAttribute('alt') ? norm(img.getAttribute('alt')) : null, pool: poolOf(img) });
    }
    for (const s of queryAll(doc, 'script').filter((x) => String(x.getAttribute('type') || '').trim().toLowerCase() === 'application/ld+json').slice(0, LIMITS.jsonld)) {
      side.jsonld.push(Object.assign({ id: null, raw: String(s.textContent || ''), pool: poolOf(s) }, jsonldNodes(String(s.textContent || ''))));
    }
    side.flow = [];
    if (doc.body) blocksOf(doc.body, 'main', side.blocks, isStreamedEl, side.flow);
    // Kontener GTM w surowym HTML (wskazówka przy JSON-LD dodanym przez JS).
    side.gtm = [...doc.querySelectorAll('script')].some((s) => /googletagmanager\.com\/gtm\.js|GTM-[A-Z0-9]{4,}/.test((s.getAttribute('src') || '') + ' ' + String(s.textContent || '').slice(0, 5000)));
    side.streaming = { templates: queryAll(doc, 'template[id^="B:"]').length, hidden: doc.querySelectorAll('[hidden][id^="S:"]').length };
    side.hydration = ['#__next', '#__nuxt', '#___gatsby', '[data-reactroot]', '[data-server-rendered]', '[ng-version]', 'astro-island', '#app', '#root']
      .filter((sel) => doc.querySelector(sel))
      .map((sel) => ({ sel, empty: !norm(doc.querySelector(sel).textContent) }));
    return side;
  }

  function relOf(v) {
    return String(v || '').toLowerCase().split(/\s+/).filter(Boolean).sort();
  }

  // ---------- strona wyrenderowana (PageScan + SCAN_TEXT) ----------
  function fromScan(scan, text) {
    const base = scan.baseUrl || scan.url;
    const side = { singles: [], hreflang: [], headings: [], links: [], images: [], jsonld: [], blocks: [], truncated: Object.assign({}, scan.truncated || {}) }; // v1.6.2 (WL-15)
    if (scan.titles && scan.titles.length) side.singles.push({ key: 'title', value: norm(scan.titles[0]) });
    if (scan.lang) side.singles.push({ key: 'lang', value: norm(scan.lang) });
    for (const m of scan.metas || []) {
      if (m.inBody && !m.name && !m.property) continue;
      const name = String(m.name || m.property || '').toLowerCase();
      if (SINGLE_META.test(name)) side.singles.push({ key: name, value: norm(m.content) });
    }
    for (const c of scan.canonical || []) side.singles.push({ key: 'canonical', value: c.abs });
    for (const h of scan.hreflang || []) side.hreflang.push({ lang: String(h.lang).toLowerCase(), href: h.abs });
    const cs = (scan.metas || []).find((m) => m.charset);
    side.charset = cs ? String(cs.charset).toLowerCase() : null;
    for (const h of scan.headings || []) side.headings.push({ id: h.id, level: h.level, text: norm(h.text), pool: 'main' });
    for (const l of scan.links || []) side.links.push({ id: l.id, href: l.abs, anchor: anchorOf(l.text, l.imgAlts, l.ariaLabel), rel: [...(l.rel || [])].sort(), internal: !!l.abs && sameHost(l.abs, scan.url), pool: 'main' });
    for (const i of scan.images || []) {
      const aliases = [i.abs, i.currentSrc, i.lazySrc ? absUrl(firstSrcset(i.lazySrc) || i.lazySrc, base) : null, i.srcset ? absUrl(firstSrcset(i.srcset), base) : null].filter((v) => v && !/^data:/i.test(v));
      side.images.push({ id: i.id, aliases: [...new Set(aliases)], primary: aliases[0] || null, alt: i.alt, pool: 'main' });
    }
    for (const j of scan.jsonld || []) side.jsonld.push(Object.assign({ id: j.id, raw: j.raw, pool: 'main' }, jsonldNodes(j.raw)));
    for (const b of (text && text.blocks) || []) {
      if (HEADING_RE.test(b.tag)) continue;
      side.blocks.push({ id: b.id, tag: b.tag, text: norm(b.text), hidden: b.hidden, inScope: b.inScope, pool: 'main' });
    }
    return side;
  }

  // ---------- indeks tekstu jednej puli ----------
  // Zawiera: zbiór dokładnych tekstów bloków, shingle 5-tokenowe, tekst
  // połączony z separatorem (dopasowanie krótkich fraz po granicach słów).
  function makeIndex(texts) {
    const exact = new Map();
    const sh = new Set();
    const joined = [];
    texts.forEach((t, i) => {
      const k = norm(t).toLowerCase();
      if (!k) return;
      if (!exact.has(k)) exact.set(k, i);
      const toks = tokens(t);
      for (const s of shingles(toks)) sh.add(s);
      joined.push(toks.join(' '));
    });
    return { exact, shingles: sh, joined: ` ${joined.join(' ¦ ')} `, size: texts.length };
  }

  // Pokrycie tekstu przez pulę: {exact, phrase (całość jako fraza na
  // granicach słów), coverage (udział shingli), short (mniej niż 5 tokenów)}.
  function probe(index, text) {
    const toks = tokens(text);
    const k = norm(text).toLowerCase();
    const res = { exact: index.exact.has(k), phrase: false, coverage: 0, short: toks.length < 5, tokens: toks.length };
    if (!toks.length) return res;
    res.phrase = index.joined.includes(` ${toks.join(' ')} `);
    const sh = shingles(toks);
    if (sh.length) res.coverage = sh.filter((s) => index.shingles.has(s)).length / sh.length;
    else res.coverage = res.phrase ? 1 : 0;
    return res;
  }

  // LCS dwóch sekwencji kluczy → pary indeksów [i, j] (rosnąco).
  function lcsPairs(a, b) {
    const n = a.length;
    const m = b.length;
    if (n * m > 4e6) return greedyPairs(a, b);
    const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    const out = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) {
        out.push([i, j]);
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
      else j++;
    }
    return out;
  }

  // Bardzo długie listy (> 2000 × 2000): zachłannie w kolejności.
  function greedyPairs(a, b) {
    const pos = new Map();
    b.forEach((k, j) => {
      if (!pos.has(k)) pos.set(k, []);
      pos.get(k).push(j);
    });
    const out = [];
    let last = -1;
    a.forEach((k, i) => {
      const list = pos.get(k);
      if (!list) return;
      while (list.length && list[0] <= last) list.shift();
      if (list.length) {
        last = list.shift();
        out.push([i, last]);
      }
    });
    return out;
  }

  IonSEO.SsrMatch = { LIMITS, INLINE, norm, tokens, shingles, jaccard, jsonldNodes, jsonLeaves, stringLiterals, dataCorpus, fromRawHtml, fromScan, makeIndex, probe, lcsPairs, greedyPairs };
})(typeof window !== 'undefined' ? window : self);
