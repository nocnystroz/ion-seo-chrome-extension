/*
 * background/recorder.js („Przeładuj z nagrywaniem”) na fałszywej przeglądarce:
 * zgoda na domenę → registerContentScripts (MAIN + ISOLATED, document_start,
 * persistAcrossSessions:false) → tabs.reload → skrypty startują przed stroną →
 * REC_HELLO tylko dla nagrywanej karty → natychmiastowe wyrejestrowanie;
 * „bez hooków sieci”; sprzątanie osieroconych rejestracji przy starcie SW.
 */
const { suite, assertEqual, assertDeepEqual, assertTrue } = require('./helpers');
const { createFakeBrowser, loadServiceWorker, waitFor, sleep } = require('./fakeBrowser');

const API_BODY = JSON.stringify({ title: 'Nagłówek z API sklepu', items: ['Pierwszy produkt z API', 'Drugi produkt z API'] });

// Strona: pierwszy skrypt w <head> od razu woła fetch (to musi złapać nagranie).
const PAGE = {
  html: `<!doctype html><html><head><script>window.__early = fetch('/api/start').then(function (r) { return r.json(); }).then(function (d) { var h = document.createElement('h1'); h.textContent = d.title; document.body.appendChild(h); window.__done = true; });</script></head><body></body></html>`,
  scripts: true,
  early(w) {
    w.fetch = async (u) => new Response(API_BODY, { status: 200, headers: { 'content-type': 'application/json' } });
  },
};

