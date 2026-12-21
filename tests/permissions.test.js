/*
 * shared/permissions.js + shared/storage.js: wildcardy odrzucane, warianty
 * www / http(s), zapis whitelisty i ustawień.
 */
const { suite, assertEqual, assertDeepEqual, assertTrue } = require('./helpers');
const { createFakeBrowser } = require('./fakeBrowser');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function loadShared(api) {
  const saved = { chrome: globalThis.chrome, self: globalThis.self, IonSEO: globalThis.IonSEO };
  globalThis.chrome = api;
  globalThis.self = globalThis;
  delete globalThis.IonSEO;
  for (const f of ['shared/messaging.js', 'shared/strings.js', 'shared/permissions.js', 'shared/storage.js']) {
    new Function(fs.readFileSync(path.join(ROOT, f), 'utf8'))();
  }
  const IonSEO = globalThis.IonSEO;
  return {
    IonSEO,
    cleanup: () => {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete globalThis[k];
        else globalThis[k] = v;
      }
    },
  };
}

module.exports = async function run() {
  const browser = createFakeBrowser();
  const { IonSEO, cleanup } = loadShared(browser.api);
  const P = IonSEO.Permissions;
  try {
    suite('Permissions — origin z URL i walidacja hosta');
    assertEqual(P.originFromUrl('https://www.przyklad.pl/a/b?x=1'), 'https://www.przyklad.pl/*', 'origin z adresu https');
    assertEqual(P.originFromUrl('http://localhost:8080/x'), 'http://localhost/*', 'port pomijany (wzorzec obejmuje wszystkie porty)');
    assertEqual(P.originFromUrl('chrome://extensions'), null, 'chrome:// → null (niewspierane)');
    assertEqual(P.originFromUrl('file:///tmp/a.html'), null, 'file:// → null');
    assertEqual(P.originFromUrl('nie-url'), null, 'śmieci → null');
    assertEqual(P.hostnameFromOrigin('https://sklep.pl/*'), 'sklep.pl', 'hostname z originu');
    assertTrue(!P.isValidHostname('*'), 'odrzuca "*"');
    assertTrue(!P.isValidHostname('*.com'), 'odrzuca "*.com"');
    assertTrue(!P.isValidHostname('exa mple.com'), 'odrzuca spacje');
    assertTrue(P.isValidHostname('sub.przyklad.co.uk'), 'akceptuje subdomenę');
    assertDeepEqual(P.originsForHostname('*'), [], 'originsForHostname("*") → [] (bez prośby o wszystko)');
    assertDeepEqual(P.originsForHostname('*.przyklad.pl'), [], 'originsForHostname("*.x") → []');

    suite('Permissions — warianty http/https i www');
    assertDeepEqual(P.originsForHostname('https://Przyklad.PL/sciezka'), ['https://przyklad.pl/*', 'http://przyklad.pl/*'], 'normalizacja: protokół, ścieżka, wielkość liter → http+https');
    assertDeepEqual(
      P.originsForHostname('przyklad.pl', { includeWww: true }),
      ['https://przyklad.pl/*', 'http://przyklad.pl/*', 'https://www.przyklad.pl/*', 'http://www.przyklad.pl/*'],
      'z includeWww: także www.'
    );
    assertDeepEqual(
      P.originsForHostname('www.przyklad.pl', { includeWww: true }).slice(2),
      ['https://przyklad.pl/*', 'http://przyklad.pl/*'],
      'www. → wariant bez www'
    );
    assertEqual(P.wwwVariant('localhost'), null, 'localhost bez wariantu www');
    assertEqual(P.wwwVariant('192.168.1.1'), null, 'IP bez wariantu www');
    assertEqual(P.wwwVariant('www.com'), null, '"www.com" nie daje gołego "com"');

    suite('Permissions — wrappery chrome.permissions');
    assertEqual(await P.contains(['https://przyklad.pl/*']), false, 'contains: brak zgody');
    assertEqual(await P.request(['https://przyklad.pl/*']), true, 'request → true');
    assertEqual(await P.contains(['https://przyklad.pl/*']), true, 'contains po zgodzie');
    await P.remove(['https://przyklad.pl/*']);
    assertEqual(await P.contains(['https://przyklad.pl/*']), false, 'remove cofa zgodę');

    suite('Storage — whitelist, ustawienia, stan karty');
    const S = IonSEO.Storage;
    assertEqual(await S.isPrivacyAccepted(), false, 'bramka prywatności domyślnie niezaakceptowana');
    await S.setPrivacyAccepted();
    assertEqual(browser.local.data.ionseo_privacy_accepted, true, 'klucz ionseo_privacy_accepted');
    await S.addDomain('przyklad.pl', 'https://przyklad.pl/*');
    assertEqual((await S.getDomains())['przyklad.pl'].active, true, 'addDomain → active');
    await S.deactivateDomain('przyklad.pl');
    assertEqual((await S.getDomains())['przyklad.pl'].active, false, 'deactivateDomain → nieaktywna');
    await S.removeDomainRecord('przyklad.pl');
    assertDeepEqual(await S.getDomains(), {}, 'removeDomainRecord usuwa wpis');
    assertEqual((await S.getSettings()).lang, 'pl', 'domyślny język: pl');
    await S.updateSettings({ lang: 'en' });
    assertEqual((await S.getSettings()).lang, 'en', 'updateSettings zapisuje język');
    await S.updateSettings({ lang: 'xx' });
    assertEqual((await S.getSettings()).lang, 'pl', 'nieznany język → pl');
    await S.setTabState(7, { picked: { tag: 'h1' } });
    assertEqual(browser.session.data.ionseo_tab_7.picked.tag, 'h1', 'stan karty w storage.session (ionseo_tab_<id>)');
    await S.clearTabState(7);
    assertTrue(!('ionseo_tab_7' in browser.session.data), 'clearTabState usuwa stan');
  } finally {
    cleanup();
  }
};
