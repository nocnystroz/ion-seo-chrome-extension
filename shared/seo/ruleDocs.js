/*
 * Ion SEO — oficjalna dokumentacja przy regułach audytu (v1.6.0, D-173 →
 * D-204). Utrzymywana lista: reguła → adresy stron Google Search Central,
 * web.dev / developer.chrome.com, MDN, W3C WCAG 2.2 i ogp.me. Każdy adres
 * sprawdzony (HTTP 200, bez przekierowania na inną stronę) w dniu REVIEWED;
 * strony, które zniknęły (404) albo prowadzą do ogólnej strony głównej
 * (np. dokumentacja kart X / Twitter), są pominięte — reguła wtedy nie ma
 * linku. Adresy tylko jako dane: raport dla developera pokazuje je jako
 * zwykłe linki (otwierane po kliknięciu w nowej karcie, `noopener noreferrer`)
 * — wtyczka sama nic z nich nie pobiera. Po STALE_MONTHS UI raportu dopisuje,
 * że lista może być nieaktualna.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const REVIEWED = '2026-12-24';
  const STALE_MONTHS = 9;

  const G_TITLE = 'https://developers.google.com/search/docs/appearance/title-link';
  const G_SNIPPET = 'https://developers.google.com/search/docs/appearance/snippet';
  const G_MOBILE = 'https://developers.google.com/search/docs/crawling-indexing/mobile/mobile-sites-mobile-first-indexing';
  const G_NOINDEX = 'https://developers.google.com/search/docs/crawling-indexing/block-indexing';
  const G_ROBOTS_META = 'https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag';
  const G_CANONICAL = 'https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls';
  const G_STATUS = 'https://developers.google.com/crawling/docs/troubleshooting/http-status-codes';
  const G_ROBOTS_TXT = 'https://developers.google.com/search/docs/crawling-indexing/robots/intro';
  const G_HREFLANG = 'https://developers.google.com/search/docs/specialty/international/localized-versions';
  const G_URL = 'https://developers.google.com/search/docs/crawling-indexing/url-structure';
  const G_HELPFUL = 'https://developers.google.com/search/docs/fundamentals/creating-helpful-content';
  const G_LINKS = 'https://developers.google.com/search/docs/crawling-indexing/links-crawlable';
  const G_REDIRECTS = 'https://developers.google.com/search/docs/crawling-indexing/301-redirects';
  const G_IMAGES = 'https://developers.google.com/search/docs/appearance/google-images';
  const G_SD = 'https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data';
  const G_SD_POLICIES = 'https://developers.google.com/search/docs/appearance/structured-data/sd-policies';
  const G_JS = 'https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics';
  const G_CWV = 'https://developers.google.com/search/docs/appearance/core-web-vitals';
  const G_PRODUCT = 'https://developers.google.com/search/docs/appearance/structured-data/product-snippet';
  const G_MERCHANT = 'https://developers.google.com/search/docs/appearance/structured-data/merchant-listing';
  const G_BREADCRUMB = 'https://developers.google.com/search/docs/appearance/structured-data/breadcrumb';
  const G_ARTICLE = 'https://developers.google.com/search/docs/appearance/structured-data/article';
  const G_LOCAL = 'https://developers.google.com/search/docs/appearance/structured-data/local-business';
  const WD_LCP = 'https://web.dev/articles/lcp';
  const WD_OPT_LCP = 'https://web.dev/articles/optimize-lcp';
  const WD_CLS = 'https://web.dev/articles/cls';
  const WD_INP = 'https://web.dev/articles/inp';
  const WD_LAZY = 'https://web.dev/articles/browser-level-image-lazy-loading';
  const WD_HTTP_CACHE = 'https://web.dev/articles/http-cache';
  const WD_STRUCTURE = 'https://web.dev/learn/accessibility/structure';
  const CR_LINK_TEXT = 'https://developer.chrome.com/docs/lighthouse/seo/link-text';
  const CR_IMAGES = 'https://developer.chrome.com/docs/lighthouse/performance/uses-optimized-images';
  const CR_COMPRESSION = 'https://developer.chrome.com/docs/lighthouse/performance/uses-text-compression';
  const CR_RENDER_BLOCKING = 'https://developer.chrome.com/docs/performance/insights/render-blocking';
  const CR_CACHE = 'https://developer.chrome.com/docs/performance/insights/cache';
  const MDN_META = 'https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/meta';
  const MDN_SET_COOKIE = 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie';
  const MDN_COOKIES = 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Cookies';
  const MDN_CACHE_CONTROL = 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cache-Control';
  const W3_LANG = 'https://www.w3.org/WAI/WCAG22/Understanding/language-of-page.html';
  const W3_NON_TEXT = 'https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html';
  const W3_LINK_PURPOSE = 'https://www.w3.org/WAI/WCAG22/Understanding/link-purpose-in-context.html';
  const W3_NAME_ROLE = 'https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html';
  const W3_LABELS = 'https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html';
  const W3_BYPASS = 'https://www.w3.org/WAI/WCAG22/Understanding/bypass-blocks.html';
  const W3_RESIZE = 'https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html';
  const OGP = 'https://ogp.me/';

  // Reguła (id z shared/seo/auditRules.js) → adresy w kolejności ważności. Brak wpisu = brak linku.
  const DOCS = {
    'title-present': [G_TITLE], 'title-length': [G_TITLE], 'title-px': [G_TITLE], 'title-single': [G_TITLE],
    'desc-present': [G_SNIPPET], 'desc-length': [G_SNIPPET], 'desc-single': [G_SNIPPET],
    viewport: [G_MOBILE], charset: [MDN_META], lang: [W3_LANG],
    noindex: [G_NOINDEX, G_ROBOTS_META], 'canonical-present': [G_CANONICAL], 'canonical-valid': [G_CANONICAL],
    'http-status': [G_STATUS], 'robots-allowed': [G_ROBOTS_TXT], hreflang: [G_HREFLANG], 'url-hygiene': [G_URL],
    'h1-present': [WD_STRUCTURE], 'h1-single': [WD_STRUCTURE], 'headings-order': [WD_STRUCTURE], 'headings-empty': [WD_STRUCTURE],
    'words-min': [G_HELPFUL],
    'links-internal': [G_LINKS], 'links-crawlable': [G_LINKS], 'links-anchor-empty': [G_LINKS, CR_LINK_TEXT], 'links-generic': [CR_LINK_TEXT, G_LINKS],
    'links-broken': [G_STATUS], 'links-redirects': [G_REDIRECTS], 'links-mixed-rel': [G_LINKS],
    'img-alt': [G_IMAGES, W3_NON_TEXT], 'img-dims': [WD_CLS], 'img-broken': [G_IMAGES], 'img-weight': [CR_IMAGES], 'img-oversized': [CR_IMAGES],
    'schema-present': [G_SD], 'jsonld-valid': [G_SD, G_SD_POLICIES], 'rich-required': [G_SD, G_SD_POLICIES],
    'og-basic': [OGP],
    'ssr-h1': [G_JS], 'ssr-content': [G_JS], 'ssr-links': [G_JS, G_LINKS], 'ssr-meta': [G_JS],
    'cwv-lcp': [WD_LCP, WD_OPT_LCP, G_CWV], 'cwv-cls': [WD_CLS, G_CWV], 'cwv-inp': [WD_INP, G_CWV],
    'res-blocking': [CR_RENDER_BLOCKING], 'res-compression': [CR_COMPRESSION], 'res-oversized': [CR_IMAGES], 'res-lazy': [WD_LAZY],
    'cch-static': [CR_CACHE, MDN_CACHE_CONTROL], 'cch-html': [WD_HTTP_CACHE, MDN_CACHE_CONTROL], 'cch-validators': [WD_HTTP_CACHE],
    'cki-secure': [MDN_SET_COOKIE], 'cki-httponly': [MDN_SET_COOKIE], 'cki-samesite': [MDN_SET_COOKIE], 'cki-size': [MDN_COOKIES], 'cki-lifetime': [MDN_SET_COOKIE], 'cki-url-session': [MDN_COOKIES],
    'a11y-link-name': [W3_LINK_PURPOSE], 'a11y-button-name': [W3_NAME_ROLE], 'a11y-labels': [W3_LABELS], 'a11y-main': [W3_BYPASS], 'a11y-zoom': [W3_RESIZE], 'a11y-iframe-title': [W3_NAME_ROLE],
    'p-product-schema': [G_PRODUCT, G_MERCHANT], 'p-product-offer': [G_MERCHANT, G_PRODUCT], 'p-breadcrumbs': [G_BREADCRUMB],
    'p-article-schema': [G_ARTICLE], 'p-article-author': [G_ARTICLE], 'p-article-date': [G_ARTICLE],
    'p-local-business': [G_LOCAL], 'p-local-phone': [G_LOCAL], 'p-local-address': [G_LOCAL],
  };

  const forRule = (id) => (Object.prototype.hasOwnProperty.call(DOCS, id) ? DOCS[id].slice() : []);

  function isStale(now) {
    const d = new Date(`${REVIEWED}T00:00:00Z`);
    const n = new Date(now || Date.now());
    return (n.getUTCFullYear() - d.getUTCFullYear()) * 12 + (n.getUTCMonth() - d.getUTCMonth()) >= STALE_MONTHS;
  }

  // Krótka etykieta linku: „developers.google.com › title-link”.
  function label(url) {
    try {
      const u = new URL(url);
      const last = u.pathname.replace(/\/+$/, '').split('/').pop().replace(/\.html$/, '');
      return last ? `${u.hostname} › ${last}` : u.hostname;
    } catch {
      return String(url);
    }
  }

  IonSEO.RuleDocs = { REVIEWED, STALE_MONTHS, DOCS, forRule, isStale, label };
})(typeof window !== 'undefined' ? window : self);
