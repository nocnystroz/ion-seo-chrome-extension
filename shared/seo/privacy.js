/*
 * Ion SEO — moduł „Prywatność / RODO”, część 1 (v1.2.0) jako czysta logika:
 *  F-GDPR-01 wykrywanie CMP / IAB TCF / Google Consent Mode (shared/seo/cmp.js),
 *  F-GDPR-05 trackery i piksele (lokalna baza shared/seo/trackers.js z datą ważności),
 *  F-GDPR-06 transfery poza EOG (heurystyka: kraj siedziby grupy operatora),
 *  F-GDPR-07 formularze (pola danych osobowych, zgody, polityka, HTTP, captcha),
 *  F-GDPR-08 dokumenty i dane administratora (linki; treść polityki tylko po
 *            kliknięciu i tylko z tej samej domeny — analyzePolicy),
 *  F-GDPR-09 higiena techniczna (HTTPS/HSTS, mixed content, Referrer-Policy,
 *            Permissions-Policy, COOP, ciasteczka, dane osobowe w adresach).
 *
 * TO NIE JEST PORADA PRAWNA. Każdy wpis ma poziom:
 *   fact = fakt techniczny (zaobserwowane w przeglądarce),
 *   risk = ryzyko (zachowanie, które zwykle wymaga zgody / bywa kwestionowane),
 *   hint = wskazówka (dobra praktyka, do sprawdzenia).
 * Raport NIE orzeka o naruszeniu („wykryto zachowanie, które zwykle wymaga
 * zgody”). Reguły i odwołania prawne mają status LEGAL_REVIEW = 'pending' —
 * wymagają weryfikacji prawnej przez właściciela (docs/05 §4).
 *  F-RES-06 zasoby przed zgodą (D-121): żądania do usług zewnętrznych wysłane
 *            PRZED pierwszą interakcją z kartą (Event Timing „first-input”) —
 *            beforeConsent(); bez klikania w baner, bez sieci.
 * v1.3.0: F-GDPR-04 ocena banera (obszar „banner”, shared/seo/banner.js);
 * test „przed zgodą” / „po odrzuceniu” / „po akceptacji” (F-GDPR-02/03) —
 * shared/seo/consentTest.js; raport i migawki (F-GDPR-10) — privacyReport.js.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const RULES_VERSION = 2;
  const RULES_DATE = '2026-12-21';
  const LEGAL_REVIEW = 'pending';
  const AREAS = ['cmp', 'banner', 'trackers', 'transfers', 'forms', 'documents', 'hygiene'];
  const LEVELS = ['risk', 'hint', 'fact'];

  // Odwołania (nazwy i daty; adresy tylko EUR-Lex). Stan wiedzy na RULES_DATE — DO WERYFIKACJI PRAWNEJ.
  const REFS = {
    gdpr: { labelKey: 'refGdpr', url: 'https://eur-lex.europa.eu/eli/reg/2016/679/oj' },
    eprivacy: { labelKey: 'refEprivacy', url: 'https://eur-lex.europa.eu/eli/dir/2002/58/oj' },
    pke: { labelKey: 'refPke' },
    edpbConsent: { labelKey: 'refEdpbConsent' },
    edpb53: { labelKey: 'refEdpb53' },
    planet49: { labelKey: 'refPlanet49' },
    schrems2: { labelKey: 'refSchrems2' },
    dpf: { labelKey: 'refDpf' },
    fonts: { labelKey: 'refFonts' },
    // v1.3.0 (F-GDPR-04): banery i projektowanie zwodnicze.
    edpbBanner: { labelKey: 'refEdpbBanner' },
    edpbDeceptive: { labelKey: 'refEdpbDeceptive' },
  };
  const RULE_REFS = {
    'cmp-none': ['eprivacy', 'pke', 'edpb53'],
    'cmp-default-granted': ['eprivacy', 'edpbConsent'],
    'trk-no-cmp': ['eprivacy', 'pke', 'edpb53'],
    'trk-timing': ['eprivacy', 'edpbConsent'],
    'trk-before-consent': ['eprivacy', 'pke', 'edpbConsent'],
    'trk-fingerprint': ['eprivacy', 'edpb53'],
    'trk-fonts': ['gdpr', 'fonts'],
    'trf-third': ['gdpr', 'schrems2'],
    'trf-dpf': ['gdpr', 'dpf'],
    'frm-prechecked': ['planet49', 'edpbConsent'],
    'frm-bundled': ['gdpr', 'edpbConsent'],
    'frm-http': ['gdpr'],
    'frm-no-admin': ['gdpr'],
    'frm-no-policy': ['gdpr'],
    'doc-privacy-missing': ['gdpr'],
    'pol-missing': ['gdpr'],
    'hyg-pii-third': ['gdpr'],
    'hyg-pii-page': ['gdpr'],
  };

  // Parametry adresu, których wartości zwykle są danymi osobowymi.
  const PII_PARAM = /^(e-?mail|mail|email_?address|user_?email|phone|tel|telefon|mobile|msisdn|first_?name|last_?name|full_?name|name|imie|nazwisko|surname|address|adres|street|zip|postal_?code|pesel|nip|dob|birth_?date|birthday)$/i;
  // WK-06 (v1.6.1): jedna liniowa funkcja e-mail z shared/seo/netRecords.js (wcześniej kwadratowe wyrażenie na długich adresach).
  const hasEmail = (s) => IonSEO.NetRecords.hasEmail(s);
  const GOOGLE_TAGS = /(^|\.)(google-analytics\.com|analytics\.google\.com|googletagmanager\.com|doubleclick\.net|googleadservices\.com|googlesyndication\.com)$/i;

  // Ciasteczka zapisywane przez CMP dopiero PO decyzji użytkownika (nazwy, bez wartości).
  // Ich obecność bez trybu czystego = zgoda mogła zostać zapisana przy wcześniejszej wizycie.
  const DECISION_COOKIES = [/^CookieConsent$/, /^OptanonAlertBoxClosed$/, /^uc_user_interaction$/, /^uc_settings$/, /^cookieyes-consent$/, /^cmplz_banner-status$/, /^cmplz_(marketing|statistics|preferences)$/, /^_iub_cs-/, /^didomi_token$/, /^klaro$/, /^borlabs-cookie$/, /^__cmpconsent/, /^euconsent(-v2)?$/, /^cookie_?consent(_status)?$/i, /^cookies?_accepted$/i, /^cookie_notice_accepted$/, /^FCCDCF$/, /^FCNEC$/, /^cookielawinfo-checkbox-/, /^moove_gdpr_popup$/, /^cc_cookie$/, /^axeptio_cookies$/, /^tarteaucitron$/];

  const hostOf = (u) => {
    try {
      return new URL(u).hostname.toLowerCase();
    } catch {
      return '';
    }
  };
  const uniq = (a) => [...new Set(a)];

  /*
   * PII w adresie: nazwy parametrów (bez wartości) i e-mail w ścieżce/wartości.
   * Zwraca {params:[nazwy], email:boolean} albo null.
   */
  function piiInUrl(url) {
    let u;
    try {
      u = new URL(url);
    } catch {
      return null;
    }
    const params = [];
    let email = false;
    for (const [k, v] of u.searchParams) {
      if (PII_PARAM.test(k) && v) params.push(k);
      if (hasEmail(v)) email = true;
    }
    if (hasEmail(decodeSafe(u.pathname))) email = true;
    return params.length || email ? { params: uniq(params).slice(0, 10), email } : null;
  }
  function decodeSafe(s) {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  }

  /*
   * F-RES-06 (D-121) beforeConsent({scan, trackers, cmp, fresh}) → {
   *   status: 'unsupported' | 'no-cmp' | 'stored' | 'fresh' | 'no-interaction' | 'interaction',
   *   cutoff: ms od początku wczytania (pierwsza interakcja) albo null = „do chwili odczytu”,
   *   inputType, confidence: 'high'|'medium'|'low', decisionCookies:[nazwy],
   *   rows:[wiersze Trackers z first < cutoff], needConsent:[…consent==='usually'],
   *   requests:{total, hosts} (żądania do domen zewnętrznych przed cutoff), bufferFull }
   * Zasada zachowawcza: liczymy tylko żądania sprzed PIERWSZEJ interakcji z
   * kartą (każda zgoda w banerze wymaga interakcji). Gdy CMP zapisał już decyzję
   * (ciasteczko decyzji) i nie było trybu czystego, nie wiadomo, czy zgoda nie
   * pochodzi z wcześniejszej wizyty — status 'stored', bez wpisu „ryzyko”.
   */
  function beforeConsent(input) {
    input = input || {};
    const scan = input.scan || {};
    const it = scan.interaction || null;
    const trk = input.trackers || { rows: [] };
    const cmp = input.cmp || { vendors: [] };
    const pageHost = hostOf(scan.url || '');
    const cookies = (scan.cmp && scan.cmp.cookies) || [];
    // WL-04 (b): także NAZWY kluczy Web Storage z decyzją CMP (np. uc_user_interaction) — bez wartości.
    const st = scan.storage || {};
    const storageKeys = uniq([].concat(st.decisionKeys || [], (st.names || []).filter((n) => IonSEO.Cmp && IonSEO.Cmp.DECISION_STORAGE.test(n))));
    const decisionCookies = uniq(cookies.filter((c) => DECISION_COOKIES.some((re) => re.test(c))).concat(storageKeys)).slice(0, 10);
    const base = { status: 'unsupported', cutoff: null, inputType: '', confidence: 'low', decisionCookies, rows: [], needConsent: [], requests: { total: 0, hosts: 0 }, bufferFull: !!(it && it.bufferFull), fresh: !!input.fresh, navType: it ? it.navType : '' };
    if (!it || !it.supported) return base;
    const cutoff = it.firstInput ? it.firstInput.start : null;
    const before = (start) => typeof start === 'number' && (cutoff === null || start < cutoff);
    const rows = (trk.rows || []).filter((r) => before(r.first));
    const hosts = new Set();
    let total = 0;
    for (const r of scan.requests || []) {
      const h = hostOf(r.url);
      if (!h || !before(r.start)) continue;
      if (IonSEO.ThirdParty ? IonSEO.ThirdParty.isFirstParty(h, pageHost) : h === pageHost) continue;
      total++;
      hosts.add(h);
    }
    const out = Object.assign(base, { cutoff, inputType: it.firstInput ? it.firstInput.type : '', rows, needConsent: rows.filter((r) => r.consent === 'usually'), requests: { total, hosts: hosts.size } });
    const hasCmp = !!((cmp.vendors && cmp.vendors.length) || cmp.custom);
    const bannerVisible = !!(cmp.banner && cmp.banner.visible);
    if (!hasCmp) out.status = 'no-cmp';
    else if (input.fresh) out.status = 'fresh';
    else if (decisionCookies.length) out.status = 'stored';
    // WL-04 (c): baner wykryty, ale niewidoczny, i nie ma trybu czystego — zgoda mogła zostać udzielona wcześniej (wskazówka, nie ryzyko).
    else if (cmp.banner && !cmp.banner.visible) out.status = 'stored';
    else out.status = cutoff === null ? 'no-interaction' : 'interaction';
    out.confidence = out.status === 'fresh' || (out.status === 'no-interaction' && bannerVisible) ? 'high' : out.status === 'stored' ? 'low' : 'medium';
    return out;
  }

  const header = (h, name) => {
    if (!h) return null;
    for (const k of Object.keys(h)) if (k.toLowerCase() === name) return String(h[k]);
    return null;
  };

  /*
   * analyze({scan, probe, headers, cookies, now}) → {
   *   items:[{id, area, level, msgKey, params, evidence?, elementIds?, refs?,
 *           tok?:[indeksy params do przetłumaczenia], tokList?:[indeksy list „a, b”]}],
   *   byArea:{[area]: items}, counts:{fact, risk, hint}, cmp, trackers,
   *   forms, documents, rulesVersion, rulesDate, legalReview }
   *  scan    — wynik content/privacyScan.js,
   *  probe   — wynik sondy MAIN (IonSEO.Cmp.mainProbe) albo null,
   *  headers — nagłówki odpowiedzi dokumentu (zakładka HTTP) albo null,
   *  cookies — wynik IonSEO.Cookies.analyze (zakładka Ciasteczka) albo null.
   */
  function analyze(input) {
    input = input || {};
    const scan = input.scan || {};
    const items = [];
    const add = (area, level, id, msgKey, params, extra) => items.push(Object.assign({ id, area, level, msgKey, params: params || [], refs: RULE_REFS[id] || [] }, extra || {}));
    const C = IonSEO.Cmp;
    const T = IonSEO.Trackers;
    const pageUrl = scan.url || '';
    const pageHost = hostOf(pageUrl);
    const cmpIn = scan.cmp || {};

    // ── F-GDPR-05 trackery (potrzebne też w ocenie CMP) ──
    const requests = (scan.requests || []).map((r) => ({ url: r.url, start: r.start, type: r.type }));
    const trk = T.analyze({ pageUrl, requests, scripts: cmpIn.scripts, iframes: cmpIn.iframes, styles: cmpIn.styles, pixels: scan.pixels }, input.now);
    const needConsent = trk.rows.filter((r) => r.consent === 'usually');

    // ── F-GDPR-01 CMP / TCF / Consent Mode ──
    const cmp = C.detect({ dom: cmpIn.dom, scripts: cmpIn.scripts, iframes: cmpIn.iframes, cookies: cmpIn.cookies, probe: input.probe || null, buttons: cmpIn.buttons });
    const gcs = C.consentSignals(requests.map((r) => r.url));
    const domIds = (cmpIn.dom || []).map((d) => d.id).filter(Boolean);
    if (cmp.vendors.length) {
      for (const v of cmp.vendors) add('cmp', 'fact', 'cmp-found', 'prvCmpFound', [v.name, v.confidence], { evidence: v.evidence.map((e) => `${e.kind}: ${e.value}`), elementIds: domIds, tok: [1] });
    } else if (cmp.custom) add('cmp', 'fact', 'cmp-custom', 'prvCmpCustom', [], { elementIds: domIds });
    else if (needConsent.length) add('cmp', 'risk', 'cmp-none', 'prvCmpNoneRisk', [needConsent.length]);
    else add('cmp', 'hint', 'cmp-none', 'prvCmpNone', []);
    if (cmp.banner && !cmp.banner.visible) add('cmp', 'fact', 'cmp-hidden', 'prvBannerHidden', []);
    if (cmp.banner && cmp.banner.buttons && cmp.banner.buttons.labels.length) add('cmp', 'fact', 'cmp-buttons', 'prvBannerButtons', [cmp.banner.buttons.labels.map((b) => b.text).join(' · ')]);
    if (cmp.tcf) add('cmp', 'fact', 'cmp-tcf', 'prvTcf', []);
    if (cmp.gpp) add('cmp', 'fact', 'cmp-gpp', 'prvGpp', []);
    const fmt = (p) => Object.entries(p).map(([k, v]) => `${k}=${v}`).join(', ');
    for (const d of cmp.consentMode.defaults.slice(0, 3)) {
      add('cmp', 'fact', 'cmp-default', 'prvConsentDefault', [fmt(d) || '—']);
      if ((d.ad_storage === 'granted' || d.analytics_storage === 'granted') && !d.region) add('cmp', 'risk', 'cmp-default-granted', 'prvConsentDefaultGranted', [fmt(d)]);
    }
    if (cmp.consentMode.updates.length) add('cmp', 'fact', 'cmp-update', 'prvConsentUpdate', [cmp.consentMode.updates.length, fmt(cmp.consentMode.updates[cmp.consentMode.updates.length - 1]) || '—']);
    for (const g of gcs.slice(0, 5)) add('cmp', 'fact', 'cmp-gcs', 'prvGcs', [g.host, g.gcs || '—', g.ad || '—', g.analytics || '—', g.gcd ? 'v2 (gcd)' : '—']);
    const googleTags = trk.rows.some((r) => GOOGLE_TAGS.test(r.host));
    if (googleTags && !cmp.consentMode.commands && !gcs.length && cmp.probed) add('cmp', 'hint', 'cmp-no-consent-mode', 'prvConsentModeMissing', []);
    if (!cmp.probed) add('cmp', 'hint', 'cmp-probe', 'prvProbeUnavailable', []);

    // ── F-GDPR-04 wygląd banera (v1.3.0, heurystyka z pomiaru w przeglądarce) ──
    const bn = IonSEO.Banner ? IonSEO.Banner.assess({ banner: scan.banner || null, reopen: scan.reopen || null, hasCmp: !!(cmp.vendors.length || cmp.custom), needConsent: needConsent.length }) : null;
    if (bn) for (const it of bn.items) items.push(it);

    // ── trackery i piksele ──
    const named = (r) => `${r.host}${r.operator ? ` (${r.operator})` : ''}`;
    const tracking = trk.rows.filter((r) => r.tracking);
    if (tracking.length) add('trackers', 'fact', 'trk-found', 'prvTrackersFound', [tracking.length, tracking.slice(0, 8).map(named).join(', ')]);
    else add('trackers', 'fact', 'trk-none', 'prvTrackersNone', []);
    for (const r of trk.rows) for (const px of r.pixels) add('trackers', 'fact', 'trk-pixel', 'prvPixel', [px, r.host]);
    // ── F-RES-06 zasoby przed zgodą (pierwsza interakcja z kartą) ──
    const bc = beforeConsent({ scan, trackers: trk, cmp, fresh: !!input.fresh });
    const now = bc.cutoff === null;
    if (needConsent.length) {
      if (!cmp.vendors.length && !cmp.custom) add('trackers', 'risk', 'trk-no-cmp', 'prvTrackersNoCmp', [needConsent.length, needConsent.slice(0, 6).map(named).join(', ')]);
      else if (bc.status === 'fresh' || bc.status === 'no-interaction' || bc.status === 'interaction') {
        if (bc.needConsent.length) add('trackers', 'risk', 'trk-before-consent', now ? 'prvBeforeConsentRiskNow' : 'prvBeforeConsentRisk', [bc.needConsent.length, bc.needConsent.slice(0, 6).map(named).join(', '), now ? '' : bc.cutoff, bc.confidence], { tok: [3], evidence: bc.needConsent.slice(0, 10).map((r) => `${r.host}: ${r.first} ms`) });
        else add('trackers', 'fact', 'trk-before-consent-none', now ? 'prvBeforeConsentNoneNow' : 'prvBeforeConsentNone', [now ? '' : bc.cutoff]);
      } else if (bc.status === 'stored') add('trackers', 'hint', 'trk-timing-stored', bc.decisionCookies.length ? 'prvBeforeConsentStored' : 'prvBeforeConsentHidden', [needConsent.length, bc.decisionCookies.join(', ')]);
      else add('trackers', 'hint', 'trk-timing', 'prvTrackersTiming', [needConsent.length]);
    }
    if (bc.bufferFull) add('trackers', 'hint', 'trk-buffer', 'prvResourceBuffer', [scan.interaction ? scan.interaction.resources : 0]);
    const fp = trk.rows.filter((r) => r.category === 'fingerprint');
    if (fp.length) add('trackers', 'risk', 'trk-fingerprint', 'prvFingerprintLib', [fp.map(named).join(', ')]);
    const yt = (cmpIn.iframes || []).filter((u) => /(^|\.)youtube\.com$/i.test(hostOf(u)) && /\/embed\//.test(u));
    if (yt.length) add('trackers', 'hint', 'trk-youtube', 'prvYoutubeNocookie', [yt.length]);
    const fonts = trk.rows.filter((r) => /(^|\.)fonts\.(googleapis|gstatic)\.com$/.test(r.host));
    if (fonts.length) add('trackers', 'hint', 'trk-fonts', 'prvGoogleFonts', [fonts.map((r) => r.host).join(', ')]);
    if (trk.counts.unknown) add('trackers', 'fact', 'trk-unknown', 'prvUnknownHosts', [trk.counts.unknown]);
    if (trk.expired) add('trackers', 'hint', 'trk-db-expired', 'prvDbExpired', [T.VALID_UNTIL]);

    // ── F-GDPR-06 transfery poza EOG (heurystyka) ──
    const third = trk.rows.filter((r) => r.jurisdiction === 'third');
    const dpf = trk.rows.filter((r) => r.jurisdiction === 'dpf');
    const adequacy = trk.rows.filter((r) => r.jurisdiction === 'adequacy');
    for (const r of third) add('transfers', 'risk', 'trf-third', 'prvTransferThird', [r.host, r.operator, r.country]);
    if (dpf.length) add('transfers', 'hint', 'trf-dpf', 'prvTransferDpf', [dpf.length, uniq(dpf.map((r) => r.operator)).join(', ')]);
    if (adequacy.length) add('transfers', 'fact', 'trf-adequacy', 'prvTransferAdequacy', [uniq(adequacy.map((r) => `${r.operator} (${r.country})`)).join(', ')]);
    if (!third.length && !dpf.length && !adequacy.length) add('transfers', 'fact', 'trf-none', 'prvTransferNone', []);

    // ── F-GDPR-07 formularze ──
    const forms = scan.forms || [];
    const pageHttps = /^https:/i.test(pageUrl);
    for (const [i, f] of forms.entries()) {
      const n = i + 1;
      const kinds = uniq(f.fields.map((x) => x.kind));
      const ids = f.id ? [f.id] : [];
      const personal = kinds.filter((k) => k !== 'password');
      if (personal.length) add('forms', 'fact', 'frm-personal', 'prvFormPersonal', [n, personal.join(', ')], { elementIds: ids, tokList: [1] });
      if (f.insecure && personal.length) add('forms', 'risk', 'frm-http', 'prvFormHttp', [n], { elementIds: ids });
      for (const c of f.checkboxes) {
        if (c.checked) add('forms', 'risk', 'frm-prechecked', 'prvFormPrechecked', [n, c.label], { elementIds: ids });
        if (c.marketing && c.terms) add('forms', 'risk', 'frm-bundled', 'prvFormBundled', [n, c.label], { elementIds: ids });
      }
      if (personal.length && !f.policyLinks.includes('privacy')) add('forms', 'hint', 'frm-no-policy', 'prvFormNoPolicy', [n], { elementIds: ids });
      if (personal.length && !f.adminInfo) add('forms', 'hint', 'frm-no-admin', 'prvFormNoAdmin', [n], { elementIds: ids });
      if (f.newsletter) add('forms', 'hint', 'frm-double-optin', 'prvFormDoubleOptIn', [n], { elementIds: ids });
      if (f.newsletter && !f.checkboxes.some((c) => c.marketing)) add('forms', 'hint', 'frm-no-marketing-consent', 'prvFormNoMarketingConsent', [n], { elementIds: ids });
      if (f.recaptcha) add('forms', 'fact', 'frm-captcha', 'prvFormCaptcha', [n], { elementIds: ids });
      const ah = hostOf(f.action);
      if (ah && pageHost && IonSEO.ThirdParty && !IonSEO.ThirdParty.isFirstParty(ah, pageHost)) add('forms', 'fact', 'frm-third', 'prvFormThirdParty', [n, ah], { elementIds: ids });
      const noAc = f.fields.filter((x) => ['email', 'phone', 'name', 'address'].includes(x.kind) && !x.autocomplete).length;
      if (noAc) add('forms', 'hint', 'frm-autocomplete', 'prvFormAutocomplete', [n, noAc], { elementIds: ids });
      if (kinds.includes('nationalId')) add('forms', 'hint', 'frm-national-id', 'prvFormNationalId', [n], { elementIds: ids });
      if (f.method === 'get' && personal.length) add('forms', 'risk', 'frm-get', 'prvFormGet', [n], { elementIds: ids });
    }
    if (!forms.length) add('forms', 'fact', 'frm-none', 'prvFormNone', []);

    // ── F-GDPR-08 dokumenty i dane administratora ──
    const docs = scan.documents || { links: {}, company: [] };
    const L = docs.links || {};
    const personalForms = forms.some((f) => f.fields.some((x) => x.kind !== 'password'));
    for (const kind of ['privacy', 'cookies', 'terms', 'contact']) {
      const list = L[kind] || [];
      if (list.length) {
        const best = list.find((x) => x.where === 'footer' || x.where === 'header' || x.where === 'nav') || list[0];
        add('documents', 'fact', `doc-${kind}`, 'prvDocFound', [kind, best.text || best.href, best.where], { evidence: list.slice(0, 3).map((x) => x.href), tok: [0, 2] });
        if (!list.some((x) => ['footer', 'header', 'nav'].includes(x.where))) add('documents', 'hint', 'doc-not-global', 'prvDocNotGlobal', [kind], { tok: [0] });
        if (kind === 'privacy' && !list.some((x) => x.sameOrigin)) add('documents', 'fact', 'doc-external', 'prvDocExternal', [hostOf(list[0].href)]);
      } else if (kind === 'privacy') add('documents', personalForms || tracking.length ? 'risk' : 'hint', 'doc-privacy-missing', 'prvDocPrivacyMissing', []);
      else if (kind === 'cookies') add('documents', 'hint', 'doc-cookies-missing', 'prvDocCookiesMissing', []);
      else if (kind === 'contact') add('documents', 'hint', 'doc-contact-missing', 'prvDocContactMissing', []);
    }
    if ((docs.company || []).length) add('documents', 'fact', 'doc-company', 'prvCompanyInfo', [docs.company.join(', ')], { tokList: [0] });
    else add('documents', 'hint', 'doc-company-missing', 'prvCompanyMissing', []);
    if (docs.contactEmail || docs.contactPhone) add('documents', 'fact', 'doc-contact-data', 'prvContactData', [[docs.contactEmail ? 'e-mail' : '', docs.contactPhone ? 'tel.' : ''].filter(Boolean).join(', ')]);
    add('documents', docs.dpo ? 'fact' : 'hint', 'doc-dpo', docs.dpo ? 'prvDpoMention' : 'prvDpoMissing', []);

    // ── F-GDPR-09 higiena techniczna ──
    const h = input.headers || null;
    if (pageHttps) add('hygiene', 'fact', 'hyg-https', 'prvHttps', []);
    else add('hygiene', 'risk', 'hyg-no-https', 'prvNoHttps', []);
    if ((scan.mixed || []).length) add('hygiene', 'risk', 'hyg-mixed', 'prvMixed', [scan.mixed.length], { evidence: scan.mixed.slice(0, 5).map((m) => `${m.tag}: ${m.url}`) });
    const rp = (header(h, 'referrer-policy') || scan.metaReferrer || '').toLowerCase();
    if (/unsafe-url|no-referrer-when-downgrade/.test(rp)) add('hygiene', 'risk', 'hyg-referrer-unsafe', 'prvReferrerUnsafe', [rp]);
    else if (rp) add('hygiene', 'fact', 'hyg-referrer', 'prvReferrerOk', [rp]);
    else if (h) add('hygiene', 'hint', 'hyg-referrer-missing', 'prvReferrerMissing', []);
    if (h) {
      if (pageHttps) add('hygiene', header(h, 'strict-transport-security') ? 'fact' : 'hint', 'hyg-hsts', header(h, 'strict-transport-security') ? 'prvHsts' : 'prvNoHsts', []);
      if (!header(h, 'permissions-policy')) add('hygiene', 'hint', 'hyg-permissions-policy', 'prvPermissionsPolicy', []);
      if (!header(h, 'cross-origin-opener-policy')) add('hygiene', 'hint', 'hyg-coop', 'prvCoop', []);
    } else add('hygiene', 'hint', 'hyg-need-http', 'prvNeedHttpCheck', []);
    const ck = input.cookies || null;
    if (ck) {
      const issues = (ck.rows || []).filter((r) => (r.findings || []).length).length;
      add('hygiene', issues ? 'hint' : 'fact', 'hyg-cookies', 'prvCookieFlags', [ck.counts ? ck.counts.total : 0, issues, ck.source], { tok: [2] });
    } else add('hygiene', 'hint', 'hyg-cookies-module', 'prvCookiesModule', []);
    const pagePii = piiInUrl(pageUrl);
    if (pagePii) add('hygiene', 'risk', 'hyg-pii-page', 'prvPiiUrlPage', [[...pagePii.params, pagePii.email ? 'e-mail' : ''].filter(Boolean).join(', ')]);
    const leaks = new Map();
    for (const r of requests) {
      const host = hostOf(r.url);
      if (!host || (IonSEO.ThirdParty && IonSEO.ThirdParty.isFirstParty(host, pageHost))) continue;
      const p = piiInUrl(r.url);
      if (!p) continue;
      const cur = leaks.get(host) || new Set();
      for (const x of p.params) cur.add(x);
      if (p.email) cur.add('e-mail');
      leaks.set(host, cur);
    }
    for (const [host, set] of leaks) add('hygiene', 'risk', 'hyg-pii-third', 'prvPiiUrlThird', [host, [...set].join(', ')]);

    // ── wynik ──
    const order = (x) => LEVELS.indexOf(x.level);
    items.sort((a, b) => AREAS.indexOf(a.area) - AREAS.indexOf(b.area) || order(a) - order(b));
    const byArea = {};
    for (const a of AREAS) byArea[a] = items.filter((x) => x.area === a);
    const counts = { fact: 0, risk: 0, hint: 0 };
    for (const x of items) counts[x.level]++;
    return { url: pageUrl, items, byArea, counts, cmp, consentSignals: gcs, trackers: trk, beforeConsent: bc, banner: bn, forms, documents: docs, rulesVersion: RULES_VERSION, rulesDate: RULES_DATE, legalReview: LEGAL_REVIEW, hasHeaders: !!h, hasCookies: !!ck };
  }

  // Sekcje polityki prywatności (heurystyka słów kluczowych PL/EN/DE).
  const POLICY_SECTIONS = [
    ['admin', /administrator\w*\s+(twoich\s+|pana\/pani\s+|państwa\s+)?danych|administratorem\s+danych|data controller|\bcontroller\b|verantwortliche/i],
    ['purposes', /cel(e|u|ach|ów)?\s+przetwarzania|w jakim celu|w celu|purposes?\s+of\s+(the\s+)?processing|we (use|process) (your )?(personal )?data (to|for)|zweck/i],
    ['basis', /podstaw\w*\s+prawn|art\.?\s*6\s*(ust\.?\s*1)?|legal basis|lawful basis|rechtsgrundlage/i],
    ['recipients', /odbiorc|przekazujemy|udostępniamy|recipients|we share|empfänger/i],
    ['retention', /okres\w*\s+przechowywania|jak długo|przez okres|retention|how long|speicherdauer|aufbewahr/i],
    ['rights', /prawo\s+do\s+(dostępu|sprostowania|usunięcia|ograniczenia|przenoszenia|sprzeciwu|cofnięcia)|przysługuje|your rights|right to (access|erasure|rectification|object|data portability)|ihre rechte|recht auf/i],
    ['complaint', /skarg\w*|prezes\w*\s+urzędu\s+ochrony\s+danych|\buodo\b|organ\w*\s+nadzorcz|supervisory authority|lodge a complaint|aufsichtsbehörde|beschwerde/i],
    ['transfers', /państw\w*\s+trzeci|poza\s+(eog|europejski\s+obszar)|third countr|outside the (eea|european economic area)|drittl(and|änder)|standardow\w+ klauzul|standard contractual|data privacy framework/i],
    ['cookies', /cookie|ciastecz/i],
    ['dpo', /inspektor\w*\s+ochrony\s+danych|\biod\b|data protection officer|\bdpo\b|datenschutzbeauftragt/i],
  ];
  const DATE_RE = /(?:aktualizacj\w*|ostatni\w*\s+zmian\w*|obowiązuje\s+od|wersja\s+z|z dnia|last\s+(?:updated|modified|revised)|effective\s+(?:date|from|as of)|stand)[^0-9]{0,40}(?<date>\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+\p{L}+\s+\d{4})/iu;

  /*
   * analyzePolicy({text, lang, pageLang, url}) → {sections:[{id, found}], missing,
   *   date, lang, langMatch, words, items} — tylko słowa kluczowe (heurystyka),
   *   tekst nie jest przechowywany po analizie.
   */
  function analyzePolicy(input) {
    input = input || {};
    const text = String(input.text || '').replace(/\s+/g, ' ').slice(0, 400000);
    const sections = POLICY_SECTIONS.map(([id, re]) => ({ id, found: re.test(text) }));
    const missing = sections.filter((s) => !s.found).map((s) => s.id);
    const dm = DATE_RE.exec(text);
    const lang = String(input.lang || '').toLowerCase().split('-')[0];
    const pageLang = String(input.pageLang || '').toLowerCase().split('-')[0];
    const langMatch = !lang || !pageLang ? null : lang === pageLang;
    const words = text ? text.split(' ').length : 0;
    const items = [];
    const add = (level, id, msgKey, params, extra) => items.push(Object.assign({ id, area: 'documents', level, msgKey, params: params || [], refs: RULE_REFS[id] || [] }, extra || {}));
    add('fact', 'pol-sections', 'prvPolicySections', [sections.filter((s) => s.found).length, sections.length]);
    for (const id of missing) if (id !== 'dpo' && id !== 'transfers') add('hint', 'pol-missing', 'prvPolicyMissing', [`sec-${id}`], { tok: [0] });
    if (dm) add('fact', 'pol-date', 'prvPolicyDate', [dm.groups.date]);
    else add('hint', 'pol-no-date', 'prvPolicyNoDate', []);
    if (langMatch === false) add('hint', 'pol-lang', 'prvPolicyLang', [lang, pageLang]);
    if (words < 300) add('hint', 'pol-short', 'prvPolicyShort', [words]);
    return { url: input.url || '', sections, missing, date: dm ? dm.groups.date : null, lang, langMatch, words, items };
  }

  IonSEO.Privacy = { RULES_VERSION, RULES_DATE, LEGAL_REVIEW, AREAS, LEVELS, REFS, RULE_REFS, POLICY_SECTIONS, DECISION_COOKIES, piiInUrl, beforeConsent, analyze, analyzePolicy };
})(typeof window !== 'undefined' ? window : self);
