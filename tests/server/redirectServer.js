/*
 * Lokalny serwer łańcuchów przekierowań (v0.6.0, F-HTTP-03) — dla
 * tests/advanced.test.js (npm test) i scripts/verify-chromium.js (Blink).
 * Jedno źródło prawdy: CHAINS opisuje oczekiwane hopy każdej trasy.
 *
 * HTTP + (opcjonalnie) HTTPS z certyfikatem samopodpisanym generowanym przez
 * `openssl` do katalogu tymczasowego (brak openssl → tylko HTTP, a testy
 * mieszanych http/https są pomijane z komunikatem).
 *
 * Trasy (P = port HTTP, S = port HTTPS, H = host 127.0.0.1):
 *  /chain/start 301 → /chain/b 302 → /chain/c 307 → /chain/d 308 → /chain/final 200
 *  /loop/a 301 → /loop/b 302 → /loop/a … (pętla; przeglądarka: ERR_TOO_MANY_REDIRECTS)
 *  /self 301 → /self
 *  /mixed/start (http) 301 → https://H:S/mixed/secure 302 → http://H:P/mixed/final 200 (downgrade)
 *  /meta/start 200 (meta refresh 0 → /meta/final)
 *  /js/start 200 (location.replace('/js/final'))
 *  /refresh/start 200 + nagłówek Refresh: 0; url=/refresh/final
 *  /see-other 303 → /chain/final
 *  /long/1 … /long/12 → /chain/final (12 × 301, ponad limit Google)
 *  /noindex 301 → /noindex/final 200 + X-Robots-Tag: noindex
 *  /gone 301 → /gone/final 404
 *  /cross 301 → http://localhost:P/chain/final (host bez zgody)
 *  /nolocation 302 bez Location
 */
const http = require('http');
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

function makeCert() {
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ion-seo-cert-'));
    const key = path.join(dir, 'key.pem');
    const cert = path.join(dir, 'cert.pem');
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost'], { stdio: 'ignore' });
    return { key: fs.readFileSync(key), cert: fs.readFileSync(cert), dir };
  } catch {
    return null;
  }
}

const HTML = (title, body, head = '') => `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>${title}</title>${head}</head><body><main><h1>${title}</h1>${body}</main></body></html>`;

function routes(ports) {
  const H = '127.0.0.1';
  const P = ports.http;
  const S = ports.https;
  const r = (status, location, extra) => ({ status, headers: Object.assign(location ? { location } : {}, extra || {}) });
  const page = (title, opts = {}) => ({ status: opts.status || 200, headers: Object.assign({ 'content-type': 'text/html; charset=utf-8' }, opts.headers || {}), body: HTML(title, opts.body || '<p>Strona testowa łańcuchów przekierowań.</p>', opts.head || '') });
  const map = {
    '/chain/start': r(301, '/chain/b'),
    '/chain/b': r(302, '/chain/c'),
    '/chain/c': r(307, '/chain/d'),
    '/chain/d': r(308, '/chain/final'),
    '/chain/final': page('Cel łańcucha'),
    '/loop/a': r(301, '/loop/b'),
    '/loop/b': r(302, '/loop/a'),
    '/self': r(301, '/self'),
    '/mixed/start': S ? r(301, `https://${H}:${S}/mixed/secure`) : r(301, '/mixed/final'),
    '/mixed/final': page('Mieszany cel (http)'),
    '/meta/start': page('Meta refresh', { head: '<meta http-equiv="refresh" content="0; url=/meta/final">' }),
    '/meta/final': page('Cel meta refresh'),
    '/js/start': page('Przekierowanie JS', { body: "<p>Przekierowuję…</p><script>location.replace('/js/final')</script>" }),
    '/js/final': page('Cel JS'),
    '/refresh/start': page('Nagłówek Refresh', { headers: { refresh: '0; url=/refresh/final' } }),
    '/refresh/final': page('Cel Refresh'),
    '/see-other': r(303, '/chain/final'),
    '/noindex': r(301, '/noindex/final'),
    '/noindex/final': page('Noindex', { headers: { 'x-robots-tag': 'noindex' } }),
    '/gone': r(301, '/gone/final'),
    '/gone/final': page('Nie ma', { status: 404 }),
    '/cross': r(301, `http://localhost:${P}/chain/final`),
    '/nolocation': r(302, null),
  };
  for (let i = 1; i <= 12; i++) map[`/long/${i}`] = r(301, i === 12 ? '/chain/final' : `/long/${i + 1}`);
  const secure = { '/mixed/secure': r(302, `http://${H}:${P}/mixed/final`), '/chain/final': page('Cel łańcucha (https)') };
  return { map, secure };
}

