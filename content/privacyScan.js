/*
 * Ion SEO — odczyt strony dla modułu „Prywatność / RODO” (v1.2.0,
 * F-GDPR-01, 05, 07, 08, 09; F-RES-06 — moment pierwszej interakcji;
 * v1.3.0: F-GDPR-04 wygląd banera i sposób zmiany decyzji, F-GDPR-02/03
 * timeOrigin wczytania i NAZWY kluczy Web Storage). Wstrzykiwany NA ŻĄDANIE (po shared/seo/cmp.js),
 * świat ISOLATED. ZERO żądań sieciowych i zero interakcji: nic nie klika w
 * baner (zgoda to czynność użytkownika), nie czyta wartości pól formularzy ani
 * wartości ciasteczek (tylko nazwy), nie zapisuje niczego w stronie.
 *
 * Zwraca surowe sygnały; ocenę (Fakt / Ryzyko / Wskazówka) robi panel
 * (shared/seo/privacy.js). Limity chronią stronę i panel przed ogromnym DOM.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  if (IonSEO.PrivacyScan) return;

  const MAX_URL = 2000;
  const MAX_LIST = 500;
  const MAX_LINKS = 5000;
  const MAX_FORMS = 50;
  const MAX_FIELDS = 60;
  const MAX_REQ = 1500;
  const str = (v, n) => String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
  const abs = (u) => {
    try {
      return new URL(u, document.baseURI).href.slice(0, MAX_URL);
    } catch {
      return '';
    }
  };

  // Dokumenty i dane administratora (F-GDPR-08) — tekst lub adres linku.
  const DOC_KINDS = [
    ['privacy', /polityk\w*\s+prywatno|prywatno[śs]|ochrona danych|rodo\b|privacy|datenschutz|gdpr|confidentialit/i, /privacy|prywatn|polityka-prywatnosci|datenschutz|rodo|gdpr/i],
    ['cookies', /polityk\w*\s+(cookies?|plików cookies?|ciasteczek)|cookies?\s+polic|ciastecz|cookie-richtlinie|pliki cookies/i, /cookie|ciastecz/i],
    ['terms', /regulamin|warunki (korzystania|sprzedaży|świadczenia)|terms|conditions|\bagb\b|nutzungsbedingungen/i, /regulamin|terms|warunki|agb/i],
    ['contact', /^kontakt\b|^contact|impressum|imprint|dane firmy|o nas|about us|^about$/i, /kontakt|contact|impressum|imprint/i],
  ];
  const DPO_RE = /inspektor(a|em)?\s+ochrony\s+danych|\bIOD\b|data protection officer|\bDPO\b|datenschutzbeauftragt/i;
  const ADMIN_RE = /administrator(em)?\s+(twoich\s+|pana\/pani\s+|państwa\s+)?danych|administratorem\s+danych|data controller|\bcontroller\b|verantwortliche[rn]?\b/i;
  const COMPANY = [
    ['nip', /\bNIP[:\s]*\d{3}[-\s]?\d{3}[-\s]?\d{2}[-\s]?\d{2}\b|\bNIP[:\s]*\d{10}\b/i],
    ['regon', /\bREGON[:\s]*\d{9}(\d{5})?\b/i],
    ['krs', /\bKRS[:\s]*\d{10}\b/i],
    ['vat', /\b(VAT|USt-IdNr\.?)[:\s]*[A-Z]{2}\d{8,12}\b/i],
    ['legalForm', /\bsp\.\s?z\s?o\.\s?o\.|\bS\.A\.|\bsp\.\s?j\.|\bsp\.\s?k\.|\bGmbH\b|\bLtd\.?\b|\bLLC\b/i],
    ['postal', /\b\d{2}-\d{3}\s+[A-ZŁŚŻŹĆ][a-ząćęłńóśźż]+/],
  ];

  // Pola danych osobowych (F-GDPR-07): typ / autocomplete / nazwa / etykieta — bez wartości.
  const FIELD_KINDS = [
    ['email', /e-?mail|mail\b/i, ['email']],
    ['phone', /tel(efon)?|phone|mobile|komórk|handy/i, ['tel', 'tel-national', 'tel-local']],
    ['name', /imi[eę]|nazwisk|\bname\b|first.?name|last.?name|full.?name|vorname|nachname|fname|lname/i, ['name', 'given-name', 'family-name', 'additional-name', 'nickname']],
    ['address', /adres|address|ulica|street|stra[sß]e|miasto|city|kod\s*pocztowy|postal|zip|plz/i, ['street-address', 'address-line1', 'address-line2', 'postal-code', 'address-level1', 'address-level2', 'country', 'country-name']],
    ['birth', /urodzeni|birth|geburt|\bdob\b/i, ['bday', 'bday-day', 'bday-month', 'bday-year']],
    ['nationalId', /pesel|dow[oó]d|passport|paszport|\bnip\b|ssn|national.?id/i, []],
    ['message', /wiadomo[śs][ćc]|message|tre[śs][ćc]|nachricht|comment|komentarz|pytanie|question/i, []],
    ['file', null, []],
    ['password', null, ['current-password', 'new-password']],
  ];
  const CONSENT_RE = /zgod|wyrażam|akceptuj|zapozna[łl]|regulamin|polityk|przetwarza|rodo|newsletter|marketing|consent|agree|accept|terms|privacy|einwillig|datenschutz|zustimm/i;
  const MARKETING_RE = /newsletter|marketing|handlow|ofert|promocj|informacj\w+ handlow|commercial|promotional|offers|werbung/i;
  const TERMS_RE = /regulamin|terms|warunk|agb/i;

  function textOf(el) {
    return str(el && (el.innerText !== undefined ? el.innerText : el.textContent), 400);
  }

  function labelOf(input) {
    const parts = [];
    try {
      if (input.labels) for (const l of input.labels) parts.push(textOf(l));
    } catch {
      /* brak labels */
    }
    const id = input.getAttribute('aria-labelledby');
    if (id) for (const x of id.split(/\s+/)) parts.push(textOf(document.getElementById(x)));
    parts.push(str(input.getAttribute('aria-label'), 200), str(input.getAttribute('placeholder'), 200));
    if (!parts.join('').trim()) {
      const wrap = input.closest('label, .form-group, .field, p, div');
      if (wrap) parts.push(textOf(wrap));
    }
    return str(parts.filter(Boolean).join(' '), 400);
  }

  function fieldKind(input, label) {
    const type = (input.getAttribute('type') || input.tagName).toLowerCase();
    const ac = String(input.getAttribute('autocomplete') || '').toLowerCase().split(/\s+/).pop();
    if (type === 'file') return 'file';
    if (type === 'password') return 'password';
    if (type === 'email') return 'email';
    if (type === 'tel') return 'phone';
    if (input.tagName === 'TEXTAREA') return 'message';
    const hay = `${input.getAttribute('name') || ''} ${input.id || ''} ${label}`;
    for (const [kind, re, acs] of FIELD_KINDS) {
      if (acs.includes(ac)) return kind;
      if (re && re.test(hay)) return kind;
    }
    return null;
  }

  function nearbyLinks(scope) {
    const out = [];
    if (!scope) return out;
    for (const a of scope.querySelectorAll('a[href]')) {
      const text = textOf(a);
      const href = abs(a.getAttribute('href'));
      for (const [kind, reText, reHref] of DOC_KINDS) {
        if (kind === 'contact') continue;
        if (reText.test(text) || reHref.test(href)) {
          if (!out.includes(kind)) out.push(kind);
          break;
        }
      }
      if (out.length >= 3) break;
    }
    return out;
  }

  function forms() {
    const out = [];
    const pageHttps = location.protocol === 'https:';
    for (const f of [...document.querySelectorAll('form')].slice(0, MAX_FORMS)) {
      const fields = [];
      const checkboxes = [];
      for (const input of [...f.querySelectorAll('input, textarea, select')].slice(0, MAX_FIELDS)) {
        const type = (input.getAttribute('type') || input.tagName).toLowerCase();
        if (['hidden', 'submit', 'button', 'reset', 'image'].includes(type)) continue;
        const label = labelOf(input);
        if (type === 'checkbox') {
          if (!CONSENT_RE.test(label)) continue;
          checkboxes.push({ checked: !!input.defaultChecked || input.hasAttribute('checked'), required: !!input.required, marketing: MARKETING_RE.test(label), terms: TERMS_RE.test(label), label: str(label, 160) });
          continue;
        }
        const kind = fieldKind(input, label);
        if (!kind) continue;
        fields.push({ kind, autocomplete: str(input.getAttribute('autocomplete'), 60), required: !!input.required });
      }
      if (!fields.length && !checkboxes.length) continue;
      const action = f.getAttribute('action') ? abs(f.getAttribute('action')) : location.href.slice(0, MAX_URL);
      const scope = f.closest('section, article, aside, main, footer, [role="dialog"]') || f.parentElement;
      const text = str(f.textContent, 4000) + ' ' + str(scope && scope !== f ? scope.textContent : '', 4000);
      const recaptcha = !!(f.querySelector('.g-recaptcha, [data-sitekey], iframe[src*="recaptcha"], iframe[src*="hcaptcha"], .h-captcha, .cf-turnstile'));
      const own = nearbyLinks(f);
      out.push({
        id: IonSEO.PageScan ? IonSEO.PageScan.ref(f) : null,
        action,
        method: String(f.getAttribute('method') || 'get').toLowerCase().slice(0, 10),
        insecure: /^http:/i.test(action) || (!pageHttps && location.protocol === 'http:'),
        fields,
        checkboxes,
        policyLinks: own.concat(scope && scope !== f ? nearbyLinks(scope).filter((k) => !own.includes(k)) : []),
        adminInfo: ADMIN_RE.test(text),
        newsletter: MARKETING_RE.test(text) && fields.some((x) => x.kind === 'email') && fields.length <= 3,
        recaptcha,
      });
    }
    return out;
  }

  function where(a) {
    const c = a.closest('footer, header, nav, main, aside, [role="contentinfo"], [role="banner"], [role="navigation"]');
    if (!c) return 'body';
    const tag = c.tagName.toLowerCase();
    const role = c.getAttribute('role');
    return role === 'contentinfo' ? 'footer' : role === 'banner' ? 'header' : role === 'navigation' ? 'nav' : tag;
  }

  function documents() {
    const out = { privacy: [], cookies: [], terms: [], contact: [] };
    const links = [...document.querySelectorAll('a[href]')].slice(0, MAX_LINKS);
    for (const a of links) {
      const text = textOf(a).slice(0, 120);
      const raw = a.getAttribute('href') || '';
      if (/^(javascript:|mailto:|tel:|#)/i.test(raw)) continue;
      const href = abs(raw);
      if (!/^https?:/i.test(href)) continue;
      for (const [kind, reText, reHref] of DOC_KINDS) {
        if (!(reText.test(text) || reHref.test(new URL(href).pathname))) continue;
        if (out[kind].length < 10 && !out[kind].some((x) => x.href === href)) out[kind].push({ href, text, where: where(a), sameOrigin: new URL(href).origin === location.origin, hreflang: str(a.getAttribute('hreflang'), 20) });
        break;
      }
    }
    const footer = document.querySelector('footer, [role="contentinfo"]');
    const ftext = str(footer ? footer.textContent : '', 20000);
    const btext = str(document.body ? document.body.textContent : '', 200000);
    const company = COMPANY.filter(([, re]) => re.test(ftext) || re.test(btext)).map(([k]) => k);
    const emails = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(ftext) || !!document.querySelector('a[href^="mailto:"]');
    const phones = !!document.querySelector('a[href^="tel:"]') || /(\+48[\s-]?)?\d{3}[\s-]\d{3}[\s-]\d{3}/.test(ftext);
    return { links: out, company, contactEmail: emails, contactPhone: phones, dpo: DPO_RE.test(btext), admin: ADMIN_RE.test(btext) };
  }

  function requests() {
    const list = typeof performance.getEntriesByType === 'function' ? performance.getEntriesByType('resource') : [];
    return list.slice(0, MAX_REQ).map((e) => ({ url: String(e.name || '').slice(0, MAX_URL), start: Math.round(Number(e.startTime) || 0), type: String(e.initiatorType || '').slice(0, 20) }));
  }

  /*
   * F-RES-06 (D-121): moment PIERWSZEJ interakcji użytkownika z kartą — wpis
   * Event Timing „first-input” (buforowany przez przeglądarkę od początku
   * wczytania, więc nie wymaga skryptu obecnego przed kliknięciem). Zgoda w
   * banerze wymaga interakcji, więc żądanie z startTime < firstInput.start na
   * pewno poprzedziło zgodę udzieloną w TYM wczytaniu strony. Przewijanie nie
   * jest interakcją w sensie Event Timing; kliknięcia w panelu wtyczki też nie.
   */
  function interaction() {
    const P = typeof performance !== 'undefined' ? performance : null;
    const get = (type) => {
      try {
        return P && typeof P.getEntriesByType === 'function' ? P.getEntriesByType(type) : [];
      } catch {
        return [];
      }
    };
    let supported = false;
    try {
      supported = typeof PerformanceObserver !== 'undefined' && Array.isArray(PerformanceObserver.supportedEntryTypes) && PerformanceObserver.supportedEntryTypes.includes('first-input');
    } catch {
      supported = false;
    }
    const fi = get('first-input')[0];
    const nav = get('navigation')[0];
    const resources = get('resource').length;
    return {
      supported,
      firstInput: fi ? { start: Math.round(Number(fi.startTime) || 0), type: String(fi.name || '').slice(0, 20) } : null,
      navType: nav ? String(nav.type || '').slice(0, 20) : '',
      resources,
      // Domyślny bufor Resource Timing to 250 wpisów; strona mogła go zmienić.
      bufferFull: resources >= 250,
      now: Math.round(P && typeof P.now === 'function' ? P.now() : 0),
      // v1.3.0 (F-GDPR-03): inne timeOrigin = strona przeładowała się po decyzji w banerze.
      timeOrigin: P && typeof P.timeOrigin === 'number' ? Math.round(P.timeOrigin) : null,
    };
  }

  // Elementy wczytujące zasoby po http na stronie https (mixed content) — adresy z DOM.
  function mixed() {
    if (location.protocol !== 'https:') return [];
    const out = [];
    const sel = 'img[src^="http:" i], script[src^="http:" i], iframe[src^="http:" i], link[href^="http:" i][rel~="stylesheet" i], video[src^="http:" i], audio[src^="http:" i], source[src^="http:" i], form[action^="http:" i], embed[src^="http:" i], object[data^="http:" i]';
    for (const el of document.querySelectorAll(sel)) {
      const u = el.getAttribute('src') || el.getAttribute('href') || el.getAttribute('action') || el.getAttribute('data');
      out.push({ tag: el.tagName.toLowerCase(), url: abs(u) });
      if (out.length >= 100) break;
    }
    return out;
  }

  // Piksele: <img> ≤ 2×2 px z innej domeny oraz <img> w <noscript> (tekst — bez parsowania HTML strony).
  function pixels() {
    const out = [];
    for (const img of document.querySelectorAll('img[src]')) {
      const w = Number(img.getAttribute('width')) || img.naturalWidth || 0;
      const h = Number(img.getAttribute('height')) || img.naturalHeight || 0;
      const src = abs(img.getAttribute('src'));
      if (w > 0 && h > 0 && w <= 2 && h <= 2 && /^https?:/i.test(src) && new URL(src).origin !== location.origin) out.push(src);
      if (out.length >= 50) break;
    }
    for (const ns of document.querySelectorAll('noscript')) {
      for (const m of String(ns.textContent || '').slice(0, 20000).matchAll(/<img[^>]+src=["']([^"']+)["']/gi)) {
        const src = abs(m[1].replace(/&amp;/g, '&'));
        if (/^https?:/i.test(src) && out.length < 80) out.push(src);
      }
    }
    return out;
  }

  // ---------- v1.3.0 (F-GDPR-04): wygląd banera — pomiar, BEZ klikania ----------
  const CLOSE_RE = /^(×|✕|✖|x|zamknij|close|schließen|dismiss)$/i;
  const CLOSE_LABEL = /zamknij|close|schließen|dismiss/i;
  // „Korzystając ze strony, zgadzasz się…” (zgoda dorozumiana), PL/EN/DE.
  const IMPLIED_RE = /(korzystaj[aą]c|kontynuuj[aą]c|pozostaj[aą]c|przegl[aą]daj[aą]c|dalsze korzystanie)[^.]{0,120}(zgadzasz|akceptujesz|wyra[żz]asz zgod|zgod[ęe] na|oznacza zgod)|by (continuing|using|browsing)[^.]{0,80}(you (agree|accept|consent)|consent)|continued use of (this|our|the) (site|website)|(durch die weitere nutzung|wenn sie (die|diese) (seite|website) weiter)/i;
  const NECESSARY_RE = /niezb[eę]dn|konieczn|wymagan|necessary|essential|strictly|notwendig|erforderlich|techniczn|technical/i;
  const LEARN_RE = /więcej|learn more|mehr|szczeg|details|informacj|info\b|regulamin|terms/i;
  const POLICY_RE = /polityk|prywatno|privacy|cookie policy|datenschutz|ciastecz|cookies?/i;
  const REOPEN_SEL = '#CookiebotWidget, .cky-btn-revisit-wrapper, .cky-btn-revisit, #usercentrics-button, #ot-sdk-btn-floating, .ot-floating-button, #ot-sdk-btn, .ot-sdk-show-settings, #cmplz-manage-consent, .cmplz-manage-consent, .iubenda-tp-btn, #BorlabsCookieWidget, .cmpboxrecall, [data-cc="show-preferencesModal"], a[href*="Cookiebot.renew"], [onclick*="Cookiebot.renew"], [data-consent-reopen]';
  const REOPEN_TEXT = /ustawieni\w*\s+(plik[oó]w\s+)?(cookies?|ciasteczek|prywatno\w*)|zmie[nń]\w*\s+(ustawieni\w*\s+)?(zg[oó]d\w*|cookies?|ciasteczek)|zarz[aą]dzaj\w*\s+(zgod\w*|cookies?|ciasteczk\w*|plikami)|preferencj\w*\s+(cookies?|plik[oó]w|prywatno\w*)|cookie (settings|preferences)|manage (cookies|consent|preferences)|privacy (settings|preferences)|change (cookie |consent )?(settings|preferences)|cookie-?einstellungen|einwilligung (ändern|widerrufen)/i;

  const num = (v) => Math.round(parseFloat(v) || 0);
  const alpha = (c) => {
    const m = /rgba?\(([^)]+)\)/i.exec(String(c || ''));
    if (!m) return String(c || '') === 'transparent' ? 0 : 1;
    const p = m[1].split(/[\s,/]+/).filter(Boolean);
    return p.length >= 4 ? parseFloat(p[3]) : 1;
  };
  // Tło za elementem: pierwszy przodek z nieprzezroczystym tłem (także przez host shadow root).
  function effectiveBg(el) {
    let n = el;
    for (let i = 0; n && i < 20; i++) {
      try {
        const bg = getComputedStyle(n).backgroundColor;
        if (alpha(bg) > 0.05) return bg;
      } catch {
        return '';
      }
      n = n.parentElement || (n.getRootNode && n.getRootNode() !== document && n.getRootNode().host) || null;
    }
    return 'rgb(255, 255, 255)';
  }

  function measureButton(b, kind) {
    const text = String(b.value || b.textContent || b.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    let r = { width: 0, height: 0 };
    let cs = null;
    try {
      r = b.getBoundingClientRect();
      cs = getComputedStyle(b);
    } catch {
      /* element odłączony */
    }
    const own = cs ? cs.backgroundColor : '';
    return {
      kind,
      text,
      tag: b.tagName.toLowerCase(),
      w: Math.round(r.width),
      h: Math.round(r.height),
      fontSize: cs ? num(cs.fontSize) : 0,
      fontWeight: cs ? num(cs.fontWeight) : 0,
      color: cs ? String(cs.color).slice(0, 40) : '',
      bg: String(effectiveBg(b)).slice(0, 40),
      filled: alpha(own) > 0.05,
      border: !!(cs && num(cs.borderTopWidth) > 0 && alpha(cs.borderTopColor) > 0.05 && cs.borderTopStyle !== 'none'),
      underline: !!(cs && /underline/.test(String(cs.textDecorationLine || cs.textDecoration || ''))),
      visible: IonSEO.Cmp ? IonSEO.Cmp.visibleEl(b) : true,
    };
  }

  function bannerInfo(hit) {
    const C = IonSEO.Cmp;
    if (!hit || !C) return { found: false };
    const root = hit.el;
    const scopes = [root];
    if (root.shadowRoot) scopes.push(root.shadowRoot);
    const buttons = [];
    const unclassified = [];
    const toggles = [];
    let close = false;
    let policyLink = false;
    let text = '';
    for (const scope of scopes) {
      text += ' ' + String(scope.textContent || '').slice(0, 6000);
      let list = [];
      try {
        list = [...scope.querySelectorAll('button, a[role="button"], [role="button"], input[type="button"], input[type="submit"], a[href="#"], a[href^="javascript:"]')].slice(0, 40);
      } catch {
        list = [];
      }
      for (const b of list) {
        const t = String(b.value || b.textContent || b.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
        if (CLOSE_RE.test(t) || (t.length <= 2 && CLOSE_LABEL.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''))) {
          close = true;
          continue;
        }
        let kind = null;
        if (C.BTN.reject.test(t)) kind = 'reject';
        else if (C.BTN.accept.test(t)) kind = 'accept';
        else if (C.BTN.settings.test(t)) kind = 'settings';
        if (kind && buttons.length < 12) buttons.push(measureButton(b, kind));
        // WL-03: przycisk, którego etykiety nie rozpoznano (ani akceptacja, ani odmowa, ustawienia, zamknięcie, polityka) —
        // ocena „brak odrzucenia” schodzi wtedy do wskazówki „sprawdź ręcznie”.
        else if (!kind && t && t.length <= 60 && !POLICY_RE.test(t) && !LEARN_RE.test(t) && unclassified.length < 6) unclassified.push(t);
      }
      try {
        for (const x of [...scope.querySelectorAll('input[type="checkbox"], [role="switch"], [role="checkbox"]')].slice(0, 30)) {
          const label = labelOf(x).slice(0, 80) || str(x.getAttribute('name'), 60);
          const checked = x.tagName === 'INPUT' ? !!x.checked : x.getAttribute('aria-checked') === 'true';
          const disabled = !!x.disabled || x.getAttribute('aria-disabled') === 'true';
          toggles.push({ label, checked, disabled, necessary: disabled || NECESSARY_RE.test(label) });
        }
        for (const a of [...scope.querySelectorAll('a[href]')].slice(0, 40)) {
          const href = String(a.getAttribute('href') || '');
          if (/^(#|javascript:)/i.test(href)) continue;
          if (POLICY_RE.test(textOf(a)) || /privacy|prywat|cookie|ciastecz|datenschutz|rodo/i.test(href)) policyLink = true;
        }
      } catch {
        /* pomijamy */
      }
    }
    // Pokrycie ekranu i nakładka (elementFromPoint w 5 punktach), blokada przewijania.
    let coverage = null;
    let overlay = false;
    let scrollLock = false;
    try {
      const vw = window.innerWidth || document.documentElement.clientWidth || 0;
      const vh = window.innerHeight || document.documentElement.clientHeight || 0;
      const r = root.getBoundingClientRect();
      if (vw && vh && r.width && r.height) {
        const w = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
        const h = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
        coverage = Math.round(((w * h) / (vw * vh)) * 100) / 100;
      }
      if (vw && vh && typeof document.elementFromPoint === 'function') {
        const pts = [[8, 8], [vw - 8, 8], [8, vh - 8], [vw - 8, vh - 8], [vw / 2, vh / 2]];
        let blocked = 0;
        for (const [x, y] of pts) {
          let n = document.elementFromPoint(x, y);
          let hitFixed = false;
          for (let i = 0; n && i < 25; i++) {
            if (n === root || (root.contains && root.contains(n))) {
              hitFixed = true;
              break;
            }
            const cs = getComputedStyle(n);
            if (cs.position === 'fixed') {
              const rr = n.getBoundingClientRect();
              if (rr.width * rr.height >= 0.9 * vw * vh) hitFixed = true;
              break;
            }
            n = n.parentElement;
          }
          if (hitFixed) blocked++;
        }
        overlay = blocked >= 4;
      }
      const ov = (el) => {
        if (!el) return false;
        const cs = getComputedStyle(el);
        return cs.overflow === 'hidden' || cs.overflowY === 'hidden';
      };
      scrollLock = ov(document.documentElement) || ov(document.body);
    } catch {
      /* brak geometrii */
    }
    return {
      found: true,
      vendor: hit.vendor || '',
      visible: !!hit.visible,
      shadow: !!hit.shadow,
      id: IonSEO.PageScan ? IonSEO.PageScan.ref(root) : null,
      buttons,
      unclassified,
      toggles,
      close,
      policyLink,
      implied: IMPLIED_RE.test(text.replace(/\s+/g, ' ')),
      coverage,
      overlay,
      scrollLock,
    };
  }

  // Stały sposób zmiany decyzji: widżet znanego CMP albo link „Ustawienia cookies” (np. w stopce).
  function reopenInfo(bannerEl) {
    try {
      for (const el of document.querySelectorAll(REOPEN_SEL)) {
        if (bannerEl && bannerEl.contains(el)) continue;
        return { found: true, how: 'widget', text: str(el.textContent || el.getAttribute('aria-label') || el.id || '', 60), id: IonSEO.PageScan ? IonSEO.PageScan.ref(el) : null };
      }
      for (const a of [...document.querySelectorAll('a, button, [role="button"]')].slice(0, MAX_LINKS)) {
        if (bannerEl && bannerEl.contains(a)) continue;
        const t = textOf(a).slice(0, 80);
        if (REOPEN_TEXT.test(t)) return { found: true, how: 'link', text: t, id: IonSEO.PageScan ? IonSEO.PageScan.ref(a) : null };
      }
    } catch {
      /* pomijamy */
    }
    return { found: false };
  }

  // Nazwy kluczy Web Storage (bez wartości) — F-GDPR-02 „wpisy storage przed zgodą”.
  function storageNames() {
    const out = { local: null, session: null, names: [], decisionKeys: [] };
    for (const [k, getter] of [['local', () => window.localStorage], ['session', () => window.sessionStorage]]) {
      try {
        const s = getter();
        out[k] = s.length;
        for (let i = 0; i < s.length; i++) {
          const name = str(s.key(i), 80);
          if (out.names.length < 100) out.names.push(name);
          // WL-04: nazwy kluczy decyzji CMP (np. uc_user_interaction) niezależnie od limitu listy; wartości nigdy.
          if (IonSEO.Cmp && IonSEO.Cmp.DECISION_STORAGE.test(name) && out.decisionKeys.length < 10 && !out.decisionKeys.includes(name)) out.decisionKeys.push(name);
        }
      } catch {
        /* brak dostępu (np. zablokowane) */
      }
    }
    return out;
  }

  function scan() {
    const C = IonSEO.Cmp;
    const dom = C ? C.domSignals(document) : [];
    const hit = dom.find((d) => d.vendor && d.visible) || dom.find((d) => !d.vendor && d.visible) || dom.find((d) => d.vendor) || dom[0];
    const buttons = C && hit ? C.buttonsIn(hit.el) : null;
    const scripts = [...document.querySelectorAll('script[src]')].slice(0, MAX_LIST).map((s) => abs(s.getAttribute('src'))).filter(Boolean);
    const iframes = [...document.querySelectorAll('iframe[src]')].slice(0, 200).map((f) => abs(f.getAttribute('src'))).filter(Boolean);
    // Arkusze i czcionki z innych domen (np. Google Fonts) — także gdy nie ma ich w Resource Timing.
    const styles = [...document.querySelectorAll('link[href][rel~="stylesheet" i], link[href][rel~="preload" i][as="font" i], link[href][rel~="preload" i][as="style" i]')].slice(0, 200).map((l) => abs(l.getAttribute('href'))).filter(Boolean);
    const cookieNames = String(document.cookie || '')
      .split(';')
      .map((p) => p.split('=')[0].trim())
      .filter(Boolean)
      .slice(0, 300);
    const meta = document.querySelector('meta[name="referrer" i]');
    return {
      ok: true,
      url: location.href.slice(0, MAX_URL),
      lang: str(document.documentElement.getAttribute('lang'), 20),
      title: str(document.title, 300),
      https: location.protocol === 'https:',
      cmp: { dom: dom.map((d) => ({ vendor: d.vendor, selector: d.selector, visible: d.visible, shadow: d.shadow, id: IonSEO.PageScan ? IonSEO.PageScan.ref(d.el) : null })), buttons, scripts, iframes, styles, cookies: cookieNames },
      requests: requests(),
      interaction: interaction(),
      pixels: pixels(),
      forms: forms(),
      documents: documents(),
      metaReferrer: meta ? str(meta.getAttribute('content'), 60) : '',
      mixed: mixed(),
      banner: bannerInfo(hit),
      reopen: reopenInfo(hit ? hit.el : null),
      storage: storageNames(),
      at: Date.now(),
    };
  }

  IonSEO.PrivacyScan = { scan, fieldKind, interaction, bannerInfo, reopenInfo, storageNames, DOC_KINDS };

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const M = IonSEO.MSG;
    if (!message || !M || message.type !== M.PRIVACY_SCAN) return false;
    try {
      sendResponse(scan());
    } catch (e) {
      sendResponse({ ok: false, error: String((e && e.message) || e).slice(0, 200) });
    }
    return false;
  });
})(typeof window !== 'undefined' ? window : self);
