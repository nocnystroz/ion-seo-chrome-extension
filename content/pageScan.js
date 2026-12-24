/*
 * Ion SEO — jeden przebieg po DOM bieżącej ramki → PageScan (03-PLAN §5.3).
 * Świat ISOLATED. Wynik jest w pełni serializowalny (bez węzłów DOM), z
 * limitami rozmiaru; panel liczy na nim analizę (shared/seo/*).
 *
 * Elementy dostają `id` = `<frameId>:<n>` (kolejny numer w obrębie jednej
 * analizy). Rejestr id → WeakRef<Element> służy nakładce (highlighter.js)
 * do podświetlania i przewijania. Nowa analiza czyści rejestr.
 *
 * Otwarte shadow rooty są przeszukiwane (elementy w kolejności dokumentu,
 * zawartość shadow root zaraz po hoście). Zamknięte są niedostępne.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  const TS = IonSEO.TextStats;

  const LIMITS = {
    headings: 1000, metas: 500, links: 5000, pseudoLinks: 500, images: 2000, jsonld: 50,
    jsonldChars: 100000, backgroundElements: 5000, backgrounds: 1000, textChars: 300, metaChars: 2000, urlChars: 2000,
  };
  const LANDMARK_TAGS = { NAV: 'nav', HEADER: 'header', MAIN: 'main', ASIDE: 'aside', FOOTER: 'footer' };
  const LANDMARK_ROLES = { navigation: 'nav', banner: 'header', main: 'main', complementary: 'aside', contentinfo: 'footer' };
  const NON_TEXT = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'IFRAME', 'OBJECT', 'CANVAS']);

  // ---------- rejestr elementów ----------
  let registry = new Map();
  let idOf = new WeakMap();
  let counter = 0;
  let frameId = 0;

  function resetRegistry(fid) {
    registry = new Map();
    idOf = new WeakMap();
    counter = 0;
    frameId = typeof fid === 'number' ? fid : 0;
  }

  function ref(el) {
    let id = idOf.get(el);
    if (!id) {
      id = `${frameId}:${++counter}`;
      idOf.set(el, id);
      registry.set(id, typeof WeakRef === 'function' ? new WeakRef(el) : { deref: () => el });
    }
    return id;
  }

  function resolve(id) {
    const r = registry.get(id);
    const el = r ? r.deref() : null;
    return el && el.isConnected ? el : null;
  }

  // ---------- przejście po DOM (z otwartymi shadow rootami) ----------
  function deepElements(root, out) {
    const all = root.querySelectorAll('*');
    for (const el of all) {
      out.push(el);
      if (el.shadowRoot) deepElements(el.shadowRoot, out);
    }
    return out;
  }

  function composedParent(el) {
    if (el.parentElement) return el.parentElement;
    const root = el.getRootNode && el.getRootNode();
    return root && root.host ? root.host : null;
  }

  // Ukryty = element lub przodek z display:none albo element z
  // visibility:hidden/collapse (visibility dziedziczy się, więc wystarczy
  // computed style samego elementu — dziecko może je nadpisać na visible).
  function makeHiddenCheck(win) {
    const displayNone = new Map();
    const isDisplayNone = (el) => {
      if (!el || el.nodeType !== 1) return false;
      if (displayNone.has(el)) return displayNone.get(el);
      const cs = win.getComputedStyle(el);
      const v = (cs && cs.display === 'none') || isDisplayNone(composedParent(el));
      displayNone.set(el, v);
      return v;
    };
    return (el) => {
      if (isDisplayNone(el)) return true;
      const cs = win.getComputedStyle(el);
      return !!cs && (cs.visibility === 'hidden' || cs.visibility === 'collapse');
    };
  }

  function inHead(doc, el) {
    return !!doc.head && doc.head.contains(el);
  }

  function relTokens(el) {
    return String(el.getAttribute('rel') || '')
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
  }

  function countBodyWords(doc) {
    if (!doc.body) return 0;
    const walker = doc.createTreeWalker(doc.body, 4 /* NodeFilter.SHOW_TEXT */);
    let words = 0;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const p = n.parentElement;
      if (p && NON_TEXT.has(p.tagName.toUpperCase())) continue;
      words += TS.countWords(n.nodeValue);
    }
    return words;
  }

  function scanHeading(el, isHidden) {
    const level = parseInt(el.tagName.slice(1), 10);
    const text = TS.normalizeSpace(el.textContent);
    const imgs = el.querySelectorAll('img');
    const alts = [...imgs].map((i) => TS.normalizeSpace(i.getAttribute('alt') || '')).filter(Boolean);
    return {
      id: ref(el),
      level,
      text: TS.clip(text, LIMITS.textChars),
      chars: text.length,
      hidden: isHidden(el),
      imgOnly: !text && imgs.length > 0,
      imgAlt: TS.clip(alts.join(' '), LIMITS.textChars),
      imgAltMissing: imgs.length > 0 && alts.length < imgs.length,
      inShadow: !!(el.getRootNode && el.getRootNode().host),
    };
  }

  // Najbliższy landmark (tag albo rola ARIA), także przez granicę shadow root.
  function sectionOf(el) {
    for (let n = composedParent(el); n; n = composedParent(n)) {
      const role = n.getAttribute && n.getAttribute('role');
      if (role && LANDMARK_ROLES[role]) return LANDMARK_ROLES[role];
      const tag = LANDMARK_TAGS[n.tagName.toUpperCase()];
      if (tag) return tag;
    }
    return 'none';
  }

  function scanLink(el) {
    const imgs = el.querySelectorAll('img');
    const alts = [...imgs].map((i) => TS.normalizeSpace(i.getAttribute('alt') || '')).filter(Boolean);
    // v1.6.2 (WL-18): <a> w SVG ma `el.href` typu SVGAnimatedString („[object SVGAnimatedString]”), a stary zapis to xlink:href —
    // adres liczymy z atrybutu względem document.baseURI.
    const href = el.getAttribute('href') !== null ? el.getAttribute('href') : el.getAttribute('xlink:href');
    let abs = null;
    if (href !== null) {
      try {
        abs = new URL(href.trim(), document.baseURI).href;
      } catch {
        abs = typeof el.href === 'string' ? el.href : href;
      }
    }
    const text = TS.clip(TS.normalizeSpace(el.textContent), LIMITS.textChars);
    // v1.6.2 (WL-17): <a> bez href jest problemem tylko z onclick / role=link / data-href albo gdy ma tekst, a nie ma aria-current ani name
    // (kotwice `<a name>`, `<a id>`, `<a aria-current>` to nie „linki niedostępne dla robotów”).
    const bare = href === null && el.tagName.toUpperCase() === 'A';
    const actsAsLink = el.hasAttribute('onclick') || el.getAttribute('role') === 'link' || el.hasAttribute('data-href');
    const benign = bare && !actsAsLink && !(text && !el.hasAttribute('aria-current') && !el.hasAttribute('name'));
    return {
      id: ref(el),
      tag: el.tagName.toLowerCase(),
      href: href === null ? null : TS.clip(href, LIMITS.urlChars),
      abs: abs === null ? null : TS.clip(abs, LIMITS.urlChars),
      benign,
      text,
      hasImg: imgs.length > 0 || !!el.querySelector('svg'),
      imgAlts: TS.clip(alts.join(' '), LIMITS.textChars),
      ariaLabel: TS.clip(TS.normalizeSpace(el.getAttribute('aria-label') || ''), LIMITS.textChars),
      title: TS.clip(TS.normalizeSpace(el.getAttribute('title') || ''), LIMITS.textChars),
      rel: relTokens(el),
      target: el.getAttribute('target') || '',
      section: sectionOf(el),
      inShadow: !!(el.getRootNode && el.getRootNode().host),
    };
  }

  // Elementy udające link bez <a href> (F-LNK-05, heurystyka D-27).
  function pseudoReason(el, tag) {
    if (tag === 'A' || tag === 'AREA' || (el.closest && el.closest('a[href]'))) return null;
    if (el.getAttribute('role') === 'link') return { reason: 'role-link', value: el.getAttribute('onclick') || '' };
    if (el.hasAttribute('data-href')) return { reason: 'data-href', value: el.getAttribute('data-href') };
    if (el.hasAttribute('onclick') && /location|href|navigate|window\.open/i.test(el.getAttribute('onclick'))) return { reason: 'onclick', value: el.getAttribute('onclick') };
    return null;
  }

  function resourceBytes(url) {
    if (!url || typeof performance.getEntriesByName !== 'function') return null;
    const entry = performance.getEntriesByName(url)[0];
    // encodedBodySize = 0 przy braku Timing-Allow-Origin (cross-origin) albo
    // dla data:/blob: — to „nieznana”, nie „0 bajtów”.
    return entry && entry.encodedBodySize > 0 ? entry.encodedBodySize : null;
  }

  function scanImage(el, isHidden) {
    let rect = { width: 0, height: 0 };
    try {
      rect = el.getBoundingClientRect();
    } catch {
      /* brak */
    }
    const src = el.getAttribute('src');
    const currentSrc = el.currentSrc || (src ? el.src : '');
    const picture = el.parentElement && el.parentElement.tagName.toUpperCase() === 'PICTURE' ? el.parentElement : null;
    const lazySrc = el.getAttribute('data-src') || el.getAttribute('data-lazy-src') || el.getAttribute('data-srcset') || '';
    const link = el.closest && el.closest('a[href]');
    return {
      id: ref(el),
      src: src === null ? null : TS.clip(src, LIMITS.urlChars),
      abs: src ? TS.clip(el.src, LIMITS.urlChars) : '',
      currentSrc: TS.clip(currentSrc, LIMITS.urlChars),
      lazySrc: TS.clip(lazySrc, LIMITS.urlChars),
      alt: el.hasAttribute('alt') ? TS.clip(TS.normalizeSpace(el.getAttribute('alt')), LIMITS.textChars) : null,
      title: TS.clip(el.getAttribute('title') || '', LIMITS.textChars),
      widthAttr: el.getAttribute('width') || '',
      heightAttr: el.getAttribute('height') || '',
      naturalW: el.naturalWidth || 0,
      naturalH: el.naturalHeight || 0,
      renderedW: Math.round(rect.width),
      renderedH: Math.round(rect.height),
      loading: el.getAttribute('loading') || '',
      decoding: el.getAttribute('decoding') || '',
      fetchpriority: el.getAttribute('fetchpriority') || '',
      srcset: TS.clip(el.getAttribute('srcset') || '', LIMITS.urlChars),
      sizes: el.getAttribute('sizes') || '',
      pictureSources: picture ? [...picture.querySelectorAll('source')].map((s) => s.getAttribute('type') || s.getAttribute('media') || 'source').slice(0, 10) : [],
      broken: !!(el.complete && currentSrc && el.naturalWidth === 0),
      // v1.6.2 (WL-19): obraz dekoracyjny (aria-hidden / role=presentation / role=none) nie jest „brakiem alt”.
      ariaHidden: el.getAttribute('aria-hidden') === 'true' || /^(presentation|none)$/i.test(el.getAttribute('role') || ''),
      bytes: resourceBytes(currentSrc),
      hidden: isHidden(el),
      linked: !!link,
    };
  }

  // F-IMG-03: obrazy z CSS background-image — getComputedStyle dla każdego
  // elementu jest kosztowny, więc tylko na żądanie (osobny komunikat).
  function scanBackgrounds() {
    const out = { items: [], truncated: false };
    const els = deepElements(document, []);
    if (els.length > LIMITS.backgroundElements) out.truncated = true;
    for (const el of els.slice(0, LIMITS.backgroundElements)) {
      const bg = window.getComputedStyle(el).backgroundImage;
      if (!bg || bg === 'none') continue;
      const urls = [...bg.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/g)].map((m) => {
        try {
          return new URL(m[2], document.baseURI).href;
        } catch {
          return m[2];
        }
      });
      if (!urls.length) continue;
      if (out.items.length >= LIMITS.backgrounds) {
        out.truncated = true;
        break;
      }
      out.items.push({ id: ref(el), tag: el.tagName.toLowerCase(), urls: urls.map((u) => TS.clip(u, LIMITS.urlChars)), bytes: resourceBytes(urls[0]) });
    }
    return out;
  }

  /*
   * v1.4.1 (F-01, D-153): status HTTP dokumentu z PerformanceNavigationTiming
   * (Chrome 109+) — zero sieci i uprawnień. responseStatus = 0 (bfcache,
   * odpowiedź z Service Workera, stara przeglądarka) → null = „nieznany”.
   * Po zmianie adresu przez history API (SPA) status dotyczy PIERWSZEGO
   * dokumentu, a nie bieżącego adresu — wtedy też null (spaRoute: true).
   */
  function navInfo() {
    let nav = null;
    try {
      nav = typeof performance.getEntriesByType === 'function' ? performance.getEntriesByType('navigation')[0] : null;
    } catch {
      nav = null;
    }
    if (!nav) return { responseStatus: null, type: null, spaRoute: false, source: 'none' };
    const ns = IonSEO.HttpRead.navigationStatus(nav, location.href); // WL-02: wspólna reguła z rawFetch.js
    return { responseStatus: ns.responseStatus, type: nav.type || null, spaRoute: ns.spaRoute, source: 'navigation-timing' };
  }

  /*
   * v1.4.1 (F-03, D-155): „odcisk” pól, które JS strony najczęściej zmienia
   * po załadowaniu (title, description, canonical, robots, H1, JSON-LD,
   * hreflang). Tani — kilka querySelector — liczony przy stabilizacji przed
   * skanem i przez obserwatora po skanie.
   */
  function fingerprint() {
    const doc = document;
    const attr = (sel, a) => {
      const el = doc.querySelector(sel);
      return el ? String(el.getAttribute(a) || '') : null;
    };
    const h1 = doc.querySelectorAll('h1');
    return {
      title: String(doc.title || ''),
      description: attr('meta[name="description" i]', 'content'),
      canonical: attr('link[rel~="canonical" i]', 'href'),
      robots: attr('meta[name="robots" i]', 'content'),
      h1: `${h1.length}|${h1.length ? TS.clip(TS.normalizeSpace(h1[0].textContent), 200) : ''}`,
      jsonld: doc.querySelectorAll('script[type="application/ld+json" i]').length,
      hreflang: doc.querySelectorAll('link[rel~="alternate" i][hreflang]').length,
      // v1.6.3 (WL-21): treść dociągana po load (nagłówki h2–h6, linki) — liczby, porównywane z progiem względnym.
      headings: doc.querySelectorAll('h2, h3, h4, h5, h6').length,
      links: doc.querySelectorAll('a[href]').length,
    };
  }
  const FP_KEYS = ['title', 'description', 'canonical', 'robots', 'h1', 'jsonld', 'hreflang'];
  // Pola liczbowe: zmiana dopiero od 20% (bez ponawiania analizy w pętli — D-155).
  const FP_COUNTS = ['headings', 'links'];
  const FP_RATIO = 0.2;
  function fpDiff(a, b) {
    const out = FP_KEYS.filter((k) => a[k] !== b[k]);
    for (const k of FP_COUNTS) {
      const x = Number(a[k]) || 0;
      const y = Number(b[k]) || 0;
      if (x !== y && Math.abs(y - x) / Math.max(x, 1) >= FP_RATIO) out.push(k);
    }
    return out;
  }

  /*
   * Stabilizacja przed skanem: tylko „młoda” strona (do SETTLE.windowMs po
   * zdarzeniu load wg Navigation Timing). Czeka, aż odcisk nie zmienia się
   * przez quietMs, najdłużej do końca okna. Bez wpisu nawigacji (jsdom,
   * stara przeglądarka) albo przed load — od razu. Wynik analizy nie zależy
   * wtedy od tego, czy panel otwarto 100 ms, czy 3 s po załadowaniu.
   */
  const SETTLE = { windowMs: 2500, quietMs: 400, stepMs: 100 };
  // Czy skan powinien poczekać (strona „młoda”)? false → skan od razu, synchronicznie.
  function settleNeeded(opts = {}) {
    const o = Object.assign({}, SETTLE, opts);
    let nav = null;
    try {
      nav = typeof performance.getEntriesByType === 'function' ? performance.getEntriesByType('navigation')[0] : null;
    } catch {
      nav = null;
    }
    return !!(nav && nav.loadEventEnd > 0 && performance.now() < nav.loadEventEnd + o.windowMs);
  }
  function settle(opts = {}) {
    const o = Object.assign({}, SETTLE, opts);
    let nav = null;
    try {
      nav = typeof performance.getEntriesByType === 'function' ? performance.getEntriesByType('navigation')[0] : null;
    } catch {
      nav = null;
    }
    const loadEnd = nav && nav.loadEventEnd > 0 ? nav.loadEventEnd : null;
    const start = performance.now();
    const deadline = loadEnd === null ? start : loadEnd + o.windowMs;
    if (start >= deadline) return Promise.resolve({ waitedMs: 0, changed: [] });
    return new Promise((resolve) => {
      const first = fingerprint();
      let last = first;
      let quietSince = start;
      const tick = () => {
        const now = performance.now();
        const fp = fingerprint();
        if (fpDiff(last, fp).length) {
          last = fp;
          quietSince = now;
        }
        if (now - quietSince >= o.quietMs || now >= deadline) resolve({ waitedMs: Math.round(now - start), changed: fpDiff(first, last) });
        else setTimeout(tick, o.stepMs);
      };
      setTimeout(tick, o.stepMs);
    });
  }

  function scan(options = {}) {
    const started = performance.now();
    const doc = document;
    const win = window;
    resetRegistry(options.frameId);
    const isHidden = makeHiddenCheck(win);

    const out = {
      url: location.href,
      baseUrl: doc.baseURI,
      lang: (doc.documentElement && doc.documentElement.getAttribute('lang')) || null,
      titles: [],
      metas: [],
      canonical: [],
      hreflang: [],
      headings: [],
      links: [],
      pseudoLinks: [],
      images: [],
      jsonld: [],
      truncated: {},
    };
    const push = (key, item) => {
      if (out[key].length >= LIMITS[key]) out.truncated[key] = true;
      else out[key].push(item());
    };

    const elements = deepElements(doc, []);
    for (const el of elements) {
      const tag = el.tagName.toUpperCase();
      // SVG <title> ma tagName „title” w innej przestrzeni nazw — pomijamy.
      // v1.6.2 (WL-20): title / meta / link z otwartego shadow root nie są częścią <head> dokumentu (Google ich nie czyta).
      if ((tag === 'TITLE' || tag === 'META' || tag === 'LINK') && el.getRootNode && el.getRootNode().host) continue;
      if (tag === 'TITLE' && el.namespaceURI === 'http://www.w3.org/1999/xhtml') {
        out.titles.push(TS.clip(TS.normalizeSpace(el.textContent), LIMITS.metaChars));
      } else if (tag === 'META') {
        if (out.metas.length >= LIMITS.metas) {
          out.truncated.metas = true;
          continue;
        }
        const m = { inBody: !inHead(doc, el) };
        for (const [attr, key] of [['name', 'name'], ['property', 'property'], ['http-equiv', 'httpEquiv'], ['charset', 'charset'], ['itemprop', 'itemprop']]) {
          if (el.hasAttribute(attr)) m[key] = String(el.getAttribute(attr));
        }
        if (el.hasAttribute('content')) m.content = TS.clip(el.getAttribute('content'), LIMITS.metaChars);
        if (m.itemprop && !m.name && !m.property) continue; // Microdata, nie meta strony
        out.metas.push(m);
      } else if (tag === 'LINK') {
        const rel = relTokens(el);
        const href = el.getAttribute('href');
        if (href === null) continue;
        if (rel.includes('canonical')) out.canonical.push({ href: TS.clip(href, 2000), abs: el.href, inBody: !inHead(doc, el) });
        if (rel.includes('alternate') && el.hasAttribute('hreflang')) {
          out.hreflang.push({ lang: String(el.getAttribute('hreflang')), href: TS.clip(href, 2000), abs: el.href });
        }
      } else if (/^H[1-6]$/.test(tag) && el.namespaceURI === 'http://www.w3.org/1999/xhtml') {
        push('headings', () => scanHeading(el, isHidden));
      } else if (tag === 'A' || tag === 'AREA') {
        push('links', () => scanLink(el));
      } else if (tag === 'IMG') {
        push('images', () => scanImage(el, isHidden));
      } else if (tag === 'SCRIPT' && String(el.getAttribute('type') || '').trim().toLowerCase() === 'application/ld+json') {
        const raw = String(el.textContent || '');
        push('jsonld', () => ({ id: ref(el), raw: TS.clip(raw, LIMITS.jsonldChars), truncated: raw.length > LIMITS.jsonldChars }));
      }
      if (tag !== 'A' && tag !== 'AREA' && el.namespaceURI === 'http://www.w3.org/1999/xhtml') {
        const p = pseudoReason(el, tag);
        if (p) {
          push('pseudoLinks', () => ({ id: ref(el), tag: el.tagName.toLowerCase(), reason: p.reason, value: TS.clip(p.value, 200), text: TS.clip(TS.normalizeSpace(el.textContent), LIMITS.textChars), section: sectionOf(el) }));
        }
      }
    }
    out.microdata = IonSEO.Schema.extractMicrodata(doc, ref);
    out.rdfa = IonSEO.Schema.extractRdfa(doc, ref);

    out.words = countBodyWords(doc);
    out.nav = navInfo(); // v1.4.1 (F-01): status HTTP nawigacji bez sieci
    out.contentType = String(doc.contentType || ''); // v1.6.2 (WU-04): PDF / obraz / JSON nie są stroną HTML
    out.nosnippet = doc.querySelectorAll('[data-nosnippet]').length; // F-IDX-03
    out.aeo = aeoFacts(doc); // v1.6.0 (F-06 pkt 3, F-09 b): fakty do wskazówek AEO i języka treści
    out.domNodes = elements.length;
    out.frameworks = IonSEO.Signatures.detect(doc);
    out.scannedAt = Date.now();
    out.fingerprint = fingerprint();
    out.durationMs = Math.round(performance.now() - started);
    return out;
  }

  /*
   * v1.6.0 (F-06 pkt 3, F-09 b): fakty do wskazówek cytowalności / ekstrahowalności
   * i heurystyki języka treści — kilka querySelector na treści głównej, bez sieci,
   * bez stylów (poza tekstem). Ograniczone rozmiarem (próbka ≤ 4000 znaków).
   *   firstPara: pierwszy akapit (≥ 5 słów) po H1 — liczba słów i początek tekstu;
   *   lists / tables: listy (≥ 2 pozycje, poza <nav>) i tabele z nagłówkiem lub ≥ 2 wierszami;
   *   times: <time> (datetime + tekst); author: pierwszy widoczny podpis autora
   *   (rel=author, itemprop=author, klasy author / byline); sample: początek tekstu treści głównej.
   */
  const AEO_SAMPLE = 4000;
  function aeoFacts(doc) {
    const root = mainRoot(doc);
    const main = root.el || doc.body;
    if (!main) return null;
    const words = (s) => TS.countWords(String(s || ''));
    const h1 = main.querySelector('h1') || doc.querySelector('h1');
    const paras = [...main.querySelectorAll('p')].slice(0, 400);
    // 4 = Node.DOCUMENT_POSITION_FOLLOWING (akapit za H1 w kolejności dokumentu)
    const after = h1 ? paras.filter((p) => !!(h1.compareDocumentPosition(p) & 4)) : paras;
    const p0 = after.find((p) => !p.closest('nav, header, footer, aside') && words(p.textContent) >= 5) || null;
    const lists = [...main.querySelectorAll('ul, ol')].filter((l) => !l.closest('nav') && l.querySelectorAll(':scope > li').length >= 2).length;
    const tables = [...main.querySelectorAll('table')].filter((tb) => tb.querySelector('th') || tb.querySelectorAll('tr').length >= 2).length;
    const times = [...doc.querySelectorAll('time')].slice(0, 10).map((x) => ({ dt: TS.clip(String(x.getAttribute('datetime') || ''), 40), text: TS.clip(TS.normalizeSpace(x.textContent), 80) }));
    let author = null;
    for (const el of doc.querySelectorAll('[rel~="author"], [itemprop="author"], .author, .byline, [class*="author-name"], [class*="post-author"]')) {
      if (el.tagName.toUpperCase() === 'META' || el.tagName.toUpperCase() === 'LINK') continue;
      const txt = TS.normalizeSpace(el.textContent);
      if (txt && txt.length <= 200) {
        author = TS.clip(txt, 120);
        break;
      }
    }
    let sample = '';
    const walker = doc.createTreeWalker(main, 4 /* NodeFilter.SHOW_TEXT */);
    for (let n = walker.nextNode(); n && sample.length < AEO_SAMPLE; n = walker.nextNode()) {
      const p = n.parentElement;
      if (p && (NON_TEXT.has(p.tagName.toUpperCase()) || (p.closest && p.closest('nav, footer')))) continue;
      const v = TS.normalizeSpace(n.nodeValue);
      if (v) sample += (sample ? ' ' : '') + v;
    }
    return {
      mainSource: root.source,
      firstPara: p0 ? { words: words(p0.textContent), text: TS.clip(TS.normalizeSpace(p0.textContent), 200) } : null,
      lists,
      tables,
      times,
      author,
      sample: sample.slice(0, AEO_SAMPLE),
    };
  }

  // ---------- v0.1.4: tekst strony (F-CNT-01/02/08, F-PCK-06) ----------

  // Tagi „w linii” — tekst w nich należy do najbliższego przodka blokowego.
  const INLINE = new Set(['A', 'ABBR', 'B', 'BDI', 'BDO', 'BIG', 'CITE', 'CODE', 'DATA', 'DEL', 'DFN', 'EM', 'FONT', 'I', 'INS', 'KBD', 'LABEL', 'MARK', 'NOBR', 'Q', 'S', 'SAMP', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'TT', 'U', 'VAR']);
  const TEXT_LIMITS = { blocks: 20000, chars: 2000000, blockChars: 20000 };

  // Treść główna: <main> / [role=main] → największy <article> → <body> bez
  // header/nav/aside/footer.
  function mainRoot(doc) {
    const m = doc.querySelector('main, [role="main"]');
    if (m) return { el: m, source: m.tagName.toUpperCase() === 'MAIN' ? 'main' : 'role-main' };
    const arts = [...doc.querySelectorAll('article')];
    if (arts.length) return { el: arts.sort((a, b) => String(b.textContent).length - String(a.textContent).length)[0], source: 'article' };
    return { el: null, source: 'body' };
  }

  function containsDeep(ancestor, node) {
    for (let n = node; n; n = composedParent(n)) if (n === ancestor) return true;
    return false;
  }

  function hiddenReason(el, isHidden) {
    const details = el.closest && el.closest('details:not([open])');
    if (details && !(el.closest('summary') && el.closest('summary').parentElement === details)) return 'details';
    if (el.closest && el.closest('[hidden]')) return 'hidden-attr';
    if (isHidden(el)) return 'css';
    if (el.closest && el.closest('[aria-hidden="true"]')) return 'aria-hidden';
    return null;
  }

  /*
   * scanText({selector}) → { blocks:[{id, tag, text, main, hidden, inScope}], mainSource,
   *   scopeFound, htmlChars, truncated }
   * Blok = najbliższy przodek niebędący tagiem „w linii”; <br> to nowa linia.
   * Nie czyści rejestru id (ważne do następnego scan()), więc wynik pasuje do
   * bieżącej analizy i nakładki.
   */
  function scanText(options = {}) {
    const doc = document;
    const isHidden = makeHiddenCheck(window);
    const main = mainRoot(doc);
    let scopeEl = null;
    if (options.selector) {
      try {
        scopeEl = IonSEO.Selector.querySelectorDeep(options.selector);
      } catch {
        scopeEl = null;
      }
    }
    const order = [];
    const byBlock = new Map();
    let chars = 0;
    let truncated = false;
    const add = (block, text) => {
      let rec = byBlock.get(block);
      if (!rec) {
        if (order.length >= TEXT_LIMITS.blocks) {
          truncated = true;
          return;
        }
        rec = { el: block, parts: [] };
        byBlock.set(block, rec);
        order.push(rec);
      }
      rec.parts.push(text);
    };
    const blockOf = (node) => {
      let el = node.parentElement || (node.getRootNode && node.getRootNode().host) || null;
      while (el && INLINE.has(el.tagName.toUpperCase()) && composedParent(el)) el = composedParent(el);
      return el;
    };
    const walk = (root) => {
      for (const child of root.childNodes) {
        if (truncated) return;
        if (child.nodeType === 3) {
          const v = child.nodeValue;
          if (!v || !v.trim()) continue;
          if (chars + v.length > TEXT_LIMITS.chars) {
            truncated = true;
            return;
          }
          chars += v.length;
          const block = blockOf(child);
          if (block) add(block, v);
        } else if (child.nodeType === 1) {
          const tag = child.tagName.toUpperCase();
          if (NON_TEXT.has(tag) || child.localName === 'ion-seo-overlay') continue;
          if (tag === 'BR') {
            const block = blockOf(child);
            if (block && byBlock.has(block)) byBlock.get(block).parts.push('\n');
            continue;
          }
          walk(child);
          if (child.shadowRoot) walk(child.shadowRoot);
        }
      }
    };
    if (doc.body) walk(doc.body);
    const blocks = order.map((rec) => {
      const el = rec.el;
      const text = TS.clip(rec.parts.join(' ').replace(/[ \t\f\r\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').trim(), TEXT_LIMITS.blockChars);
      const reason = hiddenReason(el, isHidden);
      return {
        id: ref(el),
        tag: el.tagName.toLowerCase(),
        text,
        main: main.el ? containsDeep(main.el, el) : !['nav', 'header', 'aside', 'footer'].includes(sectionOf(el)) && !LANDMARK_TAGS[el.tagName.toUpperCase()],
        hidden: reason,
        inScope: scopeEl ? containsDeep(scopeEl, el) : null,
      };
    }).filter((b) => b.text);
    return {
      blocks,
      mainSource: main.source,
      scopeFound: options.selector ? !!scopeEl : null,
      htmlChars: doc.documentElement ? doc.documentElement.outerHTML.length : 0,
      truncated,
      url: location.href,
    };
  }

  // F-PCK-06: id elementów z bieżącej analizy leżących wewnątrz kontenera.
  function idsWithin(selector) {
    let scopeEl = null;
    try {
      scopeEl = IonSEO.Selector.querySelectorDeep(selector);
    } catch {
      scopeEl = null;
    }
    if (!scopeEl) return { found: false, ids: [] };
    const ids = [];
    for (const [id, r] of registry) {
      const el = r.deref();
      if (el && el.isConnected && containsDeep(scopeEl, el)) ids.push(id);
    }
    return { found: true, ids };
  }

  // v0.2.0 (PPM „SSR vs CSR dla tego elementu”, F-PCK-04): id samego
  // elementu z bieżącej analizy, najbliższego przodka z id (np. blok tekstu
  // dla <b> w akapicie) i elementów w środku.
  function idsAround(selector) {
    let el = null;
    try {
      el = IonSEO.Selector.querySelectorDeep(selector);
    } catch {
      el = null;
    }
    if (!el) return { found: false, self: null, ancestor: null, within: [] };
    let ancestor = null;
    for (let n = composedParent(el); n && !ancestor; n = composedParent(n)) ancestor = idOf.get(n) || null;
    return Object.assign({ found: true, self: idOf.get(el) || null, ancestor }, { within: idsWithin(selector).ids });
  }

  // F-SSR-10: serializowany DOM (bez nakładki Ion SEO), z limitem rozmiaru.
  function serializeDom(maxChars = 5 * 1024 * 1024) {
    const root = document.documentElement.cloneNode(true);
    for (const n of root.querySelectorAll('ion-seo-overlay')) n.remove();
    const dt = document.doctype ? `<!DOCTYPE ${document.doctype.name}>\n` : '';
    const html = dt + root.outerHTML;
    return { ok: true, html: html.slice(0, maxChars), truncated: html.length > maxChars, url: location.href };
  }

  IonSEO.PageScan = { LIMITS, TEXT_LIMITS, SETTLE, fingerprint, fpDiff, settle, settleNeeded, scan, scanBackgrounds, scanText, idsWithin, idsAround, serializeDom, ref, resolve, deepElements };
})(typeof window !== 'undefined' ? window : self);
