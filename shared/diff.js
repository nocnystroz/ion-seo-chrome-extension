/*
 * Ion SEO — porównanie migawek strony (F-EXP-05). Port z IonScrape
 * (shared/diff.js, ten sam autor, MIT): klucz wiersza, skrót FNV-1a po
 * kanonicznym JSON-ie i diff list po kluczu (nowe / usunięte / bez zmian).
 * Zmiany względem IonScrape: przestrzeń IonSEO, statusy po angielsku jako
 * stałe (tekst UI ze strings.js), porównanie pól skalarnych migawki.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const STATUS = { ADDED: 'added', REMOVED: 'removed', CHANGED: 'changed', UNCHANGED: 'unchanged' };

  // FNV-1a 32-bit po kanonicznym JSON-ie — deterministyczny, szybki,
  // wystarczający do wykrywania zmian (to nie kryptografia).
  function hash(value) {
    const canonical = JSON.stringify(canon(value));
    let h = 0x811c9dc5;
    for (let i = 0; i < canonical.length; i++) {
      h ^= canonical.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(36);
  }

  function canon(v) {
    if (Array.isArray(v)) return v.map(canon);
    if (v && typeof v === 'object') return Object.keys(v).sort().map((k) => [k, canon(v[k])]);
    return v === undefined ? null : v;
  }

  /*
   * listDiff(before, after, key) — listy elementów (np. nagłówki, typy schema,
   * problemy) po kluczu → { added:[…], removed:[…], unchanged:n }. Duplikaty
   * kluczy liczone jak multizbiór (dwa H2 „FAQ” → jeden usunięty = −1).
   */
  function listDiff(before, after, key = (x) => (typeof x === 'string' ? x : hash(x))) {
    const count = new Map();
    for (const x of before || []) count.set(key(x), (count.get(key(x)) || 0) + 1);
    const added = [];
    let unchanged = 0;
    for (const x of after || []) {
      const k = key(x);
      if (count.get(k) > 0) {
        count.set(k, count.get(k) - 1);
        unchanged++;
      } else added.push(x);
    }
    const removed = [];
    const left = new Map(count);
    for (const x of before || []) {
      const k = key(x);
      if (left.get(k) > 0) {
        left.set(k, left.get(k) - 1);
        removed.push(x);
      }
    }
    return { added, removed, unchanged };
  }

  /*
   * diffSnapshots(a, b, fields) — fields: [{key, kind:'scalar'|'list', itemKey?}]
   * → [{key, kind, status, before, after, added?, removed?}]
   */
  function diffSnapshots(a, b, fields) {
    return fields.map((f) => {
      const before = a ? a[f.key] : undefined;
      const after = b ? b[f.key] : undefined;
      if (f.kind === 'list') {
        const d = listDiff(before || [], after || [], f.itemKey);
        return { key: f.key, kind: 'list', status: d.added.length || d.removed.length ? STATUS.CHANGED : STATUS.UNCHANGED, added: d.added, removed: d.removed, before, after };
      }
      const same = hash(before) === hash(after);
      return { key: f.key, kind: 'scalar', status: same ? STATUS.UNCHANGED : before === undefined || before === null ? STATUS.ADDED : after === undefined || after === null ? STATUS.REMOVED : STATUS.CHANGED, before, after };
    });
  }

  IonSEO.Diff = { STATUS, hash, listDiff, diffSnapshots };
})(typeof window !== 'undefined' ? window : self);
