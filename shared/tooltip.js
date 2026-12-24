/*
 * Ion SEO — podpowiedzi (tooltipy) elementów klikalnych wtyczki (v1.5.1, D-191).
 *
 * Działa WYŁĄCZNIE na stronach rozszerzenia (panel boczny, pełna karta ⤢,
 * Ustawienia, strona raportu). Nie jest wstrzykiwany do analizowanych stron.
 *
 * Źródło tekstu (pierwsze pasujące):
 *   data-tip="klucz"            → IonSEO.t(klucz, ...JSON.parse(data-tip-args))
 *                                  (tłumaczenie w chwili pokazania — przełącznik PL/EN działa bez przebudowy)
 *   title="…"                   → przejmowany przy pierwszym najechaniu / fokusie: tekst trafia do
 *                                  data-tip-text, atrybut title jest usuwany (bez drugiej, natywnej
 *                                  podpowiedzi i bez podwójnego czytania title + opis)
 *   data-tip-text="…"           → gotowy tekst (np. z podstawieniami)
 *   a[href] http(s)             → automatycznie „Otwiera w nowej karcie: host” (link = żądanie do tej domeny)
 *
 * Technika: jeden element <div role="tooltip" id="ion-tip"> i delegacja zdarzeń na document
 * (pointerover / pointerout / focusin / focusout / keydown / pointerdown / scroll). Bez
 * MutationObservera i bez listenerów na pojedynczych przyciskach — elementy tworzone dynamicznie
 * dostają podpowiedź przez atrybut, a po zniknięciu elementu nic po nim nie zostaje.
 *
 * Zachowanie (WCAG 1.4.13): pokazuje się po najechaniu myszą / piórem (z opóźnieniem) albo po
 * fokusie z klawiatury; Esc chowa (zdarzenie idzie dalej — Esc nadal zamyka menu / okno);
 * najechanie na samą podpowiedź jej nie chowa; dotyk jej nie pokazuje; klik chowa. Pozycja: pod
 * elementem, a gdy brak miejsca — nad nim; w poziomie dociśnięta do krawędzi okna (panel 280–480 px).
 * Powiązanie: aria-describedby="ion-tip" na czas pokazania, ale tylko gdy tekst różni się od nazwy
 * dostępnej elementu (inaczej czytnik przeczytałby to samo dwa razy). Sam dymek ma aria-hidden,
 * więc w trybie przeglądania nie jest czytany drugi raz (opis z aria-describedby działa dalej).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const TIP_ID = 'ion-tip';
  // Elementy klikalne objęte regułą „każdy ma opis” (test tests/v151.test.js).
  const CLICKABLE = 'button, a[href], [role="button"], [role="tab"], [role="switch"], [role="option"], input[type="checkbox"], input[type="radio"], summary';
  // + wiersze klikalne panelu (P.makeClickable: .ion-clickable, także <tr> bez roli button).
  const TARGET = `${CLICKABLE}, .ion-clickable, [data-tip], [data-tip-text]`;
  const DELAY = { hover: 450, warm: 60, hideGrace: 120 };
  const MARGIN = 6; // odstęp od krawędzi okna
  const GAP = 6; // odstęp od elementu

  const CSS = `
#ion-tip { position: fixed; z-index: 2147483000; left: 0; top: 0; box-sizing: border-box;
  max-width: min(280px, calc(100vw - ${2 * MARGIN}px)); padding: 6px 9px; border-radius: 6px;
  background: #1b2b28; color: #ffffff; border: 1px solid #1b2b28; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
  font: 500 12px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  white-space: normal; overflow-wrap: anywhere; text-align: left; pointer-events: auto; }
#ion-tip[hidden] { display: none; }
html[data-theme="dark"] #ion-tip { background: #e3ece9; color: #111816; border-color: #a5b5b1; box-shadow: 0 2px 10px rgba(0, 0, 0, 0.6); }
@media print { #ion-tip { display: none !important; } }
@media (prefers-reduced-motion: no-preference) { #ion-tip.ion-tip-in { animation: ion-tip-in 0.08s ease-out; } }
@keyframes ion-tip-in { from { opacity: 0; } to { opacity: 1; } }`;

  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const hasLetters = (s) => /[\p{L}\p{N}]/u.test(String(s || ''));
  const t = (key, ...args) => (IonSEO.t ? IonSEO.t(key, ...args) : key);

  // ---------- czyste funkcje (testowane w jsdom) ----------

  // Pozycja dymka: pod elementem, a gdy się nie mieści — nad nim; w poziomie wyśrodkowany i
  // dociśnięty do krawędzi okna. Zwraca też, czy dymek przykrywa element (powinno być false).
  function place(rect, size, view) {
    const w = Math.min(size.width, view.width - 2 * MARGIN);
    const h = size.height;
    let left = rect.left + rect.width / 2 - w / 2;
    left = Math.max(MARGIN, Math.min(left, view.width - MARGIN - w));
    const below = rect.bottom + GAP;
    const above = rect.top - GAP - h;
    let side;
    let top;
    if (below + h <= view.height - MARGIN) {
      side = 'bottom';
      top = below;
    } else if (above >= MARGIN) {
      side = 'top';
      top = above;
    } else {
      // Brak miejsca z obu stron (element wysoki jak okno): większa strona, dociśnięta do okna.
      side = view.height - rect.bottom >= rect.top ? 'bottom' : 'top';
      top = side === 'bottom' ? Math.min(below, view.height - MARGIN - h) : Math.max(MARGIN, above);
      top = Math.max(MARGIN, top);
    }
    const covers = !(top + h <= rect.top || top >= rect.bottom || left + w <= rect.left || left >= rect.right);
    return { left: Math.round(left), top: Math.round(top), width: w, side, covers };
  }

  // Uproszczona nazwa dostępna (aria-label → aria-labelledby → tekst → etykieta pola).
  function accessibleName(el) {
    const doc = el.ownerDocument;
    const al = el.getAttribute('aria-label');
    if (al && al.trim()) return al.trim();
    const lb = el.getAttribute('aria-labelledby');
    if (lb) {
      const txt = lb.split(/\s+/).map((id) => doc.getElementById(id)).filter(Boolean).map((n) => n.textContent).join(' ').trim();
      if (txt) return txt;
    }
    if (el.tagName === 'INPUT') {
      const lab = el.closest('label') || (el.id && doc.querySelector(`label[for="${el.id}"]`));
      return lab ? lab.textContent.trim() : '';
    }
    return (el.textContent || '').trim();
  }

  // Domena linku http(s) ('' = brak / nie http).
  function linkHost(el) {
    if (el.tagName !== 'A') return '';
    const href = el.getAttribute('href') || '';
    if (!/^https?:\/\//i.test(href)) return '';
    try {
      return new URL(href).hostname;
    } catch {
      return '';
    }
  }

  // Link otwierany w nowej karcie: podpowiedź z domeną (kliknięcie = żądanie do tej domeny).
  function linkTip(el) {
    const host = linkHost(el);
    if (!host) return '';
    return t(el.getAttribute('target') === '_blank' ? 'tipLinkNewTab' : 'tipLinkOpen', host);
  }

  // Tekst podpowiedzi elementu ('' = brak). adopt=true przejmuje atrybut title (patrz nagłówek).
  function tipText(el, { adopt = false } = {}) {
    if (!el || el.nodeType !== 1) return '';
    const title = el.getAttribute('title');
    if (adopt && title !== null) {
      if (title.trim()) {
        // Nazwa dostępna nie może zniknąć razem z title (przycisk z samym symbolem).
        if (!el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby') && !hasLetters(el.textContent)) el.setAttribute('aria-label', title.trim());
        el.dataset.tipText = title.trim();
      }
      el.removeAttribute('title');
    }
    const key = el.dataset.tip;
    if (key) {
      let args = [];
      try {
        args = el.dataset.tipArgs ? JSON.parse(el.dataset.tipArgs) : [];
      } catch {
        args = [];
      }
      // Link z własnym kluczem bez podstawień: $1 = domena z aktualnego href (np. PSI, CrUX, dokumentacja).
      if (el.tagName === 'A' && !el.dataset.tipArgs) args = [linkHost(el) || '—'];
      return t(key, ...(Array.isArray(args) ? args : []));
    }
    if (!adopt && title && title.trim()) return title.trim();
    if (el.dataset.tipText) return el.dataset.tipText;
    return linkTip(el);
  }

  // Ustawia podpowiedź z klucza strings.js (z podstawieniami $1, $2…). Zwraca element.
  function set(el, key, ...args) {
    if (!el) return el;
    if (key) el.dataset.tip = key;
    else delete el.dataset.tip;
    if (args.length) el.dataset.tipArgs = JSON.stringify(args.map((a) => (a && typeof a === 'object' ? a : String(a))));
    else delete el.dataset.tipArgs;
    return el;
  }

  // Czy element ma czytelną widoczną etykietę, która wystarcza zamiast podpowiedzi (reguła testu):
  // pole wyboru / opcja z etykietą <label> zawierającą ≥ 3 litery.
  function hasVisibleLabel(el) {
    if (el.tagName !== 'INPUT' || !/^(checkbox|radio)$/.test(el.type)) return false;
    const doc = el.ownerDocument;
    const lab = el.closest('label') || (el.id && doc.querySelector(`label[for="${el.id}"]`));
    const txt = lab ? lab.textContent : '';
    return (String(txt).match(/\p{L}/gu) || []).length >= 3;
  }

  // Opis elementu dla testu: { tip, label } — przynajmniej jedno niepuste.
  function describe(el) {
    return { tip: tipText(el), label: hasVisibleLabel(el) };
  }

  // ---------- zachowanie w dokumencie ----------
  const docs = new WeakMap();

  function init(doc = global.document) {
    if (!doc || !doc.documentElement || docs.has(doc)) return docs.get(doc) || null;
    const win = doc.defaultView || global;
    const st = { target: null, tip: null, showTimer: 0, hideTimer: 0, watch: 0, lastHide: 0, keyboard: false, suppressed: null, prevDesc: null, escAt: 0, hold: null, rafPos: 0 };
    docs.set(doc, st);

    function tipEl() {
      if (st.tip && st.tip.isConnected) return st.tip;
      // Styl dopiero przy pierwszym pokazaniu (nic nie zmienia w <head> przy starcie strony).
      if (!doc.getElementById('ion-tip-css')) {
        const style = doc.createElement('style');
        style.id = 'ion-tip-css';
        style.textContent = CSS;
        (doc.head || doc.documentElement).appendChild(style);
      }
      const d = doc.createElement('div');
      d.id = TIP_ID;
      d.setAttribute('role', 'tooltip');
      d.setAttribute('aria-hidden', 'true');
      d.hidden = true;
      d.addEventListener('pointerenter', () => clearTimeout(st.hideTimer));
      d.addEventListener('pointerleave', (e) => {
        if (st.target && e.relatedTarget && st.target.contains(e.relatedTarget)) return;
        scheduleHide();
      });
      (doc.body || doc.documentElement).appendChild(d);
      st.tip = d;
      return d;
    }

    function targetOf(node) {
      if (!node || node.nodeType !== 1 || !node.closest) return null;
      if (node.closest(`#${TIP_ID}`)) return null;
      const el = node.closest(TARGET);
      if (!el) {
        // Najechanie na tekst etykiety pola z podpowiedzią.
        const lab = node.closest('label');
        const ctl = lab && lab.querySelector('input[data-tip], input[data-tip-text]');
        return ctl || null;
      }
      return el;
    }

    // Komórka wewnątrz klikalnego wiersza z własnym title (np. pełny adres skrócony elipsą):
    // jej tekst trafia na początek podpowiedzi wiersza, zamiast drugiej, natywnej podpowiedzi.
    function innerText(node, el) {
      const inner = node && node.closest && node.closest('[title], [data-tip-inner]');
      if (!inner || inner === el || !el.contains(inner)) return '';
      if (inner.hasAttribute('title')) {
        inner.dataset.tipInner = inner.getAttribute('title');
        inner.removeAttribute('title');
      }
      return inner.dataset.tipInner || '';
    }

    function setDescribed(el, on) {
      if (on) {
        const prev = el.getAttribute('aria-describedby');
        st.prevDesc = prev;
        const ids = (prev || '').split(/\s+/).filter((x) => x && x !== TIP_ID);
        el.setAttribute('aria-describedby', ids.concat(TIP_ID).join(' '));
      } else if (el) {
        const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter((x) => x && x !== TIP_ID);
        if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
        else el.removeAttribute('aria-describedby');
        st.prevDesc = null;
      }
    }

    function position(el, d) {
      d.style.left = '0px';
      d.style.top = '0px';
      const r = el.getBoundingClientRect();
      const view = { width: doc.documentElement.clientWidth || win.innerWidth || 0, height: doc.documentElement.clientHeight || win.innerHeight || 0 };
      const pos = place(r, { width: d.offsetWidth, height: d.offsetHeight }, view);
      d.style.left = `${pos.left}px`;
      d.style.top = `${pos.top}px`;
      d.dataset.side = pos.side;
      return pos;
    }

    function show(el, prefix) {
      clearTimeout(st.showTimer);
      clearTimeout(st.hideTimer);
      const own = el.isConnected ? tipText(el, { adopt: true }) : '';
      const text = own && prefix && norm(prefix) !== norm(own) ? `${prefix} — ${own}` : own;
      if (!text) return hide();
      if (st.target && st.target !== el) hide();
      const d = tipEl();
      d.textContent = text;
      d.hidden = false;
      d.classList.remove('ion-tip-in');
      void d.offsetWidth;
      d.classList.add('ion-tip-in');
      const pos = position(el, d);
      st.target = el;
      st.prefix = prefix || '';
      const name = norm(accessibleName(el));
      const same = !!name && (norm(text) === name);
      if (!same) setDescribed(el, true);
      clearInterval(st.watch);
      // Element usunięty / ukryty przy przebudowie widoku — dymek nie może zostać „w powietrzu”.
      st.watch = win.setInterval(() => {
        if (!st.target || !st.target.isConnected || st.target.closest('.ion-hidden,[hidden]')) hide();
      }, 400);
      return pos;
    }

    function hide() {
      clearTimeout(st.showTimer);
      clearTimeout(st.hideTimer);
      clearInterval(st.watch);
      st.watch = 0;
      if (st.target) setDescribed(st.target, false);
      if (st.tip && !st.tip.hidden) {
        st.tip.hidden = true;
        st.lastHide = Date.now();
      }
      st.target = null;
      st.prefix = '';
    }

    function scheduleShow(el, prefix) {
      clearTimeout(st.showTimer);
      clearTimeout(st.hideTimer);
      const warm = Date.now() - st.lastHide < 600 || (st.tip && !st.tip.hidden);
      st.showTimer = win.setTimeout(() => show(el, prefix), warm ? DELAY.warm : DELAY.hover);
    }

    function scheduleHide() {
      clearTimeout(st.showTimer);
      clearTimeout(st.hideTimer);
      st.hideTimer = win.setTimeout(() => hide(), DELAY.hideGrace);
    }

    doc.addEventListener('pointerover', (e) => {
      if (e.pointerType === 'touch') return;
      const el = targetOf(e.target);
      if (!el) {
        if (st.target && !(st.tip && st.tip.contains(e.target))) scheduleHide();
        return;
      }
      if (el === st.suppressed) return;
      // WU-07 (v1.6.1): po kliknięciu nie pokazujemy dymka, dopóki kursor się nie ruszy (≥ 4 px) albo nie opuści klikniętego
      // elementu — przebudowa paska podzakładek pod nieruchomym kursorem wyzwala świeże pointerover i dymek wracał.
      if (st.hold) return;
      st.suppressed = null;
      // Natywne title nie może pokazać się obok własnej podpowiedzi — przejmujemy je od razu.
      if (el.hasAttribute('title')) tipText(el, { adopt: true });
      const prefix = innerText(e.target, el);
      if (el === st.target && prefix === st.prefix) {
        clearTimeout(st.hideTimer);
        return;
      }
      if (!tipText(el)) return;
      st.prefix = prefix;
      scheduleShow(el, prefix);
    }, true);

    doc.addEventListener('pointerout', (e) => {
      if (e.pointerType === 'touch') return;
      const el = targetOf(e.target);
      const to = e.relatedTarget;
      if (st.hold && st.hold.el && el === st.hold.el && !(to && el.contains(to))) st.hold = null; // WU-07: opuszczenie klikniętego elementu
      if (el && el === st.suppressed && !(to && el.contains(to))) st.suppressed = null;
      if (!st.target && st.showTimer) {
        if (el && !(to && el.contains(to))) clearTimeout(st.showTimer);
        return;
      }
      if (!st.target) return;
      if (to && (st.target.contains(to) || (st.tip && st.tip.contains(to)))) return;
      if (doc.activeElement === st.target && st.keyboard) return;
      scheduleHide();
    }, true);

    doc.addEventListener('pointerdown', (e) => {
      st.keyboard = false;
      st.escAt = 0;
      st.hold = { x: e.clientX || 0, y: e.clientY || 0, el: targetOf(e.target) };
      if (st.target || st.showTimer) {
        st.suppressed = targetOf(e.target);
        hide();
      }
    }, true);

    doc.addEventListener('pointermove', (e) => {
      if (!st.hold) return;
      if (Math.hypot((e.clientX || 0) - st.hold.x, (e.clientY || 0) - st.hold.y) >= 4) st.hold = null;
    }, true);

    doc.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        // Esc chowa podpowiedź; zdarzenie idzie dalej (Esc nadal zamyka menu / okno potwierdzenia).
        // Fokus przywrócony przez to samo Esc (np. na ☰ po zamknięciu menu) nie pokazuje nowej podpowiedzi.
        if (st.target) st.suppressed = st.target;
        st.escAt = Date.now();
        hide();
        return;
      }
      if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
      st.keyboard = true;
      st.escAt = 0;
      if (st.target && (e.key === 'Enter' || e.key === ' ')) {
        st.suppressed = st.target;
        hide();
      }
    }, true);

    doc.addEventListener('focusin', (e) => {
      if (!st.keyboard || Date.now() - st.escAt < 400) return;
      const el = e.target && e.target.nodeType === 1 && e.target.matches && e.target.matches(TARGET) ? e.target : null;
      if (!el || !tipText(el, { adopt: true })) {
        if (st.target) hide();
        return;
      }
      st.suppressed = null;
      show(el);
    }, true);

    doc.addEventListener('focusout', (e) => {
      if (st.target && e.target === st.target) hide();
    }, true);

    // Przewinięcie przesuwa element pod nieruchomym dymkiem — chowamy (mysz). WU-18 (v1.6.1): gdy dymek pochodzi z fokusu
    // klawiatury, a fokus nadal jest na tym elemencie (Tab sam przewija panel do elementu), przeliczamy pozycję zamiast
    // chować — inaczej użytkownik klawiatury nie zobaczyłby opisu żadnego elementu spoza ekranu.
    function onMove() {
      if (!st.target) return;
      if (st.keyboard && st.target.isConnected && doc.activeElement === st.target) {
        win.cancelAnimationFrame && win.cancelAnimationFrame(st.rafPos);
        const again = () => {
          if (st.target && st.tip && !st.tip.hidden && st.target.isConnected) position(st.target, st.tip);
        };
        if (typeof win.requestAnimationFrame === 'function') st.rafPos = win.requestAnimationFrame(again);
        else again();
        return;
      }
      hide();
    }
    doc.addEventListener('scroll', onMove, true);
    win.addEventListener('blur', () => hide());
    win.addEventListener('resize', onMove);

    st.show = show;
    st.hide = hide;
    return st;
  }

  IonSEO.Tooltip = { init, set, tipText, describe, hasVisibleLabel, accessibleName, place, CLICKABLE, TIP_ID, DELAY, state: (doc) => docs.get(doc || global.document) || null };

  // Strony rozszerzenia: start od razu (skrypt ładowany na końcu <body> albo przed nim).
  if (global.document && global.location && /^(chrome-extension|moz-extension):$/.test(global.location.protocol)) {
    if (global.document.readyState === 'loading') global.document.addEventListener('DOMContentLoaded', () => init(global.document), { once: true });
    else init(global.document);
  }
})(typeof window !== 'undefined' ? window : self);
