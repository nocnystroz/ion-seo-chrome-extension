/*
 * Ion SEO — „fałszywa przeglądarka” do testów service workera i content
 * scriptów. Wzorzec: IonScrape tests/fakeBrowser.js, rozszerzony o
 * contextMenus (parentId, duplikaty), sidePanel, storage.session +
 * storage.onChanged, permissions.onAdded/onRemoved, grant activeTab,
 * scripting.registerContentScripts/unregisterContentScripts/
 * getRegisteredContentScripts, executeScript({world:'MAIN'}), tabs.reload,
 * downloads.download/onChanged (eksport). v0.6.0: opcjonalne uprawnienia API
 * (permissions.request/remove/contains z `permissions`), chrome.webRequest
 * dostępne TYLKO po przyznaniu 'webRequest' (jak w Chrome), zdarzenia
 * webRequest tylko dla hostów ze zgodą, action.setBadgeText/…/setTitle,
 * opcjonalna warstwa `network` (prawdziwe HTTP, jeden hop na wywołanie):
 * nawigacja karty (browser.navigate) i fetch z panelu same podążają za
 * Location, emitując onBeforeRequest/onBeforeRedirect/onCompleted/
 * onErrorOccurred jak Chrome (limit 20 → net::ERR_TOO_MANY_REDIRECTS).
 * Jak Chromium (sprawdzone, D-93): uprawnienie webRequest przyznane w trakcie
 * działania zaczyna dostarczać zdarzenia dopiero po browser.reloadExtension()
 * (przeładowanie wtyczki czyści też storage.session).
 * v1.1.0: chrome.cookies (słoik ciasteczek `cookieJar`, tylko hosty ze zgodą),
 * chrome.browsingData (zapis wywołań, czyszczenie localStorage kart originu)
 * i chrome.declarativeNetRequest (reguły sesyjne; reguła CSP script-src 'none'
 * dla karty = skrypty strony się nie wykonują) — każde API istnieje TYLKO po
 * przyznaniu opcjonalnego uprawnienia. `dnrHangUntilReload` naśladuje Chromium:
 * updateSessionRules po przyznaniu w trakcie działania nie kończy się do
 * browser.reloadExtension().
 *
 * Każda karta to osobny JSDOM; pliki content scriptu są wykonywane w jego
 * kontekście (window.eval), więc `document`, `IonSEO`, `chrome` rozwiązują się
 * do globalnych tej karty — jak w świecie ISOLATED content scriptu.
 * Uproszczenie: world:'MAIN' wykonuje się w tym samym oknie co ISOLATED.
 * Izolację światów (strona nie widzi IonSEO, wtyczka nie widzi globalnych
 * strony) sprawdza tests/ajax.test.js przez tests/worlds.js. Skrypty z
 * registerContentScripts wykonują się przy ładowaniu strony (document_start
 * = beforeParse), tylko na domenach ze zgodą.
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const TO_SW = new Set(['ionseo/rec-start', 'ionseo/rec-stop', 'ionseo/adv-hops', 'ionseo/adv-trace-begin', 'ionseo/adv-trace-end', 'ionseo/jsoff-set', 'ionseo/jsoff-reset', 'ionseo/har-status', 'ionseo/har-arm', 'ionseo/har-take', 'ionseo/badge-analysis', 'ionseo/badge-values']);
const OPTIONAL_APIS = ['webRequest', 'cookies', 'browsingData', 'declarativeNetRequestWithHostAccess'];
const WR_EVENTS = ['onBeforeRequest', 'onSendHeaders', 'onResponseStarted', 'onBeforeRedirect', 'onCompleted', 'onErrorOccurred']; // v1.2.0: + onSendHeaders, onResponseStarted (HAR)

function clone(v) {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

// Obszar storage z callbackami i Promise; `onSet` dostaje (changes) do
// emisji storage.onChanged.
// v1.6.1 (WK-12, część): opcjonalny limit bajtów jak w chrome.storage.session (opts.quota; bajty = długość klucza +
// JSON wartości) oraz chrome.runtime.lastError ustawiane na czas callbacku (opts.runtime) — `set` przekraczający limit
// NIE zapisuje wartości i kończy się „bez wyjątku”, jak w Chrome (dlatego błąd był niewidoczny w testach).
function makeStorageArea(data, onSet, log, name, opts = {}) {
  const bytesOf = (obj) => Object.entries(obj).reduce((n, [k, v]) => n + k.length + JSON.stringify(v === undefined ? null : v).length, 0);
  const pick = (keys) => {
    if (keys == null) return clone(data);
    const list = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
    const out = {};
    for (const k of list) if (k in data) out[k] = clone(data[k]);
    return out;
  };
  return {
    data,
    get: (keys, cb) => {
      const res = pick(keys);
      if (cb) cb(res);
      return Promise.resolve(res);
    },
    getBytesInUse: (keys, cb) => {
      const n = keys == null ? bytesOf(data) : bytesOf(pick(keys));
      if (cb) cb(n);
      return Promise.resolve(n);
    },
    QUOTA_BYTES: opts.quota || 10485760,
    // v1.6.3 (WK-12): limit zmieniany w trakcie testu (np. „pamięć się wypełniła” po starcie nagrania).
    setQuota: (n) => {
      opts.quota = n;
    },
    set: (obj, cb) => {
      if (opts.quota) {
        const next = Object.assign({}, data, obj);
        if (bytesOf(next) > opts.quota) {
          if (opts.runtime) opts.runtime.lastError = { message: `${name === 'session' ? 'Session' : 'Local'} storage quota bytes exceeded. Values were not stored.` };
          if (cb) cb();
          if (opts.runtime) opts.runtime.lastError = null;
          return Promise.resolve();
        }
      }
      const changes = {};
      for (const [k, v] of Object.entries(obj)) {
        changes[k] = { oldValue: clone(data[k]), newValue: clone(v) };
        data[k] = clone(v);
      }
      if (log) log.push([`storage.${name}.set`, Object.keys(obj)]);
      if (onSet) onSet(changes);
      if (cb) cb();
      return Promise.resolve();
    },
    remove: (keys, cb) => {
      const changes = {};
      for (const k of [].concat(keys)) {
        if (k in data) changes[k] = { oldValue: clone(data[k]) };
        delete data[k];
      }
      if (onSet && Object.keys(changes).length) onSet(changes);
      if (cb) cb();
      return Promise.resolve();
    },
  };
}

// Globalne API, których jsdom nie ma, a mają content script i panel w Chrome.
function addWebApis(w) {
  for (const [k, v] of Object.entries({ TextEncoder, TextDecoder, ReadableStream, DecompressionStream })) if (!w[k]) w[k] = v;
}

function createFakeBrowser({ pages = {}, granted = [], loadDelayMs = 3, hideUnapprovedUrls = false, grantedApis = [], network = null, cookies = [], dnrHangUntilReload = false, settle = { windowMs: 60, quietMs: 10, stepMs: 5 }, sessionQuota = 0, shortcuts = [] } = {}) {
  const tabs = new Map();
  const L = {
    updated: [],
    activated: [],
    removed: [],
    runtime: [],
    installed: [],
    startup: [],
    action: [],
    permAdded: [],
    permRemoved: [],
    storageChanged: [],
    command: [],
  };
  const runtimeMessages = [];
  const contentMessages = []; // chrome.runtime.sendMessage wysłane z content scriptów
  const eventLog = []; // kolejność ważnych wywołań (np. sidePanel.open przed storage.set)
  const menus = { items: new Map(), clickListeners: [], log: [], errors: [] };
  const sidePanel = { opens: [], behavior: null };
  const registered = new Map(); // registerContentScripts
  const grantedOrigins = new Set(granted);
  const apiPerms = new Set(grantedApis); // opcjonalne uprawnienia API (v0.6.0: webRequest)
  let wrActive = apiPerms.has('webRequest'); // webRequest obecne przy „załadowaniu wtyczki”
  const wr = Object.fromEntries(WR_EVENTS.map((n) => [n, []])); // {fn, filter, extra}
  const wrLog = []; // zdarzenia faktycznie dostarczone wtyczce
  const badges = new Map(); // tabId → {text, color, title}
  let nextRequestId = 1;
  const activeTabGrants = new Set();
  const stats = { injections: [], mainWorld: [], created: [], reloads: [], reloadOpts: [], permissionRequests: [], removedPerms: [], downloads: [], registeredRuns: [], registrations: [], browsingData: [], cspApplied: [] };
  // v1.1.0: słoik ciasteczek (chrome.cookies) i reguły sesyjne DNR.
  const cookieJar = new Map();
  const cookieKey = (c) => `${c.domain}|${c.path}|${c.name}|${c.partitionKey ? JSON.stringify(c.partitionKey) : ''}`;
  for (const c of cookies) cookieJar.set(cookieKey(c), Object.assign({ path: '/', hostOnly: true, secure: false, httpOnly: false, sameSite: 'unspecified', session: true, storeId: '0' }, c));
  const dnrRules = new Map();
  const dnrDynamic = new Map(); // v1.10.0: reguły dynamiczne (blokada kodów śledzących)
  let dnrActive = !dnrHangUntilReload || apiPerms.has('declarativeNetRequestWithHostAccess');
  const downloadListeners = [];
  const fetchLog = []; // {from: origin karty | 'panel', url, init}
  let nextTabId = 10;

  const runtime = { lastError: null };
  const emitStorage = (areaName) => (changes) => {
    for (const fn of [...L.storageChanged]) fn(changes, areaName);
  };
  const local = makeStorageArea({}, emitStorage('local'), eventLog, 'local');
  const session = makeStorageArea({}, emitStorage('session'), eventLog, 'session', { quota: sessionQuota, runtime });

  function originOf(url) {
    try {
      const u = new URL(url);
      return `${u.protocol}//${u.hostname}/*`;
    } catch {
      return null;
    }
  }

  function originAllowed(url) {
    return grantedOrigins.has(originOf(url));
  }

  function canAccess(tab) {
    return !!tab && (originAllowed(tab.url) || activeTabGrants.has(tab.id));
  }

  // Wzorzec filtra webRequest (tylko formy używane przez wtyczkę: scheme://*/*).
  function wrMatch(filter, details) {
    if (!filter) return true;
    if (filter.types && !filter.types.includes(details.type)) return false;
    if (filter.tabId !== undefined && filter.tabId !== details.tabId) return false;
    return (filter.urls || []).some((u) => {
      if (u === '<all_urls>') return true;
      const re = new RegExp('^' + u.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
      return re.test(details.url);
    });
  }

  // Chrome dostarcza zdarzenie tylko z uprawnieniem webRequest i dostępem do
  // hosta adresu (force = symulacja dostępu np. z grantu activeTab).
  function emitWr(name, details, force = false) {
    if (!apiPerms.has('webRequest') || !wrActive) return 0;
    if (!force && !originAllowed(details.url)) return 0;
    let n = 0;
    for (const l of [...wr[name]]) {
      if (!wrMatch(l.filter, details)) continue;
      const d = clone(details);
      if (!(l.extra || []).includes('responseHeaders')) delete d.responseHeaders;
      if (!(l.extra || []).includes('requestHeaders')) delete d.requestHeaders;
      wrLog.push([name, d.url, d.tabId]);
      l.fn(d);
      n++;
    }
    return n;
  }

  const webRequestApi = Object.fromEntries(
    WR_EVENTS.map((name) => [
      name,
      {
        addListener: (fn, filter, extra) => {
          if (!filter || !Array.isArray(filter.urls)) throw new Error('webRequest: filter.urls is required');
          wr[name].push({ fn, filter, extra });
        },
        removeListener: (fn) => {
          const i = wr[name].findIndex((l) => l.fn === fn);
          if (i >= 0) wr[name].splice(i, 1);
        },
        hasListener: (fn) => wr[name].some((l) => l.fn === fn),
      },
    ])
  );

  const toHeaderList = (h) => Object.entries(h || {}).map(([name, value]) => ({ name, value: String(value) }));

  /*
   * Żądanie przez `network` z podążaniem za Location i zdarzeniami
   * webRequest. from: {tabId, type, initiator, crossCheck(url)} — crossCheck
   * rzuca TypeError dla hopu, którego wywołujący nie może odczytać (CORS).
   * → {res, url, redirected, status, headers, body}
   */
  async function netRequest(url, init, from) {
    const requestId = String(nextRequestId++);
    const method = (init && init.method) || 'GET';
    let current = url;
    const base = { requestId, method, tabId: from.tabId, type: from.type, initiator: from.initiator, frameId: 0, parentFrameId: -1 };
    for (let hop = 0; hop <= 20; hop++) {
      emitWr('onBeforeRequest', Object.assign({}, base, { url: current, timeStamp: Date.now() }));
      if (hop === 20) {
        emitWr('onErrorOccurred', Object.assign({}, base, { url: current, error: 'net::ERR_TOO_MANY_REDIRECTS', timeStamp: Date.now() }));
        throw new TypeError('Failed to fetch');
      }
      if (from.crossCheck) from.crossCheck(current);
      let r;
      try {
        r = await network(current, { method });
      } catch (err) {
        emitWr('onErrorOccurred', Object.assign({}, base, { url: current, error: 'net::ERR_CONNECTION_REFUSED', timeStamp: Date.now() }));
        throw new TypeError('Failed to fetch');
      }
      const statusLine = `HTTP/1.1 ${r.status} ${r.statusText || ''}`.trim();
      const location = r.headers && r.headers.location;
      if (r.status >= 300 && r.status < 400 && location) {
        const next = new URL(location, current).href;
        emitWr('onBeforeRedirect', Object.assign({}, base, { url: current, statusCode: r.status, statusLine, redirectUrl: next, responseHeaders: toHeaderList(r.headers), ip: '127.0.0.1', fromCache: false, timeStamp: Date.now() }));
        current = next;
        continue;
      }
      emitWr('onCompleted', Object.assign({}, base, { url: current, statusCode: r.status, statusLine, responseHeaders: toHeaderList(r.headers), ip: '127.0.0.1', fromCache: false, timeStamp: Date.now() }));
      return { url: current, redirected: hop > 0, status: r.status, statusText: r.statusText || '', headers: r.headers || {}, body: r.body === undefined ? '' : r.body };
    }
    throw new TypeError('Failed to fetch');
  }

  function publicTab(tab) {
    const url = hideUnapprovedUrls && !canAccess(tab) ? undefined : tab.url;
    return { id: tab.id, windowId: 1, url, status: tab.status, active: tab.active };
  }

  function fireUpdated(tabId, info) {
    const tab = tabs.get(tabId);
    for (const fn of [...L.updated]) fn(tabId, info, tab ? publicTab(tab) : undefined);
  }

  const fetchHangs = []; // adresy, które „zawisły” (spec.hang)
  const pagesOverride = new Map(); // dokumenty z nawigacji przez `network`
  function resolvePage(url) {
    if (pagesOverride.has(url)) return { html: pagesOverride.get(url) };
    const page = typeof pages === 'function' ? pages(url) : pages[url];
    if (page === undefined) return { html: '<p>404</p>' };
    return typeof page === 'string' ? { html: page } : page;
  }

  /*
   * fetch() serwujący `pages`. Wpis strony: string (HTML) albo
   * {html | body, status, headers, redirect}. Brak wpisu → 404.
   * from = origin karty (content script: przekierowanie do innej domeny
   * kończy się błędem CORS) albo 'panel' (strona rozszerzenia: inna domena
   * tylko z przyznanym uprawnieniem hosta, inaczej błąd CORS — jak w Chrome).
   */
  // v1.4.0 (F-HTTP-07): reguła DNR modifyHeaders User-Agent dla żądań panelu (initiatorDomains = id wtyczki, requestDomains = host).
  function dnrUserAgent(from, url) {
    if (from !== 'panel') return null;
    let host;
    try {
      host = new URL(url).hostname;
    } catch {
      return null;
    }
    for (const r of dnrRules.values()) {
      const c = r.condition || {};
      const hdr = ((r.action && r.action.requestHeaders) || []).find((h) => /^user-agent$/i.test(h.header) && h.operation === 'set');
      if (!hdr || !(c.initiatorDomains || []).includes('test')) continue;
      if ((c.requestDomains || []).some((d) => host === d || host.endsWith('.' + d)) && originAllowed(url)) return hdr.value;
    }
    return null;
  }

  function makeFetch(from) {
    return async (url, init) => {
      const ua = dnrUserAgent(from, url);
      fetchLog.push({ from, url, init: clone(init), ua });
      if (network) {
        const panel = from === 'panel';
        const tab = panel ? null : [...tabs.values()].find((t) => t.url && new URL(t.url).origin === from);
        const out = await netRequest(url, init, {
          tabId: panel ? -1 : tab ? tab.id : -1,
          type: 'xmlhttprequest',
          initiator: panel ? 'chrome-extension://test' : from,
          crossCheck: (u) => {
            if (panel ? !grantedOrigins.has(originOf(u)) : new URL(u).origin !== from) throw new TypeError('Failed to fetch');
          },
        });
        const isHead = init && init.method === 'HEAD';
        const raw = isHead ? '' : out.body;
        const bytes = typeof raw === 'string' ? new TextEncoder().encode(raw) : new Uint8Array(raw);
        const headers = Object.assign({}, out.headers);
        return {
          ok: out.status < 300,
          status: out.status,
          statusText: out.statusText,
          url: out.url,
          redirected: out.redirected,
          type: 'basic',
          headers: { forEach: (fn) => Object.entries(headers).forEach(([k, v]) => fn(v, k)), get: (k) => headers[String(k).toLowerCase()] || null },
          body: null,
          arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
        };
      }
      let current = url;
      let redirected = false;
      for (let hop = 0; hop < 20; hop++) {
        const crossOrigin = from === 'panel' ? !grantedOrigins.has(originOf(current)) : new URL(current).origin !== from;
        if (crossOrigin) throw new TypeError('Failed to fetch');
        const page = typeof pages === 'function' ? pages(current, { ua }) : pages[current];
        const spec = page === undefined ? { status: 404, html: '<p>404</p>' } : typeof page === 'string' ? { html: page } : page;
        if (spec.redirect) {
          current = new URL(spec.redirect, current).href;
          redirected = true;
          continue;
        }
        // v0.4.0: HEAD bez ciała; `headStatus` symuluje serwer, który
        // odrzuca HEAD (405/403), a GET obsługuje normalnie.
        const isHead = init && init.method === 'HEAD';
        if (isHead && spec.headError) throw new TypeError('Failed to fetch');
        if (spec.fail) throw new TypeError('Failed to fetch'); // serwer niedostępny / brak sieci dla tego adresu
        // v1.6.1 (WK-02): serwer, który przyjmuje połączenie i nie odpowiada; żądanie kończy się dopiero po abort().
        if (spec.hang) {
          fetchHangs.push(current);
          await new Promise((resolve, reject) => {
            if (init && init.signal) init.signal.addEventListener('abort', () => reject(Object.assign(new Error('The user aborted a request.'), { name: 'AbortError' })), { once: true });
          });
        }
        const raw = isHead ? '' : spec.body !== undefined ? spec.body : spec.html || '';
        const bytes = typeof raw === 'string' ? new TextEncoder().encode(raw) : new Uint8Array(raw);
        const headers = Object.assign({ 'content-type': spec.body !== undefined ? 'text/plain' : 'text/html; charset=utf-8' }, spec.headers || {});
        const status = isHead && spec.headStatus ? spec.headStatus : spec.status || 200;
        return {
          ok: status < 300,
          status,
          statusText: '',
          url: current,
          redirected,
          type: 'basic',
          headers: { forEach: (fn) => Object.entries(headers).forEach(([k, v]) => fn(v, k)), get: (k) => headers[String(k).toLowerCase()] || null },
          body: null,
          arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
        };
      }
      throw new TypeError('Failed to fetch (too many redirects)');
    };
  }

  function contentChrome(tab) {
    return {
      runtime: {
        getManifest: () => ({ version: '0.1.0' }),
        // Content script → panel/SW: trafia do listenerów runtime.onMessage
        // z nadawcą {tab, frameId} (jak w Chrome).
        // Odpowiedź (sendResponse) wraca do callbacku jak w Chrome.
        sendMessage: (msg, cb) => {
          contentMessages.push({ tabId: tab.id, msg });
          setTimeout(() => {
            let answered = false;
            const respond = (res) => {
              if (answered) return;
              answered = true;
              if (cb) setTimeout(() => cb(res), 0);
            };
            let keep = false;
            for (const fn of [...L.runtime]) keep = fn(msg, { tab: publicTab(tab), frameId: 0, id: 'test', url: tab.url }, respond) === true || keep;
            if (!keep) respond(undefined);
          }, 0);
        },
        get lastError() {
          return null;
        },
        onMessage: { addListener: (fn) => tab.listeners.push(fn) },
      },
    };
  }

  function load(tab, url) {
    tab.listeners = [];
    if (tab.dom) {
      try {
        tab.dom.window.close();
      } catch {
        /* ignoruj */
      }
    }
    tab.dom = null;
    activeTabGrants.delete(tab.id); // nawigacja kasuje grant activeTab
    tab.url = url;
    tab.status = 'loading';
    fireUpdated(tab.id, { status: 'loading', url });
    setTimeout(() => {
      if (!tabs.has(tab.id)) return;
      const page = resolvePage(url);
      // page.scripts: skrypty strony wykonują się naprawdę (fixture'y SSR/CSR v0.2.0).
      // Skrypty z registerContentScripts (nagrywanie, S7): document_start =
      // beforeParse, tylko na domenach ze zgodą. jsdom nie ma jeszcze <html>
      // przed parsowaniem, więc MAIN rusza przed ISOLATED (oba przed stroną).
      const regs = [...registered.values()].filter((r) => (r.matches || []).some((m) => url.startsWith(m.replace(/\*$/, ''))) && originAllowed(url));
      // v1.1.0: reguła DNR z CSP script-src 'none' dla tej karty (host ze zgodą) → skrypty strony nie działają.
      const csp = [...dnrRules.values()].some((r) => r.condition && (r.condition.tabIds || []).includes(tab.id) && JSON.stringify(r.action).includes("script-src 'none'")) && originAllowed(url);
      if (csp) stats.cspApplied.push(url);
      const dom = new JSDOM(page.html, {
        url,
        runScripts: (page.scripts && !csp) || regs.length ? 'dangerously' : 'outside-only',
        pretendToBeVisual: true,
        beforeParse(w) {
          if (page.early) page.early(w);
          if (!regs.length) return;
          w.chrome = contentChrome(tab);
          addWebApis(w);
          w.console.log = () => {};
          const order = regs.filter((r) => r.world === 'MAIN').concat(regs.filter((r) => r.world !== 'MAIN'));
          for (const r of order) {
            stats.registeredRuns.push({ id: r.id, url, tabId: tab.id });
            for (const f of r.js) w.eval(fs.readFileSync(path.join(ROOT, f), 'utf8'));
          }
        },
      });
      tab.dom = dom;
      const w = dom.window;
      w.console.log = () => {};
      if (!w.CSS || !w.CSS.escape) w.CSS = { escape: (s) => String(s).replace(/([^\w-])/g, '\\$1') };
      if (page.setup) page.setup(w);
      tab.status = 'complete';
      fireUpdated(tab.id, { status: 'complete' });
    }, loadDelayMs);
  }

  function injectFiles(tab, files) {
    if (!tab.dom) throw new Error('Cannot access contents of the page');
    const w = tab.dom.window;
    if (!w.chrome) w.chrome = contentChrome(tab);
    addWebApis(w);
    if (!w.fetch) w.fetch = makeFetch(new URL(tab.url).origin);
    for (const file of files) w.eval(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    // WK-09: stabilizacja „młodej” strony (2,5 s + 0,4 s w produkcji) nie może zależeć od zegara ściennego testu.
    if (settle && w.IonSEO && w.IonSEO.PageScan && w.IonSEO.PageScan.SETTLE) Object.assign(w.IonSEO.PageScan.SETTLE, settle);
  }

  const api = {
    i18n: { getUILanguage: () => api.uiLanguage || 'pl' },
    runtime: {
      get lastError() {
        return runtime.lastError;
      },
      // v1.6.3 (WK-12): opcjonalny 3. argument = nadawca (jak sender w Chrome) — domyślnie strona rozszerzenia (panel).
      sendMessage: (msg, cb, senderOverride) => {
        runtimeMessages.push(msg);
        eventLog.push(['runtime.sendMessage', msg && msg.type]);
        // Panel → service worker (nagrywanie): dostarczamy do listenerów SW
        // z nadawcą „strona rozszerzenia” i zwracamy odpowiedź.
        if (msg && TO_SW.has(msg.type)) {
          setTimeout(() => {
            let answered = false;
            const respond = (res) => {
              if (answered) return;
              answered = true;
              if (cb) setTimeout(() => cb(res), 0);
            };
            let keep = false;
            // v1.8.0: wyjątek w listenerze SW (np. worker „posprzątany” przez test, a panel dalej wysyła wartości plakietki — od 1.8.0
            // domyślnie włączonej) nie wywraca procesu — jak w Chrome, gdzie błąd listenera zostaje w konsoli workera. Liczymy je.
            for (const fn of [...L.runtime]) {
              try {
                keep = fn(msg, Object.assign({ id: 'test', url: 'chrome-extension://test/popup/popup.html' }, senderOverride || {}), respond) === true || keep;
              } catch (e) {
                (stats.swListenerErrors = stats.swListenerErrors || []).push(String((e && e.message) || e));
              }
            }
            if (!keep) respond(undefined);
          }, 0);
          return;
        }
        if (cb) cb();
      },
      onMessage: { addListener: (fn) => L.runtime.push(fn) },
      onStartup: { addListener: (fn) => L.startup.push(fn) },
      onInstalled: { addListener: (fn) => L.installed.push(fn) },
      id: 'test',
      getURL: (p) => `chrome-extension://test/${p}`,
      reload: () => {
        stats.runtimeReloads = (stats.runtimeReloads || 0) + 1;
      },
      openOptionsPage: async () => {
        stats.optionsOpened = (stats.optionsOpened || 0) + 1;
      },
      getManifest: () => ({ version: '0.1.0' }),
    },
    // v1.0.1 (PG-05): skróty klawiszowe (manifest „commands”).
    commands: {
      onCommand: { addListener: (fn) => L.command.push(fn) },
      // v1.6.3 (WU-13): przypisane skróty (opcja createFakeBrowser({ shortcuts }))
      getAll: (cb) => {
        const list = shortcuts.map((c) => Object.assign({}, c));
        if (cb) cb(list);
        return Promise.resolve(list);
      },
    },
    action: {
      onClicked: { addListener: (fn) => L.action.push(fn) },
      // v0.6.0 (F-HTTP-06): badge per karta.
      setBadgeText: async ({ tabId, text }) => {
        badges.set(tabId, Object.assign({}, badges.get(tabId), { text }));
      },
      setBadgeBackgroundColor: async ({ tabId, color }) => {
        badges.set(tabId, Object.assign({}, badges.get(tabId), { color }));
      },
      setTitle: async ({ tabId, title }) => {
        badges.set(tabId, Object.assign({}, badges.get(tabId), { title }));
      },
    },
    tabs: {
      create: async ({ url, active }) => {
        const tab = { id: nextTabId++, url: 'about:blank', status: 'loading', active: !!active, listeners: [], dom: null };
        tabs.set(tab.id, tab);
        stats.created.push(url);
        load(tab, url);
        return publicTab(tab);
      },
      get: async (id) => {
        const tab = tabs.get(id);
        if (!tab) throw new Error(`No tab with id: ${id}`);
        return publicTab(tab);
      },
      query: async () => [...tabs.values()].filter((t) => t.active).map(publicTab),
      reload: async (id, opts) => {
        const tab = tabs.get(id);
        if (!tab) throw new Error(`No tab with id: ${id}`);
        stats.reloads.push(id);
        stats.reloadOpts.push(opts || {});
        load(tab, tab.url);
      },
      // v0.5.0 (F-DEV-05): powiększenie karty.
      setZoom: async (id, factor) => {
        const tab = tabs.get(id);
        if (!tab) throw new Error(`No tab with id: ${id}`);
        tab.zoom = factor;
      },
      getZoom: async (id) => {
        const tab = tabs.get(id);
        if (!tab) throw new Error(`No tab with id: ${id}`);
        return tab.zoom || 1;
      },
      remove: async (id) => {
        tabs.delete(id);
        for (const fn of [...L.removed]) fn(id, {});
      },
      sendMessage: (tabId, msg, opts, cb) => {
        if (typeof opts === 'function') {
          cb = opts;
          opts = {};
        }
        const tab = tabs.get(tabId);
        const fail = (text) => {
          runtime.lastError = { message: text };
          try {
            if (cb) cb(undefined);
          } finally {
            runtime.lastError = null;
          }
        };
        if (!tab || !tab.listeners.length || (opts && opts.frameId)) {
          setTimeout(() => fail('Could not establish connection. Receiving end does not exist.'), 0);
          return;
        }
        setTimeout(() => {
          let answered = false;
          const respond = (res) => {
            if (answered) return;
            answered = true;
            setTimeout(() => cb && cb(res), 0);
          };
          let keep = false;
          for (const fn of tab.listeners) keep = fn(msg, { id: 'test' }, respond) === true || keep;
          if (!keep && !answered) respond(undefined);
        }, 0);
      },
      onUpdated: {
        addListener: (fn) => L.updated.push(fn),
        removeListener: (fn) => {
          const i = L.updated.indexOf(fn);
          if (i >= 0) L.updated.splice(i, 1);
        },
      },
      onActivated: { addListener: (fn) => L.activated.push(fn) },
      onRemoved: { addListener: (fn) => L.removed.push(fn) },
    },
    scripting: {
      insertCSS: async ({ target }) => {
        const tab = tabs.get(target.tabId);
        if (!canAccess(tab)) throw new Error('Cannot access contents of the page');
      },
      executeScript: async ({ target, files, func, world, args }) => {
        const tab = tabs.get(target.tabId);
        if (!tab || !tab.dom) throw new Error('Cannot access contents of the page');
        if (!canAccess(tab)) throw new Error(`Cannot access contents of url "${tab.url}"`);
        if (world === 'MAIN') stats.mainWorld.push(tab.url);
        if (files) {
          stats.injections.push(tab.url);
          if (world === 'MAIN') {
            for (const file of files) tab.dom.window.eval(fs.readFileSync(path.join(ROOT, file), 'utf8'));
            return [{ frameId: 0, result: undefined }];
          }
          injectFiles(tab, files);
          return [{ frameId: 0, result: undefined }];
        }
        // v1.2.0: args jak w Chrome (serializowane do JSON).
        const result = tab.dom.window.eval(`(${func.toString()})(...${JSON.stringify(args || [])})`);
        return [{ frameId: 0, result }];
      },
      registerContentScripts: async (scripts) => {
        for (const s of scripts) {
          if (registered.has(s.id)) throw new Error(`Duplicate script ID '${s.id}'`);
          registered.set(s.id, clone(s));
          stats.registrations.push(clone(s));
        }
      },
      unregisterContentScripts: async (filter) => {
        const ids = filter && filter.ids ? filter.ids : [...registered.keys()];
        for (const id of ids) registered.delete(id);
      },
      getRegisteredContentScripts: async (filter) => {
        const all = [...registered.values()];
        return filter && filter.ids ? all.filter((s) => filter.ids.includes(s.id)) : all;
      },
    },
    permissions: {
      contains: ({ origins, permissions }, cb) => {
        const ok = (origins || []).every((o) => grantedOrigins.has(o)) && (permissions || []).every((x) => apiPerms.has(x));
        if (cb) cb(ok);
        return Promise.resolve(ok);
      },
      request: (p, cb) => {
        const origins = (p && p.origins) || [];
        const perms = (p && p.permissions) || [];
        stats.permissionRequests.push(origins);
        if (perms.length) (stats.apiRequests = stats.apiRequests || []).push(perms);
        // Jak w Chrome: tylko uprawnienia zadeklarowane jako opcjonalne.
        const OPTIONAL = OPTIONAL_APIS;
        if (perms.some((x) => !OPTIONAL.includes(x))) {
          runtime.lastError = { message: 'Only permissions specified in the manifest may be requested.' };
          try {
            if (cb) cb(false);
          } finally {
            runtime.lastError = null;
          }
          return Promise.resolve(false);
        }
        const added = origins.filter((o) => !grantedOrigins.has(o));
        const addedPerms = perms.filter((x) => !apiPerms.has(x));
        for (const o of origins) grantedOrigins.add(o);
        for (const x of perms) apiPerms.add(x);
        if (added.length || addedPerms.length) for (const fn of [...L.permAdded]) fn({ origins: added, permissions: addedPerms });
        if (cb) cb(true);
        return Promise.resolve(true);
      },
      remove: (p, cb) => {
        const origins = ((p && p.origins) || []).filter((o) => grantedOrigins.has(o));
        const perms = ((p && p.permissions) || []).filter((x) => apiPerms.has(x));
        for (const o of origins) grantedOrigins.delete(o);
        for (const x of perms) apiPerms.delete(x);
        // Chrome po odebraniu uprawnienia nie dostarcza już zdarzeń.
        if (perms.includes('webRequest')) for (const n of WR_EVENTS) wr[n].length = 0;
        // Jak Chromium: reguły DNR zostają po oddaniu uprawnienia (API znika).
        stats.removedPerms.push(origins);
        if (perms.length) (stats.removedApis = stats.removedApis || []).push(perms);
        if (origins.length || perms.length) for (const fn of [...L.permRemoved]) fn({ origins, permissions: perms });
        if (cb) cb(true);
        return Promise.resolve(true);
      },
      getAll: (cb) => {
        const res = { origins: [...grantedOrigins], permissions: [...apiPerms] };
        if (cb) cb(res);
        return Promise.resolve(res);
      },
      onAdded: { addListener: (fn) => L.permAdded.push(fn) },
      onRemoved: { addListener: (fn) => L.permRemoved.push(fn) },
    },
    storage: { local, session, onChanged: { addListener: (fn) => L.storageChanged.push(fn) } },
    downloads: {
      download: (opts, cb) => {
        stats.downloads.push(opts);
        const id = stats.downloads.length;
        if (cb) cb(id);
        // Zakończenie pobierania (jak w Chrome: onChanged ze state=complete).
        setTimeout(() => {
          for (const fn of [...downloadListeners]) fn({ id, state: { previous: 'in_progress', current: 'complete' } });
        }, 0);
        return Promise.resolve(id);
      },
      onChanged: {
        addListener: (fn) => downloadListeners.push(fn),
        removeListener: (fn) => {
          const i = downloadListeners.indexOf(fn);
          if (i >= 0) downloadListeners.splice(i, 1);
        },
      },
    },
    sidePanel: {
      setPanelBehavior: async (b) => {
        sidePanel.behavior = b;
      },
      open: async (opts) => {
        sidePanel.opens.push(opts);
        eventLog.push(['sidePanel.open', opts && opts.windowId]);
      },
    },
    contextMenus: {
      create: (props, cb) => {
        menus.log.push(['create', props.id]);
        if (menus.items.has(props.id)) {
          runtime.lastError = { message: `Cannot create item with duplicate id ${props.id}` };
          menus.errors.push(props.id);
        } else if (props.parentId && !menus.items.has(props.parentId)) {
          runtime.lastError = { message: `Cannot find menu item with id ${props.parentId}` };
          menus.errors.push(props.id);
        } else {
          menus.items.set(props.id, clone(props));
        }
        try {
          if (cb) cb();
        } finally {
          runtime.lastError = null;
        }
        return props.id;
      },
      update: (id, props, cb) => {
        const item = menus.items.get(id);
        if (!item) runtime.lastError = { message: `Cannot find menu item with id ${id}` };
        else Object.assign(item, clone(props));
        try {
          if (cb) cb();
        } finally {
          runtime.lastError = null;
        }
        return Promise.resolve();
      },
      removeAll: (cb) => {
        menus.log.push(['removeAll']);
        menus.items.clear();
        if (cb) cb();
        return Promise.resolve();
      },
      onClicked: { addListener: (fn) => menus.clickListeners.push(fn) },
    },
  };

  // chrome.webRequest istnieje tylko z przyznanym uprawnieniem (jak w Chrome).
  Object.defineProperty(api, 'webRequest', { enumerable: true, configurable: true, get: () => (apiPerms.has('webRequest') ? webRequestApi : undefined) });

  // ---------- v1.1.0: chrome.cookies ----------
  const hostOf = (u) => {
    try {
      return new URL(u).hostname;
    } catch {
      return '';
    }
  };
  const hostAllowed = (host) => grantedOrigins.has(`https://${host}/*`) || grantedOrigins.has(`http://${host}/*`) || [...activeTabGrants].some((id) => tabs.get(id) && hostOf(tabs.get(id).url) === host);
  const domainMatches = (cookieDomain, host) => {
    const d = cookieDomain.replace(/^\./, '');
    return host === d || host.endsWith('.' + d);
  };
  const visible = (c) => hostAllowed(c.domain.replace(/^\./, ''));
  const cookiesApi = {
    getAll: async (f = {}) => {
      let list = [...cookieJar.values()].filter(visible);
      if (f.partitionKey) list = list.filter((c) => c.partitionKey && c.partitionKey.topLevelSite === f.partitionKey.topLevelSite);
      else list = list.filter((c) => !c.partitionKey);
      if (f.domain) list = list.filter((c) => domainMatches(c.domain, f.domain.replace(/^\./, '')) || domainMatches(f.domain, c.domain.replace(/^\./, '')));
      if (f.url) {
        const u = new URL(f.url);
        list = list.filter((c) => (c.hostOnly ? c.domain === u.hostname : domainMatches(c.domain, u.hostname)) && u.pathname.startsWith(c.path) && (!c.secure || u.protocol === 'https:'));
      }
      if (f.name) list = list.filter((c) => c.name === f.name);
      return list.map(clone);
    },
    set: async (d) => {
      const u = new URL(d.url);
      if (!hostAllowed(u.hostname)) return null;
      if (d.sameSite === 'no_restriction' && !d.secure) return null;
      const c = { name: d.name || '', value: d.value || '', domain: d.domain ? (d.domain.startsWith('.') ? d.domain : '.' + d.domain) : u.hostname, hostOnly: !d.domain, path: d.path || '/', secure: !!d.secure, httpOnly: !!d.httpOnly, sameSite: d.sameSite || 'unspecified', session: typeof d.expirationDate !== 'number', storeId: d.storeId || '0' };
      if (typeof d.expirationDate === 'number') c.expirationDate = d.expirationDate;
      if (d.partitionKey) c.partitionKey = d.partitionKey;
      cookieJar.set(cookieKey(c), c);
      (stats.cookieSets = stats.cookieSets || []).push(c.name);
      return clone(c);
    },
    remove: async (d) => {
      const u = new URL(d.url);
      if (!hostAllowed(u.hostname)) return null;
      for (const [k, c] of cookieJar) {
        const pk = JSON.stringify(c.partitionKey || null) === JSON.stringify(d.partitionKey || null);
        if (c.name === d.name && pk && (c.hostOnly ? c.domain === u.hostname : domainMatches(c.domain, u.hostname)) && u.pathname.startsWith(c.path)) {
          cookieJar.delete(k);
          return { url: d.url, name: d.name };
        }
      }
      return null;
    },
  };
  Object.defineProperty(api, 'cookies', { enumerable: true, configurable: true, get: () => (apiPerms.has('cookies') ? cookiesApi : undefined) });

  // ---------- v1.1.0: chrome.browsingData ----------
  const browsingDataApi = {
    remove: async (options, types) => {
      stats.browsingData.push(clone({ options, types }));
      for (const t of tabs.values()) {
        if (!t.dom || !(options.origins || []).includes(new URL(t.url).origin)) continue;
        if (types.localStorage) t.dom.window.localStorage.clear();
      }
    },
  };
  Object.defineProperty(api, 'browsingData', { enumerable: true, configurable: true, get: () => (apiPerms.has('browsingData') ? browsingDataApi : undefined) });

  // ---------- v1.1.0: chrome.declarativeNetRequest (reguły sesyjne) ----------
  const dnrApi = {
    updateSessionRules: ({ addRules = [], removeRuleIds = [] } = {}) => {
      if (!dnrActive) return new Promise(() => {}); // Chromium: zawisa do przeładowania wtyczki
      for (const id of removeRuleIds) dnrRules.delete(id);
      for (const r of addRules) {
        if (dnrRules.has(r.id)) return Promise.reject(new Error(`Rule with id ${r.id} already exists`));
        dnrRules.set(r.id, clone(r));
      }
      return Promise.resolve();
    },
    getSessionRules: async () => [...dnrRules.values()].map(clone),
    updateDynamicRules: ({ addRules = [], removeRuleIds = [] } = {}) => {
      if (!dnrActive) return new Promise(() => {});
      for (const id of removeRuleIds) dnrDynamic.delete(id);
      for (const r of addRules) {
        if (dnrDynamic.has(r.id)) return Promise.reject(new Error(`Rule with id ${r.id} already exists`));
        dnrDynamic.set(r.id, clone(r));
      }
      return Promise.resolve();
    },
    getDynamicRules: async () => [...dnrDynamic.values()].map(clone),
  };
  Object.defineProperty(api, 'declarativeNetRequest', { enumerable: true, configurable: true, get: () => (apiPerms.has('declarativeNetRequestWithHostAccess') ? dnrApi : undefined) });

  /*
   * Nawigacja karty przez `network` (main_frame, podążanie za Location),
   * potem wczytanie dokumentu końcowego. Przekierowanie klienta (meta refresh
   * ≤ 1 s, literał location.replace/href w <script>) = kolejna nawigacja
   * zainicjowana przez stronę (initiator = origin dokumentu), jak w Chrome.
   */
  async function navigate(tabId, url, { initiator, clientHops = 5 } = {}) {
    const tab = tabs.get(tabId);
    if (!tab) throw new Error(`No tab with id: ${tabId}`);
    let out;
    try {
      out = await netRequest(url, { method: 'GET' }, { tabId, type: 'main_frame', initiator });
    } catch {
      out = { url, status: 0, body: '<p>error</p>', headers: {} };
    }
    const html = typeof out.body === 'string' ? out.body : Buffer.from(out.body).toString('utf8');
    pagesOverride.set(out.url, html);
    load(tab, out.url);
    await sleep(loadDelayMs + 5);
    if (clientHops <= 0) return out;
    const meta = /<meta[^>]+http-equiv=["']?refresh["']?[^>]+content=["']\s*(\d+)\s*;\s*url=([^"']+)["']/i.exec(html);
    const js = /location\.(?:replace|assign)\(\s*['"]([^'"]+)['"]\s*\)|location(?:\.href)?\s*=\s*['"]([^'"]+)['"]/.exec(html.replace(/<meta[\s\S]*?>/gi, ''));
    const refresh = out.headers && out.headers.refresh ? /url=([^;]+)$/i.exec(out.headers.refresh) : null;
    const next = (meta && Number(meta[1]) <= 1 && meta[2]) || (js && (js[1] || js[2])) || (refresh && refresh[1].trim());
    if (next) return navigate(tabId, new URL(next, out.url).href, { initiator: new URL(out.url).origin, clientHops: clientHops - 1 });
    return out;
  }

  // Wiadomości z panelu do service workera.
  function sendToBackground(msg) {
    return new Promise((resolve) => {
      let answered = false;
      for (const fn of L.runtime) {
        const keep = fn(msg, { id: 'panel' }, (res) => {
          answered = true;
          resolve(res);
        });
        if (keep === true) return;
      }
      if (!answered) resolve(undefined);
    });
  }

  return {
    api,
    tabs,
    stats,
    local,
    session,
    menus,
    sidePanel,
    registered,
    eventLog,
    runtimeMessages,
    contentMessages,
    fetchLog,
    fetchHangs,
    panelFetch: makeFetch('panel'),
    listeners: L,
    grant: (origin) => grantedOrigins.add(origin),
    // v0.6.0: webRequest / badge / nawigacja przez `network`
    webRequestListeners: wr,
    wrLog,
    badges,
    navigate,
    emitWebRequest: emitWr,
    grantApi: (name) => apiPerms.add(name),
    // Przeładowanie wtyczki (chrome.runtime.reload / restart przeglądarki):
    // storage.session czyszczone, webRequest aktywne, jeśli uprawnienie jest.
    // Nowy SW wczytuje wywołujący (loadServiceWorker).
    reloadExtension: () => {
      for (const k of Object.keys(session.data)) delete session.data[k];
      wrActive = apiPerms.has('webRequest');
      dnrRules.clear(); // reguły sesyjne znikają przy przeładowaniu wtyczki
      dnrActive = true;
    },
    cookieJar,
    dnrRules,
    hasApi: (name) => apiPerms.has(name),
    revoke: (origin) => api.permissions.remove({ origins: [origin] }),
    grantActiveTab: (tabId) => activeTabGrants.add(tabId),
    isGranted: (origin) => grantedOrigins.has(origin),
    fireInstalled: async () => {
      for (const fn of L.installed) await fn({ reason: 'install' });
    },
    fireStartup: async () => {
      for (const fn of L.startup) await fn();
    },
    clickAction: async (tab) => {
      for (const fn of L.action) await fn(tab);
    },
    activate: async (tabId) => {
      for (const t of tabs.values()) t.active = t.id === tabId;
      for (const fn of L.activated) await fn({ tabId, windowId: 1 });
    },
    fireCommand: async (name, tab) => {
      for (const fn of L.command) await fn(name, tab);
    },
    clickMenu: async (info, tab) => {
      for (const fn of menus.clickListeners) await fn(info, tab);
    },
    openTab: async (url) => {
      for (const t of tabs.values()) t.active = false;
      const tab = await api.tabs.create({ url, active: true });
      await new Promise((r) => setTimeout(r, loadDelayMs + 5));
      return tab.id;
    },
    tabWindow: (tabId) => (tabs.get(tabId) && tabs.get(tabId).dom ? tabs.get(tabId).dom.window : null),
    sendToBackground,
  };
}

// Ładuje PRAWDZIWY background/background.js (importScripts symulowane
// wczytaniem plików) na podanej fałszywej przeglądarce. Każde wywołanie =
// nowa instancja service workera (np. po „uśpieniu”).
function loadServiceWorker(browser) {
  const saved = { chrome: globalThis.chrome, self: globalThis.self, importScripts: globalThis.importScripts, IonSEO: globalThis.IonSEO };
  globalThis.chrome = browser.api;
  globalThis.self = globalThis;
  delete globalThis.IonSEO;
  globalThis.importScripts = (...paths) => {
    for (const rel of paths) {
      new Function(fs.readFileSync(path.resolve(path.join(ROOT, 'background'), rel), 'utf8'))();
    }
  };
  // Nowa instancja = świeże listenery (stare „umarły” razem z workerem).
  for (const key of Object.keys(browser.listeners)) browser.listeners[key].length = 0;
  browser.menus.clickListeners.length = 0;
  for (const key of Object.keys(browser.webRequestListeners || {})) browser.webRequestListeners[key].length = 0;
  new Function(fs.readFileSync(path.join(ROOT, 'background/background.js'), 'utf8'))();
  const IonSEO = globalThis.IonSEO;
  const cleanup = () => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }
  };
  return { IonSEO, cleanup };
}

// v1.6.1 (WK-09, D-209): domyślny limit 10 s (ścieżka sukcesu nie czeka — pętla kończy się przy pierwszym true);
// jawnie podany limit niższy niż 10 s jest podnoszony do 10 s, bo testy nie mogą zależeć od obciążenia maszyny.
// Każdy upłynięty limit trafia do `waitFor.timeouts` — runner zamienia go na porażkę, więc nie da się
// „zapomnieć” o sprawdzeniu wyniku (WK-09 pkt 5).
const WAIT_MIN_MS = 10000;
function waitFor(predicate, timeoutMs = WAIT_MIN_MS, stepMs = 10) {
  const limit = Math.max(timeoutMs, WAIT_MIN_MS);
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = async () => {
      let ok = false;
      try {
        ok = await predicate();
      } catch {
        ok = false;
      }
      if (ok) return resolve(true);
      if (Date.now() - started > limit) {
        waitFor.timeouts.push(String(predicate).replace(/\s+/g, ' ').slice(0, 140));
        return resolve(false);
      }
      setTimeout(tick, stepMs);
    };
    tick();
  });
}
waitFor.timeouts = [];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = { createFakeBrowser, loadServiceWorker, makeStorageArea, waitFor, sleep, addWebApis };
