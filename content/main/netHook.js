/*
 * Ion SEO — hook sieci w świecie MAIN (F-NET-01, 01 §6.6). Wstrzykiwany
 * WYŁĄCZNIE na czas obserwacji („Obserwuj na żywo”: executeScript world MAIN)
 * albo nagrywania („Przeładuj z nagrywaniem”: registerContentScripts,
 * document_start — spike S7, D-53). Nie ma dostępu do chrome.* i nie wysyła
 * żadnych własnych żądań: owija fetch / XMLHttpRequest / WebSocket /
 * EventSource strony i raportuje, co strona sama pobrała.
 *
 * Zasady (R3):
 *  - minimalne wrappery, bez podmiany Promise (fetch zwraca ORYGINALNĄ
 *    obietnicę), zachowane name/length/toString;
 *  - limity: ciało ≤ 2 MB, łącznie ≤ 20 MB, WS/SSE ≤ 200 wiadomości na
 *    połączenie, ≤ 64 KB każda (binarne: rozmiar + skrót);
 *  - wyłącznik: komenda „stop” przywraca oryginały (jeśli nikt ich w
 *    międzyczasie nie podmienił), a pozostawione wrappery przepuszczają ruch;
 *  - komunikacja z ISOLATED (content/mutationLog.js) zdarzeniami CustomEvent
 *    na `document` o nazwie z jednorazowym tokenem. Token ISOLATED zostawia w
 *    atrybucie data-ionseo-net na <html>; ten skrypt go czyta i usuwa. Strona
 *    może zdarzenia podsłuchać lub podrobić — ISOLATED waliduje kształt i
 *    rozmiar, a panel traktuje dane jako niezaufane (01 §6.6);
 *  - T2 (01 §6.7): handler zdarzenia load/readystatechange XHR i message
 *    WS/SSE jest otoczony synchronicznymi zdarzeniami „begin/end” — ISOLATED
 *    wywołuje wtedy MutationObserver.takeRecords() i wie, które mutacje
 *    wykonał handler żądania.
 *  - T3 (v1.4.0, eksperyment, D-144): dopiero po komendzie „t3on” (ustawienie
 *    netT3) owija setTimeout, queueMicrotask, requestAnimationFrame,
 *    scheduler.postTask i MessageChannel: wywołanie odroczone zaplanowane
 *    w handlerze T2 (albo w innym wywołaniu T3, głębokość ≤ 4, ≤ 3 s od
 *    handlera) dostaje id żądania i jest otoczone zdarzeniami „ab/ae”.
 *    Kontekst gubi się na Promise/await (bez podmiany Promise — R3).
 * Nagłówki żądań: wartości Authorization/Cookie/tokenów są redagowane już
 * tutaj; z ciał żądań zapisujemy tylko operationName i początek zapytania
 * GraphQL (bez zmiennych).
 */
