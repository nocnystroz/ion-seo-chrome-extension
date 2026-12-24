/*
 * Ion SEO — dane strukturalne (F-SCH-01): JSON-LD, Microdata, RDFa (lite).
 *
 * Dwie części:
 *  - ekstrakcja z DOM (extractMicrodata, extractRdfa) — wołana w content
 *    scripcie przez pageScan.js, zwraca dane serializowalne;
 *  - analiza (parseJsonLd, analyze) — czysta logika w panelu.
 * Uproszczenia (D-28): Microdata bez itemref; RDFa tylko vocab/typeof/property
 * (+ od v0.6.0 atrybut prefix najbliższego przodka, bez rel/rev). Walidacja
 * względem słownika schema.org i wymagań rich results: shared/seo/richResults.js
 * (F-SCH-02). Od v0.6.0 elementy najwyższego poziomu dostają `el` (id z
 * rejestru pageScan) — panel podświetla je na stronie.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const LIMITS = { items: 200, depth: 12, props: 200, valueChars: 500 };

  function finding(id, severity, msgKey, params) {
    return { id, severity, msgKey, params: params || [] };
  }

  // Własność obiektu o nazwie pochodzącej ze strony (itemprop/property): bez
  // odczytu dziedziczonych pól („constructor”, „toString”) i bez podmiany
  // prototypu przez „__proto__” — defineProperty tworzy zwykłe własne pole.
  function ownSet(obj, key, value) {
    Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
    return value;
  }
  function pushProp(props, name, value) {
    (Object.prototype.hasOwnProperty.call(props, name) ? props[name] : ownSet(props, name, [])).push(value);
  }

  function text(el) {
    return String(el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, LIMITS.valueChars);
  }

  // ---------------- Microdata (DOM) ----------------

  // Wartość właściwości wg specyfikacji HTML (itemprop value).
  function microValue(el) {
    const tag = el.tagName.toUpperCase();
    if (el.hasAttribute('content')) return String(el.getAttribute('content')).slice(0, LIMITS.valueChars);
    if (['AUDIO', 'EMBED', 'IFRAME', 'IMG', 'SOURCE', 'TRACK', 'VIDEO'].includes(tag)) return el.src || el.getAttribute('src') || '';
    if (['A', 'AREA', 'LINK'].includes(tag)) return el.href || el.getAttribute('href') || '';
    if (tag === 'OBJECT') return el.data || el.getAttribute('data') || '';
    if (tag === 'DATA' || tag === 'METER') return String(el.getAttribute('value') || '');
    if (tag === 'TIME') return String(el.getAttribute('datetime') || text(el));
    return text(el);
  }

  function microItem(scope, depth) {
    const item = { type: scope.getAttribute('itemtype') || null, id: scope.getAttribute('itemid') || null, props: {} };
    let count = 0;
    // Właściwości = potomkowie z itemprop, których najbliższy itemscope
    // (wyżej niż oni sami) to `scope`.
    const walk = (node) => {
      for (const child of node.children) {
        if (count >= LIMITS.props) return;
        if (child.hasAttribute('itemprop')) {
          const nested = child.hasAttribute('itemscope');
          const value = nested ? (depth < LIMITS.depth ? microItem(child, depth + 1) : null) : microValue(child);
          for (const name of String(child.getAttribute('itemprop')).split(/\s+/).filter(Boolean)) {
            pushProp(item.props, name, value);
            count++;
          }
          if (nested) continue;
        }
        if (!child.hasAttribute('itemscope')) walk(child);
      }
    };
    walk(scope);
    return item;
  }

  // refFn (opcjonalnie): element → id z rejestru pageScan (podświetlanie).
  function extractMicrodata(doc, refFn) {
    const items = [];
    for (const scope of doc.querySelectorAll('[itemscope]:not([itemprop])')) {
      if (items.length >= LIMITS.items) break;
      const item = microItem(scope, 0);
      if (refFn) item.el = refFn(scope);
      items.push(item);
    }
    return items;
  }

  // ---------------- RDFa lite (DOM) ----------------

  function rdfaValue(el) {
    for (const attr of ['content', 'resource', 'href', 'src']) {
      if (el.hasAttribute(attr)) {
        if (attr === 'href' || attr === 'src') return el[attr] || el.getAttribute(attr);
        return String(el.getAttribute(attr)).slice(0, LIMITS.valueChars);
      }
    }
    return text(el);
  }

  function rdfaItem(scope, vocab, depth) {
    const v = scope.getAttribute('vocab') || vocab || '';
    const item = { type: scope.getAttribute('typeof'), vocab: v || null, id: scope.getAttribute('resource') || null, props: {} };
    let count = 0;
    const walk = (node) => {
      for (const child of node.children) {
        if (count >= LIMITS.props) return;
        const isType = child.hasAttribute('typeof');
        if (child.hasAttribute('property')) {
          const value = isType ? (depth < LIMITS.depth ? rdfaItem(child, v, depth + 1) : null) : rdfaValue(child);
          for (const name of String(child.getAttribute('property')).split(/\s+/).filter(Boolean)) {
            pushProp(item.props, name, value);
            count++;
          }
        }
        if (!isType) walk(child);
      }
    };
    walk(scope);
    return item;
  }

  function extractRdfa(doc, refFn) {
    const items = [];
    for (const scope of doc.querySelectorAll('[typeof]')) {
      if (items.length >= LIMITS.items) break;
      // Najwyższy poziom: przodek z typeof nie obejmuje go jako property.
      const parentScope = scope.parentElement && scope.parentElement.closest('[typeof]');
      if (parentScope && scope.hasAttribute('property')) continue;
      const vocabEl = scope.closest('[vocab]');
      const item = rdfaItem(scope, vocabEl ? vocabEl.getAttribute('vocab') : '', 0);
      const prefixEl = scope.closest('[prefix]');
      if (prefixEl) item.prefix = String(prefixEl.getAttribute('prefix')).slice(0, LIMITS.valueChars);
      if (refFn) item.el = refFn(scope);
      items.push(item);
    }
    return items;
  }

  // ---------------- JSON-LD (analiza) ----------------

  // Usuwa obudowy spotykane w CMS-ach: <!-- … -->, //<![CDATA[ … //]]>.
  function cleanRaw(raw) {
    // v1.6.2 (WK-07): bez wyrażeń z \s* na początku / końcu (kwadratowe na długich ciągach białych znaków) — startsWith / endsWith.
    let s = String(raw || '').trim();
    if (s.startsWith('<!--')) s = s.slice(4);
    if (s.endsWith('-->')) s = s.slice(0, -3);
    s = s.trimStart();
    if (s.startsWith('//')) {
      const t = s.slice(2).trimStart();
      if (t.startsWith('<![CDATA[')) s = t.slice(9);
    } else if (s.startsWith('<![CDATA[')) s = s.slice(9);
    s = s.trimEnd();
    if (s.endsWith(']]>')) {
      s = s.slice(0, -3).trimEnd();
      if (s.endsWith('//')) s = s.slice(0, -2);
    }
    return s.trim();
  }

  function lineCol(src, pos) {
    const before = src.slice(0, pos);
    const lines = before.split('\n');
    return { line: lines.length, col: lines[lines.length - 1].length + 1 };
  }

  function parseJsonLd(raw) {
    const src = cleanRaw(raw);
    if (!src) return { data: null, error: { message: 'empty', line: 1, col: 1 } };
    try {
      return { data: JSON.parse(src), error: null };
    } catch (err) {
      const msg = String((err && err.message) || err);
      const m = /position (\d+)/.exec(msg);
      const pos = m ? parseInt(m[1], 10) : src.length;
      return { data: null, error: Object.assign({ message: msg.slice(0, 300) }, lineCol(src, pos)) };
    }
  }

  function typesOf(node) {
    const t = node && (node['@type'] || node.type);
    return [].concat(t || []).map(String);
  }

  function shortType(t) {
    return String(t || '').replace(/^https?:\/\/schema\.org\//i, '');
  }

  // Wszystkie węzły z @type (także zagnieżdżone i z @graph) + referencje @id.
  function walkJsonLd(data) {
    const nodes = [];
    const defined = new Set();
    const refs = new Set();
    // top = węzeł najwyższego poziomu (blok, element tablicy bloku, element @graph).
    const visit = (v, depth, top) => {
      if (depth > 50 || v === null || typeof v !== 'object') return;
      if (Array.isArray(v)) return v.forEach((x) => visit(x, depth + 1, top));
      const keys = Object.keys(v);
      if (v['@id'] && keys.length === 1) refs.add(String(v['@id']));
      else if (v['@id']) defined.add(String(v['@id']));
      if (v['@type']) nodes.push({ types: typesOf(v).map(shortType), id: v['@id'] ? String(v['@id']) : null, top: !!top });
      for (const k of keys) if (k !== '@context') visit(v[k], depth + 1, top && k === '@graph');
    };
    visit(data, 0, true);
    return { nodes, defined: [...defined], refs: [...refs] };
  }

  // v1.4.1 (F-15): typ spoza schema.org (prefiks „mw:”, pełny adres innego słownika).
  const isForeign = (key) => /[:/]/.test(key);
  function addType(map, type, source, top) {
    const key = shortType(type);
    if (!key) return;
    const e = map.get(key) || { type: key, count: 0, sources: [], top: false, foreign: isForeign(key) };
    e.count++;
    if (top) e.top = true;
    if (!e.sources.includes(source)) e.sources.push(source);
    map.set(key, e);
  }

  function walkItems(items, fn, depth = 0) {
    for (const it of items || []) {
      if (!it) continue;
      fn(it, depth === 0);
      for (const vals of Object.values(it.props || {})) for (const v of vals) if (v && typeof v === 'object') walkItems([v], fn, depth + 1);
    }
  }

  function analyze(scan) {
    const types = new Map();
    const defined = new Set();
    const refs = new Set();
    const jsonld = (scan.jsonld || []).map((block, index) => {
      const parsed = parseJsonLd(block.raw);
      const walked = parsed.data ? walkJsonLd(parsed.data) : { nodes: [], defined: [], refs: [] };
      for (const n of walked.nodes) for (const t of n.types) addType(types, t, 'JSON-LD', n.top);
      walked.defined.forEach((x) => defined.add(x));
      walked.refs.forEach((x) => refs.add(x));
      return { index: index + 1, id: block.id, raw: block.raw, truncated: !!block.truncated, data: parsed.data, error: parsed.error, types: [...new Set(walked.nodes.flatMap((n) => n.types))] };
    });
    walkItems(scan.microdata, (it, top) => [].concat(it.type || []).forEach((t) => String(t).split(/\s+/).forEach((x) => addType(types, x, 'Microdata', top))));
    walkItems(scan.rdfa, (it, top) => String(it.type || '').split(/\s+/).filter(Boolean).forEach((x) => addType(types, x, 'RDFa', top)));

    const dangling = [...refs].filter((r) => !defined.has(r));
    const findings = [];
    const broken = jsonld.filter((b) => b.error);
    for (const b of broken) findings.push(finding('jsonld-parse-error', 'error', 'findJsonLdParseError', [b.index, b.error.line, b.error.col]));
    if (dangling.length) findings.push(finding('jsonld-dangling-id', 'info', 'findJsonLdDanglingId', [dangling.length, dangling.slice(0, 3).join(', ')]));
    const total = jsonld.length + (scan.microdata || []).length + (scan.rdfa || []).length;
    if (!total) findings.push(finding('schema-none', 'info', 'findSchemaNone'));

    return {
      jsonld,
      microdata: scan.microdata || [],
      rdfa: scan.rdfa || [],
      types: [...types.values()].sort((a, b) => b.count - a.count || a.type.localeCompare(b.type)),
      // v1.4.1 (F-15, D-156): do podsumowań — tylko węzły najwyższego poziomu ze
      // słownika schema.org; zagnieżdżone i obce słowniki jako „pozostałe”.
      mainTypes: [...types.values()].filter((x) => x.top && !x.foreign).sort((a, b) => b.count - a.count || a.type.localeCompare(b.type)).map((x) => x.type),
      graph: { defined: [...defined], refs: [...refs], dangling },
      findings,
    };
  }

  // Element Microdata/RDFa → zwykły obiekt (do drzewa w panelu i eksportu JSON).
  function itemToObject(item) {
    if (!item || typeof item !== 'object') return item;
    const o = { '@type': item.type };
    if (item.id) o['@id'] = item.id;
    if (item.vocab) o['@vocab'] = item.vocab;
    for (const [k, vals] of Object.entries(item.props || {})) {
      const mapped = vals.map((v) => (v && typeof v === 'object' ? itemToObject(v) : v));
      ownSet(o, k, mapped.length === 1 ? mapped[0] : mapped);
    }
    return o;
  }

  IonSEO.Schema = { LIMITS, ownSet, extractMicrodata, extractRdfa, cleanRaw, parseJsonLd, walkJsonLd, shortType, analyze, itemToObject };
})(typeof window !== 'undefined' ? window : self);
