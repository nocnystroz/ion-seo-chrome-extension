/*
 * Ion SEO — punkt wejścia content scriptu (świat ISOLATED). Wstrzykiwany na
 * żądanie przez chrome.scripting.executeScript (grant activeTab z kliknięcia
 * albo stała zgoda na domenę) — wtyczka nie ma statycznych content_scripts.
 *
 * Router wiadomości MSG.* + strażnik podwójnego wstrzyknięcia. Wzorzec:
 * IonScrape (content/content.js).
 */
(function () {
  const IonSEO = window.IonSEO;
  const VERSION = (chrome.runtime.getManifest && chrome.runtime.getManifest().version) || 'dev';

  const ATTRS = ['id', 'class', 'href', 'rel', 'src', 'alt', 'title', 'name', 'role', 'aria-label', 'lang', 'type', 'target', 'loading'];
  const MAX_TEXT = 500;
  const MAX_ATTR = 300;

  // Opis elementu dla karty w panelu — wyłącznie zserializowane, przycięte
  // dane (panel renderuje je przez textContent).
  function describeElement(el) {
    const Sel = IonSEO.Selector;
    const tree = el.getRootNode ? el.getRootNode() : document;
    const inShadow = Sel.isShadowRoot(tree);
    const rawText = String(el.textContent || '').replace(/\s+/g, ' ').trim();
    const attrs = {};
    for (const name of ATTRS) {
      if (el.hasAttribute && el.hasAttribute(name)) attrs[name] = String(el.getAttribute(name)).slice(0, MAX_ATTR);
    }
    let rect = { width: 0, height: 0 };
    try {
      rect = el.getBoundingClientRect();
    } catch {
      /* brak */
    }
    return {
      tag: el.tagName.toLowerCase(),
      selector: Sel.getCssSelector(el),
      xpath: Sel.getXPath(el),
      text: rawText.slice(0, MAX_TEXT),
      textLength: rawText.length,
      attrs,
      inShadow,
      visible: rect.width > 0 && rect.height > 0,
      frameUrl: location.href,
      seo: seoSummary(el),
    };
  }

  // F-PCK-04 (wersja statyczna): poziom nagłówka oraz linki i obrazy
  // wewnątrz elementu (sam element też się liczy, jeśli jest <a>/<img>).
  function seoSummary(el) {
    const within = (sel) => [...(el.matches(sel) ? [el] : []), ...el.querySelectorAll(sel)];
    const host = location.hostname.replace(/^www\./, '');
    const links = { total: 0, internal: 0, external: 0, nofollow: 0 };
    for (const a of within('a[href]')) {
      let u = null;
      try {
        u = new URL(a.href);
      } catch {
        continue;
      }
      if (!/^https?:$/.test(u.protocol)) continue;
      links.total++;
      if (u.hostname.replace(/^www\./, '') === host) links.internal++;
      else links.external++;
      if (/\bnofollow\b/i.test(a.getAttribute('rel') || '')) links.nofollow++;
    }
    const imgs = within('img');
    const m = /^h([1-6])$/i.exec(el.tagName);
    return {
      headingLevel: m ? parseInt(m[1], 10) : null,
      headingsInside: el.querySelectorAll('h1,h2,h3,h4,h5,h6').length,
      links,
      images: { total: imgs.length, noAlt: imgs.filter((i) => !i.hasAttribute('alt')).length },
    };
  }

  IonSEO.Content = { describeElement, VERSION };

  if (IonSEO.__loaded) {
    if (IonSEO.__version !== VERSION) {
      console.warn(`Ion SEO: ta karta ma starą wersję skryptu (v${IonSEO.__version}), wtyczka to v${VERSION}. Odśwież kartę (F5).`);
    }
    return;
  }
  IonSEO.__loaded = true;
  IonSEO.__version = VERSION;

  const MSG = IonSEO.MSG;

  // Element pod ostatnim prawym kliknięciem — dla PPM „dla tego elementu”.
  // Chrome nie przekazuje elementu w contextMenus.onClicked, więc zapamiętuje
  // go content script obecny na stronie w chwili kliknięcia (01 F-UI-03).
  let lastContextEl = null;
  document.addEventListener(
    'contextmenu',
    (e) => {
      const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
      const target = path.find((n) => n && n.nodeType === 1) || e.target;
      lastContextEl = target && target.nodeType === 1 ? target : null;
    },
    true
  );

  function notify(message) {
    try {
      chrome.runtime.sendMessage(message, () => void chrome.runtime.lastError);
    } catch {
      /* wtyczka przeładowana — kontekst unieważniony */
    }
  }

  function startPick(hint) {
    IonSEO.Overlay.start((el, cancelled) => {
      if (cancelled || !el) {
        notify({ type: MSG.PICK_CANCELLED });
        return;
      }
      notify({ type: MSG.ELEMENT_PICKED, element: describeElement(el) });
    }, { hint: typeof hint === 'string' ? hint : '' });
  }

  /*
   * v1.4.1 (F-03, D-155): po skanie lekki MutationObserver (z opóźnieniem
   * 300 ms) porównuje odcisk title / meta / canonical / H1 / JSON-LD z chwilą
   * skanu i zgłasza panelowi zmienione pola. Bez ponownej analizy w pętli;
   * wyłącza się po WATCH_MS albo przy następnym skanie.
   */
  const WATCH_MS = 30000;
  let watch = null;
  function stopWatch() {
    if (!watch) return;
    watch.obs.disconnect();
    clearTimeout(watch.timer);
    clearTimeout(watch.stop);
    watch = null;
  }
  function watchChanges(scan) {
    stopWatch();
    if (typeof MutationObserver !== 'function' || !document.documentElement) return;
    const base = scan.fingerprint || IonSEO.PageScan.fingerprint();
    const w = { obs: null, timer: null, stop: null, sent: '' };
    const check = () => {
      w.timer = null;
      const fields = IonSEO.PageScan.fpDiff(base, IonSEO.PageScan.fingerprint());
      const key = fields.join(',');
      if (key === w.sent) return;
      w.sent = key;
      notify({ type: MSG.PAGE_CHANGED, scannedAt: scan.scannedAt, url: location.href, fields });
    };
    w.obs = new MutationObserver(() => {
      if (!w.timer) w.timer = setTimeout(check, 300);
    });
    w.obs.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['content', 'href', 'rel', 'name'] });
    w.stop = setTimeout(stopWatch, WATCH_MS);
    watch = w;
  }
  IonSEO.Content.stopWatch = stopWatch;

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || !message.type) return false;
    switch (message.type) {
      case MSG.PING:
        sendResponse({ ok: true, version: VERSION, url: location.href });
        return false;
      case MSG.START_PICK:
        startPick(message.hint);
        sendResponse({ ok: true });
        return false;
      case MSG.STOP_PICK:
        IonSEO.Overlay.stop();
        sendResponse({ ok: true });
        return false;
      case MSG.GET_SELECTION: {
        const text = IonSEO.Selection.getSelectionText();
        sendResponse({ ok: true, text, stats: IonSEO.Selection.stats(text) });
        return false;
      }
      case MSG.SCAN_PAGE: {
        // v1.4.1 (F-03, D-155): stabilizacja „młodej” strony przed skanem i
        // obserwator zmian po skanie (pasek „Strona zmieniła się po analizie”).
        const go = (settled) => {
          try {
            const scan = IonSEO.PageScan.scan({ frameId: message.frameId });
            scan.settle = settled || { waitedMs: 0, changed: [] };
            sendResponse({ ok: true, scan });
            if (!message.frameId) watchChanges(scan);
          } catch (err) {
            sendResponse({ ok: false, error: String((err && err.message) || err).slice(0, 300) });
          }
        };
        if (message.settle === false || !IonSEO.PageScan.settleNeeded()) {
          go(null);
          return false;
        }
        IonSEO.PageScan.settle().then(go, () => go(null));
        return true;
      }
      case MSG.SCAN_BACKGROUNDS:
        sendResponse({ ok: true, backgrounds: IonSEO.PageScan.scanBackgrounds() });
        return false;
      case MSG.HIGHLIGHT:
        sendResponse(Object.assign({ ok: true }, IonSEO.Highlighter.show(String(message.group || 'default'), message.items, { legend: message.legend, ui: message.ui })));
        return false;
      case MSG.CLEAR_HIGHLIGHT:
        IonSEO.Highlighter.clear(message.group || null);
        sendResponse({ ok: true });
        return false;
      case MSG.SCROLL_TO_ELEMENT:
        sendResponse({ ok: IonSEO.Highlighter.scrollTo(message.id) });
        return false;
      case MSG.SCAN_TEXT:
        try {
          sendResponse(Object.assign({ ok: true }, IonSEO.PageScan.scanText({ selector: message.selector || null })));
        } catch (err) {
          sendResponse({ ok: false, error: String((err && err.message) || err).slice(0, 300) });
        }
        return false;
      case MSG.SCOPE_IDS:
        sendResponse(Object.assign({ ok: true }, IonSEO.PageScan.idsWithin(String(message.selector || ''))));
        return false;
      case MSG.ELEMENT_IDS:
        sendResponse(Object.assign({ ok: true }, IonSEO.PageScan.idsAround(String(message.selector || ''))));
        return false;
      case MSG.GET_PAGE_HTML:
        if (message.mode === 'dom') {
          sendResponse(IonSEO.PageScan.serializeDom());
          return false;
        }
        sendResponse(message.mode === 'element' ? IonSEO.HtmlSnapshot.snapshotElement(String(message.selector || '')) : IonSEO.HtmlSnapshot.snapshotDocument());
        return false;
      // Żądania same-origin (F-HTTP-01/04, F-IDX-04) — tylko na polecenie panelu.
      case MSG.RAW_FETCH:
        IonSEO.RawFetch.fetchDocument(message.reqId).then(sendResponse, (err) => sendResponse({ ok: false, error: 'exception', message: String((err && err.message) || err).slice(0, 200) }));
        return true;
      case MSG.FETCH_SAME_ORIGIN:
        IonSEO.RawFetch.fetchSameOrigin(message.url, message.kind, message.method, message.reqId).then(sendResponse, (err) => sendResponse({ ok: false, error: 'exception', message: String((err && err.message) || err).slice(0, 200) }));
        return true;
      // v1.6.1 (WK-02): „Anuluj” w panelu przerywa żądanie w toku (bez nowych żądań, tylko abort).
      case MSG.FETCH_ABORT:
        sendResponse({ ok: true, aborted: IonSEO.RawFetch.abort(message.reqId) });
        return false;
      // v0.5.0 — narzędzia (content/devTools.js) i fakty audytu (content/auditScan.js); tylko odczyt/zmiana DOM, bez sieci.
      case MSG.DEV_TOGGLE_CSS:
        sendResponse(message.off ? IonSEO.DevTools.cssOff() : IonSEO.DevTools.cssOn());
        return false;
      case MSG.DEV_STATE:
        sendResponse(IonSEO.DevTools.status());
        return false;
      case MSG.DEV_OUTLINE:
        sendResponse(IonSEO.DevTools.outline(String(message.kind || '')));
        return false;
      case MSG.DEV_INFO:
        sendResponse(IonSEO.DevTools.info());
        return false;
      case MSG.A11Y_SCAN:
        try {
          sendResponse(IonSEO.AuditScan.a11yFacts());
        } catch (err) {
          sendResponse({ ok: false, error: String((err && err.message) || err).slice(0, 300) });
        }
        return false;
      case MSG.AUDIT_CUSTOM:
        sendResponse(IonSEO.AuditScan.customRules(message.rules));
        return false;
      // v1.0.1 (IS-02): selektor elementu z PageScan dla „Kopiuj jako zadanie”.
      case MSG.DESCRIBE_ELEMENT: {
        const el = IonSEO.PageScan.resolve(message.id);
        sendResponse(el ? { ok: true, selector: IonSEO.Selector.getCssSelector(el) } : { ok: false });
        return false;
      }
      case MSG.GET_CONTEXT_ELEMENT:
        sendResponse(
          lastContextEl && lastContextEl.isConnected
            ? { ok: true, element: describeElement(lastContextEl) }
            : { ok: false, reason: 'unknown-element' }
        );
        return false;
      default:
        return false;
    }
  });
})();
