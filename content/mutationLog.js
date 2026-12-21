/*
 * Ion SEO — rejestr mutacji i most do hooków MAIN (świat ISOLATED, 01 §6.5,
 * F-NET-01/02, F-SSR-05). Dwa tryby:
 *  - „record”: plik zarejestrowany dynamicznie (background/recorder.js,
 *    registerContentScripts, document_start) — startuje sam, zanim ruszą
 *    skrypty strony (spike S7, D-53), i pyta service worker, czy ta karta
 *    naprawdę jest nagrywana (rejestracja obejmuje wszystkie karty domeny);
 *  - „live”: wstrzyknięty z CONTENT_FILES, startuje na polecenie panelu
 *    (NET_HOOK_START) — widzi tylko to, co dzieje się od teraz.
 *
 * MutationObserver (childList, subtree, atrybuty SEO, characterData do 100k
 * węzłów) + WeakMap węzeł → {first, last, n, t2}. Rekordy MO nie mają czasu:
 * zapisujemy performance.now() z chwili dostarczenia batcha (ta sama oś co
 * w MAIN). MO widzi też wstawienia parsera — klasę elementu zawsze ustala
 * porównanie z surowym HTML, a stąd bierzemy tylko czas i kandydatów (T2).
 *
 * Dane z MAIN są NIEZAUFANE (strona może podrobić zdarzenia): walidacja
 * kształtu, typów i rozmiarów, limity łączne. Do MAIN wysyłamy wyłącznie
 * token (atrybut, zaraz usuwany przez MAIN) i komendę „stop”.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  if (IonSEO.NetRec) return; // rejestracja + późniejsze CONTENT_FILES

  const LIM = { records: 1000, body: 2 * 1024 * 1024, total: 20 * 1024 * 1024, msgs: 200, msg: 64 * 1024, nav: 50, url: 2000, charDataNodes: 100000, stableMs: 2000, maxMs: 30000 };
  const SEO_ATTRS = ['href', 'src', 'srcset', 'alt', 'content', 'rel', 'hreflang', 'data-src', 'name', 'property', 'type'];
  const KINDS = new Set(['fetch', 'xhr', 'ws', 'sse']);
  const MSG = () => IonSEO.MSG || {};

  const S = {
    mode: null, // 'record' | 'live' | null
    token: null,
    startedAt: 0,
    stoppedAt: 0,
    mainReady: false,
    mainHooks: [],
    mainStopped: false,
    records: new Map(),
    order: [],
    total: 0,
    dropped: 0,
    nav: [],
    info: new WeakMap(), // węzeł → {first, last, n, t2:Set}
    scriptInfo: new WeakMap(), // element → {s:[url], op, t, n}
    scriptsSeen: [], // dynamiczne <script src> {url, t, parser}
    shadowRoots: 0,
    mutations: 0,
    lastMutation: 0,
    t2: null, // bieżące żądanie T2
    t3: null, // v1.4.0: bieżące żądanie T3 (wywołanie odroczone, eksperyment D-144)
    t3Want: false,
    t3Apis: null,
    mo: null,
    charData: true,
    listeners: [],
  };

  const now = () => performance.now();
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

  function randomToken() {
    const a = new Uint8Array(16);
    crypto.getRandomValues(a);
    return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  // ---------- MutationObserver ----------
  function infoOf(node, create) {
    let i = S.info.get(node);
    if (!i && create) {
      i = { first: null, last: null, n: 0, t2: null, t3: null, attrs: null };
      S.info.set(node, i);
    }
    return i;
  }

  function touch(node, t, inserted, attr) {
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el) return;
    const i = infoOf(el, true);
    if (inserted && i.first === null) i.first = t;
    else {
      i.last = t;
      i.n++;
      if (attr) (i.attrs = i.attrs || new Set()).add(attr);
    }
    if (S.t2) (i.t2 = i.t2 || new Set()).add(S.t2);
    else if (S.t3) (i.t3 = i.t3 || new Set()).add(S.t3);
  }

  function process(records) {
    if (!records.length) return;
    const t = now();
    S.mutations += records.length;
    S.lastMutation = t;
    for (const r of records) {
      if (r.type === 'childList') {
        for (const n of r.addedNodes) {
          if (n.nodeType === 1) {
            touch(n, t, true);
            if (n.localName === 'script' && n.src) noteScript(n, t);
          } else if (n.nodeType === 3 && r.target.nodeType === 1) touch(r.target, t, false);
        }
        if (r.removedNodes.length && r.target.nodeType === 1 && r.target.isConnected) touch(r.target, t, false);
      } else if (r.type === 'attributes') touch(r.target, t, false, r.attributeName);
      else if (r.type === 'characterData') touch(r.target, t, false);
    }
    // Rozmiar DOM sprawdzamy co ~2000 mutacji (getElementsByTagName('*') przechodzi drzewo).
    if (S.charData && Math.floor(S.mutations / 2000) !== Math.floor((S.mutations - records.length) / 2000) && document.getElementsByTagName('*').length > LIM.charDataNodes) {
      // Bardzo duży DOM: bez characterData (01 §6.5).
      S.charData = false;
      process(S.mo.takeRecords());
      S.mo.disconnect();
      observe(document);
    }
  }

  function noteScript(el, t) {
    if (S.scriptsSeen.length >= 500 || S.scriptsSeen.some((x) => x.url === el.src)) return;
    S.scriptsSeen.push({ url: str(el.src, LIM.url), t, parser: document.readyState === 'loading' && !S.t2 });
  }

  function observe(root) {
    S.mo.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: SEO_ATTRS, characterData: S.charData });
  }

  // ---------- zdarzenia z MAIN ----------
  function listen(type, fn) {
    document.addEventListener(type, fn, true);
    S.listeners.push([type, fn]);
  }

  function rec(id) {
    return typeof id === 'string' && /^n[0-9a-z]{1,10}$/.test(id) ? S.records.get(id) || null : null;
  }

  function onNet(e) {
    let m;
    try {
      m = typeof e.detail === 'string' && e.detail.length <= LIM.body + 4096 ? JSON.parse(e.detail) : null;
    } catch {
      m = null;
    }
    if (!m || typeof m !== 'object') return;
    const t = num(m.t);
    switch (m.e) {
      case 'ready':
        S.mainReady = true;
        S.mainHooks = Array.isArray(m.hooks) ? m.hooks.filter((h) => typeof h === 'string').slice(0, 10) : [];
        if (S.t3Want) sendT3();
        return;
      case 't3':
        S.t3Apis = Array.isArray(m.apis) ? m.apis.filter((h) => typeof h === 'string').slice(0, 10) : [];
        return;
      case 'stopped':
        S.mainStopped = true;
        return;
      case 'nav':
        if (S.nav.length < LIM.nav) S.nav.push({ t, how: str(m.how, 20), url: str(m.url, LIM.url) });
        return;
      case 'req': {
        if (typeof m.id !== 'string' || !/^n[0-9a-z]{1,10}$/.test(m.id) || S.records.has(m.id) || !KINDS.has(m.kind)) return;
        if (S.records.size >= LIM.records) {
          S.dropped++;
          return;
        }
        const headers = {};
        if (m.headers && typeof m.headers === 'object') for (const [k, v] of Object.entries(m.headers).slice(0, 50)) headers[str(k, 100)] = str(v, 300);
        const r = { id: m.id, kind: m.kind, method: str(m.method, 10) || 'GET', url: str(m.url, LIM.url), start: t, headers, source: 'hook' };
        if (m.gql && typeof m.gql === 'object') r.gql = { op: str(m.gql.op, 100) || null, query: str(m.gql.query, 300) };
        S.records.set(r.id, r);
        S.order.push(r.id);
        return;
      }
      case 'res': {
        const r = rec(m.id);
        if (!r || r.headersAt) return;
        r.headersAt = t;
        r.status = num(m.status);
        r.contentType = str(m.ct, 200);
        if (m.finalUrl) r.finalUrl = str(m.finalUrl, LIM.url);
        if (m.type) r.type = str(m.type, 20);
        return;
      }
      case 'body': {
        const r = rec(m.id);
        if (!r || r.end) return;
        r.end = t;
        r.size = num(m.size);
        if (typeof m.body === 'string' && m.body.length <= LIM.body && S.total + m.body.length <= LIM.total) {
          r.body = m.body;
          r.bodyTruncated = !!m.trunc;
          S.total += m.body.length;
        } else r.noBody = str(m.none, 20) || (m.budget ? 'budget' : 'none');
        return;
      }
      case 'err': {
        const r = rec(m.id);
        if (!r) return;
        r.end = r.end || t;
        r.error = str(m.msg, 60) || 'error';
        return;
      }
      case 'close': {
        const r = rec(m.id);
        if (r) r.end = r.end || t;
        return;
      }
      case 'msg': {
        const r = rec(m.id);
        if (!r || (r.kind !== 'ws' && r.kind !== 'sse')) return;
        r.messages = r.messages || [];
        if (m.capped) {
          r.messagesCapped = true;
          return;
        }
        if (r.messages.length >= LIM.msgs) return;
        const msg = { t, size: num(m.size) };
        if (m.bin) {
          msg.bin = true;
          msg.hash = str(m.hash, 16) || null;
        } else if (typeof m.data === 'string' && m.data.length <= LIM.msg && S.total + m.data.length <= LIM.total) {
          msg.data = m.data;
          msg.trunc = !!m.trunc;
          S.total += m.data.length;
        }
        r.messages.push(msg);
        return;
      }
      default:
    }
  }

  // T2: handler XHR/WS/SSE otoczony begin/end — synchronicznie w dispatchEvent.
  function onT2(e) {
    let m;
    try {
      m = JSON.parse(String(e.detail || ''));
    } catch {
      return;
    }
    if (!m || !rec(m.id) || !S.mo) return;
    if (m.p === 'b') {
      process(S.mo.takeRecords()); // mutacje sprzed handlera
      S.t2 = m.id;
    } else if (m.p === 'e' && S.t2 === m.id) {
      process(S.mo.takeRecords()); // mutacje wykonane przez handler
      S.t2 = null;
    } else if (m.p === 'ab' && S.t3Want) {
      // T3: wywołanie odroczone z kontekstem żądania (podnosi tylko pewność T1).
      process(S.mo.takeRecords());
      S.t3 = m.id;
    } else if (m.p === 'ae' && S.t3 === m.id) {
      process(S.mo.takeRecords());
      S.t3 = null;
    }
  }

  // v1.4.0: komenda dla MAIN — owinięcie API odroczonych (tylko przy włączonym eksperymencie).
  function sendT3() {
    if (S.token) document.dispatchEvent(new CustomEvent('ionseo-ctl-' + S.token, { detail: 't3on' }));
  }
  function enableT3() {
    S.t3Want = true;
    if (S.mainReady) sendT3();
  }

  function onDom(e) {
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    const el = path[0] && path[0].nodeType === 1 ? path[0] : e.target;
    if (!el || el.nodeType !== 1) return;
    let m;
    try {
      m = JSON.parse(String(e.detail || ''));
    } catch {
      return;
    }
    if (!m || !Array.isArray(m.s)) return;
    if (m.op === 'script-insert' && el.localName === 'script') {
      // Skrypt wstawiony przez JS (JSONP, tag manager) — nie przez parser.
      const u = str(el.src, LIM.url);
      const known = S.scriptsSeen.find((x) => x.url === u);
      if (known) known.parser = false;
      else if (u && S.scriptsSeen.length < 500) S.scriptsSeen.push({ url: u, t: now(), parser: false, by: m.s.filter((x) => typeof x === 'string').slice(0, 3) });
      return;
    }
    const s = m.s.filter((u) => typeof u === 'string' && /^(https?|file):/.test(u)).slice(0, 5).map((u) => u.slice(0, 500));
    const cur = S.scriptInfo.get(el);
    if (cur) cur.n++;
    else S.scriptInfo.set(el, { s, op: str(m.op, 40), t: now(), n: 1 });
  }

  function onShadow(e) {
    const host = e.target;
    if (!host || host.nodeType !== 1 || !S.mo) return;
    let root = host.shadowRoot;
    if (!root && global.chrome && chrome.dom && typeof chrome.dom.openOrClosedShadowRoot === 'function') {
      try {
        root = chrome.dom.openOrClosedShadowRoot(host);
      } catch {
        root = null;
      }
    }
    if (!root) return;
    S.shadowRoots++;
    observe(root);
  }

  // ---------- start / stop ----------
  function start(mode, opts = {}) {
    if (S.mode && !S.stoppedAt) {
      if (opts.t3) enableT3();
      return status();
    }
    reset();
    S.mode = mode;
    S.startedAt = now();
    S.token = randomToken();
    listen('ionseo-net-' + S.token, onNet);
    listen('ionseo-t2-' + S.token, onT2);
    listen('ionseo-dom-' + S.token, onDom);
    listen('ionseo-shadow-' + S.token, onShadow);
    S.mo = new MutationObserver(process);
    observe(document);
    if (opts.t3) S.t3Want = true;
    // Token dla MAIN: atrybuty na <html> (MAIN je czyta i usuwa) + „hello”
    // dla skryptu MAIN, który ruszył wcześniej (kolejność nie jest gwarantowana).
    const el = document.documentElement;
    if (el) {
      el.setAttribute('data-ionseo-net', S.token);
      el.setAttribute('data-ionseo-dom', S.token);
      document.dispatchEvent(new CustomEvent('ionseo-hello'));
    } else {
      // Dokument bez <html> (tylko document_start, przed jakimkolwiek
      // skryptem strony): token w samym zdarzeniu.
      document.dispatchEvent(new CustomEvent('ionseo-hello', { detail: S.token }));
    }
    return status();
  }

  function reset() {
    for (const [type, fn] of S.listeners) document.removeEventListener(type, fn, true);
    if (S.mo) S.mo.disconnect();
    Object.assign(S, { mode: null, token: null, startedAt: 0, stoppedAt: 0, mainReady: false, mainHooks: [], mainStopped: false, records: new Map(), order: [], total: 0, dropped: 0, nav: [], info: new WeakMap(), scriptInfo: new WeakMap(), scriptsSeen: [], shadowRoots: 0, mutations: 0, lastMutation: 0, t2: null, t3: null, t3Want: false, t3Apis: null, mo: null, charData: true, listeners: [] });
  }

  // Zatrzymuje hooki MAIN i obserwację; dane zostają do pobrania przez panel.
  function stop() {
    if (!S.mode || S.stoppedAt) return status();
    if (S.mo) {
      process(S.mo.takeRecords());
      S.mo.disconnect();
    }
    if (S.token) document.dispatchEvent(new CustomEvent('ionseo-ctl-' + S.token, { detail: 'stop' }));
    // Atrybuty mogły zostać (MAIN nie wstrzyknięty — „bez hooków”).
    const el = document.documentElement;
    if (el) {
      el.removeAttribute('data-ionseo-net');
      el.removeAttribute('data-ionseo-dom');
    }
    S.stoppedAt = now();
    return status();
  }

  function discard() {
    stop();
    reset();
  }

  function pendingCount() {
    let n = 0;
    for (const id of S.order) {
      const r = S.records.get(id);
      if (r.kind !== 'ws' && r.kind !== 'sse' && !r.end) n++;
    }
    return n;
  }

  function status() {
    const t = now();
    const quietFor = t - Math.max(S.lastMutation, S.startedAt);
    return {
      mode: S.mode,
      running: !!S.mode && !S.stoppedAt,
      startedAt: S.startedAt,
      now: t,
      elapsed: S.mode ? t - S.startedAt : 0,
      mutations: S.mutations,
      quietFor,
      pending: S.mode ? pendingCount() : 0,
      stable: !!S.mode && document.readyState === 'complete' && quietFor >= LIM.stableMs && pendingCount() === 0,
      timedOut: !!S.mode && t - S.startedAt >= LIM.maxMs,
      requests: S.records.size,
      mainReady: S.mainReady,
      mainHooks: S.mainHooks,
      t3: S.t3Want ? S.t3Apis || [] : null,
      url: location.href,
    };
  }

  // Zasoby z Resource Timing (także sprzed wstrzyknięcia, etap 1 z 01 §6.5).
  function resources() {
    if (typeof performance.getEntriesByType !== 'function') return [];
    const self = location.href.replace(/#.*$/, '');
    return performance
      .getEntriesByType('resource')
      .slice(0, 2000)
      .filter((e) => !(e.name === self && e.initiatorType === 'fetch'))
      .map((e) => ({
        url: String(e.name).slice(0, LIM.url),
        initiator: String(e.initiatorType || ''),
        start: e.startTime,
        end: e.responseEnd || e.startTime + e.duration,
        headersAt: e.responseStart || null,
        size: typeof e.decodedBodySize === 'number' ? e.decodedBodySize : null,
        transfer: typeof e.transferSize === 'number' ? e.transferSize : null,
        status: typeof e.responseStatus === 'number' && e.responseStatus > 0 ? e.responseStatus : null,
        contentType: typeof e.contentType === 'string' ? e.contentType : '',
      }));
  }

  function snapshot(opts = {}) {
    const records = S.order.map((id) => {
      const r = Object.assign({}, S.records.get(id));
      if (opts.noBodies) {
        delete r.body;
        if (r.messages) r.messages = r.messages.map((m) => ({ t: m.t, size: m.size, bin: m.bin }));
      }
      return r;
    });
    return { ok: true, status: status(), records, dropped: S.dropped, nav: S.nav.slice(), scripts: S.scriptsSeen.slice(), shadowRoots: S.shadowRoots, resources: resources(), bodyBytes: S.total };
  }

  // Czas i kandydaci dla elementów z bieżącej analizy (id z pageScan).
  function elementInfo(ids) {
    const resolve = IonSEO.PageScan && IonSEO.PageScan.resolve;
    const out = {};
    if (!resolve) return out;
    for (const id of (Array.isArray(ids) ? ids : []).slice(0, 20000)) {
      const el = resolve(String(id));
      if (!el) continue;
      const own = S.info.get(el);
      let first = own && own.first !== null ? own.first : null;
      let via = first !== null ? 'self' : null;
      const t2 = new Set(own && own.t2 ? own.t2 : []);
      const t3 = new Set(own && own.t3 ? own.t3 : []);
      // Element wstawiony razem z poddrzewem: MO widzi tylko korzeń.
      for (let n = el.parentNode || (el.getRootNode && el.getRootNode().host); n && first === null; n = n.parentNode || (n.getRootNode && n.getRootNode().host) || null) {
        const i = n.nodeType === 1 ? S.info.get(n) : null;
        if (i && i.first !== null) {
          first = i.first;
          via = 'ancestor';
          if (i.t2) for (const x of i.t2) t2.add(x);
          if (i.t3) for (const x of i.t3) t3.add(x);
        }
      }
      let sc = S.scriptInfo.get(el);
      // Blok tekstu, którego treść wniósł wstawiony element SEO (np. <a> w <li>).
      if (!sc && el.querySelectorAll) {
        const kids = el.querySelectorAll('a,h1,h2,h3,h4,h5,h6');
        for (let k = 0; k < kids.length && k < 50 && !sc; k++) sc = S.scriptInfo.get(kids[k]) || null;
      }
      out[id] = {
        first,
        via,
        last: own ? own.last : null,
        changes: own ? own.n : 0,
        attrs: own && own.attrs ? [...own.attrs] : [],
        t2: [...t2].slice(0, 5),
        t3: [...t3].slice(0, 5),
        scripts: sc ? sc.s : [],
        scriptOp: sc ? sc.op : null,
      };
    }
    return out;
  }

  // Singletony z <head> (title, meta, canonical) — pageScan nie nadaje im id,
  // więc panel paruje je po (rodzaj, klucz, wartość).
  function headInfo() {
    const list = [];
    for (const el of document.querySelectorAll('title, meta[name], meta[property], link[rel~="canonical"]')) {
      if (list.length >= 300) break;
      const tag = el.localName;
      const kind = tag === 'title' ? 'title' : tag === 'link' ? 'canonical' : 'meta';
      const key = tag === 'title' ? 'title' : tag === 'link' ? 'canonical' : String(el.getAttribute('name') || el.getAttribute('property') || '').toLowerCase();
      const value = tag === 'title' ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : tag === 'link' ? el.href : String(el.getAttribute('content') || '');
      const own = S.info.get(el);
      let first = own && own.first !== null ? own.first : null;
      if (first === null && el.parentNode) {
        const p = S.info.get(el.parentNode);
        if (p && p.first !== null) first = p.first;
      }
      const sc = S.scriptInfo.get(el);
      list.push({ kind, key, value: value.slice(0, 2000), first, last: own ? own.last : null, t2: own && own.t2 ? [...own.t2].slice(0, 5) : [], t3: own && own.t3 ? [...own.t3].slice(0, 5) : [], scripts: sc ? sc.s : [], scriptOp: sc ? sc.op : null });
    }
    return list;
  }

  IonSEO.NetRec = { LIM, start, stop, discard, status, snapshot, elementInfo, headInfo, resources, state: S };

  // ---------- wiadomości z panelu ----------
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const M = MSG();
    if (!message || !message.type) return false;
    switch (message.type) {
      case M.NET_HOOK_START:
        sendResponse(Object.assign({ ok: true }, start('live', { t3: message.t3 === true })));
        return false;
      case M.NET_HOOK_STOP:
        sendResponse(Object.assign({ ok: true }, stop()));
        return false;
      case M.REC_STATUS:
        sendResponse(Object.assign({ ok: true }, status()));
        return false;
      case M.NET_EVENTS:
        sendResponse(snapshot({ noBodies: !!message.noBodies }));
        return false;
      case M.NET_ELEMENTS:
        sendResponse({ ok: true, items: elementInfo(message.ids), heads: headInfo() });
        return false;
      case M.NET_RESOURCES:
        sendResponse({ ok: true, resources: resources() });
        return false;
      case M.NET_DISCARD:
        discard();
        sendResponse({ ok: true });
        return false;
      default:
        return false;
    }
  });

  // ---------- tryb nagrywania (document_start) ----------
  // Wywoływane z content/recBoot.js, który jest WYŁĄCZNIE w rejestracji
  // recorder.js. Rejestracja obejmuje każdą kartę domeny, więc startujemy od
  // razu (żeby nie zgubić pierwszych żądań), a service worker potwierdza, że
  // to nagrywana karta. Inaczej — wszystko wyłączamy (także hooki MAIN).
  IonSEO.NetRec.boot = function boot() {
    if (window !== window.top || S.mode) return false;
    start('record');
    try {
      chrome.runtime.sendMessage({ type: MSG().REC_HELLO, url: location.href }, (res) => {
        void chrome.runtime.lastError;
        if (!res || !res.record) discard();
        else if (res.t3 === true) enableT3();
      });
    } catch {
      discard();
    }
    return true;
  };
})(typeof window !== 'undefined' ? window : self);
