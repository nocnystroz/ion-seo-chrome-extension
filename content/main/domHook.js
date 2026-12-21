/*
 * Ion SEO — hook DOM API w świecie MAIN (F-NET-06, 01 §6.7 „Atrybucja do
 * skryptu”). Tylko podczas obserwacji / nagrywania, jak netHook.js.
 *
 * Owija metody wstawiające węzły (appendChild, insertBefore, replaceChild,
 * append, prepend, before, after, replaceWith, replaceChildren,
 * insertAdjacentElement/HTML), setAttribute, settery innerHTML/outerHTML/
 * textContent oraz document.title i zapisuje `new Error().stack` WYŁĄCZNIE
 * dla elementów SEO: <title>, <meta>, <link rel=canonical|alternate>,
 * <script type=application/ld+json>, <h1>–<h6>, <a>. Ze stosu zostają
 * adresy skryptów strony (bez ramek rozszerzenia). Element dostaje zdarzenie
 * `ionseo-dom-<token>`, które czyta ISOLATED (content/mutationLog.js).
 * Element wstawiony najpierw do odłączonego drzewa (React buduje poddrzewo
 * poza dokumentem) czeka w kolejce do chwili podłączenia.
 *
 * attachShadow (także mode:'closed') → zdarzenie na hoście, żeby ISOLATED
 * mógł obserwować wnętrze (chrome.dom.openOrClosedShadowRoot).
 */
