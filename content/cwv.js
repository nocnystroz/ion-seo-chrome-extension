/*
 * Ion SEO — adapter lib/web-vitals (build attribution, IIFE) w świecie
 * ISOLATED (F-CWV-01/02/03). Wstrzykiwany NA ŻĄDANIE (zakładka Wydajność),
 * po CONTENT_FILES i po lib/web-vitals.attribution.iife.js.
 *
 * Wstrzyknięcie po załadowaniu strony wystarcza dla LCP, CLS, FCP i TTFB:
 * web-vitals obserwuje wpisy z `buffered: true`. INP wymaga interakcji
 * (kliknięcia, klawisza) — po wstrzyknięciu albo zbuforowanych wpisów
 * `event`. `reportAllChanges` daje bieżącą wartość bez czekania na ukrycie
 * karty. Wynik to dane jednej sesji w tej przeglądarce (nie CrUX).
 *
 * Elementy (LCP, źródła CLS, cel INP) trzymamy jako WeakRef i przy każdym
 * odczycie zamieniamy na id z PageScan (rejestr nakładki), bo nowa analiza
 * strony czyści rejestr. Zero żądań sieciowych — tylko Performance API.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  if (IonSEO.Cwv) return; // ponowne wstrzyknięcie: pomiar już trwa

  const MAX_RESOURCES = 1500;
  const MAX_CLS_NODES = 20;
  const MAX_URL = 2000;
  const metrics = {};
  const refs = { lcp: null, inp: null, cls: [] };
  const startedAt = typeof performance !== 'undefined' && performance.now ? performance.now() : 0;
  const hiddenAtStart = typeof document !== 'undefined' && document.visibilityState === 'hidden';
  let started = false;

  const weak = (el) => (el ? (typeof WeakRef === 'function' ? new WeakRef(el) : { deref: () => el }) : null);
  const deref = (r) => {
    const el = r && r.deref ? r.deref() : null;
    return el && el.isConnected ? el : null;
  };
  const elementOf = (node) => (node && node.nodeType === 1 ? node : node && node.parentElement ? node.parentElement : null);
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null);
  const str = (v, max = 300) => (typeof v === 'string' ? v.slice(0, max) : null);

  function base(m) {
    return { value: num(m.value), rating: str(m.rating, 30), navigationType: str(m.navigationType, 30), at: Math.round(performance.now()) };
  }

  // v1.6.0 (F-05 c): fakty o elemencie LCP — bez sieci, tylko atrybuty i <link rel=preload> w dokumencie.
  function lcpFacts(el, url) {
    if (!el || el.nodeType !== 1) return null;
    const tag = el.tagName.toLowerCase();
    const isImg = tag === 'img' || tag === 'image' || (tag === 'video' && !!el.getAttribute('poster'));
    const abs = (u) => {
      try {
        return new URL(u, document.baseURI).href;
      } catch {
        return '';
      }
    };
    let preload = false;
    if (url) {
      for (const l of document.querySelectorAll('link[rel~="preload" i]')) {
        const as = String(l.getAttribute('as') || '').toLowerCase();
        if (as && as !== 'image') continue;
        if (abs(l.getAttribute('href') || '') === url || String(l.getAttribute('imagesrcset') || '').includes(url.split('/').pop())) {
          preload = true;
          break;
        }
      }
    }
    return {
      tag,
      isImg,
      bg: !!url && !isImg, // obraz LCP z CSS (background-image), nie z <img>
      loading: str(el.getAttribute('loading'), 20),
      fetchPriority: str(el.getAttribute('fetchpriority'), 20),
      preload,
    };
  }

  // v1.6.0 (F-05 d): liczba interakcji w tej sesji (Event Timing, wpisy z interactionId > 0).
  const interactions = new Set();
  try {
    if (typeof PerformanceObserver === 'function' && (PerformanceObserver.supportedEntryTypes || []).includes('event')) {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) if (e.interactionId) interactions.add(e.interactionId);
      }).observe({ type: 'event', buffered: true, durationThreshold: 16 });
    }
  } catch {
    /* przeglądarka bez Event Timing — licznik zostaje 0 */
  }

  const SERIALIZE = {
    LCP(m) {
      const a = m.attribution || {};
      const entry = a.lcpEntry || (m.entries || [])[m.entries.length - 1];
      refs.lcp = weak(entry && entry.element);
      return Object.assign(base(m), {
        target: str(a.target),
        url: str(a.url, MAX_URL),
        timeToFirstByte: num(a.timeToFirstByte),
        resourceLoadDelay: num(a.resourceLoadDelay),
        resourceLoadDuration: num(a.resourceLoadDuration),
        elementRenderDelay: num(a.elementRenderDelay),
        size: entry ? num(entry.size) : null,
        tag: entry && entry.element ? entry.element.tagName.toLowerCase() : null,
        // v1.6.0 (F-05 c): atrybuty elementu LCP do wskazówek (lazy, fetchpriority, tło z CSS, preload).
        el: lcpFacts(entry && entry.element, a.url || (entry && entry.url) || ''),
      });
    },
    CLS(m) {
      const a = m.attribution || {};
      const nodes = [];
      for (const e of m.entries || []) {
        for (const s of e.sources || []) {
          const el = elementOf(s.node);
          if (el && !nodes.some((x) => x.el === el) && nodes.length < MAX_CLS_NODES) nodes.push({ el, value: e.value });
        }
      }
      refs.cls = nodes.map((n) => ({ ref: weak(n.el), value: n.value, tag: n.el.tagName.toLowerCase() }));
      return Object.assign(base(m), {
        largestShiftTarget: str(a.largestShiftTarget),
        largestShiftValue: num(a.largestShiftValue),
        largestShiftTime: num(a.largestShiftTime),
        loadState: str(a.loadState, 40),
        shifts: (m.entries || []).length,
      });
    },
    INP(m) {
      const a = m.attribution || {};
      const entry = (m.entries || [])[0];
      refs.inp = weak(entry && entry.target);
      return Object.assign(base(m), {
        interactionTarget: str(a.interactionTarget),
        interactionType: str(a.interactionType, 20),
        inputDelay: num(a.inputDelay),
        processingDuration: num(a.processingDuration),
        presentationDelay: num(a.presentationDelay),
        loadState: str(a.loadState, 40),
      });
    },
    FCP(m) {
      const a = m.attribution || {};
      return Object.assign(base(m), { timeToFirstByte: num(a.timeToFirstByte), firstByteToFCP: num(a.firstByteToFCP), loadState: str(a.loadState, 40) });
    },
    TTFB(m) {
      const a = m.attribution || {};
      return Object.assign(base(m), {
        waitingDuration: num(a.waitingDuration),
        cacheDuration: num(a.cacheDuration),
        dnsDuration: num(a.dnsDuration),
        connectionDuration: num(a.connectionDuration),
        requestDuration: num(a.requestDuration),
      });
    },
  };

  function record(m) {
    if (!m || !SERIALIZE[m.name]) return;
    try {
      metrics[m.name] = SERIALIZE[m.name](m);
    } catch {
      /* nietypowy wpis — pomijamy, nie psujemy strony */
    }
  }

  function start() {
    const wv = global.webVitals;
    if (started || !wv) return started;
    const opts = { reportAllChanges: true };
    for (const name of ['onLCP', 'onCLS', 'onINP', 'onFCP', 'onTTFB']) {
      try {
        if (typeof wv[name] === 'function') wv[name](record, opts);
      } catch {
        /* przeglądarka bez danego typu wpisów */
      }
    }
    started = true;
    return started;
  }

  function supportedTypes() {
    try {
      return (global.PerformanceObserver && PerformanceObserver.supportedEntryTypes ? [...PerformanceObserver.supportedEntryTypes] : []).slice(0, 40);
    } catch {
      return [];
    }
  }

  function resources() {
    const list = typeof performance.getEntriesByType === 'function' ? performance.getEntriesByType('resource') : [];
    return list.slice(0, MAX_RESOURCES).map((e) => ({
      name: String(e.name || '').slice(0, MAX_URL),
      initiatorType: String(e.initiatorType || ''),
      transferSize: num(e.transferSize) || 0,
      encodedBodySize: num(e.encodedBodySize) || 0,
      decodedBodySize: num(e.decodedBodySize) || 0,
      duration: num(e.duration) || 0,
      startTime: num(e.startTime) || 0,
      renderBlockingStatus: typeof e.renderBlockingStatus === 'string' ? e.renderBlockingStatus : null,
      responseStatus: typeof e.responseStatus === 'number' ? e.responseStatus : null,
    }));
  }

  function navInfo() {
    const nav = typeof performance.getEntriesByType === 'function' ? performance.getEntriesByType('navigation')[0] : null;
    if (!nav) return null;
    return { transferSize: num(nav.transferSize), domContentLoaded: num(nav.domContentLoadedEventEnd), load: num(nav.loadEventEnd), type: String(nav.type || '') };
  }

  // Id z rejestru PageScan (nakładka podświetla tylko takie elementy).
  const idOf = (el) => (el && IonSEO.PageScan ? IonSEO.PageScan.ref(el) : null);

  function result() {
    const lcpEl = deref(refs.lcp);
    const inpEl = deref(refs.inp);
    const cls = refs.cls.map((c) => ({ el: deref(c.ref), value: c.value, tag: c.tag })).filter((c) => c.el);
    return {
      ok: true,
      started,
      url: location.href,
      hidden: hiddenAtStart,
      visibility: document.visibilityState,
      sinceMs: Math.round(performance.now() - startedAt),
      supported: supportedTypes(),
      metrics: JSON.parse(JSON.stringify(metrics)),
      resources: resources(),
      nav: navInfo(),
      interactions: interactions.size,
      lcpId: idOf(lcpEl),
      inpId: idOf(inpEl),
      clsIds: cls.map((c) => idOf(c.el)),
      clsNodes: cls.map((c) => ({ id: idOf(c.el), tag: c.tag, value: num(c.value) })),
    };
  }

  IonSEO.Cwv = { start, result, MAX_RESOURCES };
  start();

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || message.type !== IonSEO.MSG.CWV_RESULT) return false;
    try {
      sendResponse(result());
    } catch (err) {
      sendResponse({ ok: false, error: String((err && err.message) || err).slice(0, 200) });
    }
    return false;
  });
})(typeof window !== 'undefined' ? window : self);
