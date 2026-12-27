/*
 * Ion SEO — opcjonalna pełna baza technologii enthec/webappanalyzer (v1.9.0).
 * Licencja bazy: GPL-3.0. NIE jest częścią paczki ani repozytorium Ion SEO — pobiera ją użytkownik
 * jednym kliknięciem z raw.githubusercontent.com (przypięty commit) do chrome.storage.local i może
 * ją usunąć. W żądaniu nie ma nic o sprawdzanej stronie. To DANE (wzorce), nie kod: bez eval;
 * przyjmujemy tylko znane pola, z limitami rozmiaru.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const KEY = 'ionseo_techdb';
  const COMMIT = '1cef33b393b9f120abc7a6fa15c71c74a3b9ff49';
  const BASE = `https://raw.githubusercontent.com/enthec/webappanalyzer/${COMMIT}/src`;
  const SOURCE_URL = 'https://github.com/enthec/webappanalyzer';
  const FILES = ['_', ...'abcdefghijklmnopqrstuvwxyz'].map((c) => `technologies/${c}.json`);
  const MAX_FILE = 1500000;
  const MAX_TOTAL = 6000000;
  const MAX_ENTRIES = 15000;
  const FIELDS = ['meta', 'url', 'scriptSrc', 'js', 'dom', 'scripts', 'html', 'headers', 'cookies', 'implies', 'excludes', 'requires'];

  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const str = (v) => typeof v === 'string' && v.length <= 500;

  // Tylko napisy, listy napisów i płytkie obiekty (dom: selektor → {exists,text,attributes}).
  function clean(v, depth = 0) {
    if (str(v)) return v;
    if (Array.isArray(v)) {
      const out = v.filter(str).slice(0, 100);
      return out.length ? out : undefined;
    }
    if (!isObj(v) || depth > 2) return undefined;
    const out = {};
    for (const [k, x] of Object.entries(v).slice(0, 100)) {
      if (k.length > 300 || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      const c = clean(x, depth + 1);
      if (c !== undefined) out[k] = c;
    }
    return Object.keys(out).length ? out : undefined;
  }

  function sanitize(files, categories) {
    const cats = {};
    for (const [id, c] of Object.entries(isObj(categories) ? categories : {}).slice(0, 500)) {
      if (/^\d+$/.test(id) && c && str(c.name)) cats[id] = c.name.slice(0, 60);
    }
    const entries = [];
    for (const file of files) {
      if (!isObj(file)) continue;
      for (const [name, raw] of Object.entries(file)) {
        if (entries.length >= MAX_ENTRIES) break;
        if (!name || name.length > 80 || !isObj(raw)) continue;
        const e = { name, cats: (Array.isArray(raw.cats) ? raw.cats : []).filter((n) => Number.isInteger(n)).slice(0, 8).map((n) => cats[n] || String(n)) };
        for (const f of FIELDS) {
          const c = clean(raw[f]);
          if (c !== undefined) e[f] = c;
        }
        entries.push(e);
      }
    }
    return entries;
  }

  async function getText(fetchFn, url, max) {
    const res = await fetchFn(url, { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (Number(res.headers && res.headers.get('content-length')) > max) throw new Error('too-large');
    const text = await res.text();
    if (text.length > max) throw new Error('too-large');
    return text;
  }

  let running = null;
  // → {ok:true, count} | {ok:false, error}. Częściowej bazy nie zapisujemy.
  function download(opts = {}) {
    if (running) return running;
    const fetchFn = opts.fetch || ((u, o) => fetch(u, o));
    running = (async () => {
      let total = 0;
      let done = 0;
      const get = async (path) => {
        const text = await getText(fetchFn, `${BASE}/${path}`, MAX_FILE);
        total += text.length;
        if (total > MAX_TOTAL) throw new Error('too-large');
        if (opts.onProgress) opts.onProgress(++done, FILES.length + 1);
        return JSON.parse(text);
      };
      const categories = await get('categories.json');
      const files = [];
      for (let i = 0; i < FILES.length; i += 6) files.push(...(await Promise.all(FILES.slice(i, i + 6).map(get))));
      const entries = sanitize(files, categories);
      if (!entries.length) throw new Error('empty');
      const meta = { commit: COMMIT, at: Date.now(), count: entries.length };
      const ok = await IonSEO.Storage.set(KEY, { meta, entries }, 'local');
      if (ok === false) throw new Error('storage');
      return { ok: true, count: entries.length };
    })()
      .catch((err) => ({ ok: false, error: String((err && err.message) || err).slice(0, 80) }))
      .finally(() => {
        running = null;
      });
    return running;
  }

  async function load() {
    const d = await IonSEO.Storage.get(KEY, null, 'local');
    return d && d.meta && Array.isArray(d.entries) ? d : null;
  }
  const remove = () => IonSEO.Storage.removeKeys([KEY], 'local');

  IonSEO.TechDb = { KEY, COMMIT, BASE, FILES, SOURCE_URL, MAX_FILE, MAX_TOTAL, sanitize, download, load, remove };
})(typeof window !== 'undefined' ? window : self);
