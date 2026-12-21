/*
 * Ion SEO — Web Worker panelu: diff treści i źródła (F-SSR-04, F-SSR-10) bez
 * blokowania interfejsu. Uruchamiany z popup/modules/render.js przez
 * konstruktor Worker z adresem '../shared/workers/diffWorker.js' — dozwolone w stronach
 * rozszerzenia (CSP script-src 'self'). Worker nie ma dostępu do sieci w
 * naszym kodzie i nie wysyła niczego poza odpowiedzią do panelu.
 *
 * Wiadomość: {id, type:'blocks'|'lines', a:string[], b:string[]}
 * Odpowiedź: {id, ok:true, result} | {id, ok:false, error}
 */
importScripts('../seo/wordDiff.js');

self.onmessage = (e) => {
  const msg = e.data || {};
  try {
    const D = self.IonSEO.WordDiff;
    const a = Array.isArray(msg.a) ? msg.a.map(String) : [];
    const b = Array.isArray(msg.b) ? msg.b.map(String) : [];
    let result;
    if (msg.type === 'blocks') result = D.diffBlocks(a, b);
    else if (msg.type === 'lines') result = D.diffLines(a, b);
    else throw new Error('unknown type');
    self.postMessage({ id: msg.id, ok: true, result });
  } catch (err) {
    self.postMessage({ id: msg.id, ok: false, error: String((err && err.message) || err).slice(0, 200) });
  }
};
