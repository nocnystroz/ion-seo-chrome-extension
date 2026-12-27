#!/usr/bin/env node
/*
 * Runner testów Ion SEO.  Uruchomienie:  npm test
 *
 * Testy ładują REALNE pliki wtyczki do jsdom (tą samą metodą, co
 * chrome.scripting.executeScript / <script src> / importScripts), więc
 * sprawdzają kod produkcyjny, a nie jego kopię. Wzorzec: IonScrape.
 *
 * v1.6.1 (WK-10, D-209): wyjątek w zestawie = 1 porażka, kolejne zestawy lecą dalej;
 * lista zestawów musi się zgadzać z plikami `*.test.js`; każdy zestaw ma dolny próg liczby asercji
 * (zestaw, który wraca wcześniej, jest porażką, a nie cichym „zielonym”).
 */
const fs = require('fs');
const path = require('path');
const { summary, check, suite, results } = require('./helpers');
const { waitFor } = require('./fakeBrowser');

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
  './v161.test.js',
  './v162.test.js',
  './v163.test.js',
  './v164.test.js',
  './v170.test.js',
  './v171.test.js',
  './loadPath.test.js',
  './quickActions.test.js',
  './v180.test.js',
  './v190.test.js',
  './v200.test.js',
  './rating.test.js',
];

// Dolny próg liczby asercji na zestaw (≈ 90% stanu z v1.6.0, zaokrąglone w dół). Zestaw poniżej progu = porażka.
// Dopisując asercje, progu nie trzeba ruszać; usuwając — trzeba go świadomie obniżyć.
const MIN_ASSERTIONS = require('./minAssertions.json');

// Wszystkie pliki *.test.js muszą być na liście (i odwrotnie).
function listCheck() {
  suite('Runner — lista zestawów = pliki *.test.js (WK-10)');
  const onDisk = fs.readdirSync(__dirname).filter((f) => f.endsWith('.test.js')).map((f) => './' + f).sort();
  const listed = [...SUITES].sort();
  const missing = onDisk.filter((f) => !listed.includes(f));
  const ghost = listed.filter((f) => !onDisk.includes(f));
  check(missing.length === 0, 'każdy plik *.test.js jest w SUITES', missing.join(', '));
  check(ghost.length === 0, 'każdy wpis SUITES istnieje na dysku', ghost.join(', '));
  check(new Set(SUITES).size === SUITES.length, 'SUITES bez duplikatów');
}

(async () => {
  console.log('Ion SEO — testy jednostkowe i integracyjne (jsdom)');
  const counts = {};
  for (const file of SUITES) {
    const before = results.passed + results.failed;
    try {
      const run = require(file);
      await run();
    } catch (err) {
      suite(`${file} — wyjątek zestawu`);
      check(false, `zestaw ${file} przerwany wyjątkiem`, String((err && err.stack) || err).split('\n').slice(0, 4).join(' | '));
    }
    // WK-09: waitFor, którego limit upłynął, to porażka — także gdy test nie sprawdził wyniku.
    if (waitFor.timeouts.length) {
      suite(`${file} — upłynięte limity oczekiwania`);
      for (const w of waitFor.timeouts.splice(0)) check(false, 'waitFor: warunek nie został spełniony w limicie', w);
    }
    counts[file] = results.passed + results.failed - before;
  }
  listCheck();
  suite('Runner — minimalna liczba asercji na zestaw (WK-10)');
  for (const file of SUITES) {
    const min = MIN_ASSERTIONS[file];
    check(typeof min === 'number', `${file}: zdefiniowany próg asercji`);
    if (typeof min === 'number') check(counts[file] >= min, `${file}: ${counts[file]} asercji ≥ próg ${min}`);
  }
  // WK-15 (b): liczba testów podana w README ma być faktyczną (liczy się także ta jedna asercja).
  suite('Runner — liczba testów w README = faktyczna (WK-15 b)');
  const total = results.passed + results.failed + 1;
  const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
  const stated = [...readme.matchAll(/npm test\s+# (\d+)/g)].map((m) => Number(m[1]));
  check(stated.length >= 2 && stated.every((n) => n === total), `README: liczba testów (${stated.join(', ') || 'brak'}) = ${total}`, `popraw README.md (npm test … # N) na ${total}`);
  if (process.env.ION_TEST_COUNTS) fs.writeFileSync(process.env.ION_TEST_COUNTS, JSON.stringify(counts, null, 1));
  process.exit(summary() ? 0 : 1);
})().catch((err) => {
  console.error('\nRunner przerwany błędem:', err);
  process.exit(1);
});
