/*
 * Ion SEO — własne reguły audytu (F-CFG-02): walidacja schematu JSON (jak
 * recipeSchema.js w IonScrape) przed zapisem w storage.local
 * (`ionseo_rules`, ≤ 200 KB) i przed wysłaniem do content scriptu.
 *
 * Reguła: { id, name, selector, check, value?, attr?, severity, profiles? }
 *   check: exists | missing | countMin | countMax | textContains |
 *          textNotContains | attrPresent | attrContains | lengthMin | lengthMax
 *   severity: error | warning | info;  profiles: ['general','ecommerce',…]
 * Celowo BEZ wyrażeń regularnych (ReDoS na stronie klienta, D-70).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const CHECKS = ['exists', 'missing', 'countMin', 'countMax', 'textContains', 'textNotContains', 'attrPresent', 'attrContains', 'lengthMin', 'lengthMax'];
  const NUMERIC = new Set(['countMin', 'countMax', 'lengthMin', 'lengthMax']);
  const TEXTUAL = new Set(['textContains', 'textNotContains', 'attrContains']);
  const NEEDS_ATTR = new Set(['attrPresent', 'attrContains']);
  const SEVERITIES = ['error', 'warning', 'info'];
  const PROFILES = ['general', 'ecommerce', 'blog', 'local'];
  const MAX_RULES = 100;
  const MAX_BYTES = 200 * 1024;
  const ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

  // Składnia selektora bez dokumentu strony: querySelector na pustym fragmencie.
  function selectorOk(sel, doc) {
    try {
      (doc || global.document).createDocumentFragment().querySelector(sel);
      return true;
    } catch {
      return false;
    }
  }

  /*
   * validate(input, doc) — input: tekst JSON albo tablica.
   * → { rules:[…poprawne, znormalizowane], errors:[{index, field, code}] }
   */
  function validate(input, doc) {
    const errors = [];
    let list = input;
    if (typeof input === 'string') {
      if (new TextEncoder().encode(input).length > MAX_BYTES) return { rules: [], errors: [{ index: -1, field: '', code: 'too-big' }] };
      if (!input.trim()) return { rules: [], errors: [] };
      try {
        list = JSON.parse(input);
      } catch {
        return { rules: [], errors: [{ index: -1, field: '', code: 'json' }] };
      }
    }
    if (!Array.isArray(list)) return { rules: [], errors: [{ index: -1, field: '', code: 'not-array' }] };
    if (list.length > MAX_RULES) errors.push({ index: -1, field: '', code: 'too-many' });
    const rules = [];
    const seen = new Set();
    list.slice(0, MAX_RULES).forEach((r, index) => {
      const err = (field, code) => errors.push({ index, field, code });
      if (!r || typeof r !== 'object' || Array.isArray(r)) return err('', 'not-object');
      const id = String(r.id || '');
      if (!ID_RE.test(id)) return err('id', 'id');
      if (seen.has(id)) return err('id', 'duplicate');
      const selector = String(r.selector || '').trim();
      if (!selector || selector.length > 500 || !selectorOk(selector, doc)) return err('selector', 'selector');
      if (!CHECKS.includes(r.check)) return err('check', 'check');
      const out = { id, name: String(r.name || id).slice(0, 120), selector, check: r.check, severity: SEVERITIES.includes(r.severity) ? r.severity : 'warning' };
      if (NUMERIC.has(r.check)) {
        const n = Number(r.value);
        if (!Number.isInteger(n) || n < 0 || n > 100000) return err('value', 'number');
        out.value = n;
      }
      if (TEXTUAL.has(r.check)) {
        if (typeof r.value !== 'string' || !r.value || r.value.length > 500) return err('value', 'text');
        out.value = r.value;
      }
      if (NEEDS_ATTR.has(r.check)) {
        if (typeof r.attr !== 'string' || !/^[a-z_:][a-z0-9_:.-]{0,80}$/i.test(r.attr)) return err('attr', 'attr');
        out.attr = r.attr;
      }
      if (r.profiles !== undefined) {
        if (!Array.isArray(r.profiles) || !r.profiles.every((p) => PROFILES.includes(p))) return err('profiles', 'profiles');
        out.profiles = [...new Set(r.profiles)];
      }
      seen.add(id);
      rules.push(out);
    });
    return { rules, errors };
  }

  // Reguły dla profilu (bez `profiles` = każdy profil).
  function forProfile(rules, profile) {
    return (rules || []).filter((r) => !r.profiles || r.profiles.includes(profile));
  }

  const EXAMPLE = [
    { id: 'cta-koszyk', name: 'Przycisk „Do koszyka” na karcie produktu', selector: 'button.add-to-cart, [data-action="add-to-cart"]', check: 'exists', severity: 'error', profiles: ['ecommerce'] },
    { id: 'opis-kategorii', name: 'Opis kategorii ≥ 300 znaków', selector: '.category-description', check: 'lengthMin', value: 300, severity: 'warning' },
    { id: 'bez-lorem', name: 'Bez „lorem ipsum” w treści', selector: 'main', check: 'textNotContains', value: 'lorem ipsum', severity: 'error' },
  ];

  IonSEO.CustomRules = { CHECKS, SEVERITIES, PROFILES, MAX_RULES, MAX_BYTES, validate, forProfile, EXAMPLE };
})(typeof window !== 'undefined' ? window : self);
