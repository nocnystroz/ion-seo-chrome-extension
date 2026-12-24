/*
 * v1.4.1 — testy regresji poprawek z przeglądu „Rekomendacje Fable” (wewnętrzny przegląd funkcjonalności i UX, dokument roboczy poza repozytorium — D-188):
 *  F-01  status HTTP nawigacji z pageScan (Navigation Timing) → 404 bez kliknięcia = nieindeksowalna,
 *        bez „soft 404 przy statusie 200”; status nieznany ≠ 200 (D-153);
 *  F-02  pokrycie audytu, migawki v2 z zakresem danych i porównanie wyniku na wspólnych regułach (D-154);
 *  F-03  stabilizacja „młodej” strony przed skanem i pasek „Strona zmieniła się po analizie” (D-155);
 *  U-23  bez sprzecznego „✅ Brak wykrytych problemów” (Schema, Canonical);
 *  U-19  słownik palety Ctrl+K (25 zapytań z przeglądu);
 *  U-06  duplikaty linków: domyślnie grupy z flagą, typowe powtórzenia jednym zdaniem;
 *  F-15  podsumowanie typów danych strukturalnych bez zagnieżdżonych i obcych słowników;
 *  D-157 daty i źródła list referencyjnych (boty AI, reguły wyników rozszerzonych), FAQ wycofane;
 *  U-20  nieaktualne napisy („część 1”, „w kolejnym wydaniu”, numery decyzji w UI).
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertDeepEqual, assertTrue, CONTENT_FILES } = require('./helpers');
const { createFakeBrowser, waitFor, sleep } = require('./fakeBrowser');
const { bootPanel } = require('./popup.test.js');

const ROOT = path.join(__dirname, '..');
const SHARED = ['shared/messaging.js', 'shared/strings.js', 'shared/storage.js', 'shared/seo/textStats.js', 'shared/seo/serpWidth.js', 'shared/seo/meta.js', 'shared/seo/headings.js', 'shared/seo/links.js', 'shared/seo/images.js', 'shared/seo/schema.js', 'shared/seo/social.js', 'shared/seo/httpHeaders.js', 'shared/seo/rawDoc.js', 'shared/seo/robotsTxt.js', 'shared/seo/bots.js', 'shared/seo/canonical.js', 'shared/seo/indexability.js', 'shared/seo/urlStatus.js', 'shared/seo/perf.js', 'shared/seo/hreflang.js', 'shared/seo/richResults.js', 'shared/seo/a11y.js', 'shared/seo/customRules.js', 'shared/seo/auditRules.js', 'shared/seo/audit.js', 'shared/seo/netRecords.js', 'shared/diff.js', 'shared/history.js'];

function loadShared() {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only', url: 'chrome-extension://test/popup/popup.html' });
  const w = dom.window;
  const store = {};
  w.chrome = { storage: { local: { get: async (k) => (k === null ? store : { [k]: store[k] }), set: async (o) => Object.assign(store, o), remove: async (k) => [].concat(k).forEach((x) => delete store[x]) }, onChanged: { addListener() {} } }, runtime: { getManifest: () => ({ version: '1.4.1' }) } };
  for (const f of SHARED) w.eval(fs.readFileSync(path.join(ROOT, f), 'utf8'));
  return w.IonSEO;
}

function loadPage(html, url, navEntry) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url });
  const w = dom.window;
  w.console.log = () => {};
  w.console.warn = () => {};
  if (!w.CSS || !w.CSS.escape) w.CSS = { escape: (s) => String(s).replace(/([^\w-])/g, '\\$1') };
  if (navEntry !== undefined) {
    const entry = typeof navEntry === 'function' ? navEntry : () => navEntry;
    w.performance.getEntriesByType = (type) => (type === 'navigation' && entry() ? [entry()] : []);
  }
  const sent = [];
  const listeners = [];
  w.chrome = { runtime: { getManifest: () => ({ version: '1.4.1' }), sendMessage: (m, cb) => { sent.push(m); if (cb) cb(); }, lastError: null, onMessage: { addListener: (fn) => listeners.push(fn) } } };
  for (const f of CONTENT_FILES) w.eval(fs.readFileSync(path.join(ROOT, f), 'utf8'));
  const send = (msg) => new Promise((resolve) => {
    let sync = true;
    let done = false;
    for (const fn of listeners) {
      const keep = fn(msg, {}, (r) => { done = true; resolve(r); });
      if (keep === true) sync = false;
    }
    if (sync && !done) resolve(undefined);
  });
  return { w, doc: w.document, IonSEO: w.IonSEO, sent, send };
}

const PAGE_404 = '<html lang="pl"><head><title>404 — nie znaleziono strony</title></head><body><main><h1>Nie znaleziono</h1><p>Strona nie istnieje.</p></main></body></html>';

module.exports = async function run() {
  // ---------------- F-01 ----------------
  suite('v1.4.1 F-01 — status HTTP nawigacji bez kliknięcia (D-153)');
  {
    const url = 'https://sklep.test/brak';
    const p = loadPage(PAGE_404, url, { name: url, responseStatus: 404, type: 'navigate', loadEventEnd: 0 });
    const scan = (await p.send({ type: p.IonSEO.MSG.SCAN_PAGE, frameId: 0 })).scan;
    assertDeepEqual(scan.nav, { responseStatus: 404, type: 'navigate', spaRoute: false, source: 'navigation-timing' }, 'pageScan: status nawigacji 404 z PerformanceNavigationTiming (bez sieci)');
    const S = loadShared();
    const meta = S.Meta.analyze(scan);
    const canonical = S.Canonical ? S.Canonical.analyze({ scan, meta, http: null }) : null;
    const idx = S.Indexability.evaluate({ scan, meta, http: null, canonical });
    const g = idx.bots.find((b) => b.bot.id === 'googlebot');
    assertEqual(g.verdict, 'not-indexable', '404 bez „Sprawdź HTTP” → nieindeksowalna');
    assertTrue(g.reasons.some((r) => r.code === 'idx-status' && r.params[0] === 404), 'powód: status 404');
    assertTrue(!g.reasons.some((r) => r.msgKey === 'idxSoft404'), 'brak „soft 404 przy statusie 200” przy statusie 404');
    const rule = S.AuditRules.forProfile('general').find((r) => r.id === 'http-status');
    assertEqual(rule.check({ a: { scan }, http: null }).status, 'fail', 'reguła audytu http-status: 404 z nawigacji = błąd, bez kliknięcia');

    const unknown = loadPage(PAGE_404, url, { name: url, responseStatus: 0, type: 'back_forward', loadEventEnd: 0 });
    const scanU = (await unknown.send({ type: unknown.IonSEO.MSG.SCAN_PAGE, frameId: 0 })).scan;
    assertEqual(scanU.nav.responseStatus, null, 'responseStatus 0 (bfcache / Service Worker) → status nieznany');
    const gU = S.Indexability.evaluate({ scan: scanU, meta: S.Meta.analyze(scanU), http: null, canonical: null }).bots.find((b) => b.bot.id === 'googlebot');
    assertTrue(gU.reasons.some((r) => r.msgKey === 'idxSoft404Unknown') && !gU.reasons.some((r) => r.msgKey === 'idxSoft404'), 'status nieznany: „status HTTP nieznany”, nie „przy statusie 200”');
    assertTrue(!/200/.test(S.t('idxSoft404Unknown', 'x')), 'tekst dla nieznanego statusu nie wspomina 200');

    const spa = loadPage(PAGE_404, `${url}/inny`, { name: url, responseStatus: 200, type: 'navigate', loadEventEnd: 0 });
    const scanS = (await spa.send({ type: spa.IonSEO.MSG.SCAN_PAGE, frameId: 0 })).scan;
    assertTrue(scanS.nav.responseStatus === null && scanS.nav.spaRoute, 'SPA (history API): status pierwszego dokumentu nie jest przypisywany bieżącemu adresowi');
    const ok200 = loadPage('<title>Sklep</title><h1>Sklep</h1>', url, { name: url, responseStatus: 200, loadEventEnd: 0 });
    const scan200 = (await ok200.send({ type: ok200.IonSEO.MSG.SCAN_PAGE, frameId: 0 })).scan;
    assertEqual(rule.check({ a: { scan: scan200 }, http: null }).status, 'pass', 'status 200 z nawigacji → reguła spełniona');
  }

  // ---------------- F-02 ----------------
  suite('v1.4.1 F-02 — pokrycie audytu, migawki v2, porównanie na wspólnych regułach (D-154)');
  {
    const S = loadShared();
    const res = { results: [{ id: 'a', status: 'pass', weight: 3 }, { id: 'b', status: 'fail', weight: 2 }, { id: 'c', status: 'na', weight: 3 }] };
    assertDeepEqual(S.Audit.compactResults(res), { a: ['pass', 3], b: ['fail', 2] }, 'skrót wyników: tylko reguły z danymi');
    const older = { a: ['pass', 3], b: ['fail', 2] };
    const newer = { a: ['pass', 3], b: ['fail', 2], c: ['pass', 3], d: ['pass', 3] };
    const cmp = S.Audit.compareOnCommon(older, newer);
    assertDeepEqual(cmp, { common: 2, before: 60, after: 60 }, 'ta sama strona, większy zakres w drugiej migawce → różnica 0 na wspólnych regułach');
    assertTrue(S.Audit.score([{ status: 'pass', weight: 3 }, { status: 'fail', weight: 2 }, { status: 'pass', weight: 3 }, { status: 'pass', weight: 3 }]) > cmp.after, 'wynik surowy rośnie od samego zakresu (dlatego porównanie na wspólnych)');
    assertEqual(S.History.SCHEMA_VERSION, 2, 'format migawki v2');
    const v1 = { at: 1, title: 'x' };
    assertDeepEqual(S.History.compareAudit(v1, { auditRules: newer, scope: ['dom'] }), { known: false }, 'migawka v1 (sprzed v1.4.1) = zakres nieznany');
    const ca = S.History.compareAudit({ auditRules: older, scope: ['dom'] }, { auditRules: newer, scope: ['dom', 'http', 'ssr'] });
    assertTrue(ca.known && ca.common === 2 && ca.before === ca.after && ca.sameScope === false, 'v2: wspólne reguły i informacja o innym zakresie danych');
    assertTrue(S.History.FIELDS.some((f) => f.key === 'scope') && S.History.FIELDS.some((f) => f.key === 'auditCoverage'), 'zakres danych i pokrycie w porównywanych polach');
  }

  // ---------------- F-03 ----------------
  suite('v1.4.1 F-03 — stabilizacja przed skanem i zmiany po analizie (D-155)');
  {
    const S = loadShared();
    void S;
    const url = 'https://spa.test/';
    let p;
    const navEntry = () => ({ name: url, responseStatus: 200, type: 'navigate', loadEventEnd: Math.max(1, p ? p.w.performance.now() - 50 : 1) });
    p = loadPage('<html><head><title>Ładowanie…</title></head><body><div id="app"></div></body></html>', url, navEntry);
    assertTrue(p.IonSEO.PageScan.settleNeeded(), 'strona „młoda” (tuż po load) → skan czeka na stabilizację');
    p.w.setTimeout(() => { p.doc.title = 'Buty trekkingowe damskie — sklep'; }, 150);
    const res = await p.send({ type: p.IonSEO.MSG.SCAN_PAGE, frameId: 0 });
    assertEqual(res.scan.titles[0], 'Buty trekkingowe damskie — sklep', 'title podmieniony przez JS 150 ms po load jest w wyniku (wynik nie zależy od chwili otwarcia panelu)');
    assertTrue(res.scan.settle.waitedMs >= 150 && res.scan.settle.changed.includes('title'), 'wynik zapisuje stabilizację (czas, zmienione pola)', JSON.stringify(res.scan.settle));

    const q = loadPage('<html><head><title>A</title></head><body><h1>Raz</h1></body></html>', url);
    assertTrue(!q.IonSEO.PageScan.settleNeeded(), 'bez wpisu nawigacji (jsdom) — skan od razu');
    await q.send({ type: q.IonSEO.MSG.SCAN_PAGE, frameId: 0 });
    q.doc.title = 'B';
    q.doc.querySelector('h1').textContent = 'Dwa';
    assertTrue(await waitFor(() => q.sent.some((m) => m.type === q.IonSEO.MSG.PAGE_CHANGED)), 'zmiana title i H1 po skanie → PAGE_CHANGED do panelu');
    const msg = q.sent.find((m) => m.type === q.IonSEO.MSG.PAGE_CHANGED);
    assertDeepEqual(msg.fields, ['title', 'h1'], 'lista zmienionych pól');
    const before = q.sent.length;
    q.doc.body.appendChild(q.doc.createElement('p'));
    await sleep(400);
    assertEqual(q.sent.length, before, 'zmiana DOM bez wpływu na odcisk — bez kolejnego komunikatu');
    q.IonSEO.Content.stopWatch();

    // Panel: pasek „Strona zmieniła się po analizie” i „Analizuj ponownie”.
    const PAGE = '<html lang="pl"><head><title>Buty</title></head><body><main><h1>Buty</h1><p>Tekst strony.</p></main></body></html>';
    const browser = createFakeBrowser({ pages: { 'https://sklep.pl/': PAGE }, granted: ['https://sklep.pl/*'] });
    const tabId = await browser.openTab('https://sklep.pl/');
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'panel: analiza');
    assertTrue(doc.getElementById('changed-bar').classList.contains('ion-hidden'), 'pasek zmian ukryty po analizie');
    browser.tabWindow(tabId).document.title = 'Buty — nowy tytuł z JS';
    assertTrue(await waitFor(() => !doc.getElementById('changed-bar').classList.contains('ion-hidden')), 'po zmianie title na stronie — pasek „Strona zmieniła się po analizie”');
    assertTrue(doc.getElementById('changed-text').textContent.includes('title'), 'pasek wymienia zmienione pole');
    assertDeepEqual(P.state.scan.changedAfterScan, ['title'], 'stan skanu: zmiany po analizie (trafiają do migawki)');
    assertTrue(P.onPageChanged({ scannedAt: 1, fields: ['h1'] }) === false, 'komunikat dla innego skanu jest ignorowany');
    doc.getElementById('btn-changed-reanalyze').click();
    assertTrue(await waitFor(() => P.state.scan && P.state.scan.titles[0] === 'Buty — nowy tytuł z JS' && doc.getElementById('changed-bar').classList.contains('ion-hidden')), '„Analizuj ponownie” → nowy title, pasek znika');
  }

  // ---------------- panel: U-23, U-19, U-06, F-15, F-02a ----------------
  suite('v1.4.1 — panel: sprzeczne komunikaty, paleta, duplikaty linków, typy schema, pokrycie');
  {
    const ld = { '@context': 'https://schema.org', '@type': 'Product', name: 'But', offers: { '@type': 'Offer', priceCurrency: 'PLN' } };
    const nav = '<nav><a href="/">Start</a><a href="/kontakt">Kontakt</a><a href="/sklep">Sklep</a></nav>';
    const foot = '<footer><a href="/">Start</a><a href="/kontakt">Kontakt</a><a href="/regulamin">Regulamin</a><a href="/regulamin">Zasady</a></footer>';
    const PAGE = `<html lang="pl"><head><title>Buty</title><link rel="canonical" href="https://sklep.pl/inna"><script type="application/ld+json">${JSON.stringify(ld)}</script></head><body>${nav}<main><h1>Buty</h1><p>Opis butów do biegania.</p></main>${foot}<div vocab="http://mw.example/" typeof="mw:Transclusion"></div></body></html>`;
    const browser = createFakeBrowser({ pages: { 'https://sklep.pl/': PAGE }, granted: ['https://sklep.pl/*'] });
    await browser.openTab('https://sklep.pl/');
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('schema');
    assertTrue(P.state.analysis.rich.counts.error > 0, 'strona ma błędy wyników rozszerzonych');
    const sf = doc.getElementById('schema-findings').textContent;
    assertTrue(!sf.includes('Brak wykrytych problemów') && sf.includes('uwagi do pól'), 'U-23: Schema przy błędach — zdanie o zakresie karty zamiast „✅ Brak wykrytych problemów”', sf);
    P.switchView('indexing');
    const cf = doc.getElementById('idx-canonical-findings').textContent;
    assertTrue(!cf.includes('Brak wykrytych problemów') && cf.includes('Canonical wskazuje inny adres'), 'U-23: karta Canonical — „wskazuje inny adres” jako ostrzeżenie tej karty', cf);
    // F-15
    const sumSchema = P.schemaSummaryText(P.state.analysis.schema);
    assertTrue(sumSchema.startsWith('Product') && !/Offer|mw:/.test(sumSchema.split(' · ')[0]) && /pozostałe typy/.test(sumSchema), 'F-15: podsumowanie — typy najwyższego poziomu ze schema.org, reszta jako liczba', sumSchema);
    // U-06
    P.switchView('links');
    const dupText = doc.getElementById('dup-list').textContent;
    assertEqual(doc.getElementById('dup-filter').value, 'flagged', 'U-06: domyślnie grupy z flagą');
    assertTrue(doc.querySelectorAll('#dup-list .ion-dup').length === 1 && /Ukryto 2 typowych powtórzeń/.test(dupText), 'U-06: grupa z różnymi anchorami pokazana, pary menu / stopka jednym zdaniem', dupText.slice(0, 200));
    doc.querySelector('#dup-list .ion-dup-typical button').click();
    assertEqual(doc.querySelectorAll('#dup-list .ion-dup').length, 3, '„Pokaż wszystkie grupy” → 3 grupy');
    assertTrue(!!doc.querySelector('#dup-list details.ion-dup-occ-wrap:not([open]) .ion-dup-occ li'), 'wystąpienia zwinięte w <details>');
    assertTrue(!!doc.querySelector('#links-anchors > .ion-table-wrap > table'), 'U-01: tabela anchorów w opakowaniu z własnym przewijaniem');
    // F-02a
    P.switchView('audit');
    const res = P.auditFor();
    assertTrue(res.coverage.total > res.coverage.checked && res.coverage.checked > 0, `F-02a: pokrycie ${res.coverage.checked}/${res.coverage.total}`);
    assertTrue(P.dataScope().join(',') === 'dom', 'zakres danych przed kliknięciami: tylko DOM');
    // U-19: 25 zapytań z przeglądu
    const queries = ['canonical', 'title', 'lcp', 'cwv', 'nofollow', 'eksport', 'migawka', 'ustawienia', 'llms', 'googlebot', 'faq', 'słowa kluczowe', 'robots', 'sitemap', 'hreflang', 'alt', '301', '404', 'przekierowanie', 'og', 'csv', 'xlsx', 'pdf', 'breadcrumb', 'keyword'];
    doc.getElementById('btn-launcher').click();
    const search = doc.getElementById('launcher-search');
    const empty = [];
    for (const q of queries) {
      search.value = q;
      search.dispatchEvent(new doc.defaultView.Event('input'));
      if (!doc.querySelectorAll('#launcher-results [role="option"]').length) empty.push(q);
    }
    assertDeepEqual(empty, [], 'U-19: każde z 25 zapytań palety ma ≥ 1 wynik');
    search.value = 'canonical';
    search.dispatchEvent(new doc.defaultView.Event('input'));
    const card = doc.querySelector('#launcher-results [data-card="idx-canonical"]');
    assertTrue(!!card, 'U-19: „canonical” prowadzi do karty Canonical');
    card.click();
    assertTrue(await waitFor(() => P.state.view === 'indexing'), 'klik w kartę → widok Indeksacja');
    search.value = 'motyw';
    search.dispatchEvent(new doc.defaultView.Event('input'));
    assertTrue(!!doc.querySelector('#launcher-results [data-card="settings"]'), '„motyw” → Ustawienia wtyczki');
  }

  // ---------------- D-157: dane referencyjne ----------------
  suite('v1.4.1 D-157 — boty AI i reguły wyników rozszerzonych: data, źródła, ostrzeżenie po 9 miesiącach');
  {
    const S = loadShared();
    const B = S.Bots;
    assertEqual(B.UPDATED, '2026-12-22', 'lista botów: pełna data przeglądu');
    assertTrue(B.BOTS.every((b) => b.doc || b.verified === false), 'każdy bot ma adres dokumentacji albo oznaczenie „nie potwierdzono”');
    assertTrue(B.BOTS.filter((b) => b.verified === false).map((b) => b.id).join(',') === 'bingbot,bytespider', 'niepotwierdzone: Bingbot (strona JS), Bytespider (brak strony)');
    assertTrue(B.BOTS.every((b) => !b.doc || /^https:\/\//.test(b.doc)), 'adresy dokumentacji https');
    assertTrue(['google-agent', 'amzn-searchbot', 'duckassistbot', 'mistralai-index', 'meta-webindexer', 'meta-externalfetcher', 'applebot'].every((id) => B.byId(id)), 'nowe boty z dokumentacji dostawców (2026-12)');
    assertTrue(B.byId('chatgpt-user').ignoresRobots && B.byId('perplexity-user').ignoresRobots, 'pobrania na żądanie: dostawca pisze, że robots.txt może nie być stosowany');
    assertEqual(new Set(B.BOTS.map((b) => b.id)).size, B.BOTS.length, 'id botów unikalne');
    assertTrue(!B.isStale(Date.parse('2027-08-01')) && B.isStale(Date.parse('2027-09-22')), 'ostrzeżenie „lista może być nieaktualna” po 9 miesiącach');
    const R = S.RichResults;
    assertTrue(R.RULES_DATE === '2026-12' && R.RULES_REVIEWED === '2026-12-24' && R.RULES_VERSION >= 3, 'reguły wyników rozszerzonych: przegląd 2026-12-24 (v1.6.2; od v1.4.1 co najmniej 2026-12-22), wersja ≥ 3 (v1.6.2: 5)');
    assertTrue(R.TYPES.FAQPage.deprecated === 'richDeprecatedFaq' && R.TYPES.FAQPage.date === '2026-05', 'FAQPage wycofany (Google: od 7 maja 2026)');
    assertTrue(!R.isStale(Date.parse('2027-01-15')) && R.isStale(Date.parse('2027-10-01')), 'reguły: ostrzeżenie po 9 miesiącach');
    assertTrue(!/FAQ/.test(S.STR.pl.richHint.split(';')[0]), 'opis walidacji nie wymienia FAQ jako wspieranego typu');
  }

  // ---------------- U-20 ----------------
  suite('v1.4.1 U-20 — bez nieaktualnych napisów i numerów decyzji w UI');
  {
    const S = loadShared();
    const bad = [];
    for (const lang of ['pl', 'en']) {
      for (const [k, v] of Object.entries(S.STR[lang])) {
        if (/część 1|w kolejnym wydaniu|part 1\b|in the next release|\(D-\d+\)/i.test(String(v))) bad.push(`${lang}.${k}`);
      }
    }
    assertDeepEqual(bad, [], 'brak „część 1”, „w kolejnym wydaniu” i „(D-…)” w napisach');
    const plBad = Object.entries(S.STR.pl).filter(([, v]) => /\btargety\b|\bniecrawlowalne\b|Re-fetch ≠/.test(String(v))).map(([k]) => k);
    assertDeepEqual(plBad, [], 'PL: „cele linków”, „niedostępne dla robotów”, „ponowne pobranie” zamiast żargonu');
    assertTrue(/^Encje: \$1 · /.test(S.STR.pl.schSummary), 'podsumowanie Schema bez odmiany liczebników („Encje: 4”)');
    assertTrue(!/\(częściowo\)/.test(S.t('verdictPartial')), 'werdykt wstępny opisany wprost (bez „(częściowo)”)');
  }

  // ---------------- CSS: układ w wąskim panelu (statycznie; w Blinku — verify-chromium.js) ----------------
  suite('v1.4.1 U-01/U-02/U-03/U-05 — reguły CSS wąskiego panelu');
  {
    const css = fs.readFileSync(path.join(ROOT, 'popup/popup.css'), 'utf8');
    assertTrue(/\.ion-nav-crumb \.ion-crumb-view \{ flex: 0 0 auto;/.test(css) && /\.ion-nav-crumb \.ion-crumb-group \{ flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; \}/.test(css), 'U-02: okruszek ucina grupę, nie widok');
    assertTrue(/\.ion-col-text \{[^}]*overflow-wrap: break-word;/.test(css) && /\.ion-col-url \{[^}]*overflow-wrap: anywhere;/.test(css), 'U-03: łamanie „anywhere” tylko dla adresów, zwykły tekst bez łamania w środku słowa');
    assertTrue(/\.ion-banner \{ flex-wrap: wrap; \}/.test(css) && /@media \(max-width: 479px\) \{\s*\.ion-banner:has\(\.ion-banner-actions\) \{ flex-direction: column;/.test(css), 'U-05: baner z przyciskiem — przycisk pod tekstem poniżej 480 px');
    assertTrue(/\.ion-sch-graph \{ max-width: 100%; overflow-x: auto; \}/.test(css), 'U-01: graf @id przewija się w karcie');
  }
};
