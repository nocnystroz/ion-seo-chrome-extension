/*
 * Ion SEO — moduł Zasoby jako czysta logika (F-RES-01…05). Wejście: wynik
 * content/resScan.js (wpisy Resource Timing + nawigacja + odczyt DOM: skrypty
 * i arkusze w <head>, obrazy z wymiarami, elementy z adresami zasobów).
 *
 *  F-RES-01 licznik i waga wg typu: transfer (sieć) / zakodowane / po
 *           rozpakowaniu, liczba żądań, liczba domen;
 *  F-RES-02 1st vs 3rd party (ta sama domena rejestrowa = 1st), ranking
 *           domen zewnętrznych (liczba, waga, czas) z klasyfikacją lokalną listą
 *           (shared/seo/thirdParty.js, wersja i data w UI);
 *  F-RES-03 budżety z progami z Ustawień (thresholds.res*);
 *  F-RES-04 blokujące render (DOM + renderBlockingStatus), duplikaty,
 *           niespakowane, obrazy większe niż wyświetlane, brak width/height,
 *           brak lazy-load poniżej pierwszego ekranu;
 *  F-RES-05 wodospad: fazy z Resource Timing + powiązanie zasób ↔ element.
 *
 * Uczciwość (docs/04 §5): zasób z innej domeny bez Timing-Allow-Origin ma
 * rozmiary 0 — to „nieznany”, nie „0 B”; fazy bez TAO też są nieznane.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const TYPES = ['document', 'script', 'css', 'img', 'font', 'fetch', 'media', 'other'];
  const TEXT_TYPES = new Set(['document', 'script', 'css', 'fetch']);
  const DEFAULT_BUDGETS = { resMaxRequests: 100, resMaxKb: 3000, resMaxJsKb: 1000, resMaxThirdDomains: 10, resMaxImgKb: 1500 };
  const MIN_COMPRESS_BYTES = 2048; // poniżej kompresja nie ma znaczenia
  const OVERSIZE_RATIO = 1.5; // obraz > 1,5× rozmiar wyświetlany (× DPR)
  const OVERSIZE_MIN_BYTES = 20 * 1024;
  const MAX_WATERFALL = 300;

  const typeOf = (e) => (IonSEO.Perf ? IonSEO.Perf.typeOf(e) : 'other');
  const sizeKind = (e) => (IonSEO.Perf ? IonSEO.Perf.sizeKind(e) : 'unknown');
  const TP = () => IonSEO.ThirdParty;

  function hostOf(url) {
    try {
      return new URL(url).hostname.toLowerCase();
    } catch {
      return '';
    }
  }

  // Klucz duplikatu: adres bez #; parametry zostają (inne parametry = inny zasób).
  function dupKey(url) {
    try {
      const u = new URL(url);
      u.hash = '';
      return u.href;
    } catch {
      return String(url || '');
    }
  }

  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const round = (v) => Math.round(v * 10) / 10;

  // Fazy wodospadu; bez TAO (requestStart = 0 przy zasobie cross-origin) tylko całość.
  function phases(e) {
    const p = { start: round(num(e.startTime)), duration: round(num(e.duration)), known: false };
    if (num(e.requestStart) > 0 && num(e.responseStart) > 0) {
      p.known = true;
      p.dns = round(Math.max(0, num(e.domainLookupEnd) - num(e.domainLookupStart)));
      p.connect = round(Math.max(0, num(e.connectEnd) - num(e.connectStart)));
      p.wait = round(Math.max(0, num(e.responseStart) - num(e.requestStart)));
      p.download = round(Math.max(0, num(e.responseEnd) - num(e.responseStart)));
      p.queue = round(Math.max(0, num(e.requestStart) - num(e.startTime) - p.dns - p.connect));
    }
    return p;
  }

  function budgetsFrom(thresholds) {
    const out = Object.assign({}, DEFAULT_BUDGETS);
    for (const k of Object.keys(DEFAULT_BUDGETS)) if (thresholds && typeof thresholds[k] === 'number' && thresholds[k] >= 0) out[k] = thresholds[k];
    return out;
  }

  /*
   * analyze(scan, thresholds) → {
   *   url, totals:{requests, transfer, encoded, decoded, unknown, cached, domains, thirdDomains},
   *   byType:[{type, count, transfer, encoded, decoded, unknown, cached}],
   *   party:{first:{count, transfer}, third:{count, transfer, unknown}},
   *   domains:[{host, site, first, category, operator, count, transfer, unknown, time}],
   *   budgets:[{key, limit, value, over}], issues:{blocking, duplicates, uncompressed, oversized, noDimensions, noLazy},
   *   waterfall:[{i, url, type, host, first, start, duration, …phases, transfer, size, elementIds}],
   *   findings, listVersion, listDate }
   */
  function analyze(scan, thresholds) {
    scan = scan || {};
    const pageUrl = scan.url || '';
    const pageHost = hostOf(pageUrl);
    const entries = (scan.resources || []).filter((e) => e && typeof e.name === 'string' && /^https?:/i.test(e.name));
    const byType = new Map(TYPES.map((t) => [t, { type: t, count: 0, transfer: 0, weight: 0, encoded: 0, decoded: 0, unknown: 0, cached: 0 }]));
    // v1.6.2 (WL-13): weight = waga do budżetów — transfer z sieci + rozmiar zakodowany zasobów z cache (ta sama strona = ta sama waga na zimno i na ciepło).
    const totals = { requests: 0, transfer: 0, weight: 0, encoded: 0, decoded: 0, unknown: 0, cached: 0, domains: 0, thirdDomains: 0 };
    const party = { first: { count: 0, transfer: 0 }, third: { count: 0, transfer: 0, unknown: 0 } };
    const domains = new Map();
    const elementsByUrl = new Map();
    for (const el of scan.elements || []) {
      const k = dupKey(el.url);
      if (!elementsByUrl.has(k)) elementsByUrl.set(k, []);
      elementsByUrl.get(k).push(el.id);
    }
    const waterfall = [];
    const add = (e, type, isNav) => {
      const kind = isNav ? (num(e.transferSize) > 0 ? 'network' : num(e.encodedBodySize) > 0 ? 'cache' : 'unknown') : sizeKind(e);
      const transfer = kind === 'network' ? num(e.transferSize) : 0;
      const encoded = kind !== 'unknown' ? num(e.encodedBodySize) : 0;
      const decoded = kind !== 'unknown' ? num(e.decodedBodySize) : 0;
      const weight = kind === 'network' ? transfer : kind === 'cache' ? encoded : 0;
      const row = byType.get(type);
      row.count++;
      row.transfer += transfer;
      row.weight += weight;
      totals.weight += weight;
      row.encoded += encoded;
      row.decoded += decoded;
      totals.requests++;
      totals.transfer += transfer;
      totals.encoded += encoded;
      totals.decoded += decoded;
      if (kind === 'unknown') {
        row.unknown++;
        totals.unknown++;
      }
      if (kind === 'cache' || e.deliveryType === 'cache') {
        row.cached++;
        totals.cached++;
      }
      const host = hostOf(e.name);
      const first = TP() ? TP().isFirstParty(host, pageHost) : host === pageHost;
      const p = first ? party.first : party.third;
      p.count++;
      p.transfer += transfer;
      if (!first && kind === 'unknown') party.third.unknown++;
      if (host) {
        const cls = first ? { category: '', operator: '' } : TP() ? TP().classify(e.name) : { category: 'other', operator: '' };
        const d = domains.get(host) || { host, site: TP() ? TP().site(host) : host, first, category: cls.category, operator: cls.operator, count: 0, transfer: 0, unknown: 0, time: 0 };
        d.count++;
        d.transfer += transfer;
        d.time += num(e.duration);
        if (kind === 'unknown') d.unknown++;
        domains.set(host, d);
      }
      waterfall.push(Object.assign({ url: e.name, type, host, first, kind, transfer: transfer || null, size: kind === 'unknown' ? null : decoded || encoded || null, cached: kind === 'cache' || e.deliveryType === 'cache', blocking: e.renderBlockingStatus === 'blocking', elementIds: elementsByUrl.get(dupKey(e.name)) || [] }, phases(e)));
      return { kind, transfer, encoded, decoded };
    };
    if (scan.nav && typeof scan.nav.name === 'string') add(Object.assign({ startTime: 0 }, scan.nav), 'document', true);
    const seen = new Map();
    const sizes = new Map();
    for (const e of entries) {
      const type = typeOf(e);
      const r = add(e, type, false);
      const k = dupKey(e.name);
      seen.set(k, (seen.get(k) || 0) + 1);
      // Pierwsze pobranie z sieci wygrywa (kolejne to zwykle kopia z cache).
      const prev = sizes.get(k);
      if (!prev || (prev.kind !== 'network' && r.kind === 'network')) sizes.set(k, { type, encoded: r.encoded, decoded: r.decoded, kind: r.kind, transfer: r.transfer });
    }
    totals.domains = domains.size;
    totals.thirdDomains = [...domains.values()].filter((d) => !d.first).length;

    // ── F-RES-04 ──
    const issues = { blocking: [], duplicates: [], uncompressed: [], oversized: [], noDimensions: [], noLazy: [] };
    const dom = scan.dom || {};
    for (const s of dom.headScripts || []) {
      if (s.src && !s.async && !s.defer && !s.module) issues.blocking.push({ url: s.src, type: 'script', elementId: s.id, reason: 'sync-script' });
    }
    for (const l of dom.headStyles || []) {
      if (l.href && (!l.media || /^(all|screen)$/i.test(l.media.trim())) && !l.disabled) issues.blocking.push({ url: l.href, type: 'css', elementId: l.id, reason: 'stylesheet' });
    }
    // renderBlockingStatus (Chrome 107+) — dodaje zasoby, których DOM nie wskazał (np. @import).
    const blockingSet = new Set(issues.blocking.map((b) => dupKey(b.url)));
    for (const e of entries) {
      if (e.renderBlockingStatus === 'blocking' && !blockingSet.has(dupKey(e.name))) {
        blockingSet.add(dupKey(e.name));
        issues.blocking.push({ url: e.name, type: typeOf(e), elementId: null, reason: 'browser' });
      }
    }
    // v1.6.2 (WL-26): duplikat dotyczy zasobów stron (script, css, img, font) — powtarzane fetch / XHR (odpytywanie API) to nie duplikat.
    const DUP_TYPES = new Set(['script', 'css', 'img', 'font']);
    for (const [k, n] of seen) if (n > 1 && DUP_TYPES.has(sizes.get(k).type)) issues.duplicates.push({ url: k, count: n, type: sizes.get(k).type, reason: 'loaded' });
    // Ten sam plik wskazany przez kilka elementów (np. dwa <script src>), pobrany raz z cache.
    const dupDom = new Map();
    for (const el of scan.elements || []) if (el.tag === 'script' || el.tag === 'link') dupDom.set(dupKey(el.url), (dupDom.get(dupKey(el.url)) || []).concat(el.id));
    for (const [k, ids] of dupDom) if (ids.length > 1 && !issues.duplicates.some((d) => d.url === k)) issues.duplicates.push({ url: k, count: ids.length, type: sizes.has(k) ? sizes.get(k).type : 'script', reason: 'elements', elementIds: ids });
    for (const [k, s] of sizes) {
      if (!TEXT_TYPES.has(s.type) || s.kind !== 'network') continue;
      if (s.decoded >= MIN_COMPRESS_BYTES && s.encoded > 0 && s.encoded >= s.decoded * 0.95) issues.uncompressed.push({ url: k, type: s.type, bytes: s.decoded });
    }
    const dpr = num(dom.dpr) || 1;
    const vh = num(dom.viewportHeight) || 0;
    for (const img of dom.images || []) {
      const s = img.src ? sizes.get(dupKey(img.src)) : null;
      const bytes = s && s.kind !== 'unknown' ? s.encoded || s.transfer : null;
      if (img.naturalWidth > 0 && img.width > 0 && img.naturalWidth > img.width * dpr * OVERSIZE_RATIO && img.naturalHeight > img.height * dpr * OVERSIZE_RATIO && (bytes === null || bytes >= OVERSIZE_MIN_BYTES) && !img.svg) {
        issues.oversized.push({ url: img.src, elementId: img.id, natural: `${img.naturalWidth}×${img.naturalHeight}`, shown: `${img.width}×${img.height}`, bytes });
      }
      if (!img.hasWidthAttr || !img.hasHeightAttr) if (!img.cssSized) issues.noDimensions.push({ url: img.src, elementId: img.id });
      if (vh > 0 && img.top > vh && img.loading !== 'lazy' && img.visible !== false && !img.lcp) issues.noLazy.push({ url: img.src, elementId: img.id, top: Math.round(img.top) });
    }
    for (const fr of dom.iframes || []) if (vh > 0 && fr.top > vh && fr.loading !== 'lazy') issues.noLazy.push({ url: fr.src, elementId: fr.id, top: Math.round(fr.top), iframe: true });

    // ── F-RES-03 ──
    const b = budgetsFrom(thresholds);
    const jsKb = byType.get('script').weight / 1024;
    const imgKb = byType.get('img').weight / 1024;
    // Budżety wagi liczone z weight; przy zasobach o nieznanym rozmiarze wartość to „co najmniej” (atLeast) + liczba nieznanych.
    const sizeBudget = (x, unknown) => Object.assign(x, unknown ? { atLeast: true, unknown } : {});
    const budgets = [
      { key: 'resMaxRequests', limit: b.resMaxRequests, value: totals.requests },
      sizeBudget({ key: 'resMaxKb', limit: b.resMaxKb, value: Math.round(totals.weight / 1024) }, totals.unknown),
      sizeBudget({ key: 'resMaxJsKb', limit: b.resMaxJsKb, value: Math.round(jsKb) }, byType.get('script').unknown),
      sizeBudget({ key: 'resMaxImgKb', limit: b.resMaxImgKb, value: Math.round(imgKb) }, byType.get('img').unknown),
      { key: 'resMaxThirdDomains', limit: b.resMaxThirdDomains, value: totals.thirdDomains },
    ].map((x) => Object.assign(x, { over: x.value > x.limit }));

    const findings = [];
    const F = (id, severity, msgKey, params, elementIds) => {
      const f = { id, severity, msgKey, params: params || [] };
      if (elementIds && elementIds.length) f.elementIds = elementIds;
      findings.push(f);
    };
    // Nazwa budżetu = klucz progu z Ustawień (thResMaxRequests…) jako napis zagnieżdżony (v1.2.0).
    for (const x of budgets) if (x.over) F(`res-budget-${x.key}`, 'warning', 'findResBudget', [{ key: 'th' + x.key[0].toUpperCase() + x.key.slice(1) }, x.value, x.limit]);
    if (issues.blocking.length) F('res-blocking', 'warning', 'findResBlocking', [issues.blocking.length], issues.blocking.map((x) => x.elementId).filter(Boolean));
    if (issues.duplicates.length) F('res-duplicates', 'warning', 'findResDuplicates', [issues.duplicates.length]);
    if (issues.uncompressed.length) F('res-uncompressed', 'warning', 'findResUncompressed', [issues.uncompressed.length]);
    if (issues.oversized.length) F('res-oversized', 'warning', 'findResOversized', [issues.oversized.length], issues.oversized.map((x) => x.elementId).filter(Boolean));
    if (issues.noLazy.length) F('res-no-lazy', 'info', 'findResNoLazy', [issues.noLazy.length], issues.noLazy.map((x) => x.elementId).filter(Boolean));
    if (totals.unknown) F('res-unknown', 'info', 'findResUnknown', [totals.unknown]);

    waterfall.sort((a, b2) => a.start - b2.start);
    const wf = waterfall.slice(0, MAX_WATERFALL).map((w, i) => Object.assign(w, { i }));
    const end = wf.reduce((m, w) => Math.max(m, w.start + w.duration), 0);
    return {
      url: pageUrl,
      totals,
      byType: [...byType.values()].filter((r) => r.count),
      party,
      domains: [...domains.values()].sort((a, c) => (a.first === c.first ? c.count - a.count || c.transfer - a.transfer : a.first ? 1 : -1)),
      budgets,
      issues,
      waterfall: wf,
      waterfallEnd: Math.round(end),
      waterfallTruncated: waterfall.length > MAX_WATERFALL ? waterfall.length - MAX_WATERFALL : 0,
      findings,
      listVersion: TP() ? TP().VERSION : 0,
      listDate: TP() ? TP().DATE : '',
    };
  }

  IonSEO.Resources = { TYPES, DEFAULT_BUDGETS, analyze, budgetsFrom, phases, dupKey };
})(typeof window !== 'undefined' ? window : self);
