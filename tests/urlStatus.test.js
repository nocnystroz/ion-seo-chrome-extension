/*
 * v0.4.0 — statusy adresów: shared/queue.js (równoległość, odstęp per host,
 * pauza/zatrzymanie), shared/seo/urlStatus.js (HEAD → GET, kategorie, cele
 * linków, wiersz listy URL z surowego HTML), shared/urlList.js (port z
 * IonScrape), panel: statusy linków (F-LNK-02, jedno okno zgody, podświetlenie
 * zepsutych), lista URL (F-HTTP-05, pauza, ponów, eksport) i PPM „Sprawdź ten
 * link / obraz”, „Śledź przekierowania linku”.
 */
const { suite, assertEqual, assertTrue, assertDeepEqual, loadContentScripts } = require('./helpers');
const { createFakeBrowser, waitFor, sleep } = require('./fakeBrowser');
const { bootPanel } = require('./popup.test.js');

const SHARED = ['shared/messaging.js', 'shared/strings.js', 'shared/permissions.js', 'shared/seo/textStats.js', 'shared/seo/serpWidth.js', 'shared/seo/meta.js', 'shared/seo/httpHeaders.js', 'shared/seo/rawDoc.js', 'shared/queue.js', 'shared/seo/urlStatus.js', 'shared/urlList.js'];

const PAGE = `<html lang="pl"><head><title>Sklep — kategoria butów do biegania</title></head><body>
  <nav><a id="l-ok" href="/ok">OK</a><a id="l-404" href="/brak">Zepsuty</a><a id="l-head" href="/head405">HEAD 405</a></nav>
  <main><a id="l-redir" href="/stary">Stary adres</a><a id="l-404b" href="/brak#sekcja">Zepsuty 2</a>
  <a id="l-ext" href="https://partner.pl/oferta">Partner</a><a id="l-ext2" href="https://inny.pl/">Inny</a>
  <img id="img" src="/img/a.jpg" alt="But" width="10" height="10"></main></body></html>`;

const SITE = {
  'https://sklep.pl/kategoria': PAGE,
  'https://sklep.pl/ok': '<html><head><title>OK</title></head><body><h1>OK</h1></body></html>',
  'https://sklep.pl/head405': { html: '<html><head><title>G</title></head><body></body></html>', headStatus: 405 },
  'https://sklep.pl/stary': { redirect: '/nowy' },
  'https://sklep.pl/nowy': '<html><head><title>Nowy</title></head><body></body></html>',
  'https://sklep.pl/img/a.jpg': { body: 'JPEGDATA', headers: { 'content-type': 'image/jpeg', 'content-length': '20480' } },
  'https://partner.pl/oferta': { html: '<p>oferta</p>', headers: { 'x-robots-tag': 'noindex' } },
  'https://inny.pl/': { status: 503, html: 'awaria' },
};

