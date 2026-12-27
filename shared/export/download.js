/*
 * Ion SEO — zapis pliku na dysk, w 100% lokalnie (chrome.downloads + blob:).
 * Źródło: IonScrape (shared/export/download.js). Zmiana: blob URL zwalniamy
 * po zakończeniu pobierania (downloads.onChanged), a nie po stałym czasie;
 * awaryjnie po 60 s.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  const Export = (IonSEO.Export = IonSEO.Export || {});

  const REVOKE_FALLBACK_MS = 60000;

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    return new Promise((resolve) => {
      chrome.downloads.download({ url, filename, saveAs: false }, (downloadId) => {
        const failed = chrome.runtime.lastError || typeof downloadId !== 'number';
        let done = false;
        const revoke = () => {
          if (done) return;
          done = true;
          URL.revokeObjectURL(url);
          if (chrome.downloads.onChanged) chrome.downloads.onChanged.removeListener(onChanged);
        };
        const onChanged = (delta) => {
          if (delta.id === downloadId && delta.state && delta.state.current !== 'in_progress') revoke();
        };
        if (failed) revoke();
        else {
          if (chrome.downloads.onChanged) chrome.downloads.onChanged.addListener(onChanged);
          setTimeout(revoke, REVOKE_FALLBACK_MS);
        }
        if (!failed && IonSEO.Rating) IonSEO.Rating.success();
        resolve(failed ? null : downloadId);
      });
    });
  }

  function safeFilenamePart(name) {
    return (
      String(name || 'ion-seo')
        .toLowerCase()
        .replace(/ł/g, 'l')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9-_]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60) || 'ion-seo'
    );
  }

  // ion-seo-<host>-<tabela>-<rrrr-mm-dd>
  function filenameBase(host, table, date = new Date()) {
    const d = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    return `ion-seo-${safeFilenamePart(host)}-${safeFilenamePart(table)}-${d}`;
  }

  Export.downloadBlob = downloadBlob;
  Export.safeFilenamePart = safeFilenamePart;
  Export.filenameBase = filenameBase;
})(typeof window !== 'undefined' ? window : self);
