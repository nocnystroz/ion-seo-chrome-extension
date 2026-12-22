/*
 * Ion SEO — v1.4.3 „konfigurowalny Przegląd” (D-166…D-170): model układu
 * widoku Przegląd. Bez DOM — działa w panelu, w Ustawieniach i w testach.
 *
 * Element (item) = jedna sekcja Przeglądu. Dwa rodzaje:
 *   - `row`  — grupa wierszy karty „Podsumowanie” (meta, nagłówki, …);
 *              sąsiadujące wiersze składają się w jedną kartę, więc układ
 *              domyślny wygląda dokładnie jak przed v1.4.3;
 *   - `card` — osobna karta (podgląd w Google, Do poprawy, Problemy, Raport).
 * `module` — moduł z shared/modules.js; wyłączony moduł chowa element
 * niezależnie od układu (null = rdzeń Przeglądu, moduł zablokowany).
 * `critical` — element z informacją krytyczną (noindex, błąd HTTP): można go
 * ukryć, ale wtedy Przegląd pokazuje pasek ostrzeżenia (D-168).
 *
 * Zapis: storage.local `ionseo_overview` = { v: 1, order: [id…], off: [id…] }.
 * Brak klucza = układ domyślny (istniejący użytkownicy widzą to samo co
 * w v1.4.2; nic nie zapisujemy, dopóki użytkownik czegoś nie zmieni).
 * Nieznane id są pomijane; element dodany w przyszłej wersji trafia na swoje
 * domyślne miejsce i dostaje swój domyślny stan (`defaultOff`).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const KEY = 'ionseo_overview';
  const VERSION = 1;

  const ITEMS = [
    { id: 'audit', kind: 'row', labelKey: 'ovItemAudit', descKey: 'ovItemAuditDesc', module: 'audit' },
    { id: 'indexability', kind: 'row', labelKey: 'ovItemIndexability', descKey: 'ovItemIndexabilityDesc', module: null, critical: true },
    { id: 'meta', kind: 'row', labelKey: 'ovItemMeta', descKey: 'ovItemMetaDesc', module: null },
    { id: 'headings', kind: 'row', labelKey: 'ovItemHeadings', descKey: 'ovItemHeadingsDesc', module: 'content' },
    { id: 'quick', kind: 'row', labelKey: 'ovItemQuick', descKey: 'ovItemQuickDesc', module: 'content' },
    { id: 'schema', kind: 'row', labelKey: 'ovItemSchema', descKey: 'ovItemSchemaDesc', module: 'schema' },
    { id: 'tech', kind: 'row', labelKey: 'ovItemTech', descKey: 'ovItemTechDesc', module: null },
    { id: 'ssr', kind: 'row', labelKey: 'ovItemSsr', descKey: 'ovItemSsrDesc', module: 'ssr' },
    // Nowy w v1.4.3 — domyślnie wyłączony (domyślny wygląd bez zmian, D-167).
    { id: 'cwv', kind: 'row', labelKey: 'ovItemCwv', descKey: 'ovItemCwvDesc', module: 'perf', defaultOff: true },
    { id: 'serp', kind: 'card', labelKey: 'ovItemSerp', descKey: 'ovItemSerpDesc', module: null },
    { id: 'todo', kind: 'card', labelKey: 'ovItemTodo', descKey: 'ovItemTodoDesc', module: 'audit' },
    // v1.5.0 (U-09, D-178): „Problemy” dublowały „Do poprawy” innymi słowami — domyślnie ukryte
    // (zapisany układ użytkownika bez zmian; przy wyłączonym module Audyt można je włączyć).
    { id: 'findings', kind: 'card', labelKey: 'ovItemFindings', descKey: 'ovItemFindingsDesc', module: null, defaultOff: true },
    { id: 'report', kind: 'card', labelKey: 'ovItemReport', descKey: 'ovItemReportDesc', module: null },
  ];
  const IDS = ITEMS.map((x) => x.id);
  const byId = new Map(ITEMS.map((x) => [x.id, x]));

  // Presety = WŁĄCZONE elementy w kolejności; reszta dochodzi na koniec jako wyłączona.
  const PRESETS = {
    default: ITEMS.filter((x) => !x.defaultOff).map((x) => x.id),
    minimal: ['indexability', 'meta', 'todo'],
    auditor: ['audit', 'indexability', 'meta', 'headings', 'quick', 'schema', 'todo', 'serp', 'report'],
    developer: ['indexability', 'ssr', 'cwv', 'tech', 'meta', 'schema', 'todo', 'report'],
    content: ['meta', 'headings', 'quick', 'schema', 'serp', 'todo'],
  };
  const PRESET_NAMES = Object.keys(PRESETS);

  const clone = (l) => ({ v: VERSION, order: l.order.slice(), off: l.off.slice() });

  function defaults() {
    return { v: VERSION, order: IDS.slice(), off: ITEMS.filter((x) => x.defaultOff).map((x) => x.id) };
  }

  // Dowolne dane (storage, import) → poprawny układ. Brak / śmieci → domyślny.
  function normalize(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.order)) return defaults();
    const order = [];
    for (const id of raw.order) if (typeof id === 'string' && byId.has(id) && !order.includes(id)) order.push(id);
    const off = new Set((Array.isArray(raw.off) ? raw.off : []).filter((id) => typeof id === 'string' && byId.has(id)));
    // Elementy nieobecne w zapisie (np. dodane w nowszej wersji): na domyślne
    // miejsce — za najbliższym poprzednikiem z listy domyślnej — i w domyślnym stanie.
    IDS.forEach((id, i) => {
      if (order.includes(id)) return;
      let at = 0;
      for (let j = i - 1; j >= 0; j--) {
        const k = order.indexOf(IDS[j]);
        if (k >= 0) {
          at = k + 1;
          break;
        }
      }
      order.splice(at, 0, id);
      if (byId.get(id).defaultOff) off.add(id);
    });
    return { v: VERSION, order, off: order.filter((id) => off.has(id)) };
  }

  const isOnIn = (layout, id) => !layout.off.includes(id);
  const onSequence = (layout) => layout.order.filter((id) => isOnIn(layout, id));

  function fromPreset(name) {
    const on = PRESETS[name] || PRESETS.default;
    const rest = IDS.filter((id) => !on.includes(id));
    return { v: VERSION, order: on.concat(rest), off: rest };
  }

  // Preset = ta sama kolejność WŁĄCZONYCH elementów (kolejność ukrytych nie ma znaczenia).
  function presetOf(layout) {
    const cur = onSequence(normalize(layout)).join(',');
    for (const name of PRESET_NAMES) if (onSequence(fromPreset(name)).join(',') === cur) return name;
    return 'custom';
  }

  const isDefault = (layout) => presetOf(layout) === 'default';

  function setOn(layout, id, on) {
    const l = clone(normalize(layout));
    if (!byId.has(id)) return l;
    l.off = l.off.filter((x) => x !== id);
    if (!on) l.off = l.order.filter((x) => x === id || l.off.includes(x));
    return l;
  }

  // Przesunięcie o `delta` pozycji (↑ = -1, ↓ = +1) z zatrzymaniem na brzegach.
  function move(layout, id, delta) {
    const l = normalize(layout);
    const i = l.order.indexOf(id);
    if (i < 0) return clone(l);
    return moveTo(l, id, Math.max(0, Math.min(l.order.length - 1, i + delta)));
  }

  // Wstawienie elementu na pozycję `index` (po zdjęciu go z listy) — przeciąganie.
  function moveTo(layout, id, index) {
    const l = clone(normalize(layout));
    const i = l.order.indexOf(id);
    if (i < 0) return l;
    l.order.splice(i, 1);
    l.order.splice(Math.max(0, Math.min(l.order.length, index)), 0, id);
    l.off = l.order.filter((x) => l.off.includes(x));
    return l;
  }

  // Czy moduł elementu jest włączony (Ustawienia → Moduły). Bez modułów = włączony.
  function moduleOn(settings, id) {
    const it = byId.get(id);
    if (!it || !it.module) return true;
    const M = IonSEO.Modules;
    return M ? M.isOn(settings || {}, it.module) : true;
  }

  // Elementy faktycznie widoczne: włączone w układzie i z włączonym modułem.
  function visible(layout, settings) {
    const l = normalize(layout);
    return l.order.filter((id) => isOnIn(l, id) && moduleOn(settings, id));
  }

  const isVisible = (layout, settings, id) => visible(layout, settings).includes(id);

  // Kolejne wiersze → jedna karta „Podsumowanie”; karty osobno.
  function segments(ids) {
    const out = [];
    for (const id of ids) {
      const it = byId.get(id);
      if (!it) continue;
      if (it.kind === 'row') {
        const last = out[out.length - 1];
        if (last && last.kind === 'rows') last.ids.push(id);
        else out.push({ kind: 'rows', ids: [id] });
      } else out.push({ kind: 'card', id });
    }
    return out;
  }

  // ---- zapis (storage.local przez IonSEO.Storage) ----
  async function load() {
    const S = IonSEO.Storage;
    return normalize(S ? await S.get(KEY, null) : null);
  }
  async function save(layout) {
    const S = IonSEO.Storage;
    const l = normalize(layout);
    if (S) await S.set(KEY, l);
    return l;
  }
  // „Przywróć domyślne” = usunięcie klucza (dokładnie stan sprzed pierwszej zmiany).
  async function reset() {
    const S = IonSEO.Storage;
    if (S) await S.removeKeys([KEY]);
    return defaults();
  }

  IonSEO.OverviewLayout = { KEY, VERSION, ITEMS, IDS, PRESETS, PRESET_NAMES, byId: (id) => byId.get(id) || null, defaults, normalize, fromPreset, presetOf, isDefault, isOn: isOnIn, setOn, move, moveTo, moduleOn, visible, isVisible, segments, load, save, reset };
})(typeof window !== 'undefined' ? window : self);