(function () {
  'use strict';
  const W = window;
  const D = document;
  const KEY = Symbol.for('ionseo.netHook');
  if (W[KEY]) {
    W[KEY].rebind();
    return;
  }

  const ATTR = 'data-ionseo-net';
  const LIM = { body: 2 * 1024 * 1024, total: 20 * 1024 * 1024, msgs: 200, msg: 64 * 1024, buffer: 3000, query: 300 };
  const TEXTUAL = /json|text\/|javascript|ecmascript|x-component|graphql|xml|ndjson|event-stream/i;
  // v1.6.1 (WK-01): KOPIA wzorców z shared/seo/netRecords.js (świat MAIN nie ma importów) — tests/har.test.js pilnuje równości `.source`.
  const SENSITIVE = /^(?!sec-websocket-key$)(?:(?:authorization|proxy-authorization|cookie|set-cookie|x-forwarded-for|x-real-ip)$|.*(?:token|secret|session|passw|api[-_]?key|signature|auth|jwt|csrf|xsrf|nonce|credential|key$))/i;
  const SECRET_VALUE = /^\s*(?:(?:Bearer|Basic|Digest)\s+\S|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*)/;

  const EP = EventTarget.prototype;
  const nativeAdd = EP.addEventListener;
  const nativeRemove = EP.removeEventListener;
  const nativeDispatch = EP.dispatchEvent;
  const CE = W.CustomEvent;
  const getAttr = Element.prototype.getAttribute;
  const removeAttr = Element.prototype.removeAttribute;
  const fnToString = Function.prototype.toString;
  const stringify = JSON.stringify;
  const perf = W.performance;
  const now = () => perf.now();

  let token = null;
  let active = true;
  let seq = 0;
  let totalBody = 0;
  const buffer = [];
  const restorers = [];

  // ---------- kanał do ISOLATED ----------
  function send(obj) {
    const s = stringify(obj);
    if (!token) {
      if (buffer.length < LIM.buffer) buffer.push(s);
      return;
    }
    nativeDispatch.call(D, new CE('ionseo-net-' + token, { detail: s }));
  }

  function t2(phase, id) {
    if (!token) return;
    nativeDispatch.call(D, new CE('ionseo-t2-' + token, { detail: stringify({ p: phase, id }) }));
  }

  function onCtl(e) {
    if (e.detail === 'stop') stop();
    else if (e.detail === 't3on') installT3();
  }

  // ---------- T3: kontekst asynchroniczny (eksperyment) ----------
  const T3 = { depth: 4, ms: 3000 };
  let ctx = null; // { id, depth, t0 } — bieżące żądanie (handler T2 albo wywołanie T3)
  let t3on = false;
  function t3(phase, id) {
    if (!token) return;
    nativeDispatch.call(D, new CE('ionseo-t2-' + token, { detail: stringify({ p: phase, id }) }));
  }
  // Callback z kontekstem: uruchamia się z tym samym id żądania (głębokość +1).
  function bindCtx(cb) {
    if (!t3on || !active || !ctx || typeof cb !== 'function') return cb;
    if (ctx.depth >= T3.depth || now() - ctx.t0 > T3.ms) return cb;
    const c = { id: ctx.id, depth: ctx.depth + 1, t0: ctx.t0 };
    return function () {
      if (!active) return cb.apply(this, arguments);
      const prev = ctx;
      ctx = c;
      t3('ab', c.id);
      try {
        return cb.apply(this, arguments);
      } finally {
        t3('ae', c.id);
        ctx = prev;
      }
    };
  }
  function installT3() {
    if (t3on || !active) return;
    t3on = true;
    const apis = [];
    for (const name of ['setTimeout', 'queueMicrotask', 'requestAnimationFrame']) {
      const orig = W[name];
      if (typeof orig !== 'function') continue;
      replace(W, name, mask(function (cb) {
        if (ctx && typeof cb === 'function') {
          const args = Array.prototype.slice.call(arguments);
          args[0] = bindCtx(cb);
          return orig.apply(this, args);
        }
        return orig.apply(this, arguments);
      }, orig));
      apis.push(name);
    }
    const sch = W.scheduler;
    if (sch && typeof sch.postTask === 'function') {
      const orig = sch.postTask;
      replace(sch, 'postTask', mask(function (cb) {
        if (ctx && typeof cb === 'function') {
          const args = Array.prototype.slice.call(arguments);
          args[0] = bindCtx(cb);
          return orig.apply(this, args);
        }
        return orig.apply(this, arguments);
      }, orig));
      apis.push('scheduler.postTask');
    }
    // MessageChannel: para portów (z konstruktora) + kolejka kontekstów na port odbiorczy.
    const MC = W.MessageChannel;
    const MP = W.MessagePort;
    if (typeof MC === 'function' && MP && MP.prototype && typeof MP.prototype.postMessage === 'function') {
      const pair = new WeakMap();
      const pending = new WeakMap();
      const Wrapped = mask(function MessageChannel() {
        const ch = new MC();
        pair.set(ch.port1, ch.port2);
        pair.set(ch.port2, ch.port1);
        return ch;
      }, MC);
      Wrapped.prototype = MC.prototype;
      replace(W, 'MessageChannel', Wrapped);
      const origPost = MP.prototype.postMessage;
      replace(MP.prototype, 'postMessage', mask(function () {
        const to = pair.get(this);
        if (to && ctx && t3on && active && ctx.depth < T3.depth && now() - ctx.t0 <= T3.ms) {
          const q = pending.get(to) || [];
          if (q.length < 50) q.push({ id: ctx.id, depth: ctx.depth + 1, t0: ctx.t0 });
          pending.set(to, q);
        } else if (to) {
          const q = pending.get(to) || [];
          if (q.length < 50) q.push(null);
          pending.set(to, q);
        }
        // Port bez odbiorcy: kolejka pełna = kontekst nieznany (czyścimy, żeby nie przesunąć kolejności).
        if (to && pending.get(to).length >= 50) pending.set(to, []);
        return origPost.apply(this, arguments);
      }, origPost));
      // Handler „message” portu: kontekst z kolejki (kolejność dostarczenia = kolejność wysłania).
      // Kontekst przypisany do zdarzenia (WeakMap): kilka listenerów jednego portu = jedno pobranie z kolejki.
      const evCtx = new WeakMap();
      hookHandlers(MP.prototype, ['message'], (port, type, ev) => {
        if (ev && typeof ev === 'object' && evCtx.has(ev)) return evCtx.get(ev);
        const q = pending.get(port);
        const c = q && q.length ? q.shift() : null;
        if (ev && typeof ev === 'object') evCtx.set(ev, c);
        return c;
      }, 't3');
      apis.push('MessageChannel');
    }
    send({ e: 't3', t: now(), apis });
  }

  function setToken(v) {
    if (!/^[a-f0-9]{32}$/.test(String(v || ''))) return false;
    if (token) nativeRemove.call(D, 'ionseo-ctl-' + token, onCtl, true);
    token = v;
    nativeAdd.call(D, 'ionseo-ctl-' + token, onCtl, true);
    send({ e: 'ready', t: now(), hooks: hooks.slice() });
    while (buffer.length) nativeDispatch.call(D, new CE('ionseo-net-' + token, { detail: buffer.shift() }));
    return true;
  }

  function readToken() {
    const el = D.documentElement;
    const v = el ? getAttr.call(el, ATTR) : null;
    if (v) removeAttr.call(el, ATTR);
    return v ? setToken(v) : false;
  }

  // ---------- narzędzia ----------
  function mask(wrapper, orig) {
    try {
      Object.defineProperty(wrapper, 'name', { value: orig.name, configurable: true });
      Object.defineProperty(wrapper, 'length', { value: orig.length, configurable: true });
      Object.defineProperty(wrapper, 'toString', { value: function toString() { return fnToString.call(orig); }, configurable: true, writable: true });
    } catch {
      /* ignoruj */
    }
    return wrapper;
  }

  const newId = () => 'n' + (++seq).toString(36);

  function absUrl(u) {
    try {
      return new URL(String(u), D.baseURI).href;
    } catch {
      return String(u).slice(0, 2000);
    }
  }

  function redactHeaders(pairs) {
    const out = {};
    let n = 0;
    for (const [k, v] of pairs) {
      if (++n > 50) break;
      const name = String(k).toLowerCase().slice(0, 100);
      out[name] = SENSITIVE.test(name) || SECRET_VALUE.test(String(v)) ? '[redacted]' : String(v).slice(0, 300);
    }
    return out;
  }

  function headerPairs(h) {
    if (!h) return [];
    try {
      if (typeof h.forEach === 'function' && !Array.isArray(h)) {
        const list = [];
        h.forEach((v, k) => list.push([k, v]));
        return list;
      }
      if (Array.isArray(h)) return h.filter((p) => Array.isArray(p) && p.length >= 2);
      return Object.entries(h);
    } catch {
      return [];
    }
  }

  // GraphQL: tylko nazwa operacji i początek zapytania, nigdy zmienne.
  function graphql(url, body) {
    if (typeof body !== 'string' || body.length > LIM.body) return null;
    if (!/graphql/i.test(url) && !/"query"\s*:/.test(body)) return null;
    try {
      const j = JSON.parse(body);
      const one = Array.isArray(j) ? j[0] : j;
      if (!one || typeof one.query !== 'string') return null;
      const op = typeof one.operationName === 'string' ? one.operationName : (/^\s*(?:query|mutation|subscription)\s+(\w+)/.exec(one.query) || [])[1] || null;
      return { op: op ? op.slice(0, 100) : null, query: one.query.replace(/\s+/g, ' ').slice(0, LIM.query) };
    } catch {
      return null;
    }
  }

  function budget(n) {
    if (totalBody + n > LIM.total) return false;
    totalBody += n;
    return true;
  }

  // Ciało z klona odpowiedzi strumieniowo, do LIM.body.
  async function readCapped(res) {
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let out = '';
      let bytes = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > LIM.body) {
          out += dec.decode(value.subarray(0, Math.max(0, value.byteLength - (bytes - LIM.body))));
          try {
            await reader.cancel();
          } catch {
            /* zamknięty */
          }
          return { text: out, size: bytes, trunc: true };
        }
        out += dec.decode(value, { stream: true });
      }
      return { text: out + dec.decode(), size: bytes, trunc: false };
    }
    const text = await res.text();
    return { text: text.slice(0, LIM.body), size: text.length, trunc: text.length > LIM.body };
  }

  function bodyMsg(id, text, size, trunc) {
    if (!budget(Math.min(size, LIM.body))) return { e: 'body', id, t: now(), size, budget: true };
    return { e: 'body', id, t: now(), body: text, size, trunc: !!trunc };
  }

  // FNV-1a z pierwszych 64 KB wiadomości binarnej.
  function binHash(buf) {
    try {
      const a = new Uint8Array(buf, 0, Math.min(buf.byteLength, LIM.msg));
      let h = 0x811c9dc5;
      for (let i = 0; i < a.length; i++) h = Math.imul(h ^ a[i], 16777619) >>> 0;
      return h.toString(16);
    } catch {
      return null;
    }
  }

  const hooks = [];
  function replace(obj, name, wrapper) {
    const own = Object.prototype.hasOwnProperty.call(obj, name);
    const desc = Object.getOwnPropertyDescriptor(obj, name);
    obj[name] = wrapper;
    restorers.push(() => {
      if (obj[name] !== wrapper) return; // ktoś podmienił po nas — nie ruszamy
      if (own) Object.defineProperty(obj, name, desc);
      else delete obj[name];
    });
  }

  // T2: handler otoczony begin/end. `idOf(target)` → id żądania albo null.
  // T3 (mode 't3'): idOf zwraca kontekst {id, depth, t0} z kolejki portu MessageChannel.
  function wrapHandler(fn, type, idOf, mode) {
    const w = function (ev) {
      const got = active && token ? idOf(this, type, ev) : null;
      if (!got) return fn.apply(this, arguments);
      const c = mode === 't3' ? got : { id: got, depth: 0, t0: now() };
      const prev = ctx;
      ctx = c;
      if (mode === 't3') t3('ab', c.id);
      else t2('b', c.id);
      try {
        return fn.apply(this, arguments);
      } finally {
        if (mode === 't3') t3('ae', c.id);
        else t2('e', c.id);
        ctx = prev;
      }
    };
    return w;
  }

  // Właściwości on<type> (onload, onmessage…) i addEventListener na prototypie.
  // Mapa listener → wrapper przetrwa „stop” i ponowne wstrzyknięcie (żeby
  // removeEventListener strony nadal znajdował wrapper z poprzedniej sesji).
  const MAPS = Symbol.for('ionseo.netHook.listeners');
  function hookHandlers(proto, types, idOf, mode) {
    if (!Object.prototype.hasOwnProperty.call(proto, MAPS)) Object.defineProperty(proto, MAPS, { value: new WeakMap(), enumerable: false });
    const map = proto[MAPS];
    for (const type of types) {
      const name = 'on' + type;
      let owner = proto;
      while (owner && !Object.prototype.hasOwnProperty.call(owner, name)) owner = Object.getPrototypeOf(owner);
      const desc = owner && Object.getOwnPropertyDescriptor(owner, name);
      if (!desc || !desc.set || !desc.get) continue;
      const store = new WeakMap();
      const own = owner === proto;
      Object.defineProperty(proto, name, {
        configurable: true,
        enumerable: desc.enumerable,
        get() {
          return store.has(this) ? store.get(this) : desc.get.call(this);
        },
        set(fn) {
          if (typeof fn === 'function') {
            store.set(this, fn);
            desc.set.call(this, wrapHandler(fn, type, idOf, mode));
          } else {
            store.delete(this);
            desc.set.call(this, fn);
          }
        },
      });
      restorers.push(() => {
        if (own) Object.defineProperty(proto, name, desc);
        else delete proto[name];
      });
    }
    const set = new Set(types);
    const add = function addEventListener(type, fn, opts) {
      if (active && typeof fn === 'function' && set.has(type)) {
        let w = map.get(fn);
        if (!w) {
          w = wrapHandler(fn, type, idOf, mode);
          map.set(fn, w);
        }
        return nativeAdd.call(this, type, w, opts);
      }
      return nativeAdd.apply(this, arguments);
    };
    // removeEventListener zostaje także po „stop” (mapuje na wrapper).
    const remove = function removeEventListener(type, fn, opts) {
      const w = typeof fn === 'function' ? map.get(fn) : null;
      return nativeRemove.call(this, type, w || fn, opts);
    };
    replace(proto, 'addEventListener', mask(add, nativeAdd));
    proto.removeEventListener = mask(remove, nativeRemove);
  }

  // ---------- fetch ----------
  const origFetch = W.fetch;
  if (typeof origFetch === 'function') {
    const wrapped = mask(function (input, init) {
      if (!active) return origFetch.apply(this, arguments);
      const id = newId();
      let url = '';
      let method = 'GET';
      let headers = null;
      try {
        if (input && typeof input === 'object' && 'url' in input) {
          url = input.url;
          method = input.method || 'GET';
          headers = input.headers;
        } else url = String(input);
        if (init && init.method) method = String(init.method);
        if (init && init.headers) headers = init.headers;
        url = absUrl(url);
      } catch {
        url = '';
      }
      const req = { e: 'req', id, kind: 'fetch', method: method.toUpperCase().slice(0, 10), url, t: now(), headers: redactHeaders(headerPairs(headers)) };
      const gql = graphql(url, init && init.body);
      if (gql) req.gql = gql;
      send(req);
      const p = origFetch.apply(this, arguments);
      try {
        p.then(
          (res) => {
            try {
              const ct = (res.headers && res.headers.get('content-type')) || '';
              send({ e: 'res', id, t: now(), status: res.status, ct: ct.slice(0, 200), type: res.type || '', finalUrl: res.url || '', redirected: !!res.redirected });
              if (res.type === 'opaque' || res.status === 204 || !TEXTUAL.test(ct)) {
                send({ e: 'body', id, t: now(), none: res.type === 'opaque' ? 'opaque' : 'type' });
                return;
              }
              const clone = res.clone();
              readCapped(clone).then(
                (b) => send(bodyMsg(id, b.text, b.size, b.trunc)),
                () => send({ e: 'body', id, t: now(), none: 'read' })
              );
            } catch {
              send({ e: 'body', id, t: now(), none: 'read' });
            }
          },
          (err) => send({ e: 'err', id, t: now(), msg: String((err && err.name) || 'error').slice(0, 60) })
        );
      } catch {
        /* nie-obietnica — zostawiamy */
      }
      return p;
    }, origFetch);
    replace(W, 'fetch', wrapped);
    hooks.push('fetch');
  }

  // ---------- XMLHttpRequest ----------
  const XHR = W.XMLHttpRequest;
  const xmeta = new WeakMap();
  if (typeof XHR === 'function') {
    const XP = XHR.prototype;
    const origOpen = XP.open;
    const origSend = XP.send;
    const origSet = XP.setRequestHeader;
    replace(XP, 'open', mask(function (method, url) {
      if (active) {
        try {
          xmeta.set(this, { method: String(method).toUpperCase().slice(0, 10), url: absUrl(url), headers: [] });
        } catch {
          /* ignoruj */
        }
      }
      return origOpen.apply(this, arguments);
    }, origOpen));
    replace(XP, 'setRequestHeader', mask(function (name, value) {
      const m = xmeta.get(this);
      if (m && m.headers.length < 50) m.headers.push([name, value]);
      return origSet.apply(this, arguments);
    }, origSet));
    replace(XP, 'send', mask(function (body) {
      const m = xmeta.get(this);
      if (active && m && !m.id) {
        m.id = newId();
        const req = { e: 'req', id: m.id, kind: 'xhr', method: m.method, url: m.url, t: now(), headers: redactHeaders(m.headers) };
        const gql = graphql(m.url, body);
        if (gql) req.gql = gql;
        send(req);
        const id = m.id;
        nativeAdd.call(this, 'readystatechange', function () {
          if (this.readyState === 2) {
            let ct = '';
            try {
              ct = this.getResponseHeader('content-type') || '';
            } catch {
              /* ignoruj */
            }
            send({ e: 'res', id, t: now(), status: this.status, ct: ct.slice(0, 200), finalUrl: this.responseURL || '' });
          }
        });
        nativeAdd.call(this, 'loadend', function () {
          if (!this.status) {
            send({ e: 'err', id, t: now(), msg: 'network' });
            return;
          }
          const rt = this.responseType;
          let text = null;
          try {
            if (rt === '' || rt === 'text') text = this.responseText;
            else if (rt === 'json') text = this.response === null ? null : stringify(this.response);
          } catch {
            text = null;
          }
          if (typeof text !== 'string') send({ e: 'body', id, t: now(), none: 'type' });
          else send(bodyMsg(id, text.slice(0, LIM.body), text.length, text.length > LIM.body));
        });
      }
      return origSend.apply(this, arguments);
    }, origSend));
    hookHandlers(XP, ['load', 'loadend', 'readystatechange'], (xhr, type) => {
      const m = xmeta.get(xhr);
      if (!m || !m.id) return null;
      return type === 'readystatechange' && xhr.readyState !== 4 ? null : m.id;
    });
    hooks.push('xhr');
  }

  // ---------- WebSocket / EventSource ----------
  const sockIds = new WeakMap();
  function hookSocket(name, kind) {
    const Orig = W[name];
    if (typeof Orig !== 'function') return;
    const Wrapped = mask(function (url, second) {
      const sock = arguments.length > 1 ? new Orig(url, second) : new Orig(url);
      if (!active) return sock;
      const id = newId();
      sockIds.set(sock, id);
      send({ e: 'req', id, kind, method: kind === 'ws' ? 'WS' : 'GET', url: absUrl(sock.url || url), t: now(), headers: {} });
      let n = 0;
      nativeAdd.call(sock, 'open', () => send({ e: 'res', id, t: now(), status: kind === 'ws' ? 101 : 200, ct: kind === 'ws' ? 'websocket' : 'text/event-stream' }));
      nativeAdd.call(sock, 'message', (ev) => {
        if (!active) return;
        if (n >= LIM.msgs) {
          if (n++ === LIM.msgs) send({ e: 'msg', id, t: now(), capped: true });
          return;
        }
        n++;
        const d = ev.data;
        if (typeof d === 'string') {
          const piece = d.slice(0, LIM.msg);
          if (!budget(piece.length)) return send({ e: 'msg', id, t: now(), size: d.length, budget: true });
          send({ e: 'msg', id, t: now(), data: piece, size: d.length, trunc: d.length > LIM.msg });
        } else {
          const size = d && (d.byteLength || d.size || 0);
          send({ e: 'msg', id, t: now(), bin: true, size, hash: d && d.byteLength !== undefined ? binHash(d) : null });
        }
      });
      nativeAdd.call(sock, 'error', () => send({ e: 'err', id, t: now(), msg: 'error' }));
      nativeAdd.call(sock, 'close', () => send({ e: 'close', id, t: now() }));
      return sock;
    }, Orig);
    Wrapped.prototype = Orig.prototype;
    try {
      Object.setPrototypeOf(Wrapped, Orig); // stałe CONNECTING/OPEN/…
    } catch {
      /* ignoruj */
    }
    replace(W, name, Wrapped);
    hookHandlers(Orig.prototype, ['message'], (sock) => sockIds.get(sock) || null);
    hooks.push(kind);
  }
  hookSocket('WebSocket', 'ws');
  hookSocket('EventSource', 'sse');

  // ---------- soft navigation (history API) ----------
  const H = W.history;
  if (H) {
    for (const fname of ['pushState', 'replaceState']) {
      const orig = H[fname];
      if (typeof orig !== 'function') continue;
      replace(H, fname, mask(function () {
        const r = orig.apply(this, arguments);
        if (active) send({ e: 'nav', t: now(), how: fname, url: String(location.href).slice(0, 2000) });
        return r;
      }, orig));
    }
  }

  function stop() {
    if (!active) return;
    active = false;
    while (restorers.length) {
      try {
        restorers.pop()();
      } catch {
        /* ignoruj */
      }
    }
    send({ e: 'stopped', t: now() });
    try {
      delete W[KEY]; // kolejne „Obserwuj” zainstaluje hooki od nowa
    } catch {
      /* ignoruj */
    }
  }

  Object.defineProperty(W, KEY, {
    value: {
      rebind() {
        readToken();
      },
    },
    enumerable: false,
    configurable: true,
  });

  if (!readToken()) {
    // ISOLATED jeszcze nie zostawił tokenu (w spike'u S7 zawsze był pierwszy,
    // ale nie zakładamy kolejności): czekamy na „hello” i buforujemy zdarzenia.
    const onHello = (e) => {
      if ((typeof e.detail === 'string' && !D.documentElement ? setToken(e.detail) : readToken())) nativeRemove.call(D, 'ionseo-hello', onHello, true);
    };
    nativeAdd.call(D, 'ionseo-hello', onHello, true);
  }
})();