/*
 * Oczekiwane hopy (kody) — 02-ROADMAP v0.6.0: „łańcuch 301 → 302 → 307 →
 * 308 → 200 odtworzony w 100%”.
 */
function chains(ports) {
  const b = `http://127.0.0.1:${ports.http}`;
  const s = ports.https ? `https://127.0.0.1:${ports.https}` : null;
  return {
    chain: { start: `${b}/chain/start`, codes: [301, 302, 307, 308, 200], urls: ['/chain/start', '/chain/b', '/chain/c', '/chain/d', '/chain/final'].map((p) => b + p) },
    mixed: s ? { start: `${b}/mixed/start`, codes: [301, 302, 200], urls: [`${b}/mixed/start`, `${s}/mixed/secure`, `${b}/mixed/final`] } : null,
    seeOther: { start: `${b}/see-other`, codes: [303, 200] },
    noindex: { start: `${b}/noindex`, codes: [301, 200] },
    gone: { start: `${b}/gone`, codes: [301, 404] },
    long: { start: `${b}/long/1`, redirects: 12 },
    loop: { start: `${b}/loop/a` },
    self: { start: `${b}/self` },
    meta: { start: `${b}/meta/start`, final: `${b}/meta/final` },
    js: { start: `${b}/js/start`, final: `${b}/js/final` },
    refresh: { start: `${b}/refresh/start`, final: `${b}/refresh/final` },
    cross: { start: `${b}/cross`, hidden: `http://localhost:${ports.http}/chain/final` },
    noLocation: { start: `${b}/nolocation` },
  };
}

function handler(table, log, scheme) {
  return (req, res) => {
    const url = req.url.split('?')[0];
    log.push({ scheme, method: req.method, url, host: req.headers.host, cookie: req.headers.cookie || '' });
    const spec = table()[url];
    if (!spec) {
      res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(HTML('404', '<p>Brak</p>'));
    }
    res.writeHead(spec.status, Object.assign({ 'cache-control': 'no-store' }, spec.headers));
    res.end(req.method === 'HEAD' ? undefined : spec.body || '');
  };
}

/*
 * startRedirectServer({https:true}) → Promise<{ ports:{http, https}, chains,
 *   log, close(), request(url, {method}) }>
 * request() = jeden hop przez prawdziwe HTTP(S) bez podążania za Location
 * (warstwa `network` dla tests/fakeBrowser.js).
 */
async function startRedirectServer(opts = {}) {
  const ports = { http: 0, https: 0 };
  const log = [];
  let table = null;
  const tableFor = (secure) => () => (secure ? table.secure : table.map);
  const srv = http.createServer(handler(tableFor(false), log, 'http'));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  ports.http = srv.address().port;
  let tls = null;
  let cert = null;
  if (opts.https !== false && (cert = makeCert())) {
    tls = https.createServer({ key: cert.key, cert: cert.cert }, handler(tableFor(true), log, 'https'));
    await new Promise((r) => tls.listen(0, '127.0.0.1', r));
    ports.https = tls.address().port;
  }
  table = routes(ports);
  // localhost → ten sam serwer HTTP (host „bez zgody” w testach).
  const request = (url, { method = 'GET' } = {}) =>
    new Promise((resolve, reject) => {
      const u = new URL(url);
      const lib = u.protocol === 'https:' ? https : http;
      const req = lib.request({ hostname: '127.0.0.1', port: u.port, path: u.pathname + u.search, method, headers: { host: u.host }, rejectUnauthorized: false }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const headers = {};
          for (const [k, v] of Object.entries(res.headers)) headers[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
          resolve({ status: res.statusCode, statusText: res.statusMessage || '', headers, body: Buffer.concat(chunks).toString('utf8') });
        });
      });
      req.on('error', reject);
      req.end();
    });
  const close = () => {
    srv.close();
    if (tls) tls.close();
    if (cert) fs.rmSync(cert.dir, { recursive: true, force: true });
  };
  return { ports, chains: chains(ports), log, close, request, https: !!tls };
}

module.exports = { startRedirectServer };
