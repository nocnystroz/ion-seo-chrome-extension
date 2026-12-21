/*
 * shared/export/* — CSV (BOM, „;”, cudzysłowy, ochrona przed formułami),
 * Markdown (GFM), XLSX (wiele arkuszy, odczyt zwrotny SheetJS), nazwy plików,
 * pobieranie przez chrome.downloads z blob: i zwolnieniem URL.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { suite, assertEqual, assertTrue, assertDeepEqual } = require('./helpers');

const ROOT = path.join(__dirname, '..');

function loadExport({ withXlsx = false, chrome } = {}) {
  const ctx = { console, Blob, URL: { createObjectURL: (b) => { ctx.__blobs.push(b); return `blob:test/${ctx.__blobs.length}`; }, revokeObjectURL: (u) => ctx.__revoked.push(u) }, __blobs: [], __revoked: [], setTimeout, chrome };
  ctx.window = ctx;
  ctx.self = ctx;
  vm.createContext(ctx);
  const files = (withXlsx ? ['lib/xlsx.full.min.js'] : []).concat(['shared/export/download.js', 'shared/export/csv.js', 'shared/export/json.js', 'shared/export/markdown.js', 'shared/export/xlsx.js']);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  return ctx;
}

const COLS = [{ key: 'a', label: 'Kolumna A' }, { key: 'b', label: 'B' }];

module.exports = async function run() {
  const ctx = loadExport();
  const E = ctx.IonSEO.Export;

  suite('export — CSV');
  const csv = E.rowsToCsv([{ a: 'x;y', b: 'ma "cudzysłów"' }, { a: 'linia1\nlinia2', b: 0 }, { a: null, b: undefined }], COLS);
  assertTrue(csv.charCodeAt(0) === 0xfeff, 'BOM na początku (UTF-8 w Excelu)');
  const lines = csv.slice(1).split('\r\n');
  assertEqual(lines[0], 'Kolumna A;B', 'nagłówek z etykiet, domyślny separator „;”');
  assertEqual(lines[1], '"x;y";"ma ""cudzysłów"""', 'separator w wartości i cudzysłowy (RFC 4180)');
  assertEqual(lines[2], '"linia1\nlinia2";0', 'nowa linia w cudzysłowie, zero zachowane');
  assertEqual(lines[3], ';', 'null/undefined → puste komórki');
  assertEqual(E.rowsToCsv([{ a: 'x,y', b: 1 }], COLS, ',').slice(1).split('\r\n')[1], '"x,y",1', 'separator „,” na życzenie');
  assertEqual(E.escapeCsvCell('=HYPERLINK("http://zly")', ';'), '"\'=HYPERLINK(""http://zly"")"', 'formuła z danych strony → prefiks apostrofu');
  assertEqual(E.escapeCsvCell('-5 zł', ';'), "'-5 zł", 'tekst zaczynający się od „-” też zabezpieczony');
  assertEqual(E.escapeCsvCell(-5, ';'), '-5', 'liczby bez zmian');
  assertDeepEqual([' =1+1', '＝1+1', '|cmd', '  @SUM(A1)', 'zwykły tekst', ' tekst'].map((v) => E.escapeCsvCell(v, ';')), ["' =1+1", "'＝1+1", "'|cmd", "'  @SUM(A1)", 'zwykły tekst', ' tekst'], 'formuła po spacjach, pełna szerokość i „|” (DDE) też zabezpieczone (v1.0.0)');

  suite('export — Markdown i nazwy plików');
  const md = E.rowsToMarkdown([{ a: 'x | y', b: 'l1\nl2' }], COLS).trim().split('\n');
  assertDeepEqual(md, ['| Kolumna A | B |', '| --- | --- |', '| x \\| y | l1<br>l2 |'], 'tabela GFM z escapowaniem | i nowych linii');
  assertEqual(E.escapeMarkdownCell('<img src=x onerror=alert(1)> [a](javascript:x) `c`'), '&lt;img src=x onerror=alert(1)&gt; \\[a\\](javascript:x) \\`c\\`', 'Markdown: HTML ze strony jako encje, link/kod zneutralizowane (v1.0.0)');
  assertEqual(E.safeFilenamePart('Sklep Żółć.pl/../x'), 'sklep-zolc-pl-x', 'nazwa pliku: ASCII, bez separatorów ścieżki');
  assertEqual(E.filenameBase('www.biegacz.pl', 'linki', new Date(2026, 11, 20)), 'ion-seo-www-biegacz-pl-linki-2026-12-20', 'ion-seo-<host>-<tabela>-<data>');
  assertEqual(E.sheetName('Linki: [wszystkie]*', new Set()), 'Linki wszystkie', 'nazwa arkusza bez znaków zakazanych');
  const used = new Set();
  assertDeepEqual([E.sheetName('A', used), E.sheetName('a', used)], ['A', 'a_2'], 'nazwy arkuszy unikalne');

  suite('export — XLSX (SheetJS, wiele arkuszy)');
  const xctx = loadExport({ withXlsx: true });
  const buf = xctx.IonSEO.Export.buildWorkbook([
    { name: 'Linki', columns: COLS, rows: [{ a: '=1+1', b: 42 }] },
    { name: 'Obrazy', columns: [{ key: 'x', label: 'X' }], rows: [] },
  ]);
  const wb = xctx.XLSX.read(new Uint8Array(buf), { type: 'array' });
  assertDeepEqual(wb.SheetNames, ['Linki', 'Obrazy'], 'dwa arkusze w jednym pliku');
  const cellA2 = wb.Sheets.Linki.A2;
  assertTrue(cellA2.t === 's' && cellA2.v === '=1+1' && !cellA2.f, 'tekst „=1+1” zapisany jako tekst, nie formuła');
  assertTrue(wb.Sheets.Linki.B2.t === 'n' && wb.Sheets.Linki.B2.v === 42, 'liczba jako liczba');
  assertEqual(wb.Sheets.Linki.A1.v, 'Kolumna A', 'nagłówek z etykiety');

  suite('export — pobieranie (chrome.downloads + blob:)');
  const calls = [];
  const changed = [];
  const chrome = {
    runtime: { lastError: null },
    downloads: {
      download: (opts, cb) => { calls.push(opts); cb(7); },
      onChanged: { addListener: (fn) => changed.push(fn), removeListener: (fn) => changed.splice(changed.indexOf(fn), 1) },
    },
  };
  const dctx = loadExport({ chrome });
  const id = await dctx.IonSEO.Export.exportCsv([{ a: 1, b: 2 }], COLS, 'ion-seo-x-linki-2026-12-20');
  assertEqual(id, 7, 'zwraca id pobierania');
  assertDeepEqual(calls[0], { url: 'blob:test/1', filename: 'ion-seo-x-linki-2026-12-20.csv', saveAs: false }, 'chrome.downloads.download z blob: i nazwą .csv');
  assertEqual(dctx.__revoked.length, 0, 'URL żyje do końca pobierania');
  changed[0]({ id: 7, state: { current: 'complete' } });
  assertDeepEqual(dctx.__revoked, ['blob:test/1'], 'po state=complete URL zwolniony');
  assertEqual(changed.length, 0, 'listener onChanged usunięty');
  const bytes = new Uint8Array(await dctx.__blobs[0].arrayBuffer());
  assertDeepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], 'plik zaczyna się od BOM UTF-8');
  assertEqual(new TextDecoder().decode(bytes.slice(3)), 'Kolumna A;B\r\n1;2', 'treść pliku CSV');
};
