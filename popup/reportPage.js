/*
 * Ion SEO — strona raportu do druku (F-EXP-03). Czyta gotowe dane z
 * storage.session (`ionseo_report`, zapis z popup/modules/report.js),
 * renderuje je przez shared/export/reportHtml.js (wyłącznie textContent) i
 * daje „Drukuj / zapisz jako PDF” (window.print()) oraz zapis .html.
 * Bez żądań sieciowych.
 */
(function () {
  const IonSEO = window.IonSEO;
  const t = IonSEO.t;
  const KEY = 'ionseo_report';

  const ready = (window.IonReport = { ready: null, data: null });

  ready.ready = (async () => {
    const settings = await IonSEO.Storage.getSettings();
    IonSEO.setLang(settings.lang);
    document.documentElement.lang = settings.lang;
    const style = document.createElement('style');
    style.textContent = IonSEO.ReportHtml.CSS + `
      .ion-report-bar { position: sticky; top: 0; display: flex; gap: 8px; align-items: center; padding: 8px 22px; background: #f3f4fb; border-bottom: 1px solid #d9dcf3; font: 13px sans-serif; }
      .ion-report-bar button { font: 600 13px sans-serif; padding: 5px 12px; border-radius: 6px; border: 1px solid #4338ca; background: #4338ca; color: #fff; cursor: pointer; }
      .ion-report-bar button + button { background: #fff; color: #3730a3; }`;
    document.head.appendChild(style);
    IonSEO.applyStrings(document.body);
    const status = document.getElementById('report-page-status');
    const res = await chrome.storage.session.get([KEY]);
    const data = res && res[KEY];
    const root = document.getElementById('report-root');
    if (!data) {
      root.textContent = t('rpMissing');
      document.getElementById('btn-print').disabled = true;
      document.getElementById('btn-download').disabled = true;
      return 'missing';
    }
    ready.data = data;
    document.title = `${data.labels.heading} — ${data.meta.url}`;
    root.appendChild(IonSEO.ReportHtml.render(document, data));
    document.getElementById('btn-print').addEventListener('click', () => window.print());
    document.getElementById('btn-download').addEventListener('click', async () => {
      let host = 'strona';
      try {
        host = new URL(data.meta.url).hostname;
      } catch {
        /* zostaje domyślny */
      }
      await IonSEO.ReportHtml.downloadHtml(data, IonSEO.Export.filenameBase(host, data.meta.fileLabel || t('fileReport')));
      status.textContent = t('rpSaved');
    });
    return 'rendered';
  })();
})();
