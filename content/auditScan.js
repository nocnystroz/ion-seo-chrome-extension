/*
 * Ion SEO — fakty do audytu zbierane w świecie ISOLATED (v0.5.0):
 *  - F-A11Y-01: dostępność istotna dla SEO (nazwy linków i przycisków,
 *    etykiety pól, landmarki, lang, tytuły ramek, tabindex > 0, blokada
 *    powiększania) — własne reguły, bez axe-core; ocena: shared/seo/a11y.js,
 *  - F-CFG-02: reguły użytkownika (selektor CSS + warunek), już po walidacji
 *    w shared/seo/customRules.js — tutaj tylko querySelectorAll i proste
 *    porównania tekstu (bez wyrażeń regularnych: ReDoS na stronie klienta).
 *
 * Tylko odczyt DOM, zero żądań. Elementy dostają id z rejestru PageScan
 * (podświetlanie w nakładce). Kontrast kolorów NIE jest sprawdzany.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const MAX_IDS = 200;
  const MAX_MATCHES = 5000;
  const NAMELESS_INPUT_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image']);
  const LANDMARK_ROLES = { main: 'main', navigation: 'nav', banner: 'header', contentinfo: 'footer', complementary: 'aside', search: 'search', form: 'form', region: 'region' };
  const OWN_TAGS = new Set(['ION-SEO-OVERLAY']); // host nakładki (highlighter.js)

  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const ref = (el) => IonSEO.PageScan.ref(el);
  const ours = (el) => OWN_TAGS.has(el.tagName);

  function all(selector) {
    const out = [];
    for (const el of IonSEO.PageScan.deepElements(document, [])) {
      if (out.length >= MAX_MATCHES) break;
      if (el.matches && el.matches(selector) && !ours(el)) out.push(el);
    }
    return out;
  }

  function labelledByText(el) {
    const ids = String(el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
    const root = el.getRootNode ? el.getRootNode() : document;
    return ids.map((id) => (root.getElementById ? root.getElementById(id) : document.getElementById(id))).filter(Boolean).map((n) => norm(n.textContent)).join(' ');
  }

  // Uproszczona nazwa dostępna (accname): aria-labelledby → aria-label →
  // treść (z alt obrazów) → title. Wystarczy do wykrycia „brak nazwy”.
  function accessibleName(el) {
    const byRef = labelledByText(el);
    if (byRef) return byRef;
    const aria = norm(el.getAttribute('aria-label'));
    if (aria) return aria;
    let text = norm(el.textContent);
    if (!text) text = [...el.querySelectorAll('img[alt], [aria-label]')].map((n) => norm(n.getAttribute('alt') || n.getAttribute('aria-label'))).filter(Boolean).join(' ');
    if (!text && el.tagName === 'INPUT') text = norm(el.getAttribute('value') || (el.type === 'image' ? el.getAttribute('alt') : ''));
    if (!text) text = norm(el.getAttribute('title'));
    return text;
  }

  function hasLabel(el) {
    if (labelledByText(el) || norm(el.getAttribute('aria-label')) || norm(el.getAttribute('title'))) return 'label';
    if (el.closest('label') && norm(el.closest('label').textContent)) return 'label';
    const id = el.getAttribute('id');
    if (id) {
      const root = el.getRootNode ? el.getRootNode() : document;
      const lbl = root.querySelector ? root.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
      if (lbl && norm(lbl.textContent)) return 'label';
    }
    return norm(el.getAttribute('placeholder')) ? 'placeholder' : null;
  }

  function hidden(el) {
    if (el.closest('[hidden], [aria-hidden="true"]')) return true;
    try {
      const cs = getComputedStyle(el);
      return cs.display === 'none' || cs.visibility === 'hidden';
    } catch {
      return false;
    }
  }

  const ids = (list) => list.slice(0, MAX_IDS).map(ref);

  function a11yFacts() {
    const links = all('a[href]').filter((a) => !hidden(a));
    const namelessLinks = links.filter((a) => !accessibleName(a));
    const buttons = all('button, [role="button"], input[type="button"], input[type="submit"], input[type="reset"], input[type="image"]').filter((b) => !hidden(b));
    const namelessButtons = buttons.filter((b) => !accessibleName(b));
    const fields = all('input, select, textarea').filter((f) => !NAMELESS_INPUT_TYPES.has(String(f.type || '').toLowerCase()) && !hidden(f));
    const unlabeled = [];
    const placeholderOnly = [];
    for (const f of fields) {
      const l = hasLabel(f);
      if (!l) unlabeled.push(f);
      else if (l === 'placeholder') placeholderOnly.push(f);
    }
    const landmarks = {};
    for (const el of all('main, nav, header, footer, aside, [role]')) {
      const role = el.getAttribute('role');
      const kind = role ? LANDMARK_ROLES[role] : { MAIN: 'main', NAV: 'nav', HEADER: 'header', FOOTER: 'footer', ASIDE: 'aside' }[el.tagName];
      // <header>/<footer> wewnątrz <article>/<section> nie są landmarkami.
      if (!kind || (!role && (kind === 'header' || kind === 'footer') && el.parentElement && el.parentElement.closest('article, aside, main, nav, section'))) continue;
      landmarks[kind] = (landmarks[kind] || 0) + 1;
    }
    const iframes = all('iframe').filter((f) => !hidden(f) && !norm(f.getAttribute('title')) && !norm(f.getAttribute('aria-label')));
    const tabindex = all('[tabindex]').filter((el) => parseInt(el.getAttribute('tabindex'), 10) > 0);
    const idCounts = new Map();
    for (const el of all('[id]')) idCounts.set(el.id, (idCounts.get(el.id) || 0) + 1);
    const dupIds = [...idCounts.entries()].filter(([, n]) => n > 1).map(([id]) => id);
    const vp = document.querySelector('meta[name="viewport"]');
    const vpc = vp ? String(vp.getAttribute('content') || '').toLowerCase() : '';
    const maxScale = /maximum-scale\s*=\s*([\d.]+)/.exec(vpc);
    const lang = document.documentElement.getAttribute('lang');
    const mainEl = document.querySelector('main, [role="main"]');
    return {
      ok: true,
      lang: lang === null ? null : String(lang),
      links: { total: links.length, nameless: namelessLinks.length, ids: ids(namelessLinks) },
      buttons: { total: buttons.length, nameless: namelessButtons.length, ids: ids(namelessButtons) },
      fields: { total: fields.length, unlabeled: unlabeled.length, ids: ids(unlabeled), placeholderOnly: placeholderOnly.length, placeholderIds: ids(placeholderOnly) },
      landmarks,
      mainId: mainEl ? ref(mainEl) : null,
      iframes: { untitled: iframes.length, ids: ids(iframes) },
      tabindexPositive: { count: tabindex.length, ids: ids(tabindex) },
      duplicateIds: { count: dupIds.length, examples: dupIds.slice(0, 10).map((s) => s.slice(0, 80)) },
      zoomBlocked: /user-scalable\s*=\s*(no|0)/.test(vpc) || (!!maxScale && parseFloat(maxScale[1]) < 2),
    };
  }

  // ---------- reguły użytkownika (F-CFG-02) ----------
  function textOf(el) {
    return norm(el.textContent);
  }

  function evalRule(rule) {
    let els;
    try {
      els = all(rule.selector);
    } catch {
      return { id: rule.id, status: 'error', detail: 'selector' };
    }
    const n = els.length;
    const v = rule.value;
    const pick = (pred) => els.filter(pred);
    let pass;
    let offenders = [];
    switch (rule.check) {
      case 'exists':
        pass = n > 0;
        break;
      case 'missing':
        pass = n === 0;
        offenders = els;
        break;
      case 'countMin':
        pass = n >= v;
        break;
      case 'countMax':
        pass = n <= v;
        offenders = n > v ? els : [];
        break;
      case 'textContains':
        offenders = pick((el) => !textOf(el).toLowerCase().includes(String(v).toLowerCase()));
        pass = n > 0 && !offenders.length;
        break;
      case 'textNotContains':
        offenders = pick((el) => textOf(el).toLowerCase().includes(String(v).toLowerCase()));
        pass = !offenders.length;
        break;
      case 'attrPresent':
        offenders = pick((el) => !el.hasAttribute(rule.attr) || !norm(el.getAttribute(rule.attr)));
        pass = n > 0 && !offenders.length;
        break;
      case 'attrContains':
        offenders = pick((el) => !String(el.getAttribute(rule.attr) || '').toLowerCase().includes(String(v).toLowerCase()));
        pass = n > 0 && !offenders.length;
        break;
      case 'lengthMin':
        offenders = pick((el) => [...textOf(el)].length < v);
        pass = n > 0 && !offenders.length;
        break;
      case 'lengthMax':
        offenders = pick((el) => [...textOf(el)].length > v);
        pass = !offenders.length;
        break;
      default:
        return { id: rule.id, status: 'error', detail: 'check' };
    }
    return { id: rule.id, status: pass ? 'pass' : 'fail', count: n, ids: ids(offenders.length ? offenders : pass ? [] : els) };
  }

  function customRules(rules) {
    return { ok: true, results: (Array.isArray(rules) ? rules : []).slice(0, 100).map(evalRule) };
  }

  IonSEO.AuditScan = { a11yFacts, customRules, accessibleName, MAX_IDS };
})(typeof window !== 'undefined' ? window : self);
