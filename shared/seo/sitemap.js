/*
 * Ion SEO — mapy witryny (F-IDX-04): wykrycie (dyrektywy `Sitemap:` w
 * robots.txt; gdy ich brak — /sitemap.xml i /sitemap_index.xml), parsowanie
 * <urlset> / <sitemapindex> / sitemapy tekstowej, wyszukanie bieżącego URL-a.
 * Czysta logika; XML parsuje DOMParser („application/xml”). Rozpakowanie
 * .xml.gz robi warstwa pobierania (shared/httpRead.js).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const MAX_ENTRIES = 50000; // limit protokołu sitemaps.org na plik
  const MAX_FILES = 25; // ile plików sitemap pobieramy w jednym sprawdzeniu
  const MAX_ALTERNATES = 60; // v1.6.0: wersje językowe (xhtml:link) zapamiętane przy jednym wpisie

  function candidates(origin, robots) {
    const out = [];
    const seen = new Set();
    const add = (url, source) => {
      let abs;
      try {
        abs = new URL(url, origin + '/').href;
      } catch {
        return;
      }
      if (!/^https?:/.test(abs) || seen.has(abs)) return;
      seen.add(abs);
      out.push({ url: abs, source });
    };
    const listed = robots && robots.parsed ? robots.parsed.sitemaps : [];
    for (const s of listed) add(s.url, 'robots');
    if (!out.length) {
      add('/sitemap.xml', 'default');
      add('/sitemap_index.xml', 'default');
    }
    return out;
  }

  function childText(el, name) {
    for (const c of el.children) if (c.localName === name) return String(c.textContent || '').trim();
    return '';
  }

  /*
   * parse(text, DOMParserCtor) → { kind:'urlset'|'index'|'text'|'invalid'|'empty',
   *   entries:[{loc, lastmod, alternates?:[{hreflang, href}]}], truncated, error }
   */
  function parse(text, DOMParserCtor, opts = {}) {
    // v1.6.0: wersje językowe zapamiętujemy tylko przy wpisie analizowanego adresu (opts.alternatesFor) — duże mapy bez narzutu pamięci.
    const altKey = opts.alternatesFor ? looseKey(opts.alternatesFor) : null;
    const src = String(text || '').replace(/^\ufeff/, '').trim();
    if (!src) return { kind: 'empty', entries: [], truncated: false, error: null };
    if (src.startsWith('<')) {
      const Ctor = DOMParserCtor || global.DOMParser;
      const doc = new Ctor().parseFromString(src, 'application/xml');
      const err = doc.getElementsByTagName('parsererror')[0];
      const root = doc.documentElement;
      if (err || !root) return { kind: 'invalid', entries: [], truncated: false, error: err ? String(err.textContent || '').trim().slice(0, 200) : 'no-root' };
      const kind = root.localName === 'urlset' ? 'urlset' : root.localName === 'sitemapindex' ? 'index' : null;
      if (!kind) return { kind: 'invalid', entries: [], truncated: false, error: `<${root.localName}>` };
      const itemName = kind === 'urlset' ? 'url' : 'sitemap';
      const entries = [];
      let truncated = false;
      for (const el of root.children) {
        if (el.localName !== itemName) continue;
        const loc = childText(el, 'loc');
        if (!loc) continue;
        if (entries.length >= MAX_ENTRIES) {
          truncated = true;
          break;
        }
        const entry = { loc, lastmod: childText(el, 'lastmod') || null };
        // v1.6.0 (F-09 c): wersje językowe z <xhtml:link rel="alternate" hreflang> przy wpisie.
        if (kind === 'urlset' && altKey && looseKey(loc) === altKey) {
          const alt = [];
          for (const c of el.children) {
            if (c.localName !== 'link' || alt.length >= MAX_ALTERNATES) continue;
            const rel = String(c.getAttribute('rel') || '').toLowerCase();
            const hl = c.getAttribute('hreflang');
            if (rel.split(/\s+/).includes('alternate') && hl) alt.push({ hreflang: String(hl).slice(0, 40), href: String(c.getAttribute('href') || '').slice(0, 2000) });
          }
          if (alt.length) entry.alternates = alt;
        }
        entries.push(entry);
      }
      return { kind, entries, truncated, error: null };
    }
    const lines = src.split(/\r\n|\r|\n/).map((l) => l.trim()).filter(Boolean);
    const urls = lines.filter((l) => /^https?:\/\/\S+$/i.test(l));
    if (!urls.length || urls.length < lines.length / 2) return { kind: 'invalid', entries: [], truncated: false, error: 'not-a-sitemap' };
    return { kind: 'text', entries: urls.slice(0, MAX_ENTRIES).map((loc) => ({ loc, lastmod: null })), truncated: urls.length > MAX_ENTRIES, error: null };
  }

  function exactKey(url) {
    try {
      const u = new URL(url);
      u.hash = '';
      return u.href;
    } catch {
      return String(url || '');
    }
  }

  // Luźny klucz: bez protokołu, „www.”, końcowego „/” i wielkości liter hosta.
  function looseKey(url) {
    try {
      const u = new URL(url);
      return `${u.hostname.toLowerCase().replace(/^www\./, '')}${u.port ? ':' + u.port : ''}${u.pathname.replace(/\/+$/, '')}${u.search}`;
    } catch {
      return String(url || '');
    }
  }

  // Szukanie adresu w wpisach: 'exact' | 'variant' (np. http vs https, końcowy „/”) | null.
  function find(entries, url) {
    const ex = exactKey(url);
    const lo = looseKey(url);
    let variant = null;
    for (const e of entries) {
      if (exactKey(e.loc) === ex) return { match: 'exact', entry: e };
      if (!variant && looseKey(e.loc) === lo) variant = e;
    }
    return variant ? { match: 'variant', entry: variant } : { match: null, entry: null };
  }

  IonSEO.Sitemap = { MAX_ENTRIES, MAX_FILES, MAX_ALTERNATES, candidates, parse, find, looseKey };
})(typeof window !== 'undefined' ? window : self);
