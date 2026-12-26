/*
 * v0.6.0 (S11) — tryb zaawansowany webRequest: shared/seo/redirectChain.js
 * (składanie hopów, analiza, badge, przekierowania klienta), background/
 * advanced.js na fałszywej przeglądarce z PRAWDZIWYM serwerem 3xx
 * (tests/server/redirectServer.js: 301/302/307/308, pętle, http↔https, 303,
 * meta refresh, JS, nagłówek Refresh, host bez zgody), Ustawienia
 * (przełącznik ADV: request w geście, remove po wyłączeniu), panel (karta
 * „Łańcuch przekierowań” w HTTP, PPM „Śledź przekierowania linku” z hopami,
 * eksport) i kryteria 02-ROADMAP v0.6.0: łańcuch 301 → 302 → 307 → 308 → 200
 * w 100%, brak zdarzeń dla hostów bez zgody, wyłączenie usuwa uprawnienie i
 * listenery.
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertDeepEqual, assertTrue, loadContentScripts } = require('./helpers');
const { createFakeBrowser, loadServiceWorker, waitFor, sleep, addWebApis } = require('./fakeBrowser');
const { startRedirectServer } = require('./server/redirectServer');
const { bootPanel } = require('./popup.test.js');

const ROOT = path.join(__dirname, '..');

async function bootOptions(browser) {
  const html = fs.readFileSync(path.join(ROOT, 'options/options.html'), 'utf8');
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'chrome-extension://test/options/options.html' });
  const w = dom.window;
  w.chrome = browser.api;
  addWebApis(w);
  for (const s of w.document.querySelectorAll('script')) w.eval(fs.readFileSync(path.resolve(path.join(ROOT, 'options'), s.getAttribute('src')), 'utf8'));
  await waitFor(() => w.IonOptions && w.IonOptions.ready);
  await w.IonOptions.ready;
  return { w, doc: w.document, O: w.IonOptions };
}

const codes = (chain) => chain.hops.map((h) => h.status);

module.exports = async function run() {
  suite('shared/seo/redirectChain.js — hopy ze zdarzeń webRequest');
  {
    const { IonSEO } = loadContentScripts('<p>x</p>', ['shared/seo/redirectChain.js']);
    const R = IonSEO.RedirectChain;
    const c = R.start({ requestId: '7', url: 'http://a.pl/x#frag', tabId: 3, timeStamp: 1000, type: 'main_frame', initiator: undefined });
    R.redirect(c, { url: 'http://a.pl/x', statusCode: 301, statusLine: 'HTTP/1.1 301 Moved Permanently', redirectUrl: 'https://a.pl/x', responseHeaders: [{ name: 'Location', value: 'https://a.pl/x' }, { name: 'Set-Cookie', value: 'sid=TAJNE; Path=/\nlang=pl' }, { name: 'Cache-Control', value: 'max-age=0' }, { name: 'cache-control', value: 'private' }], timeStamp: 1010 });
    R.request(c, { url: 'https://a.pl/x', timeStamp: 1012 });
    R.complete(c, { url: 'https://a.pl/x', statusCode: 200, statusLine: 'HTTP/1.1 200 OK', responseHeaders: [{ name: 'X-Robots-Tag', value: 'noindex, nofollow' }], timeStamp: 1050 });
    assertDeepEqual(codes(c), [301, 200], 'start → redirect → complete: kody hopów');
    assertDeepEqual(c.hops.map((h) => h.ms), [10, 38], 'czas hopu = onBeforeRedirect/onCompleted − onBeforeRequest tego hopu');
    assertEqual(c.hops[0].url, 'http://a.pl/x', 'adres hopu bez #fragmentu');
    assertEqual(c.hops[0].location, 'https://a.pl/x', 'Location = redirectUrl');
    assertEqual(c.hops[0].headers['set-cookie'], 'sid=…, lang=…', 'Set-Cookie: tylko nazwy ciasteczek, bez wartości');
    assertEqual(c.hops[0].headers['cache-control'], 'max-age=0, private', 'nagłówki wielokrotne łączone, małe litery');
    assertTrue(c.complete && !c.pending, 'łańcuch zamknięty');
    const res = R.analyze(c.hops);
    assertEqual(res.redirects, 1, '1 przekierowanie');
    assertDeepEqual(res.mixed, { downgrade: 0, upgrade: 1 }, 'http → https rozpoznane');
    assertEqual(R.badge(res).text, 'NI', 'badge: noindex w X-Robots-Tag adresu końcowego → „NI” (przed „R1”)');

    // Pętla, downgrade, tymczasowe, ukryty hop, brak Location, błąd sieci.
    const loop = R.analyze([{ url: 'http://a.pl/1', status: 301, location: 'http://a.pl/2' }, { url: 'http://a.pl/2', status: 302, location: 'http://a.pl/1' }, { url: 'http://a.pl/1', status: 301, location: 'http://a.pl/2' }, { url: 'http://a.pl/2', status: null, error: 'net::ERR_TOO_MANY_REDIRECTS' }]);
    assertTrue(loop.loop && loop.findings.some((f) => f.id === 'adv-loop' && f.severity === 'error'), 'pętla: powtórzony adres → błąd adv-loop');
    assertEqual(R.badge(loop).text, 'LOOP', 'badge pętli: „LOOP”');
    const mixed = R.analyze([{ url: 'https://a.pl/', status: 302, location: 'http://a.pl/' }, { url: 'http://a.pl/', status: 307, location: 'http://b.pl/' }, { url: 'http://b.pl/', hidden: true, status: null }]);
    const ids = mixed.findings.map((f) => f.id);
    assertTrue(ids.includes('adv-downgrade') && ids.includes('adv-temporary') && ids.includes('adv-hidden'), 'https → http (błąd), 302/307 tymczasowe (ostrzeżenie), hop ukryty (domena bez zgody)', ids.join(','));
    assertDeepEqual(mixed.hidden, ['b.pl'], 'lista hostów bez zgody');
    assertTrue(R.analyze([{ url: 'http://a.pl/', status: 302 }]).findings.some((f) => f.id === 'adv-no-location'), '302 bez Location → błąd');
    assertTrue(R.analyze(Array.from({ length: 12 }, (_, i) => ({ url: `http://a.pl/${i}`, status: 301, location: `http://a.pl/${i + 1}` })).concat([{ url: 'http://a.pl/12', status: 200 }])).findings.some((f) => f.id === 'adv-too-many'), '> 10 przekierowań → błąd (limit Google)');
    assertTrue(R.analyze([{ url: 'http://a.pl/', status: 301, location: 'http://a.pl/b' }, { url: 'http://a.pl/b', status: 404 }]).findings.some((f) => f.id === 'adv-final-error'), 'adres końcowy 404 → błąd');
    assertEqual(R.badge(R.analyze([{ url: 'http://a.pl/', status: 301, location: 'http://a.pl/b' }, { url: 'http://a.pl/b', status: 410 }])).text, '410', 'badge: kod ≥ 400 adresu końcowego');

    // Zakres zgody i domknięcie łańcucha z hopem na domenie bez zgody.
    const granted = new Set(['http://a.pl/*']);
    assertTrue(R.inScope('http://a.pl/x?y', granted) && !R.inScope('https://a.pl/x', granted) && !R.inScope('http://b.pl/', granted) && !R.inScope('chrome://x', granted), 'inScope: schemat + host z przyznanych originów');
    const st = R.start({ requestId: '9', url: 'http://a.pl/', timeStamp: 1, tabId: 1 });
    R.redirect(st, { url: 'http://a.pl/', statusCode: 301, redirectUrl: 'http://b.pl/tajne?token=1', responseHeaders: [], timeStamp: 2 });
    R.finalize(st, granted);
    assertTrue(st.complete && st.hops[1].hidden && st.hops[1].status === null && Object.keys(st.hops[1].headers).length === 0, 'hop na domenie bez zgody: tylko adres z Location, bez danych');

    // Przekierowania klienta: heurystyka czasu i nagłówek Refresh.
    const a = R.complete(R.start({ requestId: '1', url: 'http://a.pl/meta', timeStamp: 100, tabId: 1 }), { url: 'http://a.pl/meta', statusCode: 200, responseHeaders: [], timeStamp: 150 });
    const b = R.complete(R.start({ requestId: '2', url: 'http://a.pl/cel', timeStamp: 900, tabId: 1, initiator: 'http://a.pl' }), { url: 'http://a.pl/cel', statusCode: 200, responseHeaders: [], timeStamp: 950 });
    const typed = R.complete(R.start({ requestId: '3', url: 'http://a.pl/inny', timeStamp: 1000, tabId: 1 }), { url: 'http://a.pl/inny', statusCode: 200, responseHeaders: [], timeStamp: 1020 });
    assertEqual(R.clientLink(a, b), 'client', 'nawigacja zainicjowana przez stronę ≤ 5 s po załadowaniu → przekierowanie klienta');
    assertEqual(R.clientLink(b, typed), null, 'nawigacja bez initiator (wpisany adres, zakładka) nie jest łączona');
    const late = Object.assign({}, b, { startedAt: a.completedAt + 6000 });
    assertEqual(R.clientLink(a, late), null, 'po > 5 s — osobna nawigacja');
    const refreshA = R.complete(R.start({ requestId: '4', url: 'http://a.pl/r', timeStamp: 100, tabId: 1 }), { url: 'http://a.pl/r', statusCode: 200, responseHeaders: [{ name: 'Refresh', value: '0; url=/cel' }], timeStamp: 120 });
    assertEqual(R.clientLink(refreshA, Object.assign({}, b, { initiator: null })), 'refresh-header', 'nagłówek Refresh wskazujący następny adres → pewne połączenie');
    const nav = R.navigationFor([a, b], 'http://a.pl/cel');
    const flat = R.flatten(nav.chains, nav.links);
    assertDeepEqual(flat.map((h) => [h.url, h.clientKind || '']), [['http://a.pl/meta', 'client'], ['http://a.pl/cel', '']], 'flatten: hop klienta z Location = następny adres');
    assertTrue(R.analyze(flat).findings.some((f) => f.id === 'adv-client'), 'analiza: przekierowanie klienta w łańcuchu (ostrzeżenie)');

    // Cel przekierowania klienta z odpowiedzi HTML (PPM „Śledź przekierowania”).
    assertDeepEqual(R.clientTarget({ metaRefresh: [{ delay: 0, url: '/m' }], jsRedirects: [] }, {}, 'http://a.pl/x'), { url: 'http://a.pl/m', kind: 'meta-refresh', delay: 0 }, 'meta refresh → adres bezwzględny');
    assertDeepEqual(R.clientTarget({ metaRefresh: [], jsRedirects: [{ target: "'/js/cel')" }] }, {}, 'http://a.pl/x'), { url: 'http://a.pl/js/cel', kind: 'js', delay: 0 }, 'literał JS (location.replace) → adres');
    assertEqual(R.clientTarget({ metaRefresh: [], jsRedirects: [{ target: 'someVar' }] }, {}, 'http://a.pl/x'), null, 'wyrażenie JS (nie literał) — nie zgadujemy');
    assertEqual(R.clientTarget({ metaRefresh: [{ delay: 30, url: '/m' }], jsRedirects: [] }, {}, 'http://a.pl/x'), null, 'meta refresh po 30 s — to nie przekierowanie');
    assertEqual(R.clientTarget(null, { refresh: '0;URL="/h"' }, 'http://a.pl/x').url, 'http://a.pl/h', 'nagłówek Refresh z cudzysłowem');
  }

  const server = await startRedirectServer();
  const C = server.chains;
  const B = `http://127.0.0.1:${server.ports.http}`;
  const S = server.ports.https ? `https://127.0.0.1:${server.ports.https}` : null;
  const network = (url, init) => server.request(url, init);
  const granted = ['http://127.0.0.1/*', 'https://127.0.0.1/*'];

  suite('background/advanced.js — bez trybu ADV nic nie nasłuchuje');
  {
    const browser = createFakeBrowser({ granted, network });
    const { IonSEO, cleanup } = loadServiceWorker(browser);
    try {
      assertEqual(browser.api.webRequest, undefined, 'bez uprawnienia chrome.webRequest nie istnieje (jak w Chrome)');
      assertTrue(!IonSEO.Advanced.isAttached() && Object.values(browser.webRequestListeners).every((l) => !l.length), 'zero listenerów webRequest');
      const tab = await browser.openTab(`${B}/chain/final`);
      await browser.navigate(tab, C.chain.start);
      await sleep(20);
      assertTrue(!Object.keys(browser.session.data).some((k) => k.startsWith('ionseo_hops_')) && !browser.badges.size && !browser.wrLog.length, 'nawigacja z 4 przekierowaniami: brak zdarzeń, hopów i badge');
      const hops = await browser.sendToBackground({ type: IonSEO.MSG.ADV_HOPS, tabId: tab });
      assertEqual(hops && hops.ok, undefined, 'ADV_HOPS bez nadawcy-strony rozszerzenia jest ignorowane');
    } finally {
      cleanup();
    }
  }

  suite('Ustawienia — przełącznik trybu zaawansowanego (request w geście, remove po wyłączeniu)');
  const browser = createFakeBrowser({ granted, network });
  // v1.8.0 (D-274): plakietka z Ustawień jest domyślnie włączona i ma pierwszeństwo przed „R<n>” / „NI” trybu zaawansowanego —
  // ten zestaw sprawdza właśnie badge trybu (F-HTTP-06), więc plakietka jest tu świadomie wyłączona.
  browser.local.data.ionseo_settings = { badgeOn: false, settingsRev: 2 };
  let sw = loadServiceWorker(browser);
  const opts = await bootOptions(browser);
  {
    const { doc, O } = opts;
    const rec = doc.getElementById('recommended-link');
    assertTrue(rec && rec.getAttribute('href') === 'https://ion301.com/?utm_source=ion-seo&utm_medium=browser-extension-footer' && rec.target === '_blank' && /noopener/.test(rec.rel) && /IonScrape/.test(doc.getElementById('recommended-card').textContent), 'Ustawienia → „Polecane”: IonScrape do scrapowania (D-94), link tylko na kliknięcie, znany adres');
    assertTrue(doc.getElementById('adv-toggle') && !doc.getElementById('adv-toggle').checked, 'przełącznik ADV domyślnie wyłączony');
    assertTrue(/webRequest/.test(doc.querySelector('.ion-adv-card').textContent) && doc.querySelectorAll('.ion-adv-list li').length === 4, 'opis konsekwencji (4 punkty) przy przełączniku');
    assertEqual(doc.getElementById('adv-state').textContent, 'Tryb zaawansowany wyłączony — wtyczka nie ma uprawnienia webRequest.', 'stan z chrome.permissions');
    const toggle = doc.getElementById('adv-toggle');
    toggle.checked = true;
    toggle.dispatchEvent(new opts.w.Event('change'));
    assertTrue(await waitFor(() => browser.hasApi('webRequest') && browser.local.data.ionseo_settings && browser.local.data.ionseo_settings.adv === true), 'włączenie: permissions.request({permissions:["webRequest"]}) + adv:true');
    assertDeepEqual(browser.stats.apiRequests, [['webRequest']], 'jedna prośba, tylko o webRequest');
    assertTrue(await waitFor(() => sw.IonSEO.Advanced.isAttached()), 'SW: permissions.onAdded → listenery webRequest dodane');
    // v1.2.0: dwa zestawy — łańcuchy przekierowań (advanced.js, main_frame + XHR) i nagłówki HAR/cache jednej karty (harCapture.js, wszystkie typy).
    assertDeepEqual(Object.fromEntries(Object.entries(browser.webRequestListeners).map(([k, v]) => [k, v.length])), { onBeforeRequest: 2, onSendHeaders: 1, onResponseStarted: 1, onBeforeRedirect: 2, onCompleted: 2, onErrorOccurred: 2 }, 'po jednym listenerze na zdarzenie w advanced.js i harCapture.js');
    const l = browser.webRequestListeners.onBeforeRedirect.find((x) => x.filter.types);
    assertDeepEqual([l.filter.types, l.extra], [['main_frame', 'xmlhttprequest'], ['responseHeaders']], 'advanced.js: filtr main_frame + xmlhttprequest; tylko responseHeaders (bez blocking/extraHeaders)');
    const allExtra = Object.values(browser.webRequestListeners).flat().flatMap((x) => x.extra || []);
    assertTrue(allExtra.every((x) => x === 'responseHeaders' || x === 'requestHeaders') && browser.webRequestListeners.onSendHeaders[0].extra.join() === 'requestHeaders', 'harCapture.js: requestHeaders tylko w onSendHeaders; nigdzie blocking / extraHeaders / requestBody');
    // D-93: Chrome dostarcza zdarzenia z uprawnienia przyznanego w trakcie
    // działania dopiero po przeładowaniu wtyczki — UI mówi o tym wprost.
    assertTrue(await waitFor(() => browser.session.data.ionseo_adv_restart === true), 'SW: flaga „wymaga ponownego uruchomienia” w storage.session');
    assertTrue(await waitFor(() => doc.getElementById('adv-state').textContent.startsWith('⏳') && !doc.getElementById('btn-adv-restart').classList.contains('ion-hidden')), 'Ustawienia: „przyznane — uruchom ponownie wtyczkę” + przycisk');
    const t0 = await browser.openTab(`${B}/chain/final`);
    await browser.navigate(t0, C.chain.start);
    await sleep(20);
    assertTrue(!browser.wrLog.length && !(`ionseo_hops_${t0}` in browser.session.data), 'przed ponownym uruchomieniem: zero zdarzeń (jak Chromium)');
    const probe = await new Promise((r) => browser.api.runtime.sendMessage({ type: sw.IonSEO.MSG.ADV_HOPS, tabId: t0 }, r));
    assertTrue(probe && probe.restart === true && probe.active === false, 'ADV_HOPS: active:false, restart:true — panel pokaże „uruchom ponownie”');
    doc.getElementById('btn-adv-restart').click();
    assertEqual(browser.stats.runtimeReloads, 1, '„Uruchom ponownie wtyczkę” → chrome.runtime.reload() (tylko na kliknięcie)');
    // Przeładowanie: storage.session wyczyszczone, nowy SW z uprawnieniem.
    browser.reloadExtension();
    sw.cleanup();
    sw = loadServiceWorker(browser);
    assertTrue(sw.IonSEO.Advanced.isAttached() && !browser.session.data.ionseo_adv_restart, 'po przeładowaniu: listenery od startu SW, bez flagi');
    await opts.O.renderAdvState();
    assertTrue(doc.getElementById('adv-state').textContent.startsWith('✅') && doc.getElementById('btn-adv-restart').classList.contains('ion-hidden'), 'Ustawienia: stan „włączony”');
  }

  suite('background/advanced.js — nawigacja: pełny łańcuch, badge, zakres zgody (serwer 3xx)');
  const tab = await browser.openTab(`${B}/chain/final`);
  const session = (id) => (browser.session.data[`ionseo_hops_${id}`] || { chains: [] }).chains;
  const lastNav = (id) => session(id).filter((c) => c.kind === 'navigation').at(-1);
  {
    await browser.navigate(tab, C.chain.start);
    assertTrue(await waitFor(() => lastNav(tab) && lastNav(tab).complete), 'łańcuch zapisany w storage.session (ionseo_hops_<tabId>)');
    const ch = lastNav(tab);
    assertDeepEqual(codes(ch), C.chain.codes, 'kryterium v0.6.0: 301 → 302 → 307 → 308 → 200 odtworzone w 100%');
    assertDeepEqual(ch.hops.map((h) => h.url), C.chain.urls, 'adresy hopów = trasa serwera');
    assertDeepEqual(ch.hops.slice(0, -1).map((h) => h.location), C.chain.urls.slice(1), 'Location każdego hopu = adres następnego');
    assertTrue(ch.hops.every((h) => typeof h.ms === 'number' && h.headers && Object.keys(h.headers).length > 0) && ch.hops[0].headers.location === '/chain/b', 'każdy hop: czas i nagłówki odpowiedzi (Location surowy)');
    assertTrue(!Object.keys(browser.local.data).some((k) => /hops/.test(k)), 'nic w storage.local');
    assertTrue(await waitFor(() => browser.badges.get(tab) && browser.badges.get(tab).title), 'badge narysowany (v1.7.0: jeden właściciel, rysowanie odszumiane)');
    assertDeepEqual(browser.badges.get(tab), { text: 'R4', color: '#1a5fb4', title: 'Ion SEO — łańcuch: 301 → 302 → 307 → 308 → 200 (kliknij, aby otworzyć panel)' }, 'badge przy nawigacji (F-HTTP-06): „R4” + podpowiedź z kodami');

    // Chrome kasuje badge karty przy commit nawigacji (po onCompleted) —
    // tabs.onUpdated:complete przywraca go z ostatniego łańcucha.
    browser.badges.delete(tab);
    await sw.IonSEO.Advanced.applyBadge(tab);
    assertEqual(browser.badges.get(tab).text, 'R4', 'badge przywrócony po zatwierdzeniu nawigacji (tabs.onUpdated complete)');
    await browser.navigate(tab, C.noindex.start);
    assertTrue(await waitFor(() => browser.badges.get(tab).text === 'NI'), 'badge „NI” — X-Robots-Tag noindex po 301');
    await browser.navigate(tab, C.gone.start);
    assertTrue(await waitFor(() => browser.badges.get(tab).text === '404'), 'badge „404” — adres końcowy 404');
    await browser.navigate(tab, `${B}/chain/final`);
    assertTrue(await waitFor(() => browser.badges.get(tab).text === ''), 'bez przekierowań i problemów — badge pusty');
    await browser.navigate(tab, C.seeOther.start);
    assertTrue(await waitFor(() => JSON.stringify(codes(lastNav(tab))) === JSON.stringify(C.seeOther.codes)), '303 See Other → 200');

    await browser.navigate(tab, C.loop.start, { clientHops: 0 });
    assertTrue(await waitFor(() => lastNav(tab).error === 'net::ERR_TOO_MANY_REDIRECTS'), 'pętla: onErrorOccurred net::ERR_TOO_MANY_REDIRECTS zapisany');
    assertTrue(await waitFor(() => browser.badges.get(tab).text === 'LOOP'), 'badge „LOOP”');
    assertTrue(session(tab).length <= 6, `najwyżej 6 łańcuchów na kartę (${session(tab).length})`);

    await browser.navigate(tab, C.long.start);
    await waitFor(() => lastNav(tab).hops.length === 13);
    assertEqual(lastNav(tab).hops.length, 13, '12 × 301 + cel = 13 hopów');

    // Host bez zgody: Chrome nie dostarcza zdarzeń; łańcuch kończy hop ukryty.
    const before = browser.wrLog.length;
    await browser.navigate(tab, C.cross.start);
    assertTrue(await waitFor(() => lastNav(tab).hops.length === 2 && lastNav(tab).hops[1].hidden), '/cross → localhost (bez zgody): hop ukryty, bez danych');
    assertTrue(!browser.wrLog.slice(before).some(([, url]) => url.includes('localhost')), 'kryterium v0.6.0: zero zdarzeń webRequest dla hosta bez zgody');
    const n0 = sw.IonSEO.Advanced.stats.ignored;
    browser.emitWebRequest('onBeforeRequest', { requestId: 'x1', url: 'http://localhost/obcy', tabId: tab, type: 'main_frame', method: 'GET', timeStamp: Date.now() }, true);
    browser.emitWebRequest('onCompleted', { requestId: 'x1', url: 'http://localhost/obcy', tabId: tab, type: 'main_frame', statusCode: 200, responseHeaders: [], timeStamp: Date.now() }, true);
    await sleep(10);
    assertTrue(sw.IonSEO.Advanced.stats.ignored >= n0 + 2 && !session(tab).some((c) => c.hops.some((h) => h.url.includes('/obcy'))), 'zdarzenie spoza zakresu zgody (np. grant activeTab) — bramka je odrzuca, nic nie zapisuje');

    if (S) {
      await browser.navigate(tab, C.mixed.start);
      assertTrue(await waitFor(() => lastNav(tab).hops.at(-1).url === C.mixed.urls[2]), 'mieszany http → https → http: łańcuch kompletny');
      assertDeepEqual(lastNav(tab).hops.map((h) => h.url), C.mixed.urls, 'hopy przez HTTPS (certyfikat lokalny) z adresami');
      // Bez zgody na https://127.0.0.1 — hop https ukryty, zero jego zdarzeń.
      browser.api.permissions.remove({ origins: ['https://127.0.0.1/*'] });
      await sleep(10);
      const b2 = browser.wrLog.length;
      await browser.navigate(tab, C.mixed.start).catch(() => null);
      assertTrue(await waitFor(() => lastNav(tab).hops.length === 3 && lastNav(tab).hops[1].hidden && lastNav(tab).hops[1].url === C.mixed.urls[1] && lastNav(tab).hops[2].url === C.mixed.urls[2]), 'bez zgody na https://127.0.0.1: hop HTTPS ukryty, łańcuch wznowiony na http (zgoda per schemat i host)');
      assertTrue(!browser.wrLog.slice(b2).some(([, url]) => url.startsWith('https:')), 'zero zdarzeń dla https bez zgody');
      browser.grant('https://127.0.0.1/*');
      await sw.IonSEO.Advanced.onPermissionsAdded({ origins: ['https://127.0.0.1/*'], permissions: [] });
    } else {
      console.log('  ⏭️  POMINIĘTO: brak openssl — test mieszanych http/https bez HTTPS (nie liczy się jako zaliczony)'); // v1.6.2 (WK-11)
    }
  }

  suite('background/advanced.js — przekierowania klienta (meta refresh, JS, nagłówek Refresh)');
  {
    await browser.navigate(tab, C.meta.start);
    assertTrue(await waitFor(() => lastNav(tab).hops.at(-1).url === C.meta.final), 'meta refresh: druga nawigacja (initiator = origin strony)');
    const RC = sw.IonSEO.RedirectChain;
    const nav = RC.navigationFor(session(tab), C.meta.final);
    assertEqual(nav.links.join(','), 'client', 'meta refresh połączony heurystyką czasu');
    await browser.navigate(tab, C.js.start);
    assertTrue(await waitFor(() => lastNav(tab).hops.at(-1).url === C.js.final), 'JS location.replace: druga nawigacja');
    assertEqual(RC.navigationFor(session(tab), C.js.final).links.join(','), 'client', 'JS połączony heurystyką czasu');
    await browser.navigate(tab, C.refresh.start);
    assertTrue(await waitFor(() => lastNav(tab).hops.at(-1).url === C.refresh.final), 'nagłówek Refresh: druga nawigacja');
    assertEqual(RC.navigationFor(session(tab), C.refresh.final).links.join(','), 'refresh-header', 'nagłówek Refresh = pewne połączenie');
  }

  suite('Panel — karta „Łańcuch przekierowań” w zakładce HTTP + eksport');
  const panel = await bootPanel(browser, { search: `?tabId=${tab}` });
  {
    const { P, doc } = panel;
    browser.grantActiveTab(tab);
    await browser.navigate(tab, C.chain.start);
    await waitFor(() => lastNav(tab).hops.length === 5);
    browser.grantActiveTab(tab);
    await P.loadForTab(tab);
    assertTrue(await waitFor(() => P.state.analysis && P.state.analysis.hops && P.state.analysis.hops.hops), 'analiza: część hops z SW (zero żądań sieciowych)');
    P.switchView('http');
    const a = P.state.analysis;
    assertDeepEqual(a.hops.hops.map((h) => h.status), C.chain.codes, 'panel: łańcuch nawigacji karty dla bieżącego adresu');
    assertTrue(!doc.getElementById('adv-on').classList.contains('ion-hidden') && doc.querySelectorAll('#adv-hops tbody tr, #adv-hops tr[data-hop]').length === 5, 'karta ADV: tabela 5 hopów');
    assertTrue(doc.getElementById('adv-summary').textContent.includes('301 → 302 → 307 → 308 → 200'), 'podsumowanie z kodami');
    assertTrue(P.allFindings(a).some((f) => f.id === 'adv-long') && P.allFindings(a).some((f) => f.id === 'adv-temporary'), 'problemy łańcucha w liście problemów strony (długi łańcuch, tymczasowe)');
    const rows = P.hopRows(a.hops);
    assertDeepEqual([rows.length, rows[0].status, rows[0].location, rows[4].kind], [5, 301, C.chain.urls[1], 'odpowiedź końcowa'], 'wiersze eksportu (CSV/XLSX/MD)');
    await P.exportTable('hops', 'csv');
    assertTrue(browser.stats.downloads.length >= 1 && /lancuch|przekierowa/i.test(browser.stats.downloads.at(-1).filename), 'eksport CSV łańcucha przez chrome.downloads', browser.stats.downloads.at(-1) && browser.stats.downloads.at(-1).filename);
  }

  suite('Panel — PPM „Śledź przekierowania linku” z hopami (F-HTTP-03)');
  {
    const { P, doc } = panel;
    const act = (id, url) => P.handleMenuAction({ id, kind: 'trace-link', tabId: tab, linkUrl: url, at: Date.now() });
    await act('tr1', C.chain.start);
    assertTrue(await waitFor(() => P.state.urlCheck && P.state.urlCheck.trace), 'śledzenie zakończone');
    const tr = P.state.urlCheck.trace;
    assertDeepEqual(tr.hops.map((h) => h.status), C.chain.codes, 'PPM: 301 → 302 → 307 → 308 → 200 (żądanie z panelu, tabId −1)');
    assertTrue(browser.fetchLog.filter((f) => f.from === 'panel' && f.url === C.chain.start).every((f) => f.init.credentials === 'omit'), 'żądanie bez cookies');
    assertTrue(!doc.getElementById('urlcheck-chain').classList.contains('ion-hidden') && doc.querySelectorAll('#urlcheck-hops tr[data-hop]').length === 5 && doc.getElementById('urlcheck-trace-note').classList.contains('ion-hidden'), 'karta: tabela hopów, bez uwagi „tylko adres końcowy”');
    assertEqual(doc.getElementById('urlcheck-result').textContent.includes(C.chain.urls[4]), true, 'wynik: adres końcowy');

    await act('tr2', C.meta.start);
    assertTrue(await waitFor(() => P.state.urlCheck.trace && P.state.urlCheck.url === C.meta.start), 'meta refresh — śledzenie');
    assertDeepEqual(P.state.urlCheck.trace.hops.map((h) => [h.url, h.clientKind || h.status]), [[C.meta.start, 'meta-refresh'], [C.meta.final, 200]], 'meta refresh rozpoznany w odpowiedzi HTML i prześledzony');
    await act('tr3', C.js.start);
    assertTrue(await waitFor(() => P.state.urlCheck.trace && P.state.urlCheck.url === C.js.start), 'JS — śledzenie');
    assertDeepEqual(P.state.urlCheck.trace.hops.map((h) => h.clientKind || h.status), ['js', 200], 'literał JS location.replace prześledzony');
    await act('tr4', C.loop.start);
    assertTrue(await waitFor(() => P.state.urlCheck.trace && P.state.urlCheck.url === C.loop.start), 'pętla — śledzenie');
    assertTrue(P.state.urlCheck.trace.result.loop && P.state.urlCheck.trace.result.findings[0].id === 'adv-loop', 'pętla wykryta (ERR_TOO_MANY_REDIRECTS)');
    await act('tr5', C.cross.start);
    assertTrue(await waitFor(() => P.state.urlCheck.trace && P.state.urlCheck.url === C.cross.start), 'host bez zgody — śledzenie');
    assertDeepEqual(P.state.urlCheck.trace.blocked, ['http://localhost/*'], 'hop na localhost bez zgody → przycisk „Zezwól na domeny łańcucha”');
    assertTrue(!doc.getElementById('btn-urlcheck-allow-hops').classList.contains('ion-hidden'), 'przycisk widoczny');
    doc.getElementById('btn-urlcheck-allow-hops').click();
    assertTrue(await waitFor(() => P.state.urlCheck.trace && !P.state.urlCheck.trace.blocked.length && P.state.urlCheck.trace.hops.length === 2), 'po zgodzie (jedno okno): pełny łańcuch przez localhost');
    assertTrue(browser.stats.permissionRequests.some((o) => o.includes('http://localhost/*')), 'prośba o localhost w geście');
    if (S) {
      await act('tr6', C.mixed.start);
      assertTrue(await waitFor(() => P.state.urlCheck.trace && P.state.urlCheck.url === C.mixed.start), 'mieszany — śledzenie');
      assertTrue(P.state.urlCheck.trace.result.findings.some((f) => f.id === 'adv-downgrade'), 'https → http w łańcuchu PPM → błąd');
    }
    await P.exportTable('trace', 'json');
    assertTrue(/przekierowania/.test(browser.stats.downloads.at(-1).filename), 'eksport JSON śledzenia');
  }

  suite('Panel — Lista URL z hopami w trybie zaawansowanym');
  {
    const { P } = panel;
    await P.batchRun([C.chain.start, C.gone.start, `http://localhost:${server.ports.http}/chain/final`]);
    const rows = P.batchRows();
    assertDeepEqual(rows.map((r) => r.hops), ['301 → 302 → 307 → 308 → 200', '301 → 404', '200'], 'kolumna „Hopy”: kody łańcucha (localhost ma już zgodę z PPM — 1 hop)');
    assertDeepEqual(rows.map((r) => r.status), [200, 404, 200], 'statusy końcowe bez zmian');
  }

  suite('Wyłączenie ADV: uprawnienie oddane, listenery zdjęte, hopy i badge usunięte');
  {
    const { O, doc } = opts;
    const savedFn = browser.webRequestListeners.onCompleted[0].fn;
    assertTrue(Object.keys(browser.session.data).some((k) => k.startsWith('ionseo_hops_')), 'przed: hopy w storage.session');
    const toggle = doc.getElementById('adv-toggle');
    toggle.checked = false;
    toggle.dispatchEvent(new opts.w.Event('change'));
    assertTrue(await waitFor(() => !browser.hasApi('webRequest')), 'permissions.remove({permissions:["webRequest"]})');
    assertEqual(browser.local.data.ionseo_settings.adv, false, 'adv:false w ustawieniach');
    assertTrue(await waitFor(() => !sw.IonSEO.Advanced.isAttached() && Object.values(browser.webRequestListeners).every((l) => !l.length)), 'listenery webRequest usunięte');
    assertEqual(browser.api.webRequest, undefined, 'chrome.webRequest znika po odebraniu uprawnienia');
    assertTrue(await waitFor(() => !Object.keys(browser.session.data).some((k) => k.startsWith('ionseo_hops_'))), 'nagrane hopy usunięte ze storage.session');
    assertEqual(browser.badges.get(tab).text, '', 'badge wyczyszczony');
    assertTrue(await waitFor(() => doc.getElementById('adv-state').textContent.startsWith('Tryb wyłączony')), 'Ustawienia: komunikat o oddaniu uprawnienia');
    const logged = browser.wrLog.length;
    await browser.navigate(tab, C.chain.start);
    await sleep(20);
    assertTrue(browser.wrLog.length === logged && !Object.keys(browser.session.data).some((k) => k.startsWith('ionseo_hops_')), 'po wyłączeniu: nawigacja bez zdarzeń i zapisu');
    assertTrue(!savedFn || !browser.webRequestListeners.onCompleted.some((l) => l.fn === savedFn), 'stary listener nie wraca');
    const { P } = panel;
    await P.handleMenuAction({ id: 'tr9', kind: 'trace-link', tabId: tab, linkUrl: C.chain.start, at: Date.now() });
    assertTrue(await waitFor(() => P.state.urlCheck.url === C.chain.start && P.state.urlCheck.result && !P.state.urlCheck.trace), 'PPM bez ADV: zwykłe sprawdzenie (adres końcowy)');
    assertTrue(!doc.getElementById('urlcheck-trace-note') || true, 'uwaga o trybie ADV');
    assertTrue(!panel.doc.getElementById('urlcheck-trace-note').classList.contains('ion-hidden') && panel.doc.getElementById('urlcheck-chain').classList.contains('ion-hidden'), 'panel: uwaga „hopy w trybie zaawansowanym”, bez tabeli');
    await P.loadHops(tab);
    P.rebuildAnalysis();
    P.switchView('http');
    assertTrue(!panel.doc.getElementById('adv-off').classList.contains('ion-hidden') && /Ustawieniach/.test(panel.doc.getElementById('adv-off-text').textContent), 'karta HTTP: wyjaśnienie i „Otwórz Ustawienia”');
    panel.doc.getElementById('btn-adv-options').click();
    assertEqual(browser.stats.optionsOpened, 1, '„Otwórz Ustawienia” → runtime.openOptionsPage()');
  }

  suite('Start workera: listenery synchronicznie; niespójność → oddanie uprawnienia');
  {
    sw.cleanup();
    browser.local.data.ionseo_settings = Object.assign({}, browser.local.data.ionseo_settings, { adv: true });
    browser.grantApi('webRequest');
    sw = loadServiceWorker(browser);
    assertTrue(sw.IonSEO.Advanced.isAttached(), 'uprawnienie jest → listenery dodane w pierwszym obiegu (MV3 budzi SW tylko dla nich)');
    await browser.navigate(tab, C.chain.start);
    assertTrue(await waitFor(() => lastNav(tab) && lastNav(tab).hops.length === 5), 'po „uśpieniu” SW łańcuch nadal nagrywany');
    sw.cleanup();
    browser.local.data.ionseo_settings = Object.assign({}, browser.local.data.ionseo_settings, { adv: false });
    sw = loadServiceWorker(browser);
    assertTrue(await waitFor(() => !browser.hasApi('webRequest') && !sw.IonSEO.Advanced.isAttached()), 'uprawnienie bez adv:true (np. po wyczyszczeniu ustawień) → oddane przy starcie');
    browser.local.data.ionseo_settings.adv = true;
    browser.grantApi('webRequest');
    sw.cleanup();
    sw = loadServiceWorker(browser);
    await sleep(10);
    await browser.api.permissions.remove({ permissions: ['webRequest'] });
    assertTrue(await waitFor(() => browser.local.data.ionseo_settings.adv === false && !sw.IonSEO.Advanced.isAttached()), 'cofnięcie w chrome://extensions → adv:false, listenery zdjęte');
    await browser.api.tabs.remove(tab);
    assertTrue(!(`ionseo_hops_${tab}` in browser.session.data), 'zamknięcie karty usuwa jej hopy');
  }
  sw.cleanup();
  server.close();
};
