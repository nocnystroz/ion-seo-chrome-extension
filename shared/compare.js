/*
 * Ion SEO — v1.5.0 porównanie dwóch migawek (F-02 b „przed / po wdrożeniu”,
 * F-07 „dwa adresy obok siebie”, D-175). Czysta logika bez DOM i bez sieci:
 * porównuje zapisane skróty analizy (shared/history.js), więc nie ma tu
 * żądań ani nowych danych o stronie.
 *
 *  - mode(a, b): ten sam adres → 'before-after', inny → 'pair';
 *  - rows(a, b): wiersze tabeli (pola migawki + struktura nagłówków), z diffem
 *    słowo po słowie dla title i description;
 *  - rules(a, b): reguły audytu, które zmieniły stan na WSPÓLNYM zbiorze reguł
 *    z danymi (naprawione / pogorszone / inne zmiany) — uczciwe „przed / po”
 *    niezależnie od tego, co kliknięto przy każdej analizie (D-154);
 *  - audit(a, b): wynik na wspólnych regułach (History.compareAudit).
 * Migawka v1 (sprzed v1.4.1) nie ma wyników reguł → „zakres nieznany”.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const FIELDS = [
    { key: 'url', kind: 'scalar' },
    { key: 'title', kind: 'scalar', words: true },
    { key: 'description', kind: 'scalar', words: true },
    { key: 'h1', kind: 'list' },
    { key: 'headingCounts', kind: 'scalar' },
    { key: 'headings', kind: 'list', itemKey: (h) => `${h.level}|${h.text}` },
    { key: 'canonical', kind: 'scalar' },
    { key: 'robots', kind: 'scalar' },
    { key: 'xRobots', kind: 'scalar' },
    { key: 'indexable', kind: 'scalar' },
    { key: 'httpStatus', kind: 'scalar' },
    { key: 'lang', kind: 'scalar' },
    { key: 'hreflang', kind: 'list', itemKey: (h) => `${String(h.lang).toLowerCase()}|${h.href}` },
    { key: 'schemaTypes', kind: 'list' },
    { key: 'words', kind: 'scalar' },
    { key: 'links', kind: 'scalar' },
    { key: 'images', kind: 'scalar' },
    { key: 'csrPct', kind: 'scalar' },
    { key: 'cwv', kind: 'scalar' },
    { key: 'auditScore', kind: 'scalar' },
    { key: 'auditCoverage', kind: 'scalar' },
    { key: 'scope', kind: 'list' },
    { key: 'findings', kind: 'list', itemKey: (f) => f.id },
  ];

  const noHash = (u) => String(u || '').replace(/#.*$/, '');

  function headingCounts(s) {
    if (!s || !Array.isArray(s.headings)) return null;
    const c = [0, 0, 0, 0, 0, 0];
    for (const h of s.headings) if (h.level >= 1 && h.level <= 6) c[h.level - 1]++;
    return c.map((n, i) => `H${i + 1}: ${n}`).join(' · ');
  }

  function prepare(s) {
    return Object.assign({}, s, { url: noHash(s && s.url), headingCounts: headingCounts(s) });
  }

  function mode(a, b) {
    return a && b && noHash(a.url) === noHash(b.url) ? 'before-after' : 'pair';
  }

  // Diff słowo po słowie (LCS) dla krótkich pól (title, description ≤ ~400 znaków).
  // → [{op: 'eq' | 'del' | 'ins', text}] — sąsiednie tokeny tego samego rodzaju sklejone.
  const MAX_TOKENS = 400;
  function wordDiff(a, b) {
    const A = String(a || '').split(/(\s+)/).filter((x) => x !== '').slice(0, MAX_TOKENS);
    const B = String(b || '').split(/(\s+)/).filter((x) => x !== '').slice(0, MAX_TOKENS);
    const n = A.length;
    const m = B.length;
    const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const out = [];
    const push = (op, text) => {
      const last = out[out.length - 1];
      if (last && last.op === op) last.text += text;
      else out.push({ op, text });
    };
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) {
        push('eq', A[i]);
        i++;
        j++;
      } else if (L[i + 1][j] >= L[i][j + 1]) push('del', A[i++]);
      else push('ins', B[j++]);
    }
    while (i < n) push('del', A[i++]);
    while (j < m) push('ins', B[j++]);
    return out;
  }

  function rows(a, b) {
    const A = prepare(a);
    const B = prepare(b);
    return IonSEO.Diff.diffSnapshots(A, B, FIELDS).map((r) => {
      const f = FIELDS.find((x) => x.key === r.key);
      if (f.words && r.status === 'changed') r.words = wordDiff(r.before, r.after);
      return r;
    });
  }

  /*
   * Reguły audytu, które zmieniły stan na wspólnym zbiorze reguł z danymi.
   * → { known:false } (migawka bez auditRules) albo
   *   { known:true, common, fixed:[{id, before, after}], regressed:[…], changed:[…] }
   * fixed = poprawa (fail→warn/pass, warn→pass), regressed = pogorszenie.
   */
  const RANK = { fail: 0, warn: 1, pass: 2 };
  function rules(a, b) {
    if (!a || !b || !a.auditRules || !b.auditRules) return { known: false };
    const out = { known: true, common: 0, fixed: [], regressed: [] };
    for (const id of Object.keys(a.auditRules)) {
      if (!Object.prototype.hasOwnProperty.call(b.auditRules, id)) continue;
      const x = a.auditRules[id][0];
      const y = b.auditRules[id][0];
      if (!(x in RANK) || !(y in RANK)) continue;
      out.common++;
      if (RANK[y] > RANK[x]) out.fixed.push({ id, before: x, after: y });
      else if (RANK[y] < RANK[x]) out.regressed.push({ id, before: x, after: y });
    }
    return out;
  }

  function audit(a, b) {
    return IonSEO.History.compareAudit(a, b);
  }

  IonSEO.Compare = { FIELDS, mode, rows, rules, audit, wordDiff, headingCounts, prepare };
})(typeof window !== 'undefined' ? window : self);
