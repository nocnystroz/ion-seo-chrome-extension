/*
 * Smoke strony ustawień: Whitelist Manager (lista, dodawanie z wariantem www,
 * odrzucenie wildcardu, usuwanie, odświeżenie po cofnięciu zgody poza UI),
 * zmiana języka.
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
  for (const s of w.document.querySelectorAll('script')) {
    w.eval(fs.readFileSync(path.resolve(path.join(ROOT, 'options'), s.getAttribute('src')), 'utf8'));
  }
  await waitFor(() => w.IonOptions && w.IonOptions.ready);
  await w.IonOptions.ready;
  return { w, doc: w.document, O: w.IonOptions };
}

const rows = (doc) => [...doc.querySelectorAll('.ion-domain-row')].map((r) => `${r.dataset.hostname}:${r.querySelector('.ion-badge').className.includes('inactive') ? 'off' : 'on'}`);

module.exports = async function run() {
  const browser = createFakeBrowser({ granted: ['https://sklep.pl/*', 'http://sklep.pl/*'] });
  browser.local.data.ionseo_domains = { 'sklep.pl': { origin: 'https://sklep.pl/*', grantedAt: 1, active: true } };
  // SW w tle — synchronizuje whitelistę przy zmianach uprawnień spoza UI.
  const sw = loadServiceWorker(browser);
  try {
    const { doc, w, O } = await bootOptions(browser);

    suite('Ustawienia — Whitelist Manager');
    assertEqual(doc.querySelector('.ion-header h1').textContent, 'Ion SEO — Ustawienia', 'nagłówek strony ustawień');
    assertDeepEqual(rows(doc), ['sklep.pl:on'], 'lista zatwierdzonych domen');
    const input = doc.getElementById('new-domain-input');
    assertEqual(input.placeholder, 'np. example.com', 'placeholder z strings.js');
    input.value = '*.com';
    await O.onAddDomain();
    assertTrue(doc.getElementById('add-domain-error').textContent.includes('Nieprawidłowa domena'), 'wildcard odrzucony z komunikatem');
    assertEqual(browser.stats.permissionRequests.length, 0, 'wildcard: brak prośby o uprawnienia');
    input.value = 'https://Blog.pl/wpis';
    await O.onAddDomain();
    assertDeepEqual(
      browser.stats.permissionRequests[0],
      ['https://blog.pl/*', 'http://blog.pl/*', 'https://www.blog.pl/*', 'http://www.blog.pl/*'],
      'dodanie: http+https + wariant www (checkbox domyślnie zaznaczony)'
    );
    await sleep(10);
    assertDeepEqual(rows(doc), ['blog.pl:on', 'sklep.pl:on', 'www.blog.pl:on'], 'nowe domeny na liście');
    doc.getElementById('include-www').checked = false;
    input.value = 'tylko.pl';
    await O.onAddDomain();
    assertDeepEqual(browser.stats.permissionRequests[1], ['https://tylko.pl/*', 'http://tylko.pl/*'], 'bez checkboxa: tylko jeden host');

    suite('Ustawienia — cofnięcie zgody poza UI i usuwanie');
    await browser.revoke('https://sklep.pl/*');
    await browser.revoke('http://sklep.pl/*');
    assertTrue(await waitFor(() => rows(doc).includes('sklep.pl:off')), 'cofnięcie w chrome://extensions → „cofnięto dostęp” bez przeładowania');
    await O.onRemoveDomain('blog.pl');
    assertTrue(!browser.isGranted('https://blog.pl/*') && !browser.isGranted('http://blog.pl/*'), '„Usuń dostęp” cofa uprawnienia http i https');
    await sleep(10);
    assertTrue(!rows(doc).some((r) => r.startsWith('blog.pl:')), 'domena znika z listy');

    suite('Ustawienia — język');
    const sel = doc.getElementById('lang-select');
    assertEqual(sel.value, 'pl', 'domyślnie polski');
    sel.value = 'en';
    sel.dispatchEvent(new w.Event('change'));
    assertTrue(await waitFor(() => doc.querySelector('.ion-header h1').textContent === 'Ion SEO — Settings'), 'zmiana języka przerysowuje UI po angielsku');
    assertEqual(browser.local.data.ionseo_settings.lang, 'en', 'język zapisany w ionseo_settings');
    assertEqual(doc.querySelectorAll('.ion-page').length, 1, 'po przerysowaniu jedna strona (bez duplikatów layoutu)');
    assertTrue(await waitFor(() => browser.menus.items.get('ion-seo-pick') && browser.menus.items.get('ion-seo-pick').title === 'Pick element'), 'SW przerejestrował menu PPM po angielsku');

    suite('Ustawienia — separator CSV (F-EXP-01)');
    const csv = doc.getElementById('csv-delimiter');
    assertEqual(csv.value, ';', 'domyślnie średnik (Excel PL)');
    csv.value = ',';
    csv.dispatchEvent(new w.Event('change'));
    assertTrue(await waitFor(() => browser.local.data.ionseo_settings.csvDelimiter === ','), 'przecinek zapisany w ionseo_settings');
    assertEqual(browser.local.data.ionseo_settings.lang, 'en', 'zmiana separatora nie rusza języka');
    sel.value = 'pl';
    sel.dispatchEvent(new w.Event('change'));
    assertTrue(await waitFor(() => doc.querySelector('.ion-header h1').textContent === 'Ion SEO — Ustawienia' && doc.getElementById('csv-delimiter') && doc.getElementById('csv-delimiter').value === ','), 'po przerysowaniu UI separator pokazuje zapisaną wartość');
    await browser.api.storage.local.set({ ionseo_settings: { lang: 'pl', csvDelimiter: '|' } });
    assertEqual((await w.IonSEO.Storage.getSettings()).csvDelimiter, ';', 'nieznany separator → domyślny „;”');

    suite('Ustawienia — mapa AJAX (v0.3.0)');
    const hooks = doc.getElementById('net-hooks');
    const bodies = doc.getElementById('rec-bodies');
    assertTrue(hooks.checked && bodies.checked, 'domyślnie: hooki włączone, zapis ciał w storage.session włączony (D-56)');
    hooks.checked = false;
    hooks.dispatchEvent(new w.Event('change'));
    bodies.checked = false;
    bodies.dispatchEvent(new w.Event('change'));
    assertTrue(await waitFor(() => browser.local.data.ionseo_settings.netHooks === false && browser.local.data.ionseo_settings.recBodies === false), '„bez hooków sieci” i „bez zapisu ciał” zapisane w ionseo_settings');
    assertDeepEqual([(await w.IonSEO.Storage.normalizeSettings({ netHooks: 'x' })).netHooks, (await w.IonSEO.Storage.normalizeSettings({})).recBodies], [true, true], 'normalizacja: tylko jawne false wyłącza');
  } finally {
    sw.cleanup();
  }
};

module.exports.bootOptions = bootOptions;
