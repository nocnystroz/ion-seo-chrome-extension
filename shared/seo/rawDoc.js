/*
 * Ion SEO — analiza surowego HTML-u z ponownego pobrania (RawDoc, 03-PLAN
 * §5.3): title, meta robots, canonical, hreflang, meta refresh, heurystyka
 * przekierowań JS w skryptach inline, liczba słów i linków. Parsowanie przez
 * DOMParser w panelu — dokument jest bezwładny (skrypty się nie wykonują,
 * zasoby się nie ładują, nic nie trafia do DOM panelu).
 *
 * Uwaga (01 §6.3): w dokumencie z DOMParser flaga scripting jest wyłączona,
 * więc <noscript> parsuje się jako znaczniki; jego treść pomijamy w liczeniu
 * słów (jak w analizie wyrenderowanego DOM).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const NON_TEXT = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'IFRAME', 'OBJECT', 'CANVAS']);
  const MAX_JS_REDIRECTS = 10;
  // location = …, location.href = …, window/top/document.location = …,
  // location.replace(…), location.assign(…). Heurystyka (01 F-HTTP-02).
  const JS_REDIRECT_RES = [
    /\b(?:(?:window|self|top|parent|document)\s*\.\s*)?location(?:\s*\.\s*href)?\s*=(?!=)\s*([^;\n]{1,160})/g,
    /\blocation\s*\.\s*(?:replace|assign)\s*\(\s*([^)\n]{1,160})\)/g,
  ];

  function text(s) {
    return IonSEO.TextStats.normalizeSpace(s);
  }

  function countWords(doc) {
    if (!doc.body) return 0;
    let words = 0;
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 3) words += IonSEO.TextStats.countWords(child.nodeValue);
        else if (child.nodeType === 1 && !NON_TEXT.has(child.tagName.toUpperCase())) walk(child);
      }
    };
    walk(doc.body);
    return words;
  }

  function absUrl(href, base) {
    try {
      return new URL(href, base).href;
    } catch {
      return href;
    }
  }

  function jsRedirects(doc) {
    const out = [];
    for (const s of doc.querySelectorAll('script:not([src])')) {
      const type = String(s.getAttribute('type') || '').trim().toLowerCase();
      if (type && !/(^|\/)(javascript|ecmascript|module)$|^text\/babel$/.test(type)) continue;
      const code = String(s.textContent || '');
      for (const re of JS_REDIRECT_RES) {
        re.lastIndex = 0;
        for (let m = re.exec(code); m; m = re.exec(code)) {
          if (out.length >= MAX_JS_REDIRECTS) return out;
          const start = Math.max(0, m.index - 40);
          out.push({ target: m[1].trim().slice(0, 160), snippet: code.slice(start, m.index + m[0].length + 20).replace(/\s+/g, ' ').trim().slice(0, 240) });
        }
      }
    }
    return out;
  }

  /*
   * parse(html, url, DOMParserCtor) → {
   *   title, titles, metas:[{name, content}], robots:[{name, content, directives}],
   *   canonical:[{href, abs, inBody}], hreflang:[{lang, href, abs}],
   *   metaRefresh:[{delay, url}], jsRedirects:[{target, snippet}],
   *   words, links, headings, h1:[text], lang, baseHref, chars }
   */
  function parse(html, url, DOMParserCtor) {
    const Ctor = DOMParserCtor || global.DOMParser;
    const doc = new Ctor().parseFromString(String(html || ''), 'text/html');
    const baseEl = doc.querySelector('base[href]');
    const base = baseEl ? absUrl(baseEl.getAttribute('href'), url) : url;
    const inHead = (el) => !!doc.head && doc.head.contains(el);
    const metas = [];
    const metaRefresh = [];
    for (const m of doc.querySelectorAll('meta')) {
      const name = String(m.getAttribute('name') || '').toLowerCase();
      const equiv = String(m.getAttribute('http-equiv') || '').toLowerCase();
      if (equiv === 'refresh') {
        const r = IonSEO.HttpHeaders.parseRefresh(m.getAttribute('content'), base);
        if (r) metaRefresh.push(r);
      }
      if (name) metas.push({ name, content: String(m.getAttribute('content') || '').slice(0, 2000) });
    }
    const robots = metas
      .filter((m) => IonSEO.Meta.ROBOTS_NAMES.includes(m.name))
      .map((m) => ({ name: m.name, content: m.content, directives: IonSEO.Meta.parseRobots(m.content) }));
    const canonical = [];
    const hreflang = [];
    for (const l of doc.querySelectorAll('link[href]')) {
      const rel = String(l.getAttribute('rel') || '').toLowerCase().split(/\s+/);
      const href = l.getAttribute('href');
      if (rel.includes('canonical')) canonical.push({ href, abs: absUrl(href, base), inBody: !inHead(l) });
      if (rel.includes('alternate') && l.hasAttribute('hreflang')) hreflang.push({ lang: l.getAttribute('hreflang'), href, abs: absUrl(href, base) });
    }
    const titles = [...doc.querySelectorAll('title')].filter((t) => !t.closest('svg')).map((t) => text(t.textContent));
    return {
      url,
      title: titles[0] || '',
      titles,
      lang: (doc.documentElement && doc.documentElement.getAttribute('lang')) || null,
      baseHref: baseEl ? base : null,
      metas,
      robots,
      description: (metas.find((m) => m.name === 'description') || {}).content || '',
      canonical,
      hreflang,
      metaRefresh,
      jsRedirects: jsRedirects(doc),
      words: countWords(doc),
      links: doc.querySelectorAll('a[href]').length,
      headings: doc.querySelectorAll('h1,h2,h3,h4,h5,h6').length,
      h1: [...doc.querySelectorAll('h1')].map((h) => text(h.textContent)).slice(0, 20),
      chars: String(html || '').length,
    };
  }

  function noHash(url) {
    return String(url || '').replace(/#.*$/, '');
  }

  /*
   * F-HTTP-02 (tryb podstawowy): przekierowania widoczne bez webRequest.
   * doc = wynik RawFetch.fetchDocument, raw = parse(), headers = HttpHeaders.analyze().
   * → { requested, final, redirected, navRedirects, metaRefresh, headerRefresh,
   *     jsRedirects, historyChanged, findings }
   */
  function redirects(doc, raw, headers) {
    const findings = [];
    const f = (id, severity, msgKey, params) => findings.push({ id, severity, msgKey, params: params || [] });
    const nav = doc.nav || null;
    const out = {
      requested: doc.url,
      final: doc.finalUrl || doc.url,
      redirected: !!doc.redirected,
      navRedirects: nav ? nav.redirectCount : null,
      metaRefresh: raw ? raw.metaRefresh : [],
      headerRefresh: headers ? headers.refresh : null,
      jsRedirects: raw ? raw.jsRedirects : [],
      // Adres dokumentu z nawigacji ≠ bieżący adres → zmiana przez history API (SPA).
      historyChanged: !!(nav && nav.name && doc.locationHref && noHash(nav.name) !== noHash(doc.locationHref)),
      navUrl: nav ? nav.name : null,
      findings,
    };
    if (out.redirected) f('http-refetch-redirect', 'warning', 'findRefetchRedirect', [out.final]);
    if (out.navRedirects > 0) f('http-nav-redirects', 'info', 'findNavRedirects', [out.navRedirects]);
    for (const r of out.metaRefresh) f('http-meta-refresh', r.delay === 0 && r.url ? 'warning' : 'info', 'findMetaRefresh', [r.delay, r.url || '—']);
    if (out.headerRefresh) f('http-header-refresh', 'warning', 'findHeaderRefresh', [out.headerRefresh.delay, out.headerRefresh.url || '—']);
    if (out.jsRedirects.length) f('http-js-redirect', 'info', 'findJsRedirect', [out.jsRedirects.length]);
    if (out.historyChanged) f('http-history-changed', 'info', 'findHistoryChanged', [out.navUrl]);
    if (doc.swControlled) f('http-sw', 'info', 'findSwControlled');
    if (doc.truncated) f('http-truncated', 'info', 'findDocTruncated', [Math.round(doc.bytes / 1024)]);
    return out;
  }

  IonSEO.RawDoc = { parse, jsRedirects, redirects };
})(typeof window !== 'undefined' ? window : self);
