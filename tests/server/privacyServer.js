/*
 * Ion SEO — serwer testowy v1.2.0 (HAR, cache przez webRequest, Prywatność /
 * RODO) dla scripts/verify-chromium.js (przebieg E). NIE trafia do paczki.
 *
 * HTTP na 127.0.0.1 (strona „sklepu”) + HTTPS z certyfikatem samopodpisanym
 * dla ATRAP trackerów: Chromium dostaje --host-resolver-rules, które kierują
 * prawdziwe nazwy (www.googletagmanager.com, www.google-analytics.com,
 * connect.facebook.net, mc.yandex.ru, fonts.googleapis.com,
 * consent.cookiebot.com) na 127.0.0.1 — lokalna baza wtyczki rozpoznaje je
 * jak w realnym świecie, a żaden bajt nie wychodzi poza maszynę.
 *
 *  /p/            baner Cookiebot, Consent Mode (default denied), __tcfapi,
 *                 gtag → piksel GA z gcs=G100 i e-mailem w adresie, Meta
 *                 Pixel w <noscript>, Yandex, Google Fonts, formularz z
 *                 domyślnie zaznaczoną zgodą, stopka z polityką i NIP;
 *  /p/polityka    polityka prywatności (sekcje do wykrycia);
 *  /p/cache       zasoby z różną polityką cache + fetch z Authorization i
 *                 tokenem w adresie (redakcja HAR);
 *  /g/            v1.3.0 (przebieg F): baner własny z nierównorzędnymi
 *                 przyciskami, zaznaczoną kategorią i „korzystając ze strony”;
 *                 decyzję podejmuje Playwright KLIKNIĘCIEM NA STRONIE (jak
 *                 użytkownik). Celowy błąd: po „Odrzuć” i tak piksel Meta + _fbp;
 *  /g/wall        nakładka na cały ekran bez „Odrzuć”, zablokowane przewijanie;
 *  `log`          każde żądanie (host, ścieżka) — czy wtyczka nic nie pobiera sama.
 */
const https = require('https');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SECRET = 'S3KRET-har-chromium';
const TRACKER_HOSTS = ['www.googletagmanager.com', 'www.google-analytics.com', 'connect.facebook.net', 'mc.yandex.ru', 'fonts.googleapis.com', 'consent.cookiebot.com'];

function makeCert() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ion-seo-cert-'));
  const key = path.join(dir, 'key.pem');
  const cert = path.join(dir, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=tracker.test'], { stdio: 'ignore' });
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert), dir };
}

const PAGE = (tp) => `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Sklep — prywatność</title>
<link rel="stylesheet" href="https://fonts.googleapis.com:${tp}/css2?family=Roboto">
<script>window.dataLayer = window.dataLayer || []; function gtag(){ dataLayer.push(arguments); }
gtag('consent', 'default', { ad_storage: 'denied', analytics_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
window.__tcfapi = function () {};</script>
<script id="Cookiebot" src="https://consent.cookiebot.com:${tp}/uc.js" data-cbid="test"></script>
<script async src="https://www.googletagmanager.com:${tp}/gtag/js?id=G-TEST"></script>
<script src="https://mc.yandex.ru:${tp}/metrika/tag.js"></script></head>
<body><main><h1>Sklep</h1>
<form id="news" action="/p/newsletter" method="post"><label for="e">E-mail</label><input id="e" type="email" name="email">
<label><input type="checkbox" name="zgoda" checked> Wyrażam zgodę na otrzymywanie informacji handlowych</label><button>Zapisz</button></form></main>
<div id="CybotCookiebotDialog" role="dialog" style="position:fixed;bottom:0;left:0;right:0;background:#fff;padding:16px;border-top:1px solid #ccc">
<p>Ta strona korzysta z plików cookie do analizy i reklam.</p><button>Odrzuć</button> <button>Dostosuj</button> <button>Zezwól na wszystkie</button></div>
<noscript><img height="1" width="1" src="https://www.facebook.com/tr?id=1&amp;ev=PageView&amp;noscript=1"></noscript>
<footer><a href="/p/polityka">Polityka prywatności</a> · <a href="/p/regulamin">Regulamin</a>
<p>Sklep sp. z o.o., NIP 123-456-78-90</p></footer></body></html>`;

