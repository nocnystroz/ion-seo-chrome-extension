/*
 * Ion SEO — XLSX przez zwendorowaną bibliotekę SheetJS (lib/xlsx.full.min.js,
 * Apache-2.0, licencja w lib/XLSX-LICENSE; bez wywołań sieciowych w runtime).
 * Źródło: IonScrape (shared/export/xlsx.js). Liczby z rekordów trafiają do
 * arkusza jako liczby (json_to_sheet), tekst jako tekst — formuły się nie
 * wykonują, bo komórki tekstowe SheetJS zapisuje jako typ „s”.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  const Export = (IonSEO.Export = IonSEO.Export || {});

  // Nazwa arkusza: maks. 31 znaków, bez []:*?/\ i unikalna w skoroszycie.
  function sheetName(raw, used) {
    const base = String(raw || 'Dane').replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Dane';
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base.slice(0, 31 - String(n).length - 1)}_${n}`;
    used.add(name.toLowerCase());
    return name;
  }

  // sheets: [{ name, rows, columns:[{key,label}] }] → ArrayBuffer pliku .xlsx
  function buildWorkbook(sheets) {
    const XLSX = global.XLSX;
    if (!XLSX) throw new Error('SheetJS (lib/xlsx.full.min.js) nie jest załadowany');
    const wb = XLSX.utils.book_new();
    const used = new Set();
    for (const sh of sheets) {
      const data = [sh.columns.map((c) => c.label)].concat((sh.rows || []).map((r) => sh.columns.map((c) => (r[c.key] === undefined || r[c.key] === null ? '' : r[c.key]))));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(data), sheetName(sh.name, used));
    }
    return XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  }

  function exportXlsx(sheets, filename) {
    const blob = new Blob([buildWorkbook(sheets)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    return Export.downloadBlob(blob, `${filename}.xlsx`);
  }

  Export.sheetName = sheetName;
  Export.buildWorkbook = buildWorkbook;
  Export.exportXlsx = exportXlsx;
})(typeof window !== 'undefined' ? window : self);
