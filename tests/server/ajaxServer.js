/*
 * Ion SEO — lokalny serwer fixture'ów AJAX (v0.3.0) dla tests/ajax.test.js
 * (jsdom) i scripts/verify-chromium.js (Chromium). Bez zależności: moduł
 * `http` z Node i minimalny WebSocket (handshake RFC 6455 + ramki tekstowe
 * serwer → klient). Słucha tylko na 127.0.0.1.
 *
 *   /ajax/<nazwa>      → tests/fixtures/ajax/<nazwa>.html
 *   /api/…, /graphql, /rsc/…, /js/tag.js, /sse, /ws → dane fixture'ów (API)
 * `log` zbiera żądania (metoda, ścieżka, nagłówek cookie) do asercji.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FIX = path.join(__dirname, '..', 'fixtures', 'ajax');

const API = {
  '/api/promocje': { title: 'Promocje zimowe na sprzęt narciarski', items: [{ name: 'Narty zjazdowe Halny 170', url: '/narty/halny-170', price: 1899 }, { name: 'Gogle narciarskie Szron', url: '/gogle/szron', price: 249 }, { name: 'Kask narciarski Lawina', url: '/kaski/lawina', price: 399 }] },
  '/api/opinie': { heading: 'Opinie klientów o butach trekkingowych', reviews: [{ author: 'Anna z Krakowa', text: 'Buty świetnie trzymają kostkę na kamienistych szlakach.' }, { author: 'Piotr z Gdańska', text: 'Po trzech miesiącach podeszwa nadal wygląda jak nowa.' }] },
  '/api/kategoria/12': { name: 'Plecaki turystyczne', description: 'Plecaki o pojemności od 20 do 65 litrów na jednodniowe i wielodniowe wyprawy w góry.', products: [{ name: 'Plecak Turnia 35', slug: 'turnia-35' }, { name: 'Plecak Grań 50', slug: 'gran-50' }, { name: 'Plecak Przełęcz 65', slug: 'przelecz-65' }] },
  '/api/wspolne/a': { name: 'Latarka czołowa Świetlik 400', cta: 'Dodaj do koszyka', badge: 'Darmowa dostawa' },
  '/api/wspolne/b': { name: 'Kuchenka gazowa Płomyk Mini', cta: 'Dodaj do koszyka', badge: 'Darmowa dostawa' },
  '/api/prefetch-nieuzywane': { recommendations: [{ name: 'Kurtka puchowa Mróz', note: 'Polecamy na wyprawy zimowe powyżej 2000 metrów' }] },
  '/api/uzywane': { heading: 'Mapy turystyczne Tatr', text: 'Wodoodporne mapy w skali 1:25 000 z naniesionymi schroniskami i czasami przejść.' },
  '/api/strona/2': { items: ['Czekan alpinistyczny Grzbiet', 'Raki automatyczne Lodowiec', 'Uprząż wspinaczkowa Komin'] },
  '/api/hydracja': { title: 'Rowery górskie', stock: 'Dostępne od ręki: 14 modeli w rozmiarach S–XL z ramą aluminiową.' },
  '/api/cors-opinie': { heading: 'Opinie z serwisu partnerskiego', text: 'Średnia ocena 4,8 na podstawie 312 recenzji zweryfikowanych zakupów.' },
};
const JSONP = { miasto: 'Zakopane', prognoza: 'Prognoza pogody dla Zakopanego na weekend', dni: [{ dzien: 'Sobota', opis: 'Słonecznie, przymrozek rano do minus sześciu stopni' }, { dzien: 'Niedziela', opis: 'Zachmurzenie umiarkowane i opady śniegu po południu' }] };
const GRAPHQL = { data: { product: { __typename: 'Product', name: 'Namiot Szczyt 2-osobowy', description: 'Dwupowłokowy namiot z tropikiem o wodoodporności 5000 mm i wagą 2,1 kg.', price: 899, brand: 'Gorce Outdoor' } } };
const RSC = '0:["$","h1",null,{"children":"Jak dobrać śpiwór do temperatury"}]\n1:["$","p",null,{"children":"Komfort termiczny śpiwora podaje się w trzech wartościach: komfort, limit i ekstremum."}]\n';
const WS_MESSAGES = [
  { title: 'Otwarto nowy szlak na Babią Górę', body: 'Szlak z Krowiarek ma teraz drewniane kładki na podmokłych odcinkach.' },
  { title: 'Schronisko na Turbaczu po remoncie', body: 'Odnowiona jadalnia mieści sto dwadzieścia osób i ma nowe ogrzewanie.' },
  { title: 'Lawinowa dwójka w Tatrach Wysokich', body: 'Ratownicy zalecają unikanie żlebów po intensywnych opadach śniegu.' },
];
const SSE_MESSAGES = [{ title: 'Warunki na stokach: świeży puch na Kasprowym' }, { title: 'Wyciąg na Gubałówce kursuje do godziny dwudziestej' }];
const TAG_JS = "(function(){var s=document.createElement('script');s.type='application/ld+json';s.textContent=JSON.stringify({'@context':'https://schema.org','@type':'Organization','name':'Sklep Górski Halny','url':location.origin+'/'});document.head.appendChild(s);var a=document.createElement('a');a.href='/promocja-tag';a.textContent='Baner promocji z tagu';document.body.appendChild(a);window.__ionFixtureDone=true;})();";

const PERF_PAGE = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Perf SPA</title></head><body><div id="root"></div>
<script>
var root = document.getElementById('root'), left = 50;
for (var i = 0; i < 50; i++) (function (i) {
  fetch('/api/perf/' + i).then(function (r) { return r.json(); }).then(function (d) {
    var sec = document.createElement('section'); var h = document.createElement('h2'); h.textContent = 'Sekcja ' + d.id; sec.appendChild(h);
    var ul = document.createElement('ul'); d.items.forEach(function (t) { var li = document.createElement('li'); var a = document.createElement('a'); a.href = '/p/' + encodeURIComponent(t); a.textContent = t; li.appendChild(a); ul.appendChild(li); }); sec.appendChild(ul);
    root.appendChild(sec);
    if (--left === 0) { window.__ionDoneAt = performance.now(); window.__ionFixtureDone = true; }
  });
})(i);
</script></body></html>`;

function wsAccept(req, socket, messages) {
  const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  const frame = (text) => {
    const payload = Buffer.from(text, 'utf8');
    const head = payload.length < 126 ? Buffer.from([0x81, payload.length]) : Buffer.from([0x81, 126, payload.length >> 8, payload.length & 255]);
    return Buffer.concat([head, payload]);
  };
  socket.on('error', () => {});
  socket.on('data', () => {}); // ramki klienta ignorujemy
  messages.forEach((m, i) => setTimeout(() => socket.writable && socket.write(frame(JSON.stringify(m))), 30 * (i + 1)));
  // Ramka zamknięcia (0x88) i rozłączenie po ostatniej wiadomości.
  setTimeout(() => {
    if (socket.writable) socket.end(Buffer.from([0x88, 0x00]));
  }, 30 * (messages.length + 3));
}

function startAjaxServer({ host = '127.0.0.1' } = {}) {
  const log = [];
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    log.push({ method: req.method, path: u.pathname, search: u.search, cookie: req.headers.cookie || '', host: req.headers.host });
    const json = (obj, extra = {}) => {
      res.writeHead(200, Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, extra));
      res.end(JSON.stringify(obj));
    };
    if (u.pathname.startsWith('/ajax/')) {
      const name = u.pathname.slice(6);
      const file = path.join(FIX, `${name}.html`);
      if (/^[a-z-]+$/.test(name) && fs.existsSync(file)) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(fs.readFileSync(file));
      }
    }
    if (u.pathname === '/api/cors-opinie') {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'access-control-allow-origin': '*' });
        return res.end();
      }
      return json(API[u.pathname], { 'access-control-allow-origin': '*' });
    }
    if (API[u.pathname] && req.method === 'GET') return json(API[u.pathname]);
    // Narzut nagrywania (kryterium v0.3.0): SPA z 5000 węzłami i 50 żądaniami.
    if (u.pathname === '/ajax-perf') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(PERF_PAGE);
    }
    // ~40 ms opóźnienia na żądanie (jak sieć, nie localhost) — narzut liczony względem realnego czasu ładowania.
    if (u.pathname.startsWith('/api/perf/')) return void setTimeout(() => json({ id: u.pathname.slice(10), items: Array.from({ length: 50 }, (_, i) => `Pozycja ${u.pathname.slice(10)}-${i} katalogu sprzętu`) }), 40);
    if (u.pathname === '/api/pogoda') {
      const cb = /^[A-Za-z_$][\w$]*$/.test(u.searchParams.get('callback') || '') ? u.searchParams.get('callback') : 'cb';
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(`${cb}(${JSON.stringify(JSONP)});`);
    }
    if (u.pathname === '/graphql') {
      if (req.method === 'GET') return json({ errors: [{ message: 'Use POST' }] });
      let body = '';
      req.on('data', (c) => (body += c));
      return req.on('end', () => json(GRAPHQL));
    }
    if (u.pathname === '/rsc/artykul') {
      res.writeHead(200, { 'content-type': 'text/x-component; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(RSC);
    }
    if (u.pathname === '/js/tag.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(TAG_JS);
    }
    if (u.pathname === '/sse') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      SSE_MESSAGES.forEach((m, i) => setTimeout(() => res.write(`data: ${JSON.stringify(m)}\n\n`), 30 * (i + 1)));
      return setTimeout(() => res.end(), 30 * (SSE_MESSAGES.length + 2));
    }
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('404');
  });
  const sockets = new Set();
  server.on('upgrade', (req, socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    log.push({ method: 'WS', path: req.url, cookie: req.headers.cookie || '' });
    if (req.url.startsWith('/ws')) wsAccept(req, socket, WS_MESSAGES);
    else socket.destroy();
  });
  return new Promise((resolve) => server.listen(0, host, () => resolve({ server, port: server.address().port, log, close: () => new Promise((r) => {
    // Chromium trzyma połączenia keep-alive / WS — zamykamy je, żeby close() nie wisiał.
    const t = setTimeout(r, 2000);
    server.close(() => {
      clearTimeout(t);
      r();
    });
    if (server.closeAllConnections) server.closeAllConnections();
    for (const so of sockets) so.destroy();
  }) })));
}

module.exports = { startAjaxServer, API, JSONP, GRAPHQL, RSC, WS_MESSAGES, SSE_MESSAGES };
