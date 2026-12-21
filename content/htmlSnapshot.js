/*
 * Ion SEO — migawka HTML strony albo wskazanego elementu do „Kopiuj jako
 * Markdown” (F-CNT-07). Port z IonScrape (content/htmlSnapshot.js) bez
 * czyszczenia popupów (PageCleaner) — treść główną wybiera Readability w
 * panelu (D-33). Konwersja HTML → Markdown: shared/htmlToMarkdown.js (panel).
 *
 * Wszystko na KLONIE — oryginalnej strony nie zmieniamy:
 *  1. adresy href/src/srcset/poster/action → absolutne (w panelu dokument
 *     ma inny adres bazowy),
 *  2. wycinamy script/style/noscript/template/link[rel=stylesheet] oraz
 *     nakładkę wtyczki (<ion-seo-overlay>).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  // Wiadomości Chrome mają limit 64 MB; tak duża strona i tak nie da sensownego Markdownu.
  const MAX_HTML_CHARS = 15 * 1024 * 1024;

  const STRIP_SELECTOR = ['script', 'style', 'noscript', 'template', 'link[rel~="stylesheet"]', 'link[rel~="preload"]', 'ion-seo-overlay'].join(', ');
  const URL_ATTRS = ['href', 'src', 'poster', 'action', 'cite', 'data-src'];

  function toAbsolute(value, base) {
    const v = String(value || '').trim();
    if (!v || /^javascript:/i.test(v)) return null;
    try {
      return new URL(v, base).href;
    } catch {
      return v;
    }
  }

  function absolutizeSrcset(value, base) {
    return String(value || '')
      .split(',')
      .map((part) => {
        const bits = part.trim().split(/\s+/);
        if (!bits[0]) return '';
        bits[0] = toAbsolute(bits[0], base) || bits[0];
        return bits.join(' ');
      })
      .filter(Boolean)
      .join(', ');
  }

  function absolutizeTree(root, base) {
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (!el.getAttribute) continue;
      for (const attr of URL_ATTRS) {
        if (!el.hasAttribute(attr)) continue;
        const abs = toAbsolute(el.getAttribute(attr), base);
        if (abs === null) el.removeAttribute(attr);
        else el.setAttribute(attr, abs);
      }
      for (const attr of ['srcset', 'data-srcset']) if (el.hasAttribute(attr)) el.setAttribute(attr, absolutizeSrcset(el.getAttribute(attr), base));
      // Leniwe obrazy: prawdziwy adres bywa tylko w data-src.
      if (el.tagName === 'IMG' && el.hasAttribute('data-src')) {
        const src = el.getAttribute('src') || '';
        if (!src || /^data:/i.test(src)) el.setAttribute('src', el.getAttribute('data-src'));
      }
    }
  }

  function finish(clone, mode) {
    absolutizeTree(clone, document.baseURI || location.href);
    for (const el of [...clone.querySelectorAll(STRIP_SELECTOR)]) el.remove();
    const html = clone.outerHTML;
    if (html.length > MAX_HTML_CHARS) return { ok: false, error: 'too-large', sizeMb: Math.round(html.length / 1024 / 1024) };
    return { ok: true, mode, html, title: document.title || '', url: location.href };
  }

  function snapshotDocument() {
    return finish(document.documentElement.cloneNode(true), 'page');
  }

  // Element wskazany selektorem (także „host >>> element” w otwartym Shadow DOM).
  function snapshotElement(selector) {
    let el = null;
    try {
      el = IonSEO.Selector.querySelectorDeep(selector);
    } catch {
      el = null;
    }
    if (!el) return { ok: false, error: 'not-found' };
    return finish(el.cloneNode(true), 'element');
  }

  IonSEO.HtmlSnapshot = { MAX_HTML_CHARS, snapshotDocument, snapshotElement, absolutizeTree };
})(typeof window !== 'undefined' ? window : self);
