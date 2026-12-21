/*
 * Ion SEO — raport RODO / prywatności (v1.3.0, F-GDPR-10): podsumowanie per
 * obszar, zalecenia naprawy dla developera / marketingu / osoby od ochrony
 * danych, migawki raportu w chrome.storage.local i porównanie przed/po
 * poprawkach.
 *
 * Migawka to SKRÓT: identyfikatory reguł, poziomy i parametry wpisów (liczby,
 * hosty, NAZWY ciasteczek), hosty usług zewnętrznych, status „przed zgodą”,
 * podsumowanie testu zgód — bez wartości ciasteczek i pól formularzy, bez
 * pełnych adresów żądań, adres strony bez zapytania i fragmentu. Limit 30
 * migawek i 1 MB, najstarsze usuwane. Wszystko zostaje w tej przeglądarce.
 *
 * Wynik per obszar to stan techniczny („wymaga uwagi” / „do sprawdzenia” /
 * „bez uwag technicznych”), NIE ocena zgodności z prawem.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const KEY = 'ionseo_privacy_snapshots';
  const MAX = 30;
  const BUDGET = 1024 * 1024;
  const VERSION = 1;
  const AREAS = ['cmp', 'banner', 'trackers', 'test', 'transfers', 'forms', 'documents', 'hygiene'];

  // Zalecenia: reguła → adresat (dev / mkt / dpo) i klucz napisu (strings.js: rec*).
  const RECS = {
    'cmp-none': ['dev', 'recCmpNone'],
    'cmp-default-granted': ['dev', 'recDefaultGranted'],
    'cmp-no-consent-mode': ['mkt', 'recConsentMode'],
    'bnr-no-reject': ['mkt', 'recNoReject'],
    'bnr-size': ['dev', 'recEqualButtons'],
    'bnr-contrast': ['dev', 'recEqualButtons'],
    'bnr-style': ['dev', 'recEqualButtons'],
    'bnr-font': ['dev', 'recEqualButtons'],
    'bnr-prechecked': ['mkt', 'recPrechecked'],
    'bnr-implied': ['mkt', 'recImplied'],
    'bnr-wall': ['dpo', 'recWall'],
    'bnr-no-reopen': ['dev', 'recReopen'],
    'bnr-no-policy': ['dev', 'recBannerPolicy'],
    'trk-no-cmp': ['dev', 'recCmpNone'],
    'trk-before-consent': ['dev', 'recBlockBefore'],
    'tst-before-trackers': ['dev', 'recBlockBefore'],
    'tst-before-cookies': ['dev', 'recBlockBefore'],
    'tst-before-gcs': ['dev', 'recDefaultGranted'],
    'tst-reject-trackers': ['dev', 'recRespectReject'],
    'tst-reject-cookies': ['dev', 'recRespectReject'],
    'tst-reject-gcs': ['dev', 'recConsentModeUpdate'],
    'tst-reject-cm-granted': ['dev', 'recConsentModeUpdate'],
    'tst-cm-no-update': ['mkt', 'recConsentModeUpdate'],
    'tst-reject-cookies-kept': ['dev', 'recDeleteOnReject'],
    'tst-no-decision': ['mkt', 'recCheckDecision'],
    'trk-fingerprint': ['dpo', 'recFingerprint'],
    'trk-youtube': ['dev', 'recYoutube'],
    'trk-fonts': ['dev', 'recFonts'],
    'trf-third': ['dpo', 'recTransfers'],
    'trf-dpf': ['dpo', 'recDpf'],
    'frm-prechecked': ['dev', 'recFormPrechecked'],
    'frm-bundled': ['dev', 'recFormBundled'],
    'frm-http': ['dev', 'recHttps'],
    'frm-get': ['dev', 'recFormPost'],
    'frm-no-policy': ['dev', 'recFormPolicy'],
    'frm-no-admin': ['dpo', 'recFormAdmin'],
    'doc-privacy-missing': ['dpo', 'recPrivacyPolicy'],
    'doc-cookies-missing': ['dpo', 'recCookiePolicy'],
    'doc-company-missing': ['dpo', 'recCompany'],
    'pol-missing': ['dpo', 'recPolicySections'],
    'hyg-no-https': ['dev', 'recHttps'],
    'hyg-mixed': ['dev', 'recHttps'],
    'hyg-referrer-unsafe': ['dev', 'recReferrer'],
    'hyg-referrer-missing': ['dev', 'recReferrer'],
    'hyg-pii-third': ['dev', 'recPii'],
    'hyg-pii-page': ['dev', 'recPii'],
    'hyg-cookies': ['dev', 'recCookieFlags'],
  };
  const WHO = ['dev', 'mkt', 'dpo'];

  // Stan obszaru: ryzyka → „wymaga uwagi”, same wskazówki → „do sprawdzenia”, inaczej „bez uwag”.
  function summary(items) {
    return AREAS.map((area) => {
      const list = items.filter((x) => x.area === area);
      const c = { risk: 0, hint: 0, fact: 0 };
      for (const x of list) c[x.level]++;
      const status = !list.length ? 'na' : c.risk ? 'attention' : c.hint ? 'check' : 'ok';
      return { area, status, counts: c };
    });
  }

  // Zalecenia z wpisów „ryzyko” i „wskazówka” (bez powtórzeń), w kolejności adresatów.
  function recommendations(items) {
    const map = new Map();
    for (const it of items) {
      if (it.level === 'fact') continue;
      const r = RECS[it.id];
      if (!r) continue;
      const [who, key] = r;
      const cur = map.get(key) || { who, key, rules: [], level: it.level };
      if (!cur.rules.includes(it.id)) cur.rules.push(it.id);
      if (it.level === 'risk') cur.level = 'risk';
      map.set(key, cur);
    }
    return [...map.values()].sort((a, b) => WHO.indexOf(a.who) - WHO.indexOf(b.who) || (a.level === b.level ? 0 : a.level === 'risk' ? -1 : 1));
  }

  // Klucz wpisu do porównania migawek: reguła (+ krok testu zgód) + pierwszy parametr tekstowy (host, nazwa), bez liczb.
  function itemKey(it) {
    const p = (it.params || []).find((x) => typeof x === 'string' && x && !/^[\d.,\s%:×]+$/.test(x));
    return `${it.id}${it.step ? `@${it.step}` : ''}|${p ? String(p).slice(0, 120) : ''}`;
  }

  const clip = (v) => (typeof v === 'number' ? v : String(v === undefined || v === null ? '' : v).slice(0, 200));

  /*
   * build({url, report, policy, test, now, version}) → migawka.
   *  url — adres strony (zapisywany origin + ścieżka, bez zapytania i #),
   *  test — {before, reject, accept} z ConsentTest (zapisujemy tylko liczby i hosty).
   */
  function build(input) {
    const rep = input.report;
    let url = '';
    let site = '';
    try {
      const u = new URL(input.url || rep.url);
      url = `${u.origin}${u.pathname}`;
      site = IonSEO.ThirdParty ? IonSEO.ThirdParty.site(u.hostname) : u.hostname;
    } catch {
      url = '';
    }
    const items = (input.items || rep.items).slice(0, 400).map((it) => ({ id: it.id, area: it.area, level: it.level, msgKey: it.msgKey, params: (it.params || []).slice(0, 6).map(clip), tok: it.tok, tokList: it.tokList, step: it.step || undefined, k: itemKey(it) }));
    const test = input.test || {};
    const steps = {};
    for (const k of ['before', 'reject', 'accept']) if (test[k]) steps[k] = { at: test[k].at, fresh: !!test[k].fresh, trackingCookies: test[k].cookies.filter((c) => ['analytics', 'marketing'].includes(c.category)).length, needHosts: test[k].trackers.filter((r) => r.consent === 'usually').map((r) => r.host).slice(0, 30) };
    const counts = { risk: 0, hint: 0, fact: 0 };
    for (const it of items) counts[it.level]++;
    return {
      id: `p${(input.now || Date.now()).toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      v: VERSION,
      at: input.now || Date.now(),
      url,
      site,
      version: input.version || '',
      rulesVersion: rep.rulesVersion,
      rulesDate: rep.rulesDate,
      counts,
      areas: summary(items).map((a) => ({ area: a.area, status: a.status, counts: a.counts })),
      items,
      trackers: (rep.trackers.rows || []).slice(0, 200).map((r) => ({ host: r.host, category: r.category, consent: r.consent })),
      beforeConsent: rep.beforeConsent ? { status: rep.beforeConsent.status, hosts: rep.beforeConsent.needConsent.map((r) => r.host).slice(0, 50) } : null,
      policy: input.policy ? { sections: input.policy.sections.filter((s) => s.found).length, total: input.policy.sections.length } : null,
      test: steps,
    };
  }

  /*
   * compare(older, newer) → { riskNew, riskGone, hintNew, hintGone, areas:[{area, before, after}],
   *   trackersNew, trackersGone, beforeNew, beforeGone, sameRules }
   */
  function compare(older, newer) {
    const idx = (s, lv) => new Map(s.items.filter((x) => x.level === lv).map((x) => [x.k || itemKey(x), x]));
    const diff = (lv) => {
      const a = idx(older, lv);
      const b = idx(newer, lv);
      return { added: [...b.entries()].filter(([k]) => !a.has(k)).map(([, v]) => v), gone: [...a.entries()].filter(([k]) => !b.has(k)).map(([, v]) => v) };
    };
    const r = diff('risk');
    const h = diff('hint');
    const areas = AREAS.map((area) => {
      const a = (older.areas || []).find((x) => x.area === area) || { status: 'na', counts: { risk: 0, hint: 0, fact: 0 } };
      const b = (newer.areas || []).find((x) => x.area === area) || { status: 'na', counts: { risk: 0, hint: 0, fact: 0 } };
      return { area, before: a, after: b };
    });
    const th = (s) => new Set((s.trackers || []).map((x) => x.host));
    const ta = th(older);
    const tb = th(newer);
    const ba = new Set((older.beforeConsent && older.beforeConsent.hosts) || []);
    const bb = new Set((newer.beforeConsent && newer.beforeConsent.hosts) || []);
    return {
      riskNew: r.added,
      riskGone: r.gone,
      hintNew: h.added,
      hintGone: h.gone,
      areas,
      trackersNew: [...tb].filter((x) => !ta.has(x)),
      trackersGone: [...ta].filter((x) => !tb.has(x)),
      beforeNew: [...bb].filter((x) => !ba.has(x)),
      beforeGone: [...ba].filter((x) => !bb.has(x)),
      sameRules: older.rulesVersion === newer.rulesVersion,
    };
  }

  function byteSize(v) {
    const json = JSON.stringify(v);
    return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(json).length : json.length * 2;
  }

  // Przycinanie: najwyżej MAX migawek i BUDGET bajtów — najstarsze odpadają pierwsze.
  function prune(all) {
    const list = all.slice().sort((a, b) => b.at - a.at).slice(0, MAX);
    while (list.length > 1 && byteSize(list) > BUDGET) list.pop();
    return list;
  }

  const S = () => IonSEO.Storage;
  async function list() {
    const all = await S().get(KEY, []);
    return Array.isArray(all) ? all : [];
  }
  async function add(snap) {
    const before = await list();
    const next = prune([snap].concat(before));
    await S().set(KEY, next);
    return { total: next.length, removed: before.length + 1 - next.length, bytes: byteSize(next) };
  }
  async function forSite(site) {
    return (await list()).filter((s) => s.site === site).sort((a, b) => b.at - a.at);
  }
  async function remove(id) {
    const all = await list();
    const next = all.filter((s) => s.id !== id);
    await S().set(KEY, next);
    return all.length - next.length;
  }
  async function clear() {
    await S().removeKeys([KEY]);
  }

  IonSEO.PrivacyReport = { KEY, MAX, BUDGET, VERSION, AREAS, RECS, WHO, summary, recommendations, itemKey, build, compare, prune, byteSize, list, add, forSite, remove, clear };
})(typeof window !== 'undefined' ? window : self);
