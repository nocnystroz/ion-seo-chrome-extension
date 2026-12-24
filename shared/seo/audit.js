/*
 * Ion SEO — silnik audytu on-page (F-OVR-05): uruchamia reguły z
 * shared/seo/auditRules.js dla profilu, dokłada wyniki reguł użytkownika
 * (F-CFG-02, z content/auditScan.js) i liczy wynik 0–100.
 *
 * Wynik = Σ waga × (pass 1 · warn 0,5 · fail 0) / Σ wag reguł z danymi.
 * Reguły „na” (brak danych: HTTP, SSR, statusy linków, pomiar) NIE obniżają
 * wyniku — UI pokazuje je osobno z podpowiedzią (D-69). Wyjątek w regule
 * zamieniamy na „na” z kodem błędu, żeby jedna reguła nie psuła audytu.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const SCORE = { pass: 1, warn: 0.5, fail: 0 };
  const CUSTOM_WEIGHT = { error: 3, warning: 2, info: 1 };

  function score(results) {
    let total = 0;
    let got = 0;
    for (const r of results) {
      if (!(r.status in SCORE)) continue;
      total += r.weight;
      got += r.weight * SCORE[r.status];
    }
    return total ? Math.round((got / total) * 100) : null;
  }

  /*
   * run(ctx, custom) — custom = { rules:[walidowane], results:[{id,status,count,ids}] }
   * → { score, profile, version, results:[{id, cat, weight, titleKey,
   *     titleParams, status, detail, ids, custom?}], categories:[{cat, score,
   *     counts}], counts:{pass,warn,fail,na} }
   */
  function run(ctx, custom) {
    const R = IonSEO.AuditRules;
    const profile = ctx.profile || 'general';
    const results = [];
    for (const rule of R.forProfile(profile)) {
      let out;
      try {
        out = rule.check(ctx) || { status: 'na', detail: ['adNa'], ids: [] };
      } catch (err) {
        out = { status: 'na', detail: ['adRuleError', String((err && err.message) || err).slice(0, 80)], ids: [] };
      }
      const row = { id: rule.id, cat: rule.cat, weight: rule.weight, titleKey: rule.titleKey, titleParams: rule.params ? rule.params(ctx.th) : [], status: out.status, detail: out.detail, ids: out.ids || [] };
      if (out.partial) row.partial = true;
      results.push(row);
    }
    if (custom && Array.isArray(custom.rules)) {
      const byId = new Map((custom.results || []).map((r) => [r.id, r]));
      for (const rule of IonSEO.CustomRules.forProfile(custom.rules, profile)) {
        const r = byId.get(rule.id);
        const status = !r ? 'na' : r.status === 'pass' ? 'pass' : r.status === 'error' ? 'na' : rule.severity === 'info' ? 'warn' : 'fail';
        const detail = !r ? ['adNeedAnalysis'] : r.status === 'error' ? ['adCustomError'] : ['adMatches', r.count];
        results.push({ id: `custom:${rule.id}`, cat: 'custom', weight: CUSTOM_WEIGHT[rule.severity], title: rule.name, status, detail, ids: (r && r.ids) || [], custom: true });
      }
    }
    const cats = [...new Set(results.map((r) => r.cat))];
    const categories = cats.map((cat) => {
      const list = results.filter((r) => r.cat === cat);
      return { cat, score: score(list), counts: countOf(list) };
    });
    const counts = countOf(results);
    // v1.4.1 (F-02a, D-154): pokrycie — ile reguł miało dane. Wynik bez
    // pokrycia nie jest porównywalny między analizami o innym zakresie.
    const coverage = { checked: counts.pass + counts.warn + counts.fail, total: results.length };
    return { score: score(results), profile, version: R.VERSION, results, categories, counts, coverage };
  }

  /*
   * v1.4.1 (F-02b): wynik liczony tylko na wspólnym zbiorze reguł z danymi.
   * a, b = { id: [status, waga] } (migawka) → { common, before, after } albo
   * null, gdy brak wspólnych reguł.
   */
  function compareOnCommon(a, b) {
    if (!a || !b) return null;
    const ids = Object.keys(a).filter((id) => Object.prototype.hasOwnProperty.call(b, id) && a[id][0] in SCORE && b[id][0] in SCORE);
    if (!ids.length) return null;
    const list = (m) => ids.map((id) => ({ status: m[id][0], weight: m[id][1] }));
    return { common: ids.length, before: score(list(a)), after: score(list(b)) };
  }

  // Skrót wyników do migawki: tylko reguły z danymi (pass / warn / fail).
  function compactResults(res) {
    const out = {};
    // v1.6.2 (WL-06): wyniki wstępne (pass / warn z niepełnych danych) pomijamy — fail jest pewny i zostaje.
    for (const r of (res && res.results) || []) if (r.status in SCORE && !(r.partial && r.status !== 'fail')) out[r.id] = [r.status, r.weight];
    return out;
  }

  function countOf(list) {
    const c = { pass: 0, warn: 0, fail: 0, na: 0 };
    for (const r of list) c[r.status]++;
    return c;
  }

  IonSEO.Audit = { SCORE, score, run, compareOnCommon, compactResults };
})(typeof window !== 'undefined' ? window : self);