const POLICY = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Polityka prywatności</title></head><body><main>
<h1>Polityka prywatności</h1><p>Ostatnia aktualizacja: 01.10.2026</p>
<p>Administratorem danych jest Sklep sp. z o.o. Cele przetwarzania: realizacja zamówień. Podstawa prawna: art. 6 ust. 1 lit. b RODO.
Odbiorcami danych są firmy kurierskie. Okres przechowywania: 5 lat. Przysługuje Ci prawo do dostępu do danych. Masz prawo wnieść skargę do Prezesa Urzędu Ochrony Danych Osobowych. Strona używa plików cookies.</p>
</main></body></html>`;

const CACHE_PAGE = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Cache i HAR</title>
<link rel="stylesheet" href="/p/a.css"><script src="/p/b.js"></script></head>
<body><main><h1 id="h">Cache</h1><img src="/p/c.png" width="2" height="1" alt="x"></main>
<script>fetch('/p/api?token=${SECRET}&q=buty', { headers: { Authorization: 'Bearer ${SECRET}' } }).then((r) => r.json()).then((j) => { document.getElementById('h').textContent = j.title; window.__done = true; });</script></body></html>`;

// v1.3.0 (F-GDPR-02/03/04): strona testu zgód. Decyzja = prawdziwe kliknięcie na stronie (Playwright).
const CONSENT_PAGE = (tp) => `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Sklep — test zgód</title>
<script>window.dataLayer = window.dataLayer || []; function gtag(){ dataLayer.push(arguments); }
gtag('consent', 'default', { ad_storage: 'denied', analytics_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });</script>
<script async src="https://www.googletagmanager.com:${tp}/gtag/js?id=G-TEST"></script></head>
<body style="margin:0;font:14px sans-serif"><main style="padding:20px"><h1>Sklep G</h1><p>Treść sklepu.</p></main>
<div id="cookie-banner" class="cookie-banner" role="dialog" aria-label="Zgoda na cookies" style="position:fixed;bottom:0;left:0;right:0;background:#ffffff;color:#222;padding:16px;border-top:1px solid #ccc">
<p>Korzystając ze strony, zgadzasz się na użycie plików cookies. <a href="/p/polityka">Polityka prywatności</a></p>
<label><input type="checkbox" checked disabled> Niezbędne</label> <label><input type="checkbox" id="c-stat" checked> Statystyka</label>
<button id="acc" style="background:#1557b0;color:#ffffff;border:0;padding:14px 40px;font-size:18px;border-radius:6px">Akceptuj wszystkie</button>
<a id="rej" href="#" style="color:#bbbbbb;font-size:12px">Odrzuć</a></div>
<footer style="padding:20px 20px 200px"><a href="#" id="reopen">Ustawienia cookies</a></footer>
<script>
function px(u) { const i = new Image(); i.src = u; i.width = 1; i.height = 1; document.body.appendChild(i); }
function decide(v) {
  document.cookie = 'CookieConsent=' + v + '; path=/';
  gtag('consent', 'update', v === 'all' ? { ad_storage: 'granted', analytics_storage: 'granted' } : { ad_storage: 'denied', analytics_storage: 'denied' });
  document.getElementById('cookie-banner').style.display = 'none';
  // Celowy błąd konfiguracji: piksel Meta i _fbp niezależnie od decyzji.
  px('https://connect.facebook.net:${tp}/tr?ev=PageView&t=' + Date.now());
  document.cookie = '_fbp=fb.1.' + Date.now() + '; path=/';
  if (v === 'all') { px('https://www.google-analytics.com:${tp}/g/collect?v=2&gcs=G111&t=' + Date.now()); document.cookie = '_ga=GA1.1.' + Date.now() + '; path=/'; }
}
document.getElementById('acc').addEventListener('click', () => decide('all'));
document.getElementById('rej').addEventListener('click', (e) => { e.preventDefault(); decide('necessary'); });
if (document.cookie.includes('CookieConsent=')) document.getElementById('cookie-banner').style.display = 'none';
</script></body></html>`;

