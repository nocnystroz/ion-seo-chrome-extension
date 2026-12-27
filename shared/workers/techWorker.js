/*
 * Ion SEO — dopasowanie pobranej bazy technologii poza wątkiem panelu (v1.9.0). Wzorce z zewnątrz
 * są niezaufane (np. katastrofalne cofanie regexa), więc panel zabija workera po limicie czasu;
 * trafienia wysyłamy na bieżąco, żeby nie przepadły.
 */
/* global importScripts, IonSEO */
importScripts('../seo/tech.js');

self.onmessage = (e) => {
  const { entries, signals } = e.data || {};
  try {
    const result = IonSEO.Tech.match(entries || [], signals || {}, (hit) => self.postMessage({ type: 'hit', hit }));
    self.postMessage({ type: 'done', result });
  } catch (err) {
    self.postMessage({ type: 'error', error: String((err && err.message) || err).slice(0, 200) });
  }
};
