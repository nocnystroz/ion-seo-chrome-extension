/*
 * Ion SEO — zbieranie sygnałów technologii ze strony (v1.9.0). Funkcja SAMOWYSTARCZALNA: idzie przez
 * chrome.scripting.executeScript({world:'MAIN'}) na kliknięcie (grant activeTab / zgoda na domenę),
 * więc widzi zmienne JS strony. Tylko odczyt; nic nie wysyła. Wynik jest niezaufany (strona może
 * podmienić własne globalne) — to wyłącznie wskazówka o technologii.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  function collect(want) {
    const cut = (v, n) => String(v === null || v === undefined ? '' : v).slice(0, n);
    const out = { url: location.href, metas: {}, urls: [], js: {}, dom: {}, inline: '', html: '', cookies: [] };
    for (const m of document.querySelectorAll('meta[name]')) {
      const n = cut(m.getAttribute('name'), 60).toLowerCase();
      if (n === '__proto__') continue;
      if (!Object.prototype.hasOwnProperty.call(out.metas, n)) out.metas[n] = [];
      if (out.metas[n].length < 5) out.metas[n].push(cut(m.getAttribute('content'), 300));
    }
    const urls = new Set();
    for (const el of document.querySelectorAll('script[src], link[href], iframe[src]')) {
      if (urls.size >= 600) break;
      const u = el.getAttribute('src') || el.getAttribute('href');
      if (u && !u.startsWith('data:')) urls.add(cut(u, 2000));
    }
    out.urls = [...urls];
    for (const sc of document.querySelectorAll('script:not([src])')) {
      if (out.inline.length >= 200000) break;
      out.inline += cut(sc.textContent, 4000) + '\n';
    }
    out.html = document.documentElement ? cut(document.documentElement.outerHTML, 200000) : '';
    for (const path of want.js) {
      try {
        let v = window;
        for (const part of path.split('.')) {
          if (v === null || v === undefined) break;
          v = v[part];
        }
        if (v !== undefined && v !== null) out.js[path] = typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? cut(v, 200) : '';
      } catch {
        /* getter strony rzucił — pomijamy */
      }
    }
    for (const [sel, attrs] of want.dom) {
      try {
        const el = document.querySelector(sel);
        if (!el) continue;
        const a = {};
        for (const name of attrs) if (el.hasAttribute(name)) a[name] = cut(el.getAttribute(name), 500);
        out.dom[sel] = { text: cut(el.textContent, 500), attrs: a };
      } catch {
        /* niepoprawny selektor */
      }
    }
    try {
      out.cookies = document.cookie.split(';').map((c) => cut(c.split('=')[0].trim(), 120)).filter(Boolean).slice(0, 200);
    } catch {
      /* sandbox bez cookie */
    }
    return out;
  }

  IonSEO.TechCollect = { collect };
})(typeof window !== 'undefined' ? window : self);
