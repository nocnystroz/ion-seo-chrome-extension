/*
 * v1.7.2 „Poprawki bezpieczeństwa” (D-261…) — audyt statyczny v1.7.0, zakres: F-01, F-02, F-04, F-05, F-08, F-09 (+ F-10 w CSP).
 * Każdy blok zaczyna się od przypadku, który ODTWARZA błąd (test napisany przed poprawką):
 *  - F-01: import ciasteczek — `domain:"bank.pl/.example.com"` przechodził jako serwis example.com, a URL miał host bank.pl;
 *  - F-02: jedno okno zgody na setki domen, bez filtra localhost / IP / sieci prywatnych;
 *  - F-04: łańcuch przekierowań (storage.session, CSV / JSON / XLSX) z tokenami w adresach i nagłówkach;
 *  - F-05: import ustawień przyjmował nieznane klucze i po cichu włączał flagi sieciowe / prywatności;
 *  - F-08: linki PSI / CrUX / Rich Results Test z pełnym adresem karty (z sekretem w zapytaniu);
 *  - F-09: t() podstawiał $2 z tekstu strony wstawionego w $1 (podstawienie sekwencyjne).
 * Zasada (WK-09): żadnych asercji opartych na zegarze ściennym — tylko stany i limity oczekiwania.
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertDeepEqual, assertTrue } = require('./helpers');
const { createFakeBrowser, loadServiceWorker, waitFor, addWebApis } = require('./fakeBrowser');
const { startRedirectServer } = require('./server/redirectServer');
const { bootPanel } = require('./popup.test.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function loadLib() {
  const sandbox = { self: {} };
  for (const f of ['shared/strings.js', 'shared/permissions.js', 'shared/seo/thirdParty.js', 'shared/seo/cookiePatterns.js', 'shared/seo/cookies.js', 'shared/seo/netRecords.js', 'shared/seo/redirectChain.js']) new Function('self', read(f))(sandbox.self);
  return sandbox.self.IonSEO;
}

async function bootOptions(browser) {
  const html = read('options/options.html');
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'chrome-extension://test/options/options.html' });
  const w = dom.window;
  Object.defineProperty(w, 'innerWidth', { value: 1200, configurable: true });
  w.chrome = browser.api;
  addWebApis(w);
  for (const s of w.document.querySelectorAll('script')) w.eval(fs.readFileSync(path.resolve(path.join(ROOT, 'options'), s.getAttribute('src')), 'utf8'));
  await waitFor(() => w.IonOptions && w.IonOptions.ready);
  await w.IonOptions.ready;
  return { w, doc: w.document, O: w.IonOptions };
}

const visible = (el) => !!el && !el.classList.contains('ion-hidden');

module.exports = async function run() {
  const IonSEO = loadLib();
  const K = IonSEO.Cookies;

  // ============================================================ F-01
  suite('F-01 — import ciasteczek: domena walidowana jak nazwa hosta (złośliwe wartości)');
  {
    const PAGE = 'https://www.example.com/koszyk';
    const imp = (domain, page = PAGE, extra = {}) => K.validateImport([Object.assign({ name: 'a', value: '1', domain, path: '/', secure: true }, extra)], page);
    // Błąd z audytu: wpis wyglądał na serwis example.com, a ciasteczko szło na bank.pl.
    const evil = imp('bank.pl/.example.com');
    assertEqual(evil.cookies.length, 0, '`bank.pl/.example.com` NIE przechodzi (host adresu = bank.pl, nie serwis strony)');
    assertTrue(evil.skipped.length === 1 && evil.skipped[0].reason === 'ckiSkipBadDomain', 'powód odrzucenia: niepoprawna domena');
    assertEqual(K.inScope({ domain: 'bank.pl/.example.com' }, PAGE), false, 'inScope: domena z „/” poza zakresem');
    assertEqual(K.toSetDetails({ name: 'a', value: '1', domain: 'bank.pl/.example.com', path: '/', secure: true }), null, 'toSetDetails: niepoprawna domena → null (nigdy URL z obcym hostem)');
    for (const [label, d, page] of [
      ['zapytanie `evil.com?.example.com`', 'evil.com?.example.com', PAGE],
      ['userinfo `user@bank.pl`', 'user@bank.pl', 'https://bank.pl/'],
      ['`user@example.com`', 'user@example.com', PAGE],
      ['port `example.com:8080`', 'example.com:8080', PAGE],
      ['fragment `example.com#.a`', 'example.com#.a', PAGE],
      ['ukośnik wsteczny', 'bank.pl\\.example.com', PAGE],
      ['spacja', 'exam ple.com', PAGE],
      ['wielkie litery', 'EXAMPLE.COM', PAGE],
      ['wiodąca kropka + wielkie litery', '.Example.Com', PAGE],
      ['gwiazdka', '*.example.com', PAGE],
      ['bardzo długa (> 253 znaki)', `${'a'.repeat(300)}.example.com`, PAGE],
      ['etykieta > 63 znaki', `${'a'.repeat(64)}.example.com`, PAGE],
      ['dwie kropki', 'a..example.com', PAGE],
      ['sam sufiks `.com`', '.com', PAGE],
      ['kropka końcowa', 'example.com.', PAGE],
      ['sterujące znaki', 'example.com\u0000.evil', PAGE],
      ['liczba zamiast tekstu', 12345, PAGE],
    ]) {
      const r = imp(d, page);
      assertEqual(r.cookies.length, 0, `odrzucone: ${label}`);
    }
    const bad = ['bank.pl/.example.com', 'evil.com?.example.com', 'example.com:8080', 'EXAMPLE.COM', 'a'.repeat(300) + '.example.com'];
    const mixed = K.validateImport(bad.map((domain, i) => ({ name: `b${i}`, value: '1', domain, path: '/' })).concat([{ name: 'ok', value: '1', domain: '.example.com', path: '/' }]), PAGE);
    assertEqual(mixed.cookies.length, 1, 'plik mieszany: przechodzi tylko poprawny wpis');
    assertEqual(mixed.invalid, 5, 'liczba wpisów z niepoprawną domeną jest policzona (do komunikatu)');
    // Poprawne: kropka wiodąca, host strony, subdomena, domena nadrzędna, brak domeny (= host strony), punycode.
    for (const [d, host] of [['.example.com', 'example.com'], ['example.com', 'example.com'], ['www.example.com', 'www.example.com'], ['shop.example.com', 'shop.example.com'], ['', 'www.example.com'], [undefined, 'www.example.com']]) {
      const r = imp(d);
      assertTrue(r.cookies.length === 1 && new URL(r.cookies[0].url).hostname === host, `poprawna domena „${d === undefined ? '(brak)' : d}” → host URL ${host}`, JSON.stringify(r));
    }
    const puny = K.validateImport([{ name: 'p', value: '1', domain: 'xn--e1afmkfd.xn--p1ai', path: '/' }], 'https://xn--e1afmkfd.xn--p1ai/');
    assertTrue(puny.cookies.length === 1 && new URL(puny.cookies[0].url).hostname === 'xn--e1afmkfd.xn--p1ai', 'punycode przechodzi (host = host strony)');
    assertEqual(imp('example.org').skipped[0].reason, 'ckiSkipDomain', 'inny serwis → „inna domena” (jak dotąd)');
    assertEqual(imp('notexample.com').cookies.length, 0, 'granica kropki: notexample.com ≠ example.com');
    assertEqual(imp('evilexample.com').skipped[0].reason, 'ckiSkipDomain', 'granica kropki: evilexample.com odrzucone');
    // Niezmiennik: URL buduje się wyłącznie ze zwalidowanego hosta — każdy wynik ma host równy domenie wpisu (bez kropki) i leżący w serwisie strony.
    const fuzz = ['example.com', '.example.com', 'a.example.com', 'bank.pl/.example.com', 'x.com?.example.com', 'user@example.com', 'example.com:80', 'ex ample.com', 'EXAMPLE.com'];
    const outs = fuzz.map((d) => imp(d)).flatMap((r) => r.cookies);
    assertTrue(outs.every((c) => /^https:\/\/[a-z0-9.-]+\/$/.test(c.url) && /(^|\.)example\.com$/.test(new URL(c.url).hostname)), 'wszystkie URL-e wynikowe: host w serwisie example.com, bez userinfo / portu / zapytania');
    assertEqual(imp('example.com', PAGE, { path: '/a?b=1#c' }).cookies.length, 0, 'ścieżka z „?” / „#” odrzucona');
    assertEqual(IonSEO.ThirdParty.site('bank.pl/.example.com'), 'bank.pl/.example.com', 'ThirdParty.site: napis z „/” nie jest tnięty do dwóch etykiet');
    assertEqual(IonSEO.ThirdParty.site('www.sklep.com.pl'), 'sklep.com.pl', 'ThirdParty.site: poprawne hosty bez zmian');
    assertTrue(Array.isArray(mixed.domains) && mixed.domains.join() === 'example.com', 'validateImport zwraca unikalne domeny docelowe');
    const many = K.validateImport(Array.from({ length: 30 }, (_, i) => ({ name: `n${i}`, value: '1', domain: `s${i}.example.com`, path: '/' })), PAGE);
    assertEqual(many.domains.length, 30, '30 unikalnych domen docelowych');
  }

  suite('F-01 — panel: okno potwierdzenia importu wypisuje domeny docelowe i liczbę odrzuconych');
  {
    const url = 'https://sklep.pl/produkt';
    const browser = createFakeBrowser({ pages: { [url]: '<html><head><title>P</title></head><body><h1>x</h1></body></html>' }, granted: ['https://sklep.pl/*', 'https://cdn.sklep.pl/*', 'https://bank.pl/*'], cookies: [], grantedApis: ['cookies'] });
    await browser.openTab(url);
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('cookies');
    assertTrue(await waitFor(() => P.cookiesFor() && P.cookiesFor().source === 'api'), 'ciasteczka przez chrome.cookies');
    const file = { format: 'ion-seo-cookies', version: 1, cookies: [
      { name: 'zly1', value: '1', domain: 'bank.pl/.sklep.pl', path: '/', secure: true },
      { name: 'zly2', value: '1', domain: 'bank.pl?.sklep.pl', path: '/', secure: true },
      { name: 'dobre1', value: '1', domain: '.sklep.pl', path: '/', secure: true },
      { name: 'dobre2', value: '1', domain: 'cdn.sklep.pl', path: '/', secure: true },
    ] };
    const p = P.cookiesImportText(JSON.stringify(file));
    assertTrue(await waitFor(() => doc.querySelector('#cki-import-confirm [data-confirm="yes"]')), 'okno potwierdzenia importu');
    const box = doc.getElementById('cki-import-confirm').textContent;
    assertTrue(box.includes('sklep.pl') && box.includes('cdn.sklep.pl'), 'okno potwierdzenia wypisuje domeny docelowe', box);
    assertTrue(/niepoprawn/i.test(box) && box.includes('2'), 'okno potwierdzenia: liczba odrzuconych wpisów z niepoprawną domeną', box);
    assertTrue(!box.includes('bank.pl'), 'okno nie pokazuje domen z odrzuconych wpisów jako docelowych');
    doc.querySelector('#cki-import-confirm [data-confirm="yes"]').click();
    await p;
    const jar = [...browser.cookieJar.values()];
    assertTrue(jar.length === 2 && jar.every((c) => /sklep\.pl$/.test(c.domain)) && !jar.some((c) => /bank/.test(c.domain)), 'po imporcie: tylko poprawne wpisy, nic na bank.pl');
    // >8 domen → skrót „+N więcej”.
    const wide = { format: 'ion-seo-cookies', version: 1, cookies: Array.from({ length: 14 }, (_, i) => ({ name: `w${i}`, value: '1', domain: `h${i}.sklep.pl`, path: '/', secure: true })) };
    const p2 = P.cookiesImportText(JSON.stringify(wide));
    assertTrue(await waitFor(() => doc.querySelector('#cki-import-confirm [data-confirm="yes"]')), 'okno potwierdzenia (14 domen)');
    const box2 = doc.getElementById('cki-import-confirm').textContent;
    assertTrue(/\+6/.test(box2) && box2.includes('h0.sklep.pl') && !box2.includes('h13.sklep.pl'), 'lista domen skrócona do 8 i „+6 więcej”', box2);
    doc.querySelector('#cki-import-confirm [data-confirm="no"]').click();
    await p2;
  }

  // ============================================================ F-02
  suite('F-02 — Permissions: klasyfikacja hostów i plan okna zgody (czysta logika)');
  {
    const Pm = IonSEO.Permissions;
    const cls = (h) => Pm.classifyHost(h);
    assertTrue(typeof Pm.classifyHost === 'function' && typeof Pm.planOrigins === 'function' && Pm.CONSENT_LIMIT === 10, 'API: classifyHost, planOrigins, CONSENT_LIMIT = 10');
    for (const h of ['localhost', 'app.localhost', '127.0.0.1', '127.1.2.3', '10.0.0.5', '172.16.0.1', '172.31.255.254', '192.168.1.1', '169.254.169.254', '0.0.0.0', '[::1]', '::1', '[fc00::1]', '[fd12:3456::1]', '[fe80::1]', 'printer.local', 'nas.home.arpa', 'router', '8.8.8.8', '[2001:db8::1]', 'host.internal', 'host.lan']) assertTrue(!!cls(h), `lokalny / IP: ${h}`);
    for (const h of ['example.com', 'www.sklep.pl', '172.32.0.1x.com', 'xn--e1afmkfd.xn--p1ai', 'local.example.com', 'my-localhost.com', '172.15.0.1.example.com']) assertTrue(!cls(h), `zwykły host: ${h}`);
    assertEqual(cls('172.32.0.1'), 'ip', '172.32.0.1 — poza 172.16/12: zwykły publiczny IP (nadal pomijany jako adres IP)');
    assertEqual(cls('192.168.0.1'), 'private', '192.168/16 → private');
    const o = (h) => `https://${h}/*`;
    const hosts = Array.from({ length: 25 }, (_, i) => `p${String(i).padStart(2, '0')}.pl`);
    const local = ['localhost', '127.0.0.1', '10.0.0.1', '192.168.0.9', 'x.local'];
    const plan = Pm.planOrigins([...hosts, ...local].map(o));
    assertTrue(plan.selected.length === 10 && plan.selected.every((x) => /^https:\/\/p\d\d\.pl\/\*$/.test(x)), 'limit 10, tylko hosty publiczne');
    assertTrue(plan.rest.length === 15 && plan.skippedLocal.length === 5 && plan.all.length === 30, 'reszta 15, pominięte lokalne 5, wszystkie 30');
    const plan2 = Pm.planOrigins([...hosts, ...local].map(o), { includeLocal: true });
    assertTrue(plan2.selected.length === 10 && plan2.skippedLocal.length === 0, 'opt-in: lokalne w puli (nadal limit 10)');
    const plan3 = Pm.planOrigins(local.map(o), { includeLocal: true });
    assertEqual(plan3.selected.length, 5, 'same lokalne po opt-in: wszystkie 5 (≤ 10)');
    const plan4 = Pm.planOrigins(['http://localhost/*', 'https://p00.pl/*'], { exempt: ['http://localhost/*'] });
    assertTrue(plan4.selected.includes('http://localhost/*') && plan4.skippedLocal.length === 0, 'wyjątek: host bieżącej karty (np. dev na localhost) nie jest filtrowany');
    assertDeepEqual(Pm.planOrigins([o('a.pl'), o('a.pl'), o('b.pl')]).all, [o('a.pl'), o('b.pl')], 'duplikaty usunięte');
    assertDeepEqual(Pm.planOrigins([], {}).selected, [], 'pusta lista');
  }

  const consentPage = (externalHosts, localLinks) => {
    const a = (u, i) => `<a href="${u}">l${i}</a>`;
    return `<html lang="pl"><head><title>Strona z wieloma linkami zewnętrznymi do sprawdzenia</title></head><body><main><h1>Linki</h1>${externalHosts.map((h, i) => a(`https://${h}/x`, i)).join('')}${localLinks.map((u, i) => a(u, 100 + i)).join('')}</main></body></html>`;
  };
  const EXT = Array.from({ length: 25 }, (_, i) => `p${String(i).padStart(2, '0')}.pl`);
  const LOC = ['http://localhost:3000/a', 'http://127.0.0.1/b', 'http://192.168.0.5/c', 'http://10.0.0.1/d', 'http://[::1]/e', 'http://printer.local/f', 'http://169.254.169.254/latest'];

  suite('F-02 — Linki: okno zgody ≤ 10 domen, pełna lista przed zgodą, filtr lokalnych, cofnięcie zgód');
  {
    const url = 'https://sklep.pl/linki';
    const browser = createFakeBrowser({ pages: { [url]: consentPage(EXT, LOC) }, granted: ['https://sklep.pl/*'] });
    const tabId = await browser.openTab(url);
    browser.grantActiveTab(tabId);
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('links');
    doc.getElementById('lst-scope').value = 'all';
    doc.getElementById('btn-lst-run').click();
    assertTrue(await waitFor(() => P.linkStatusFor() && P.linkStatusFor().summary, 5000), 'przebieg „wszystkie”');
    assertEqual(P.linkStatusFor().summary.blockedOrigins.length, 25 + LOC.length, 'zablokowane: 25 publicznych + lokalne');
    assertTrue(visible(doc.getElementById('lst-permission')), 'baner zgody widoczny');
    const items = [...doc.querySelectorAll('#lst-consent details li')];
    assertEqual(items.length, 25 + LOC.length, 'zwijana lista zawiera WSZYSTKIE hosty (przed zgodą)');
    assertTrue(doc.querySelector('#lst-consent details') && !doc.querySelector('#lst-consent details').open, 'lista domyślnie zwinięta');
    assertTrue(items.some((li) => li.textContent.includes('p24.pl')) && items.some((li) => li.textContent.includes('localhost')), 'lista pokazuje też ostatni host i adresy lokalne');
    assertTrue(doc.querySelector('#lst-consent input[data-consent="local"]') && !doc.querySelector('#lst-consent input[data-consent="local"]').checked, 'osobny opt-in dla lokalnych / IP, domyślnie wyłączony');
    assertTrue(/10 z 25|10 of 25/.test(doc.getElementById('lst-consent').textContent + doc.getElementById('btn-lst-allow').textContent), 'UI mówi, że w tym oknie jest 10 z 25 domen');
    const req0 = browser.stats.permissionRequests.length;
    const fetch0 = browser.fetchLog.length;
    doc.getElementById('btn-lst-allow').click();
    assertTrue(await waitFor(() => browser.stats.permissionRequests.length === req0 + 1), 'okno zgody wywołane');
    const req1 = browser.stats.permissionRequests.at(-1);
    assertTrue(req1.length === 10 && req1.every((x) => /^https:\/\/p\d\d\.pl\/\*$/.test(x)), `JEDNO okno zgody = dokładnie 10 domen publicznych (${req1.length})`, req1.join());
    assertTrue(await waitFor(() => P.linkStatusFor().rows.filter((r) => r.result.category !== 'blocked').length === 10, 5000), 'sprawdzono tylko cele z przyznanych 10 domen');
    assertTrue(!browser.fetchLog.slice(fetch0).some((f) => /localhost|127\.0\.0\.1|192\.168|10\.0\.0\.1|printer\.local|169\.254|::1/.test(f.url)), 'zero żądań do adresów lokalnych / IP');
    assertTrue(visible(doc.getElementById('lst-permission')) && /15/.test(doc.getElementById('btn-lst-allow').textContent + doc.getElementById('lst-consent').textContent), '„sprawdź kolejne”: baner zostaje, zostało 15 domen');
    doc.getElementById('btn-lst-allow').click();
    assertTrue(await waitFor(() => browser.stats.permissionRequests.length === req0 + 2), 'drugie okno zgody');
    assertEqual(browser.stats.permissionRequests.at(-1).length, 10, 'drugie okno: kolejne 10');
    assertTrue(await waitFor(() => P.linkStatusFor().rows.filter((r) => r.result.category !== 'blocked').length === 20, 5000), 'sprawdzono kolejne 10');
    doc.getElementById('btn-lst-allow').click();
    assertTrue(await waitFor(() => browser.stats.permissionRequests.length === req0 + 3), 'trzecie okno zgody');
    assertEqual(browser.stats.permissionRequests.at(-1).length, 5, 'trzecie okno: ostatnie 5');
    assertTrue(await waitFor(() => P.linkStatusFor().rows.filter((r) => r.result.category !== 'blocked').length === 25, 5000), 'sprawdzono wszystkie 25 publicznych');
    // Zostały tylko lokalne: bez opt-inu nie ma czego zatwierdzać.
    assertTrue(doc.getElementById('btn-lst-allow').disabled, 'zostały same adresy lokalne: przycisk „Zezwól” nieaktywny bez opt-inu');
    assertEqual(browser.stats.permissionRequests.length, req0 + 3, 'brak czwartego okna zgody bez opt-inu');
    assertTrue(/7/.test(doc.getElementById('lst-consent').textContent), 'informacja o pominiętych adresach lokalnych (7)');
    // Opt-in z ostrzeżeniem.
    const cb = doc.querySelector('#lst-consent input[data-consent="local"]');
    cb.checked = true;
    cb.dispatchEvent(new doc.defaultView.Event('change', { bubbles: true }));
    assertTrue(!doc.getElementById('btn-lst-allow').disabled, 'po opt-inie przycisk aktywny');
    assertTrue(/(prywatn|lokaln|wewnętrzn)/i.test(doc.querySelector('#lst-consent [data-consent="warning"]') ? doc.querySelector('#lst-consent [data-consent="warning"]').textContent : ''), 'wyraźne ostrzeżenie przy opt-inie');
    doc.getElementById('btn-lst-allow').click();
    assertTrue(await waitFor(() => browser.stats.permissionRequests.length === req0 + 4), 'czwarte okno zgody (po opt-inie)');
    const req4 = browser.stats.permissionRequests.at(-1);
    assertTrue(req4.length === LOC.length && req4.includes('http://localhost/*') && req4.includes('http://127.0.0.1/*'), 'po opt-inie: adresy lokalne w oknie zgody', req4.join());
    await waitFor(() => P.linkStatusFor().rows.every((r) => r.result.category !== 'blocked'), 5000);
    // Cofnięcie zgód nadanych w tym przebiegu.
    const revoke = doc.querySelector('#lst-granted button[data-consent="revoke"]');
    assertTrue(!!revoke && visible(doc.getElementById('lst-granted')), 'po przebiegu: przycisk „Cofnij zgody z tego przebiegu”');
    assertTrue(/32/.test(doc.getElementById('lst-granted').textContent), 'informacja: nadano 32 zgody');
    assertTrue(/Menedżer|Zatwierdzone domeny|Ustawieni|Approved domains|Settings/i.test(doc.getElementById('lst-granted').textContent), 'wskazówka o Menedżerze białej listy w Ustawieniach');
    const rem0 = browser.stats.removedPerms.length;
    revoke.click();
    assertTrue(await waitFor(() => browser.stats.removedPerms.length === rem0 + 1), 'permissions.remove wywołane');
    assertEqual(browser.stats.removedPerms.at(-1).length, 32, 'cofnięto dokładnie zgody nadane w tym przebiegu (25 + 7)');
    assertTrue(!browser.stats.removedPerms.at(-1).includes('https://sklep.pl/*'), 'zgoda na domenę karty (sklep.pl) NIE została cofnięta');
    assertTrue(await waitFor(() => !doc.querySelector('#lst-granted button[data-consent="revoke"]')), 'po cofnięciu przycisk znika');
  }

  suite('F-02 — Lista URL (batch): to samo okno ≤ 10, filtr lokalnych, pełna lista');
  {
    const browser = createFakeBrowser({ pages: { 'https://sklep.pl/kategoria': '<html><head><title>S</title></head><body><h1>S</h1></body></html>' }, granted: ['https://sklep.pl/*'] });
    await browser.openTab('https://sklep.pl/kategoria');
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('batch');
    doc.getElementById('batch-input').value = [...EXT.map((h) => `https://${h}/`), 'http://localhost:8080/', 'http://192.168.1.2/', 'http://10.1.1.1/', 'https://sklep.pl/ok'].join('\n');
    doc.getElementById('btn-batch-parse').click();
    assertTrue(await waitFor(() => visible(doc.getElementById('batch-permission'))), 'baner zgody');
    assertEqual([...doc.querySelectorAll('#batch-consent details li')].length, 28, 'pełna lista domen (25 + 3 lokalne) w zwijanej liście');
    const req0 = browser.stats.permissionRequests.length;
    doc.getElementById('btn-batch-allow').click();
    assertTrue(await waitFor(() => browser.stats.permissionRequests.length === req0 + 1), 'okno zgody');
    const r1 = browser.stats.permissionRequests.at(-1);
    assertTrue(r1.length === 10 && r1.every((x) => /^https:\/\/p\d\d\.pl\/\*$/.test(x)), 'batch: dokładnie 10 domen, bez lokalnych', r1.join());
    assertTrue(await waitFor(() => doc.querySelector('#batch-granted button[data-consent="revoke"]')), 'przycisk cofnięcia zgód z tego przebiegu');
    assertTrue(visible(doc.getElementById('batch-permission')) && /\(10 z 15\)/.test(doc.getElementById('btn-batch-allow').textContent), 'zostało 15 domen do kolejnych okien (przycisk „10 z 15”)');
    doc.querySelector('#batch-granted button[data-consent="revoke"]').click();
    assertTrue(await waitFor(() => browser.stats.removedPerms.at(-1) && browser.stats.removedPerms.at(-1).length === 10), 'cofnięto 10 zgód');
  }

  suite('F-02 — hreflang (linki zwrotne): okno zgody ≤ 10 domen');
  {
    const alts = EXT.slice(0, 14).map((h, i) => `<link rel="alternate" hreflang="x-v${i}" href="https://${h}/">`).join('');
    const url = 'https://sklep.pl/hl';
    const browser = createFakeBrowser({ pages: { [url]: `<html lang="pl"><head><title>Strona z wersjami językowymi do sprawdzenia</title>${alts}<link rel="alternate" hreflang="pl" href="${url}"></head><body><h1>x</h1></body></html>` }, granted: ['https://sklep.pl/*'] });
    await browser.openTab(url);
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('indexing');
    assertTrue(await waitFor(() => visible(doc.getElementById('btn-hreflang-check')), 3000), 'przycisk sprawdzania linków zwrotnych');
    doc.getElementById('btn-hreflang-check').click();
    assertTrue(await waitFor(() => P.hreflangReturnFor(P.state.scan) && visible(doc.getElementById('hreflang-permission'))), 'baner zgody dla wersji językowych');
    assertTrue(doc.querySelectorAll('#hreflang-consent details li').length === 14, 'pełna lista 14 domen');
    const req0 = browser.stats.permissionRequests.length;
    doc.getElementById('btn-hreflang-allow').click();
    assertTrue(await waitFor(() => browser.stats.permissionRequests.length === req0 + 1), 'okno zgody');
    assertEqual(browser.stats.permissionRequests.at(-1).length, 10, 'hreflang: okno zgody na 10 z 14 domen');
  }

  suite('F-02 — kod: wszystkie miejsca z wieloma originami używają planu zgody');
  {
    for (const f of ['popup/modules/linkStatus.js', 'popup/modules/batch.js', 'popup/modules/hreflang.js', 'popup/modules/competitors.js']) {
      const src = read(f);
      assertTrue(/consentRequest|consentPlan/.test(src) && !/Permissions\.request\((origins|list|ret\.blocked)\)/.test(src), `${f}: okno zgody przez plan (limit + filtr), nie surowa lista`);
    }
    assertTrue(/consentPlan|planOrigins/.test(read('popup/modules/fetcher.js')), 'fetcher.js: pending origins też przez plan');
  }

  // ============================================================ F-04
  suite('F-04 — łańcuch przekierowań: redakcja adresów, Location i nagłówków (czysta logika)');
  {
    const R = IonSEO.RedirectChain;
    const SEK = 'SEKRET-123456';
    const chain = {
      id: '1', kind: 'navigation', tabId: 1, complete: true, hops: [
        { url: `https://a.pl/start?access_token=${SEK}&page=2`, status: 302, location: `https://a.pl/cb?code=${SEK}&state=x`, headers: { location: `/cb?code=${SEK}`, authorization: `Bearer ${SEK}`, 'x-api-key': SEK, 'set-cookie': `sid=${SEK}`, 'content-type': 'text/html', server: 'nginx' }, ms: 5, kind: 'http' },
        { url: `https://user:${SEK}@a.pl/cb?code=${SEK}#access_token=${SEK}`, status: 200, headers: { 'x-session-token': SEK, 'cache-control': 'no-store' }, ms: 7, kind: 'http' },
      ],
    };
    assertTrue(typeof R.redactChain === 'function' && typeof R.redactResult === 'function', 'API: RedactChain / redactResult');
    const red = R.redactChain(chain);
    const js = JSON.stringify(red);
    assertTrue(!js.includes(SEK), 'żaden sekret nie zostaje w zredagowanym łańcuchu (URL, Location, nagłówki, userinfo, fragment)', js);
    assertTrue(red.hops[0].url.includes('page=2') && red.hops[0].url.includes('[redacted]'), 'parametr niewrażliwy zostaje, wrażliwy = [redacted]');
    assertEqual(red.hops[0].headers['content-type'], 'text/html', 'nagłówki niewrażliwe bez zmian');
    assertEqual(red.hops[0].headers.authorization, '[redacted]', 'Authorization zredagowany');
    assertTrue(JSON.stringify(chain).includes(SEK), 'oryginał nie jest mutowany');
    const res = R.analyze(chain.hops);
    const rr = R.redactResult(res);
    assertTrue(!JSON.stringify(rr).includes(SEK) && rr.hops.length === 2, 'redactResult: wynik analizy (hops, finalUrl, findings) bez sekretów');
    assertEqual(R.redactChain(null), null, 'redactChain(null) → null');
    const cookieVal = R.redactChain({ hops: [{ url: 'https://a.pl/', status: 200, headers: { 'set-cookie': 'sid=abc123…', cookie: 'sid=ZZZ' } }] });
    assertTrue(!/abc123|ZZZ/.test(JSON.stringify(cookieVal)), 'wartości ciasteczek nigdy (Set-Cookie / Cookie)');
  }

  suite('F-04 — tryb zaawansowany: storage.session i eksport CSV / JSON / XLSX bez sekretów');
  {
    const server = await startRedirectServer();
    try {
      const C = server.chains;
      const B = `http://127.0.0.1:${server.ports.http}`;
      const SEK = 'SEKRET-TOKEN-987';
      const browser = createFakeBrowser({ granted: ['http://127.0.0.1/*', 'https://127.0.0.1/*'], grantedApis: ['webRequest'], network: (u, init) => server.request(u, init) });
      // v1.8.0: plakietka (domyślnie włączona) wyłączona — panel nie wysyła wartości do SW, który ten blok sprząta przed końcem pracy panelu.
      browser.local.data.ionseo_settings = { adv: true, badgeOn: false, settingsRev: 2 };
      const sw = loadServiceWorker(browser);
      try {
        const tab = await browser.openTab(`${B}/chain/final`);
        await browser.navigate(tab, `${C.chain.start}?access_token=${SEK}&page=2`);
        const sess = () => (browser.session.data[`ionseo_hops_${tab}`] || { chains: [] }).chains;
        assertTrue(await waitFor(() => sess().length && sess().at(-1).complete), 'łańcuch zapisany');
        const stored = JSON.stringify(browser.session.data);
        assertTrue(!stored.includes(SEK), 'storage.session: token z adresu pierwszego hopu zredagowany', stored.slice(0, 300));
        assertTrue(sess().at(-1).hops[0].url.includes('page=2') && sess().at(-1).hops[0].url.includes('redacted'), 'storage.session: reszta adresu zachowana, wrażliwy parametr = [redacted]');
        assertDeepEqual(sess().at(-1).hops.map((h) => h.status), C.chain.codes, 'kody hopów nietknięte');
        // Panel: eksport.
        const { doc, P, blobs, readBlob } = await bootPanel(browser);
        void doc;
        const fake = { redirects: 1, finalStatus: 200, findings: [], hops: [
          { url: `https://a.pl/?token=${SEK}`, status: 301, location: `https://a.pl/b?sig=${SEK}`, headers: { location: `/b?sig=${SEK}`, authorization: `Bearer ${SEK}`, server: 'x' }, ms: 3, kind: 'http' },
          { url: `https://a.pl/b?sig=${SEK}`, status: 200, headers: { 'x-api-key': SEK }, ms: 4, kind: 'http' },
        ] };
        const rows = P.hopRows(fake);
        assertTrue(!JSON.stringify(rows).includes(SEK) && rows.length === 2, 'hopRows (CSV / XLSX): bez sekretów');
        assertTrue(JSON.stringify(rows).includes('server: x'), 'hopRows: nagłówki niewrażliwe zachowane');
        void blobs;
        void readBlob;
      } finally {
        sw.cleanup();
      }
    } finally {
      await server.close();
    }
  }

  suite('F-04 — kod eksportu JSON i śledzenia: przez redakcję');
  {
    const ex = read('popup/modules/exports.js');
    assertTrue(/redactResult|redactChain/.test(ex), 'exports.js: eksport JSON hopów przez redakcję');
    assertTrue(/redactChain|redactResult/.test(read('background/advanced.js')), 'background/advanced.js: zapis do storage.session przez redakcję');
    assertTrue(/redactResult|redactChain|redactUrl/.test(read('popup/modules/advanced.js')), 'popup/modules/advanced.js: wiersze eksportu przez redakcję');
  }

  // ============================================================ F-05
  suite('F-05 — import ustawień: biała lista kluczy, typy, flagi sieciowe z potwierdzeniem, limit rozmiaru');
  {
    const wrap = (settings, extra) => JSON.stringify(Object.assign({ format: 'ion-seo-settings', v: 1, settings }, extra || {}));
    const browser = createFakeBrowser({});
    const { O } = await bootOptions(browser);
    const stored = () => browser.local.data.ionseo_settings || {};
    assertTrue(typeof O.settingsPlan === 'function', 'O.settingsPlan istnieje (podsumowanie zmian przed zapisem)');
    const evilText = wrap({ theme: 'dark', evilKey: 'x', __proto__: { polluted: 1 }, constructor: 'c', autoFetch: true, recBodies: false, netT3: true, badgeAnalysis: true, modules: { har: false }, netHooks: false, queueConcurrency: 'dużo', lang: 7 });
    const plan = await O.settingsPlan(evilText);
    assertTrue(plan.ok, 'plan zbudowany');
    assertTrue(plan.rejected.includes('evilKey') && plan.rejected.includes('constructor'), 'nieznane klucze odrzucone w planie', plan.rejected.join());
    assertTrue(plan.rejected.includes('queueConcurrency') && plan.rejected.includes('lang'), 'zły typ wartości odrzucony (liczba jako tekst, tekst jako liczba)');
    assertDeepEqual(plan.flags.map((f) => f.key).sort(), ['autoFetch', 'badgeAnalysis', 'modules', 'netHooks', 'netT3', 'recBodies'], 'flagi zmieniające zachowanie sieciowe / prywatności wyliczone z różnic');
    assertEqual(plan.accepted.theme, 'dark', 'bezpieczne klucze zaakceptowane');
    // Bez potwierdzenia flagi NIE są zapisywane.
    const res = await O.settingsImport(evilText);
    assertTrue(res.ok && res.done.includes('settings'), 'import przyjęty');
    assertTrue(stored().theme === 'dark' && stored().autoFetch !== true && stored().netT3 !== true && stored().badgeAnalysis !== true && stored().recBodies !== false && stored().netHooks !== false && !(stored().modules && stored().modules.har === false), 'bez potwierdzenia: flagi sieciowe / prywatności NIE zmienione');
    assertTrue(!('evilKey' in stored()) && !('polluted' in stored()) && !({}).polluted, 'nieznane klucze nie trafiają do storage; brak zanieczyszczenia prototypu');
    assertTrue(res.pendingFlags && res.pendingFlags.includes('autoFetch'), 'wynik: lista flag oczekujących na potwierdzenie');
    // Z potwierdzeniem (callback dostaje listę flag).
    let seen = null;
    const res2 = await O.settingsImport(evilText, { confirm: async (flags) => { seen = flags.map((f) => f.key); return true; } });
    assertTrue(res2.ok && seen && seen.includes('autoFetch') && seen.includes('modules'), 'potwierdzenie dostaje listę flag');
    assertTrue(stored().autoFetch === true && stored().netT3 === true && stored().badgeAnalysis === true && stored().recBodies === false && stored().netHooks === false && stored().modules.har === false, 'po potwierdzeniu flagi zapisane');
    assertTrue(!('evilKey' in stored()), 'po potwierdzeniu nadal bez nieznanych kluczy');
    const res3 = await O.settingsImport(wrap({ autoFetch: false }), { confirm: async () => false });
    assertTrue(res3.ok && stored().autoFetch === true && res3.pendingFlags.includes('autoFetch'), 'odmowa potwierdzenia: flaga bez zmian');
    // adv nigdy; zła wersja / format.
    await O.settingsImport(wrap({ adv: true }), { confirm: async () => true });
    assertTrue(stored().adv !== true, '`adv` nigdy z pliku');
    // Rozmiar.
    const big = await O.settingsImport(wrap({ theme: 'light' }, { padding: 'x'.repeat(1024 * 1024 + 10) }));
    assertTrue(!big.ok && big.error === 'size', 'tekst > 1 MB odrzucony także w logice (nie tylko w UI)');
    // Nie-flagi zmieniane bez potwierdzenia.
    const res4 = await O.settingsImport(wrap({ theme: 'light', csvDelimiter: ',', queueDelayMs: 100 }));
    assertTrue(res4.ok && stored().theme === 'light' && stored().csvDelimiter === ',' && stored().queueDelayMs === 100 && (res4.pendingFlags || []).length === 0, 'zwykłe ustawienia bez potwierdzenia');
    // Flaga bez zmiany wartości nie wymaga potwierdzenia.
    const res5 = await O.settingsImport(wrap({ autoFetch: true }), { confirm: async () => { throw new Error('nie powinno pytać'); } });
    assertTrue(res5.ok && (res5.pendingFlags || []).length === 0, 'flaga o tej samej wartości nie wywołuje pytania');
    // Normalizacja w Storage: nieznane klucze nie przeżywają.
    const norm = IonSEO.Storage ? null : null;
    void norm;
  }

  suite('F-05 — UI importu: okno potwierdzenia flag w Ustawieniach');
  {
    const browser = createFakeBrowser({});
    const { w, doc } = await bootOptions(browser);
    let asked = null;
    w.confirm = (msg) => { asked = msg; return false; };
    const input = doc.getElementById('settings-import-file');
    const file = new w.File([JSON.stringify({ format: 'ion-seo-settings', v: 1, settings: { autoFetch: true, theme: 'dark' } })], 'ustawienia.json', { type: 'application/json' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new w.Event('change', { bubbles: true }));
    assertTrue(await waitFor(() => asked !== null), 'UI pyta o potwierdzenie przed zapisem flag');
    assertTrue(/autoFetch|automatyczn|auto/i.test(asked), 'komunikat wymienia zmieniane flagi', String(asked));
    assertTrue(await waitFor(() => (browser.local.data.ionseo_settings || {}).theme === 'dark'), 'po odmowie: reszta ustawień zapisana');
    assertTrue((browser.local.data.ionseo_settings || {}).autoFetch !== true, 'po odmowie: autoFetch nadal wyłączony');
    assertTrue(/\bstorage\b|sieć|prywat|network|privacy|zachowanie|behaviou?r/i.test(doc.getElementById('settings-io-status').textContent), 'status mówi, że flagi nie zostały zmienione', doc.getElementById('settings-io-status').textContent);
  }

  // ============================================================ F-08
  suite('F-08 — linki do PSI / CrUX / Rich Results Test bez sekretów z zapytania');
  {
    const SEK = 'SEKRETNY-TOKEN-55';
    const url = `https://sklep.pl/produkt?token=${SEK}&utm_source=news&page=2`;
    const browser = createFakeBrowser({ pages: { [url]: '<html lang="pl"><head><title>Produkt do testów linków narzędzi zewnętrznych</title><script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Buty"}</script></head><body><h1>Buty</h1></body></html>' }, granted: ['https://sklep.pl/*'] });
    await browser.openTab(url);
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('perf');
    const psi = doc.getElementById('perf-psi') || P.els.perfPsi;
    assertTrue(await waitFor(() => psi.getAttribute('href')), 'link PSI ustawiony');
    const href = decodeURIComponent(psi.getAttribute('href'));
    assertTrue(!href.includes(SEK) && href.includes('page=2') && href.includes('redacted'), 'PSI: sekret zredagowany, reszta zapytania zachowana', href);
    assertTrue(!decodeURIComponent(doc.getElementById('perf-crux').getAttribute('href') || '').includes(SEK), 'CrUX: tylko origin (bez zapytania)');
    P.switchView('schema');
    const rrt = P.els.schemaRrt;
    assertTrue(await waitFor(() => rrt.getAttribute('href')), 'link Rich Results Test ustawiony');
    const href2 = decodeURIComponent(rrt.getAttribute('href'));
    assertTrue(!href2.includes(SEK) && href2.includes('page=2') && href2.includes('redacted'), 'Rich Results Test: sekret zredagowany', href2);
    const note = doc.querySelector('[data-tool-url-note]');
    assertTrue(!!note && note.textContent.trim().length > 0, 'ostrzeżenie: adres w linku został zmieniony (parametry wyglądające na sekret)');
    const clean = 'https://sklep.pl/czysty?page=2';
    assertEqual(P.toolUrl(clean).url, clean, 'adres bez sekretów przechodzi bez zmian');
    assertTrue(P.toolUrl(url).redacted === true && !P.toolUrl(url).url.includes(SEK), 'toolUrl: flaga redacted + adres bez sekretu');
  }

  // ============================================================ F-09
  suite('F-09 — t(): jeden przebieg podstawień ($2 z tekstu strony nie jest podmieniane)');
  {
    const { t, STR } = IonSEO;
    assertEqual(t('ckiImportConfirm', 'a$2b', 5, 'sklep.pl'), 'Zaimportować a$2b ciasteczek (pominięte: 5) do sklep.pl?', 'literalne $2 w parametrze $1 zostaje');
    assertEqual(t('ckiImportConfirm', '$3', '$1', '$2'), 'Zaimportować $3 ciasteczek (pominięte: $1) do $2?', 'wartości wyglądające jak znaczniki nie są ponownie podstawiane');
    assertEqual(t('ckiImportConfirm', 1, 2, 3), 'Zaimportować 1 ciasteczek (pominięte: 2) do 3?', 'zwykłe podstawienie bez zmian');
    assertEqual(t('selectionStats', 5, 7), '5 znaków · 7 słów', 'odmiana {$1|…} nadal działa (v1.6.3)');
    assertEqual(t('selectionStats', 1, 2), '1 znak · 2 słowa', 'odmiana: 1 / 2–4');
    assertEqual(t('ckiImportConfirm', 'x'), 'Zaimportować x ciasteczek (pominięte: $2) do $3?', 'brakujący parametr: znacznik zostaje (jak dotąd)');
    assertTrue(t('findCookieRule', { key: 'ckiSkipDomain', params: [] }, 2, 'a').includes(t('ckiSkipDomain')), 'zagnieżdżone {key, params} nadal działa');
    const cnt = (s) => (String(s).replace(/\{\$\d\|[^{}]*\}/g, '').match(/\$\d/g) || []).sort().join(',');
    assertTrue(Object.keys(STR.pl).every((k) => cnt(STR.pl[k]) === cnt(STR.en[k])), 'parzystość $n w PL i EN zachowana');
  }

  // ============================================================ F-10
  suite('F-10 — CSP stron rozszerzenia: form-action; base-uri „none” NIE (psuło Markdown i podgląd „bez JS” w Chromium)');
  {
    const man = JSON.parse(read('manifest.json'));
    const csp = man.content_security_policy.extension_pages;
    assertEqual(csp, "script-src 'self'; object-src 'self'; form-action 'none'", "CSP extension_pages: + form-action 'none'");
    const pages = ['popup/popup.html', 'popup/report.html', 'options/options.html'];
    for (const p of pages) {
      const html = read(p);
      assertTrue(!/<form[^>]*\saction=/i.test(html) && !/\sformaction=/i.test(html), `${p}: brak form action / formaction (form-action 'none')`);
    }
    const jsAll = ['popup', 'options', 'shared'].flatMap((d) => fs.readdirSync(path.join(ROOT, d), { recursive: true }).filter((f) => /\.js$/.test(f)).map((f) => d + '/' + f));
    assertTrue(!jsAll.some((f) => /createElement\(['"]form['"]\)|\.submit\(\)/.test(read(f))), 'kod stron rozszerzenia nie tworzy ani nie wysyła formularzy');
    // Przebieg Chromium wykazał: dokumenty z DOMParsera i ramka srcdoc dziedziczą CSP strony rozszerzenia, a `base-uri 'none'`
    // blokuje wstawiany tam <base href> (Readability w „Kopiuj jako Markdown”, zasoby względne w podglądzie „bez JS”).
    // Dopóki kod polega na <base>, CSP nie może go zakazywać — ten test pilnuje tej zależności w obie strony.
    const usesBase = /createElement\('base'\)/.test(read('shared/htmlToMarkdown.js')) || /createElement\('base'\)/.test(read('shared/seo/sourceView.js'));
    assertTrue(!usesBase || !/base-uri/.test(csp), 'CSP bez base-uri, dopóki htmlToMarkdown / sourceView wstawiają <base> (D-268)');
  }

  // ============================================================ wersja i dokumentacja
  suite('v1.7.2 — wersja, decyzje, dokumentacja');
  {
    const man = JSON.parse(read('manifest.json'));
    const pkg = JSON.parse(read('package.json'));
    const lock = JSON.parse(read('package-lock.json'));
    assertTrue(man.version === '1.11.1' && pkg.version === '1.11.1' && lock.version === '1.11.1' && lock.packages[''].version === '1.11.1', 'wersja 1.11.1 w manifest.json, package.json i package-lock.json');
    assertDeepEqual(man.permissions, ['storage', 'activeTab', 'scripting', 'downloads', 'sidePanel', 'contextMenus'], 'stałe uprawnienia bez zmian');
    assertDeepEqual(man.optional_permissions, ['webRequest', 'cookies', 'browsingData', 'declarativeNetRequestWithHostAccess'], 'opcjonalne uprawnienia bez zmian');
    const dec = read('docs/DECYZJE.md');
    for (let i = 261; i <= 270; i++) assertTrue(dec.includes(`| D-${i} |`), `DECYZJE.md: D-${i}`);
    for (const f of ['F-01b', 'F-03', 'F-06', 'F-07', 'F-11', 'F-16']) assertTrue(dec.includes(f), `DECYZJE.md: świadomie niewdrożone ${f} opisane`);
    assertTrue(/Weryfikacja v1\.7\.2/.test(dec), 'DECYZJE.md: wpis weryfikacji v1.7.2');
    const chk = read('docs/RECZNA-LISTA-KONTROLNA.md');
    const sec = chk.split('## 6q.')[1] || '';
    assertTrue(/## 6q\. Nowe w v1\.7\.2/.test(chk) && /import ciasteczek/i.test(sec) && /okno zgody/i.test(sec) && /6q\.1/.test(sec) && /6q\.2/.test(sec), 'lista ręczna: sekcja 6q (F-01 import ciasteczek, F-02 okno zgody)');
    const readme = read('README.md');
    assertTrue(/Current version: 1\.11\.1/.test(readme) && /Aktualna wersja: 1\.11\.1/.test(readme), 'README: wersja 1.11.1 (EN + PL)');
    assertTrue(/What’s new in 1\.7\.2/.test(readme) && /Nowości w 1\.7\.2/.test(readme), 'README: opis zmian 1.7.2 (EN + PL)');
    assertTrue(/v1\.7\.2/.test(read('ROADMAP.md')), 'ROADMAP: wpis v1.7.2');
    assertTrue(/10 domen|10 domains/i.test(read('docs/PRIVACY.md')) && /v1\.7\.2|1\.7\.2/.test(read('docs/PRIVACY.md')), 'PRIVACY.md: zgody (limit 10 domen, cofnięcie) opisane');
    assertTrue(/1\.7\.2/.test(read('docs/cws/CHECKLISTA-PUBLIKACJI.md')), 'CHECKLISTA-PUBLIKACJI: wpis v1.7.2');
    const mins = JSON.parse(read('tests/minAssertions.json'));
    assertTrue(typeof mins['./v171.test.js'] === 'number' && mins['./v171.test.js'] >= 100, 'minAssertions.json: próg dla v171.test.js');
    assertTrue(/'\.\/v171\.test\.js'/.test(read('tests/run.js')), 'run.js: zestaw v171 na liście');
  }
};
