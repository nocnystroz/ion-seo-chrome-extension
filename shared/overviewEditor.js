/*
 * Ion SEO — v1.4.3 edytor układu Przeglądu (D-166, D-169): jeden komponent
 * DOM dla trybu „Dostosuj” w panelu i lustrzanej karty w Ustawieniach.
 *
 * Każdy element: uchwyt ⠿ (przeciąganie myszą, HTML5 drag & drop), przełącznik
 * widoczności, przyciski ↑ ↓ (klawiatura; fokus zostaje na przesuwanym
 * elemencie), opis i uwaga, gdy moduł jest wyłączony w Ustawieniach → Moduły.
 * Zestaw (preset) i „Przywróć domyślne”. Komunikaty po każdej zmianie
 * w regionie aria-live (role=status). Napisy przez textContent.
 *
 * IonSEO.OverviewEditor.create({ idPrefix, getSettings, onChange }) →
 *   { root, render(layout), layout() }; onChange(layout, {reset}) zapisuje.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  const t = (k, ...a) => IonSEO.t(k, ...a);

  const PRESET_KEYS = { default: 'ovPresetDefault', minimal: 'ovPresetMinimal', auditor: 'ovPresetAuditor', developer: 'ovPresetDeveloper', content: 'ovPresetContent', custom: 'ovPresetCustom' };

  // v1.5.1 (D-191): podpowiedź z klucza strings.js (shared/tooltip.js; bez niego — nic).
  const tip = (n, key, ...a) => (IonSEO.Tooltip ? IonSEO.Tooltip.set(n, key, ...a) : n);

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }

  function create({ idPrefix = 'ov', getSettings = () => ({}), onChange = async () => {} } = {}) {
    const L = IonSEO.OverviewLayout;
    let layout = L.defaults();
    let dragId = null;

    const root = el('div', 'ion-ov-editor');
    const presetRow = el('div', 'ion-ov-preset-row');
    const presetLabel = el('label', null, t('ovPresetLabel'));
    presetLabel.htmlFor = `${idPrefix}-preset`;
    const preset = el('select');
    preset.id = `${idPrefix}-preset`;
    for (const name of L.PRESET_NAMES.concat('custom')) {
      const o = el('option', null, t(PRESET_KEYS[name]));
      o.value = name;
      if (name === 'custom') o.disabled = true;
      preset.appendChild(o);
    }
    presetRow.append(presetLabel, preset);
    const hint = el('p', 'ion-muted ion-ov-hint', t('ovEditorHint'));
    const list = el('ul', 'ion-ov-list');
    list.id = `${idPrefix}-list`;
    list.setAttribute('aria-label', t('ovListLabel'));
    const actions = el('div', 'ion-ov-actions');
    const resetBtn = el('button', 'ion-btn secondary ion-btn-small', t('ovReset'));
    tip(resetBtn, 'tipOvReset');
    resetBtn.type = 'button';
    resetBtn.id = `${idPrefix}-reset`;
    actions.appendChild(resetBtn);
    const live = el('div', 'ion-muted ion-ov-live');
    live.id = `${idPrefix}-live`;
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    root.append(presetRow, hint, list, actions, live);

    const name = (id) => t(L.byId(id).labelKey);
    const announce = (msg) => {
      live.textContent = msg;
    };

    async function commit(next, msg, opts) {
      layout = L.normalize(next);
      render(layout);
      announce(msg);
      await onChange(layout, opts || {});
    }

    // Fokus po przerysowaniu listy: ten sam przełącznik / przycisk tego samego elementu.
    function focusKey() {
      const a = document.activeElement;
      if (!a || !list.contains(a)) return null;
      const li = a.closest('[data-ov-item]');
      return li ? { id: li.dataset.ovItem, what: a.dataset.ovMove || (a.dataset.ovToggle ? 'toggle' : 'item') } : null;
    }
    function restoreFocus(k) {
      if (!k) return;
      const li = list.querySelector(`[data-ov-item="${k.id}"]`);
      if (!li) return;
      let target = k.what === 'toggle' ? li.querySelector('[data-ov-toggle]') : k.what === 'up' || k.what === 'down' ? li.querySelector(`[data-ov-move="${k.what}"]`) : li;
      // Na brzegu przycisk jest nieaktywny — fokus przechodzi na drugi kierunek.
      if (target && target.disabled) target = li.querySelector(`[data-ov-move="${k.what === 'up' ? 'down' : 'up'}"]`);
      if (target && !target.disabled) target.focus();
    }

    function item(id, index, total) {
      const it = L.byId(id);
      const settings = getSettings() || {};
      const modOn = L.moduleOn(settings, id);
      const on = L.isOn(layout, id);
      const li = el('li', `ion-ov-item${on ? '' : ' off'}${modOn ? '' : ' mod-off'}`);
      li.dataset.ovItem = id;
      li.draggable = true;
      const handle = el('span', 'ion-ov-handle', '⠿');
      handle.setAttribute('aria-hidden', 'true');
      handle.title = t('ovDragHint');
      const main = el('div', 'ion-ov-main');
      const label = el('label', 'ion-ov-label');
      const box = el('input');
      box.type = 'checkbox';
      box.id = `${idPrefix}-item-${id}`;
      box.dataset.ovToggle = id;
      box.checked = on;
      box.disabled = !modOn;
      const desc = el('span', 'ion-muted ion-ov-desc', t(it.descKey));
      desc.id = `${idPrefix}-desc-${id}`;
      box.setAttribute('aria-describedby', desc.id);
      label.append(box, el('span', 'ion-ov-name', name(id)));
      main.append(label, desc);
      if (!modOn) {
        const M = IonSEO.Modules;
        const mod = M && M.byId(it.module);
        main.appendChild(el('span', 'ion-ov-note', t('ovModuleOff', mod ? t(mod.labelKey) : it.module)));
      }
      const moves = el('span', 'ion-ov-moves');
      for (const [dir, sym, key, edge] of [['up', '↑', 'ovMoveUp', index === 0], ['down', '↓', 'ovMoveDown', index === total - 1]]) {
        const b = el('button', 'ion-btn secondary ion-btn-small ion-ov-move', sym);
        b.type = 'button';
        b.dataset.ovMove = dir;
        b.setAttribute('aria-label', t(key, name(id)));
        tip(b, dir === 'up' ? 'tipOvMoveUp' : 'tipOvMoveDown', name(id));
        b.disabled = edge;
        moves.appendChild(b);
      }
      li.append(handle, main, moves);
      return li;
    }

    function render(next) {
      if (next) layout = L.normalize(next);
      const k = focusKey();
      list.textContent = '';
      layout.order.forEach((id, i) => list.appendChild(item(id, i, layout.order.length)));
      preset.value = L.presetOf(layout);
      const d = L.defaults();
      resetBtn.disabled = layout.order.join() === d.order.join() && layout.off.join() === d.off.join();
      restoreFocus(k);
      return root;
    }

    // ---- zdarzenia (delegacja na liście) ----
    list.addEventListener('change', (e) => {
      const id = e.target && e.target.dataset && e.target.dataset.ovToggle;
      if (!id) return;
      commit(L.setOn(layout, id, e.target.checked), t(e.target.checked ? 'ovShown' : 'ovHidden', name(id)));
    });
    list.addEventListener('click', (e) => {
      const b = e.target && e.target.closest && e.target.closest('[data-ov-move]');
      if (!b || b.disabled) return;
      const id = b.closest('[data-ov-item]').dataset.ovItem;
      const next = L.move(layout, id, b.dataset.ovMove === 'up' ? -1 : 1);
      commit(next, t('ovMoved', name(id), next.order.indexOf(id) + 1, next.order.length));
    });
    // Alt+↑ / Alt+↓ na przełączniku — to samo co przyciski (skrót dla klawiatury).
    list.addEventListener('keydown', (e) => {
      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      const li = e.target && e.target.closest && e.target.closest('[data-ov-item]');
      if (!li) return;
      e.preventDefault();
      const id = li.dataset.ovItem;
      const next = L.move(layout, id, e.key === 'ArrowUp' ? -1 : 1);
      if (next.order.join() === layout.order.join()) return;
      commit(next, t('ovMoved', name(id), next.order.indexOf(id) + 1, next.order.length));
    });

    // Przeciąganie myszą (HTML5 DnD). Nad elementem: górna połowa = wstaw przed, dolna = po.
    const clearMarks = () => {
      for (const n of list.querySelectorAll('.drop-before, .drop-after, .dragging')) n.classList.remove('drop-before', 'drop-after', 'dragging');
    };
    const after = (e, li) => {
      const r = li.getBoundingClientRect();
      return typeof e.clientY === 'number' && e.clientY > r.top + r.height / 2;
    };
    list.addEventListener('dragstart', (e) => {
      const li = e.target && e.target.closest && e.target.closest('[data-ov-item]');
      if (!li) return;
      dragId = li.dataset.ovItem;
      li.classList.add('dragging');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        try {
          e.dataTransfer.setData('text/plain', dragId);
        } catch {
          /* niektóre przeglądarki blokują setData poza gestem */
        }
      }
    });
    list.addEventListener('dragover', (e) => {
      const li = e.target && e.target.closest && e.target.closest('[data-ov-item]');
      if (!dragId || !li) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      for (const n of list.querySelectorAll('.drop-before, .drop-after')) if (n !== li) n.classList.remove('drop-before', 'drop-after');
      const a = after(e, li);
      li.classList.toggle('drop-after', a);
      li.classList.toggle('drop-before', !a);
    });
    list.addEventListener('drop', (e) => {
      const li = e.target && e.target.closest && e.target.closest('[data-ov-item]');
      const id = dragId;
      dragId = null;
      if (!id || !li) return clearMarks();
      e.preventDefault();
      const from = layout.order.indexOf(id);
      let to = layout.order.indexOf(li.dataset.ovItem) + (after(e, li) ? 1 : 0);
      if (from < to) to -= 1;
      clearMarks();
      if (to === from) return;
      const next = L.moveTo(layout, id, to);
      commit(next, t('ovMoved', name(id), next.order.indexOf(id) + 1, next.order.length));
    });
    list.addEventListener('dragend', () => {
      dragId = null;
      clearMarks();
    });

    preset.addEventListener('change', () => {
      if (preset.value === 'custom') return;
      commit(L.fromPreset(preset.value), t('ovPresetApplied', t(PRESET_KEYS[preset.value])));
    });
    resetBtn.addEventListener('click', () => {
      commit(L.defaults(), t('ovResetDone'), { reset: true });
      preset.focus();
    });

    render(layout);
    return { root, render, layout: () => layout, announce };
  }

  IonSEO.OverviewEditor = { create, PRESET_KEYS };
})(typeof window !== 'undefined' ? window : self);
