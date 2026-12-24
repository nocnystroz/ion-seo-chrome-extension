/*
 * Ion SEO — SSR vs CSR, część 2: klasyfikacja pochodzenia elementów (01 §6.2,
 * §6.4, F-SSR-01/02/07, F-HDR-04, F-SCH-03), poziomy pewności, ostrzeżenia
 * o rozbieżności re-fetcha (01 §6.3, R1) i raport „Co widzi bot bez JS”.
 *
 * Wejście: dwie struktury z IonSEO.SsrMatch (raw = fromRawHtml, rendered =
 * fromScan). Klasy (03-PLAN §5.3 Origin):
 *   ssr           — jest w surowym HTML z tą samą treścią i atrybutami SEO
 *   ssr-modified  — jest w surowym HTML, ale JS zmienił tekst / atrybut SEO
 *   ssr-streamed  — jest w odpowiedzi, ale w <template> / ukrytym kontenerze
 *                   strumieniowania (React 18) i przeniesiony przez inline-JS
 *   js-data-only  — tekst jest w surowym HTML wyłącznie jako dane w <script>
 *                   (__NEXT_DATA__, self.__next_f, __NUXT__, application/json)
 *   csr-added     — brak w surowym HTML w jakiejkolwiek formie
 *   ssr-removed   — był w surowym HTML, nie ma go w DOM (reason: 'noscript'
 *                   = treść tylko dla przeglądarek bez JS, 'streamed', 'removed')
 * Pochodzenie jest semantyczne, nie oparte na tożsamości węzła: hydratacja,
 * która usuwa i odtwarza identyczne węzły, nadal daje „ssr”.
 *
 * Progi (po review DeepSeek, D-43): „ssr” bloku tekstu tylko przy dokładnym
 * tekście albo całym tekście jako frazie w surowym HTML; pokrycie shingli
 * 30–100% bez dokładnego dopasowania = „ssr-modified” (zmiana ceny w długim
 * akapicie nie może zniknąć jako „ssr”). Nagłówki w lukach LCS łączymy w parę
 * „zmieniony” tylko przy podobieństwie tokenów ≥ 0,5 albo gdy surowy tekst to
 * zaślepka ({{ … }}, „Ładowanie…”, pusty).
 *
 * Pewność: 'high' | 'medium' | 'low'. Ostrzeżenia o rozbieżności obniżają
 * pewność wszystkich elementów (błąd → najwyżej 'low', ostrzeżenie → najwyżej
 * 'medium'); niestabilne między dwoma pobraniami (A/B) → 'low' + unstable.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  const M = () => IonSEO.SsrMatch;

  const ORIGINS = ['ssr', 'ssr-modified', 'ssr-streamed', 'js-data-only', 'csr-added', 'ssr-removed'];
  const KINDS = ['title', 'meta', 'canonical', 'lang', 'hreflang', 'heading', 'link', 'image', 'jsonld', 'text'];
  const CONF_RANK = { high: 2, medium: 1, low: 0 };
  const PLACEHOLDER_RE = /\{\{|\}\}|^\s*$|…|\.\.\.|^(loading|ładowanie|wczytywanie|trwa ładowanie)\b/i;
  const NO_JS = new Set(['ssr', 'ssr-modified']);
  const AFTER_JS = new Set(['csr-added', 'js-data-only']);

  function lower(s) {
    return M().norm(s).toLowerCase();
  }

  function item(kind, origin, confidence, fields) {
    return Object.assign({ kind, origin, confidence, id: null, value: '', raw: null, changed: [], reason: null, words: 0 }, fields);
  }

  function wordsOf(s) {
    return M().tokens(s).length;
  }

  // Index puli + odwrócony indeks token → bloki (kandydaci do „zmieniony”).
  function blockIndex(list) {
    const S = M();
    const idx = S.makeIndex(list.map((b) => b.text));
    const byToken = new Map();
    list.forEach((b, i) => {
      for (const tok of new Set(S.tokens(b.text))) {
        if (!byToken.has(tok)) byToken.set(tok, []);
        const arr = byToken.get(tok);
        if (arr.length < 200) arr.push(i);
      }
    });
    idx.list = list;
    idx.byToken = byToken;
    return idx;
  }

  // Najbardziej podobny blok puli (Jaccard tokenów), z pominięciem zużytych.
  function bestBlock(idx, text, used) {
    const S = M();
    const toks = S.tokens(text);
    const cand = new Map();
    for (const tok of new Set(toks)) for (const i of idx.byToken.get(tok) || []) if (!used || !used.has(i)) cand.set(i, (cand.get(i) || 0) + 1);
    let best = null;
    for (const [i] of [...cand.entries()].sort((a, b) => b[1] - a[1]).slice(0, 50)) {
      const j = S.jaccard(toks, S.tokens(idx.list[i].text));
      if (!best || j > best.j) best = { i, j };
    }
    return best;
  }

  // ---------- singletony (title, meta, canonical, lang) ----------
  function kindOfKey(key) {
    return key === 'title' || key === 'canonical' || key === 'lang' ? key : 'meta';
  }

  function classifySingles(raw, rendered, ctx, out) {
    const keys = [...new Set(raw.singles.map((s) => s.key).concat(rendered.singles.map((s) => s.key)))];
    for (const key of keys) {
      const w = raw.singles.filter((s) => s.key === key).map((s) => s.value);
      const r = rendered.singles.filter((s) => s.key === key).map((s) => s.value);
      const kind = kindOfKey(key);
      const restR = [];
      for (const v of r) {
        const i = w.indexOf(v);
        if (i >= 0) {
          w.splice(i, 1);
          out.push(item(kind, 'ssr', 'high', { key, value: v }));
        } else restR.push(v);
      }
      for (const v of restR) {
        if (w.length) {
          out.push(item(kind, 'ssr-modified', 'high', { key, value: v, raw: w.shift(), changed: [key] }));
          continue;
        }
        const d = kind === 'title' || kind === 'meta' ? M().probe(ctx.data, v) : null;
        if (d && v && (d.exact || d.phrase)) out.push(item(kind, 'js-data-only', 'medium', { key, value: v }));
        else out.push(item(kind, 'csr-added', 'high', { key, value: v }));
      }
      // Wartości tylko w surowym HTML (np. robots usunięty przez JS).
      for (const v of w) out.push(item(kind, 'ssr-removed', 'high', { key, raw: v, value: '', reason: 'removed' }));
    }
  }

  function classifyHreflang(raw, rendered, out) {
    const key = (h) => `${h.lang} ${h.href}`;
    const rest = raw.hreflang.slice();
    const restR = [];
    for (const h of rendered.hreflang) {
      const i = rest.findIndex((x) => key(x) === key(h));
      if (i >= 0) {
        rest.splice(i, 1);
        out.push(item('hreflang', 'ssr', 'high', { key: h.lang, value: h.href }));
      } else restR.push(h);
    }
    for (const h of restR) {
      const i = rest.findIndex((x) => x.lang === h.lang);
      if (i >= 0) out.push(item('hreflang', 'ssr-modified', 'high', { key: h.lang, value: h.href, raw: rest.splice(i, 1)[0].href, changed: ['href'] }));
      else out.push(item('hreflang', 'csr-added', 'high', { key: h.lang, value: h.href }));
    }
    for (const h of rest) out.push(item('hreflang', 'ssr-removed', 'high', { key: h.lang, raw: h.href, reason: 'removed' }));
  }

  // ---------- teksty spoza dopasowania (nagłówki, bloki) ----------
  // Gdzie jeszcze może być tekst, którego nie ma w głównym DOM surowego HTML.
  function locate(text, ctx, short) {
    const S = M();
    const ps = S.probe(ctx.streamed, text);
    if (ps.exact) return { origin: 'ssr-streamed', confidence: 'high' };
    if (ps.phrase) return { origin: 'ssr-streamed', confidence: short ? 'low' : 'medium' };
    const pd = S.probe(ctx.data, text);
    if (pd.exact || (pd.phrase && !short)) return { origin: 'js-data-only', confidence: 'medium' };
    if (pd.phrase) return { origin: 'js-data-only', confidence: 'low' };
    if (!short && pd.coverage >= 0.8) return { origin: 'js-data-only', confidence: 'medium' };
    if (!short && pd.coverage >= 0.3) return { origin: 'js-data-only', confidence: 'low' };
    if (!short && ps.coverage >= 0.3) return { origin: 'ssr-streamed', confidence: 'low' };
    return null;
  }

  function* classifyHeadings(raw, rendered, ctx, out) {
    const S = M();
    const main = raw.headings.filter((h) => h.pool === 'main');
    const k = (h) => `${h.level}|${lower(h.text)}`;
    const pairs = S.lcsPairs(main.map(k), rendered.headings.map(k));
    const usedRaw = new Set(pairs.map((p) => p[0]));
    const usedR = new Set(pairs.map((p) => p[1]));
    for (const [, j] of pairs) {
      if (ctx.tick()) yield;
      const h = rendered.headings[j];
      out.push(item('heading', 'ssr', 'high', { id: h.id, key: `H${h.level}`, value: h.text, words: wordsOf(h.text) }));
    }
    // Luki między kotwicami LCS: ten sam poziom + podobny tekst (albo zaślepka) = zmieniony.
    const anchors = [[-1, -1], ...pairs, [main.length, rendered.headings.length]];
    for (let g = 0; g + 1 < anchors.length; g++) {
      if (ctx.tick()) yield;
      const rawGap = [];
      for (let i = anchors[g][0] + 1; i < anchors[g + 1][0]; i++) rawGap.push(i);
      for (let j = anchors[g][1] + 1; j < anchors[g + 1][1]; j++) {
        const h = rendered.headings[j];
        const ht = S.tokens(h.text);
        const pick = rawGap.find((i) => !usedRaw.has(i) && main[i].level === h.level && (S.jaccard(ht, S.tokens(main[i].text)) >= 0.5 || PLACEHOLDER_RE.test(main[i].text)));
        if (pick === undefined) continue;
        usedRaw.add(pick);
        usedR.add(j);
        const sim = S.jaccard(ht, S.tokens(main[pick].text));
        out.push(item('heading', 'ssr-modified', 'medium', { id: h.id, key: `H${h.level}`, value: h.text, raw: main[pick].text, changed: ['text'], words: wordsOf(h.text), reason: sim >= 0.5 ? null : 'placeholder' }));
      }
    }
    const streamed = raw.headings.filter((h) => h.pool === 'streamed');
    rendered.headings.forEach((h, j) => {
      if (usedR.has(j)) return;
      const fields = { id: h.id, key: `H${h.level}`, value: h.text, words: wordsOf(h.text) };
      const si = streamed.findIndex((x) => !x.used && k(x) === k(h));
      if (si >= 0) {
        streamed[si].used = true;
        out.push(item('heading', 'ssr-streamed', 'high', fields));
        return;
      }
      // Ten sam tekst jest w surowym HTML jako zwykły blok (JS zmienił znacznik).
      const pm = S.probe(ctx.main, h.text);
      if (h.text && pm.exact) {
        out.push(item('heading', 'ssr-modified', 'medium', Object.assign(fields, { raw: h.text, changed: ['tag'] })));
        return;
      }
      const loc = h.text ? locate(h.text, ctx, S.tokens(h.text).length < 5) : null;
      if (loc) out.push(item('heading', loc.origin, loc.confidence, fields));
      else out.push(item('heading', 'csr-added', h.text ? 'high' : 'medium', fields));
    });
    main.forEach((h, i) => {
      if (!usedRaw.has(i)) out.push(item('heading', 'ssr-removed', 'high', { key: `H${h.level}`, raw: h.text, reason: 'removed' }));
    });
    for (const h of raw.headings.filter((x) => x.pool === 'noscript' || (x.pool === 'streamed' && !x.used))) {
      out.push(item('heading', 'ssr-removed', 'high', { key: `H${h.level}`, raw: h.text, reason: h.pool === 'noscript' ? 'noscript' : 'streamed' }));
    }
  }

  // ---------- bloki tekstu ----------
  function* classifyBlocks(raw, rendered, ctx, out) {
    const S = M();
    const used = new Set();
    for (const b of rendered.blocks) {
      if (ctx.tick()) yield;
      const fields = { id: b.id, key: b.tag, value: b.text, words: wordsOf(b.text), hidden: b.hidden || null };
      const pm = S.probe(ctx.main, b.text);
      if (pm.exact) {
        used.add(ctx.main.exact.get(lower(b.text)));
        out.push(item('text', 'ssr', 'high', fields));
        continue;
      }
      if (pm.phrase) {
        out.push(item('text', 'ssr', pm.short ? 'low' : 'medium', fields));
        continue;
      }
      const ps = S.probe(ctx.streamed, b.text);
      if (ps.exact || ps.phrase) {
        out.push(item('text', 'ssr-streamed', ps.exact ? 'high' : 'medium', fields));
        continue;
      }
      const best = bestBlock(ctx.main, b.text, used);
      const modified = pm.short ? best && best.j >= 0.5 : pm.coverage >= 0.3 || (best && best.j >= 0.6);
      if (modified && best) {
        used.add(best.i);
        const sure = pm.short ? best.j >= 0.6 : pm.coverage >= 0.5 || best.j >= 0.6;
        out.push(item('text', 'ssr-modified', sure ? 'medium' : 'low', Object.assign(fields, { raw: ctx.main.list[best.i].text, changed: ['text'] })));
        continue;
      }
      const loc = locate(b.text, ctx, pm.short);
      if (loc) out.push(item('text', loc.origin, loc.confidence, fields));
      else out.push(item('text', 'csr-added', pm.short ? 'medium' : 'high', fields));
    }
    // Bloki tylko w surowym HTML.
    const rIdx = S.makeIndex(rendered.blocks.map((b) => b.text).concat(rendered.headings.map((h) => h.text)));
    const gone = (text) => {
      const p = S.probe(rIdx, text);
      return !(p.exact || p.phrase || p.coverage >= 0.5);
    };
    ctx.main.list.forEach((b, i) => {
      if (!used.has(i) && gone(b.text)) out.push(item('text', 'ssr-removed', 'high', { key: b.tag, raw: b.text, words: wordsOf(b.text), reason: 'removed' }));
    });
    for (const b of raw.blocks.filter((x) => x.pool !== 'main')) {
      if (gone(b.text)) out.push(item('text', 'ssr-removed', 'high', { key: b.tag, raw: b.text, words: wordsOf(b.text), reason: b.pool === 'noscript' ? 'noscript' : 'streamed' }));
    }
  }

  // ---------- linki ----------
  function pathOf(url) {
    try {
      const u = new URL(url);
      return u.pathname + u.search;
    } catch {
      return null;
    }
  }

  function inData(ctx, url) {
    if (!url) return false;
    const p = pathOf(url);
    return ctx.dataSet.has(url) || (!!p && p !== '/' && ctx.dataSet.has(p));
  }

  function* classifyLinks(raw, rendered, ctx, out) {
    const main = raw.links.filter((l) => l.pool === 'main');
    const free = new Set(main.map((_, i) => i));
    const k = (l) => `${l.href}|${lower(l.anchor)}`;
    const byKey = new Map();
    main.forEach((l, i) => {
      if (!byKey.has(k(l))) byKey.set(k(l), []);
      byKey.get(k(l)).push(i);
    });
    const take = (pred) => {
      for (const i of free) if (pred(main[i])) {
        free.delete(i);
        return main[i];
      }
      return null;
    };
    const relChanged = (a, b) => a.rel.join(' ') !== b.rel.join(' ');
    const rest = [];
    for (const l of rendered.links) {
      if (ctx.tick()) yield;
      const fields = { id: l.id, key: l.href || '', value: l.anchor, href: l.href, internal: l.internal, rel: l.rel.join(' ') };
      const list = (byKey.get(k(l)) || []).filter((i) => free.has(i));
      if (list.length) {
        free.delete(list[0]);
        const r = main[list[0]];
        if (relChanged(r, l)) out.push(item('link', 'ssr-modified', 'high', Object.assign(fields, { raw: `rel="${r.rel.join(' ')}"`, changed: ['rel'] })));
        else out.push(item('link', 'ssr', 'high', fields));
      } else rest.push([l, fields]);
    }
    const rest2 = [];
    for (const [l, fields] of rest) {
      if (ctx.tick()) yield;
      const r = take((x) => x.href === l.href);
      if (r) out.push(item('link', 'ssr-modified', 'medium', Object.assign(fields, { raw: r.anchor, changed: ['anchor'].concat(relChanged(r, l) ? ['rel'] : []) })));
      else rest2.push([l, fields]);
    }
    for (const [l, fields] of rest2) {
      if (ctx.tick()) yield;
      const a = lower(l.anchor);
      const same = a ? [...free].filter((i) => lower(main[i].anchor) === a) : [];
      if (same.length === 1) {
        free.delete(same[0]);
        out.push(item('link', 'ssr-modified', 'medium', Object.assign(fields, { raw: main[same[0]].href, changed: ['href'] })));
        continue;
      }
      const st = raw.links.find((x) => x.pool === 'streamed' && !x.used && x.href === l.href);
      if (st) {
        st.used = true;
        out.push(item('link', 'ssr-streamed', 'high', fields));
      } else if (inData(ctx, l.href)) out.push(item('link', 'js-data-only', 'medium', fields));
      else out.push(item('link', 'csr-added', 'high', fields));
    }
    for (const i of free) {
      const l = main[i];
      out.push(item('link', 'ssr-removed', 'high', { key: l.href || '', raw: l.anchor, href: l.href, internal: l.internal, reason: 'removed' }));
    }
    for (const l of raw.links.filter((x) => x.pool === 'noscript' || (x.pool === 'streamed' && !x.used))) {
      out.push(item('link', 'ssr-removed', 'high', { key: l.href || '', raw: l.anchor, href: l.href, internal: l.internal, reason: l.pool === 'noscript' ? 'noscript' : 'streamed' }));
    }
  }

  // ---------- obrazy ----------
  function* classifyImages(raw, rendered, ctx, out) {
    const main = raw.images.filter((i) => i.pool === 'main');
    const free = new Set(main.map((_, i) => i));
    const byAlias = new Map();
    main.forEach((img, i) => {
      for (const a of img.aliases) {
        if (!byAlias.has(a)) byAlias.set(a, []);
        byAlias.get(a).push(i);
      }
    });
    const rest = [];
    for (const img of rendered.images) {
      if (ctx.tick()) yield;
      const fields = { id: img.id, key: img.primary || '', value: img.primary || '', alt: img.alt };
      let hit = null;
      for (const a of img.aliases) {
        hit = (byAlias.get(a) || []).find((i) => free.has(i));
        if (hit !== undefined && hit !== null) break;
      }
      if (hit !== undefined && hit !== null) {
        free.delete(hit);
        const r = main[hit];
        if ((r.alt || '') !== (img.alt || '')) out.push(item('image', 'ssr-modified', 'high', Object.assign(fields, { raw: r.alt === null ? '(alt —)' : `alt="${r.alt}"`, changed: ['alt'] })));
        else out.push(item('image', 'ssr', 'high', fields));
      } else rest.push([img, fields]);
    }
    for (const [img, fields] of rest) {
      if (ctx.tick()) yield;
      const alt = lower(img.alt || '');
      const same = alt ? [...free].filter((i) => lower(main[i].alt || '') === alt) : [];
      if (same.length === 1) {
        free.delete(same[0]);
        out.push(item('image', 'ssr-modified', 'medium', Object.assign(fields, { raw: main[same[0]].primary, changed: ['src'] })));
        continue;
      }
      const st = raw.images.find((x) => x.pool === 'streamed' && !x.used && x.aliases.some((a) => img.aliases.includes(a)));
      if (st) {
        st.used = true;
        out.push(item('image', 'ssr-streamed', 'high', fields));
      } else if (img.aliases.some((a) => inData(ctx, a))) out.push(item('image', 'js-data-only', 'medium', fields));
      else out.push(item('image', 'csr-added', 'high', fields));
    }
    for (const i of free) out.push(item('image', 'ssr-removed', 'high', { key: main[i].primary || '', raw: main[i].primary || '', alt: main[i].alt, reason: 'removed' }));
    for (const img of raw.images.filter((x) => x.pool === 'noscript' || (x.pool === 'streamed' && !x.used))) {
      out.push(item('image', 'ssr-removed', 'high', { key: img.primary || '', raw: img.primary || '', alt: img.alt, reason: img.pool === 'noscript' ? 'noscript' : 'streamed' }));
    }
  }

  // ---------- JSON-LD (F-SCH-03) ----------
  function jsonldLabel(b) {
    const types = [...new Set(b.nodes.map((n) => n.type).filter(Boolean))];
    return types.length ? types.join(', ') : b.parseError ? '(JSON z błędem)' : '(bez @type)';
  }

  function classifyJsonld(raw, rendered, ctx, out) {
    const S = M();
    const main = raw.jsonld.filter((b) => b.pool === 'main');
    const rawHashes = new Set(main.flatMap((b) => b.nodes.map((n) => n.hash)));
    const rawKeys = new Map();
    for (const b of main) for (const n of b.nodes) rawKeys.set(n.key, n.hash);
    const usedBlocks = new Set();
    for (const b of rendered.jsonld) {
      const fields = { id: b.id, key: jsonldLabel(b), value: jsonldLabel(b), gtm: !!raw.gtm };
      if (b.parseError) {
        const i = main.findIndex((x) => x.parseError && x.text === b.text);
        if (i >= 0) {
          usedBlocks.add(i);
          out.push(item('jsonld', 'ssr', 'high', fields));
        } else out.push(item('jsonld', 'csr-added', 'medium', fields));
        continue;
      }
      main.forEach((rb, i) => {
        if (rb.nodes.some((n) => b.nodes.some((x) => x.key === n.key || x.hash === n.hash))) usedBlocks.add(i);
      });
      if (b.nodes.length && b.nodes.every((n) => rawHashes.has(n.hash))) {
        out.push(item('jsonld', 'ssr', 'high', fields));
        continue;
      }
      const changed = b.nodes.filter((n) => rawKeys.has(n.key) && rawKeys.get(n.key) !== n.hash).map((n) => n.key.replace(/^(id|type):/, ''));
      const known = b.nodes.filter((n) => rawHashes.has(n.hash) || rawKeys.has(n.key)).length;
      if (known) {
        out.push(item('jsonld', 'ssr-modified', changed.length ? 'high' : 'medium', Object.assign(fields, { changed: changed.length ? changed : ['nodes'], raw: changed.length ? null : `${known}/${b.nodes.length}` })));
        continue;
      }
      const st = raw.jsonld.find((x) => x.pool === 'streamed' && !x.used && x.nodes.some((n) => b.nodes.some((y) => y.hash === n.hash)));
      if (st) {
        st.used = true;
        out.push(item('jsonld', 'ssr-streamed', 'high', fields));
        continue;
      }
      const pd = S.probe(ctx.data, Object.values(safeParse(b.raw) || {}).filter((v) => typeof v === 'string').join(' '));
      if (pd.tokens >= 5 && pd.coverage >= 0.8) out.push(item('jsonld', 'js-data-only', 'medium', fields));
      else out.push(item('jsonld', 'csr-added', 'high', Object.assign(fields, { reason: raw.gtm ? 'gtm' : null })));
    }
    main.forEach((b, i) => {
      if (!usedBlocks.has(i)) out.push(item('jsonld', 'ssr-removed', 'high', { key: jsonldLabel(b), raw: jsonldLabel(b), reason: 'removed' }));
    });
  }

  function safeParse(s) {
    try {
      const v = JSON.parse(s);
      return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
    } catch {
      return null;
    }
  }

  // ---------- całość ----------
  function context(raw) {
    const S = M();
    const pool = (p) => raw.blocks.filter((b) => b.pool === p);
    const streamedTexts = pool('streamed').concat(raw.headings.filter((h) => h.pool === 'streamed'));
    const data = S.makeIndex(raw.data ? raw.data.segments : []);
    return {
      main: blockIndex(pool('main')),
      streamed: S.makeIndex(streamedTexts.map((b) => b.text)),
      data,
      dataSet: new Set(raw.data ? raw.data.segments : []),
    };
  }

  const TRUNC_KIND = { headings: 'heading', links: 'link', images: 'image' };

  /*
   * v1.6.3 (WU-08): klasyfikacja jako generator — w trybie asynchronicznym (classifyAsync) oddaje sterowanie co `every`
   * elementów pętli, więc przy 5000 linków / 2000 obrazach panel nie zamarza na jednym długim zadaniu (Anuluj i licznik
   * żyją). `classify` (synchroniczny, bez oddawania) daje ten sam wynik.
   */
  function* classifyGen(raw, rendered, every) {
    // Klasyfikacja nie może zmieniać wejścia (flagi „used” na kopiach).
    const rawCopy = Object.assign({}, raw, {
      headings: raw.headings.map((x) => Object.assign({}, x)),
      links: raw.links.map((x) => Object.assign({}, x)),
      images: raw.images.map((x) => Object.assign({}, x)),
      jsonld: raw.jsonld.map((x) => Object.assign({}, x)),
    });
    const ctx = context(rawCopy);
    let ticks = 0;
    ctx.tick = () => every > 0 && ++ticks % every === 0;
    const items = [];
    classifySingles(rawCopy, rendered, ctx, items);
    classifyHreflang(rawCopy, rendered, items);
    yield* classifyHeadings(rawCopy, rendered, ctx, items);
    yield* classifyLinks(rawCopy, rendered, ctx, items);
    yield* classifyImages(rawCopy, rendered, ctx, items);
    classifyJsonld(rawCopy, rendered, ctx, items);
    yield* classifyBlocks(rawCopy, rendered, ctx, items);
    // v1.6.2 (WL-15): skan przycięty limitem (nagłówki / obrazy / linki) — nadwyżka z surowego HTML nie ma odpowiednika w DOM-ie,
    // więc „usunięte przez JS” byłoby fałszem. Pomijamy tylko powód „removed” (noscript / streamed zostają).
    const cut = new Set(Object.entries((rendered && rendered.truncated) || {}).filter(([, v]) => v).map(([k]) => TRUNC_KIND[k]).filter(Boolean));
    if (cut.size) items.splice(0, items.length, ...items.filter((it) => !(it.origin === 'ssr-removed' && it.reason === 'removed' && cut.has(it.kind))));
    items.forEach((it, i) => {
      it.n = i;
      it.baseConfidence = it.confidence;
    });
    return { items, summary: summarize(items) };
  }

  function classify(raw, rendered) {
    const g = classifyGen(raw, rendered, 0);
    let r = g.next();
    while (!r.done) r = g.next();
    return r.value;
  }

  // opts.every — co ile elementów oddać sterowanie (domyślnie 500); opts.yieldFn — oddanie (domyślnie setTimeout 0).
  async function classifyAsync(raw, rendered, opts = {}) {
    const every = opts.every > 0 ? opts.every : 500;
    const yieldFn = opts.yieldFn || (() => new Promise((resolve) => setTimeout(resolve, 0)));
    const g = classifyGen(raw, rendered, every);
    let r = g.next();
    while (!r.done) {
      await yieldFn();
      r = g.next();
    }
    return r.value;
  }

  function summarize(items, filter) {
    const list = filter ? items.filter(filter) : items;
    const counts = Object.fromEntries(ORIGINS.map((o) => [o, 0]));
    const byKind = Object.fromEntries(KINDS.map((k) => [k, Object.fromEntries(ORIGINS.map((o) => [o, 0]))]));
    const words = Object.fromEntries(ORIGINS.map((o) => [o, 0]));
    for (const it of list) {
      counts[it.origin]++;
      byKind[it.kind][it.origin]++;
      if (it.kind === 'text' || it.kind === 'heading') words[it.origin] += it.words || 0;
    }
    const total = ORIGINS.filter((o) => o !== 'ssr-removed').reduce((s, o) => s + words[o], 0);
    const pct = (n) => (total > 0 ? Math.round((n / total) * 1000) / 10 : null);
    const internal = list.filter((it) => it.kind === 'link' && it.internal && it.origin !== 'ssr-removed');
    const unstable = list.filter((it) => it.unstable).length;
    return {
      counts,
      byKind,
      words,
      totalWords: total,
      csrPct: pct(words['csr-added'] + words['js-data-only']),
      noJsPct: pct(words.ssr + words['ssr-modified']),
      streamedPct: pct(words['ssr-streamed']),
      internalLinks: { rendered: internal.length, noJs: internal.filter((it) => NO_JS.has(it.origin)).length },
      unstable,
      rendered: list.filter((it) => it.origin !== 'ssr-removed').length,
    };
  }

  // ---------- rozbieżność re-fetcha (01 §6.3) ----------
  const CHALLENGE_TITLE = /just a moment|attention required|checking your browser|ddos protection|captcha|are you a robot|access denied|security check/i;

  /*
   * divergence({info, variant, raw, rendered, html}) → [{id, severity, msgKey, params}]
   * info = RawDoc bez treści (status, headers, redirected, finalUrl, truncated,
   * swControlled, nav, locationHref).
   */
  function divergence({ info, variant, raw, rendered, html }) {
    const w = [];
    const add = (id, severity, msgKey, params) => w.push({ id, severity, msgKey, params: params || [] });
    // v1.4.0 (F-HTTP-07): z UA bota (info.ua) — UA jest bota, ale IP i odcisk TLS nadal Twoje.
    add('refetch', 'info', variant === 'bot' ? (info && info.ua && info.ua !== 'browser' ? 'ssrWarnRefetchBotUa' : 'ssrWarnRefetchBot') : 'ssrWarnRefetch');
    if (info && info.uaLost) add('ua-lost', 'warning', 'ssrWarnUaRedirect');
    const h = (info && info.headers) || {};
    const nav = (info && info.nav) || null;
    const title = ((raw && raw.singles.find((s) => s.key === 'title')) || {}).value || '';
    const body = String(html || '');
    if (/challenge/i.test(h['cf-mitigated'] || '') || ((info.status === 403 || info.status === 429 || info.status === 503) && CHALLENGE_TITLE.test(title)) || /\/cdn-cgi\/challenge-platform\/|_cf_chl_opt|captcha-delivery\.com|px-captcha/.test(body.slice(0, 200000))) {
      add('challenge', 'error', 'ssrWarnChallenge', [info.status]);
    }
    if (nav && nav.responseStatus && info.status && nav.responseStatus !== info.status) add('status', 'error', 'ssrWarnStatus', [info.status, nav.responseStatus]);
    else if (info.status >= 400) add('http-error', 'error', 'ssrWarnHttpError', [info.status]);
    const type = String(h['content-type'] || '').toLowerCase();
    if (type && !/html|xml/.test(type)) add('not-html', 'error', 'ssrWarnNotHtml', [type.split(';')[0]]);
    if (info.truncated) add('truncated', 'error', 'ssrWarnTruncated', [Math.round((info.bytes || 0) / 1024)]);
    const cutKinds = Object.entries((rendered && rendered.truncated) || {}).filter(([k, v]) => v && TRUNC_KIND[k]).map(([k]) => k);
    if (cutKinds.length) add('list-truncated', 'warning', 'ssrWarnListTruncated', [cutKinds.join(', ')]);
    if (info.redirected) add('redirected', 'warning', 'ssrWarnRedirected', [info.finalUrl || '']);
    if (variant !== 'bot' && info.swControlled) add('sw', 'warning', 'ssrWarnSw');
    if (nav && nav.name && info.locationHref && nav.name.replace(/#.*$/, '') !== info.locationHref.replace(/#.*$/, '')) add('history', 'warning', 'ssrWarnHistory', [nav.name]);
    if (raw && rendered && raw.charset && rendered.charset && raw.charset !== rendered.charset) add('charset', 'warning', 'ssrWarnCharset', [raw.charset, rendered.charset]);
    return w;
  }

  function capOf(warnings) {
    if (warnings.some((x) => x.severity === 'error')) return 'low';
    if (warnings.some((x) => x.severity === 'warning')) return 'medium';
    return 'high';
  }

  // Ogranicza pewność wszystkich elementów do poziomu wynikającego z ostrzeżeń.
  function applyCap(result, warnings) {
    const cap = capOf(warnings);
    for (const it of result.items) {
      let c = it.baseConfidence;
      if (CONF_RANK[c] > CONF_RANK[cap]) c = cap;
      if (it.unstable) c = 'low';
      it.confidence = c;
    }
    result.cap = cap;
    result.summary = summarize(result.items);
    return result;
  }

  function itemKey(it) {
    return it.id ? `id:${it.id}` : it.origin === 'ssr-removed' ? null : `${it.kind}:${it.key || ''}:${it.value}`;
  }

  /*
   * Porównanie dwóch klasyfikacji tego samego DOM (różne pobrania raw).
   * mode 'ab'      — drugie pobranie tego samego wariantu: elementy z inną
   *                  klasą dostają unstable (pewność 'low').
   * mode 'variant' — „jak użytkownik” vs „jak bot”: elementy dostają
   *                  variantDiff z klasą z drugiego wariantu.
   */
  function compare(primary, other, mode) {
    const map = new Map();
    for (const it of other.items) {
      const k = itemKey(it);
      if (k && !map.has(k)) map.set(k, it.origin);
    }
    let differs = 0;
    for (const it of primary.items) {
      const k = itemKey(it);
      if (!k || !map.has(k)) continue;
      if (map.get(k) !== it.origin) {
        differs++;
        if (mode === 'ab') it.unstable = true;
        else it.variantDiff = map.get(k);
      }
    }
    const removedA = primary.items.filter((x) => x.origin === 'ssr-removed').map((x) => `${x.kind}:${x.raw}`);
    const removedB = new Set(other.items.filter((x) => x.origin === 'ssr-removed').map((x) => `${x.kind}:${x.raw}`));
    const removedDiff = removedA.filter((x) => !removedB.has(x)).length;
    return { differs, removedDiff };
  }

  // ---------- raport „Co widzi bot bez JS” (F-SSR-07) ----------
  function botReport(result, raw, rendered) {
    const first = (side, key) => ((side.singles.find((s) => s.key === key) || {}).value || '');
    const it = (kind, key) => result.items.find((x) => x.kind === kind && (key === undefined || x.key === key) && x.origin !== 'ssr-removed');
    const robotsRaw = raw.singles.filter((s) => s.key === 'robots').map((s) => s.value).join(', ');
    const robotsDom = rendered.singles.filter((s) => s.key === 'robots').map((s) => s.value).join(', ');
    const h1s = result.items.filter((x) => x.kind === 'heading' && x.key === 'H1');
    const s = result.summary;
    const reasons = [];
    const titleItem = it('title');
    if (titleItem && AFTER_JS.has(titleItem.origin)) reasons.push('botRiskTitle');
    const h1Rendered = h1s.filter((x) => x.origin !== 'ssr-removed');
    if (h1Rendered.length && h1Rendered.every((x) => !NO_JS.has(x.origin))) reasons.push('botRiskH1');
    const canItem = it('canonical');
    if (canItem && AFTER_JS.has(canItem.origin)) reasons.push('botRiskCanonical');
    if (robotsRaw !== robotsDom) reasons.push('botRiskRobots');
    if (s.noJsPct !== null && s.noJsPct < 50) reasons.push('botRiskWords');
    const linkPct = s.internalLinks.rendered ? Math.round((s.internalLinks.noJs / s.internalLinks.rendered) * 1000) / 10 : null;
    if (linkPct !== null && linkPct < 50) reasons.push('botRiskLinks');
    const jsonCsr = result.items.filter((x) => x.kind === 'jsonld' && AFTER_JS.has(x.origin)).length;
    if (jsonCsr) reasons.push('botRiskJsonld');
    const high = reasons.some((r) => ['botRiskTitle', 'botRiskH1', 'botRiskCanonical', 'botRiskRobots', 'botRiskWords', 'botRiskLinks'].includes(r));
    const medium = (s.noJsPct !== null && s.noJsPct < 80) || (linkPct !== null && linkPct < 80) || jsonCsr > 0;
    return {
      title: { raw: first(raw, 'title'), rendered: first(rendered, 'title'), origin: titleItem ? titleItem.origin : null },
      description: { raw: first(raw, 'description'), rendered: first(rendered, 'description') },
      canonical: { raw: first(raw, 'canonical'), rendered: first(rendered, 'canonical'), origin: canItem ? canItem.origin : null },
      robots: { raw: robotsRaw, rendered: robotsDom },
      h1: { raw: raw.headings.filter((h) => h.level === 1 && h.pool === 'main').map((h) => h.text), rendered: rendered.headings.filter((h) => h.level === 1).map((h) => h.text), origins: h1Rendered.map((x) => x.origin) },
      links: { rendered: s.internalLinks.rendered, noJs: s.internalLinks.noJs, pct: linkPct },
      words: { total: s.totalWords, noJs: s.words.ssr + s.words['ssr-modified'], pct: s.noJsPct, csrPct: s.csrPct },
      jsonldAfterJs: jsonCsr,
      risk: high ? 'high' : medium ? 'medium' : 'low',
      reasons,
    };
  }

  // ---------- element (PPM „SSR vs CSR dla tego elementu”, F-PCK-04/06) ----------
  function forElement(result, ids) {
    const byId = new Map(result.items.filter((x) => x.id).map((x) => [x.id, x]));
    const own = (ids.self && byId.get(ids.self)) || null;
    const ancestor = !own && ids.ancestor ? byId.get(ids.ancestor) || null : null;
    const within = new Set(ids.within || []);
    const summary = summarize(result.items, (x) => x.id && within.has(x.id));
    return { item: own || ancestor, viaAncestor: !!ancestor, summary, items: result.items.filter((x) => x.id && within.has(x.id)) };
  }

  // v1.0.1 (MS-01): ostrzeżenie, przy którym CAŁY wynik jest niewiarygodny —
  // ponowne pobranie nie jest stroną użytkownika (wyzwanie WAF, inny status niż
  // nawigacja, HTTP ≥ 400, odpowiedź nie-HTML). Przycięcie > 5 MB nie (treść prawdziwa).
  const UNRELIABLE_IDS = ['challenge', 'status', 'http-error', 'not-html'];
  function unreliable(warnings) {
    return (warnings || []).find((w) => w.severity === 'error' && UNRELIABLE_IDS.includes(w.id)) || null;
  }

  IonSEO.SsrClassify = { ORIGINS, KINDS, UNRELIABLE_IDS, classify, classifyAsync, summarize, divergence, applyCap, compare, botReport, forElement, unreliable };
})(typeof window !== 'undefined' ? window : self);
