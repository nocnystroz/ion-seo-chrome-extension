/*
 * Ion SEO — hreflang (F-IDX-02, v0.5.0): kody języka (ISO 639-1) i regionu
 * (ISO 3166-1 alfa-2), x-default, self-reference, duplikaty, adresy
 * względne, rozbieżność HTML ↔ nagłówek Link, a po kliknięciu — linki
 * zwrotne (surowy HTML stron docelowych, kolejka i jedno okno zgody w
 * popup/modules/indexing.js).
 *
 * Zasady Google (Search Central, „Localized versions”, strona z 2026-09-21,
 * sprawdzone 2026-12-22 — D-202): kod = język ISO 639-1, opcjonalnie skrypt
 * ISO 15924 i region ISO 3166-1 alfa-2, wielkość liter bez znaczenia; sam
 * region i kody spoza norm (es-419, EU, UN, UK) nie działają; adresy muszą
 * być pełne (z protokołem), mogą być w innej domenie; HTML, nagłówek Link i
 * mapa witryny są równoważne; każda wersja musi wskazywać siebie i wszystkie
 * pozostałe — inaczej Google pomija adnotacje. Google ustala język strony z
 * treści, nie z <html lang> ani hreflang („Managing multi-regional sites”).
 * Canonical: wskazywać stronę w tym samym języku (consolidate-duplicate-urls).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const LANGS = new Set('aa ab ae af ak am an ar as av ay az ba be bg bh bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu'.split(' '));
  const REGIONS = new Set('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' '));
  // Częste pomyłki: kod kraju zamiast kodu języka (pewne — kodu nie ma w ISO 639-1)…
  const LANG_FIX = { jp: 'ja', cz: 'cs', dk: 'da', gr: 'el', ua: 'uk', cn: 'zh', rs: 'sr', al: 'sq', at: 'de', by: 'be', ir: 'fa', il: 'he', in: null, iw: 'he', ji: 'yi', vn: 'vi', us: 'en', gb: 'en' };
  // …i kody istniejące, ale zwykle oznaczające kraj (Kanuri, północnolapoński).
  const LANG_SUSPICIOUS = { kr: 'ko', se: 'sv' };
  const REGION_FIX = { UK: 'GB', EN: null, EU: null };
  const MAX_RETURN = 50;

  function finding(id, severity, msgKey, params) {
    return { id, severity, msgKey, params: params || [] };
  }

  /*
   * parseCode('en-GB') → { ok, code, lang, script, region, problem, suggestion, severity }
   * problem: 'x-default' | 'lang' | 'lang-suspicious' | 'region' | 'region-numeric' | 'format'
   */
  function parseCode(raw) {
    const code = String(raw || '').trim();
    if (/^x-default$/i.test(code)) return { ok: true, code, xDefault: true };
    const m = /^([a-z]{2,3})(?:[-_]([a-z]{4}))?(?:[-_]([a-z]{2}|\d{3}))?$/i.exec(code);
    if (!m) return { ok: false, code, problem: 'format', severity: 'error' };
    const lang = m[1].toLowerCase();
    const script = m[2] ? m[2][0].toUpperCase() + m[2].slice(1).toLowerCase() : null;
    const region = m[3] ? m[3].toUpperCase() : null;
    const out = { ok: true, code, lang, script, region };
    if (code.includes('_')) Object.assign(out, { ok: false, problem: 'format', severity: 'error', suggestion: code.replace(/_/g, '-') });
    if (!LANGS.has(lang)) {
      const fix = LANG_FIX[lang];
      return Object.assign(out, { ok: false, problem: 'lang', severity: 'error', suggestion: fix ? [fix, region].filter(Boolean).join('-') : null });
    }
    if (LANG_SUSPICIOUS[lang] && !region) Object.assign(out, { problem: 'lang-suspicious', severity: 'warning', suggestion: LANG_SUSPICIOUS[lang] });
    if (region && /^\d{3}$/.test(region)) return Object.assign(out, { ok: false, problem: 'region-numeric', severity: 'warning' });
    if (region && !REGIONS.has(region)) {
      const fix = REGION_FIX[region];
      return Object.assign(out, { ok: false, problem: 'region', severity: 'error', suggestion: fix ? `${lang}-${fix}` : null });
    }
    return out;
  }

  const noHash = (u) => String(u || '').replace(/#.*$/, '');
  function same(a, b) {
    return IonSEO.Meta ? IonSEO.Meta.sameUrl(a, b) : noHash(a) === noHash(b);
  }

  /*
   * analyze({ pageUrl, html:[{lang, href, abs}], header:[{hreflang, abs, href}], canonical })
   * → { entries, findings, selfRef, selfCode, selfCodes (v1.6.1: wszystkie kody wskazujące tę stronę), xDefault, sources }
   */
  function analyze({ pageUrl, html, header, canonical }) {
    const entries = [];
    for (const h of html || []) entries.push({ code: h.lang, href: h.href, abs: h.abs, source: 'html' });
    for (const h of header || []) entries.push({ code: h.hreflang, href: h.href, abs: h.abs, source: 'header' });
    const findings = [];
    if (!entries.length) return { entries, findings, selfRef: false, selfCode: null, selfCodes: [], xDefault: false, sources: [] };
    for (const e of entries) {
      e.parsed = parseCode(e.code);
      e.relative = !/^https?:\/\//i.test(String(e.href || '').trim());
      e.self = same(e.abs, pageUrl) || (!!canonical && same(e.abs, canonical));
    }
    const sources = [...new Set(entries.map((e) => e.source))];
    const scoped = sources.includes('html') ? entries.filter((e) => e.source === 'html') : entries;
    for (const e of entries) {
      const p = e.parsed;
      if (!p.ok || p.problem) {
        const key = { format: 'findHreflangFormat', lang: 'findHreflangLang', 'lang-suspicious': 'findHreflangLangSuspicious', region: 'findHreflangRegion', 'region-numeric': 'findHreflangRegionNumeric' }[p.problem];
        findings.push(finding(`hreflang-${p.problem}`, p.severity, key, [e.code, p.suggestion || '—']));
      }
    }
    const rel = scoped.filter((e) => e.relative);
    if (rel.length) findings.push(finding('hreflang-relative', 'warning', 'findHreflangRelative', [rel.length]));
    const byCode = new Map();
    for (const e of scoped) {
      const k = String(e.code).toLowerCase().replace(/_/g, '-');
      if (!byCode.has(k)) byCode.set(k, new Set());
      byCode.get(k).add(noHash(e.abs));
    }
    const conflicts = [...byCode.entries()].filter(([, urls]) => urls.size > 1).map(([k]) => k);
    if (conflicts.length) findings.push(finding('hreflang-conflict', 'error', 'findHreflangConflict', [conflicts.join(', ')]));
    const xDefault = scoped.some((e) => e.parsed.xDefault);
    if (!xDefault) findings.push(finding('hreflang-no-x-default', 'info', 'findHreflangNoXDefault'));
    const selfEntry = scoped.find((e) => e.self && !e.parsed.xDefault);
    // Brak self-reference zgłasza już shared/seo/canonical.js (hreflang-no-self).
    const langsOnly = scoped.filter((e) => e.parsed.ok && !e.parsed.xDefault);
    const regionless = new Set(langsOnly.filter((e) => !e.parsed.region).map((e) => e.parsed.lang));
    const withRegion = [...new Set(langsOnly.filter((e) => e.parsed.region).map((e) => e.parsed.lang))].filter((l) => !regionless.has(l));
    if (withRegion.length) findings.push(finding('hreflang-no-generic', 'info', 'findHreflangNoGeneric', [withRegion.join(', ')]));
    if (sources.length > 1) {
      const key = (list) => list.map((e) => `${String(e.code).toLowerCase()} ${noHash(e.abs)}`).sort().join('|');
      if (key(entries.filter((e) => e.source === 'html')) !== key(entries.filter((e) => e.source === 'header'))) findings.push(finding('hreflang-sources-differ', 'warning', 'findHreflangSourcesDiffer'));
    }
    if (canonical && !same(canonical, pageUrl)) findings.push(finding('hreflang-on-canonicalised', 'warning', 'findHreflangOnCanonicalised'));
    return { entries, findings, selfRef: !!selfEntry, selfCode: selfEntry ? selfEntry.code : null, selfCodes: [...new Set(scoped.filter((e) => e.self && !e.parsed.xDefault).map((e) => e.code))], xDefault, sources };
  }

  // Unikalne adresy wersji językowych (bez strony bieżącej) do sprawdzenia.
  function returnTargets(result) {
    const seen = new Set();
    const out = [];
    for (const e of (result && result.entries) || []) {
      const u = noHash(e.abs);
      if (e.self || !/^https?:\/\//i.test(u) || seen.has(u)) continue;
      seen.add(u);
      out.push({ url: u, code: e.code });
    }
    return out.slice(0, MAX_RETURN);
  }

  /*
   * checkReturn({pageUrl, canonical, selfCode, target, res, DOMParserCtor})
   * → { url, code, status, verdict, theirCode, finalUrl }
   * verdict: ok | no-return | code-mismatch | status | redirect | noindex |
   *          canonical-other | blocked | error
   */
  function checkReturn({ pageUrl, canonical, selfCode, selfCodes, target, res, DOMParserCtor }) {
    const out = { url: target.url, code: target.code, status: res && typeof res.status === 'number' ? res.status : null, verdict: 'error', theirCode: null, finalUrl: res && res.finalUrl ? res.finalUrl : null };
    if (!res || res.ok === false) {
      out.verdict = res && res.error === 'needs-permission' ? 'blocked' : 'error';
      out.origin = res && res.origin;
      return out;
    }
    if (res.status >= 400) return Object.assign(out, { verdict: 'status' });
    if (res.redirected && noHash(res.finalUrl) !== noHash(target.url)) return Object.assign(out, { verdict: 'redirect' });
    const base = res.finalUrl || target.url;
    const raw = IonSEO.RawDoc.parse(res.text || '', base, DOMParserCtor);
    const headers = IonSEO.HttpHeaders.analyze(res.headers || {}, base);
    const theirs = raw.hreflang.map((h) => ({ code: h.lang, abs: h.abs })).concat(headers.hreflang.map((h) => ({ code: h.hreflang, abs: h.abs })));
    // v1.6.0 (F-09 e): lista wersji, które wskazuje ta wersja — do macierzy zwrotności.
    out.theirs = theirs.slice(0, MAX_RETURN + 10).map((h) => ({ code: String(h.code || '').slice(0, 40), abs: noHash(h.abs) }));
    out.htmlLang = raw.lang || null;
    const NOINDEX = (d) => d.includes('noindex') || d.includes('none');
    if (raw.robots.some((r) => (r.name === 'robots' || r.name === 'googlebot') && NOINDEX(r.directives)) || (IonSEO.UrlStatus && IonSEO.UrlStatus.headerNoindex(headers.xRobots))) return Object.assign(out, { verdict: 'noindex' });
    const c = raw.canonical[0] || headers.canonical[0];
    if (c && !same(c.abs, base)) return Object.assign(out, { verdict: 'canonical-other', canonical: c.abs });
    // v1.6.1 (WL-08): WSZYSTKIE wpisy zwrotne (bez x-default) i WSZYSTKIE własne kody strony (pl + pl-PL); „ok”, gdy
    // zbiory mają część wspólną (bez rozróżniania wielkości liter). Sam x-default wskazujący na nas też jest „ok”.
    const backs = theirs.filter((h) => same(h.abs, pageUrl) || (canonical && same(h.abs, canonical)));
    if (!backs.length) return Object.assign(out, { verdict: 'no-return', theirCount: theirs.length });
    const lc = (c) => String(c || '').toLowerCase();
    const backCodes = backs.map((h) => lc(h.code)).filter((c) => c && c !== 'x-default');
    out.theirCode = (backs.find((h) => lc(h.code) !== 'x-default') || backs[0]).code;
    const own = (selfCodes && selfCodes.length ? selfCodes : selfCode ? [selfCode] : []).map(lc).filter((c) => c && c !== 'x-default');
    if (backCodes.length && own.length && !backCodes.some((c) => own.includes(c))) return Object.assign(out, { verdict: 'code-mismatch' });
    return Object.assign(out, { verdict: 'ok' });
  }

  function returnFindings(rows) {
    const f = [];
    const n = (v) => rows.filter((r) => r.verdict === v).length;
    if (n('no-return')) f.push(finding('hreflang-no-return', 'error', 'findHreflangNoReturn', [n('no-return')]));
    if (n('code-mismatch')) f.push(finding('hreflang-code-mismatch', 'warning', 'findHreflangCodeMismatch', [n('code-mismatch')]));
    const bad = n('status') + n('redirect') + n('noindex') + n('canonical-other');
    if (bad) f.push(finding('hreflang-target-bad', 'error', 'findHreflangTargetBad', [bad]));
    // v1.6.0 (F-09 a): wersja zadeklarowana jako „de” ma <html lang="fr"> — wskazówka.
    const prim = (c) => (IonSEO.LangDetect ? IonSEO.LangDetect.primary(c) : String(c || '').slice(0, 2).toLowerCase());
    const langOff = rows.filter((r) => r.htmlLang && r.code && !/^x-default$/i.test(r.code) && prim(r.htmlLang) && prim(r.code) && prim(r.htmlLang) !== prim(r.code));
    if (langOff.length) f.push(finding('hreflang-target-lang', 'info', 'findHreflangTargetLang', [langOff.length, langOff.slice(0, 3).map((r) => `${r.code} → lang="${r.htmlLang}"`).join(', ')]));
    return f;
  }

  /*
   * v1.6.0 (F-09 a, b, f): spójność deklaracji języka bieżącej strony —
   * <html lang>, Content-Language (nagłówek / meta http-equiv), og:locale,
   * kod hreflang wskazujący tę stronę i heurystyka języka treści
   * (shared/seo/langDetect.js). Google ustala język z treści, nie z atrybutów
   * (Search Central, „Localized versions”) — rozbieżności to wskazówki, poza
   * kodem hreflang strony, który wprost przeczy <html lang> (ostrzeżenie).
   * i18n({ pageLang, contentLanguage, ogLocale, selfCode, sample }) →
   *   { findings, declared, detected, contentLanguage, ogLocale }
   */
  function i18n({ pageLang, contentLanguage, ogLocale, selfCode, sample }) {
    const LD = IonSEO.LangDetect;
    const prim = (c) => (LD ? LD.primary(c) : null);
    const declared = prim(pageLang);
    const findings = [];
    if (selfCode && declared && !/^x-default$/i.test(selfCode) && prim(selfCode) && prim(selfCode) !== declared) findings.push(finding('hreflang-self-lang', 'warning', 'findHreflangSelfLang', [selfCode, pageLang]));
    const cl = String(contentLanguage || '').split(',')[0].trim();
    if (cl && declared && prim(cl) && prim(cl) !== declared) findings.push(finding('i18n-content-language', 'info', 'findI18nContentLanguage', [contentLanguage, pageLang]));
    if (ogLocale && declared && prim(ogLocale) && prim(ogLocale) !== declared) findings.push(finding('i18n-og-locale', 'info', 'findI18nOgLocale', [ogLocale, pageLang]));
    const detected = LD && sample ? LD.detect(sample) : null;
    if (detected && declared && LD.LANGS.includes(declared) && detected.lang !== declared) findings.push(finding('i18n-text-lang', 'info', 'findI18nTextLang', [pageLang, detected.lang]));
    else if (detected && !declared) findings.push(finding('i18n-no-lang', 'info', 'findI18nNoLang', [detected.lang]));
    return { findings, declared, detected, contentLanguage: contentLanguage || null, ogLocale: ogLocale || null };
  }

  /*
   * v1.6.0 (F-09 c): hreflang z mapy witryny (xhtml:link przy wpisie tego
   * adresu, Sitemap.parse) vs HTML / nagłówek Link.
   * sitemapCompare({ alternates:[{hreflang, href}], entries }) → { count, same, findings }
   */
  function sitemapCompare({ alternates, entries }) {
    // Review v1.6.0: adres znormalizowany (jak Meta.sameUrl), puste pozycje pominięte.
    const norm = (u) => {
      try {
        const x = new URL(u);
        x.hash = '';
        return x.href; // jak Meta.sameUrl: host i port znormalizowane, bez #
      } catch {
        return noHash(u);
      }
    };
    const keyOf = (code, url) => (code && url ? `${String(code).trim().toLowerCase()} ${norm(url)}` : null);
    const sm = [...new Set((alternates || []).map((x) => keyOf(x.hreflang, x.href)).filter(Boolean))].sort();
    const page = (entries || []).map((e) => keyOf(e.code, e.abs)).filter(Boolean);
    const pageSet = [...new Set(page)].sort();
    const findings = [];
    if (!sm.length) return { count: 0, same: null, findings };
    const sameSet = pageSet.length > 0 && sm.join('|') === pageSet.join('|');
    if (!pageSet.length) findings.push(finding('hreflang-sitemap-only', 'info', 'findHreflangSitemapOnly', [sm.length]));
    else if (!sameSet) findings.push(finding('hreflang-sitemap-differs', 'warning', 'findHreflangSitemapDiffers', [sm.length, pageSet.length]));
    return { count: sm.length, same: pageSet.length ? sameSet : null, findings };
  }

  /*
   * v1.6.0 (F-09 e): macierz zwrotności N × N — wiersz = wersja, kolumna =
   * wersja, którą wiersz wskazuje. Bieżąca strona z jej wpisów, pozostałe z
   * linków zwrotnych (tylko po kliknięciu „Sprawdź linki zwrotne” — bez
   * crawlowania: tylko adresy wymienione na tej stronie).
   * matrix({ pageUrl, canonical, entries, rows }) → { versions:[{codes, url, self}], cells:[['self-ok'|'self-missing'|'yes'|'no'|'unknown']] }
   */
  function matrix({ pageUrl, canonical, entries, rows }) {
    const versions = [];
    const key = (u) => noHash(u);
    const isSelf = (u) => same(u, pageUrl) || (!!canonical && same(u, canonical));
    const add = (url, code) => {
      let v = versions.find((x) => same(x.url, url) || (isSelf(url) && x.self));
      if (!v) {
        v = { url: key(url), codes: [], self: isSelf(url) };
        versions.push(v);
      }
      if (code && !v.codes.includes(code)) v.codes.push(code);
    };
    add(pageUrl, null);
    for (const e of entries || []) if (/^https?:\/\//i.test(String(e.abs || ''))) add(e.abs, e.code);
    const lists = new Map();
    const http = (u) => /^https?:\/\//i.test(String(u || ''));
    lists.set(0, (entries || []).map((e) => e.abs).filter(http));
    for (const r of rows || []) {
      const i = versions.findIndex((v) => same(v.url, r.url));
      if (i > 0 && Array.isArray(r.theirs)) lists.set(i, r.theirs.map((x) => x.abs).filter(http));
      else if (i > 0) lists.delete(i); // przekierowanie / błąd przy ponownym sprawdzeniu — „nie sprawdzono”, nie stara lista
    }
    const cells = versions.map((row, i) => versions.map((col, j) => {
      if (!lists.has(i)) return 'unknown';
      const links = lists.get(i);
      const has = links.some((u) => same(u, col.url) || (col.self && isSelf(u)));
      if (i === j) return has ? 'self-ok' : 'self-missing';
      return has ? 'yes' : 'no';
    }));
    return { versions: versions.slice(0, MAX_RETURN + 1), cells: cells.slice(0, MAX_RETURN + 1).map((r) => r.slice(0, MAX_RETURN + 1)) };
  }

  IonSEO.Hreflang = { LANGS, REGIONS, MAX_RETURN, parseCode, analyze, returnTargets, checkReturn, returnFindings, i18n, sitemapCompare, matrix };
})(typeof window !== 'undefined' ? window : self);
