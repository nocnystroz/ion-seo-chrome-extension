/*
 * Ion SEO — „Źródło vs DOM” (F-SSR-10): ten sam wydruk strukturalny dla
 * surowego HTML-u i serializowanego DOM-u, żeby diff linii porównywał
 * strukturę, a nie formatowanie (zminifikowany HTML ma jedną linię).
 * Oba dokumenty parsuje DOMParser w panelu (bezwładnie: bez skryptów i
 * zasobów). Wynik to tablica napisów — panel wyświetla je przez textContent.
 *
 * Zasady wydruku: jeden element na linię z wcięciem; element z jednym
 * krótkim tekstem w jednej linii (<h1>Tytuł</h1>); treść <script>/<style>
 * skrócona; wartości atrybutów i teksty przycięte; nakładka Ion SEO pominięta;
 * zawartość <template> pokazana jako dzieci.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const LIMITS = { lines: 50000, text: 400, attr: 200, inline: 120, code: 160 };
  const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
  const CODE = new Set(['script', 'style']);

  function clip(s, n) {
    return s.length > n ? `${s.slice(0, n)}… (+${s.length - n})` : s;
  }

  function space(s) {
    return String(s || '').replace(/\s+/g, ' ').trim();
  }

  function startTag(el) {
    const name = el.tagName.toLowerCase();
    const attrs = [...el.attributes].map((a) => (a.value === '' ? a.name : `${a.name}="${clip(space(a.value), LIMITS.attr)}"`));
    return `<${name}${attrs.length ? ' ' + attrs.join(' ') : ''}>`;
  }

  function prettyLines(doc) {
    const out = [];
    let truncated = false;
    const push = (depth, s) => {
      if (out.length >= LIMITS.lines) {
        truncated = true;
        return false;
      }
      out.push('  '.repeat(Math.min(depth, 40)) + s);
      return true;
    };
    const kids = (el) => (el.tagName && el.tagName.toLowerCase() === 'template' && el.content ? el.content.childNodes : el.childNodes);
    const walk = (node, depth) => {
      if (truncated) return;
      if (node.nodeType === 3) {
        const t = space(node.nodeValue);
        if (t) push(depth, clip(t, LIMITS.text));
        return;
      }
      if (node.nodeType === 8) {
        push(depth, `<!-- ${clip(space(node.nodeValue), LIMITS.code)} -->`);
        return;
      }
      if (node.nodeType !== 1) return;
      const name = node.tagName.toLowerCase();
      if (name === 'ion-seo-overlay') return;
      if (VOID.has(name)) {
        push(depth, startTag(node));
        return;
      }
      if (CODE.has(name)) {
        const code = space(node.textContent);
        push(depth, `${startTag(node)}${code ? clip(code, LIMITS.code) : ''}</${name}>`);
        return;
      }
      const children = [...kids(node)].filter((c) => c.nodeType !== 3 || space(c.nodeValue));
      if (!children.length) {
        push(depth, `${startTag(node)}</${name}>`);
        return;
      }
      if (children.length === 1 && children[0].nodeType === 3 && space(children[0].nodeValue).length <= LIMITS.inline) {
        push(depth, `${startTag(node)}${space(children[0].nodeValue)}</${name}>`);
        return;
      }
      push(depth, startTag(node));
      for (const c of children) walk(c, depth + 1);
      push(depth, `</${name}>`);
    };
    if (doc.doctype) push(0, `<!DOCTYPE ${doc.doctype.name}>`);
    if (doc.documentElement) walk(doc.documentElement, 0);
    return { lines: out, truncated };
  }

  function fromHtml(html, DOMParserCtor) {
    const Ctor = DOMParserCtor || global.DOMParser;
    return prettyLines(new Ctor().parseFromString(String(html || ''), 'text/html'));
  }

  /*
   * F-SSR-06: dokument do <iframe sandbox> (bez allow-scripts). Dodatkowe
   * zabezpieczenia poza samym sandboxem: usunięte <script>, meta refresh i
   * atrybuty on*, wstawiony <base href> (zasoby względne z serwera strony) i
   * CSP script-src 'none'. Zasoby (CSS, obrazy, fonty) ładuje przeglądarka z
   * serwerów strony — dlatego podgląd startuje tylko po kliknięciu.
   * v1.6.1 (WK-05): podgląd „bez JS” nie uruchamia trackerów, których zwykła wizyta z JS i banerem zgód by nie
   * uruchomiła: usuwane są <noscript> (piksele GTM / Meta), ramki, preload / prefetch / preconnect, meta http-equiv
   * poza content-type; CSP ma `frame-src 'none'`.
   */
  function sandboxDoc(html, url, DOMParserCtor) {
    const Ctor = DOMParserCtor || global.DOMParser;
    const doc = new Ctor().parseFromString(String(html || ''), 'text/html');
    const own = doc.querySelector('base[href]');
    let baseHref = url;
    try {
      if (own) baseHref = new URL(own.getAttribute('href'), url).href;
    } catch {
      baseHref = url;
    }
    for (const s of [...doc.querySelectorAll('script, noscript, iframe, frame, frameset, base, object, embed, link[rel~="preload" i], link[rel~="prefetch" i], link[rel~="dns-prefetch" i], link[rel~="preconnect" i], link[rel~="modulepreload" i], meta[http-equiv]:not([http-equiv="content-type" i])')]) s.remove();
    for (const el of doc.querySelectorAll('*')) {
      for (const a of [...el.attributes]) if (/^on/i.test(a.name) || (/^(href|src|action|formaction)$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) el.removeAttribute(a.name);
    }
    const head = doc.head || doc.documentElement.insertBefore(doc.createElement('head'), doc.body);
    const csp = doc.createElement('meta');
    csp.setAttribute('http-equiv', 'Content-Security-Policy');
    csp.setAttribute('content', "script-src 'none'; object-src 'none'; frame-src 'none'");
    const base = doc.createElement('base');
    base.setAttribute('href', baseHref);
    head.insertBefore(base, head.firstChild);
    head.insertBefore(csp, head.firstChild);
    return '<!DOCTYPE html>' + doc.documentElement.outerHTML;
  }

  IonSEO.SourceView = { LIMITS, prettyLines, fromHtml, sandboxDoc };
})(typeof window !== 'undefined' ? window : self);
