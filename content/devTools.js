/*
 * Ion SEO — narzędzia inspirowane Web Developer (F-DEV-01…03), świat
 * ISOLATED. Kod WD NIE jest kopiowany (GPL-3.0 ≠ MIT, R12) — to własna
 * implementacja funkcji z tych samych kategorii.
 *
 *  - F-DEV-01 „Wyłącz CSS”: arkusze (<link>, <style>, otwarte shadow roots,
 *    adoptedStyleSheets) przez `disabled`, atrybuty style przeniesione do
 *    data-ionseo-style; przywrócenie bez przeładowania. Style dodane przez
 *    stronę PO wyłączeniu nie są wyłączane (uczciwie opisane w panelu).
 *  - F-DEV-02 „Obrys”: landmarki, nagłówki, tabele, ramki, przestarzałe
 *    znaczniki, zasoby http na stronie https — przez nakładkę (highlighter.js).
 *  - F-DEV-03 „Informacje”: <meta>, <link>, skrypty, style z hostem, NAZWY
 *    cookies z document.cookie (bez wartości; HttpOnly są niewidoczne).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  if (IonSEO.DevTools) return; // ponowne wstrzyknięcie: zachowaj stan „CSS wyłączony”

  const STYLE_ATTR = 'data-ionseo-style';
  const MAX_ITEMS = 1500;
  const MAX_INFO = 500;
  const HOST_TAG = 'ION-SEO-OVERLAY';
  const DEPRECATED = 'acronym, applet, basefont, bgsound, big, blink, center, dir, font, frame, frameset, isindex, keygen, listing, marquee, menuitem, multicol, nextid, nobr, noembed, plaintext, spacer, strike, tt, xmp';
  const LANDMARK_SEL = 'main, nav, header, footer, aside, form[aria-label], form[aria-labelledby], section[aria-label], section[aria-labelledby], [role="main"], [role="navigation"], [role="banner"], [role="contentinfo"], [role="complementary"], [role="search"], [role="region"]';

  const state = { cssOff: false, sheets: [], adopted: [], inline: 0 };
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();

  function roots() {
    const out = [document];
    for (const el of IonSEO.PageScan.deepElements(document, [])) if (el.shadowRoot) out.push(el.shadowRoot);
    return out;
  }

  function cssOff() {
    if (state.cssOff) return status();
    for (const root of roots()) {
      for (const sheet of [...(root.styleSheets || [])]) {
        if (!sheet.disabled) {
          sheet.disabled = true;
          state.sheets.push(sheet);
        }
      }
      if (Array.isArray(root.adoptedStyleSheets) && root.adoptedStyleSheets.length) {
        state.adopted.push({ root, sheets: [...root.adoptedStyleSheets] });
        try {
          root.adoptedStyleSheets = [];
        } catch {
          /* środowisko bez adoptedStyleSheets */
        }
      }
      for (const el of root.querySelectorAll('[style]')) {
        if (el.tagName === HOST_TAG) continue;
        el.setAttribute(STYLE_ATTR, el.getAttribute('style'));
        el.removeAttribute('style');
        state.inline++;
      }
    }
    state.cssOff = true;
    return status();
  }

  function cssOn() {
    for (const sheet of state.sheets) sheet.disabled = false;
    for (const { root, sheets } of state.adopted) {
      try {
        root.adoptedStyleSheets = sheets;
      } catch {
        /* jw. */
      }
    }
    for (const root of roots()) {
      for (const el of root.querySelectorAll(`[${STYLE_ATTR}]`)) {
        el.setAttribute('style', el.getAttribute(STYLE_ATTR));
        el.removeAttribute(STYLE_ATTR);
      }
    }
    state.sheets = [];
    state.adopted = [];
    state.inline = 0;
    state.cssOff = false;
    return status();
  }

  function status() {
    return { ok: true, cssOff: state.cssOff, sheets: state.sheets.length, adopted: state.adopted.reduce((n, a) => n + a.sheets.length, 0), inline: state.inline };
  }

  function visible(el) {
    const r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    return !!r && (r.width > 0 || r.height > 0);
  }

  function landmarkLabel(el) {
    const role = el.getAttribute('role');
    const name = norm(el.getAttribute('aria-label'));
    return (role || el.tagName.toLowerCase()) + (name ? ` „${name.slice(0, 30)}”` : '');
  }

  // kind → [{id, label, kind (kolor), title}]
  const OUTLINES = {
    landmarks: () => [...document.querySelectorAll(LANDMARK_SEL)].map((el) => ({ el, label: landmarkLabel(el), kind: 'landmark' })),
    headings: () => [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((el) => ({ el, label: el.tagName, kind: el.tagName.toLowerCase(), title: norm(el.textContent).slice(0, 120) })),
    tables: () => [...document.querySelectorAll('table')].map((el) => ({ el, label: el.querySelector('th') || el.querySelector('caption') ? 'table' : 'table (layout?)', kind: 'table' })),
    frames: () => [...document.querySelectorAll('iframe, frame, embed, object')].map((el) => ({ el, label: el.tagName.toLowerCase(), kind: 'info', title: el.getAttribute('src') || el.getAttribute('data') || '' })),
    deprecated: () => [...document.querySelectorAll(DEPRECATED)].map((el) => ({ el, label: `<${el.tagName.toLowerCase()}>`, kind: 'warning' })),
    insecure: () => (location.protocol !== 'https:' ? [] : [...document.querySelectorAll('[src^="http:"], [href^="http:"]:not(a), form[action^="http:"]')].map((el) => ({ el, label: 'http:', kind: 'error', title: el.getAttribute('src') || el.getAttribute('href') || el.getAttribute('action') }))),
  };

  // v1.8.1: pozycje obrysu bez rysowania — „Pokaż na stronie” łączy kilka rodzajów (content/quickShow.js).
  function collect(kind) {
    const fn = OUTLINES[kind];
    if (!fn) return [];
    return fn().filter((x) => x.el.tagName !== HOST_TAG && visible(x.el)).slice(0, MAX_ITEMS).map((x) => ({ id: IonSEO.PageScan.ref(x.el), label: x.label, kind: x.kind, title: x.title || x.label }));
  }

  function outline(kind) {
    const fn = OUTLINES[kind];
    if (!fn) return { ok: false, error: 'kind' };
    const all = fn().filter((x) => x.el.tagName !== HOST_TAG);
    const shown = all.filter((x) => visible(x.el)).slice(0, MAX_ITEMS);
    const items = shown.map((x) => ({ id: IonSEO.PageScan.ref(x.el), label: x.label, kind: x.kind, title: x.title || x.label }));
    const res = IonSEO.Highlighter.show('dev-outline', items);
    return Object.assign({ ok: true, kind, total: all.length, invisible: all.length - shown.length }, res);
  }

  function hostOf(u) {
    try {
      return new URL(u, location.href).host;
    } catch {
      return '';
    }
  }
  const party = (u) => (hostOf(u).replace(/^www\./, '') === location.host.replace(/^www\./, '') ? 'first' : 'third');

  function info() {
    const metas = [...document.querySelectorAll('meta')].slice(0, MAX_INFO).map((m) => ({
      key: m.getAttribute('name') ? `name=${m.getAttribute('name')}` : m.getAttribute('property') ? `property=${m.getAttribute('property')}` : m.getAttribute('http-equiv') ? `http-equiv=${m.getAttribute('http-equiv')}` : m.hasAttribute('charset') ? 'charset' : m.getAttribute('itemprop') ? `itemprop=${m.getAttribute('itemprop')}` : '—',
      value: String(m.getAttribute('content') || m.getAttribute('charset') || '').slice(0, 500),
    }));
    const links = [...document.querySelectorAll('link')].slice(0, MAX_INFO).map((l) => ({ rel: String(l.getAttribute('rel') || ''), href: l.href || l.getAttribute('href') || '', extra: ['hreflang', 'media', 'as', 'type', 'sizes', 'crossorigin'].filter((a) => l.hasAttribute(a)).map((a) => `${a}=${l.getAttribute(a)}`).join(' ') }));
    const scripts = [...document.querySelectorAll('script')].slice(0, MAX_INFO).map((s) => ({
      src: s.src || '',
      host: s.src ? hostOf(s.src) : '',
      party: s.src ? party(s.src) : 'inline',
      type: String(s.getAttribute('type') || ''),
      flags: ['async', 'defer', 'nomodule'].filter((a) => s.hasAttribute(a)).concat(s.type === 'module' ? ['module'] : []).join(' '),
      size: s.src ? null : (s.textContent || '').length,
    }));
    const styles = [...document.querySelectorAll('link[rel~="stylesheet"], style')].slice(0, MAX_INFO).map((s) => ({ href: s.tagName === 'LINK' ? s.href : '', host: s.tagName === 'LINK' ? hostOf(s.href) : '', party: s.tagName === 'LINK' ? party(s.href) : 'inline', media: String(s.getAttribute('media') || ''), size: s.tagName === 'STYLE' ? (s.textContent || '').length : null }));
    let cookies = [];
    try {
      cookies = String(document.cookie || '').split(';').map((c) => c.trim()).filter(Boolean).slice(0, MAX_INFO).map((c) => {
        const i = c.indexOf('=');
        return { name: (i < 0 ? c : c.slice(0, i)).slice(0, 120), length: i < 0 ? 0 : c.length - i - 1 };
      });
    } catch {
      cookies = [];
    }
    return { ok: true, url: location.href, doctype: document.doctype ? document.doctype.name : null, compatMode: document.compatMode, metas, links, scripts, styles, cookies, counts: { elements: document.getElementsByTagName('*').length } };
  }

  IonSEO.DevTools = { cssOff, cssOn, status, outline, collect, info, OUTLINES: Object.keys(OUTLINES) };
})(typeof window !== 'undefined' ? window : self);
