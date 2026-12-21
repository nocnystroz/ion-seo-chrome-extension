/*
 * Ion SEO — wspólne narzędzia testowe (wzorzec 1:1 z projektu IonScrape): minimalny runner asercji oraz ładowarka
 * skryptów content scriptu do środowiska jsdom.
 *
 * Skrypty wtyczki są klasycznymi (nie-modułowymi) plikami, które dopisują się
 * do globalnego `window.IonSEO` — dokładnie tak, jak wstrzykuje je
 * chrome.scripting.executeScript. Ładujemy je tu tą samą metodą, żeby testy
 * sprawdzały REALNY kod produkcyjny, a nie jego kopię.
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');

const results = { passed: 0, failed: 0, failures: [] };
let currentSuite = '';

function suite(name) {
  currentSuite = name;
  console.log(`\n${name}`);
}

function check(ok, label, detail) {
  if (ok) {
    results.passed++;
    console.log(`  ✅ ${label}`);
  } else {
    results.failed++;
    results.failures.push(`${currentSuite} → ${label}${detail ? ` (${detail})` : ''}`);
    console.log(`  ❌ ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

function assertEqual(actual, expected, label) {
  check(actual === expected, label, actual === expected ? '' : `oczekiwano ${JSON.stringify(expected)}, otrzymano ${JSON.stringify(actual)}`);
}

function assertDeepEqual(actual, expected, label) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  check(a === e, label, a === e ? '' : `oczekiwano ${e}, otrzymano ${a}`);
}

function assertTrue(value, label) {
  check(!!value, label, value ? '' : `oczekiwano wartości prawdziwej, otrzymano ${JSON.stringify(value)}`);
}

// Tworzy świeże środowisko DOM i ładuje do niego wskazane pliki wtyczki.
// Zwraca { dom, window, IonSEO } — testy operują na tym samym obiekcie
// globalnym co prawdziwy content script.
// `url` musi być ustawiony: bez niego jsdom udaje "about:blank", względem
// którego nie da się rozwiązać adresów względnych — a właśnie to zachowanie
// (np. location.href w opisie elementu) jest testowane.
function loadContentScripts(html, files, url = 'https://przyklad.test/katalog/strona', chromeApi = null) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url });
  const { window } = dom;
  if (chromeApi) window.chrome = chromeApi;

  // Pliki wtyczki odwołują się do globalnych `window`, `document`, `CSS`,
  // `XPathResult`, `MutationObserver` — podajemy je jawnie jako parametry
  // funkcji, żeby nie zaśmiecać globalnego scope'u procesu testowego.
  const globals = {
    window,
    self: window,
    chrome: window.chrome,
    location: window.location,
    document: window.document,
    CSS: window.CSS || { escape: (s) => String(s).replace(/([^\w-])/g, '\\$1') },
    XPathResult: window.XPathResult,
    MutationObserver: window.MutationObserver,
    Node: window.Node,
    requestAnimationFrame: window.requestAnimationFrame || ((cb) => window.setTimeout(cb, 0)),
    cancelAnimationFrame: window.cancelAnimationFrame || ((id) => window.clearTimeout(id)),
  };
  const names = Object.keys(globals);
  const values = names.map((n) => globals[n]);

  for (const file of files) {
    const code = fs.readFileSync(path.join(ROOT, file), 'utf8');
    new Function(...names, code)(...values);
  }
  return { dom, window, IonSEO: window.IonSEO };
}

// Kolejność jak w prawdziwym wstrzyknięciu (CONTENT_FILES w background.js
// i popup/modules/core.js — manifest.test.js pilnuje zgodności).
const CONTENT_FILES = [
  'shared/messaging.js',
  'shared/httpRead.js',
  'shared/seo/textStats.js',
  'shared/seo/signatures.js',
  'shared/seo/schema.js',
  'content/selectorEngine.js',
  'content/overlay.js',
  'content/highlighter.js',
  'content/pageScan.js',
  'content/rawFetch.js',
  'content/htmlSnapshot.js',
  'content/selection.js',
  'content/mutationLog.js',
  'content/devTools.js',
  'content/auditScan.js',
  'content/content.js',
];

function summary() {
  console.log(`\n${'─'.repeat(60)}`);
  if (results.failed === 0) {
    console.log(`✅ Wszystkie testy przeszły (${results.passed}).`);
  } else {
    console.log(`❌ Nieudane: ${results.failed} / ${results.passed + results.failed}`);
    for (const f of results.failures) console.log(`   • ${f}`);
  }
  return results.failed === 0;
}

module.exports = {
  suite,
  check,
  assertEqual,
  assertDeepEqual,
  assertTrue,
  loadContentScripts,
  CONTENT_FILES,
  summary,
  results,
};
