/* Ion SEO — eksport JSON (surowe rekordy ze stałymi kluczami, D-24). Źródło: IonScrape. */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  const Export = (IonSEO.Export = IonSEO.Export || {});

  function exportJson(data, filename) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
    return Export.downloadBlob(blob, `${filename}.json`);
  }

  Export.exportJson = exportJson;
})(typeof window !== 'undefined' ? window : self);
