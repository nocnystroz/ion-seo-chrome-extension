/*
 * Ion SEO — „Pokaż na stronie” z menu ikony (v1.8.1), świat ISOLATED. Wstrzykiwane na kliknięcie
 * (grant activeTab) po CONTENT_FILES i shared/seo/links.js. Tylko odczyt DOM i nakładka — bez sieci.
 * Nie woła PageScan.scan() (nie unieważnia identyfikatorów otwartego panelu) — same PageScan.ref().
 * Napisy legendy przychodzą z service workera (strings.js), tu tylko textContent nakładki.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  if (IonSEO.QuickShow) return;

  let quickCss = false; // CSS wyłączony przez tę akcję → ✕ / Esc go przywraca
  let hooked = false;

  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const all = () => IonSEO.PageScan.deepElements(document, []).filter((el) => el.tagName.toLowerCase() !== 'ion-seo-overlay');
  const tagOf = (el) => el.tagName.toLowerCase();
  const fill = (tpl, v) => String(tpl || '').replace('§', () => v);
  const item = (el, label, kind, title) => ({ id: IonSEO.PageScan.ref(el), label, kind, title: title || label });

  function headings() {
    return all().filter((el) => /^h[1-6]$/.test(tagOf(el))).map((el) => item(el, tagOf(el).toUpperCase(), tagOf(el), `${tagOf(el).toUpperCase()}: ${norm(el.textContent).slice(0, 200)}`));
  }

  function images(L, onlyMissing) {
    const out = [];
    for (const el of all()) {
      if (tagOf(el) !== 'img') continue;
      const alt = el.hasAttribute('alt') ? norm(el.getAttribute('alt')) : null;
      const src = el.currentSrc || el.getAttribute('src') || '';
      if (alt === null) out.push(item(el, L.altMissing, 'noalt', `${L.altMissing} · ${src}`));
      else if (!onlyMissing) out.push(alt ? item(el, fill(L.alt, alt), 'alt', `alt: ${alt}`) : item(el, L.altEmpty, 'altempty', src));
    }
    return out;
  }

  // Ta sama klasyfikacja co zakładka Linki (IonSEO.Links.classify).
  function links() {
    const pageHost = location.hostname.toLowerCase().replace(/^www\./, '');
    const out = [];
    for (const el of all()) {
      const tag = tagOf(el);
      if (tag !== 'a' && tag !== 'area') {
        const role = el.getAttribute('role') === 'link';
        const nav = el.hasAttribute('onclick') && /location|href|navigate|window\.open/i.test(el.getAttribute('onclick'));
        if ((role || el.hasAttribute('data-href') || nav) && !(el.closest && el.closest('a[href]'))) out.push({ el, kind: 'pseudo' });
        continue;
      }
      const href = el.getAttribute('href') !== null ? el.getAttribute('href') : el.getAttribute('xlink:href');
      let abs = null;
      if (href !== null) {
        try {
          abs = new URL(href.trim(), document.baseURI).href;
        } catch {
          abs = href;
        }
      }
      const kind = IonSEO.Links.classify({ href, abs }, pageHost);
      const text = norm(el.textContent);
      const alts = [...el.querySelectorAll('img')].map((i) => norm(i.getAttribute('alt'))).filter(Boolean).join(' ');
      // <a name> / kotwice bez href to nie „link niedostępny dla robotów” (jak w PageScan).
      if (href === null && !el.hasAttribute('onclick') && el.getAttribute('role') !== 'link' && !el.hasAttribute('data-href') && !(text && !el.hasAttribute('aria-current') && !el.hasAttribute('name'))) continue;
      const anchor = text || alts || norm(el.getAttribute('aria-label')) || norm(el.getAttribute('title'));
      const nofollow = String(el.getAttribute('rel') || '').toLowerCase().split(/\s+/).includes('nofollow');
      out.push({ el, kind, anchor, nofollow, url: abs || '' });
    }
    return out;
  }

  const linkItems = (pred, label, color) => links().filter(pred).map((l) => item(l.el, label, color, l.url || label));

  function noAnchor(L) {
    const out = [];
    for (const l of links()) {
      if (l.kind === 'pseudo' || IonSEO.Links.UNCRAWLABLE.includes(l.kind)) out.push(item(l.el, L.uncrawlable, 'uncrawlable', l.url || L.uncrawlable));
      else if ((l.kind === 'internal' || l.kind === 'external') && !l.anchor) out.push(item(l.el, L.noAnchor, 'noanchor', l.url));
    }
    return out;
  }

  function outline() {
    const out = [];
    for (const kind of ['landmarks', 'tables', 'frames', 'insecure']) out.push(...IonSEO.DevTools.collect(kind));
    return out;
  }

  // Microdata / RDFa da się obrysować; JSON-LD nie ma elementów na stronie — tylko licznik w legendzie.
  function schema() {
    return all().filter((el) => el.hasAttribute('itemscope') || el.hasAttribute('typeof')).map((el) => {
      const type = norm(el.getAttribute('itemtype') || el.getAttribute('typeof')).split(/[\s/#]+/).filter(Boolean).pop() || (el.hasAttribute('itemscope') ? 'itemscope' : 'typeof');
      return item(el, type, 'info');
    });
  }

  async function vitals(kind) {
    if (!IonSEO.Cwv) return [];
    await new Promise((r) => setTimeout(r, 400)); // web-vitals oddaje zbuforowane wpisy asynchronicznie
    const res = IonSEO.Cwv.result();
    if (kind === 'lcp') return res.lcpId ? [{ id: res.lcpId, label: 'LCP', kind: 'lcp', title: 'LCP' }] : [];
    return (res.clsNodes || []).filter((n) => n.id).map((n) => ({ id: n.id, label: `CLS ${n.value}`, kind: 'cls', title: n.tag }));
  }

  function restoreCss() {
    if (quickCss) IonSEO.DevTools.cssOn();
    quickCss = false;
  }

  function clearAll() {
    IonSEO.Highlighter.clear();
    // Otwarty panel odznacza swoje przełączniki.
    try {
      chrome.runtime.sendMessage({ type: IonSEO.MSG.OVERLAY_CLEARED, reason: 'quick' }, () => void chrome.runtime.lastError);
    } catch {
      /* kontekst wtyczki unieważniony */
    }
  }

  const BUILD = {
    headings: () => headings(),
    alts: (L) => images(L, false),
    noalt: (L) => images(L, true),
    internal: (L) => linkItems((l) => l.kind === 'internal', L.internal, 'internal'),
    external: (L) => linkItems((l) => l.kind === 'external', L.external, 'external'),
    nofollow: (L) => linkItems((l) => l.nofollow, 'nofollow', 'nofollow'),
    noanchor: (L) => noAnchor(L),
    lcp: () => vitals('lcp'),
    cls: () => vitals('cls'),
    outline: () => outline(),
    schema: () => schema(),
    'css-off': () => [],
  };

  // → {ok, off} albo {ok, off:false, shown}. Drugie wywołanie tego samego rodzaju wyłącza.
  async function run(kind, L) {
    const H = IonSEO.Highlighter;
    if (!BUILD[kind] || !H) return { ok: false };
    if (!hooked && H.onClose) {
      H.onClose(restoreCss);
      hooked = true;
    }
    const group = `qa-${kind}`;
    const cssActive = kind === 'css-off' && IonSEO.DevTools.status().cssOff;
    if (cssActive || (kind !== 'css-off' && H.state().counts[group] !== undefined)) {
      if (kind === 'css-off') {
        quickCss = false;
        IonSEO.DevTools.cssOn();
      }
      clearAll();
      return { ok: true, off: true };
    }
    const items = await BUILD[kind](L);
    clearAll();
    if (kind === 'css-off') {
      IonSEO.DevTools.cssOff();
      quickCss = true;
    }
    const jsonld = kind === 'schema' ? document.querySelectorAll('script[type="application/ld+json"]').length : 0;
    const legend = [{ kind: 'default', text: kind === 'css-off' ? L.name : `${L.name}: ${items.length}` }];
    if (jsonld) legend.push({ kind: 'hidden', text: fill(L.jsonld, String(jsonld)) });
    // Legenda z kolorami dla zestawów mieszanych (alty, linki bez anchora).
    const kinds = new Map();
    for (const it of items) if (kind === 'alts' || kind === 'noanchor') kinds.set(it.kind, (kinds.get(it.kind) || 0) + 1);
    const names = { alt: L.altWith, altempty: L.altEmpty, noalt: L.altMissing, noanchor: L.noAnchor, uncrawlable: L.uncrawlable };
    for (const [k, n] of kinds) legend.push({ kind: k, text: `${names[k]} (${n})` });
    const res = H.show(group, items, { legend, ui: { title: L.title, close: L.close } });
    return { ok: true, off: false, shown: kind === 'css-off' ? 0 : res.shown, total: items.length, jsonld };
  }

  IonSEO.QuickShow = { run, KINDS: Object.keys(BUILD) };
})(typeof window !== 'undefined' ? window : self);