module.exports = async function run() {
  suite('shared/queue.js — równoległość, odstęp per host, pauza, zatrzymanie');
  {
    const { IonSEO } = loadContentScripts('<p>x</p>', ['shared/queue.js']);
    let running = 0;
    let peak = 0;
    const starts = [];
    const items = ['https://a.pl/1', 'https://a.pl/2', 'https://b.pl/1', 'https://b.pl/2', 'https://c.pl/1'];
    const q = IonSEO.Queue.create(items, async (u) => {
      running++;
      peak = Math.max(peak, running);
      starts.push([u, Date.now()]);
      // v1.2.0: 40 ms (było 15) — przy 15 ms nakładanie się dwóch zadań zależało od
      // precyzji timerów pod obciążeniem (test niestabilny w pełnym przebiegu).
      await sleep(40);
      running--;
      return { ok: true, u };
    }, { concurrency: 2, delayMs: 60 });
    const out = await q.run();
    assertEqual(out.done, 5, 'wszystkie zadania wykonane');
    assertEqual(peak, 2, 'najwyżej 2 zadania naraz (concurrency)');
    const gap = (h) => { const ts = starts.filter(([u]) => u.includes(h)).map(([, t]) => t); return ts[1] - ts[0]; };
    assertTrue(gap('a.pl') >= 55 && gap('b.pl') >= 55, `odstęp ≥ delayMs między startami do tego samego hosta (a: ${gap('a.pl')} ms, b: ${gap('b.pl')} ms)`);
    assertDeepEqual(IonSEO.Queue.normalize({ concurrency: 9, delayMs: -5 }), { concurrency: 4, delayMs: 0 }, 'limity: 1–4 równoległe, odstęp ≥ 0');
    const seen = [];
    const q2 = IonSEO.Queue.create([1, 2, 3, 4, 5, 6].map((n) => `https://x.pl/${n}`), async (u) => { seen.push(u); await sleep(5); return { ok: true }; }, { concurrency: 1, delayMs: 0 });
    const p2 = q2.run();
    await sleep(8);
    q2.pause();
    const atPause = seen.length;
    await sleep(40);
    assertEqual(seen.length, atPause, 'pauza wstrzymuje kolejne zadania');
    q2.resume();
    await sleep(15);
    q2.cancel();
    const res2 = await p2;
    assertTrue(res2.cancelled && res2.done < 6, 'zatrzymanie kończy kolejkę przed końcem listy');
    const q3 = IonSEO.Queue.create(['https://y.pl/'], async () => { throw new Error('boom'); }, { onResult: (it, r) => seen.push(r) });
    await q3.run();
    assertEqual(seen.at(-1).error, 'exception', 'wyjątek workera → wynik {ok:false, error:"exception"}');
  }

  suite('shared/seo/urlStatus.js — HEAD → GET, kategorie, cele linków, wiersz listy URL');
  {
    const { IonSEO, window: w } = loadContentScripts('<p>x</p>', SHARED);
    const U = IonSEO.UrlStatus;
    assertDeepEqual([{ ok: true, status: 200 }, { ok: true, status: 405 }, { ok: true, status: 404 }, { ok: false, error: 'network' }, { ok: false, error: 'needs-permission' }].map(U.needsGetFallback), [false, true, true, true, false], 'GET po HEAD: tylko przy ≥ 400 albo błędzie sieci (nie przy braku zgody)');
    assertDeepEqual([{ ok: true, status: 200 }, { ok: true, status: 200, redirected: true }, { ok: true, status: 404 }, { ok: true, status: 503 }, { ok: false }, { ok: false, error: 'needs-permission' }].map(U.category), ['ok', 'redirect', 'client-error', 'server-error', 'network', 'blocked'], 'kategorie: ok / przekierowanie / 4xx / 5xx / sieć / bez zgody');
    const links = [
      { id: '0:1', kind: 'internal', abs: 'https://a.pl/x#top' },
      { id: '0:2', kind: 'internal', abs: 'https://a.pl/x' },
      { id: '0:3', kind: 'external', abs: 'https://b.pl/' },
      { id: '0:4', kind: 'other', abs: 'mailto:a@a.pl' },
    ];
    const ti = U.targets(links, { scope: 'internal' });
    assertTrue(ti.list.length === 1 && ti.list[0].count === 2 && ti.list[0].ids.join() === '0:1,0:2', 'cele: bez #fragmentu, unikalne, z id wystąpień; zakres „wewnętrzne”');
    assertEqual(U.targets(links, { scope: 'all' }).list.length, 2, 'zakres „wszystkie”: + zewnętrzne, bez mailto:');
    const many = Array.from({ length: 510 }, (_, i) => ({ id: `0:${i}`, kind: 'internal', abs: `https://a.pl/${i}` }));
    const tm = U.targets(many, {});
    assertTrue(tm.list.length === 500 && tm.skipped === 10, 'limit 500 celów, nadmiar policzony (nie po cichu)');
    const sum = U.summarize([
      { target: { ids: ['0:1'] }, result: U.describe({ ok: true, status: 404, url: 'https://a.pl/1' }) },
      { target: { ids: ['0:2', '0:3'] }, result: U.describe({ ok: true, status: 200, url: 'https://a.pl/2', finalUrl: 'https://a.pl/3', redirected: true }) },
      { target: { ids: ['0:4'] }, result: U.describe({ ok: false, error: 'needs-permission', origin: 'https://b.pl/*', url: 'https://b.pl/' }) },
    ]);
    assertDeepEqual(sum.brokenIds, ['0:1'], 'zepsute: id wystąpień do podświetlenia');
    assertDeepEqual(sum.blockedOrigins, ['https://b.pl/*'], 'domeny bez zgody do JEDNEGO okna');
    assertDeepEqual(sum.findings.map((f) => f.id), ['links-broken', 'links-redirect', 'links-blocked'], 'problemy: zepsute, przekierowania, bez zgody');
    const html = '<html><head><title> Buty  damskie </title><meta name="robots" content="noindex"><link rel="canonical" href="https://a.pl/inny"></head><body><h1>Buty</h1><p>Treść</p></body></html>';
    const row = U.pageRow({ ok: true, url: 'https://a.pl/b', finalUrl: 'https://a.pl/b', status: 200, headers: { 'content-type': 'text/html', 'x-robots-tag': 'googlebot: nofollow' }, text: html, ms: 12 }, 'https://a.pl/b', w.DOMParser);
    assertEqual(row.title, 'Buty damskie', 'wiersz: title z surowego HTML (znormalizowane spacje)');
    assertTrue(row.canonicalStatus === 'other' && row.canonical === 'https://a.pl/inny', 'wiersz: canonical na inny adres');
    assertTrue(row.verdict === 'noindex' && row.reasons.includes('noindex-meta') && row.reasons.includes('canonical-other'), 'werdykt: noindex (meta) przed canonical');
    assertEqual(row.xRobots, 'googlebot: nofollow', 'X-Robots-Tag z nagłówka');
    const r404 = U.pageRow({ ok: true, url: 'https://a.pl/c', finalUrl: 'https://a.pl/c', status: 404, headers: { 'content-type': 'text/html' }, text: '<title>404</title>' }, 'https://a.pl/c', w.DOMParser);
    assertEqual(r404.verdict, 'not-found', 'status ≥ 400 → błąd HTTP');
    const rx = U.pageRow({ ok: true, url: 'https://a.pl/d', finalUrl: 'https://a.pl/d', status: 200, headers: { 'content-type': 'text/html', 'x-robots-tag': 'noindex' }, text: '<title>x</title>' }, 'https://a.pl/d', w.DOMParser);
    assertEqual(rx.verdict, 'noindex', 'X-Robots-Tag: noindex → noindex');
    assertEqual(U.pageRow({ ok: false, error: 'needs-permission' }, 'https://z.pl/').verdict, 'blocked', 'brak zgody → „bez zgody” (bez żądania)');
  }

  suite('shared/urlList.js — port z IonScrape (walidacja, duplikaty, CSV, domeny)');
  {
    const { IonSEO } = loadContentScripts('<p>x</p>', SHARED);
    const L = IonSEO.UrlList;
    const p = L.parseList('url\nhttps://A.pl/x?b=2&a=1\nhttps://a.pl/x/?a=1&b=2\n# komentarz\n\nftp://a.pl/\nwww.b.pl/\nhttps://user:pw@c.pl/\nhttps://b.pl/y#frag\tkolumna2\nhttps://a.pl/ma spację');
    assertDeepEqual(p.urls, ['https://a.pl/x?b=2&a=1', 'https://b.pl/y', 'https://a.pl/ma'], 'adresy: host małymi literami, bez #, druga kolumna (tabulator / spacja przy wklejaniu) pominięta');
    assertTrue(p.header && p.duplicates === 1 && p.comments === 1 && p.blank === 1, 'nagłówek „url”, duplikat (kolejność parametrów, końcowy /), komentarz, pusta linia');
    assertDeepEqual(p.rejected.map((r) => r.reason), ['nieobsługiwany protokół „ftp”', 'brak http:// albo https://', 'login lub hasło w adresie'], 'odrzucone z powodem (PL ze strings.js)');
    assertDeepEqual(p.origins, [{ origin: 'https://a.pl/*', count: 2 }, { origin: 'https://b.pl/*', count: 1 }], 'domeny do jednego okna zgody (z liczbą adresów)');
    assertEqual(L.parseList('"https://a.pl/ma spację"', { format: 'csv' }).rejected[0].reason, 'spacja w adresie', 'CSV: spacja w adresie → odrzucony z powodem');
    const csv = L.parseList('"adres";"tytuł"\n"https://d.pl/1";"A"\nhttps://d.pl/2;B', { format: 'csv' });
    assertDeepEqual(csv.urls, ['https://d.pl/1', 'https://d.pl/2'], 'CSV: pierwsza kolumna, separator „;” z pierwszej linii, cudzysłowy');
    const big = L.parseList(Array.from({ length: 505 }, (_, i) => `https://e.pl/${i}`).join('\n'));
    assertTrue(big.urls.length === 500 && big.overLimit === 5, 'limit 500 adresów, nadmiar odrzucony z powodem');
  }

  suite('Panel — statusy linków (F-LNK-02): wewnętrzne bez zgody, zewnętrzne jednym oknem');
  {
    const browser = createFakeBrowser({ pages: SITE });
    const tabId = await browser.openTab('https://sklep.pl/kategoria');
    browser.grantActiveTab(tabId);
    const { doc, P, blobs, readBlob } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza z grantu activeTab');
    assertEqual(P.state.access, 'temporary', 'dostęp jednorazowy (bez zgody na sklep.pl)');
    const before = browser.fetchLog.length;
    assertEqual(before, 0, 'bez kliknięcia zero żądań');
    P.switchView('links');
    doc.getElementById('btn-lst-run').click();
    assertTrue(await waitFor(() => P.linkStatusFor() && P.linkStatusFor().summary, 5000), 'Sprawdź statusy → wyniki');
    const log = browser.fetchLog.slice(before);
    assertTrue(log.every((f) => f.from === 'https://sklep.pl' && f.init.credentials === 'omit'), 'wewnętrzne: z content scriptu (origin strony), bez cookies');
    assertTrue(log.filter((f) => f.url === 'https://sklep.pl/ok').map((f) => f.init.method).join() === 'HEAD', 'działający adres: jedno żądanie HEAD');
    assertEqual(log.filter((f) => f.url === 'https://sklep.pl/head405').map((f) => f.init.method).join(), 'HEAD,GET', 'HEAD 405 → potwierdzenie GET-em');
    assertEqual(log.filter((f) => f.url.startsWith('https://sklep.pl/brak')).length, 2, '/brak i /brak#sekcja = jeden cel (HEAD + GET)');
    const s = P.linkStatusFor();
    const cat = Object.fromEntries(s.rows.map((r) => [r.target.url.replace('https://sklep.pl', ''), r.result.category]));
    assertDeepEqual(cat, { '/ok': 'ok', '/brak': 'client-error', '/head405': 'ok', '/stary': 'redirect' }, 'kategorie: ok, 404, HEAD 405 → GET 200, przekierowanie');
    assertTrue(!log.some((f) => /partner|inny/.test(f.url)), 'zakres „wewnętrzne”: zero żądań do innych domen');
    assertTrue(doc.getElementById('lst-chips').textContent.includes('Błąd 4xx: 1'), 'podsumowanie w panelu');
    assertTrue([...doc.querySelectorAll('#lst-findings li')].some((li) => li.textContent.includes('Zepsute linki: 1 adresów (2 wystąpień)')), 'problem: zepsute linki z liczbą wystąpień');
    doc.getElementById('links-hl-kind').value = 'broken';
    doc.getElementById('btn-links-highlight').click();
    const tw = browser.tabWindow(tabId);
    assertTrue(await waitFor(() => tw.IonSEO.Highlighter.state().counts.links === 2), 'podświetlenie „Zepsute” → 2 wystąpienia /brak na stronie');
    await P.clearHighlight();

    doc.getElementById('lst-scope').value = 'all';
    const before2 = browser.fetchLog.length;
    doc.getElementById('btn-lst-run').click();
    assertTrue(await waitFor(() => P.linkStatusFor() && P.linkStatusFor().summary && P.linkStatusFor().scope === 'all', 5000), 'zakres „wszystkie” → wyniki');
    assertTrue(!browser.fetchLog.slice(before2).some((f) => /partner|inny/.test(f.url)), 'domeny zewnętrzne bez zgody: zero żądań');
    assertTrue(!doc.getElementById('lst-permission').classList.contains('ion-hidden') && doc.getElementById('lst-permission-text').textContent.includes('partner.pl, inny.pl'), 'baner: 2 domeny bez zgody');
    const reqBefore = browser.stats.permissionRequests.length;
    doc.getElementById('btn-lst-allow').click();
    assertTrue(await waitFor(() => P.linkStatusFor().rows.every((r) => r.result.category !== 'blocked'), 5000), 'po zgodzie sprawdzone zablokowane cele');
    assertEqual(browser.stats.permissionRequests.length, reqBefore + 1, 'JEDNO okno zgody na wszystkie domeny');
    assertDeepEqual(browser.stats.permissionRequests.at(-1).sort(), ['https://inny.pl/*', 'https://partner.pl/*'], 'okno zgody: dokładnie domeny zablokowanych celów');
    const ext = browser.fetchLog.filter((f) => /partner|inny/.test(f.url));
    assertTrue(ext.every((f) => f.from === 'panel' && f.init.credentials === 'omit'), 'zewnętrzne: z panelu po zgodzie, bez cookies');
    const cat2 = Object.fromEntries(P.linkStatusFor().rows.map((r) => [r.target.url, r.result.category]));
    assertTrue(cat2['https://partner.pl/oferta'] === 'ok' && cat2['https://inny.pl/'] === 'server-error', 'partner 200, inny 503 (HEAD + GET)');
    doc.querySelector('[data-export-bar="linkStatus"] [data-format="csv"]').click();
    assertTrue(await waitFor(() => blobs.length === 1), 'eksport CSV statusów');
    const csv = await readBlob(blobs[0]);
    assertTrue(csv.includes('https://inny.pl/') && csv.includes('Błąd 5xx') && csv.includes(';503;'), 'CSV: adres, status, kategoria');

    suite('Panel — PPM „Sprawdź ten link / obraz”, „Śledź przekierowania linku”');
    const n0 = browser.fetchLog.length;
    await P.handleMenuAction({ id: 'c1', kind: 'check-image', tabId, srcUrl: 'https://sklep.pl/img/a.jpg', at: Date.now() });
    assertTrue(await waitFor(() => P.state.urlCheck && P.state.urlCheck.result), 'obraz sprawdzony');
    assertEqual(P.state.view, 'element', 'karta „Sprawdzenie obrazu” w zakładce Element');
    const res = doc.getElementById('urlcheck-result').textContent;
    assertTrue(res.includes('200') && res.includes('image/jpeg') && res.includes('20 KB'), 'status, typ i rozmiar z nagłówków HEAD', res);
    assertTrue(doc.getElementById('urlcheck-onpage').textContent.includes('But'), 'dane obrazu z analizy (alt)');
    assertEqual(browser.fetchLog.slice(n0).map((f) => f.init.method).join(), 'HEAD', 'jedno żądanie HEAD');
    await P.handleMenuAction({ id: 'c2', kind: 'trace-link', tabId, linkUrl: 'https://sklep.pl/stary', at: Date.now() });
    assertTrue(await waitFor(() => P.state.urlCheck.kind === 'trace-link' && P.state.urlCheck.result), 'przekierowanie sprawdzone');
    assertTrue(doc.getElementById('urlcheck-result').textContent.includes('https://sklep.pl/nowy') && !doc.getElementById('urlcheck-trace-note').classList.contains('ion-hidden'), 'adres końcowy + uczciwa uwaga o hopach (ADV v0.6)');
    assertTrue(doc.getElementById('urlcheck-onpage').textContent.includes('Stary adres'), 'link na stronie: anchor');
    await P.handleMenuAction({ id: 'c3', kind: 'check-link', tabId, linkUrl: 'javascript:void(0)', at: Date.now() });
    assertTrue(doc.getElementById('urlcheck-status').textContent.includes('To nie jest adres http(s)'), 'javascript: → bez żądania, komunikat');
  }

  suite('Panel — Lista URL (F-HTTP-05): jedno okno zgody, kolejka, pauza, ponów, eksport');
  {
    const pages = Object.assign({}, SITE, {
      'https://blog.pl/a': '<html><head><title>Artykuł A</title><link rel="canonical" href="https://blog.pl/a"></head><body><h1>A</h1></body></html>',
      'https://blog.pl/b': { html: '<html><head><title>B</title></head><body><h1>B1</h1><h1>B2</h1></body></html>', headers: { 'x-robots-tag': 'noindex' } },
    });
    const browser = createFakeBrowser({ pages, granted: ['https://sklep.pl/*'] });
    await browser.openTab('https://sklep.pl/kategoria');
    const { doc, P, blobs, readBlob } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('batch');
    doc.getElementById('batch-input').value = 'https://sklep.pl/ok\nhttps://sklep.pl/stary\nhttps://sklep.pl/brak\nhttps://blog.pl/a\nhttps://blog.pl/b\nhttps://inny.pl/\nnie-adres';
    doc.getElementById('btn-batch-parse').click();
    assertTrue(await waitFor(() => !doc.getElementById('batch-permission').classList.contains('ion-hidden')), 'po wczytaniu: baner domen bez zgody');
    assertTrue(doc.getElementById('batch-parse-info').textContent.includes('Adresy: 6 · domeny: 3') && doc.getElementById('batch-rejected').textContent.includes('nie-adres'), 'podsumowanie listy + odrzucony wpis z linią');
    assertTrue(doc.getElementById('batch-permission-text').textContent.includes('blog.pl, inny.pl'), 'brak zgody: blog.pl i inny.pl (sklep.pl — karta z dostępem)');
    const reqBefore = browser.stats.permissionRequests.length;
    doc.getElementById('btn-batch-allow').click();
    assertTrue(await waitFor(() => doc.getElementById('batch-permission').classList.contains('ion-hidden')), 'po zgodzie baner znika');
    assertEqual(browser.stats.permissionRequests.length, reqBefore + 1, 'JEDNO okno zgody na wszystkie domeny listy');
    assertEqual(browser.fetchLog.length, 0, 'wczytanie listy i zgoda bez żądań');
    doc.getElementById('batch-concurrency').value = '2';
    doc.getElementById('batch-delay').value = '0';
    doc.getElementById('btn-batch-start').click();
    assertTrue(await waitFor(() => P.batch.rows.length === 6 && !P.batch.running, 5000), 'lista sprawdzona (6 adresów)');
    const byUrl = Object.fromEntries(P.batch.rows.map((r) => [r.url, r]));
    assertEqual(byUrl['https://sklep.pl/stary'].verdict, 'redirect', '301 → przekierowanie, adres końcowy');
    assertEqual(byUrl['https://sklep.pl/stary'].finalUrl, 'https://sklep.pl/nowy', 'adres końcowy');
    assertEqual(byUrl['https://sklep.pl/brak'].verdict, 'not-found', '404 → błąd HTTP');
    assertTrue(byUrl['https://blog.pl/a'].verdict === 'indexable' && byUrl['https://blog.pl/a'].canonicalStatus === 'self', 'blog.pl/a indeksowalny, canonical self');
    assertTrue(byUrl['https://blog.pl/b'].verdict === 'noindex' && byUrl['https://blog.pl/b'].h1.length === 2, 'blog.pl/b: X-Robots-Tag noindex, dwa H1');
    assertEqual(byUrl['https://inny.pl/'].verdict, 'not-found', 'inny.pl 503');
    assertTrue(browser.fetchLog.every((f) => f.init.credentials === 'omit' && f.init.method === 'GET'), 'lista: GET bez cookies');
    assertTrue(browser.fetchLog.filter((f) => f.url.startsWith('https://sklep.pl')).every((f) => f.from === 'https://sklep.pl') && browser.fetchLog.filter((f) => f.url.startsWith('https://blog.pl')).every((f) => f.from === 'panel'), 'ta sama domena przez content script, inne z panelu');
    assertTrue(P.batch.rows.every((r) => !('text' in r)), 'w wierszach nie ma HTML (pamięć)');
    assertEqual(doc.querySelectorAll('#batch-table tbody tr').length, 6, 'tabela wyników');
    doc.getElementById('batch-filter').value = 'errors';
    doc.getElementById('batch-filter').dispatchEvent(new doc.defaultView.Event('change'));
    assertEqual(doc.querySelectorAll('#batch-table tbody tr').length, 2, 'filtr „Błędy”: 404 i 503');
    doc.querySelector('[data-export-bar="batch"] [data-format="xlsx"]').click();
    assertTrue(await waitFor(() => blobs.length === 1), 'eksport XLSX listy');
    assertTrue(/lista-url/.test(browser.stats.downloads[0].filename), 'nazwa pliku „lista-url”', browser.stats.downloads[0].filename);
    // Pauza w trakcie i „Ponów nieudane”.
    browser.revoke('https://inny.pl/*');
    doc.getElementById('batch-delay').value = '1000';
    doc.getElementById('batch-concurrency').value = '1';
    const prevQueue = P.batch.queue;
    const p = P.batchRun(['https://blog.pl/a', 'https://blog.pl/b', 'https://inny.pl/']);
    // v1.6.2 (WK-09): pauza po pierwszym wyniku NOWEJ kolejki (stan, nie zegar) — następne żądanie czeka jeszcze 1000 ms, więc pauza zdąży przed nim nawet pod obciążeniem.
    assertTrue(await waitFor(() => P.batch.queue && P.batch.queue !== prevQueue && P.batch.queue.state().done >= 1, 15000), 'pierwszy wynik listy przed pauzą');
    doc.getElementById('btn-batch-pause').click();
    const pausedAt = P.batch.rows.length;
    await sleep(250);
    assertTrue(P.batch.rows.length === pausedAt && !doc.getElementById('btn-batch-resume').classList.contains('ion-hidden'), 'pauza: brak nowych wyników, widoczne „Wznów”');
    doc.getElementById('btn-batch-stop').click();
    await p;
    assertTrue(!P.batch.running, 'zatrzymanie kończy listę');
    doc.getElementById('batch-delay').value = '0';
    await P.batchRun(['https://inny.pl/']);
    assertEqual(P.batch.rows[0].verdict, 'blocked', 'cofnięta zgoda → „bez zgody”, bez żądania');
    assertTrue(!doc.getElementById('btn-batch-retry').classList.contains('ion-hidden'), 'widoczne „Ponów nieudane”');
    browser.grant('https://inny.pl/*');
    doc.getElementById('btn-batch-retry').click();
    assertTrue(await waitFor(() => P.batch.rows[0].verdict === 'not-found' && !P.batch.running), 'ponowienie po zgodzie podmienia wiersz');
    const csvBtn = doc.querySelector('[data-export-bar="batch"] [data-format="csv"]');
    csvBtn.click();
    assertTrue(await waitFor(() => blobs.length === 2), 'eksport CSV');
    assertTrue((await readBlob(blobs[1])).includes('https://inny.pl/'), 'CSV listy');
  }
};
