/*
 * v1.8.0 „Pełne możliwości i czytelność” (D-272…D-276):
 *  - „Włącz pełne możliwości”: karta pierwszego uruchomienia w panelu (jedno okno zgody: opcjonalne webRequest + domena karty,
 *    w geście kliknięcia), „Na razie pomiń”, uczciwy komunikat o ponownym uruchomieniu; ten sam przycisk w Ustawieniach;
 *    bez nowych WYMAGANYCH uprawnień (wspólna logika: shared/advMode.js);
 *  - plakietka na ikonie domyślnie włączona; świadome wyłączenie zostaje (migracja zapisów sprzed 1.8.0, settingsRev);
 *  - czytelność: **wyróżnienia** i „Więcej” w napisach (bez innerHTML, tekst ze strony nie uruchamia znaczników), werdykt
 *    audytu słowem + ikoną obok koloru;
 *  - CrUX Vis: pusty widok = brak danych CrUX dla originu;
 *  - dokumentacja: CHANGELOG.md, opis sklepu bez formatowania, link do changelogu, prywatność.
 * Zasada (WK-09): bez asercji opartych na zegarze ściennym — stany i limity oczekiwania.
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertDeepEqual, assertTrue } = require('./helpers');
const { createFakeBrowser, loadServiceWorker, waitFor, addWebApis } = require('./fakeBrowser');
const { bootPanel } = require('./popup.test.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

function loadLib() {
  const sandbox = { self: {} };
  for (const f of ['shared/strings.js', 'shared/permissions.js', 'shared/modules.js', 'shared/badge.js', 'shared/quickActions.js', 'shared/storage.js']) new Function('self', read(f))(sandbox.self);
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
const PAGE = '<html lang="pl"><head><title>Buty trekkingowe damskie — sklep testowy</title><meta name="description" content="Opis strony testowej."></head><body><h1>Buty</h1><p>Treść.</p></body></html>';

module.exports = async function run() {
  const IonSEO = loadLib();

  // ============================================================ czytelność: znaczniki w napisach
  suite('v1.8.0 — napisy: **wyróżnienia** i „||” (Więcej) rozstrzygane na szablonie, t() zwraca czysty tekst');
  {
    const { STR, t, rich } = IonSEO;
    STR.pl.__t180 = 'Werdykt: **$1** — kliknij **„Sprawdź”**.|| Reszta $2.';
    STR.en.__t180 = 'Verdict: **$1** — click **“Check”**.|| Rest $2.';
    IonSEO.setLang('pl');
    assertEqual(t('__t180', 'OK', 'x'), 'Werdykt: OK — kliknij „Sprawdź”. Reszta x.', 't(): znaczniki usunięte, podstawienia jak dotąd');
    const r = rich('__t180', 'a**b||c', '$1');
    assertDeepEqual(r.main.map((s) => [s.text, s.key]), [['Werdykt: ', false], ['a**b||c', true], [' — kliknij ', false], ['„Sprawdź”', true], ['.', false]], 'rich(): segmenty; tekst ze strony z „**” i „||” to zwykły tekst (nie znacznik)');
    assertDeepEqual(r.more.map((s) => s.text), [' Reszta $1.'], 'rich(): „Więcej” po „||”; literalne $1 w parametrze nie jest podstawiane ponownie (F-09)');
    assertEqual(t('__t180', 'a**b||c', ''), 'Werdykt: a**b||c — kliknij „Sprawdź”. Reszta .', 't(): „**” i „||” w tekście strony zostają (znaczniki usuwane tylko z szablonu)');
    assertEqual(t('__t180', '<img src=x onerror=1>', ''), 'Werdykt: <img src=x onerror=1> — kliknij „Sprawdź”. Reszta .', 't(): HTML ze strony zostaje tekstem');
    delete STR.pl.__t180;
    delete STR.en.__t180;
    const marks = (s) => [(String(s).match(/\*\*/g) || []).length, (String(s).match(/\|\|/g) || []).length];
    const odd = Object.keys(STR.pl).filter((k) => marks(STR.pl[k])[0] % 2 || marks(STR.en[k])[0] % 2);
    assertDeepEqual(odd, [], 'każde „**” ma parę (PL i EN)');
    const diff = Object.keys(STR.pl).filter((k) => marks(STR.pl[k])[1] !== marks(STR.en[k])[1] || (marks(STR.pl[k])[0] > 0) !== (marks(STR.en[k])[0] > 0));
    assertDeepEqual(diff, [], 'PL i EN: te same granice „Więcej” i wyróżnienia w tych samych kluczach');
    const marked = Object.keys(STR.pl).filter((k) => /\*\*/.test(STR.pl[k]));
    assertTrue(marked.length >= 10 && marked.length <= 40, `wyróżnień mało (${marked.length} kluczy) — tylko werdykt, kluczowa liczba, czynność`);
    const manifestKeys = [...read('manifest.json').matchAll(/__MSG_([A-Za-z0-9_]+)__/g)].map((m) => m[1]);
    assertTrue(manifestKeys.every((k) => !/\*\*|\|\|/.test(STR.pl[k] + STR.en[k])), 'napisy manifestu (_locales) bez znaczników');
  }

  suite('v1.8.0 — applyStrings / fillRich: tylko węzły tekstowe i <strong>, „Więcej” jako <details>, textContent = t()');
  {
    const { STR } = IonSEO;
    const dom = new JSDOM('<div id="r"><p id="a" data-str="harLcpIntro" data-more></p><p id="b" data-str="harLcpIntro"></p><p id="c" data-str="optAdvStateOn"></p></div>');
    const doc = dom.window.document;
    IonSEO.setLang('pl');
    IonSEO.applyStrings(doc.getElementById('r'));
    const a = doc.getElementById('a');
    const b = doc.getElementById('b');
    assertEqual(a.textContent, IonSEO.t('harLcpIntro'), 'z data-more: textContent = pełne zdanie (etykieta „Więcej” z CSS, nie z drzewa)');
    const det = a.querySelector('details.ion-more');
    assertTrue(!!det && det.querySelector('summary').dataset.label === 'Więcej' && det.querySelector('summary').getAttribute('aria-label') === 'Więcej', '„Więcej”: <details> z etykietą w data-label i aria-label');
    assertTrue(!det.open && det.querySelector('.ion-more-body').textContent.includes('Etapy'), 'reszta wyjaśnienia zwinięta pod „Więcej”');
    assertTrue(a.querySelector('strong.ion-key') && a.querySelector('strong.ion-key').textContent === 'Kliknij etap', 'wyróżnienie: czynność do zrobienia w <strong class="ion-key">');
    assertTrue(!b.querySelector('details') && b.textContent === IonSEO.t('harLcpIntro'), 'bez data-more: całe zdanie w akapicie, bez <details>');
    const tags = new Set([...doc.getElementById('r').querySelectorAll('*')].map((n) => n.tagName));
    assertDeepEqual([...tags].sort(), ['DETAILS', 'P', 'SPAN', 'STRONG', 'SUMMARY'], 'tylko p / strong / details / summary / span');
    assertEqual(doc.getElementById('c').children.length, 0, 'napis bez znaczników: zwykły textContent');
    IonSEO.setLang('en');
    IonSEO.applyStrings(doc.getElementById('r'));
    assertTrue(a.querySelectorAll('details').length === 1 && a.querySelector('summary').dataset.label === 'More', 'zmiana języka: bez duplikatów, etykieta „More”');
    IonSEO.setLang('pl');
    const src = strip(read('shared/strings.js'));
    assertTrue(!/innerHTML|insertAdjacentHTML|outerHTML/.test(src), 'strings.js: bez innerHTML / insertAdjacentHTML');
    for (const f of ['popup/modules/fullMode.js', 'shared/advMode.js']) assertTrue(!/innerHTML|insertAdjacentHTML|outerHTML/.test(strip(read(f))), `${f}: bez innerHTML`);
    const html = read('popup/popup.html');
    const more = [...html.matchAll(/data-str="(\w+)" data-more/g)].map((m) => m[1]);
    assertTrue(more.length >= 15 && more.every((k) => STR.pl[k].includes('||') && STR.en[k].includes('||')), `panel: ${more.length} długich wyjaśnień z „Więcej”, każde ma granicę w PL i EN`);
    for (const k of ['auditHint', 'httpHint', 'hreflangHint', 'perfIntro', 'harWfLegend', 'idxPartial']) assertTrue(more.includes(k), `„Więcej” w widoku: ${k}`);
  }

  // ============================================================ plakietka domyślnie włączona
  suite('v1.8.0 — plakietka domyślnie włączona; świadome wyłączenie zostaje (migracja zapisów sprzed 1.8.0)');
  {
    const S = IonSEO.Storage;
    const B = IonSEO.BadgeLib;
    assertEqual(B.DEFAULTS.badgeOn, true, 'BadgeLib.DEFAULTS.badgeOn = true');
    assertEqual(S.DEFAULT_SETTINGS.badgeOn, true, 'DEFAULT_SETTINGS.badgeOn = true');
    assertEqual(S.normalizeSettings(null).badgeOn, true, 'nowa instalacja: włączona');
    assertEqual(S.normalizeSettings({ lang: 'en' }).badgeOn, true, 'zapis sprzed 1.7.0 (bez klucza): włączona');
    assertEqual(S.normalizeSettings({ badgeOn: false, badgeMain: 'chain', badgeSecond: 'index', badgePair: false }).badgeOn, true, 'zapis 1.7.x z domyślnym false i nietkniętymi wartościami → włączona (nowa domyślna)');
    assertEqual(S.normalizeSettings({ badgeOn: false, badgeMain: 'lcp' }).badgeOn, false, 'zapis 1.7.x: użytkownik konfigurował plakietkę (inna wartość główna) i ją wyłączył → zostaje wyłączona');
    assertEqual(S.normalizeSettings({ badgeOn: false, badgeSecond: '' }).badgeOn, false, 'zapis 1.7.x: zmieniona druga wartość → zostaje wyłączona');
    assertEqual(S.normalizeSettings({ badgeOn: false, badgePair: true }).badgeOn, false, 'zapis 1.7.x: para włączona → zostaje wyłączona');
    assertEqual(S.normalizeSettings({ badgeOn: false, settingsRev: 2 }).badgeOn, false, 'zapis od 1.8.0: false = świadomy wybór, nietknięty');
    assertEqual(S.normalizeSettings({ badgeOn: true }).badgeOn, true, 'zapis 1.7.x z włączoną: zostaje włączona');
    assertEqual(S.normalizeSettings({}).settingsRev, S.SETTINGS_REV, 'każdy zapis dostaje settingsRev');
    const browser = createFakeBrowser({});
    browser.local.data.ionseo_settings = { badgeOn: false, lang: 'pl' };
    const sw = loadServiceWorker(browser);
    try {
      const st = sw.IonSEO.Storage;
      assertEqual((await st.getSettings()).badgeOn, true, 'odczyt zapisu 1.7.x z domyślnym false → włączona');
      await st.updateSettings({ badgeOn: false });
      assertTrue(browser.local.data.ionseo_settings.badgeOn === false && browser.local.data.ionseo_settings.settingsRev === 3, 'wyłączenie po 1.8.0 zapisane razem z settingsRev');
      assertEqual((await st.getSettings()).badgeOn, false, 'świadome wyłączenie zostaje przy kolejnych odczytach');
      await st.updateSettings({ lang: 'en' });
      assertEqual((await st.getSettings()).badgeOn, false, 'inna zmiana ustawień nie włącza plakietki z powrotem');
    } finally {
      sw.cleanup();
    }
    // Ustawienia: import / eksport bez znacznika migracji; podpowiedzi mówią o nowej domyślnej.
    const b2 = createFakeBrowser({});
    const sw2 = loadServiceWorker(b2);
    try {
      const { doc, O } = await bootOptions(b2);
      assertTrue(doc.getElementById('badge-on').checked, 'Ustawienia: przełącznik plakietki domyślnie włączony');
      const exp = await O.settingsExportData();
      assertTrue(!('settingsRev' in exp.settings), 'eksport ustawień bez settingsRev');
      const res = await O.settingsImport(JSON.stringify({ format: 'ion-seo-settings', v: 1, settings: { settingsRev: 1, badgeOn: false } }));
      assertTrue(res.ok && res.rejected.includes('settingsRev'), 'import: settingsRev odrzucony (nie da się nim wymusić migracji)');
      assertTrue(b2.local.data.ionseo_settings.badgeOn === false && b2.local.data.ionseo_settings.settingsRev === 3, 'import: jawne badgeOn:false z pliku zostaje (to decyzja z pliku)');
      assertTrue(/Domyślnie włączona/.test(doc.getElementById('badge-card').textContent), 'podpowiedź w Ustawieniach: „Domyślnie włączona”');
      assertTrue(!/Domyślnie wyłączone/.test(IonSEO.STR.pl.optBadgeHint) && /On by default/.test(IonSEO.STR.en.optBadgeHint), 'PL / EN: bez starego „domyślnie wyłączone”');
    } finally {
      sw2.cleanup();
    }
  }

  // ============================================================ „Włącz pełne możliwości” — panel
  suite('v1.8.0 — panel: karta „Włącz pełne możliwości” przy pierwszym uruchomieniu, jedno okno zgody, restart, pomiń');
  {
    const url = 'https://sklep.pl/produkt';
    const browser = createFakeBrowser({ pages: { [url]: PAGE }, granted: [] });
    const sw = loadServiceWorker(browser);
    try {
      await browser.openTab(url);
      const ctx = await bootPanel(browser, { accepted: false });
      const { doc, P } = ctx;
      assertEqual(ctx.mode, 'privacy-gate', 'pierwsze uruchomienie: bramka prywatności');
      doc.getElementById('btn-privacy-accept').click();
      assertTrue(await waitFor(() => visible(doc.getElementById('full-card'))), 'po bramce: karta „Włącz pełne możliwości” widoczna');
      assertEqual(browser.local.data.ionseo_nav.fullPending, true, 'nav.fullPending zapisane (karta wraca, dopóki użytkownik nie zdecyduje)');
      const card = doc.getElementById('full-card');
      assertEqual(card.querySelectorAll('.ion-full-gains li').length, 4, 'krótka lista: co daje (4 punkty)');
      assertTrue(/ponownym uruchomieniu wtyczki/.test(card.textContent), 'uczciwie: dane po ponownym uruchomieniu wtyczki — przed kliknięciem');
      assertTrue(visible(doc.getElementById('btn-full-enable')) && visible(doc.getElementById('btn-full-skip')) && doc.getElementById('btn-full-skip').textContent === 'Na razie pomiń', 'przyciski: „Włącz pełne możliwości” i „Na razie pomiń”');
      const reqBefore = (browser.stats.apiRequests || []).length;
      P.state.hostname = 'sklep.pl';
      const pending = P.fullModeEnable();
      // Gest: chrome.permissions.request zawołane synchronicznie w obsłudze kliknięcia (przed pierwszym await).
      assertEqual((browser.stats.apiRequests || []).length, reqBefore + 1, 'permissions.request wołane synchronicznie (w geście kliknięcia)');
      assertDeepEqual(browser.stats.apiRequests.at(-1), ['webRequest'], 'jedno okno: opcjonalne webRequest…');
      assertDeepEqual(browser.stats.permissionRequests.at(-1), ['https://sklep.pl/*', 'http://sklep.pl/*', 'https://www.sklep.pl/*', 'http://www.sklep.pl/*'], '…i dostęp do domeny karty (http/https, z www) w tym samym wywołaniu');
      const res = await pending;
      assertTrue(res.granted && browser.local.data.ionseo_settings.adv === true, 'po zgodzie: adv = true');
      assertTrue(browser.local.data.ionseo_domains && browser.local.data.ionseo_domains['sklep.pl'] && browser.local.data.ionseo_domains['sklep.pl'].active, 'domena karty na liście zgód');
      assertTrue(res.restart === true && browser.session.data.ionseo_adv_restart === true, 'SW: uprawnienie przyznane w trakcie działania → flaga ponownego uruchomienia (D-93)');
      assertTrue(visible(doc.getElementById('btn-full-restart')) && /Uruchom ponownie/.test(doc.getElementById('full-state').textContent), 'karta mówi prawdę: „uruchom ponownie wtyczkę” + przycisk');
      assertTrue(!visible(doc.getElementById('btn-full-enable')) && doc.getElementById('btn-full-skip').textContent === 'Zamknij', 'po zgodzie: przycisk włączania znika, „Zamknij” zamiast „Na razie pomiń”');
      assertEqual(browser.local.data.ionseo_nav.fullPending, false, 'decyzja zapisana: karta nie wraca');
      assertEqual(P.state.access, 'granted', 'panel ma stały dostęp do domeny (jak po „Zezwól”)');
      const manifest = JSON.parse(read('manifest.json'));
      assertDeepEqual(manifest.permissions, ['storage', 'activeTab', 'scripting', 'downloads', 'sidePanel', 'contextMenus'], 'manifest: bez nowych wymaganych uprawnień');
      assertTrue(manifest.optional_permissions.includes('webRequest') && manifest.optional_host_permissions.includes('https://*/*') && !manifest.host_permissions, 'webRequest i dostęp do hostów nadal tylko opcjonalne');
      browser.session.data.ionseo_adv_restart = undefined;
      delete browser.session.data.ionseo_adv_restart;
      assertTrue(/chrome\.runtime\.reload\(\)/.test(strip(read('shared/advMode.js'))) && !/reload\(\)/.test(strip(read('popup/modules/fullMode.js')).replace(/restartExtension\(\)/g, '')), 'restart tylko przez AdvMode.restartExtension (na kliknięcie)');
    } finally {
      sw.cleanup();
    }
    // Odmowa w oknie Chrome i „Na razie pomiń”.
    const b2 = createFakeBrowser({ pages: { [url]: PAGE }, granted: ['https://sklep.pl/*'] });
    b2.local.data.ionseo_nav = { fullPending: true };
    const sw2 = loadServiceWorker(b2);
    try {
      await b2.openTab(url);
      const realRequest = b2.api.permissions.request;
      b2.api.permissions.request = (p, cb) => { if (cb) cb(false); return Promise.resolve(false); };
      const { doc, P } = await bootPanel(b2);
      assertTrue(visible(doc.getElementById('full-card')), 'fullPending: karta widoczna także przy kolejnym otwarciu panelu');
      const res = await P.fullModeEnable();
      assertTrue(!res.granted && b2.local.data.ionseo_settings === undefined || (b2.local.data.ionseo_settings && b2.local.data.ionseo_settings.adv !== true), 'odmowa: adv bez zmian');
      assertTrue(/nie przyznał/.test(doc.getElementById('full-state').textContent) && visible(doc.getElementById('btn-full-enable')), 'odmowa: komunikat, przycisk zostaje');
      b2.api.permissions.request = realRequest;
      doc.getElementById('btn-full-skip').click();
      assertTrue(await waitFor(() => !visible(doc.getElementById('full-card'))), '„Na razie pomiń” chowa kartę');
      assertTrue(await waitFor(() => b2.local.data.ionseo_nav.fullPending === false), '„Na razie pomiń”: decyzja zapisana');
      const again = await bootPanel(b2);
      assertTrue(!visible(again.doc.getElementById('full-card')), 'po „Na razie pomiń” karta nie wraca');
    } finally {
      sw2.cleanup();
    }
    // Tryb zaawansowany już działa → karta się nie pokazuje.
    const b3 = createFakeBrowser({ pages: { [url]: PAGE }, granted: ['https://sklep.pl/*'], grantedApis: ['webRequest'] });
    b3.local.data.ionseo_nav = { fullPending: true };
    b3.local.data.ionseo_settings = { adv: true, settingsRev: 2 };
    const sw3 = loadServiceWorker(b3);
    try {
      await b3.openTab(url);
      const { doc } = await bootPanel(b3);
      assertTrue(!visible(doc.getElementById('full-card')), 'tryb zaawansowany już włączony: karty nie ma');
    } finally {
      sw3.cleanup();
    }
  }

  // ============================================================ „Włącz pełne możliwości” — Ustawienia
  suite('v1.8.0 — Ustawienia: ten sam przycisk „Włącz pełne możliwości” (webRequest w geście, restart)');
  {
    const browser = createFakeBrowser({});
    const sw = loadServiceWorker(browser);
    try {
      const { doc, O } = await bootOptions(browser);
      const btn = doc.getElementById('btn-full-enable');
      assertTrue(visible(btn) && btn.textContent === 'Włącz pełne możliwości', 'Ustawienia: przycisk „Włącz pełne możliwości”');
      assertEqual(doc.querySelectorAll('#full-card .ion-full-list li').length, 3, 'Ustawienia: ta sama krótka lista korzyści');
      const before = (browser.stats.apiRequests || []).length;
      O.advSettleMs = 600;
      const pending = O.enableAdvanced('full-state');
      assertEqual((browser.stats.apiRequests || []).length, before + 1, 'request w geście (synchronicznie)');
      assertDeepEqual(browser.stats.permissionRequests.at(-1), [], 'Ustawienia: bez bieżącej karty — tylko webRequest, bez domen');
      await pending;
      assertTrue(browser.local.data.ionseo_settings.adv === true, 'adv = true');
      assertTrue(!visible(btn) && visible(doc.getElementById('btn-full-restart')) && /Uruchom ponownie|uruchomieniu/.test(doc.getElementById('full-state').textContent), 'po zgodzie: stan z restartem i przycisk ponownego uruchomienia');
      assertTrue(doc.getElementById('adv-toggle').checked, 'przełącznik trybu zaawansowanego zsynchronizowany');
      await O.disableAdvanced();
      assertTrue(visible(btn) && !visible(doc.getElementById('btn-full-restart')), 'po wyłączeniu przełącznikiem: przycisk wraca');
    } finally {
      sw.cleanup();
    }
  }

  // ============================================================ werdykt audytu, CrUX Vis
  suite('v1.8.0 — werdykt audytu słowem + ikoną (kolor nigdy sam) i podpowiedź CrUX Vis');
  {
    const url = 'https://sklep.pl/produkt';
    const browser = createFakeBrowser({ pages: { [url]: PAGE }, granted: ['https://sklep.pl/*'] });
    await browser.openTab(url);
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('audit');
    const v = await waitFor(() => doc.querySelector('#audit-score .ion-score-verdict.ok, #audit-score .ion-score-verdict.warn, #audit-score .ion-score-verdict.err'));
    assertTrue(!!v, 'werdykt pod wynikiem');
    const box = doc.querySelector('#audit-score .ion-score-verdict');
    assertTrue(box.querySelector('[aria-hidden="true"]') && /^[✅⚠️⛔]/u.test(box.textContent), 'ikona stanu (ukryta przed czytnikiem — słowo niesie znaczenie)');
    assertTrue(['Dobrze', 'Do poprawy', 'Słabo'].includes(box.querySelector('strong.ion-key').textContent), 'werdykt słowem w wyróżnieniu');
    assertTrue(/Zacznij od błędów|Zostały ostrzeżenia|Brak błędów/.test(box.textContent), 'jedna czynność do zrobienia');
    assertEqual(P.auditVerdictLevel(80), 'ok', 'próg: 80 = dobrze (jak pasek)');
    assertEqual(P.auditVerdictLevel(79), 'warn', 'próg: 79 = do poprawy');
    assertEqual(P.auditVerdictLevel(49), 'err', 'próg: 49 = słabo');
    assertEqual(P.auditVerdictLevel(null), null, 'bez wyniku: bez werdyktu');
    P.switchView('perf');
    const note = doc.getElementById('perf-crux-note');
    assertTrue(!!note && /Google nie ma danych CrUX dla tego originu/.test(note.textContent), 'CrUX Vis: pusty widok = brak danych CrUX dla originu');
    assertTrue(note.previousElementSibling && note.previousElementSibling.id === 'perf-crux', 'podpowiedź tuż pod linkiem CrUX Vis');
    assertTrue(/brak danych CrUX|no CrUX data/.test(IonSEO.STR.pl.tipCrux + IonSEO.STR.en.tipCrux) && /Pusty widok/.test(IonSEO.STR.pl.qaOpenCruxDesc) && /empty view/.test(IonSEO.STR.en.qaOpenCruxDesc), 'to samo w podpowiedzi linku i w opisie szybkiej akcji (PL / EN)');
  }

  // ============================================================ dokumentacja
  suite('v1.8.0 — dokumentacja: CHANGELOG, opis sklepu (zwykły tekst), prywatność, decyzje');
  {
    const ch = read('CHANGELOG.md');
    assertTrue(/## 1\.8\.0/.test(ch) && /## 1\.7\.2/.test(ch) && /## 1\.0\.0/.test(ch), 'CHANGELOG.md: wpis 1.8.0 i wcześniejsze wersje');
    assertTrue(/Włącz pełne możliwości/.test(ch) && /Turn on full capabilities/.test(ch), 'CHANGELOG.md: po polsku i angielsku');
    const listing = read('docs/cws/LISTING.md');
    const CL = 'https://github.com/nocnystroz/ion-seo-chrome-extension/blob/main/CHANGELOG.md';
    assertTrue(listing.split(CL).length - 1 >= 2, 'LISTING.md: adres changelogu w opisie PL i EN');
    const blocks = [...listing.matchAll(/```text\n([\s\S]*?)```/g)].map((m) => m[1]);
    const full = blocks.filter((b) => b.length > 1500);
    assertEqual(full.length, 2, 'LISTING.md: dwa pełne opisy (PL, EN) w blokach tekstu');
    assertTrue(full.every((b) => !/\*\*|^#|\]\(|^\s*[-*] /m.test(b)), 'opisy: zwykły tekst — bez Markdownu (nagłówków, pogrubień, linków, list „- ”)');
    assertTrue(full.every((b) => /^(\p{Extended_Pictographic}\uFE0F? )?[A-ZĄĆĘŁŃÓŚŹŻ0-9 ,&/()–-]{6,}$/mu.test(b)), 'opisy: sekcje z nagłówkami WIELKIMI LITERAMI (opcjonalnie po emotikonie)');
    assertTrue(full.every((b) => b.length <= 16000), 'opisy: w limicie CWS (16 000 znaków)');
    assertTrue(/HAR/.test(full[0]) && /HAR/.test(full[1]) && /LCP/.test(full[0]) && /LCP/.test(full[1]), 'opisy: nowy widok HAR (ścieżka do LCP, wodospad)');
    assertTrue(/szybkie akcje|SZYBKIE AKCJE/i.test(full[0]) && /quick actions/i.test(full[1]), 'opisy: szybkie akcje w menu ikony');
    const priv = read('docs/PRIVACY.md') + read('docs/cws/PRIVACY-PRACTICES.md');
    assertTrue(/plakietk|badge/i.test(priv) && /Włącz pełne możliwości|full capabilities/i.test(priv) && /szybk|quick action/i.test(priv), 'prywatność: plakietka (domyślnie włączona), karta pełnych możliwości i szybkie akcje opisane');
    const dec = read('docs/DECYZJE.md');
    for (const d of ['D-272', 'D-273', 'D-274', 'D-275', 'D-276']) assertTrue(dec.includes(`| ${d} |`), `DECYZJE.md: ${d}`);
    assertTrue(/\| `v180\.test\.js`|v180\.test\.js/.test(dec), 'DECYZJE.md: odwołania do testów v180');
    const runner = read('tests/run.js');
    assertTrue(runner.includes("'./v180.test.js'"), 'run.js: zestaw v180 na liście');
    assertTrue(read('scripts/build-zip.sh').includes('shared/advMode.js popup/modules/fullMode.js'), 'build-zip.sh: nowe pliki w REQUIRED');
  }
};
