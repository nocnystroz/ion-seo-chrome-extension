/*
 * Ion SEO — odczyt zasobów, magazynów i Service Workerów strony (v1.1.0:
 * F-RES-01…05, F-CCH-02/05/06, F-CKI-01 tryb document.cookie, F-CKI-05).
 * Wstrzykiwany NA ŻĄDANIE (zakładki Zasoby / Cache / Ciasteczka), po
 * CONTENT_FILES — jak content/cwv.js. Świat ISOLATED: CSP strony nie
 * blokuje odczytu, a strona nie widzi tego kodu.
 *
 * Zero żądań sieciowych: Performance API, DOM, navigator.serviceWorker,
 * CacheStorage (tylko nazwy i liczba wpisów), Web Storage (tylko liczba
 * kluczy i rozmiar — wartości wyłącznie dla kopii „trybu czystego”, która
 * trafia do panelu i storage.session, nigdy do logów ani storage.local).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  if (IonSEO.ResScan) return;

  const MAX_RESOURCES = 1500;
  const MAX_URL = 2000;
  const MAX_ELEMENTS = 3000;
  const MAX_IMAGES = 1500;
  const MAX_CACHES = 50;
  const MAX_STORAGE_KEYS = 2000;
  const MAX_BACKUP_BYTES = 4 * 1024 * 1024;
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : 0);
  const idOf = (el) => (el && IonSEO.PageScan ? IonSEO.PageScan.ref(el) : null);
  const abs = (u) => {
    try {
      return new URL(u, document.baseURI).href.slice(0, MAX_URL);
    } catch {
      return '';
    }
  };

  function entries() {
    const list = typeof performance.getEntriesByType === 'function' ? performance.getEntriesByType('resource') : [];
    return list.slice(0, MAX_RESOURCES).map((e) => ({
      name: String(e.name || '').slice(0, MAX_URL),
      initiatorType: String(e.initiatorType || ''),
      transferSize: num(e.transferSize),
      encodedBodySize: num(e.encodedBodySize),
      decodedBodySize: num(e.decodedBodySize),
      startTime: num(e.startTime),
      duration: num(e.duration),
      domainLookupStart: num(e.domainLookupStart),
      domainLookupEnd: num(e.domainLookupEnd),
      connectStart: num(e.connectStart),
      connectEnd: num(e.connectEnd),
      requestStart: num(e.requestStart),
      responseStart: num(e.responseStart),
      responseEnd: num(e.responseEnd),
      renderBlockingStatus: typeof e.renderBlockingStatus === 'string' ? e.renderBlockingStatus : null,
      deliveryType: typeof e.deliveryType === 'string' ? e.deliveryType : null,
      responseStatus: typeof e.responseStatus === 'number' ? e.responseStatus : null,
      nextHopProtocol: typeof e.nextHopProtocol === 'string' ? e.nextHopProtocol.slice(0, 20) : '',
    }));
  }

  function nav() {
    const n = typeof performance.getEntriesByType === 'function' ? performance.getEntriesByType('navigation')[0] : null;
    if (!n) return null;
    return { name: location.href.slice(0, MAX_URL), initiatorType: 'navigation', transferSize: num(n.transferSize), encodedBodySize: num(n.encodedBodySize), decodedBodySize: num(n.decodedBodySize), duration: num(n.duration), requestStart: num(n.requestStart), responseStart: num(n.responseStart), responseEnd: num(n.responseEnd), domainLookupStart: num(n.domainLookupStart), domainLookupEnd: num(n.domainLookupEnd), connectStart: num(n.connectStart), connectEnd: num(n.connectEnd), loadEventEnd: num(n.loadEventEnd), domContentLoadedEventEnd: num(n.domContentLoadedEventEnd), deliveryType: typeof n.deliveryType === 'string' ? n.deliveryType : null, type: String(n.type || '') };
  }

  // FCP z osi czasu; LCP tylko przez PerformanceObserver z buffered (nie ma go w getEntriesByType).
  function paints() {
    const out = { fcp: null, lcp: null, lcpUrl: '', lcpEl: null };
    try {
      const p = performance.getEntriesByType('paint').find((x) => x.name === 'first-contentful-paint');
      if (p) out.fcp = num(p.startTime);
    } catch {
      /* brak */
    }
    return new Promise((resolve) => {
      let po = null;
      const done = () => {
        if (po) po.disconnect();
        resolve(out);
      };
      try {
        if (!global.PerformanceObserver || !(PerformanceObserver.supportedEntryTypes || []).includes('largest-contentful-paint')) return resolve(out);
        po = new PerformanceObserver((list) => {
          const e = list.getEntries().pop();
          if (!e) return;
          out.lcp = num(e.renderTime || e.loadTime || e.startTime);
          // Ścieżka do LCP w HAR: który zasób i jaki element (bez treści elementu, bez sieci).
          const el = e.element && e.element.nodeType === 1 ? e.element : null;
          out.lcpUrl = typeof e.url === 'string' && /^https?:/i.test(e.url) ? e.url.slice(0, MAX_URL) : '';
          out.lcpEl = el ? { tag: el.tagName.toLowerCase().slice(0, 20), loading: String(el.getAttribute('loading') || '').slice(0, 20).toLowerCase(), fetchPriority: String(el.getAttribute('fetchpriority') || '').slice(0, 20).toLowerCase(), size: num(e.size) } : null;
        });
        po.observe({ type: 'largest-contentful-paint', buffered: true });
        setTimeout(done, 60);
      } catch {
        done();
      }
    });
  }

  // Elementy z adresem zasobu (klik zasób ↔ element, duplikaty <script>/<link>).
  function elements() {
    const out = [];
    const push = (el, url, tag) => {
      if (!url || out.length >= MAX_ELEMENTS) return;
      const id = idOf(el);
      if (id) out.push({ id, url: abs(url), tag });
    };
    for (const el of document.querySelectorAll('script[src]')) push(el, el.getAttribute('src'), 'script');
    for (const el of document.querySelectorAll('link[href]')) if (/\b(stylesheet|preload|modulepreload|icon|prefetch)\b/i.test(el.rel || '')) push(el, el.getAttribute('href'), 'link');
    for (const el of document.querySelectorAll('img')) push(el, el.currentSrc || el.getAttribute('src'), 'img');
    for (const el of document.querySelectorAll('iframe[src], video[src], audio[src], source[src], embed[src], object[data]')) push(el, el.getAttribute('src') || el.getAttribute('data'), el.tagName.toLowerCase());
    for (const el of document.querySelectorAll('video[poster]')) push(el, el.getAttribute('poster'), 'video');
    return out;
  }

  function domInfo() {
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    const headScripts = [];
    const headStyles = [];
    for (const s of document.head ? document.head.querySelectorAll('script[src]') : []) {
      const type = (s.getAttribute('type') || '').toLowerCase();
      if (type && !/^(text|application)\/(javascript|ecmascript)$|^module$/.test(type)) continue;
      headScripts.push({ id: idOf(s), src: abs(s.getAttribute('src')), async: s.async, defer: s.defer, module: type === 'module' });
    }
    for (const l of document.head ? document.head.querySelectorAll('link[rel~="stylesheet" i][href]') : []) headStyles.push({ id: idOf(l), href: abs(l.getAttribute('href')), media: l.getAttribute('media') || '', disabled: !!l.disabled });
    const images = [];
    const scrollY = window.scrollY || 0;
    for (const img of document.querySelectorAll('img')) {
      if (images.length >= MAX_IMAGES) break;
      const r = img.getBoundingClientRect();
      const cs = getComputedStyle(img);
      const src = img.currentSrc || img.getAttribute('src') || '';
      images.push({
        id: idOf(img),
        src: src ? abs(src) : '',
        naturalWidth: img.naturalWidth || 0,
        naturalHeight: img.naturalHeight || 0,
        width: Math.round(r.width),
        height: Math.round(r.height),
        top: Math.round(r.top + scrollY),
        loading: (img.getAttribute('loading') || '').toLowerCase(),
        hasWidthAttr: img.hasAttribute('width'),
        hasHeightAttr: img.hasAttribute('height'),
        cssSized: cs.aspectRatio && cs.aspectRatio !== 'auto',
        visible: cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0,
        svg: /\.svg(\?|#|$)/i.test(src) || /^data:image\/svg/i.test(src),
      });
    }
    const iframes = [];
    for (const f of document.querySelectorAll('iframe[src]')) {
      const r = f.getBoundingClientRect();
      iframes.push({ id: idOf(f), src: abs(f.getAttribute('src')), top: Math.round(r.top + scrollY), loading: (f.getAttribute('loading') || '').toLowerCase() });
      if (iframes.length >= 200) break;
    }
    return { headScripts, headStyles, images, iframes, viewportHeight: vh, dpr: window.devicePixelRatio || 1 };
  }

  async function scan() {
    // v1.2.0: timeOrigin (epoka, ms) — wspólna oś czasu z nagraniem HAR (F-HAR-01).
    const timeOrigin = typeof performance.timeOrigin === 'number' && performance.timeOrigin > 0 ? Math.round(performance.timeOrigin) : null;
    return { ok: true, url: location.href.slice(0, MAX_URL), title: String(document.title || '').slice(0, 300), timeOrigin, resources: entries(), nav: nav(), paints: await paints(), elements: elements(), dom: domInfo(), at: Date.now() };
  }

  // Bajty Web Storage (klucz + wartość jako UTF-16 — tak liczy limit Chrome).
  function storageInfo(st) {
    try {
      const n = Math.min(st.length, MAX_STORAGE_KEYS);
      let size = 0;
      for (let i = 0; i < n; i++) {
        const k = st.key(i);
        size += (k.length + String(st.getItem(k) || '').length) * 2;
      }
      return { keys: st.length, bytes: size };
    } catch {
      return { keys: null, bytes: null };
    }
  }

  // F-CCH-05: Service Workery i Cache Storage strony (bez treści wpisów).
  async function swInfo() {
    const out = { supported: !!(navigator.serviceWorker && navigator.serviceWorker.getRegistrations), controlled: !!(navigator.serviceWorker && navigator.serviceWorker.controller), registrations: [], caches: [], cachesSupported: typeof caches !== 'undefined', local: storageInfo(localStorage), session: storageInfo(sessionStorage), indexedDB: null };
    if (out.supported) {
      try {
        for (const r of await navigator.serviceWorker.getRegistrations()) {
          const w = r.active || r.waiting || r.installing;
          out.registrations.push({ scope: r.scope, script: w ? w.scriptURL : '', state: w ? w.state : '', active: !!r.active, waiting: !!r.waiting, installing: !!r.installing, updateViaCache: r.updateViaCache || '' });
        }
      } catch {
        out.swError = true;
      }
    }
    if (out.cachesSupported) {
      try {
        const names = (await caches.keys()).slice(0, MAX_CACHES);
        for (const name of names) {
          let count = null;
          try {
            count = (await (await caches.open(name)).keys()).length;
          } catch {
            /* brak dostępu */
          }
          out.caches.push({ name: name.slice(0, 200), entries: count });
        }
      } catch {
        out.cacheError = true;
      }
    }
    try {
      if (indexedDB && typeof indexedDB.databases === 'function') out.indexedDB = (await indexedDB.databases()).slice(0, 50).map((d) => ({ name: String(d.name || '').slice(0, 200), version: d.version || null }));
    } catch {
      out.indexedDB = null;
    }
    return out;
  }

  async function swUnregister(scope) {
    if (!navigator.serviceWorker) return { ok: false, error: 'unsupported' };
    let n = 0;
    for (const r of await navigator.serviceWorker.getRegistrations()) {
      if (!scope || r.scope === scope) {
        if (await r.unregister()) n++;
      }
    }
    return { ok: true, unregistered: n };
  }

  // Kopia Web Storage do „trybu czystego” (F-CKI-05): wartości trafiają WYŁĄCZNIE do panelu → storage.session.
  function storageBackup() {
    const dump = (st) => {
      const o = {};
      let size = 0;
      for (let i = 0; i < Math.min(st.length, MAX_STORAGE_KEYS); i++) {
        const k = st.key(i);
        const v = String(st.getItem(k) || '');
        size += (k.length + v.length) * 2;
        if (size > MAX_BACKUP_BYTES) return { data: o, truncated: true };
        o[k] = v;
      }
      return { data: o, truncated: st.length > MAX_STORAGE_KEYS };
    };
    try {
      return { ok: true, origin: location.origin, local: dump(localStorage), session: dump(sessionStorage) };
    } catch (e) {
      return { ok: false, error: 'storage' };
    }
  }

  function storageRestore(backup) {
    if (!backup || backup.origin !== location.origin) return { ok: false, error: 'origin' };
    let n = 0;
    const put = (st, data) => {
      for (const [k, v] of Object.entries(data || {})) {
        try {
          st.setItem(k, String(v));
          n++;
        } catch {
          /* limit */
        }
      }
    };
    put(localStorage, backup.local && backup.local.data);
    put(sessionStorage, backup.session && backup.session.data);
    return { ok: true, restored: n };
  }

  /*
   * Czyszczenie magazynów originu strony z content scriptu (świat ISOLATED
   * dzieli magazyny z originem strony). Ścieżka zapasowa „trybu czystego”
   * bez uprawnienia browsingData: Web Storage, Cache Storage, Service Workery,
   * IndexedDB. HTTP cache przeglądarki tędy NIE da się wyczyścić.
   * Wołane wyłącznie po potwierdzeniu w panelu.
   */
  async function storageClear(what) {
    const w = what || {};
    const out = { ok: true, local: 0, session: 0, caches: 0, sw: 0, idb: 0 };
    try {
      if (w.localStorage) {
        out.local = localStorage.length;
        localStorage.clear();
      }
      if (w.sessionStorage) {
        out.session = sessionStorage.length;
        sessionStorage.clear();
      }
    } catch {
      out.ok = false;
    }
    if (w.cacheStorage && typeof caches !== 'undefined') {
      try {
        for (const name of await caches.keys()) if (await caches.delete(name)) out.caches++;
      } catch {
        out.ok = false;
      }
    }
    if (w.serviceWorkers) {
      try {
        out.sw = (await swUnregister('')).unregistered || 0;
      } catch {
        out.ok = false;
      }
    }
    if (w.indexedDB && typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
      try {
        for (const d of await indexedDB.databases()) {
          if (!d.name) continue;
          await new Promise((r) => {
            const req = indexedDB.deleteDatabase(d.name);
            req.onsuccess = req.onerror = req.onblocked = () => r();
          });
          out.idb++;
        }
      } catch {
        out.ok = false;
      }
    }
    return out;
  }

  // Heurystyka banera zgód (F-CKI-05: porównanie przed/po) — sygnatury CMP ze
  // wspólnego shared/seo/cmp.js (v1.2.0, te same co moduł Prywatność / RODO).
  function banner() {
    const C = IonSEO.Cmp;
    if (!C) return { found: false, vendor: '', visible: false };
    const list = C.domSignals(document);
    const hit = list.find((d) => d.vendor && d.visible) || list.find((d) => !d.vendor && d.visible) || list.find((d) => d.vendor) || list[0];
    if (!hit) return { found: false, vendor: '', visible: false };
    return { found: true, vendor: hit.vendor ? C.nameOf(hit.vendor) : '', visible: hit.visible, id: idOf(hit.el), selector: hit.selector };
  }

  IonSEO.ResScan = { scan, swInfo, swUnregister, storageBackup, storageRestore, storageClear, banner, storageInfo };

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const M = IonSEO.MSG;
    if (!message || !M) return false;
    const reply = (p) => Promise.resolve(p).then(sendResponse, (e) => sendResponse({ ok: false, error: String((e && e.message) || e).slice(0, 200) }));
    switch (message.type) {
      case M.RES_SCAN:
        reply(scan());
        return true;
      case M.STORAGE_INFO:
        reply(swInfo().then((x) => Object.assign({ ok: true, banner: banner(), url: location.href.slice(0, MAX_URL) }, x)));
        return true;
      case M.SW_UNREGISTER:
        reply(swUnregister(typeof message.scope === 'string' ? message.scope : ''));
        return true;
      case M.STORAGE_BACKUP:
        reply(storageBackup());
        return true;
      case M.STORAGE_RESTORE:
        reply(storageRestore(message.backup));
        return true;
      case M.STORAGE_CLEAR:
        reply(storageClear(message.what));
        return true;
      case M.DOC_COOKIES:
        // Wartości idą wyłącznie do panelu (pamięć), który maskuje je w UI.
        reply({ ok: true, url: location.href.slice(0, MAX_URL), cookie: document.cookie });
        return true;
      default:
        return false;
    }
  });
})(typeof window !== 'undefined' ? window : self);
