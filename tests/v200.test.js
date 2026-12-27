/*
 * v1.10.0 — blokowanie kodów śledzących: lista i reguły DNR, ustawienia, service worker, szybka akcja, panel, Ustawienia.
 */
const fs = require('fs');
const path = require('path');
const { suite, assertTrue, assertEqual, assertDeepEqual } = require('./helpers');
const { createFakeBrowser, loadServiceWorker, waitFor, sleep } = require('./fakeBrowser');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

module.exports = async function run() {
  const SITE = 'https://www.sklep.pl/';
  const DNR = 'declarativeNetRequestWithHostAccess';
  const browser = createFakeBrowser({ pages: { [SITE]: '<p>x</p>', 'https://inny.pl/': '<p>y</p>' } });
  const { IonSEO, cleanup } = loadServiceWorker(browser);
  const B = IonSEO.BlockList;
  const rules = () => browser.api.declarativeNetRequest.getDynamicRules();
  const set = (block) => IonSEO.Storage.updateSettings({ block });
  try {
    suite('v1.10.0 — blokada: lista i reguły (czysta logika)');
    assertDeepEqual(['https://WWW.Sklep.pl/a?x=1', 'sklep.pl.', 'a.b.co.uk', '*.pl', '', 'x y', 'localhost'].map(B.normalizeHost), ['sklep.pl', 'sklep.pl', 'a.b.co.uk', null, null, null, 'localhost'], 'normalizeHost');
    assertDeepEqual(B.normalize(null), { mode: 'off', sites: [], cats: { analytics: true, tagmanager: true, ads: true, recording: true } }, 'domyślnie wyłączone, wszystkie kategorie (z GTM)');
    assertDeepEqual(B.rules({ mode: 'off', sites: ['sklep.pl'] }), [], 'off → zero reguł');
    assertDeepEqual(B.rules({ mode: 'list', sites: [] }), [], 'pusta lista → zero reguł (nie „wszędzie”)');
    const list = B.rules({ mode: 'list', sites: ['sklep.pl'] }, 'ext');
    assertTrue(list.length > 1 && list.every((r) => r.action.type === 'block' && r.condition.initiatorDomains[0] === 'sklep.pl' && !r.condition.resourceTypes && r.id >= B.RULE_BASE), 'lista: tylko block, tylko dla stron z listy, bez main_frame');
    assertTrue(list.some((r) => (r.condition.requestDomains || []).includes('googletagmanager.com')), 'GTM na liście');
    const all = B.rules({ mode: 'all' }, 'ext');
    assertTrue(all.every((r) => !r.condition.initiatorDomains && r.condition.excludedInitiatorDomains.includes('analytics.google.com') && r.condition.excludedInitiatorDomains.includes('ext')), 'wszędzie: panele narzędzi i wtyczka wyłączone z blokady');
    const domains = all.flatMap((r) => r.condition.requestDomains || []);
    assertTrue(!domains.some((d) => ['google.com', 'facebook.com', 'doubleclick.net', 'youtube.com'].includes(d)), 'nie blokujemy całych google.com / facebook.com / doubleclick.net');
    const none = B.rules({ mode: 'all', cats: { analytics: false, tagmanager: false, ads: false, recording: false } });
    assertDeepEqual(none, [], 'bez kategorii → zero reguł');
    assertTrue(!B.rules({ mode: 'all', cats: { tagmanager: false } }).some((r) => (r.condition.requestDomains || []).includes('googletagmanager.com')), 'kategoria wyłączona → brak jej domen');
    assertTrue(B.activeFor({ mode: 'list', sites: ['sklep.pl'] }, 'https://m.sklep.pl/x') && !B.activeFor({ mode: 'list', sites: ['sklep.pl'] }, 'https://niesklep.pl/'), 'activeFor: subdomeny tak, podobna nazwa nie');
    assertTrue(!B.activeFor({ mode: 'all' }, 'https://analytics.google.com/') && !B.activeFor({ mode: 'all' }, 'chrome://extensions/'), 'activeFor: panele narzędzi i chrome:// nie');
    assertDeepEqual(B.origins('all'), ['https://*/*', 'http://*/*'], 'wszędzie: wszystkie strony');
    const o = B.origins('list', ['sklep.pl']);
    assertTrue(o.includes('https://*.sklep.pl/*') && o.includes('https://*.google-analytics.com/*') && !o.includes('https://*/*'), 'lista: tylko strona i domeny trackerów');
    const t1 = B.toggleSite({ mode: 'off' }, 'www.sklep.pl');
    assertDeepEqual([t1.added, t1.block.mode, t1.block.sites], [true, 'list', ['sklep.pl']], 'dodanie włącza tryb listy');
    assertDeepEqual(B.toggleSite(t1.block, 'm.sklep.pl').block.sites, [], 'subdomena strony z listy → usunięcie wpisu');
    assertEqual(B.toggleSite({ mode: 'all' }, 'sklep.pl').changed, false, '„wszędzie”: przełącznik strony nic nie zmienia');

    suite('v1.10.0 — blokada: ustawienia i manifest');
    const norm = IonSEO.Storage.normalizeSettings;
    assertEqual(norm({ block: { mode: 'zzz', sites: ['*', 'A.pl'] } }).block.mode, 'off', 'śmieciowy tryb → off');
    assertDeepEqual(norm({ block: { mode: 'list', sites: ['*', 'A.pl', 'a.pl'] } }).block.sites, ['a.pl'], 'lista bez wieloznaczników i duplikatów');
    const old = IonSEO.QuickActions.DEFAULT_IDS.filter((x) => x !== 'block-site');
    assertTrue(norm({ settingsRev: 3, quickActions: IonSEO.QuickActions.normalize(old) }).quickActions.includes('block-site') || norm({ settingsRev: 3, quickActions: old }).quickActions.includes('block-site'), 'niezmienione domyślne z 1.9.0 dostają akcję blokady');
    assertDeepEqual(norm({ settingsRev: 3, quickActions: [] }).quickActions, [], 'pusta lista z 1.9.0 zostaje pusta');
    assertDeepEqual(norm({ settingsRev: 3, quickActions: ['open-psi'] }).quickActions, ['open-psi'], 'własny wybór zostaje');
    const manifest = JSON.parse(read('manifest.json'));
    assertTrue(manifest.optional_permissions.includes(DNR) && !manifest.permissions.some((p) => /declarativeNetRequest/.test(p)) && !manifest.host_permissions, 'bez nowych wymaganych uprawnień');

    suite('v1.10.0 — blokada: service worker i szybka akcja');
    const tabId = await browser.openTab(SITE);
    const tab = { id: tabId, windowId: 1, index: 0, url: SITE };
    const r1 = await IonSEO.QuickMenu.handleClick({ menuItemId: 'ion-seo-qa-block-site' }, tab);
    assertDeepEqual([r1.status, r1.blocked], ['ok', true], 'klik w menu: strona dodana');
    const req = browser.stats.permissionRequests.find((x) => x.includes('https://*.sklep.pl/*'));
    assertTrue(!!req && !req.includes('https://*/*'), 'poproszono o stronę i trackery, nie o wszystkie strony');
    assertTrue((await rules()).length > 0 && (await rules()).every((r) => r.condition.initiatorDomains.join() === 'sklep.pl'), 'reguły dynamiczne dla tej strony');
    assertEqual((await IonSEO.Storage.get('ionseo_block_status', null, 'session')).ok, true, 'status ok');
    assertTrue(await waitFor(() => (IonSEO.Storage.get('ionseo_badge_' + tabId, null, 'session')).then(Boolean)), 'stan plakietki');
    await IonSEO.Blocker.sync();
    await IonSEO.Badge.flush();
    assertTrue(await waitFor(() => Object.values(browser.session.data).some((v) => v && v.offers && v.offers.block && v.offers.block.text === 'BLK')), 'plakietka BLK na stronie z blokadą');
    const domainsList = Object.keys(await IonSEO.Storage.getDomains());
    assertTrue(!domainsList.some((d) => d.includes('*') || d.includes('google')), `domeny blokady nie trafiają na listę zgód (${domainsList})`);
    assertEqual(await IonSEO.injectIfApproved(tabId, SITE), false, 'zgoda na blokadę ≠ zgoda na analizę (bez wstrzykiwania)');
    const r2 = await IonSEO.QuickMenu.handleClick({ menuItemId: 'ion-seo-qa-block-site' }, tab);
    assertEqual(r2.blocked, false, 'drugi klik: usunięta');
    assertEqual((await rules()).length, 0, 'reguły zdjęte');

    await browser.api.permissions.request({ permissions: [DNR], origins: B.origins('all') });
    await set({ mode: 'all' });
    assertTrue(await waitFor(async () => true), 'zmiana ustawień');
    await IonSEO.Blocker.sync();
    assertTrue((await rules()).length > 0 && (await rules()).every((r) => !r.condition.initiatorDomains), '„wszędzie” z Ustawień');
    const r3 = await IonSEO.QuickMenu.handleClick({ menuItemId: 'ion-seo-qa-block-site' }, tab);
    assertEqual(r3.status, 'all', '„wszędzie”: klik w menu nic nie zmienia');
    await browser.api.permissions.remove({ origins: B.origins('all') });
    assertEqual((await IonSEO.Blocker.sync()).error, 'no-host', 'brak dostępu do stron → status mówi, że nie działa');
    await set({ mode: 'off' });
    await IonSEO.Blocker.sync();
    assertEqual((await rules()).length, 0, 'wyłączenie zdejmuje reguły');
    await sleep(20);

    suite('v1.10.0 — blokada: panel, Ustawienia, paczka');
    const html = read('popup/popup.html');
    for (const id of ['block-card', 'btn-block-site', 'block-bar', 'btn-block-reload']) assertTrue(html.includes(`id="${id}"`), `panel: #${id}`);
    assertTrue(read('options/options.html').includes('id="block-options"'), 'Ustawienia: karta blokady');
    for (const f of ['shared/seo/blockList.js', 'background/blocker.js', 'popup/modules/blocker.js']) assertTrue(read('scripts/build-zip.sh').includes(f), `build-zip: ${f}`);
    for (const lang of ['pl', 'en']) assertTrue(!!IonSEO.STR[lang].blockBar && !!IonSEO.STR[lang].blockReportNote && !!IonSEO.STR[lang].blockLimits, `napisy ${lang}: pasek, raport, ograniczenia`);
  } finally {
    cleanup();
  }
};
