/*
 * Ion SEO — picker elementów na stronie (F-PCK-01).
 * Źródło: IonScrape (content/overlay.js) — tryb wskazywania (hover-highlight +
 * przechwycenie kliknięcia, Shadow DOM przez deepElementFromPoint), bez
 * podświetlania list scrapera. Dodane: etykieta z tagiem, ↑/↓ (rodzic/dziecko),
 * Enter (wybór bieżącego), nasłuch w fazie capture na `window`
 * z stopImmediatePropagation (strony przechwytujące kliknięcia na document).
 * v1.0.1 (PG-03): pasek instrukcji u dołu viewportu (tekst z panelu, pole
 * `hint` wiadomości START_PICK) i etykieta pod boksem, gdy nad nim brak miejsca.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  // Ponowne wstrzyknięcie tych samych plików nadpisuje moduł — wyłącz stary
  // picker, żeby jego listenery nie zostały na stronie.
  if (IonSEO.Overlay && IonSEO.Overlay.isActive && IonSEO.Overlay.isActive()) IonSEO.Overlay.stop();

  const BOX_ID = 'ion-seo-highlight-box';
  const LABEL_ID = 'ion-seo-highlight-label';
  const HINT_ID = 'ion-seo-pick-hint';
  const LABEL_H = 22; // wysokość etykiety + odstęp
  const PICKING_CLASS = 'ion-seo-picking';

  let highlightBox = null;
  let label = null;
  let hintBar = null;
  let active = false;
  let onPickCallback = null;
  let current = null; // element aktualnie podświetlony
  let downStack = []; // ścieżka „w górę” do cofnięcia strzałką ↓

  function ensureNodes() {
    if (!highlightBox || !highlightBox.isConnected) {
      highlightBox = document.createElement('div');
      highlightBox.id = BOX_ID;
      document.documentElement.appendChild(highlightBox);
    }
    if (!label || !label.isConnected) {
      label = document.createElement('div');
      label.id = LABEL_ID;
      document.documentElement.appendChild(label);
    }
  }

  function describeShort(el) {
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    const cls = [...(el.classList || [])].slice(0, 2);
    if (cls.length) s += '.' + cls.join('.');
    return s.slice(0, 80);
  }

  function positionBox(el) {
    ensureNodes();
    const rect = el.getBoundingClientRect();
    Object.assign(highlightBox.style, {
      display: 'block',
      top: `${rect.top}px`,
      left: `${rect.left}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
    label.textContent = `${describeShort(el)}  ${Math.round(rect.width)}×${Math.round(rect.height)}`;
    // Nad boksem brak miejsca (górna krawędź viewportu) → etykieta pod boksem,
    // żeby nie zasłaniała elementu nad celem ani samego celu.
    const above = rect.top >= LABEL_H;
    const below = Math.min(rect.bottom + 2, Math.max(0, window.innerHeight - LABEL_H));
    Object.assign(label.style, {
      display: 'block',
      top: `${above ? rect.top - LABEL_H : below}px`,
      left: `${Math.max(0, rect.left)}px`,
    });
    label.dataset.pos = above ? 'above' : 'below';
  }

  function hideBox() {
    if (highlightBox) highlightBox.style.display = 'none';
    if (label) label.style.display = 'none';
  }

  // Element pod kursorem z przejściem w głąb otwartych shadow rootów —
  // document.elementFromPoint zwraca dla nich sam HOST.
  function deepElementFromPoint(x, y) {
    if (typeof document.elementFromPoint !== 'function') return null;
    let el = document.elementFromPoint(x, y);
    for (let guard = 0; el && el.shadowRoot && guard < 20; guard++) {
      if (typeof el.shadowRoot.elementFromPoint !== 'function') break;
      const inner = el.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === el) break;
      el = inner;
    }
    return el;
  }

  function isOverlayElement(el) {
    return !!el && (el.id === BOX_ID || el.id === LABEL_ID || el.id === HINT_ID);
  }

  // Pasek instrukcji (tylko textContent, pointer-events:none — nie przechwytuje kliknięć).
  function showHint(text) {
    if (!text) return;
    if (!hintBar || !hintBar.isConnected) {
      hintBar = document.createElement('div');
      hintBar.id = HINT_ID;
      hintBar.setAttribute('role', 'status');
      document.documentElement.appendChild(hintBar);
    }
    hintBar.textContent = String(text).slice(0, 200);
  }

  function hideHint() {
    if (hintBar) hintBar.remove();
    hintBar = null;
  }

  function setCurrent(el, resetStack = true) {
    if (!el || isOverlayElement(el)) return;
    current = el;
    if (resetStack) downStack = [];
    positionBox(el);
  }

  function onMouseMove(e) {
    if (!active) return;
    const el = deepElementFromPoint(e.clientX, e.clientY);
    if (!el || isOverlayElement(el) || el === current) return;
    setCurrent(el);
  }

  function pick(el, e) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    }
    const cb = onPickCallback;
    stop();
    if (cb) cb(el, false);
  }

  function onClick(e) {
    if (!active) return;
    const el = deepElementFromPoint(e.clientX, e.clientY) || e.target;
    if (!el || isOverlayElement(el)) return;
    // Wybieramy podświetlony element (po ↑/↓ może to być rodzic/dziecko
    // tego, co jest dokładnie pod kursorem).
    const target = current && IonSEO.Selector && IonSEO.Selector.containsDeep(current, el) ? current : el;
    pick(target, e);
  }

  // Strony często reagują już na mousedown/pointerdown (menu, linki SPA) —
  // w trybie wskazywania tłumimy je, żeby klik nie nawigował.
  function swallow(e) {
    if (!active) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  }

  function onKeyDown(e) {
    if (!active) return;
    const Sel = IonSEO.Selector;
    if (e.key === 'Escape') {
      swallow(e);
      const cb = onPickCallback;
      stop();
      if (cb) cb(null, true);
    } else if (e.key === 'ArrowUp' && current) {
      swallow(e);
      const parent = Sel ? Sel.composedParent(current) : current.parentElement;
      if (parent && parent !== document.documentElement) {
        downStack.push(current);
        setCurrent(parent, false);
      }
    } else if (e.key === 'ArrowDown' && current) {
      swallow(e);
      const child = downStack.pop() || current.firstElementChild;
      if (child) setCurrent(child, false);
    } else if (e.key === 'Enter' && current) {
      pick(current, e);
    }
  }

  // Start trybu wskazywania. onPick(el, cancelled) — el = null przy Esc.
  // opts.hint: tekst paska instrukcji (z panelu, strings.js) — brak = bez paska.
  function start(onPick, opts = {}) {
    if (active) stop();
    active = true;
    showHint(opts.hint);
    onPickCallback = onPick;
    current = null;
    downStack = [];
    window.addEventListener('mousemove', onMouseMove, true);
    window.addEventListener('click', onClick, true);
    window.addEventListener('mousedown', swallow, true);
    window.addEventListener('pointerdown', swallow, true);
    window.addEventListener('keydown', onKeyDown, true);
    if (document.body) document.body.classList.add(PICKING_CLASS);
  }

  function stop() {
    active = false;
    onPickCallback = null;
    current = null;
    downStack = [];
    hideBox();
    hideHint();
    window.removeEventListener('mousemove', onMouseMove, true);
    window.removeEventListener('click', onClick, true);
    window.removeEventListener('mousedown', swallow, true);
    window.removeEventListener('pointerdown', swallow, true);
    window.removeEventListener('keydown', onKeyDown, true);
    if (document.body) document.body.classList.remove(PICKING_CLASS);
  }

  IonSEO.Overlay = {
    start,
    stop,
    isActive: () => active,
    current: () => current,
    deepElementFromPoint,
    isOverlayElement,
    BOX_ID,
    LABEL_ID,
    HINT_ID,
  };
})(typeof window !== 'undefined' ? window : self);
