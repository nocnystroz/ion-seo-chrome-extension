/*
 * Ion SEO — ikony SVG inline (v1.0.1, UX-7 / CP-02) dla mega menu, paska
 * nawigacji i paska bocznego pełnej karty. Jeden zestaw, `currentColor`,
 * `aria-hidden` (nazwa zawsze obok jako tekst). Ścieżki rysowane ręcznie
 * w siatce 24×24 (własne, bez bibliotek). Tworzone przez createElementNS —
 * bez innerHTML.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  const NS = 'http://www.w3.org/2000/svg';

  const PATHS = {
    overview: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 7v5l3 3'],
    audit: ['M9 4h6l1 2h3v15H5V6h3z', 'M8.5 13l2.5 2.5L16 10'],
    headings: ['M5 5v14', 'M13 5v14', 'M5 12h8', 'M17 9l2-1v11'],
    content: ['M5 6h14', 'M5 10h14', 'M5 14h10', 'M5 18h7'],
    links: ['M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1', 'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'],
    images: ['M4 5h16v14H4z', 'M4 16l5-5 4 4 3-3 4 4', 'M15.5 8.5h.01'],
    schema: ['M8 4c-2 0-2 2-2 4s-1 4-3 4c2 0 3 2 3 4s0 4 2 4', 'M16 4c2 0 2 2 2 4s1 4 3 4c-2 0-3 2-3 4s0 4-2 4'],
    indexing: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M16 16l4.5 4.5', 'M8 11l2 2 4-4'],
    http: ['M4 7h12', 'M13 4l3 3-3 3', 'M20 17H8', 'M11 14l-3 3 3 3'],
    render: ['M4 5h16v11H4z', 'M9 20h6', 'M12 16v4', 'M9 9l-2 2 2 2', 'M15 9l2 2-2 2'],
    perf: ['M13 3L5 14h6l-1 7 8-11h-6z'],
    resources: ['M4 6h10', 'M4 11h14', 'M4 16h7', 'M4 21h12', 'M17 3v5', 'M21 8v5'],
    cache: ['M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3z', 'M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6', 'M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3'],
    cookies: ['M12 3a9 9 0 1 0 9 9 3 3 0 0 1-3-3 3 3 0 0 1-3-3 3 3 0 0 1-3-3z', 'M8.5 10.5h.01', 'M14 15h.01', 'M9 16h.01'],
    tech: ['M12 3l9 5-9 5-9-5z', 'M3 12l9 5 9-5', 'M3 16l9 5 9-5'],
    har: ['M6 3h9l4 4v14H6z', 'M15 3v4h4', 'M9 12h7', 'M9 16h7', 'M9 8h3'],
    privacy: ['M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6z', 'M9 12l2 2 4-4'],
    network: ['M12 4v4', 'M12 16v4', 'M6 12H2', 'M22 12h-4', 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M5 5l2.5 2.5', 'M16.5 16.5L19 19'],
    tools: ['M14.5 5.5a4 4 0 0 0-5 5L4 16l4 4 5.5-5.5a4 4 0 0 0 5-5l-2.5 2.5-3-1-1-3z'],
    element: ['M4 4h4', 'M4 4v4', 'M20 4h-4', 'M20 4v4', 'M4 20h4', 'M4 20v-4', 'M20 20h-4', 'M20 20v-4', 'M10 9l7 3-3 1-1 3z'],
    serp: ['M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12z', 'M14.5 14.5L20 20', 'M7.5 8.5h5', 'M7.5 11.5h3'],
    batch: ['M8 6h12', 'M8 12h12', 'M8 18h12', 'M4 6h.01', 'M4 12h.01', 'M4 18h.01'],
    report: ['M6 3h9l4 4v14H6z', 'M14 3v5h5', 'M9 13h7', 'M9 17h5'],
    menu: ['M4 7h16', 'M4 12h16', 'M4 17h16'],
    refresh: ['M20 11a8 8 0 0 0-14.6-4.5L4 8', 'M4 4v4h4', 'M4 13a8 8 0 0 0 14.6 4.5L20 16', 'M20 20v-4h-4'],
    search: ['M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z', 'M15.5 15.5L20 20'],
    star: ['M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z'],
    settings: ['M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', 'M12 2v3', 'M12 19v3', 'M4.9 4.9l2.1 2.1', 'M17 17l2.1 2.1', 'M2 12h3', 'M19 12h3', 'M4.9 19.1L7 17', 'M17 7l2.1-2.1'],
  };

  function svg(name, size = 18) {
    const el = document.createElementNS(NS, 'svg');
    el.setAttribute('viewBox', '0 0 24 24');
    el.setAttribute('width', String(size));
    el.setAttribute('height', String(size));
    el.setAttribute('fill', 'none');
    el.setAttribute('stroke', 'currentColor');
    el.setAttribute('stroke-width', '1.8');
    el.setAttribute('stroke-linecap', 'round');
    el.setAttribute('stroke-linejoin', 'round');
    el.setAttribute('aria-hidden', 'true');
    el.setAttribute('focusable', 'false');
    el.classList.add('ion-icon');
    for (const d of PATHS[name] || PATHS.overview) {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      el.appendChild(p);
    }
    return el;
  }

  IonSEO.Icons = { NAMES: Object.keys(PATHS), svg, has: (n) => Object.prototype.hasOwnProperty.call(PATHS, n) };
})(typeof window !== 'undefined' ? window : self);
