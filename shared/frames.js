/*
 * Ion SEO — obsługa ramek. Źródło: IonScrape (shared/frames.js) + napisy z strings.js (<iframe>); v1.0.0: bez nieużywanego zapisu/odnajdywania opisu ramki.
 *
 * frameId z Chrome NIE jest stabilny między przeładowaniami strony, więc
 * listę ramek panel buduje od nowa przy każdej analizie przez
 * chrome.scripting.executeScript({allFrames:true, func:probe})
 * — wynik zawiera frameId KAŻDEJ ramki, do której mamy dostęp, bez
 * dodatkowego uprawnienia "webNavigation".
 *
 * Uwaga prywatności: Chrome wstrzyknie skrypt tylko do ramek, do których
 * domen użytkownik dał zgodę — ramki z innych, niezatwierdzonych domen są
 * dla wtyczki niewidoczne (i takie mają pozostać).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  const t = (k, ...a) => (IonSEO.t ? IonSEO.t(k, ...a) : k);

  // Funkcja wstrzykiwana do każdej ramki — MUSI być samowystarczalna
  // (executeScript serializuje ją bez domknięć).
  function probe() {
    let isTop = true;
    try {
      isTop = window.top === window;
    } catch {
      isTop = false;
    }
    return {
      url: location.href,
      isTop,
      name: window.name || '',
      title: document.title || '',
      hasIonSEO: !!(window.IonSEO && window.IonSEO.__loaded),
    };
  }

  // Wyniki executeScript -> uporządkowana lista { frameId, url, isTop, name, title, index }.
  function fromInjectionResults(results) {
    const list = (results || [])
      .filter((r) => r && r.result && typeof r.frameId === 'number')
      .map((r) => ({ frameId: r.frameId, ...r.result }))
      .sort((a, b) => a.frameId - b.frameId);
    let sub = 0;
    for (const f of list) f.index = f.frameId === 0 ? 0 : ++sub;
    return list;
  }

  function label(frameInfo) {
    if (!frameInfo || frameInfo.frameId === 0) return t('frameMain');
    let host = frameInfo.url;
    try {
      const u = new URL(frameInfo.url);
      host = u.hostname + u.pathname;
    } catch {
      /* zostaw */
    }
    const name = frameInfo.name ? ` „${frameInfo.name}”` : '';
    return t('frameItem', frameInfo.index, name, host).slice(0, 90);
  }

  IonSEO.Frames = { probe, fromInjectionResults, label };
})(typeof window !== 'undefined' ? window : self);
