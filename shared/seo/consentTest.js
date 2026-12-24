/*
 * Ion SEO — test zgód (v1.3.0): F-GDPR-02 „przed zgodą” (czysty stan) i
 * F-GDPR-03 „po odrzuceniu” / „po akceptacji” (półautomatycznie: UŻYTKOWNIK
 * klika w banerze na stronie, wtyczka tylko zapisuje stan i porównuje).
 *
 * Czysta logika. Stan kroku (capture) to SKRÓT bez wartości: hosty i czasy
 * żądań do domen zewnętrznych (bez pełnych adresów), nazwy + domeny + kategorie
 * ciasteczek (bez wartości), nazwy kluczy Web Storage, sygnały Consent Mode
 * (gcs/gcd, polecenia „consent” z dataLayer), stan banera i ciasteczka decyzji
 * CMP. Trzymany tylko w pamięci panelu (i w eksporcie na żądanie).
 *
 * Granice czasu: „po decyzji” = żądania o startTime późniejszym niż chwila
 * zapisu stanu „przed” w tym samym wczytaniu (performance.now) albo całe nowe
 * wczytanie, gdy strona przeładowała się po decyzji (inne timeOrigin).
 * Język wpisów nie orzeka („zwykle wymaga zgody”); legalReview 'pending'.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const VERSION = 1;
  const STEPS = ['before', 'reject', 'accept'];
  const TRACKING = ['analytics', 'marketing'];
  const MAX_REQ = 1500;
  const MAX_COOKIES = 300;

  const hostOf = (u) => {
    try {
      return new URL(u).hostname.toLowerCase();
    } catch {
      return '';
    }
  };
  const uniq = (a) => [...new Set(a)];
  const ckKey = (c) => `${c.name}|${c.domain}`;
  const GOOGLE = /(^|\.)(google-analytics\.com|analytics\.google\.com|googletagmanager\.com|doubleclick\.net|googleadservices\.com|googlesyndication\.com|google\.[a-z.]+)$/i;

  /*
   * capture({step, scan, probe, report, cookies, cookieSource, fresh, now, site}) → stan kroku.
   *  scan    — content/privacyScan.js, report — IonSEO.Privacy.analyze(),
   *  cookies — [{name, domain}] z chrome.cookies (wartości pomijane) albo null
   *            (wtedy nazwy z document.cookie, bez HttpOnly).
   */
  function capture(input) {
    input = input || {};
    const scan = input.scan || {};
    const rep = input.report || { trackers: { rows: [] }, cmp: { vendors: [], consentMode: { defaults: [], updates: [] } }, beforeConsent: {} };
    const it = scan.interaction || {};
    const pageHost = hostOf(scan.url || '');
    const TP = IonSEO.ThirdParty;
    const third = (h) => h && !(TP ? TP.isFirstParty(h, pageHost) : h === pageHost);
    const requests = [];
    const gcs = [];
    for (const r of scan.requests || []) {
      const h = hostOf(r.url);
      if (!third(h) || requests.length >= MAX_REQ) continue;
      requests.push({ host: h, start: typeof r.start === 'number' ? r.start : 0 });
      if (GOOGLE.test(h) && IonSEO.Cmp && gcs.length < 100) {
        const s = IonSEO.Cmp.consentSignals([r.url])[0];
        if (s) gcs.push({ host: h, start: r.start, gcs: s.gcs, ad: s.ad, analytics: s.analytics, gcd: !!s.gcd });
      }
    }
    const CP = IonSEO.CookiePatterns;
    const src = input.cookies ? 'api' : 'document';
    const rawCookies = input.cookies ? input.cookies.map((c) => ({ name: String(c.name || ''), domain: String(c.domain || pageHost).replace(/^\./, '') })) : ((scan.cmp && scan.cmp.cookies) || []).map((n) => ({ name: String(n), domain: pageHost }));
    const seen = new Set();
    const cookies = [];
    for (const c of rawCookies) {
      if (!c.name || seen.has(ckKey(c)) || cookies.length >= MAX_COOKIES) continue;
      seen.add(ckKey(c));
      const cl = CP ? CP.classify(c.name, c.domain, pageHost) : { category: 'unknown' };
      cookies.push({ name: c.name.slice(0, 120), domain: c.domain.slice(0, 120), category: cl.category, vendor: cl.vendor || '' });
    }
    const cm = (rep.cmp && rep.cmp.consentMode) || { defaults: [], updates: [] };
    const bc = rep.beforeConsent || {};
    return {
      v: VERSION,
      step: input.step,
      at: input.now || Date.now(),
      site: input.site || '',
      url: scan.url || '',
      timeOrigin: typeof it.timeOrigin === 'number' ? it.timeOrigin : null,
      nowMs: typeof it.now === 'number' ? it.now : null,
      cutoff: it.firstInput ? it.firstInput.start : null,
      inputType: it.firstInput ? it.firstInput.type : '',
      bufferFull: !!it.bufferFull,
      fresh: !!input.fresh,
      cmp: { vendors: (rep.cmp.vendors || []).map((v) => v.id), custom: !!rep.cmp.custom, bannerFound: !!rep.cmp.banner, bannerVisible: !!(rep.cmp.banner && rep.cmp.banner.visible) },
      decisionCookies: (bc.decisionCookies || []).slice(0, 10),
      consentMode: { defaults: (cm.defaults || []).slice(0, 5), updates: (cm.updates || []).slice(-5), commands: (cm.defaults || []).length + (cm.updates || []).length },
      gcs,
      cookieSource: input.cookieSource || src,
      cookies,
      storage: scan.storage ? { local: scan.storage.local, session: scan.storage.session, names: (scan.storage.names || []).slice(0, 100) } : null,
      requests,
      trackers: (rep.trackers.rows || []).slice(0, 200).map((r) => ({ host: r.host, operator: r.operator || '', category: r.category, consent: r.consent, first: r.first })),
    };
  }

  const tracking = (s) => s.cookies.filter((c) => TRACKING.includes(c.category));
  const needHosts = (s) => new Set(s.trackers.filter((r) => r.consent === 'usually').map((r) => r.host));
  const lastUpdate = (s) => (s.consentMode.updates.length ? s.consentMode.updates[s.consentMode.updates.length - 1] : null);
  const fmtParams = (p) => (p ? Object.entries(p).map(([k, v]) => `${k}=${v}`).join(', ') : '—');
  const hasGoogle = (s) => s.trackers.some((r) => GOOGLE.test(r.host));

  // Czy stan „przed” jest wiarygodnie sprzed zgody.
  function beforeState(s) {
    if (s.fresh) return { clean: true, confidence: 'high' };
    if (s.decisionCookies.length) return { clean: false, confidence: 'low' };
    return { clean: true, confidence: s.cutoff === null ? 'medium' : 'low' };
  }

  // F-GDPR-02: ocena stanu „przed zgodą”.
  function assessBefore(s) {
    const items = [];
    const add = (level, id, msgKey, params, extra) => items.push(Object.assign({ id, area: 'test', level, msgKey, params: params || [], refs: REFS[id] || [] }, extra || {}));
    const st = beforeState(s);
    if (!st.clean) add('hint', 'tst-before-stored', 'tstBeforeStored', [s.decisionCookies.join(', ')]);
    else add('fact', 'tst-before-state', s.fresh ? 'tstBeforeFresh' : 'tstBeforeCurrent', [st.confidence], { tok: [0] });
    const need = needHosts(s);
    const early = s.trackers.filter((r) => need.has(r.host) && typeof r.first === 'number' && (s.cutoff === null || r.first < s.cutoff));
    if (early.length) add(st.clean ? 'risk' : 'hint', 'tst-before-trackers', 'tstBeforeTrackers', [early.length, early.slice(0, 8).map((r) => r.host).join(', '), st.confidence], { tok: [2], evidence: early.slice(0, 10).map((r) => `${r.host}: ${r.first} ms`) });
    else add('fact', 'tst-before-trackers-none', 'tstBeforeTrackersNone', []);
    const tc = tracking(s);
    if (tc.length) add(st.clean ? 'risk' : 'hint', 'tst-before-cookies', 'tstBeforeCookies', [tc.length, tc.slice(0, 8).map((c) => c.name).join(', '), s.cookieSource], { tok: [2], evidence: tc.slice(0, 20).map((c) => `${c.name} (${c.domain}, ${c.category}${c.vendor ? `, ${c.vendor}` : ''})`) });
    else add('fact', 'tst-before-cookies-none', 'tstBeforeCookiesNone', [s.cookies.length, s.cookieSource], { tok: [1] });
    const granted = s.gcs.filter((g) => g.ad === 'granted' || g.analytics === 'granted');
    if (granted.length && st.clean) add('risk', 'tst-before-gcs', 'tstBeforeGcs', [uniq(granted.map((g) => g.gcs || 'gcd')).join(', '), uniq(granted.map((g) => g.host)).join(', ')]);
    if (s.storage && s.storage.names.length) add('fact', 'tst-before-storage', 'tstBeforeStorage', [s.storage.names.length, s.storage.names.slice(0, 8).join(', ')]);
    if (s.bufferFull) add('hint', 'tst-buffer', 'prvResourceBuffer', [s.requests.length]);
    return { items, clean: st.clean, confidence: st.confidence };
  }

  /*
   * F-GDPR-03: porównanie stanu po decyzji (reject / accept) ze stanem „przed”.
   * compare(base, s) → {step, reloaded, decided, after:{hosts, needHosts, gcs},
   *   cookiesNew, cookiesKept, storageNew, update, items}
   */
  function compare(base, s) {
    const items = [];
    const step = s.step;
    const add = (level, id, msgKey, params, extra) => items.push(Object.assign({ id, area: 'test', level, msgKey, params: params || [], refs: REFS[id] || [] }, extra || {}));
    const reloaded = !!(base.timeOrigin && s.timeOrigin && Math.abs(base.timeOrigin - s.timeOrigin) > 2);
    const since = reloaded ? -1 : typeof base.nowMs === 'number' ? base.nowMs : -1;
    const isAfter = (start) => typeof start === 'number' && start > since;
    const after = s.requests.filter((r) => isAfter(r.start));
    const need = needHosts(s);
    for (const h of needHosts(base)) need.add(h);
    const needAfter = uniq(after.filter((r) => need.has(r.host)).map((r) => r.host));
    const gcsAfter = s.gcs.filter((g) => isAfter(g.start));
    const baseKeys = new Set(base.cookies.map(ckKey));
    const curKeys = new Set(s.cookies.map(ckKey));
    const cookiesNew = tracking(s).filter((c) => !baseKeys.has(ckKey(c)));
    const cookiesKept = tracking(base).filter((c) => curKeys.has(ckKey(c)));
    const baseNames = new Set((base.storage && base.storage.names) || []);
    const storageNew = ((s.storage && s.storage.names) || []).filter((n) => !baseNames.has(n));
    const newDecision = s.decisionCookies.filter((n) => !base.decisionCookies.includes(n));
    const update = s.consentMode.updates.length > (reloaded ? 0 : base.consentMode.updates.length) ? lastUpdate(s) : null;
    const decided = !!(newDecision.length || update || (base.cmp.bannerVisible && !s.cmp.bannerVisible) || (reloaded && s.decisionCookies.length));
    if (reloaded) add('fact', 'tst-reloaded', 'tstReloaded', []);
    if (!decided) add('hint', 'tst-no-decision', 'tstNoDecision', []);
    else if (newDecision.length || s.decisionCookies.length) add('fact', 'tst-decision', 'tstDecision', [(newDecision.length ? newDecision : s.decisionCookies).join(', ')]);
    if (s.cmp.bannerVisible) add('hint', 'tst-banner-still', 'tstBannerStill', []);
    const google = hasGoogle(s) || hasGoogle(base);
    if (step === 'reject') {
      // Google z sygnałem odmowy (gcs=G100 / gcd) = tryb zaawansowany Consent Mode (pingi bez ciasteczek).
      const deniedOnly = (h) => {
        const g = gcsAfter.filter((x) => x.host === h);
        return g.length > 0 && g.every((x) => x.ad !== 'granted' && x.analytics !== 'granted');
      };
      const pings = needAfter.filter((h) => GOOGLE.test(h) && deniedOnly(h));
      const others = needAfter.filter((h) => !pings.includes(h));
      if (others.length) add('risk', 'tst-reject-trackers', 'tstRejectTrackers', [others.length, others.slice(0, 8).join(', ')], { evidence: after.filter((r) => others.includes(r.host)).slice(0, 10).map((r) => `${r.host}: ${r.start} ms`) });
      else add('fact', 'tst-reject-trackers-none', 'tstRejectTrackersNone', []);
      if (pings.length) add('hint', 'tst-reject-pings', 'tstRejectPings', [pings.join(', ')]);
      const granted = gcsAfter.filter((g) => g.ad === 'granted' || g.analytics === 'granted');
      if (granted.length) add('risk', 'tst-reject-gcs', 'tstRejectGcs', [uniq(granted.map((g) => g.gcs || 'gcd')).join(', ')]);
      if (update) {
        if (update.ad_storage === 'granted' || update.analytics_storage === 'granted') add('risk', 'tst-reject-cm-granted', 'tstRejectCmGranted', [fmtParams(update)]);
        else add('fact', 'tst-reject-cm', 'tstCmUpdate', [fmtParams(update)]);
      } else if (google) add('hint', 'tst-cm-no-update', 'tstCmNoUpdate', []);
      if (cookiesNew.length) add('risk', 'tst-reject-cookies', 'tstRejectCookies', [cookiesNew.length, cookiesNew.slice(0, 8).map((c) => c.name).join(', ')]);
      else add('fact', 'tst-reject-cookies-none', 'tstRejectCookiesNone', [s.cookieSource], { tok: [0] });
      if (cookiesKept.length) add('hint', 'tst-reject-cookies-kept', 'tstRejectCookiesKept', [cookiesKept.slice(0, 8).map((c) => c.name).join(', ')]);
    } else {
      if (update) add(update.ad_storage === 'denied' && update.analytics_storage === 'denied' ? 'hint' : 'fact', 'tst-accept-cm', update.ad_storage === 'denied' && update.analytics_storage === 'denied' ? 'tstAcceptCmDenied' : 'tstCmUpdate', [fmtParams(update)]);
      else if (google) add('hint', 'tst-cm-no-update', 'tstCmNoUpdate', []);
      const baseNeed = needHosts(base);
      if (needAfter.length) add('fact', 'tst-accept-trackers', 'tstAcceptTrackers', [needAfter.length, needAfter.slice(0, 8).join(', ')]);
      else if (baseNeed.size) add('hint', 'tst-accept-nochange', 'tstAcceptNoChange', [baseNeed.size]);
      else add('hint', 'tst-accept-none', 'tstAcceptNone', []);
      if (cookiesNew.length) add('fact', 'tst-accept-cookies', 'tstAcceptCookies', [cookiesNew.length, cookiesNew.slice(0, 8).map((c) => c.name).join(', ')]);
    }
    if (storageNew.length) add('fact', 'tst-storage-new', 'tstStorageNew', [storageNew.length, storageNew.slice(0, 8).join(', ')]);
    if (s.bufferFull) add('hint', 'tst-buffer', 'prvResourceBuffer', [s.requests.length]);
    return { step, reloaded, decided, after: { requests: after.length, hosts: uniq(after.map((r) => r.host)).length, needHosts: needAfter, gcs: gcsAfter.length }, cookiesNew, cookiesKept, storageNew, update, items };
  }

  /*
   * Tabela porównawcza kroków (wiersze = metryki, kolumny = before / reject / accept).
   * Wartości to krótkie napisy/liczby; tłumaczenie etykiet w panelu (klucze tstRow*).
   */
  function table(test) {
    const cols = STEPS.map((k) => test[k] || null);
    const base = test.before || null;
    const cmpOf = (s) => (s && base && s !== base ? compare(base, s) : null);
    const cmps = cols.map((s) => cmpOf(s));
    const val = (fn) => cols.map((s, i) => (s ? fn(s, cmps[i]) : null));
    const cm = (s) => {
      const u = lastUpdate(s) || s.consentMode.defaults[s.consentMode.defaults.length - 1] || null;
      return u ? `ad=${u.ad_storage || '—'}, an=${u.analytics_storage || '—'}` : '—';
    };
    const lastGcs = (s, c) => {
      const list = c ? s.gcs.filter((g) => (c.reloaded ? true : g.start > (base.nowMs || -1))) : s.gcs;
      return list.length ? uniq(list.map((g) => g.gcs || 'gcd')).slice(-3).join(', ') : '—';
    };
    return [
      { key: 'tstRowNeed', values: val((s, c) => (c ? c.after.needHosts.length : s.trackers.filter((r) => r.consent === 'usually' && (s.cutoff === null || r.first < s.cutoff)).length)) },
      { key: 'tstRowRequests', values: val((s, c) => (c ? c.after.requests : s.requests.filter((r) => s.cutoff === null || r.start < s.cutoff).length)) },
      { key: 'tstRowTrackingCookies', values: val((s) => tracking(s).length) },
      { key: 'tstRowCookies', values: val((s) => s.cookies.length) },
      { key: 'tstRowStorage', values: val((s) => (s.storage ? s.storage.names.length : '—')) },
      { key: 'tstRowBanner', values: val((s) => (s.cmp.bannerVisible ? 'yes' : s.cmp.bannerFound ? 'hidden' : 'no')), tok: true },
      { key: 'tstRowDecision', values: val((s) => (s.decisionCookies.length ? s.decisionCookies.join(', ') : '—')) },
      { key: 'tstRowConsentMode', values: val((s) => cm(s)) },
      { key: 'tstRowGcs', values: val((s, c) => lastGcs(s, c)) },
    ];
  }

  // Odwołania (shared/seo/privacy.js REFS) — DO WERYFIKACJI PRAWNEJ.
  const REFS = {
    'tst-before-trackers': ['eprivacy', 'pke', 'edpbConsent'],
    'tst-before-cookies': ['eprivacy', 'pke', 'edpbConsent'],
    'tst-before-gcs': ['eprivacy', 'edpbConsent'],
    'tst-reject-trackers': ['eprivacy', 'edpbConsent', 'edpbBanner'],
    'tst-reject-cookies': ['eprivacy', 'edpbConsent'],
    'tst-reject-gcs': ['eprivacy', 'edpbConsent'],
    'tst-reject-cm-granted': ['eprivacy', 'edpbConsent'],
    'tst-reject-cookies-kept': ['eprivacy', 'gdpr'],
  };

  IonSEO.ConsentTest = { VERSION, STEPS, REFS, capture, beforeState, assessBefore, compare, table };
})(typeof window !== 'undefined' ? window : self);
