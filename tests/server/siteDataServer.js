/*
 * Ion SEO — serwer testowy v1.1.0 (zasoby, cache, ciasteczka, „Wyłącz JS”)
 * dla scripts/verify-chromium.js (przebieg D). HTTPS z certyfikatem
 * samopodpisanym (`openssl`, jak tests/server/redirectServer.js) — ciasteczka
 * Secure i SameSite=None wymagają bezpiecznego kontekstu. NIE trafia do paczki.
 *
 *  /ck/            strona ustawiająca ciasteczka nagłówkiem (HttpOnly+Secure+
 *                  Strict, Lax z Max-Age, „_ga” na 463 dni bez SameSite) i
 *                  skryptem („_fbp” przed jakąkolwiek zgodą), baner zgód,
 *                  Service Worker, zasoby z różną polityką cache;
 *  /ck/style.css   max-age=60 + ETag (krótki cache);
 *  /ck/app.3f9a1c2b.js  rok + immutable (wskazany dwa razy);
 *  /ck/plain.js    ~12 KB bez kompresji, no-store;
 *  /ck/big.png     PNG 400×400 (szum, ~470 KB) wyświetlany 100×100;
 *  /ck/low.png     mały PNG daleko poniżej pierwszego ekranu bez lazy-load;
 *  /js/            strona ze skryptem inline i własnym CSP (test „bez JS”).
 * `log` zapisuje nagłówek Cookie każdego żądania dokumentu (czy przeglądarka
 * naprawdę wysyła przywrócone ciasteczko HttpOnly).
 * Ten sam serwis także po HTTP (`httpBase`): Chrome NIE używa HTTP cache dla
 * HTTPS z błędem certyfikatu (samopodpisany), więc pomiary cache idą po HTTP.
 */
const https = require('https');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const SECRET = 'S3CR3T-sesja-chromium';

function makeCert() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ion-seo-cert-'));
  const key = path.join(dir, 'key.pem');
  const cert = path.join(dir, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost'], { stdio: 'ignore' });
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert), dir };
}

// Minimalny PNG RGB (CRC32 z zlib).
function png(w, h, noise) {
  const crc = (buf) => zlib.crc32(buf) >>> 0;
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const rows = [];
  for (let y = 0; y < h; y++) rows.push(Buffer.concat([Buffer.from([0]), noise ? crypto.randomBytes(w * 3) : Buffer.alloc(w * 3, 200)]));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows), { level: 0 })), chunk('IEND', Buffer.alloc(0))]);
}

const BIG = png(400, 400, true);
const LOW = png(20, 20, false);
const PLAIN_JS = `/* ${'x'.repeat(12000)} */ window.__plain = 1;`;

const CK_PAGE = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Ciasteczka i zasoby</title>
<link rel="stylesheet" href="/ck/style.css">
<script src="/ck/app.3f9a1c2b.js"></script><script src="/ck/app.3f9a1c2b.js"></script><script src="/ck/plain.js"></script>
</head><body><main><h1>Sklep testowy</h1><p>Strona testowa v1.1.0: ciasteczka, cache, zasoby.</p>
<img id="big" src="/ck/big.png" alt="Duży obraz" width="100" height="100">
<div style="height:3000px"></div><img id="low" src="/ck/low.png" alt="Niżej"></main>
<div id="cookie-banner" class="cookie-banner" style="position:fixed;bottom:0;left:0;right:0;background:#ffd;padding:8px">Ta strona używa ciasteczek. <button>Akceptuj</button></div>
<script>
document.cookie = '_fbp=fb.1.123.456; max-age=7776000; path=/; samesite=lax; secure';
localStorage.setItem('koszyk', '3');
if (navigator.serviceWorker) navigator.serviceWorker.register('/ck/sw.js').then(() => navigator.serviceWorker.ready).then(() => caches.open('ion-test-v1')).then((c) => c.put('/ck/cached', new Response('x'))).then(() => { window.__swReady = true; });
</script></body></html>`;

const JS_PAGE = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>NOJS</title><script>document.title = 'JS';</script></head>
<body><main><h1>Strona z JS</h1><noscript><p id="ns">Treść dla przeglądarek bez JS</p></noscript><p id="out">serwer</p>
<iframe id="fr" src="/js/frame"></iframe></main><script src="/js/ext.js"></script></body></html>`;

function startSiteDataServer() {
  const cert = makeCert();
  const log = [];
  const handler = (req, res) => {
    const u = new URL(req.url, 'https://127.0.0.1');
    const send = (status, type, body, headers = {}) => {
      res.writeHead(status, Object.assign({ 'content-type': type }, headers));
      res.end(body);
    };
    if (u.pathname === '/ck/' || u.pathname === '/js/') log.push({ path: u.pathname, cookie: req.headers.cookie || '' });
    switch (u.pathname) {
      case '/ck/':
        return send(200, 'text/html; charset=utf-8', CK_PAGE, {
          'cache-control': 'no-cache',
          'set-cookie': [`sid=${SECRET}; Path=/; HttpOnly; Secure; SameSite=Strict`, 'pref=ciemny; Max-Age=86400; Path=/; SameSite=Lax', '_ga=GA1.2.111.222; Max-Age=40000000; Path=/'],
        });
      case '/ck/style.css':
        return send(200, 'text/css', 'h1{color:#123}', { 'cache-control': 'public, max-age=60', etag: '"s1"', 'timing-allow-origin': '*' });
      case '/ck/app.3f9a1c2b.js':
        return send(200, 'text/javascript', 'window.__app = (window.__app || 0) + 1;', { 'cache-control': 'public, max-age=31536000, immutable' });
      case '/ck/plain.js':
        return send(200, 'text/javascript', PLAIN_JS, { 'cache-control': 'no-store' });
      case '/ck/big.png':
        return send(200, 'image/png', BIG, { 'cache-control': 'public, max-age=86400', 'last-modified': 'Mon, 01 Dec 2026 00:00:00 GMT' });
      case '/ck/low.png':
        return send(200, 'image/png', LOW, { 'cache-control': 'public, max-age=86400' });
      case '/ck/sw.js':
        return send(200, 'text/javascript', "self.addEventListener('install', (e) => self.skipWaiting()); self.addEventListener('activate', (e) => e.waitUntil(clients.claim()));", { 'cache-control': 'no-cache' });
      case '/js/':
        return send(200, 'text/html; charset=utf-8', JS_PAGE, { 'cache-control': 'no-store', 'content-security-policy': "script-src 'self' 'unsafe-inline'" });
      case '/js/ext.js':
        return send(200, 'text/javascript', "document.getElementById('out').textContent = 'js-zewnetrzny';", { 'cache-control': 'no-store' });
      case '/js/frame':
        return send(200, 'text/html; charset=utf-8', "<!doctype html><title>F</title><script>document.title = 'FJS'</script>", { 'cache-control': 'no-store' });
      default:
        return send(404, 'text/plain', 'nie ma');
    }
  };
  const srv = https.createServer({ key: cert.key, cert: cert.cert }, handler);
  const plain = http.createServer(handler);
  const listen = (server) => new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)));
  return Promise.all([listen(srv), listen(plain)]).then(([port, httpPort]) => ({
    base: `https://127.0.0.1:${port}`,
    httpBase: `http://127.0.0.1:${httpPort}`,
    log,
    SECRET,
    close: () => Promise.all([new Promise((r) => srv.close(r)), new Promise((r) => plain.close(r))]).then(() => fs.rmSync(cert.dir, { recursive: true, force: true })),
  }));
}

module.exports = { startSiteDataServer, SECRET };
