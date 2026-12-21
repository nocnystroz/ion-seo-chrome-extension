/*
 * Ion SEO — konwersja HTML → Markdown w PANELU (F-CNT-07) na HTML-u z
 * content/htmlSnapshot.js. Port z IonScrape (shared/htmlToMarkdown.js).
 *
 * Biblioteki zwendorowane w /lib (bez CDN, ładowane przez <script> w
 * popup.html): Turndown 7.2.5 + turndown-plugin-gfm 1.0.2 (MIT) i
 * @mozilla/readability 0.6.0 (Apache-2.0). Licencje: lib/TURNDOWN-LICENSE,
 * lib/TURNDOWN-PLUGIN-GFM-LICENSE, lib/READABILITY-LICENSE.
 *
 * DOMParser tworzy dokument bezwładny: skrypty się nie wykonują, zasoby się
 * nie ładują, a sam dokument nigdy nie trafia do DOM panelu.
 *
 * Tryby: 'element' → samo Turndown na fragmencie; 'page' → Readability
 * (treść główna), potem Turndown; gdy Readability nic nie znajdzie —
 * Turndown na całym <body>.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  function createTurndown() {
    const Turndown = global.TurndownService;
    if (typeof Turndown !== 'function') throw new Error('Brak biblioteki Turndown (lib/turndown.min.js).');
    const td = new Turndown({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '_', hr: '---' });
    if (global.turndownPluginGfm && global.turndownPluginGfm.gfm) td.use(global.turndownPluginGfm.gfm);
    td.remove(['script', 'style', 'noscript', 'template']);
    return td;
  }

  function parse(html, url) {
    const doc = new global.DOMParser().parseFromString(html, 'text/html');
    if (url && doc.head) {
      for (const b of [...doc.querySelectorAll('base')]) b.remove();
      const base = doc.createElement('base');
      base.setAttribute('href', url);
      doc.head.insertBefore(base, doc.head.firstChild);
    }
    return doc;
  }

  function header(title, url, withTitle) {
    const t = IonSEO.t || ((k) => k);
    const lines = [];
    if (withTitle && title) lines.push(`# ${String(title).replace(/\s+/g, ' ').trim()}`, '');
    if (url) lines.push(`${t('mdSourceLabel')}: <${url}>`, '');
    return lines.join('\n');
  }

  // convert({ html, url, title, mode }) → { markdown, title, usedReadability }
  function convert({ html, url, title, mode }) {
    const td = createTurndown();
    if (mode === 'element') {
      const doc = parse(`<!doctype html><html><head></head><body>${html}</body></html>`, url);
      const body = td.turndown(doc.body).trim();
      return { markdown: body ? `${header(title, url, false)}\n${body}\n` : '', title, usedReadability: false };
    }
    const doc = parse(html, url);
    let article = null;
    if (typeof global.Readability === 'function') {
      try {
        article = new global.Readability(doc).parse();
      } catch {
        article = null;
      }
    }
    let body;
    let finalTitle = title;
    if (article && article.content) {
      const articleDoc = parse(`<!doctype html><html><head></head><body>${article.content}</body></html>`, url);
      body = td.turndown(articleDoc.body).trim();
      finalTitle = article.title || title;
    } else {
      // Readability zmienia dokument — do zapasowej ścieżki parsujemy od nowa.
      const fresh = parse(html, url);
      body = td.turndown(fresh.body || fresh.documentElement).trim();
    }
    return { markdown: body ? `${header(finalTitle, url, true)}\n${body}\n` : '', title: finalTitle, usedReadability: !!(article && article.content) };
  }

  IonSEO.HtmlToMarkdown = { convert, createTurndown };
})(typeof window !== 'undefined' ? window : self);