const WALL_PAGE = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Cookie wall</title><style>html, body { overflow: hidden; margin: 0; }</style></head>
<body><main><h1>Treść za ścianą</h1></main>
<div id="cookie-wall" class="cookie-banner" role="dialog" style="position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.6)">
<div style="background:#fff;margin:20vh auto;width:420px;padding:20px"><p>Ta strona używa ciasteczek. Aby kontynuować, zaakceptuj.</p>
<button style="padding:10px 20px">Akceptuj</button> <button style="padding:10px 20px">Ustawienia</button></div></div></body></html>`;

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DwnwEIwAAAf+UH+bhm0O0AAAAASUVORK5CYII=', 'base64');

function startPrivacyServer() {
  const log = [];
  const { key, cert, dir } = makeCert();
  let trackerPort = 0;
  const site = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    log.push({ host: req.headers.host, path: u.pathname, auth: req.headers.authorization || '' });
    const send = (code, type, body, headers = {}) => {
      res.writeHead(code, Object.assign({ 'content-type': type }, headers));
      res.end(body);
    };
    if (u.pathname === '/p/') return send(200, 'text/html; charset=utf-8', PAGE(trackerPort), { 'cache-control': 'no-cache' });
    if (u.pathname === '/g/') return send(200, 'text/html; charset=utf-8', CONSENT_PAGE(trackerPort), { 'cache-control': 'no-store' });
    if (u.pathname === '/g/wall') return send(200, 'text/html; charset=utf-8', WALL_PAGE, { 'cache-control': 'no-store' });
    if (u.pathname === '/p/polityka') return send(200, 'text/html; charset=utf-8', POLICY);
    if (u.pathname === '/p/cache') return send(200, 'text/html; charset=utf-8', CACHE_PAGE, { 'cache-control': 'max-age=86400', 'referrer-policy': 'unsafe-url' });
    if (u.pathname === '/p/a.css') return send(200, 'text/css', 'h1{color:#333}', { 'cache-control': 'public, max-age=60', vary: 'User-Agent', etag: '"a1"' });
    if (u.pathname === '/p/b.js') return send(200, 'text/javascript', 'window.__b = 1;', { 'cache-control': 'no-store' });
    if (u.pathname === '/p/c.png') return send(200, 'image/png', PNG, { 'cache-control': 'public, max-age=31536000, immutable' });
    if (u.pathname === '/p/api') return send(200, 'application/json', JSON.stringify({ title: 'Buty z API', klient: 'jan@example.com' }));
    return send(404, 'text/plain', 'nie ma');
  });
  // Atrapy trackerów (HTTPS, dowolny host z --host-resolver-rules).
  const trackers = https.createServer({ key, cert }, (req, res) => {
    const u = new URL(req.url, 'https://x');
    log.push({ host: req.headers.host, path: u.pathname + u.search, auth: '' });
    const js = (body) => {
      res.writeHead(200, { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' });
      res.end(body);
    };
    if (u.pathname === '/gtag/js') return js(`new Image().src = 'https://www.google-analytics.com:${trackerPort}/g/collect?v=2&tid=G-TEST&gcs=G100&gcd=13l3l3l3l1&em=jan%40example.com';`);
    if (u.pathname === '/uc.js') return js('window.Cookiebot = { consent: {} };');
    if (u.pathname === '/metrika/tag.js') return js('window.ym = function () {};');
    if (u.pathname === '/css2') {
      res.writeHead(200, { 'content-type': 'text/css', 'access-control-allow-origin': '*' });
      return res.end('body{font-family:serif}');
    }
    res.writeHead(204, { 'access-control-allow-origin': '*' });
    res.end();
  });
  return Promise.all([new Promise((r) => site.listen(0, '127.0.0.1', r)), new Promise((r) => trackers.listen(0, '127.0.0.1', r))]).then(() => {
    trackerPort = trackers.address().port;
    return {
      base: `http://127.0.0.1:${site.address().port}`,
      trackerPort,
      hostRules: TRACKER_HOSTS.concat(['www.facebook.com']).map((h) => `MAP ${h} 127.0.0.1`).join(','),
      log,
      SECRET,
      close: () => {
        site.close();
        trackers.close();
        fs.rmSync(dir, { recursive: true, force: true });
      },
    };
  });
}

module.exports = { startPrivacyServer, SECRET, TRACKER_HOSTS };