(function () {
  'use strict';
  const W = window;
  const D = document;
  const KEY = Symbol.for('ionseo.domHook');
  if (W[KEY]) {
    W[KEY].rebind();
    return;
  }

  const ATTR = 'data-ionseo-dom';
  const MAX_MARKS = 5000;
  const MAX_PENDING = 1000;
  const SEO_HTML = /<(h[1-6]|a|title|meta|link|script)[\s>/]/i;
  const SEO_SEL = 'title,meta,link[rel~="canonical"],link[rel~="alternate"],script[type="application/ld+json"],h1,h2,h3,h4,h5,h6,a[href]';
  const SEO_ATTRS = new Set(['href', 'content', 'rel', 'hreflang', 'name', 'property', 'type', 'src']);

  const EP = EventTarget.prototype;
  const nativeAdd = EP.addEventListener;
  const nativeRemove = EP.removeEventListener;
  const nativeDispatch = EP.dispatchEvent;
  const CE = W.CustomEvent;
  const getAttr = Element.prototype.getAttribute;
  const removeAttr = Element.prototype.removeAttribute;
  const qsa = Element.prototype.querySelectorAll;
  const fnToString = Function.prototype.toString;
  const stringify = JSON.stringify;
  const ErrorCtor = W.Error;

  let token = null;
  let active = true;
  let marks = 0;
  const pending = new Set();
  const pendingInfo = new WeakMap();
  const queuedHosts = [];
  const restorers = [];

  function isSeo(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.localName;
    if (tag === 'title' || tag === 'meta' || /^h[1-6]$/.test(tag)) return true;
    if (tag === 'a') return el.hasAttribute('href');
    if (tag === 'link') return /\b(canonical|alternate)\b/i.test(getAttr.call(el, 'rel') || '');
    if (tag === 'script') return String(getAttr.call(el, 'type') || '').trim().toLowerCase() === 'application/ld+json';
    return false;
  }

  // Adresy skryptów ze stosu (najpierw najgłębsza ramka strony). Stos
  // liczymy raz na synchroniczny przebieg (render listy wstawia setki <a> z
  // tego samego miejsca) — kolejne elementy w tym samym zadaniu go dziedziczą.
  const microtask = typeof W.queueMicrotask === 'function' ? W.queueMicrotask.bind(W) : (fn) => Promise.resolve().then(fn);
  let cachedScripts = null;
  function scripts() {
    if (cachedScripts) return cachedScripts;
    cachedScripts = computeScripts();
    microtask(() => {
      cachedScripts = null;
    });
    return cachedScripts;
  }

  function computeScripts() {
    let stack = '';
    try {
      stack = String(new ErrorCtor().stack || '');
    } catch {
      return [];
    }
    const out = [];
    for (const m of stack.matchAll(/((?:https?|file):\/\/[^\s()]+?)(?::\d+)+\)?(?:\s|$)/g)) {
      const u = m[1];
      if (!out.includes(u)) out.push(u.slice(0, 500));
      if (out.length >= 5) break;
    }
    return out;
  }

  function fire(el, info) {
    nativeDispatch.call(el, new CE('ionseo-dom-' + token, { detail: info, bubbles: true, composed: true }));
  }

  function mark(el, op) {
    if (!active || marks >= MAX_MARKS || pending.has(el)) return; // już czeka (np. textContent przed wstawieniem)
    marks++;
    const info = stringify({ s: scripts(), op });
    if (token && el.isConnected) fire(el, info);
    else if (pending.size < MAX_PENDING) {
      pending.add(el);
      pendingInfo.set(el, info);
    }
  }

  function flushPending() {
    if (!token || !pending.size) return;
    for (const el of [...pending]) {
      if (!el.isConnected) continue;
      pending.delete(el);
      fire(el, pendingInfo.get(el));
    }
  }

  // Kolejkę odłączonych przeglądamy tylko, gdy wstawiony węzeł jest już w
  // dokumencie (inaczej O(n²) przy budowie dużego poddrzewa poza dokumentem).
  function inspect(node, op) {
    if (!node) return;
    if (node.nodeType === 1 && node.localName === 'script' && node.src && token && marks < MAX_MARKS) {
      marks++;
      fire(node, stringify({ s: scripts(), op: 'script-insert' })); // JSONP / tag manager
    }
    if (node.nodeType === 1 && isSeo(node)) mark(node, op);
    if (pending.size && node.isConnected) flushPending();
  }

  function inspectHtml(target, html, op) {
    if (typeof html !== 'string' || !SEO_HTML.test(html)) return;
    const root = target && target.nodeType === 1 ? target : null;
    if (!root) return;
    const list = qsa.call(root, SEO_SEL);
    for (let i = 0; i < list.length && i < 200; i++) mark(list[i], op);
  }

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

  function replaceMethod(proto, name, after) {
    const orig = proto[name];
    if (typeof orig !== 'function') return;
    const wrapped = mask(function () {
      const r = orig.apply(this, arguments);
      if (active) {
        try {
          after(this, arguments, name);
        } catch {
          /* hook nigdy nie psuje strony */
        }
      }
      return r;
    }, orig);
    proto[name] = wrapped;
    restorers.push(() => {
      if (proto[name] === wrapped) proto[name] = orig;
    });
  }

  function replaceSetter(proto, name, after) {
    const desc = Object.getOwnPropertyDescriptor(proto, name);
    if (!desc || !desc.set) return;
    const set = function (v) {
      desc.set.call(this, v);
      if (active) {
        try {
          after(this, v, name);
        } catch {
          /* ignoruj */
        }
      }
    };
    Object.defineProperty(proto, name, Object.assign({}, desc, { set: mask(set, desc.set) }));
    restorers.push(() => Object.defineProperty(proto, name, desc));
  }

  const NP = Node.prototype;
  const EL = Element.prototype;
  // Argument(y) wstawiane → sprawdź węzły i kolejkę odłączonych.
  const insertedArgs = (self, args, op) => {
    for (const a of args) if (a && typeof a === 'object') inspect(a, op);
    if (!args.length && pending.size && self.isConnected) flushPending();
  };
  replaceMethod(NP, 'appendChild', (self, args, op) => inspect(args[0], op));
  replaceMethod(NP, 'insertBefore', (self, args, op) => inspect(args[0], op));
  replaceMethod(NP, 'replaceChild', (self, args, op) => inspect(args[0], op));
  for (const name of ['append', 'prepend', 'before', 'after', 'replaceWith', 'replaceChildren']) replaceMethod(EL, name, insertedArgs);
  replaceMethod(EL, 'insertAdjacentElement', (self, args, op) => inspect(args[1], op));
  replaceMethod(EL, 'insertAdjacentHTML', (self, args, op) => inspectHtml(self.parentElement || self, String(args[1] || ''), op));
  replaceMethod(EL, 'setAttribute', (self, args, op) => {
    if (SEO_ATTRS.has(String(args[0]).toLowerCase()) && isSeo(self)) mark(self, op);
  });
  replaceSetter(EL, 'innerHTML', (self, v, op) => {
    if (isSeo(self)) mark(self, op);
    inspectHtml(self, v, op);
  });
  replaceSetter(EL, 'outerHTML', (self, v, op) => inspectHtml(self.parentElement, v, op));
  replaceSetter(NP, 'textContent', (self, v, op) => {
    if (isSeo(self)) mark(self, op);
  });
  const DP = Object.getPrototypeOf(D);
  const titleOwner = Object.getOwnPropertyDescriptor(DP, 'title') ? DP : Document.prototype;
  replaceSetter(titleOwner, 'title', (self) => {
    const t = self.querySelector && self.querySelector('title');
    if (t) mark(t, 'document.title');
  });

  // attachShadow: host do ISOLATED (zamknięte rooty też).
  const origAttach = EL.attachShadow;
  if (typeof origAttach === 'function') {
    replaceMethod(EL, 'attachShadow', (self) => {
      if (token) nativeDispatch.call(self, new CE('ionseo-shadow-' + token, { bubbles: true, composed: true }));
      else if (queuedHosts.length < 500) queuedHosts.push(self);
    });
  }

  function onCtl(e) {
    if (e.detail === 'stop') stop();
  }

  function setToken(v) {
    if (!/^[a-f0-9]{32}$/.test(String(v || ''))) return false;
    if (token) nativeRemove.call(D, 'ionseo-ctl-' + token, onCtl, true);
    token = v;
    nativeAdd.call(D, 'ionseo-ctl-' + token, onCtl, true);
    while (queuedHosts.length) {
      const h = queuedHosts.shift();
      nativeDispatch.call(h, new CE('ionseo-shadow-' + token, { bubbles: true, composed: true }));
    }
    flushPending();
    return true;
  }

  function readToken() {
    const el = D.documentElement;
    const v = el ? getAttr.call(el, ATTR) : null;
    if (v) removeAttr.call(el, ATTR);
    return v ? setToken(v) : false;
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
    try {
      delete W[KEY];
    } catch {
      /* ignoruj */
    }
  }

  Object.defineProperty(W, KEY, { value: { rebind: readToken }, enumerable: false, configurable: true });

  if (!readToken()) {
    const onHello = (e) => {
      if ((typeof e.detail === 'string' && !D.documentElement ? setToken(e.detail) : readToken())) nativeRemove.call(D, 'ionseo-hello', onHello, true);
    };
    nativeAdd.call(D, 'ionseo-hello', onHello, true);
  }
  // Parser wstawia elementy bez naszych wrapperów — kolejka odłączonych może
  // czekać na DOMContentLoaded.
  nativeAdd.call(D, 'DOMContentLoaded', flushPending, true);
})();