module.exports = async function run() {
  const browser = createFakeBrowser({ pages: { 'https://sklep.pl/': PAGE, 'https://obca.pl/': PAGE }, granted: ['https://sklep.pl/*'] });
  const { IonSEO, cleanup } = loadServiceWorker(browser);
  const send = (msg) => new Promise((resolve) => browser.api.runtime.sendMessage(msg, resolve));
  const MSG = IonSEO.MSG;
  try {
    suite('recorder — start nagrywania');
    const tabId = await browser.openTab('https://sklep.pl/');
    const res = await send({ type: MSG.REC_START, tabId });
    assertTrue(res && res.ok && res.hooks, 'REC_START ze strony rozszerzenia → ok');
    const regs = browser.stats.registrations;
    assertDeepEqual(regs.map((r) => [r.id, r.world, r.runAt, r.persistAcrossSessions, r.allFrames]), [['ion-seo-rec-iso', 'ISOLATED', 'document_start', false, false], ['ion-seo-rec-main', 'MAIN', 'document_start', false, false]], 'rejestracja: ISOLATED + MAIN, document_start, bez persistAcrossSessions, tylko główna ramka');
    assertDeepEqual(regs[0].matches, ['https://sklep.pl/*'], 'matches = origin karty (nie wszystkie domeny)');
    assertDeepEqual(regs[1].js, ['content/main/netHook.js', 'content/main/domHook.js'], 'MAIN: netHook + domHook');
    assertTrue(regs[0].js.includes('content/recBoot.js') && !IonSEO.CONTENT_FILES.includes('content/recBoot.js'), 'recBoot.js tylko w rejestracji (zwykłe wstrzyknięcie nie startuje nagrania)');
    assertDeepEqual(browser.stats.reloads, [tabId], 'tabs.reload nagrywanej karty');
    assertTrue(await waitFor(() => browser.session.data[IonSEO.recSessionKey(tabId)] && browser.session.data[IonSEO.recSessionKey(tabId)].state === 'recording'), 'REC_HELLO z karty → stan „recording” w storage.session');
    assertTrue(await waitFor(async () => (await browser.api.scripting.getRegisteredContentScripts()).length === 0), 'po REC_HELLO rejestracja usunięta (inne karty domeny jej nie dostaną)');
    const w = browser.tabWindow(tabId);
    assertTrue(await waitFor(() => w.__done), 'strona działa z hookami');
    const snap = w.IonSEO.NetRec.snapshot();
    assertTrue(snap.records.some((r) => r.url === 'https://sklep.pl/api/start' && /Nagłówek z API/.test(r.body || '')), 'fetch z pierwszego skryptu <head> złapany razem z ciałem (hook przed stroną)');
    assertTrue(snap.status.mode === 'record' && snap.status.running, 'mutationLog w trybie „record”');
    assertTrue(browser.stats.registeredRuns.some((r) => r.id === 'ion-seo-rec-main' && r.tabId === tabId), 'skrypty z rejestracji wykonane przy ładowaniu');

    suite('recorder — inne karty i stany');
    const other = { tab: { id: 999 }, frameId: 0, url: 'https://sklep.pl/' };
    assertDeepEqual(await IonSEO.Recorder.hello(other), { record: false }, 'REC_HELLO z innej karty tej domeny → record:false (wyłącza się)');
    assertDeepEqual(await IonSEO.Recorder.hello({ tab: { id: tabId }, frameId: 3 }), { record: false }, 'ramka podrzędna → record:false');
    await browser.api.storage.session.set({ [IonSEO.recSessionKey(tabId)]: { state: 'armed', armedAt: Date.now() - 61000 } });
    assertDeepEqual(await IonSEO.Recorder.hello({ tab: { id: tabId }, frameId: 0 }), { record: false }, 'uzbrojenie starsze niż 60 s → record:false');
    const stop = await send({ type: MSG.REC_STOP, tabId });
    assertTrue(stop && stop.ok && stop.unregistered, 'REC_STOP → brak rejestracji');
    // Content script nie może sam zarejestrować skryptów (REC_START tylko ze stron rozszerzenia).
    let fromContent = null;
    w.chrome.runtime.sendMessage({ type: MSG.REC_START, tabId }, (r) => (fromContent = r === undefined ? 'ignored' : r));
    await waitFor(() => fromContent !== null);
    assertEqual(fromContent, 'ignored', 'REC_START z content scriptu ignorowany');
    assertEqual((await browser.api.scripting.getRegisteredContentScripts()).length, 0, 'brak rejestracji po próbie z content scriptu');

    suite('recorder — bez zgody, bez hooków, sprzątanie');
    const foreign = await browser.openTab('https://obca.pl/');
    const denied = await send({ type: MSG.REC_START, tabId: foreign });
    assertEqual(denied.error, 'needs-permission', 'domena bez stałej zgody → needs-permission (nigdy bez zgody)');
    assertEqual((await browser.api.scripting.getRegisteredContentScripts()).length, 0, 'bez zgody nic nie zarejestrowano');
    // v1.0.1 (UX-2b): wyłączony moduł „Mapa AJAX” — REC_START odrzucony, nic nie rejestrujemy.
    await browser.api.storage.local.set({ ionseo_settings: { modules: { ajax: false } } });
    browser.stats.registrations.length = 0;
    const off = await send({ type: MSG.REC_START, tabId });
    assertTrue(off && off.ok === false && off.error === 'module-off', 'moduł AJAX wyłączony → REC_START: module-off');
    assertTrue(!browser.stats.registrations.length && (await browser.api.scripting.getRegisteredContentScripts()).length === 0, 'moduł AJAX wyłączony → brak rejestracji skryptów');
    await browser.api.storage.local.set({ ionseo_settings: {} });
    browser.stats.registrations.length = 0;
    const nh = await send({ type: MSG.REC_START, tabId, noHooks: true });
    assertTrue(nh.ok && !nh.hooks && browser.stats.registrations.map((r) => r.id).join() === 'ion-seo-rec-iso', '„bez hooków sieci”: tylko ISOLATED (MutationObserver), bez MAIN');
    assertTrue(await waitFor(() => browser.tabWindow(tabId) && browser.tabWindow(tabId).__done), 'strona bez hooków działa');
    const w2 = browser.tabWindow(tabId);
    assertEqual(w2.IonSEO.NetRec.snapshot().records.length, 0, 'bez hooków: zero żądań z hooka');
    assertTrue(w2.fetch.toString().includes('API_BODY'), 'bez hooków: fetch strony nietknięty');
    assertTrue(await waitFor(async () => (await browser.api.scripting.getRegisteredContentScripts()).length === 0), 'bez hooków: rejestracja też usunięta po REC_HELLO');
    await browser.api.scripting.registerContentScripts([{ id: 'ion-seo-rec-iso', js: ['content/recBoot.js'], matches: ['https://sklep.pl/*'] }]);
    await browser.api.storage.session.set({ [IonSEO.recSessionKey(tabId)]: { state: 'recording' } });
    const again = loadServiceWorker(browser);
    assertTrue(await waitFor(async () => (await browser.api.scripting.getRegisteredContentScripts()).length === 0), 'start SW: osierocone rejestracje ion-seo-rec-* usunięte');
    again.cleanup();
    // v1.0.0 (D-97): nawigacja na inny origin usuwa nagranie, ten sam origin i „armed” — nie
    const RK = IonSEO.recSessionKey(tabId);
    await browser.api.storage.session.set({ [RK]: { state: 'done', url: 'https://sklep.pl/a', records: [] } });
    assertEqual(await IonSEO.Recorder.forgetOnNavigation(tabId, 'https://sklep.pl/b'), false, 'nawigacja w tym samym originie: nagranie zostaje');
    await browser.api.storage.session.set({ [RK]: { state: 'armed', url: 'https://sklep.pl/a', armedAt: Date.now() } });
    assertEqual(await IonSEO.Recorder.forgetOnNavigation(tabId, undefined), false, '„armed” (przeładowanie z nagrywaniem) nie jest kasowane');
    await browser.api.storage.session.set({ [RK]: { state: 'done', url: 'https://sklep.pl/a', records: [] } });
    assertTrue(await IonSEO.Recorder.forgetOnNavigation(tabId, 'https://inny.pl/') && !(RK in browser.session.data), 'nawigacja na inny origin: nagranie usunięte ze storage.session');
    await browser.api.storage.session.set({ [RK]: { state: 'done', url: 'https://sklep.pl/a', records: [] } });
    assertTrue(await IonSEO.Recorder.forgetOnNavigation(tabId, undefined), 'adres ukryty (domena bez zgody) = inny origin → usunięte');
    await browser.api.tabs.remove(tabId);
    assertTrue(await waitFor(() => !(IonSEO.recSessionKey(tabId) in browser.session.data)), 'tabs.onRemoved czyści ionseo_rec_<id>');
  } finally {
    cleanup();
  }
};
