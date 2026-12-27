/*
 * Ion SEO — nakładka podświetleń na stronie (01 §6.8, F-HDR-02, F-LNK-03,
 * F-IMG-02). Świat ISOLATED.
 *
 * Host <ion-seo-overlay> pod document.documentElement z ZAMKNIĘTYM shadow
 * rootem: style strony nie wpływają na nakładkę, a skrypty strony nie
 * sięgną do jej wnętrza. Host: position:fixed; inset:0; pointer-events:none —
 * strona pozostaje w pełni klikalna. Klikalne są tylko małe etykiety boksów
 * (decyzja D-19): klik → MSG.ELEMENT_CLICKED {id, group} do panelu.
 *
 * Boksy liczymy z getClientRects()/getBoundingClientRect w requestAnimationFrame
 * po scroll/resize oraz co 1 s, dopóki coś jest podświetlone (strona może
 * zmieniać układ bez scrolla). Jeśli strona usunie hosta, MutationObserver
 * odtwarza go (maks. 3 razy). Elementy wskazujemy przez id z PageScan.
 *
 * v1.0.1 (PG-01, PG-02): legenda dla każdej grupy (z panelu albo zbudowana
 * z etykiet pozycji) z przyciskiem ✕ — obok etykiet jedyny klikalny element
 * nakładki (D-19). ✕ albo Esc na stronie (tylko gdy jest aktywna nakładka
 * i picker nie działa) czyści wszystko i wysyła OVERLAY_CLEARED {reason}.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  // Ponowne wstrzyknięcie: zachowaj istniejącą instancję (jej host i listenery).
  if (IonSEO.Highlighter) return;

  const HOST_TAG = 'ion-seo-overlay';
  const MAX_BOXES = 2000;
  const MAX_RECREATE = 3;
  const PULSE_MS = 1600;
  const REFRESH_MS = 1000;

  const COLORS = {
    h1: '#c0392b', h2: '#d35400', h3: '#b7950b', h4: '#1e8449', h5: '#1f618d', h6: '#6c3483',
    nofollow: '#d35400', external: '#1f618d', internal: '#1e8449', noanchor: '#c0392b', uncrawlable: '#6c3483',
    noalt: '#c0392b', broken: '#7b241c', oversized: '#d35400', heavy: '#6c3483',
    error: '#c0392b', warning: '#d35400', info: '#1f618d',
    pulse: '#0d4a24', default: '#0d4a24', // v1.4.2 (D-162): ton marki ion301 (mid), ciemniejszy od zieleni SSR/H4 #1e8449
    // v0.2.0: klasy pochodzenia SSR vs CSR (01 §6.2; SSR-usunięty jest tylko na liście w panelu)
    ssr: '#1e8449', 'ssr-modified': '#d35400', 'ssr-streamed': '#7d9b16', 'js-data-only': '#b7950b', 'csr-added': '#1f618d',
    // v0.4.0: wydajność (element LCP, źródła CLS); v0.5.0: obrysy narzędzi (F-DEV-02)
    lcp: '#8e44ad', cls: '#d35400', landmark: '#0d4a24', table: '#1f618d', hidden: '#7f8c8d', a11y: '#c0392b',
    // v1.5.0 (F-12): tekst alt na obrazach — jest (niebieski), pusty / dekoracyjny (szary, biały 5,7:1), brak = noalt (czerwony)
    alt: '#1f618d', altempty: '#5d6d7e',
  };
  const MAX_LEGEND = 8;

  const CSS = `
    :host { all: initial; }
    .box { position: absolute; box-sizing: border-box; pointer-events: none;
      outline: 2px solid var(--c); outline-offset: 0; background: color-mix(in srgb, var(--c) 12%, transparent); }
    .label { position: absolute; pointer-events: auto; cursor: pointer; white-space: nowrap; max-width: 260px;
      overflow: hidden; text-overflow: ellipsis; padding: 0 4px; border-radius: 3px; background: var(--c); color: #fff;
      font: 600 10px/15px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; }
    .label:hover { filter: brightness(1.15); }
    .pulse { animation: ion-pulse 0.4s ease-in-out 4 alternate; outline-width: 3px; }
    @keyframes ion-pulse { from { outline-offset: 0; } to { outline-offset: 4px; } }
    .hidden { display: none; }
    .legend { position: fixed; left: 8px; bottom: 8px; pointer-events: none; background: rgba(255,255,255,.95); color: #222;
      border: 1px solid #999; border-radius: 4px; padding: 4px 6px; box-shadow: 0 1px 4px rgba(0,0,0,.25);
      font: 11px/16px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; }
    .legend div { white-space: nowrap; }
    .legend .head { display: flex; align-items: center; gap: 8px; font-weight: 600; margin-bottom: 2px; }
    .legend .close { pointer-events: auto; cursor: pointer; margin-left: auto; min-width: 24px; min-height: 24px; padding: 0 6px;
      border: 1px solid #999; border-radius: 4px; background: #fff; color: #222; font: 600 12px/22px inherit; }
    .legend .close:hover, .legend .close:focus-visible { background: #0d4a24; color: #fff; outline: none; }
    .legend i { display: inline-block; width: 10px; height: 10px; margin-right: 5px; vertical-align: -1px; background: var(--c); border-radius: 2px; }`;

  let host = null;
  let root = null;
  let recreated = 0;
  let observer = null;
  let timer = null;
  let rafPending = false;
  // group → [{id, el (element na stronie), box, label}]
  const groups = new Map();
  // group → element legendy (F-SSR-03): kolory klas z opisem z panelu.
  const legends = new Map();
  // Napisy legendy z panelu (strings.js): { title, close } — tu tylko textContent.
  let ui = {};

  function notify(message) {
    try {
      chrome.runtime.sendMessage(message, () => void chrome.runtime.lastError);
    } catch {
      /* kontekst wtyczki unieważniony (przeładowanie) */
    }
  }

  function ensureHost() {
    if (host && host.isConnected) return root;
    if (!host) {
      host = document.createElement(HOST_TAG);
      host.setAttribute('style', 'position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483647!important;display:block!important;margin:0!important;padding:0!important;border:0!important;background:none!important;');
      root = host.attachShadow({ mode: 'closed' });
      const style = document.createElement('style');
      style.textContent = CSS;
      root.appendChild(style);
    }
    document.documentElement.appendChild(host);
    watchRemoval();
    return root;
  }

  // Strona (np. framework przy hydratacji) potrafi wyczyścić <html> —
  // odtwarzamy hosta, ale najwyżej MAX_RECREATE razy.
  function watchRemoval() {
    if (observer || typeof MutationObserver !== 'function') return;
    observer = new MutationObserver(() => {
      if (!host || host.isConnected || !groups.size) return;
      if (recreated >= MAX_RECREATE) return;
      recreated++;
      document.documentElement.appendChild(host);
      schedule();
    });
    observer.observe(document.documentElement, { childList: true });
  }

  // Pierwszy niezerowy prostokąt (dla linku łamanego na kilka linii to jego
  // pierwsza linia, a nie obrys całego akapitu), inaczej bounding box.
  function rectOf(el) {
    for (const r of el.getClientRects ? el.getClientRects() : []) if (r.width || r.height) return r;
    const b = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    return b && (b.width || b.height) ? b : null;
  }

  function position(item) {
    const el = item.el.deref ? item.el.deref() : item.el;
    const r = el && el.isConnected ? rectOf(el) : null;
    const visible = !!r && r.bottom >= -50 && r.top <= window.innerHeight + 50;
    item.box.classList.toggle('hidden', !visible);
    if (item.label) item.label.classList.toggle('hidden', !visible);
    if (!visible) return false;
    Object.assign(item.box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${Math.max(r.width, 2)}px`, height: `${Math.max(r.height, 2)}px` });
    if (item.label) {
      const top = r.top >= 15 ? r.top - 15 : r.top;
      Object.assign(item.label.style, { left: `${Math.max(0, r.left)}px`, top: `${top}px` });
    }
    return true;
  }

  function repositionAll() {
    rafPending = false;
    for (const items of groups.values()) for (const it of items) position(it);
  }

  function schedule() {
    if (rafPending) return;
    rafPending = true;
    (global.requestAnimationFrame || ((cb) => setTimeout(cb, 16)))(repositionAll);
  }

  function startTracking() {
    if (timer) return;
    window.addEventListener('scroll', schedule, { capture: true, passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    timer = setInterval(schedule, REFRESH_MS);
  }

  function stopTracking() {
    if (!timer) return;
    window.removeEventListener('scroll', schedule, { capture: true });
    window.removeEventListener('resize', schedule);
    clearInterval(timer);
    timer = null;
  }

  function makeItem(group, spec, el) {
    const color = COLORS[spec.kind] || COLORS.default;
    const box = document.createElement('div');
    box.className = 'box';
    box.style.setProperty('--c', color);
    let label = null;
    if (spec.label) {
      label = document.createElement('div');
      label.className = 'label';
      label.style.setProperty('--c', color);
      label.textContent = String(spec.label).slice(0, 80);
      label.title = String(spec.title || spec.label).slice(0, 300);
      const stop = (e) => {
        e.preventDefault();
        e.stopPropagation();
      };
      label.addEventListener('mousedown', stop);
      label.addEventListener('pointerdown', stop);
      label.addEventListener('click', (e) => {
        stop(e);
        notify({ type: IonSEO.MSG.ELEMENT_CLICKED, id: spec.id, group });
      });
    }
    return { id: spec.id, el: typeof WeakRef === 'function' ? new WeakRef(el) : el, box, label };
  }

  function clear(group) {
    const names = group ? [group] : [...groups.keys()];
    for (const name of names) {
      for (const it of groups.get(name) || []) {
        it.box.remove();
        if (it.label) it.label.remove();
      }
      groups.delete(name);
      if (legends.has(name)) {
        legends.get(name).remove();
        legends.delete(name);
      }
    }
    if (!groups.size) stopTracking();
    if (!userGroups().length) window.removeEventListener('keydown', onKeyDown);
  }

  // Grupy widoczne dla użytkownika (puls po przewinięciu się nie liczy).
  const userGroups = () => [...groups.keys()].filter((g) => g !== '__pulse');

  // Zamknięcie nakładki ze strony (✕ w legendzie albo Esc) — panel dostaje
  // OVERLAY_CLEARED i odznacza swoje przełączniki.
  const closers = [];
  const onClose = (fn) => closers.push(fn);

  function closeAll(reason) {
    clear();
    for (const fn of closers) fn();
    notify({ type: IonSEO.MSG.OVERLAY_CLEARED, reason });
  }

  // Esc czyści nakładkę tylko, gdy Ion SEO ma aktywną nakładkę i picker nie
  // działa (picker sam obsługuje Esc) — w pozostałych przypadkach nie
  // przechwytujemy klawisza (bez preventDefault, strona dostaje go normalnie).
  function onKeyDown(e) {
    if (e.key !== 'Escape' || !userGroups().length) return;
    if (IonSEO.Overlay && IonSEO.Overlay.isActive && IonSEO.Overlay.isActive()) return;
    closeAll('esc');
  }

  // Legenda bez danych z panelu: unikalne (kolor, etykieta) pozycji z licznością.
  function autoLegend(items) {
    const seen = new Map();
    for (const it of items) {
      if (!it.label) continue;
      const key = `${it.kind || ''}\u0000${it.label}`;
      const e = seen.get(key) || { kind: it.kind, label: String(it.label).slice(0, 60), n: 0 };
      e.n++;
      seen.set(key, e);
    }
    return [...seen.values()].map((e) => ({ kind: e.kind, text: `${e.label} (${e.n})` }));
  }

  // Legenda w rogu strony: [{kind, text}] — teksty przychodzą z panelu
  // (strings.js), tu tylko textContent. Nagłówek z ✕ (jedyny klikalny element).
  function makeLegend(group, entries) {
    const box = document.createElement('div');
    box.className = 'legend';
    const head = document.createElement('div');
    head.className = 'head';
    const title = document.createElement('span');
    title.textContent = String(ui.title || 'Ion SEO').slice(0, 80);
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'close';
    close.textContent = '✕';
    const closeText = String(ui.close || 'Ion SEO ✕').slice(0, 80);
    close.title = closeText;
    close.setAttribute('aria-label', closeText);
    const stop = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    close.addEventListener('mousedown', stop);
    close.addEventListener('pointerdown', stop);
    close.addEventListener('click', (e) => {
      stop(e);
      closeAll('close');
    });
    head.append(title, close);
    box.appendChild(head);
    box.dataset.group = group;
    for (const e of entries.slice(0, MAX_LEGEND)) {
      const row = document.createElement('div');
      const sw = document.createElement('i');
      sw.style.setProperty('--c', COLORS[e.kind] || COLORS.default);
      row.append(sw, document.createTextNode(String(e.text || '').slice(0, 80)));
      box.appendChild(row);
    }
    return box;
  }

  // items: [{id, label, kind, title}] — id z PageScan. Zwraca liczby
  // pokazanych, nieznalezionych (elementu już nie ma) i obciętych.
  // opts.legend: [{kind, text}] — legenda kolorów (brak → z etykiet pozycji);
  // opts.ui: {title, close} — napisy legendy z panelu.
  function show(group, items, opts = {}) {
    clear(group);
    const r = ensureHost();
    if (opts.ui && typeof opts.ui === 'object') ui = { title: opts.ui.title, close: opts.ui.close };
    const all = items || [];
    if (group !== '__pulse') {
      // Jedna legenda naraz (panel pokazuje jedną grupę) — najnowsza grupa.
      for (const [name, el] of legends) {
        el.remove();
        legends.delete(name);
      }
      const entries = Array.isArray(opts.legend) && opts.legend.length ? opts.legend : autoLegend(all.slice(0, MAX_BOXES));
      const lg = makeLegend(group, entries);
      r.appendChild(lg);
      legends.set(group, lg);
      window.addEventListener('keydown', onKeyDown);
    }
    const list = [];
    let missing = 0;
    for (const spec of all.slice(0, MAX_BOXES)) {
      const el = IonSEO.PageScan.resolve(spec.id);
      if (!el) {
        missing++;
        continue;
      }
      const it = makeItem(group, spec, el);
      r.appendChild(it.box);
      if (it.label) r.appendChild(it.label);
      list.push(it);
    }
    groups.set(group, list);
    startTracking();
    repositionAll();
    return { shown: list.length, missing, capped: Math.max(0, all.length - MAX_BOXES) };
  }

  // Przewija do elementu i krótko pulsuje jego obrys (także bez aktywnej grupy).
  function scrollTo(id) {
    const el = IonSEO.PageScan.resolve(id);
    if (!el) return false;
    if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'center', inline: 'nearest' });
    const items = show('__pulse', [{ id, kind: 'pulse' }]);
    for (const it of groups.get('__pulse') || []) it.box.classList.add('pulse');
    setTimeout(() => clear('__pulse'), PULSE_MS);
    return items.shown === 1;
  }

  // Diagnostyka dla testów i weryfikacji (dostępna tylko w świecie ISOLATED —
  // skrypty strony nie widzą obiektu IonSEO).
  function state() {
    const counts = {};
    let visible = 0;
    for (const [name, items] of groups) {
      counts[name] = items.length;
      visible += items.filter((it) => !it.box.classList.contains('hidden')).length;
    }
    const legend = {};
    for (const [name, el] of legends) legend[name] = [...el.children].filter((d) => !d.classList.contains('head')).map((d) => d.textContent);
    return { hostConnected: !!(host && host.isConnected), counts, visible, recreated, tracking: !!timer, legend };
  }

  // Tylko do testów: etykiety (w zamkniętym shadow root nie da się ich
  // znaleźć z zewnątrz).
  function labels(group) {
    return (groups.get(group) || []).filter((it) => it.label).map((it) => it.label);
  }

  // Tylko do testów: przycisk ✕ legendy (zamknięty shadow root).
  function closeButton() {
    for (const el of legends.values()) {
      const b = el.querySelector('.close');
      if (b) return b;
    }
    return null;
  }

  IonSEO.Highlighter = { HOST_TAG, MAX_BOXES, COLORS, show, clear, onClose, scrollTo, state, labels, closeButton };
})(typeof window !== 'undefined' ? window : self);
