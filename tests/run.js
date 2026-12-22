#!/usr/bin/env node
/*
 * Runner testów Ion SEO.  Uruchomienie:  npm test
 *
 * Testy ładują REALNE pliki wtyczki do jsdom (tą samą metodą, co
 * chrome.scripting.executeScript / <script src> / importScripts), więc
 * sprawdzają kod produkcyjny, a nie jego kopię. Wzorzec: IonScrape.
 */
const { summary } = require('./helpers');

const SUITES = [
  './manifest.test.js',
  './strings.test.js',
  './permissions.test.js',
  './selectorEngine.test.js',
  './seo.test.js',
  './http.test.js',
  './ssr.test.js',
  './content-text.test.js',
  './pageScan.test.js',
  './content.test.js',
  './background.test.js',
  './contextMenu.test.js',
  './export.test.js',
  './popup.test.js',
  './popupSsr.test.js',
  './navigation.test.js',
  './ajax.test.js',
  './recorder.test.js',
  './popupNetwork.test.js',
  './perf.test.js',
  './urlStatus.test.js',
  './audit.test.js',
  './options.test.js',
  './advanced.test.js',
  './schemaView.test.js',
  './richResults.test.js',
  './siteData.test.js',
  './har.test.js',
  './privacy.test.js',
  './privacy2.test.js',
  './content2.test.js',
  './v141.test.js',
  './brand.test.js',
  './overview143.test.js',
  './v150.test.js',
  './v151.test.js',
  './v160.test.js',
];

(async () => {
  console.log('Ion SEO — testy jednostkowe i integracyjne (jsdom)');
  for (const file of SUITES) {
    const run = require(file);
    await run();
  }
  process.exit(summary() ? 0 : 1);
})().catch((err) => {
  console.error('\nRunner przerwany błędem:', err);
  process.exit(1);
});
