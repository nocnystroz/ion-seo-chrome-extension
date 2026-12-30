/*
 * Szybkie akcje w menu PPM ikony wtyczki (shared/quickActions.js, background/quickActions.js, Ustawienia):
 *  - czysta logika: walidacja listy, układ menu (limit 6 pozycji najwyższego poziomu → podmenu „Więcej”),
 *    adresy PSI (bez sekretów) i CrUX Vis (origin), tylko http(s);
 *  - rejestracja: domyślnie żadnej pozycji w kontekście action; wybór w Ustawieniach → menu przerejestrowane,
 *    akcje wyłączonego modułu ukryte;
 *  - wykonanie: prośba o opcjonalne uprawnienie SYNCHRONICZNIE w obsłudze kliknięcia (przed await), zakres
 *    = karta (origin / serwis), potwierdzenie drugim kliknięciem dla akcji usuwających dane, kopia ciasteczek
 *    do cofnięcia w formacie zakładki Ciasteczka, plakietka „?/OK/–/!” na kilka sekund;
 *  - Chrome odrzuca prośbę z service workera → Ustawienia z komunikatem i przyciskiem nadania uprawnienia.
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertDeepEqual, assertTrue } = require('./helpers');
const { createFakeBrowser, loadServiceWorker, waitFor, sleep, addWebApis } = require('./fakeBrowser');

const ROOT = path.join(__dirname, '..');

async function bootOptions(browser) {
  const html = fs.readFileSync(path.join(ROOT, 'options/options.html'), 'utf8');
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

const actionItems = (browser) => [...browser.menus.items.values()].filter((i) => (i.contexts || []).includes('action'));

module.exports = async function run() {
  const SITE = 'https://przyklad.pl/';
  const browser = createFakeBrowser({
    pages: { 'https://pokaz.pl/': '<h1>A</h1><h2>B</h2><img src="a.png"><img src="b.png" alt="B"><a href="/in">in</a><a href="https://www.pokaz.pl/in2"></a><a href="https://obcy.pl/" rel="nofollow">x</a><a href="#">h</a><div itemscope itemtype="https://schema.org/Product">p</div><script type="application/ld+json">{}</scr' + 'ipt><p style="color:red">s</p>', [SITE]: '<p>x</p>', 'https://przyklad.pl/?token=abc123&x=1': '<p>y</p>' },
    cookies: [
      { name: 'sid', value: 'SEKRET-1', domain: 'przyklad.pl' },
      { name: 'pref', value: 'v2', domain: '.przyklad.pl', hostOnly: false },
      { name: 'obcy', value: 'zostaje', domain: 'inna.pl' },
    ],
  });
  const { IonSEO, cleanup } = loadServiceWorker(browser);
  const Q = IonSEO.QuickActions;
  const QM = IonSEO.QuickMenu;
  const setSettings = (patch) => IonSEO.Storage.updateSettings(patch);
  const click = (id, tab) => QM.handleClick({ menuItemId: Q.PREFIX + id }, tab);
  try {
    suite('Szybkie akcje — czysta logika (shared/quickActions.js)');
    const ORIG = Q.IDS.slice(0, 8);
    assertDeepEqual(ORIG, ['hard-reload', 'clear-cache', 'clear-cookies', 'clear-storage', 'unregister-sw', 'js-off', 'open-psi', 'open-crux'], '8 akcji w stałej kolejności');
    assertEqual(Q.IDS.length, 23, 'v1.8.1: +13 akcji „Pokaż na stronie”; v1.10.0: blokada');
    assertDeepEqual(Q.normalize(['open-psi', 'zzz', 'hard-reload', 'open-psi', 7, null]), ['hard-reload', 'open-psi'], 'normalize: tylko znane id, bez duplikatów, kolejność ACTIONS');
    assertDeepEqual(Q.normalize('hard-reload'), [], 'normalize: nie-tablica → []');
    assertDeepEqual(Q.layout(['hard-reload', 'open-psi']), { show: [], top: ['hard-reload', 'open-psi'], more: [] }, 'układ ≤ 6: wszystko na górze');
    const six = Q.IDS.slice(0, 6);
    assertEqual(Q.layout(six).top.length, 6, 'układ = 6: sześć na górze (limit Chrome)');
    const all = Q.layout(ORIG);
    assertEqual(all.top.length, 5, 'układ 8: 5 na górze');
    assertDeepEqual(all.more, ['js-off', 'open-psi', 'open-crux'], 'układ 8: reszta w podmenu „Więcej”');
    const items8 = Q.menuItems({ quickActions: ORIG, modules: {} });
    assertEqual(items8.filter((i) => !i.parentId).length, Q.TOP_LIMIT, 'menuItems: najwyższy poziom = 6 (5 akcji + „Więcej”)');
    assertTrue(items8.every((i) => JSON.stringify(i.contexts) === '["action"]'), 'menuItems: wyłącznie kontekst action (menu ikony)');
    assertDeepEqual(Q.enabled({ quickActions: ['clear-cookies', 'hard-reload', 'js-off'], modules: { cookies: false } }), ['hard-reload', 'js-off'], 'moduł wyłączony → jego akcja ukryta');
    assertEqual(Q.actionOf('ion-seo-qa-clear-cache'), 'clear-cache', 'actionOf: id pozycji → akcja');
    assertEqual(Q.actionOf('ion-seo-qa-more'), null, 'actionOf: „Więcej” to nie akcja');
    assertEqual(Q.actionOf('ion-seo-pick'), null, 'actionOf: pozycje PPM strony nie są szybkimi akcjami');
    assertEqual(Q.target('chrome://extensions/'), null, 'target: tylko http(s)');
    assertDeepEqual(Q.target('https://a.pl:8443/x?y=1'), { url: 'https://a.pl:8443/x?y=1', origin: 'https://a.pl:8443', host: 'a.pl' }, 'target: url, origin, host');
    const psi = Q.psiUrl('https://przyklad.pl/?token=abc123&x=1');
    assertTrue(psi.startsWith('https://pagespeed.web.dev/report?url=') && !psi.includes('abc123') && psi.includes(encodeURIComponent('[redacted]')), 'PSI: parametr-sekret zamieniony na [redacted]');
    assertTrue(Q.cruxUrl('https://przyklad.pl/a/b?q=1').endsWith('&url=' + encodeURIComponent('https://przyklad.pl')), 'CrUX Vis: tylko origin');

    suite('Szybkie akcje — ustawienia i rejestracja w menu ikony');
    const d = await IonSEO.Storage.getSettings();
    assertDeepEqual([d.quickActions, d.quickConfirm], [Q.normalize(Q.DEFAULT_IDS), true], 'v1.8.1: domyślne akcje, potwierdzenie włączone');
    assertDeepEqual(IonSEO.Storage.normalizeSettings({ quickActions: ['zzz', 'open-crux'], quickConfirm: 'nie' }).quickActions, ['open-crux'], 'zapis: nieznane id odrzucone');
    await browser.fireInstalled();
    assertTrue(await waitFor(() => actionItems(browser).length === Q.DEFAULT_IDS.length + 1), 'domyślnie: akcje + podmenu „Pokaż na stronie”');
    assertEqual(actionItems(browser).filter((i) => !i.parentId).length, 6, 'domyślnie 6 pozycji najwyższego poziomu');
    const norm = IonSEO.Storage.normalizeSettings;
    assertDeepEqual(norm({ settingsRev: 2, quickActions: [] }).quickActions, Q.normalize(Q.DEFAULT_IDS), 'migracja 1.8.0: pusta lista → domyślne');
    assertDeepEqual(norm({ settingsRev: 2, quickActions: ['open-psi'] }).quickActions, ['open-psi'], 'migracja: własny wybór zostaje');
    assertDeepEqual(norm({ settingsRev: 3, quickActions: [] }).quickActions, [], 'od 1.8.1 pusta lista to świadomy wybór');
    const everything = Q.menuItems({ quickActions: Q.IDS, modules: {} });
    assertEqual(everything.filter((i) => !i.parentId).length, Q.TOP_LIMIT, 'wszystkie 23: najwyżej 6 pozycji na górze');
    await setSettings({ quickActions: ORIG });
    assertTrue(await waitFor(() => actionItems(browser).length === 9), 'wybór w Ustawieniach → SW przerejestrował menu (8 akcji + „Więcej”)');
    assertDeepEqual(browser.menus.errors, [], 'rejestracja bez błędów (duplikaty / brak rodzica)');
    assertEqual(actionItems(browser).filter((i) => !i.parentId).length, 6, 'najwyższy poziom: 6 pozycji (ACTION_MENU_TOP_LEVEL_LIMIT)');
    assertEqual(browser.menus.items.get('ion-seo-qa-open-psi').parentId, Q.MORE_ID, 'nadmiarowe akcje w podmenu „Więcej szybkich akcji”');
    assertEqual(browser.menus.items.get('ion-seo-qa-clear-cookies').title, 'Usuń ciasteczka tej witryny', 'tytuły PL z strings.js');
    assertTrue(browser.menus.items.has('ion-seo-pick'), 'menu PPM strony bez zmian');
    await setSettings({ quickActions: ['hard-reload', 'clear-cookies'], modules: { cookies: false } });
    assertTrue(await waitFor(() => actionItems(browser).length === 1 && browser.menus.items.has('ion-seo-qa-hard-reload')), 'moduł Ciasteczka wyłączony → „Usuń ciasteczka” znika z menu');
    const tabId = await browser.openTab(SITE);
    const tab = { id: tabId, windowId: 1, index: 0, url: SITE };
    const r0 = await click('clear-cookies', tab);
    assertEqual(r0.status, 'disabled', 'kliknięcie nieaktualnej pozycji wyłączonego modułu → nic się nie dzieje');
    await setSettings({ quickActions: ORIG, modules: {} });

    suite('Szybkie akcje — twarde przeładowanie i strony spoza http(s)');
    const reloads = browser.stats.reloads.length;
    const rr = await click('hard-reload', tab);
    assertEqual(rr.status, 'ok', 'hard-reload: ok');
    assertTrue(browser.stats.reloads.length === reloads + 1 && browser.stats.reloadOpts[browser.stats.reloadOpts.length - 1].bypassCache === true, 'hard-reload: tabs.reload z bypassCache');
    await sleep(20);
    const reqBefore = browser.stats.permissionRequests.length;
    const ru = await click('clear-cookies', { id: tabId, windowId: 1, url: 'chrome://extensions/' });
    assertEqual(ru.status, 'unsupported', 'strona chrome:// → „tylko http(s)”');
    assertEqual(browser.stats.permissionRequests.length, reqBefore, 'strona chrome:// → bez prośby o uprawnienie');

    suite('Szybkie akcje — ciasteczka: gest, potwierdzenie, kopia do cofnięcia');
    browser.eventLog.length = 0;
    const p1 = click('clear-cookies', tab);
    // Prośba o uprawnienie musi paść synchronicznie (przed pierwszym await w obsłudze kliknięcia).
    assertDeepEqual(browser.stats.permissionRequests[browser.stats.permissionRequests.length - 1], ['https://przyklad.pl/*', 'http://przyklad.pl/*', 'https://www.przyklad.pl/*', 'http://www.przyklad.pl/*'], 'prośba SYNCHRONICZNIE w geście: cookies + zgoda na domenę karty (z www)');
    assertDeepEqual(browser.stats.apiRequests[browser.stats.apiRequests.length - 1], ['cookies'], 'prośba o opcjonalne uprawnienie cookies');
    const r1 = await p1;
    assertEqual(r1.status, 'armed', 'pierwsze kliknięcie tylko uzbraja (potwierdzenie drugim kliknięciem)');
    assertEqual(browser.cookieJar.size, 3, 'po pierwszym kliknięciu nic nie usunięto');
    assertTrue(await waitFor(() => browser.badges.get(tabId) && browser.badges.get(tabId).text === '?'), 'plakietka „?” — kliknij ponownie');
    assertTrue(/ponownie w ciągu 5 s/.test(browser.badges.get(tabId).title) && /przyklad\.pl/.test(browser.badges.get(tabId).title), 'podpowiedź ikony: co kliknąć i zakres (serwis)');
    const title = () => browser.menus.items.get('ion-seo-qa-clear-cookies').title;
    assertEqual(title(), '⚠ Kliknij ponownie: Usuń ciasteczka tej witryny', 'menu mówi, że trzeba potwierdzić');
    const rOther = await click('clear-cache', tab);
    assertEqual(title(), 'Usuń ciasteczka tej witryny', 'uzbrojona inna akcja → zwykła nazwa');
    assertEqual(rOther.status, 'armed', 'inna akcja nie potwierdza uzbrojonej (każda akcja osobno)');
    await click('clear-cookies', tab); // uzbraja ponownie (poprzednie uzbrojenie nadpisała inna akcja)
    const r2 = await click('clear-cookies', tab);
    assertEqual(r2.status, 'ok', 'drugie kliknięcie w 5 s → wykonanie');
    assertEqual(r2.removed, 2, 'usunięto 2 ciasteczka serwisu przyklad.pl');
    assertDeepEqual([...browser.cookieJar.values()].map((c) => c.name), ['obcy'], 'ciasteczko innej domeny zostaje (zakres = serwis karty)');
    const undo = browser.session.data[QM.UNDO_KEY];
    assertTrue(undo && undo.site === 'przyklad.pl' && undo.cookies.length === 2 && undo.labelKey === 'undoLabelClear', 'kopia do cofnięcia w storage.session w formacie zakładki Ciasteczka');
    assertTrue(!JSON.stringify(browser.local.data).includes('SEKRET-1'), 'wartości ciasteczek nie trafiają do storage.local');
    assertTrue(await waitFor(() => browser.badges.get(tabId).text === 'OK' && /Cofnij/.test(browser.badges.get(tabId).title)), 'plakietka „OK” z informacją o cofnięciu');
    const restored = await IonSEO.Cookies.toSetDetails(undo.cookies.find((c) => c.name === 'sid'));
    assertTrue(restored && restored.url === 'http://przyklad.pl/' && restored.value === 'SEKRET-1', 'kopia daje się przywrócić tym samym kodem co „Cofnij” w panelu');
    await click('clear-cookies', tab);
    const r3 = await click('clear-cookies', tab);
    assertEqual(r3.status, 'empty', 'brak ciasteczek → nic do usunięcia');
    assertEqual(browser.session.data[QM.UNDO_KEY].cookies.length, 2, 'pusta operacja nie nadpisuje kopii do cofnięcia');

    suite('Szybkie akcje — cache, storage, Service Workery (bez potwierdzenia)');
    await setSettings({ quickConfirm: false });
    const rc = await click('clear-cache', tab);
    assertEqual(rc.status, 'ok', 'quickConfirm wyłączone → od razu');
    assertDeepEqual(browser.stats.browsingData[browser.stats.browsingData.length - 1], { options: { origins: ['https://przyklad.pl'] }, types: { cache: true } }, 'browsingData: tylko HTTP cache originu karty');
    const rs = await click('clear-storage', tab);
    assertEqual(rs.status, 'ok', 'clear-storage: ok');
    assertDeepEqual(browser.stats.browsingData[browser.stats.browsingData.length - 1].types, { localStorage: true, indexedDB: true, cacheStorage: true, serviceWorkers: true }, 'clear-storage: magazyny i SW originu (bez ciasteczek i HTTP cache)');
    await waitFor(() => browser.tabWindow(tabId));
    const regs = [{ unregister: async () => true }, { unregister: async () => true }];
    Object.defineProperty(browser.tabWindow(tabId).navigator, 'serviceWorker', { configurable: true, value: { getRegistrations: async () => regs } });
    browser.grantActiveTab(tabId); // grant activeTab z kliknięcia w menu
    const rw = await click('unregister-sw', tab);
    assertEqual(rw.status, 'ok', 'unregister-sw: ok (grant activeTab, bez uprawnień opcjonalnych)');
    assertEqual(rw.unregistered, 2, 'unregister-sw: 2 rejestracje originu');
    await setSettings({ quickConfirm: true });

    suite('Szybkie akcje — JS na karcie, narzędzia zewnętrzne');
    const rj = await click('js-off', tab);
    assertTrue(rj.status === 'ok' && rj.jsOff === true, 'js-off: wyłączono JS (reguła DNR)');
    assertDeepEqual(browser.stats.apiRequests[browser.stats.apiRequests.length - 1], ['declarativeNetRequestWithHostAccess'], 'js-off: prośba o DNR w geście');
    assertTrue(await waitFor(() => browser.badges.get(tabId).text === 'NOJS' || browser.badges.get(tabId).text === 'OK'), 'plakietka NOJS (JsOff)');
    const rj2 = await click('js-off', tab);
    assertTrue(rj2.status === 'ok' && rj2.jsOff === false, 'js-off ponownie: JS znów włączony');
    const created = browser.stats.created.length;
    const rp = await click('open-psi', { id: tabId, windowId: 1, index: 0, url: 'https://przyklad.pl/?token=abc123&x=1' });
    assertEqual(rp.status, 'ok', 'open-psi: ok');
    const psiOpened = browser.stats.created[created];
    assertTrue(psiOpened && psiOpened.startsWith('https://pagespeed.web.dev/report?url=') && !psiOpened.includes('abc123'), 'open-psi: nowa karta bez sekretu z adresu');
    await click('open-crux', tab);
    assertTrue(String(browser.stats.created[created + 1]).startsWith('https://cruxvis.withgoogle.com/'), 'open-crux: nowa karta CrUX Vis');
    const rl = await click('open-psi', { id: tabId, windowId: 1, url: 'http://localhost:3000/' });
    assertEqual(rl.status, 'local', 'adres lokalny nie trafia do zewnętrznego narzędzia');
    assertEqual(browser.stats.created.length, created + 2, 'adres lokalny: bez nowej karty');

    suite('Szybkie akcje — plakietka wygasa (także po restarcie workera)');
    await IonSEO.Badge.offer(tabId, 'quick', { text: 'OK', color: '#067647', title: 'x', until: Date.now() - 1 });
    await IonSEO.Badge.reapply(tabId);
    await IonSEO.Badge.flush();
    assertTrue(browser.badges.get(tabId).text !== 'OK', 'komunikat po czasie ważności nie jest rysowany');

    suite('Szybkie akcje — Chrome odrzuca prośbę z service workera → Ustawienia');
    const realRequest = browser.api.permissions.request;
    browser.api.permissions.request = () => {
      throw new Error('This function must be called during a user gesture');
    };
    browser.api.permissions.remove({ permissions: ['browsingData'] });
    await setSettings({ quickConfirm: false });
    const opened = browser.stats.optionsOpened || 0;
    const rg = await click('clear-storage', tab);
    browser.api.permissions.request = realRequest;
    assertEqual(rg.status, 'need-settings', 'brak gestu w SW → przekierowanie do Ustawień');
    assertEqual(browser.stats.optionsOpened, opened + 1, 'otwarto stronę Ustawień');
    assertTrue(browser.session.data[QM.NOTICE_KEY] && browser.session.data[QM.NOTICE_KEY].perm === 'browsingData', 'komunikat dla Ustawień w storage.session');
    assertTrue(/Ustawienia/.test(browser.badges.get(tabId).title), 'plakietka „!” wyjaśnia, co zrobić');
    await setSettings({ quickConfirm: true });

    suite('Szybkie akcje — „Pokaż na stronie”');
    const LINKS = 'https://pokaz.pl/';
    await setSettings({ quickActions: Q.IDS, modules: {} });
    const sid = await browser.openTab(LINKS);
    const stab = { id: sid, windowId: 1, index: 0, url: LINKS };
    browser.grantActiveTab(sid);
    const before = browser.stats.permissionRequests.length;
    const expect = { 'show-headings': 2, 'show-alts': 2, 'show-noalt': 1, 'show-internal': 2, 'show-external': 1, 'show-nofollow': 1, 'show-noanchor': 2, 'show-schema': 1, 'show-outline': 0, 'show-lcp': 0, 'show-cls': 0 };
    for (const [id, n] of Object.entries(expect)) {
      const r = await click(id, stab);
      assertTrue(r.status === 'ok' && r.off === false && r.total === n, `${id}: ${n} elementów (${JSON.stringify(r)})`);
    }
    const w = browser.tabWindow(sid);
    await click('show-headings', stab);
    assertDeepEqual(Object.keys(w.IonSEO.Highlighter.state().counts), ['qa-headings'], 'jedna grupa naraz');
    assertEqual((await click('show-headings', stab)).off, true, 'drugie kliknięcie wyłącza');
    assertDeepEqual(Object.keys(w.IonSEO.Highlighter.state().counts), [], 'nakładka pusta po wyłączeniu');
    await click('css-off', stab);
    assertTrue(w.IonSEO.DevTools.status().cssOff, 'css-off: style wyłączone');
    w.IonSEO.Highlighter.closeButton().dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    assertTrue(!w.IonSEO.DevTools.status().cssOff, '✕ na stronie przywraca CSS');
    await click('css-off', stab);
    w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' }));
    assertTrue(!w.IonSEO.DevTools.status().cssOff, 'Esc przywraca CSS');
    await click('css-off', stab);
    await click('css-off', stab);
    assertTrue(!w.IonSEO.DevTools.status().cssOff, 'drugie kliknięcie przywraca CSS');
    assertEqual(browser.stats.permissionRequests.length, before, '„Pokaż na stronie” nie prosi o żadne uprawnienie');
    assertEqual((await click('show-headings', { id: sid, windowId: 1, url: 'chrome://extensions/' })).status, 'unsupported', 'chrome:// — nie działa');
    await setSettings({ quickActions: ORIG });

    suite('Szybkie akcje — ptaszki przy przełącznikach');
    await setSettings({ quickActions: Q.IDS, modules: {} });
    const item = (id) => browser.menus.items.get(Q.PREFIX + id) || {};
    assertTrue(await waitFor(() => item('show-headings').type === 'checkbox'), '„Pokaż na stronie” to pozycje z ptaszkiem');
    assertDeepEqual(['js-off', 'block-site', 'css-off', 'pick', 'hard-reload', 'clear-cache'].map((id) => item(id).type || 'normal'), ['checkbox', 'checkbox', 'checkbox', 'normal', 'normal', 'normal'], 'ptaszek tylko przy przełącznikach');
    browser.api.tabs.query = async () => [{ id: sid, url: LINKS }];
    await click('show-headings', stab);
    assertEqual(item('show-headings').checked, true, 'włączone → ptaszek');
    await click('show-alts', stab);
    assertDeepEqual([item('show-headings').checked, item('show-alts').checked], [false, true], 'jedna grupa naraz → jeden ptaszek');
    await click('show-alts', stab);
    assertEqual(item('show-alts').checked, false, 'wyłączone → bez ptaszka');
    await click('show-headings', stab);
    await QM.forgetShown(sid);
    assertEqual(item('show-headings').checked, false, 'nawigacja / ✕ na stronie → bez ptaszka');
    await click('js-off', stab);
    assertEqual(item('js-off').checked, true, 'JS wyłączony → ptaszek');
    await click('js-off', stab);
    assertEqual(item('js-off').checked, false, 'JS włączony → bez ptaszka');
    await setSettings({ block: { mode: 'all' } });
    await QM.sync();
    assertDeepEqual([item('block-site').checked, item('block-site').enabled], [true, false], 'blokada wszędzie → ptaszek, pozycja nieaktywna');
    await setSettings({ block: { mode: 'off' }, quickActions: ORIG });

    suite('Szybkie akcje — strona Ustawień');
    const { doc, O } = await bootOptions(browser);
    const boxes = [...doc.querySelectorAll('#qa-list input[data-quick-action]')];
    assertEqual(boxes.length, 23, 'Ustawienia: 23 akcji do wyboru');
    assertDeepEqual(boxes.filter((b) => b.checked).map((b) => b.dataset.quickAction), ORIG, 'zaznaczone = settings.quickActions');
    assertTrue(doc.getElementById('qa-confirm').checked, 'potwierdzenie drugim kliknięciem włączone');
    assertTrue(doc.querySelectorAll('#qa-list .ion-qa-tag.danger').length === 4, 'akcje usuwające dane oznaczone (4)');
    assertTrue(!doc.getElementById('qa-notice').classList.contains('ion-hidden') && /browsingData/.test(doc.getElementById('qa-notice-text').textContent), 'komunikat „potrzebne uprawnienie” widoczny');
    const okGrant = await O.grantQuickNotice();
    assertTrue(okGrant && browser.hasApi('browsingData'), 'przycisk nadaje uprawnienie (w geście)');
    assertTrue(!browser.session.data[QM.NOTICE_KEY] && doc.getElementById('qa-notice').classList.contains('ion-hidden'), 'po nadaniu komunikat znika');
    await O.setQuickAction('open-crux', false);
    assertTrue(!browser.local.data.ionseo_settings.quickActions.includes('open-crux'), 'odznaczenie zapisuje settings.quickActions');
    assertTrue(await waitFor(() => !browser.menus.items.has('ion-seo-qa-open-crux') && actionItems(browser).length === 8), 'SW usuwa pozycję z menu ikony (7 akcji → 5 + „Więcej”)');
    const plan = await O.settingsPlan(JSON.stringify({ format: 'ion-seo-settings', v: 1, settings: { quickActions: ['hard-reload'], quickConfirm: false } }));
    assertDeepEqual(plan.accepted, { quickActions: ['hard-reload'], quickConfirm: false }, 'import ustawień: quickActions i quickConfirm przechodzą walidację');
    const plan2 = await O.settingsPlan(JSON.stringify({ format: 'ion-seo-settings', v: 1, settings: { quickActions: 'hard-reload' } }));
    assertDeepEqual(plan2.rejected, ['quickActions'], 'import ustawień: quickActions nie-tablica odrzucone');
  } finally {
    cleanup();
  }
};
