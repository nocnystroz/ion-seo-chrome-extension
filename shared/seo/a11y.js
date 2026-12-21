/*
 * Ion SEO — dostępność istotna dla SEO (F-A11Y-01), czysta logika nad
 * faktami z content/auditScan.js i analizą strony (alt obrazów, kolejność
 * nagłówków). Własne reguły, bez axe-core (01 §4.5); to NIE jest pełny
 * audyt WCAG — kontrastu, fokusu i czytników ekranu tu nie badamy.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  // BCP 47 w uproszczeniu: język 2–3 litery (+ skrypt, region, warianty).
  const LANG_RE = /^[a-z]{2,3}(-[a-z]{4})?(-([a-z]{2}|\d{3}))?(-[a-z0-9]{5,8})*$/i;

  function finding(id, severity, msgKey, params, elementIds) {
    const f = { id, severity, msgKey, params: params || [] };
    if (elementIds && elementIds.length) f.elementIds = elementIds;
    return f;
  }

  /*
   * analyze(facts, analysis) → { checks:[{id, status, msgKey, params, ids}], findings }
   * status: pass | warn | fail | na
   */
  function analyze(facts, a) {
    const checks = [];
    const add = (id, status, msgKey, params, ids) => checks.push({ id, status, msgKey, params: params || [], ids: ids || [] });
    if (!facts || !facts.ok) return { checks, findings: [], available: false };
    const lang = facts.lang;
    if (lang === null || !String(lang).trim()) add('a11y-lang', 'fail', 'a11yLangMissing');
    else if (!LANG_RE.test(lang.trim())) add('a11y-lang', 'warn', 'a11yLangInvalid', [lang]);
    else add('a11y-lang', 'pass', 'a11yLangOk', [lang]);
    if (a && a.images) {
      const s = a.images.summary;
      const noAlt = a.images.images.filter((i) => i.issues.includes('no-alt')).map((i) => i.id);
      add('a11y-img-alt', s.noAlt ? 'fail' : 'pass', s.noAlt ? 'a11yImgAltMissing' : 'a11yImgAltOk', [s.noAlt, s.total], noAlt);
    }
    add('a11y-link-name', facts.links.nameless ? 'fail' : 'pass', facts.links.nameless ? 'a11yLinkNameless' : 'a11yLinkNamesOk', [facts.links.nameless, facts.links.total], facts.links.ids);
    add('a11y-button-name', facts.buttons.nameless ? 'fail' : 'pass', facts.buttons.nameless ? 'a11yButtonNameless' : 'a11yButtonNamesOk', [facts.buttons.nameless, facts.buttons.total], facts.buttons.ids);
    if (!facts.fields.total) add('a11y-labels', 'na', 'a11yNoFields');
    else if (facts.fields.unlabeled) add('a11y-labels', 'fail', 'a11yFieldsUnlabeled', [facts.fields.unlabeled, facts.fields.total], facts.fields.ids);
    else if (facts.fields.placeholderOnly) add('a11y-labels', 'warn', 'a11yFieldsPlaceholder', [facts.fields.placeholderOnly], facts.fields.placeholderIds);
    else add('a11y-labels', 'pass', 'a11yFieldsOk', [facts.fields.total]);
    const main = facts.landmarks.main || 0;
    if (!main) add('a11y-main', 'warn', 'a11yMainMissing');
    else if (main > 1) add('a11y-main', 'warn', 'a11yMainMultiple', [main]);
    else add('a11y-main', 'pass', 'a11yMainOk', [], facts.mainId ? [facts.mainId] : []);
    add('a11y-nav', facts.landmarks.nav ? 'pass' : 'warn', facts.landmarks.nav ? 'a11yNavOk' : 'a11yNavMissing', [facts.landmarks.nav || 0]);
    if (a && a.headings) {
      const skips = a.headings.headings.filter((h) => h.issues.includes('skip')).map((h) => h.id);
      add('a11y-heading-order', skips.length ? 'warn' : 'pass', skips.length ? 'a11yHeadingSkip' : 'a11yHeadingOrderOk', [skips.length], skips);
    }
    add('a11y-iframe-title', facts.iframes.untitled ? 'warn' : 'pass', facts.iframes.untitled ? 'a11yIframeUntitled' : 'a11yIframesOk', [facts.iframes.untitled], facts.iframes.ids);
    add('a11y-tabindex', facts.tabindexPositive.count ? 'warn' : 'pass', facts.tabindexPositive.count ? 'a11yTabindex' : 'a11yTabindexOk', [facts.tabindexPositive.count], facts.tabindexPositive.ids);
    add('a11y-zoom', facts.zoomBlocked ? 'fail' : 'pass', facts.zoomBlocked ? 'a11yZoomBlocked' : 'a11yZoomOk');
    add('a11y-dup-ids', facts.duplicateIds.count ? 'warn' : 'pass', facts.duplicateIds.count ? 'a11yDupIds' : 'a11yDupIdsOk', [facts.duplicateIds.count, facts.duplicateIds.examples.join(', ')]);
    const SEV = { fail: 'warning', warn: 'info' };
    // Do listy problemów tylko to, czego nie zgłaszają inne moduły (alt, nagłówki, lang).
    const findings = checks
      .filter((c) => (c.status === 'fail' || c.status === 'warn') && !['a11y-img-alt', 'a11y-heading-order', 'a11y-lang'].includes(c.id))
      .map((c) => finding(c.id, SEV[c.status], c.msgKey, c.params, c.ids));
    return { checks, findings, available: true };
  }

  IonSEO.A11y = { LANG_RE, analyze };
})(typeof window !== 'undefined' ? window : self);
