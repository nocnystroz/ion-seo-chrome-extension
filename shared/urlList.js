/*
 * Ion SEO — lista URL (F-HTTP-05, F-CRL-01 w wersji podstawowej): parsowanie
 * i walidacja adresów (wklejonych albo z pliku .txt/.csv) oraz zbieranie
 * unikalnych domen do JEDNEGO okna zgody (chrome.permissions.request).
 * Port 1:1 z IonScrape (shared/urlList.js, ten sam autor, MIT); zmiany:
 * przestrzeń IonSEO, napisy z shared/strings.js, własny klucz deduplikacji
 * (zamiast shared/urlPattern.js z IonScrape) i ustawienia kolejki z
 * shared/queue.js.
 *
 * Zasady parsowania (parseList):
 *  - każda linia to jeden wpis; białe znaki na brzegach są obcinane,
 *  - puste linie i komentarze (linia zaczynająca się od „#”) są pomijane,
 *  - z pliku CSV (format 'csv') brana jest PIERWSZA kolumna (separator
 *    „,” „;” albo tabulator wykrywany z pierwszej linii, cudzysłowy RFC 4180);
 *    nagłówek typu „url”/„adres”/„link” jest pomijany,
 *  - przy wklejaniu (format 'auto') separatorem kolumn jest tabulator, „;”
 *    albo spacja — przecinek NIE, bo bywa częścią adresu (?a=1,2),
 *  - akceptowane są wyłącznie adresy http:// i https:// z nazwą hosta, bez
 *    loginu/hasła w adresie; reszta trafia do „odrzuconych” z powodem,
 *  - normalizacja: postać kanoniczna WHATWG URL (mała nazwa hosta, punycode,
 *    bez domyślnego portu), bez #fragmentu,
 *  - deduplikacja po adresie z posortowanymi parametrami i bez końcowego „/”,
 *  - limit liczby adresów (domyślnie 500) — nadmiarowe są odrzucane z
 *    powodem „ponad limit”, nic nie jest ucinane po cichu.
 *
 * Czysta logika, bez API Chrome.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  const t = (k, ...a) => (IonSEO.t ? IonSEO.t(k, ...a) : k);

  const DEFAULT_LIMIT = 500;
  const LIMIT_RANGE = [1, 500];
  const MAX_FILE_BYTES = 2 * 1024 * 1024;
  const HEADER_RE = /^(url|urls|adres|adresy|adres url|link|linki|href|address|źródło|zrodlo|source|loc)$/i;
  const MAX_REJECTED_LISTED = 200;

  function clampInt(value, min, max, fallback) {
    const n = parseInt(value, 10);
    if (Number.isNaN(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  // Klucz deduplikacji: kolejność parametrów i końcowy „/” nie mają znaczenia.
  function dedupeKey(url) {
    try {
      const u = new URL(url);
      u.hash = '';
      const params = [...u.searchParams.entries()].sort((a, b) => (a[0] + '=' + a[1]).localeCompare(b[0] + '=' + b[1]));
      u.search = '';
      for (const [k, v] of params) u.searchParams.append(k, v);
      return u.href.replace(/\/(?=$|\?)/, '');
    } catch {
      return String(url);
    }
  }

  // Dzieli linię CSV na komórki (cudzysłowy RFC 4180, "" = cudzysłów).
  function splitCsvLine(line, sep) {
    const cells = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"' && cur.trim() === '') {
        quoted = true;
        cur = '';
      } else if (ch === sep) {
        cells.push(cur);
        cur = '';
      } else cur += ch;
    }
    cells.push(cur);
    return cells;
  }

  function detectCsvSeparator(line) {
    const counts = { ',': 0, ';': 0, '\t': 0 };
    let quoted = false;
    for (const ch of line) {
      if (ch === '"') quoted = !quoted;
      else if (!quoted && ch in counts) counts[ch]++;
    }
    const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    return best[1] > 0 ? best[0] : ',';
  }

  function firstCell(line, format, csvSep) {
    if (format === 'csv') return splitCsvLine(line, csvSep)[0];
    // Wklejanie: tabulator / średnik / spacja oddzielają kolumny.
    return line.split(/[\t; ]/)[0];
  }

  function cleanCell(cell) {
    let s = String(cell || '').trim();
    if (s.length >= 2 && ((s[0] === '"' && s[s.length - 1] === '"') || (s[0] === "'" && s[s.length - 1] === "'"))) s = s.slice(1, -1).trim();
    if (s.startsWith('<') && s.endsWith('>')) s = s.slice(1, -1).trim();
    return s;
  }

  // Zwraca { url } (znormalizowany) albo { reason } (czytelny powód odrzucenia).
  function validateUrl(raw) {
    if (!raw) return { reason: t('ulEmpty') };
    if (/\s/.test(raw)) return { reason: t('ulSpaces') };
    let u;
    try {
      u = new URL(raw);
    } catch {
      if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(raw)) return { reason: t('ulNoScheme') };
      return { reason: t('ulInvalid') };
    }
    if (!/^https?:$/.test(u.protocol)) return { reason: t('ulBadScheme', u.protocol.replace(/:$/, '')) };
    if (!u.hostname) return { reason: t('ulNoHost') };
    if (u.username || u.password) return { reason: t('ulCreds') };
    u.hash = '';
    return { url: u.toString() };
  }

  // text: zawartość pola/pliku; opts: { format: 'auto'|'csv', limit }
  function parseList(text, opts = {}) {
    const format = opts.format === 'csv' ? 'csv' : 'auto';
    const limit = clampInt(opts.limit, LIMIT_RANGE[0], LIMIT_RANGE[1], DEFAULT_LIMIT);
    const lines = String(text || '')
      .replace(/^\uFEFF/, '')
      .split(/\r\n|\r|\n/);
    const out = {
      urls: [],
      rejected: [], // { line, value, reason } (maks. MAX_REJECTED_LISTED pozycji)
      rejectedCount: 0,
      duplicates: 0,
      duplicateExamples: [],
      comments: 0,
      blank: 0,
      header: false,
      overLimit: 0,
      limit,
      totalLines: lines.length,
    };
    const reject = (line, value, reason) => {
      out.rejectedCount++;
      if (out.rejected.length < MAX_REJECTED_LISTED) out.rejected.push({ line, value: String(value).slice(0, 300), reason });
    };
    const seen = new Set();
    let csvSep = null;
    let firstData = true;
    lines.forEach((rawLine, i) => {
      const lineNo = i + 1;
      const line = rawLine.trim();
      if (!line) {
        out.blank++;
        return;
      }
      if (line.startsWith('#')) {
        out.comments++;
        return;
      }
      if (format === 'csv' && csvSep === null) csvSep = detectCsvSeparator(line);
      const cell = cleanCell(firstCell(line, format, csvSep));
      if (firstData) {
        firstData = false;
        if (HEADER_RE.test(cell)) {
          out.header = true;
          return;
        }
      }
      const v = validateUrl(cell);
      if (!v.url) return reject(lineNo, cell || line, v.reason);
      const key = dedupeKey(v.url);
      if (seen.has(key)) {
        out.duplicates++;
        if (out.duplicateExamples.length < 10) out.duplicateExamples.push(v.url);
        return;
      }
      seen.add(key);
      if (out.urls.length >= limit) {
        out.overLimit++;
        return reject(lineNo, v.url, t('ulOverLimit', limit));
      }
      out.urls.push(v.url);
    });
    out.origins = collectOrigins(out.urls);
    return out;
  }

  function originOf(url) {
    const P = IonSEO.Permissions;
    if (P && P.originFromUrl) return P.originFromUrl(url);
    try {
      const u = new URL(url);
      return /^https?:$/.test(u.protocol) ? `${u.protocol}//${u.hostname}/*` : null;
    } catch {
      return null;
    }
  }

  // Unikalne wzorce originów (jak w shared/permissions.js) z liczbą adresów.
  function collectOrigins(urls) {
    const map = new Map();
    for (const url of urls || []) {
      const o = originOf(url);
      if (!o) continue;
      map.set(o, (map.get(o) || 0) + 1);
    }
    return [...map.entries()].map(([origin, count]) => ({ origin, count })).sort((a, b) => a.origin.localeCompare(b.origin));
  }

  // Rozpoznanie formatu po nazwie pliku.
  function formatForFile(name) {
    return /\.csv$/i.test(name || '') ? 'csv' : 'auto';
  }

  IonSEO.UrlList = {
    DEFAULT_LIMIT,
    LIMIT_RANGE,
    MAX_FILE_BYTES,
    parseList,
    validateUrl,
    collectOrigins,
    originOf,
    splitCsvLine,
    formatForFile,
    dedupeKey,
  };
})(typeof window !== 'undefined' ? window : self);
