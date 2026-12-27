/*
 * Prośba o ocenę: progi, odkładanie o miesiąc, wyłączenie po „Oceń”.
 */
const { suite, assertTrue, assertEqual } = require('./helpers');
const { createFakeBrowser, waitFor, sleep } = require('./fakeBrowser');
const { bootPanel } = require('./popup.test');

const DAY = 86400000;

module.exports = async function run() {
  suite('Ocena — pasek w panelu');
  const browser = createFakeBrowser({ pages: { 'https://sklep.pl/': '<p>x</p>' }, granted: ['https://sklep.pl/*'] });
  await browser.openTab('https://sklep.pl/');
  const { doc, w: win } = await bootPanel(browser, { accepted: true });
  const R = win.IonSEO.Rating;
  const state = () => browser.local.data[R.KEY];
  const bar = () => doc.querySelector('.ion-rating');
  const old = (extra) => Object.assign({ since: Date.now() - 8 * DAY, days: 5, lastDay: new Date().toDateString(), rated: false, dismissedAt: 0 }, extra);

  assertTrue(await waitFor(() => state()), 'otwarcie panelu liczy dzień użycia');
  assertEqual(state().days, 1, 'jeden dzień');
  await R.touch();
  assertEqual(state().days, 1, 'ten sam dzień nie liczy się dwa razy');
  await R.success();
  assertTrue(!bar(), 'świeża instalacja: bez paska');
  assertTrue(!R.due(old({ days: 4 })), '4 dni użycia to za mało');
  assertTrue(!R.due(old({ since: Date.now() - 6 * DAY })), '6 dni od pierwszego użycia to za mało');

  browser.local.data[R.KEY] = old();
  await R.success();
  assertTrue(!!bar(), 'progi spełnione + udana akcja → pasek');
  await R.success();
  assertEqual(doc.querySelectorAll('.ion-rating').length, 1, 'tylko jeden pasek');
  bar().querySelector('.ion-rating-close').click();
  await sleep(10);
  assertTrue(!bar() && state().dismissedAt > 0 && !state().rated, '✕ zamyka i zapamiętuje datę');
  assertTrue(!R.due(state(), state().dismissedAt + 29 * DAY), 'po 29 dniach jeszcze nie');
  assertTrue(R.due(state(), state().dismissedAt + 30 * DAY), 'po 30 dniach znowu');

  browser.local.data[R.KEY] = old({ dismissedAt: Date.now() - 31 * DAY });
  await R.success();
  const rate = bar().querySelector('.ion-rating-rate');
  assertEqual(rate.href, win.IonLayout.LINKS.reviews, 'link do opinii w sklepie');
  rate.click();
  await sleep(10);
  assertTrue(!bar() && state().rated, '„Oceń” wyłącza pasek');
  assertTrue(!R.due(state(), Date.now() + 400 * DAY), 'i nie wraca');
};
