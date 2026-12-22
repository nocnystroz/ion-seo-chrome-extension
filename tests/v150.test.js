/*
 * v1.5.0 „Raport i porównanie” — testy:
 *  U-10  nazwy reguł jako problemy (ap*), F-04 teksty „dlaczego” / „co zrobić” (aw* / af*) dla każdej reguły PL/EN;
 *  F-04  szablony „Dla klienta” / „Dla developera”: nagłówek (wykonawca, logo, klient, komentarz), zalecenia
 *        pogrupowane wg priorytetu, sekcja „Nie sprawdzono”, bez instrukcji dla operatora, bez wartości
 *        ciasteczek i sekretów w adresach; HTML / MD; logo tylko PNG / JPEG / WebP ≤ 200 KB (Ustawienia);
 *  F-02b porównanie przed / po na wspólnych regułach (różnica 0 dla niezmienionej strony po pełnym audycie),
 *        poprawione / pogorszone reguły, diff słowo po słowie;
 *  F-07  dwa różne adresy obok siebie: ≥ 10 wierszy, eksport MD / XLSX;
 *  F-02c „Pełny audyt”: lista żądań przed kliknięciem, żądania tylko do domeny karty, kroki, „Anuluj”;
 *  U-22  licznik czasu i „Anuluj” (P.longOp);
 *  U-09  jedna lista „Do poprawy” z filtrem i „Pokaż wszystkie”; F-12 tekst alt na obrazach w nakładce.
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertDeepEqual, assertTrue } = require('./helpers');
const { createFakeBrowser, waitFor, sleep, addWebApis } = require('./fakeBrowser');
const { bootPanel } = require('./popup.test.js');
const { bootOptions } = require('./options.test.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const URL1 = 'https://sklep.pl/buty/turbo?token=SEKRET123';
const URL2 = 'https://konkurent.pl/buty';
const IMGS = [
  '<img src="/a.jpg" alt="But Turbo — widok z boku" width="10" height="10">',
  '<img src="/b.jpg" alt="Podeszwa" width="10" height="10">',
  '<img src="/c.jpg" alt="" width="10" height="10">',
  '<img src="/d.jpg" alt="" width="10" height="10">',
  '<img src="/e.jpg" width="10" height="10">',
  '<img src="/f.jpg" width="10" height="10">',
  '<img src="/g.jpg" width="10" height="10">',
  '<img src="/h.jpg" width="10" height="10">',
  '<img src="/i.jpg" width="10" height="10">',
].join('');
const page = (title, h1) => `<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>
<meta name="description" content="Buty do biegania Turbo — lekkie, amortyzowane, z darmową dostawą w 24 godziny i zwrotem do 30 dni.">
<link rel="canonical" href="https://sklep.pl/buty/turbo"></head><body><main><h1>${h1}</h1><h2>Opis</h2><p>${'Lekkie buty do biegania po asfalcie. '.repeat(30)}</p>
<h2>Parametry</h2><a href="/buty">Wszystkie buty</a> <a href="/kontakt">Kontakt</a>${IMGS}</main></body></html>`;
const PAGE1 = page('Buty Turbo — sklep', 'Buty Turbo');
const PAGE2 = `<!doctype html><html lang="pl"><head><title>Konkurent — buty</title></head><body><h1>Buty konkurenta</h1><h3>Bez H2</h3><p>Krótko.</p><script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"But"}</script></body></html>`;

// 1×1 PNG
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c60000000049454e44ae426082', 'hex');

module.exports = async function run() {
  // ---------------- teksty reguł ----------------
  suite('v1.5.0 U-10 / F-04 — teksty reguł: problem, dlaczego, co zrobić (PL i EN)');
  {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only' });
    for (const f of ['shared/strings.js', 'shared/seo/auditRules.js']) dom.window.eval(read(f));
    const S = dom.window.IonSEO;
    const rules = S.AuditRules.RULES;
    const missing = [];
    const ph = (s) => (String(s).match(/\$\d/g) || []).sort().join();
    const badPh = [];
    const banned = [];
    for (const r of rules) {
      const k = S.AuditRules.adviceKeys(r.titleKey);
      for (const lang of ['pl', 'en']) {
        for (const kind of ['problem', 'why', 'fix']) if (!S.STR[lang][k[kind]]) missing.push(`${lang}:${k[kind]}`);
        if (ph(S.STR[lang][k.problem]) !== ph(S.STR[lang][r.titleKey])) badPh.push(`${lang}:${k.problem}`);
        if (ph(S.STR[lang][k.why]) || ph(S.STR[lang][k.fix])) badPh.push(`${lang}:${k.why}/${k.fix}`);
      }
      for (const kind of ['problem', 'why', 'fix']) {
        const v = S.STR.pl[k[kind]] || '';
        if (/kliknij(?! tutaj)|zakładk|brak danych|Ion SEO/i.test(v)) banned.push(k[kind]);
      }
    }
    assertTrue(rules.length >= 75, `reguł: ${rules.length}`);
    assertDeepEqual(missing, [], 'każda reguła ma apX / awX / afX w PL i EN');
    assertDeepEqual(badPh, [], 'apX ma te same podstawienia $n co arX; aw / af bez $n');
    assertDeepEqual(banned, [], 'teksty reguł bez „kliknij”, „zakładka”, „brak danych” (raport dla klienta)');
    assertEqual(S.AuditRules.adviceKeys('arImgAlt').problem, 'apImgAlt', 'adviceKeys: arImgAlt → apImgAlt');
    assertEqual(S.AuditRules.adviceKeys('custom'), null, 'reguła użytkownika bez tekstów wbudowanych');
  }

  // ---------------- Compare (logika) ----------------
  suite('v1.5.0 shared/compare.js — tryb, diff słów, reguły na wspólnym zbiorze');
  {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only' });
    for (const f of ['shared/diff.js', 'shared/seo/audit.js', 'shared/history.js', 'shared/compare.js']) dom.window.eval(read(f));
    const C = dom.window.IonSEO.Compare;
    assertEqual(C.mode({ url: 'https://a.pl/x#h' }, { url: 'https://a.pl/x' }), 'before-after', 'ten sam adres (bez #) → przed / po');
    assertEqual(C.mode({ url: 'https://a.pl/x' }, { url: 'https://b.pl/x' }), 'pair', 'różne adresy → dwa adresy');
    const wd = C.wordDiff('Buty Turbo — sklep', 'Buty Turbo 2 — sklep Biegacz');
    assertEqual(wd.filter((x) => x.op === 'eq').map((x) => x.text).join(''), 'Buty Turbo — sklep', 'diff słów: wspólna część');
    assertDeepEqual(wd.filter((x) => x.op === 'ins').map((x) => x.text.trim()), ['2', 'Biegacz'], 'diff słów: dodane słowa');
    const a = { url: 'u', auditRules: { x: ['fail', 3], y: ['pass', 1], z: ['warn', 2], only: ['fail', 1] } };
    const b = { url: 'u', auditRules: { x: ['pass', 3], y: ['warn', 1], z: ['warn', 2], other: ['pass', 1] } };
    const r = C.rules(a, b);
    assertTrue(r.known && r.common === 3 && r.fixed.map((q) => q.id).join() === 'x' && r.regressed.map((q) => q.id).join() === 'y', 'reguły: tylko wspólne z danymi; poprawione x, pogorszone y');
    assertEqual(C.rules({ url: 'u' }, b).known, false, 'migawka v1 bez wyników reguł → zakres nieznany');
    assertEqual(C.headingCounts({ headings: [{ level: 1 }, { level: 2 }, { level: 2 }] }), 'H1: 1 · H2: 2 · H3: 0 · H4: 0 · H5: 0 · H6: 0', 'struktura nagłówków');
  }

  // ---------------- panel: raport, porównanie, pełny audyt ----------------
  suite('v1.5.0 F-04 — raport „Dla klienta” i „Dla developera”');
  const browser = createFakeBrowser({ pages: { [URL1]: PAGE1, 'https://sklep.pl/robots.txt': 'User-agent: *\nAllow: /', [URL2]: PAGE2 }, granted: ['https://sklep.pl/*', 'https://konkurent.pl/*'] });
  browser.local.data.ionseo_report_brand = { contractor: 'Agencja Testowa', logo: `data:image/png;base64,${PNG.toString('base64')}` };
  const tabId = await browser.openTab(URL1);
  const tw = browser.tabWindow(tabId);
  tw.document.cookie = 'sesja=TAJNA_WARTOSC_COOKIE';
  const { w, doc, P, blobs, readBlob } = await bootPanel(browser);
  assertTrue(await waitFor(() => P.state.analysis && P.state.reportBrand && P.state.reportBrand.contractor), 'analiza + wykonawca z Ustawień');

  // U-10 w widoku Audyt
  P.switchView('audit');
  const altRow = doc.querySelector('#audit-list [data-rule="img-alt"]');
  assertTrue(altRow && altRow.textContent.includes('Obrazy bez atrybutu alt') && !altRow.textContent.includes('Obrazy mają atrybut alt'), 'U-10: błąd reguły nazwany jako problem („Obrazy bez atrybutu alt”)');
  doc.querySelector('#audit-list .ion-audit-rest button').click();
  const passRow = doc.querySelector('#audit-list [data-rule="title-present"]');
  assertTrue(passRow && passRow.textContent.includes('Strona ma title'), 'U-10: reguła spełniona — nazwa warunku bez zmian');

  P.switchView('report');
  doc.getElementById('report-template').value = 'client';
  doc.getElementById('report-client').value = 'Sklep Turbo — audyt przed migracją';
  doc.getElementById('report-comment').value = 'Najpierw poprawcie obrazy.\nPotem meta.';
  doc.getElementById('report-client').dispatchEvent(new w.Event('change'));
  assertTrue(await waitFor(() => browser.session.data.ionseo_report_form && browser.session.data.ionseo_report_form.client.startsWith('Sklep Turbo')), 'klient / projekt w storage.session (nie local)');
  assertTrue(!('ionseo_report_form' in browser.local.data), 'dane klienta nie trafiają do storage.local');
  const client = P.reportData();
  assertEqual(client.template, 'client', 'szablon z widoku Raport: Dla klienta');
  assertTrue(client.labels.heading === 'Raport SEO: sklep.pl' && client.header.client.startsWith('Sklep Turbo') && client.header.contractor === 'Agencja Testowa', 'nagłówek: host, klient, wykonawca');
  const items = client.recommendations.flatMap((g) => g.items);
  assertTrue(items.length >= 1 && items.length <= 8 && items.every((i) => i.why && i.fix), `zalecenia (${items.length}, ≤ 8) — każde z „dlaczego” i „co zrobić”`);
  assertTrue(client.recommendations.map((g) => g.key).join() === ['high', 'medium', 'low'].filter((k) => client.recommendations.some((g) => g.key === k)).join(), 'grupy w kolejności priorytetu: wysoki → średni → niski');
  assertTrue(items.some((i) => i.id === 'img-alt' && i.priority === 'high'), 'brak alt (błąd, waga 2) → priorytet wysoki');
  assertTrue(client.notCheckedItems.length > 0 && !client.findings && !client.sections, 'sekcja „Nie sprawdzono”, bez list technicznych');
  const html = w.IonSEO.ReportHtml.standalone(client, w.document);
  const text = new JSDOM(html).window.document.body.textContent;
  assertTrue(!/kliknij|zakładk|brak danych/i.test(text), 'raport dla klienta: bez „kliknij”, „zakładka”, „brak danych” (F-04)');
  assertTrue(text.includes('Sklep Turbo — audyt przed migracją') && text.includes('Agencja Testowa') && text.includes('Najpierw poprawcie obrazy.'), 'raport: klient, wykonawca, komentarz');
  assertTrue(/<img src="data:image\/png;base64,/.test(html) && !/<script/i.test(html), 'logo wykonawcy osadzone (data URL), bez skryptów');
  assertTrue(text.includes('Nie sprawdzono') && text.includes('Priorytet wysoki'), 'HTML: sekcje „Nie sprawdzono” i priorytety');
  for (const [name, out] of [['HTML', html], ['MD', w.IonSEO.ReportHtml.markdown(client)], ['JSON danych', JSON.stringify(client)]]) {
    assertTrue(!out.includes('TAJNA_WARTOSC_COOKIE') && !out.includes('SEKRET123'), `${name}: bez wartości ciasteczek i sekretów z adresu`);
  }
  assertTrue(client.meta.url.includes('token=') && !client.meta.url.includes('SEKRET123'), 'adres strony z redakcją parametru token');
  const svgLogo = Object.assign({}, client, { header: Object.assign({}, client.header, { logo: 'data:image/svg+xml;base64,PHN2Zz48c2NyaXB0Lz48L3N2Zz4=' }) });
  assertTrue(!w.IonSEO.ReportHtml.standalone(svgLogo, w.document).includes('svg+xml'), 'logo SVG odrzucone przy renderowaniu');
  const md = w.IonSEO.ReportHtml.markdown(client);
  assertTrue(md.startsWith('# Raport SEO: sklep.pl') && md.includes('Przygotował(a): Agencja Testowa') && md.includes('Co zrobić:'), 'Markdown: nagłówek, wykonawca, zalecenia');
  // Wiele problemów → maks. 8 + odsyłacz do raportu technicznego
  const dev = P.reportData({ template: 'dev' });
  assertTrue(dev.labels.heading === 'Raport SEO strony — Ion SEO' && dev.findings && dev.sections.length >= 2, 'Dla developera: dotychczasowy nagłówek, problemy i sekcje');
  const devItems = dev.recommendations.flatMap((g) => g.items);
  assertTrue(devItems.length >= items.length && devItems.every((i) => i.why && i.fix), 'Dla developera: pełna lista zaleceń z „dlaczego” i „co zrobić”');
  if (devItems.length > 8) assertTrue(!!client.recommendationsMore, 'klient: „Pozostałe zalecenia … w raporcie technicznym”');
  const created = browser.stats.created.length;
  doc.getElementById('btn-report-open').click();
  assertTrue(await waitFor(() => browser.stats.created.length === created + 1 && browser.session.data.ionseo_report.template === 'client'), 'druk / PDF: szablon klienta w storage.session');
  const rp = new JSDOM(read('popup/report.html'), { runScripts: 'outside-only', url: 'chrome-extension://test/popup/report.html' });
  rp.window.chrome = browser.api;
  addWebApis(rp.window);
  for (const s of rp.window.document.querySelectorAll('script')) rp.window.eval(fs.readFileSync(path.resolve(path.join(ROOT, 'popup'), s.getAttribute('src')), 'utf8'));
  assertEqual(await rp.window.IonReport.ready, 'rendered', 'strona raportu renderuje szablon klienta');
  assertTrue(rp.window.document.querySelector('.ion-report .hdr img') && rp.window.document.querySelector('.ion-report ol.rec li'), 'strona raportu: logo i zalecenia');
  doc.getElementById('btn-report-html').click();
  assertTrue(await waitFor(() => blobs.length === 1), 'plik .html raportu klienta');
  assertTrue(!(await readBlob(blobs[0])).includes('TAJNA_WARTOSC_COOKIE'), 'plik .html bez wartości ciasteczek');
  doc.getElementById('report-template').value = 'dev';

  // ---------------- U-09 ----------------
  suite('v1.5.0 U-09 — jedna lista „Do poprawy” z filtrem');
  P.switchView('overview');
  const todoRows = () => doc.querySelectorAll('#overview-todo .ion-audit-row').length;
  const all = P.auditFor().results.filter((r) => r.status === 'fail' || r.status === 'warn').length;
  assertTrue(todoRows() === Math.min(all, 8), `pierwsze 8 z ${all}`);
  if (all > 8) {
    doc.querySelector('#overview-todo .ion-todo-more').click();
    assertEqual(todoRows(), all, '„Pokaż wszystkie” — pełna lista');
  }
  doc.getElementById('todo-filter').value = 'fail';
  doc.getElementById('todo-filter').dispatchEvent(new w.Event('change'));
  assertTrue(todoRows() > 0 && [...doc.querySelectorAll('#overview-todo .ion-audit-row')].every((r) => r.classList.contains('st-fail')), 'filtr „tylko błędy”');
  assertTrue(doc.querySelector('[data-ov="findings"]').classList.contains('ion-hidden'), 'karta „Problemy” domyślnie ukryta');
  doc.getElementById('todo-filter').value = 'all';

  // ---------------- F-12 ----------------
  suite('v1.5.0 F-12 — tekst alt na obrazach w nakładce');
  P.switchView('images');
  const sel = doc.getElementById('images-hl-kind');
  assertEqual(sel.options[0].value, 'alttext', 'pierwsza opcja: tekst alt na obrazach');
  sel.value = 'alttext';
  doc.getElementById('btn-images-highlight').click();
  assertTrue(await waitFor(() => tw.IonSEO.Highlighter.state().counts.images === 9), '9 obrazów strony ma etykiety');
  const alt = P.altOverlayItems(P.state.analysis);
  assertEqual(alt.filter((i) => i.kind === 'noalt').length, 5, '5 czerwonych („brak alt”)');
  assertTrue(alt.some((i) => i.label === 'alt: But Turbo — widok z boku') && alt.filter((i) => i.kind === 'altempty').length === 2, 'etykieta = treść alt; alt="" — szara (dekoracyjny)');
  assertTrue(tw.IonSEO.Highlighter.state().legend.images.some((x) => x.includes('bez atrybutu alt (5)')), 'legenda z liczbami');
  await P.clearHighlight();

  // ---------------- F-02c pełny audyt + U-22 ----------------
  suite('v1.5.0 F-02 c — „Pełny audyt” i U-22 „Anuluj”');
  // Migawka po samej analizie (do testu „różnica 0 na wspólnych regułach”).
  P.switchView('report');
  doc.getElementById('btn-snap-save').click();
  assertTrue(await waitFor(() => (browser.local.data.ionseo_snapshots || []).length === 1), 'migawka 1: sama analiza');
  P.switchView('audit');
  const reqs = [...doc.querySelectorAll('#full-audit-req-list li')].map((li) => li.textContent);
  assertTrue(reqs.length === 4 && reqs.every((x) => x.includes('https://sklep.pl/')) && /tylko do sklep\.pl/.test(doc.getElementById('full-audit-req-summary').textContent) && reqs[3].includes('canonical'), 'lista żądań PRZED kliknięciem: strona, robots.txt, llms.txt, cel canonical w tej domenie');
  assertTrue(reqs[0].includes('token=') && !reqs.join().includes('SEKRET123'), 'lista żądań z redakcją sekretów w adresie');
  const before = browser.fetchLog.length;
  doc.getElementById('btn-full-audit').click();
  assertTrue(await waitFor(() => doc.querySelector('.ion-op[data-op="full-audit"] .ion-op-cancel:not(.ion-hidden)')), 'pełny audyt: „Anuluj” widoczne od razu (operacja wielokrokowa)');
  assertTrue(await waitFor(() => /Pełny audyt (gotowy|przerwany)/.test(doc.getElementById('full-audit-status').textContent), 4000), 'pełny audyt zakończony');
  const sent = browser.fetchLog.slice(before);
  assertTrue(sent.length >= 2 && sent.every((f) => new URL(f.url).hostname === 'sklep.pl'), `żądania tylko do domeny karty (${sent.map((f) => new URL(f.url).pathname).join(', ')})`);
  assertTrue(sent.length <= reqs.length && sent.every((f) => reqs.some((r) => r.includes(new URL(f.url).pathname))), 'nie więcej żądań niż na liście (SSR na tym samym HTML)');
  assertTrue(P.httpFor(P.state.scan) && P.ssrFor(), 'kroki HTTP i SSR vs CSR mają dane');
  assertTrue(!doc.querySelector('.ion-op[data-op="full-audit"]'), 'pasek licznika usunięty po zakończeniu');
  assertEqual(doc.getElementById('full-audit-req-list').children.length, 0, 'po audycie lista żądań pusta (dane już są — bez powtórzeń)');
  const n2 = browser.fetchLog.length;
  await P.fullAudit();
  assertEqual(browser.fetchLog.length, n2, 'drugi pełny audyt nie wysyła żądań');
  // Anulowanie w trakcie SSR (licznik i „Anuluj” po 3 s; tu od razu).
  {
    const status = doc.getElementById('ssr-status');
    const op = P.longOp(status, { name: 't', cancelAfterMs: 0 });
    assertTrue(!!doc.querySelector('.ion-op[data-op="t"] [role="timer"]') && !!doc.querySelector('.ion-op[data-op="t"] .ion-op-cancel'), 'longOp: licznik (role=timer) i „Anuluj”');
    doc.querySelector('.ion-op[data-op="t"] .ion-op-cancel').click();
    assertTrue(op.cancelled && doc.querySelector('.ion-op[data-op="t"] .ion-op-cancel').disabled, 'klik „Anuluj” → op.cancelled');
    op.done();
    const cancelOp = { cancelled: true, secs: () => 0, done() {} };
    P.state.ssr = null;
    const res = await P.runSsr({ variant: 'user', op: cancelOp, force: true });
    assertTrue(res === null && status.textContent === 'Anulowano — nic nie zmieniono.', 'SSR vs CSR anulowane: bez wyniku, komunikat');
    await P.runSsr({ variant: 'user' });
  }

  // ---------------- F-02b przed / po ----------------
  suite('v1.5.0 F-02 b — porównanie przed / po (wspólne reguły)');
  P.switchView('report');
  doc.getElementById('btn-snap-save').click();
  assertTrue(await waitFor(() => (browser.local.data.ionseo_snapshots || []).length === 2), 'migawka 2: po pełnym audycie');
  await P.renderCompareOptions();
  const [s2, s1] = browser.local.data.ionseo_snapshots.slice().sort((x, y) => y.at - x.at);
  doc.getElementById('cmp-a').value = s1.id;
  doc.getElementById('cmp-b').value = s2.id;
  const same = P.compareRun();
  assertTrue(same.mode === 'before-after' && same.audit.known && same.audit.common > 0 && same.audit.before === same.audit.after, `niezmieniona strona: wynik na ${same.audit.common} wspólnych regułach ${same.audit.before} → ${same.audit.after} (różnica 0)`);
  assertTrue(!same.audit.sameScope && doc.querySelector('.ion-cmp-audit').textContent.includes(w.IonSEO.t('snapScopeDiffers')), 'ostrzeżenie: różny zakres danych');
  // Zmiana strony → diff słów, nagłówki
  tw.document.title = 'Buty Turbo 2 — sklep Biegacz';
  tw.document.querySelector('h1').textContent = 'Buty Turbo 2';
  await P.analyze();
  doc.getElementById('cmp-a').value = s2.id;
  doc.getElementById('cmp-b').value = 'current';
  const ba = P.compareRun();
  const titleRow = ba.rows.find((r) => r.key === 'title');
  assertTrue(titleRow.status === 'changed' && titleRow.words.some((x) => x.op === 'ins' && x.text.includes('Biegacz')), 'title: diff słowo po słowie');
  assertTrue(!!doc.querySelector('#cmp-output tr[data-key="title"] ins') && !!doc.querySelector('#cmp-output tr[data-key="h1"]'), 'tabela: <ins> w title, wiersz H1');
  assertTrue(!doc.querySelector('#cmp-output tr[data-key="canonical"]'), '„tylko zmiany”: wiersze bez zmian ukryte');
  assertTrue(!doc.getElementById('cmp-export').classList.contains('ion-hidden'), 'eksport porównania dostępny');

  // ---------------- F-07 dwa adresy ----------------
  suite('v1.5.0 F-07 — dwa różne adresy obok siebie, eksport');
  const tab2 = await browser.openTab(URL2);
  void tab2;
  const p2 = await bootPanel(browser);
  assertTrue(await waitFor(() => p2.P.state.analysis && p2.P.state.analysis.scan.url.startsWith(URL2)), 'analiza drugiego adresu (druga karta, drugi panel)');
  p2.P.switchView('report');
  p2.doc.getElementById('btn-snap-save').click();
  assertTrue(await waitFor(() => (browser.local.data.ionseo_snapshots || []).length === 3), 'migawka konkurenta');
  await p2.P.renderCompareOptions();
  const opts = [...p2.doc.getElementById('cmp-a').options].map((o) => o.textContent);
  assertTrue(opts.some((o) => o.includes('konkurent.pl')) && opts.some((o) => o.includes('sklep.pl')), 'lista wyboru: migawki dowolnych adresów');
  p2.doc.getElementById('cmp-a').value = s2.id;
  p2.doc.getElementById('cmp-b').value = 'current';
  const pair = p2.P.compareRun();
  assertTrue(pair.mode === 'pair' && pair.rows.length >= 10, `dwa adresy: ${pair.rows.length} wierszy (≥ 10)`);
  assertTrue(p2.doc.querySelectorAll('#cmp-output tr[data-key]').length === pair.rows.length, 'dwa adresy: wszystkie pola (także bez zmian)');
  assertTrue(pair.rows.find((r) => r.key === 'schemaTypes').b.includes('Product'), 'typy schema po stronie B');
  const nb = p2.blobs.length;
  p2.doc.getElementById('btn-cmp-md').click();
  assertTrue(await waitFor(() => p2.blobs.length === nb + 1), 'eksport MD');
  const cmpMd = await p2.readBlob(p2.blobs[nb]);
  assertTrue(cmpMd.includes('Porównanie dwóch adresów') && cmpMd.includes('konkurent.pl') && !cmpMd.includes('SEKRET123'), 'MD: nagłówek, adresy, bez sekretów');
  p2.doc.getElementById('btn-cmp-xlsx').click();
  assertTrue(await waitFor(() => p2.blobs.length === nb + 2), 'eksport XLSX');
  p2.doc.getElementById('btn-cmp-html').click();
  assertTrue(await waitFor(() => p2.blobs.length === nb + 3), 'eksport HTML');
  assertTrue(!/<script/i.test(await p2.readBlob(p2.blobs[nb + 2])), 'HTML porównania bez skryptów');
  assertEqual(browser.fetchLog.filter((f) => f.from === 'panel').length, 0, 'porównanie bez żądań z panelu');

  // ---------------- Ustawienia: logo ----------------
  suite('v1.5.0 F-04 — Ustawienia: wykonawca i logo (lokalnie, PNG / JPEG / WebP ≤ 200 KB)');
  {
    const b2 = createFakeBrowser({});
    const { doc: od, w: ow, O } = await bootOptions(b2);
    const input = od.getElementById('report-contractor');
    input.value = '  Jan Testowy  ';
    input.dispatchEvent(new ow.Event('change'));
    assertTrue(await waitFor(() => b2.local.data.ionseo_report_brand && b2.local.data.ionseo_report_brand.contractor === 'Jan Testowy'), 'nazwa wykonawcy zapisana (storage.local)');
    const file = (bytes, name, type) => new ow.File([bytes], name, { type });
    await O.onLogoFile(file(PNG, 'logo.png', 'image/png'));
    assertTrue(/^data:image\/png;base64,/.test(b2.local.data.ionseo_report_brand.logo) && !od.getElementById('report-logo-preview').classList.contains('ion-hidden'), 'PNG: zapis jako data URL + podgląd');
    await O.onLogoFile(file(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'logo.png', 'image/png'));
    assertTrue(/^data:image\/png/.test(b2.local.data.ionseo_report_brand.logo) && /PNG, JPEG ani WebP/.test(od.getElementById('report-brand-status').textContent), 'SVG udający PNG odrzucony (sygnatura bajtów)');
    await O.onLogoFile(file(Buffer.concat([PNG, Buffer.alloc(210 * 1024)]), 'big.png', 'image/png'));
    assertTrue(/większy niż 200 KB/.test(od.getElementById('report-brand-status').textContent), 'plik > 200 KB odrzucony');
    od.getElementById('btn-report-logo-remove').click();
    assertTrue(await waitFor(() => b2.local.data.ionseo_report_brand && !b2.local.data.ionseo_report_brand.logo), '„Usuń logo”');
  }

  suite('v1.5.0 D-183 — eksport / import ustawień (bez zgód, migawek, sekretów)');
  {
    const b3 = createFakeBrowser({ granted: ['https://sklep.pl/*'] });
    b3.local.data.ionseo_settings = { lang: 'pl', adv: true, theme: 'dark', modules: { har: false } };
    b3.local.data.ionseo_domains = { 'sklep.pl': { origin: 'https://sklep.pl/*', grantedAt: 1, active: true } };
    b3.local.data.ionseo_snapshots = [{ id: 's1', url: 'https://sklep.pl/', at: 1 }];
    b3.local.data.ionseo_report_brand = { contractor: 'Firma', logo: null };
    const { O } = await bootOptions(b3);
    const exp = await O.settingsExportData();
    const js = JSON.stringify(exp);
    assertTrue(exp.format === 'ion-seo-settings' && exp.v === 1 && exp.settings.theme === 'dark' && exp.settings.modules.har === false && exp.reportBrand.contractor === 'Firma', 'eksport: ustawienia, moduły, wykonawca');
    assertTrue(!('adv' in exp.settings) && !js.includes('ionseo_domains') && !js.includes('sklep.pl') && !js.includes('"s1"') && !('snapshots' in exp), 'eksport bez trybu zaawansowanego, zgód na domeny i migawek');
    const b4 = createFakeBrowser({});
    const o4 = await bootOptions(b4);
    const bad = await o4.O.settingsImport('{"format":"inny"}');
    assertTrue(!bad.ok && !(await o4.O.settingsImport('nie json')).ok, 'import: obcy format / zły JSON odrzucony');
    const imp = Object.assign({}, exp, { settings: Object.assign({}, exp.settings, { adv: true, queueConcurrency: 99 }), reportBrand: { contractor: 'Firma', logo: 'data:image/svg+xml;base64,PHN2Zy8+' }, rules: [{ id: 'r', name: 'R', selector: 'h1', check: 'exists', severity: 'warning' }, { id: 'zly' }] });
    const res = await o4.O.settingsImport(JSON.stringify(imp));
    assertTrue(res.ok && res.done.length === 4, 'import: 4 części');
    const st = b4.local.data.ionseo_settings;
    assertTrue(st.theme === 'dark' && st.adv !== true && st.queueConcurrency === 4, 'import: wartości znormalizowane, `adv` nigdy z pliku');
    assertTrue(!b4.local.data.ionseo_report_brand.logo && b4.local.data.ionseo_report_brand.contractor === 'Firma', 'import: logo SVG odrzucone');
    assertTrue(Array.isArray(b4.local.data.ionseo_rules) && b4.local.data.ionseo_rules.length === 1, 'import: reguły walidowane (zła odrzucona)');
    assertTrue(!b4.local.data.ionseo_domains || !Object.keys(b4.local.data.ionseo_domains).length, 'import nie nadaje zgód na domeny');
  }

  suite('v1.5.0 — pliki, paczka, bez sieci w nowych modułach');
  {
    const zip = read('scripts/build-zip.sh');
    assertTrue(['shared/compare.js', 'popup/modules/compare.js', 'popup/modules/fullAudit.js', 'popup/modules/longOp.js'].every((f) => zip.includes(f)), 'nowe pliki w REQUIRED build-zip.sh');
    const html = read('popup/popup.html');
    assertTrue(html.indexOf('shared/compare.js') > html.indexOf('shared/history.js') && html.indexOf('modules/longOp.js') < html.indexOf('modules/http.js'), 'kolejność skryptów: compare po history, longOp przed http');
    for (const f of ['shared/compare.js', 'popup/modules/compare.js', 'popup/modules/longOp.js', 'popup/modules/report.js']) {
      const src = read(f);
      assertTrue(!/\bfetch\(|XMLHttpRequest|innerHTML\s*=|chrome\.permissions\.request/.test(src), `${f}: bez sieci, innerHTML i próśb o uprawnienia`);
    }
    assertTrue(!/chrome\.permissions\.request|Permissions\.request/.test(read('popup/modules/fullAudit.js')), 'pełny audyt nie prosi o nowe uprawnienia');
  }
  void sleep;
};
