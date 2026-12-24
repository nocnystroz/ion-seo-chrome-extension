/*
 * Ion SEO — odczyt odpowiedzi HTTP (wspólny dla content scriptu i panelu).
 * Sam NIE wysyła żądań: dostaje funkcję `fetchImpl` od wywołującego
 * (content/rawFetch.js — same-origin; popup/modules/fetcher.js — inne domeny
 * po zgodzie). Dzięki temu żądania sieciowe są w dokładnie dwóch plikach,
 * które pilnuje tests/manifest.test.js.
 *
 * Zwraca zserializowany wynik: status, finalny URL, `redirected`, nagłówki
 * (małe litery; `Set-Cookie` jest dla fetch niewidoczny), tekst przycięty do
 * limitu bajtów, opcjonalnie rozpakowany gzip (sitemap.xml.gz).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const DEFAULT_MAX = 5 * 1024 * 1024;
  // v1.6.1 (WK-02, D-210): limity czasu w jednym miejscu. 20 s: dokument, robots.txt, llms.txt, sitemapa, strony;
  // 10 s: statusy linków (HEAD i GET). Dłużej niż typowy TTFB wolnej strony, krócej niż cierpliwość użytkownika.
  const TIMEOUT_MS = { default: 20000, status: 10000 };

  function headersToObject(headers) {
    const out = {};
    if (!headers) return out;
    if (typeof headers.forEach === 'function') {
      headers.forEach((value, key) => {
        out[String(key).toLowerCase()] = String(value);
      });
    } else {
      for (const [k, v] of Object.entries(headers)) out[String(k).toLowerCase()] = String(v);
    }
    return out;
  }

  // Czyta ciało do `maxBytes` (strumieniowo, gdy jest `body`), resztę porzuca.
  async function readBytes(res, maxBytes) {
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      const chunks = [];
      let total = 0;
      let truncated = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (total + value.byteLength > maxBytes) {
          chunks.push(value.subarray(0, maxBytes - total));
          total = maxBytes;
          truncated = true;
          try {
            await reader.cancel();
          } catch {
            /* strumień już zamknięty */
          }
          break;
        }
        chunks.push(value);
        total += value.byteLength;
      }
      const bytes = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) {
        bytes.set(c, off);
        off += c.byteLength;
      }
      return { bytes, truncated };
    }
    const all = new Uint8Array(await res.arrayBuffer());
    return all.byteLength > maxBytes ? { bytes: all.subarray(0, maxBytes), truncated: true } : { bytes: all, truncated: false };
  }

  function isGzip(bytes) {
    return bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  }

  async function gunzip(bytes, maxBytes) {
    const DS = global.DecompressionStream;
    const RS = global.ReadableStream;
    if (typeof DS !== 'function' || typeof RS !== 'function') throw new Error('no-decompression');
    const source = new RS({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
    return readBytes({ body: source.pipeThrough(new DS('gzip')) }, maxBytes);
  }

  function latin1(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return s;
  }

  // Kodowanie: Content-Type → BOM → <meta charset> (pierwsze 1024 B HTML-a) → UTF-8.
  function charsetOf(contentType, bytes, html) {
    const m = /charset\s*=\s*["']?([\w.:-]+)/i.exec(contentType || '');
    if (m) return m[1];
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8';
    if (html) {
      const mm = /<meta[^>]+charset\s*=\s*["']?([\w.:-]+)/i.exec(latin1(bytes.subarray(0, 1024)));
      if (mm) return mm[1];
    }
    return 'utf-8';
  }

  function decode(bytes, charset) {
    const TD = global.TextDecoder;
    try {
      return new TD(charset).decode(bytes);
    } catch {
      return new TD('utf-8').decode(bytes);
    }
  }

  /*
   * fetchResource(fetchImpl, url, {credentials, maxBytes, gunzip, html, method})
   * → { ok:true, url, finalUrl, status, statusText, redirected, type, headers,
   *     text, bytes, truncated, gzip, ms, fetchedAt, warnings }
   *   | { ok:false, url, error:'network', message, ms }
   * GET (domyślnie) albo HEAD (v0.4.0: statusy linków F-LNK-02 — bez ciała),
   * cache:'no-store', redirect:'follow' (pośrednich hopów fetch nie pokazuje
   * — 01 §6.11). v1.6.1: opts.timeoutMs (domyślnie TIMEOUT_MS.default) i opts.signal;
   * błąd = { ok:false, error:'timeout' | 'aborted' | 'network' }.
   */
  async function fetchResource(fetchImpl, url, opts = {}) {
    const started = Date.now();
    const method = opts.method === 'HEAD' ? 'HEAD' : 'GET';
    const timeoutMs = opts.timeoutMs > 0 ? opts.timeoutMs : TIMEOUT_MS.default;
    // Jeden sygnał na całe żądanie (nagłówki + odczyt ciała): limit czasu albo anulowanie z zewnątrz.
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    let reason = null;
    let wake;
    const aborted = new Promise((resolve) => {
      wake = resolve;
    });
    const stop = (why) => {
      if (reason) return;
      reason = why;
      if (ctl) ctl.abort();
      wake();
    };
    const timer = setTimeout(() => stop('timeout'), timeoutMs);
    const onExternal = () => stop('aborted');
    if (opts.signal) {
      if (opts.signal.aborted) onExternal();
      else opts.signal.addEventListener('abort', onExternal, { once: true });
    }
    // fetchImpl, który nie zna `signal`, też nie może zawiesić wywołującego — wyścig z sygnałem.
    const guard = (p) => Promise.race([p, aborted.then(() => { throw new Error(reason); })]);
    const fail = (err) => ({ ok: false, url, error: reason || 'network', message: reason === 'timeout' ? `timeout ${Math.round(timeoutMs / 1000)} s` : reason === 'aborted' ? 'aborted' : String((err && err.message) || err).slice(0, 200), ms: Date.now() - started });
    const cleanup = () => {
      clearTimeout(timer);
      if (opts.signal) opts.signal.removeEventListener('abort', onExternal);
    };
    const init = { method, credentials: opts.credentials || 'omit', cache: 'no-store', redirect: 'follow' };
    if (ctl) init.signal = ctl.signal;
    let res;
    try {
      res = await guard(fetchImpl(url, init));
    } catch (err) {
      cleanup();
      return fail(err);
    }
    const headers = headersToObject(res.headers);
    const maxBytes = opts.maxBytes || DEFAULT_MAX;
    const warnings = [];
    let body = { bytes: new Uint8Array(0), truncated: false };
    if (method === 'GET') {
      try {
        body = await guard(readBytes(res, maxBytes));
      } catch (err) {
        if (reason) {
          cleanup();
          return fail(err);
        }
        warnings.push('body-read-failed');
      }
    }
    cleanup();
    let bytes = body.bytes;
    let gz = false;
    if (opts.gunzip && isGzip(bytes)) {
      try {
        const out = await gunzip(bytes, maxBytes);
        bytes = out.bytes;
        body.truncated = body.truncated || out.truncated;
        gz = true;
      } catch {
        warnings.push('gunzip-failed');
      }
    }
    return {
      ok: true,
      url,
      method,
      finalUrl: res.url || url,
      status: res.status,
      statusText: res.statusText || '',
      redirected: !!res.redirected,
      type: res.type || '',
      headers,
      text: decode(bytes, charsetOf(headers['content-type'], bytes, opts.html)),
      bytes: body.bytes.byteLength,
      truncated: body.truncated,
      gzip: gz,
      ms: Date.now() - started,
      fetchedAt: Date.now(),
      warnings,
    };
  }

  /*
   * v1.6.1 (WL-02): jedno miejsce na regułę „status nawigacji dotyczy bieżącego adresu”. Po zmianie adresu przez
   * history API (SPA) PerformanceNavigationTiming opisuje PIERWSZY dokument, więc jego status nie może rozstrzygać
   * o bieżącej trasie — wtedy responseStatus = null i spaRoute = true (decyduje ponowne pobranie albo „nieznany”).
   * Używają: content/pageScan.js (navInfo) i content/rawFetch.js (navigationInfo).
   */
  function navigationStatus(nav, href) {
    if (!nav) return { responseStatus: null, spaRoute: false };
    const strip = (u) => String(u || '').split('#')[0];
    const spaRoute = !!nav.name && strip(nav.name) !== strip(href);
    const st = typeof nav.responseStatus === 'number' && nav.responseStatus > 0 ? nav.responseStatus : null;
    return { responseStatus: spaRoute ? null : st, spaRoute };
  }

  IonSEO.HttpRead = { DEFAULT_MAX, navigationStatus, TIMEOUT_MS, fetchResource, headersToObject, readBytes, isGzip, charsetOf, decode };
})(typeof window !== 'undefined' ? window : self);
