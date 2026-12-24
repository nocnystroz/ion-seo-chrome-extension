/*
 * Ion SEO — migawki strony w czasie (F-EXP-05). Port idei z IonScrape
 * (shared/history.js: budżet chrome.storage.local, przycinanie najstarszych)
 * dla jednej listy `ionseo_snapshots` (03-PLAN §5.2): domyślnie 50 migawek
 * (Ustawienia: 5–200) i 5 MB łącznie, bez uprawnienia unlimitedStorage.
 *
 * Migawka to SKRÓT analizy (title, description, robots, canonical, H1,
 * nagłówki, hreflang, typy schema, liczby linków i obrazów, % CSR, wynik
 * audytu, problemy, CWV) — bez HTML strony, ciał odpowiedzi i cookies.
 * Wszystko zostaje w tej przeglądarce.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const KEY = 'ionseo_snapshots';
  const BUDGET_BYTES = 5 * 1024 * 1024;
  const MAX_HEADINGS = 300;
  const MAX_FINDINGS = 200;
  // v2 (v1.4.1, D-154): zakres danych (scope), pokrycie audytu i wyniki reguł
  // z danymi — porównanie wyniku tylko na wspólnych regułach. Migawki v1 =
  // „zakres nieznany”.
  const SCHEMA_VERSION = 2;

  // Pola porównania (shared/diff.js) i ich etykiety (strings.js: snap<Key>).
  const FIELDS = [
    { key: 'title', kind: 'scalar' },
    { key: 'description', kind: 'scalar' },
    { key: 'robots', kind: 'scalar' },
    { key: 'canonical', kind: 'scalar' },
    { key: 'indexable', kind: 'scalar' },
    { key: 'httpStatus', kind: 'scalar' },
    { key: 'xRobots', kind: 'scalar' },
    { key: 'lang', kind: 'scalar' },
    { key: 'h1', kind: 'list' },
    { key: 'headings', kind: 'list', itemKey: (h) => `${h.level}|${h.text}` },
    { key: 'hreflang', kind: 'list', itemKey: (h) => `${String(h.lang).toLowerCase()}|${h.href}` },
    { key: 'schemaTypes', kind: 'list' },
    { key: 'words', kind: 'scalar' },
    { key: 'links', kind: 'scalar' },
    { key: 'images', kind: 'scalar' },
    { key: 'csrPct', kind: 'scalar' },
    { key: 'auditScore', kind: 'scalar' },
    { key: 'auditCoverage', kind: 'scalar' },
    { key: 'scope', kind: 'list' },
    { key: 'findings', kind: 'list', itemKey: (f) => f.id },
    { key: 'cwv', kind: 'scalar' },
  ];

  function byteSize(value) {
    const json = JSON.stringify(value);
    return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(json).length : json.length * 2;
  }

  const noHash = (u) => String(u || '').replace(/#.*$/, '');

  function newId() {
    const r = Math.random().toString(36).slice(2, 8);
    return `s${Date.now().toString(36)}${r}`;
  }

  /*
   * build({a, findings, http, ssr, audit, perf, version}) → Snapshot (03-PLAN §5.3,
   * rozszerzony); findings = lista problemów z panelu (P.allFindings).
   */
  // Migawki trwają w storage.local między sesjami: parametry adresu wyglądające
  // na sekrety (token, key, session, sig…) i dane logowania w URL są maskowane
  // tym samym filtrem co nagrania sieci (NetRecords.redactUrl, v1.0.0).
  const redact = (u) => IonSEO.NetRecords.redactUrl(u);

  function build({ a, findings, http, ssr, audit, perf, version, now, scope }) {
    const google = a.indexing.bots.find((b) => b.bot.id === 'googlebot');
    const cwv = perf ? Object.fromEntries(['LCP', 'CLS', 'INP'].map((n) => [n, perf.metrics[n] ? perf.metrics[n].value : null])) : null;
    return {
      v: SCHEMA_VERSION,
      id: newId(),
      url: redact(noHash(a.scan.url)),
      at: now || Date.now(),
      version: version || '',
      title: a.meta.title.text,
      description: a.meta.description.text,
      robots: a.meta.robots.map((r) => `${r.name}: ${r.content}`).join(' · '),
      canonical: a.meta.canonical.href ? redact(a.meta.canonical.href) : '',
      indexable: google ? google.verdict : null,
      httpStatus: http && http.doc && http.doc.ok ? http.doc.status : a.scan && a.scan.nav && a.scan.nav.responseStatus ? a.scan.nav.responseStatus : null, // v1.6.2 (WL-06): status nawigacji, gdy nie było ponownego pobrania
      xRobots: http && http.headers ? http.headers.xRobots.map((g) => (g.ua ? `${g.ua}: ` : '') + g.directives.join(', ')).join(' · ') : null,
      lang: a.meta.lang || '',
      h1: a.headings.headings.filter((h) => h.level === 1).map((h) => h.text),
      headings: a.headings.headings.slice(0, MAX_HEADINGS).map((h) => ({ level: h.level, text: h.text })),
      hreflang: (a.meta.hreflang || []).map((h) => ({ lang: h.lang, href: redact(h.abs || h.href) })),
      schemaTypes: a.schema.types.map((t) => t.type).sort(),
      words: a.scan.words,
      links: { total: a.links.summary.total, internal: a.links.summary.internal, external: a.links.summary.external, nofollow: a.links.summary.nofollow, uncrawlable: a.links.summary.uncrawlable },
      images: { total: a.images.summary.total, noAlt: a.images.summary.noAlt },
      csrPct: ssr ? ssr.result.summary.csrPct : null,
      auditScore: audit ? audit.score : null,
      auditCoverage: audit && audit.coverage ? `${audit.coverage.checked}/${audit.coverage.total}` : null,
      auditRules: audit ? IonSEO.Audit.compactResults(audit) : null,
      scope: Array.isArray(scope) ? scope.slice().sort() : null,
      changedAfterScan: !!(a.scan && a.scan.changedAfterScan),
      findings: (findings || []).slice(0, MAX_FINDINGS).map((f) => ({ id: f.id, severity: f.severity, module: f.module || '' })),
      cwv,
    };
  }

  async function list() {
    const all = await IonSEO.Storage.get(KEY, []);
    return Array.isArray(all) ? all : [];
  }

  // Przycinanie: najpierw najstarsze ponad limit liczby, potem ponad budżet bajtów.
  function prune(all, maxCount, budget = BUDGET_BYTES) {
    const sorted = [...all].sort((x, y) => y.at - x.at);
    let kept = sorted.slice(0, maxCount);
    while (kept.length > 1 && byteSize(kept) > budget) kept = kept.slice(0, -1);
    return { kept, removed: sorted.length - kept.length };
  }

  async function add(snapshot, maxCount) {
    const all = await list();
    all.push(snapshot);
    const { kept, removed } = prune(all, maxCount || 50);
    const saved = await IonSEO.Storage.set(KEY, kept); // WK-03: false = nie zapisano (limit pamięci)
    return { snapshot, removed, total: kept.length, bytes: byteSize(kept), saved: saved !== false };
  }

  async function forUrl(url) {
    return (await list()).filter((s) => s.url === redact(noHash(url))).sort((x, y) => y.at - x.at);
  }

  async function remove(id) {
    const all = (await list()).filter((s) => s.id !== id);
    await IonSEO.Storage.set(KEY, all);
    return all.length;
  }

  async function clear() {
    await IonSEO.Storage.removeKeys([KEY]);
  }

  async function stats() {
    const all = await list();
    return { count: all.length, bytes: byteSize(all), urls: new Set(all.map((s) => s.url)).size };
  }

  function compare(older, newer) {
    return IonSEO.Diff.diffSnapshots(older, newer, FIELDS);
  }

  /*
   * v1.4.1 (F-02b): wynik audytu na wspólnych regułach z danymi.
   * → { known:false } dla migawki v1 (bez auditRules) albo
   *   { known:true, common, before, after, sameScope }.
   */
  function compareAudit(older, newer) {
    if (!older || !newer || !older.auditRules || !newer.auditRules) return { known: false };
    const r = IonSEO.Audit.compareOnCommon(older.auditRules, newer.auditRules);
    const scopeKey = (s) => (Array.isArray(s.scope) ? s.scope.slice().sort().join(',') : '?');
    return Object.assign({ known: true, sameScope: scopeKey(older) === scopeKey(newer) }, r || { common: 0, before: null, after: null });
  }

  IonSEO.History = { KEY, BUDGET_BYTES, FIELDS, SCHEMA_VERSION, byteSize, build, list, prune, add, forUrl, remove, clear, stats, compare, compareAudit };
})(typeof window !== 'undefined' ? window : self);
