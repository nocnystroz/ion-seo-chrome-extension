/*
 * Ion SEO — CSV (RFC 4180 + BOM, żeby Excel poprawnie czytał UTF-8).
 * Źródło: IonScrape (shared/export/csv.js). Zmiany: separator do wyboru
 * (domyślnie „;” — Excel z polskimi ustawieniami regionalnymi), ochrona przed
 * wstrzyknięciem formuł: tekst zaczynający się od = + - @ (lub tab/CR)
 * dostaje prefiks „'” — dane ze stron są niezaufane.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  const Export = (IonSEO.Export = IonSEO.Export || {});

  function escapeCsvCell(value, delimiter) {
    if (value === null || value === undefined) return '';
    let s = String(value);
    // CSV injection (OWASP): także po wiodących spacjach (LibreOffice), pełnej
    // szerokości ＝＋－＠ i „|” (DDE). Dane strony nie mogą stać się formułą.
    if (typeof value === 'string' && /^[\s\u3000]*[=+\-@|\uFF1D\uFF0B\uFF0D\uFF20]|^[\t\r]/.test(s)) s = `'${s}`;
    if (s.includes(delimiter) || /["\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  // columns: [{key, label}] — nagłówek z `label`, wartości z row[key].
  function rowsToCsv(rows, columns, delimiter = ';') {
    const d = delimiter === ',' ? ',' : ';';
    const lines = [columns.map((c) => escapeCsvCell(c.label, d)).join(d)];
    for (const row of rows) lines.push(columns.map((c) => escapeCsvCell(row[c.key], d)).join(d));
    return '\ufeff' + lines.join('\r\n');
  }

  function exportCsv(rows, columns, filename, delimiter) {
    const blob = new Blob([rowsToCsv(rows, columns, delimiter)], { type: 'text/csv;charset=utf-8' });
    return Export.downloadBlob(blob, `${filename}.csv`);
  }

  Export.escapeCsvCell = escapeCsvCell;
  Export.rowsToCsv = rowsToCsv;
  Export.exportCsv = exportCsv;
})(typeof window !== 'undefined' ? window : self);
