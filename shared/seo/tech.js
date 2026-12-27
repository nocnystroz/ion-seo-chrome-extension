/*
 * Ion SEO — silnik dopasowywania technologii (v1.9.0). Czysta logika: bez DOM, bez chrome.*, bez sieci,
 * bez eval. Działa w panelu (własne reguły) i w Web Workerze (pobrana baza — niezaufane dane,
 * worker można zabić po limicie czasu: shared/workers/techWorker.js).
 *
 * Wpis: {name, cat | cats, meta:{n:[wz]}, url:[wz], scriptSrc:[wz], js:{ścieżka:wz}, dom:[sel] | {sel:{exists,text,attributes}},
 *        scripts:[wz], html:[wz], headers:{n:wz}, cookies:{n:wz}, implies:[…], excludes:[…], requires:[…]}
 * Wzorzec: „regex\;version:\1\;confidence:50”. Pusty wzorzec = wystarczy obecność.
 * Sygnały: {generators, metas:{n:[v]}, urls, js:{ścieżka:wartość}, dom:{sel:{text,attrs}}, inline, html, headers, cookies}
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const MAX_PATTERN = 500; // dłuższe wzorce z zewnątrz pomijamy
  const MAX_SUBJECT = 2000; // jeden adres / nagłówek
  const MAX_TEXT = 200000; // inline / html
  const MAX_PATHS = 5000;
  const MAX_SELECTORS = 3000;

  const list = (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
  const cache = new Map();

  function parsePattern(raw) {
    if (typeof raw !== 'string' || raw.length > MAX_PATTERN) return null;
    if (cache.has(raw)) return cache.get(raw);
    const parts = raw.split('\\;');
    const p = { re: null, version: null, confidence: 100 };
    for (const tag of parts.slice(1)) {
      const i = tag.indexOf(':');
      const key = tag.slice(0, i);
      if (key === 'version') p.version = tag.slice(i + 1);
      else if (key === 'confidence') p.confidence = Number(tag.slice(i + 1)) || 0;
    }
    let out = p;
    if (parts[0]) {
      try {
        p.re = new RegExp(parts[0], 'i');
      } catch {
        out = null;
      }
    }
    cache.set(raw, out);
    return out;
  }

  // „\1” i ternarny zapis „\1?a:b” — bez eval.
  function versionOf(template, m) {
    if (!template) return '';
    const group = (i) => (m && m[i] !== undefined ? m[i] : '');
    const tern = /^\\(\d)\?([^:]*):(.*)$/.exec(template);
    const out = (tern ? (group(+tern[1]) ? tern[2] : tern[3]) : template).replace(/\\(\d)/g, (x, i) => group(+i));
    const v = out.trim().slice(0, 30);
    return /^[\w][\w.+-]*$/.test(v) ? v : '';
  }

  // → {version, confidence, match} albo null
  function test(raw, subject, max = MAX_SUBJECT) {
    const p = parsePattern(raw);
    if (!p) return null;
    if (!p.re) return { version: '', confidence: p.confidence, match: '' };
    const m = p.re.exec(String(subject).slice(0, max));
    return m ? { version: versionOf(p.version, m), confidence: p.confidence, match: m[0] } : null;
  }

  const domSpecs = (dom) => (!dom ? [] : typeof dom === 'string' || Array.isArray(dom) ? list(dom).map((s) => [s, { exists: '' }]) : Object.entries(dom));

  // Czego szukać w stronie dla danego zestawu wpisów.
  function wanted(entries) {
    const js = new Set();
    const dom = new Map(); // selektor → Set(atrybutów)
    for (const e of entries) {
      for (const path of Object.keys(e.js || {})) if (js.size < MAX_PATHS) js.add(path);
      for (const [sel, spec] of domSpecs(e.dom)) {
        if (dom.size >= MAX_SELECTORS && !dom.has(sel)) continue;
        if (!dom.has(sel)) dom.set(sel, new Set());
        for (const a of Object.keys((spec && spec.attributes) || {})) dom.get(sel).add(a);
      }
    }
    return { js: [...js], dom: [...dom].map(([sel, attrs]) => [sel, [...attrs]]) };
  }

  const short = (v) => String(v).replace(/\s+/g, ' ').slice(0, 140);

  function matchEntry(e, s) {
    let confidence = 0;
    let version = '';
    const evidence = [];
    const hit = (r, label) => {
      if (!r) return;
      confidence += r.confidence;
      if (r.version && !version) version = r.version;
      if (evidence.length < 3) evidence.push(short(label));
    };
    for (const [name, pats] of Object.entries(e.meta || {})) {
      const values = (s.metas || {})[name.toLowerCase()] || [];
      for (const pat of list(pats)) {
        const v = values.find((x) => test(pat, x));
        if (v !== undefined) hit(test(pat, v), `meta ${name}: ${v}`);
      }
    }
    for (const pat of [...list(e.url), ...list(e.scriptSrc)]) {
      for (const u of s.urls || []) {
        const r = test(pat, u);
        if (r) {
          hit(r, u);
          break;
        }
      }
    }
    for (const [path, pat] of Object.entries(e.js || {})) {
      if (s.js && Object.prototype.hasOwnProperty.call(s.js, path)) hit(test(pat, s.js[path]), `window.${path}`);
    }
    for (const [sel, spec] of domSpecs(e.dom)) {
      const found = s.dom && Object.prototype.hasOwnProperty.call(s.dom, sel) ? s.dom[sel] : null;
      if (!found) continue;
      const checks = spec || {};
      if (checks.exists !== undefined) hit(test(checks.exists, ''), sel);
      if (checks.text !== undefined) hit(test(checks.text, found.text), sel);
      for (const [a, pat] of Object.entries(checks.attributes || {})) {
        if (found.attrs && found.attrs[a] !== undefined) hit(test(pat, found.attrs[a]), `${sel} [${a}]`);
      }
    }
    for (const pat of list(e.scripts)) {
      const r = test(pat, s.inline || '', MAX_TEXT);
      if (r) hit(r, `inline script: ${r.match}`);
    }
    for (const pat of list(e.html)) {
      const r = test(pat, s.html || '', MAX_TEXT);
      if (r) hit(r, `HTML: ${r.match}`);
    }
    for (const [name, pat] of Object.entries(e.headers || {})) {
      const v = (s.headers || {})[name.toLowerCase()];
      if (v !== undefined) hit(test(pat, v), `${name}: ${v}`);
    }
    for (const [name, pat] of Object.entries(e.cookies || {})) {
      const names = s.cookies || [];
      let found;
      if (e.cookieRe) {
        const p = parsePattern(name);
        found = p && p.re && names.find((c) => p.re.test(c));
      } else if (!pat) {
        found = names.find((c) => c.toLowerCase() === name.toLowerCase());
      }
      if (found) hit({ version: '', confidence: 100 }, `cookie: ${found}`);
    }
    if (!evidence.length || confidence < 50) return null;
    return { name: e.name, cats: e.cats || [e.cat], version, evidence };
  }

  // requires / excludes / implies po dopasowaniu wszystkich wpisów.
  function resolve(found, entries) {
    const byName = new Map(entries.map((e) => [e.name, e]));
    const out = new Map(found.map((f) => [f.name, f]));
    const names = (v) => list(v).map((x) => String(x).split('\\;')[0]);
    const queue = [...out.values()];
    while (queue.length && out.size < 500) {
      const f = queue.shift();
      const e = byName.get(f.name);
      for (const n of names(e && e.implies)) {
        const t = byName.get(n);
        if (!t || out.has(n)) continue;
        const item = { name: n, cats: t.cats || [t.cat], version: '', evidence: [], implied: f.name };
        out.set(n, item);
        queue.push(item);
      }
    }
    for (const f of [...out.values()]) {
      const e = byName.get(f.name);
      if (e && e.requires && !names(e.requires).some((n) => out.has(n))) out.delete(f.name);
    }
    for (const f of [...out.values()]) {
      const e = byName.get(f.name);
      for (const n of names(e && e.excludes)) out.delete(n);
    }
    return [...out.values()];
  }

  // onHit(wynik) — worker wysyła wyniki na bieżąco (po limicie czasu zostaje to, co znalezione).
  function match(entries, signals, onHit) {
    const found = [];
    for (const e of entries) {
      let r = null;
      try {
        r = matchEntry(e, signals);
      } catch {
        r = null;
      }
      if (r) {
        found.push(r);
        if (onHit) onHit(r);
      }
    }
    return resolve(found, entries);
  }

  // Własne + z bazy: ta sama nazwa = jeden wiersz (nasz dowód i kategoria mają pierwszeństwo).
  function merge(own, external) {
    const key = (n) => String(n).toLowerCase().replace(/[^a-z0-9]/g, '');
    const map = new Map(own.map((r) => [key(r.name), Object.assign({ source: 'own' }, r)]));
    for (const r of external || []) {
      const prev = map.get(key(r.name));
      if (!prev) map.set(key(r.name), Object.assign({ source: 'db' }, r));
      else if (!prev.version && r.version) prev.version = r.version;
    }
    return [...map.values()];
  }

  IonSEO.Tech = { parsePattern, versionOf, test, wanted, matchEntry, match, resolve, merge, MAX_PATTERN };
})(typeof window !== 'undefined' ? window : self);
