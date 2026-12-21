/*
 * Ion SEO — przybliżenie światów MAIN / ISOLATED w jsdom (D-17 → S7).
 *
 * MAIN = okno strony (window.eval): netHook.js i domHook.js widzą globalne
 * strony i ich zmiany (fetch, XMLHttpRequest, …).
 * ISOLATED = kod wtyczki wykonany w realmie Node z parametrami `window`,
 * `document`, `chrome`…: `window` to Proxy, który trzyma własne właściwości
 * (IonSEO, chrome) z dala od strony — strona nie widzi window.IonSEO, a
 * wtyczka nie widzi podmienionych przez stronę globalnych pod gołą nazwą
 * (fetch, XMLHttpRequest rozwiązują się do realmu Node, nie strony).
 * DOM, zdarzenia i performance są wspólne — jak w Chrome.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function isolatedWorld(w, chromeApi) {
  const own = { chrome: chromeApi };
  const proxy = new Proxy(w, {
    get(target, prop) {
      if (prop in own) return own[prop];
      const v = Reflect.get(target, prop);
      if (v === target) return proxy; // window.top / self / parent w głównej ramce
      // Metody okna (getComputedStyle, setTimeout…) wymagają this = okno;
      // konstruktory (Node, CustomEvent, XPathResult) zostają bez bind.
      return typeof v === 'function' && typeof prop === 'string' && /^[a-z]/.test(prop) ? v.bind(target) : v;
    },
    set(target, prop, value) {
      own[prop] = value;
      return true;
    },
    has(target, prop) {
      return prop in own || prop in target;
    },
  });
  const globals = {
    window: proxy,
    self: proxy,
    globalThis: proxy,
    chrome: chromeApi,
    document: w.document,
    location: w.location,
    navigator: w.navigator,
    performance: w.performance,
    crypto: w.crypto && w.crypto.getRandomValues ? w.crypto : require('crypto').webcrypto,
    MutationObserver: w.MutationObserver,
    CustomEvent: w.CustomEvent,
    Event: w.Event,
    Node: w.Node,
    CSS: w.CSS || { escape: (s) => String(s).replace(/([^\w-])/g, '\\$1') },
    XPathResult: w.XPathResult,
    requestAnimationFrame: w.requestAnimationFrame || ((cb) => w.setTimeout(cb, 0)),
    cancelAnimationFrame: w.cancelAnimationFrame || ((id) => w.clearTimeout(id)),
    getComputedStyle: w.getComputedStyle.bind(w),
    setTimeout: w.setTimeout.bind(w),
    clearTimeout: w.clearTimeout.bind(w),
  };
  const names = Object.keys(globals);
  const values = names.map((n) => globals[n]);
  const run = (files) => {
    for (const file of files) new Function(...names, fs.readFileSync(path.join(ROOT, file), 'utf8'))(...values);
  };
  return { window: proxy, own, run, get IonSEO() {
    return own.IonSEO;
  } };
}

function runMain(w, files) {
  for (const file of files) w.eval(fs.readFileSync(path.join(ROOT, file), 'utf8'));
}

module.exports = { isolatedWorld, runMain };
