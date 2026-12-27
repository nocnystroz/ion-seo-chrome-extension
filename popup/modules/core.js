/*
 * Ion SEO — rdzeń panelu: współdzielony stan, cache elementów DOM i drobne
 * narzędzia. Wzorzec: IonScrape (popup/modules/core.js).
 *
 * Moduły panelu to klasyczne skrypty dopisujące się do `window.IonPanel`.
 * Mogą wołać się nawzajem przez `IonPanel.*` niezależnie od kolejności
 * ładowania — wywołania i tak następują dopiero po starcie aplikacji.
 */
(function (global) {
  const IonSEO = global.IonSEO;

  const P = (global.IonPanel = {
    MSG: IonSEO.MSG,
    Storage: IonSEO.Storage,
    Permissions: IonSEO.Permissions,
    Frames: IonSEO.Frames,
    t: IonSEO.t,

    // Pliki content scriptu (świat ISOLATED). Kopia w background/background.js
    // — test pilnuje równości. Kolejność ma znaczenie.
    CONTENT_FILES: [
      'shared/messaging.js',
      'shared/httpRead.js',
      'shared/seo/textStats.js',
      'shared/seo/signatures.js',
      'shared/seo/schema.js',
      'content/selectorEngine.js',
      'content/overlay.js',
      'content/highlighter.js',
      'content/pageScan.js',
      'content/rawFetch.js',
      'content/htmlSnapshot.js',
      'content/selection.js',
      'content/mutationLog.js',
      'content/devTools.js',
      'content/auditScan.js',
      'content/content.js',
    ],
    CONTENT_CSS: ['content/contentStyles.css'],

    state: {
      pinnedTabId: null, // tryb pełnej karty (?tabId=)
      tab: null,
      origin: null,
      hostname: null,
      // 'granted' (stała zgoda) | 'temporary' (activeTab) | 'none' |
      // 'hidden' (brak URL bez gestu) | 'unsupported' | 'closed'
      access: 'none',
      contentReady: false,
      frameId: 0,
      frames: [],
      view: 'overview',
      picking: false,
      picked: null, // opis elementu z content/content.js + frameId
      selection: null, // { text, fromMenu }
      pendingAction: null, // akcja PPM czekająca na dostęp
      scan: null, // PageScan z content/pageScan.js (tylko w pamięci panelu)
      analysis: null, // wynik P.buildAnalysis(scan)
      nonHtml: null, // v1.6.2 (WU-04): typ MIME dokumentu innego niż HTML (PDF, obraz…) — wtedy brak analizy on-page
      analyzing: false,
      highlighted: null, // nazwa grupy podświetlonej na stronie
      ignoreTracking: true, // F-LNK-07: grupuj duplikaty bez utm_*, gclid…
      // v0.1.3: wynik „Sprawdź HTTP i robots.txt” dla bieżącego adresu
      // {tabId, url, doc, raw, headers, redirects, robots, llms, canonicalTarget, at}
      http: null,
      httpRunning: false,
      sitemap: null, // wynik „Sprawdź sitemapę” (popup/modules/indexing.js)
      sitemapRunning: false,
      pendingOrigins: [], // domeny czekające na zgodę (cel canonical, sitemapy)
      // v0.1.4: zakres analizy (F-PCK-06) {selector, label, ids:Set, found} i
      // bloki tekstu bieżącej analizy (SCAN_TEXT) dla zakładki Treść.
      scope: null,
      text: null,
      // v0.4.0: pomiar wydajności (perf.js), statusy linków (linkStatus.js),
      // ostatnie sprawdzenie adresu z PPM (urlCheck.js).
      perf: null,
      linkStatus: null,
      urlCheck: null,
      // v0.5.0: ustawienia (progi F-CFG-01, profil audytu), fakty dostępności i
      // wyniki reguł użytkownika z bieżącego skanu, linki zwrotne hreflang.
      settings: null,
      a11yFacts: null,
      customResults: null,
      hreflangReturn: null,
      // v0.6.0: hopy nawigacji karty z trybu zaawansowanego (background/advanced.js)
      // {tabId, active, enabled, permission, chains, at}
      hops: null,
      // v1.1.0: zasoby (resources.js), cache (cache.js), ciasteczka (cookies.js) — tylko w pamięci panelu.
      resources: null,
      cache: null,
      cookies: null,
      // v1.2.0: HAR (har.js: nagrania i importy, porównanie) i Prywatność / RODO (privacy.js) — tylko w pamięci panelu.
      har: null,
      privacy: null,
    },

    // Zakładki z wynikami analizy: { [view]: { render(analysis), clear() } }.
    views: {},

    // Jeden obiekt, uzupełniany przez Object.assign (referencje w modułach
    // pozostają ważne).
    els: {},
  });

  P.qs = (sel) => document.querySelector(sel);
  P.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  P.show = (el, visible) => el && el.classList.toggle('ion-hidden', !visible);

  /*
   * v1.7.2 (F-08, D-267): adres karty trafiający do zewnętrznego narzędzia (PageSpeed Insights, Rich Results Test) przechodzi
   * przez NetRecords.redactUrl — parametry wyglądające na sekret (token, code, session, key, sig…) są zamieniane na [redacted],
   * a obok linku pojawia się wyjaśnienie. Wynik narzędzia może wtedy dotyczyć innej wersji strony — dlatego to widać.
   */
  P.toolUrl = function toolUrl(url) {
    const N = IonSEO.NetRecords;
    const clean = N ? N.redactUrl(url) : String(url || '').replace(/[?#].*$/, '');
    const names = [];
    try {
      for (const k of new URL(url).searchParams.keys()) if (N && N.SECRET_PARAM.test(k) && !names.includes(k)) names.push(k);
    } catch {
      /* nie adres */
    }
    return { url: clean, redacted: clean !== String(url || ''), names };
  };
  P.setToolLink = function setToolLink(a, base, url) {
    if (!a) return;
    const info = P.toolUrl(url);
    a.href = base + encodeURIComponent(info.url);
    let note = a.nextElementSibling && a.nextElementSibling.hasAttribute('data-tool-url-note') ? a.nextElementSibling : null;
    if (!info.redacted) {
      if (note) note.remove();
      return;
    }
    if (!note) {
      note = P.el('span', 'ion-muted');
      note.setAttribute('data-tool-url-note', '');
      a.insertAdjacentElement('afterend', note);
    }
    note.textContent = ` ${P.t('toolUrlRedacted', info.names.join(', ') || '…')}`;
  };

  P.hasAccess = () => P.state.access === 'granted' || P.state.access === 'temporary';

  // Wiadomość do content scriptu w ramce (domyślnie wybranej w panelu).
  P.sendToTab = function sendToTab(message, frameId) {
    const tabId = P.state.tab && P.state.tab.id;
    if (typeof tabId !== 'number') return Promise.resolve(null);
    const fid = typeof frameId === 'number' ? frameId : P.state.frameId || 0;
    return new Promise((resolve) => IonSEO.sendToTab(tabId, message, (res) => resolve(res || null), fid));
  };

  // Wstrzyknięcie content scriptu — działa przy stałej zgodzie ALBO przy
  // świeżym grancie activeTab (kliknięcie ikony / PPM). Zwraca true, gdy
  // skrypt odpowiada na PING w ramce `frameId`.
  P.injectContent = async function injectContent(tabId, frameId = 0) {
    // Skrypt już działa (np. wstrzyknęła go druga instancja panelu albo SW)?
    // Ponowne wstrzyknięcie zatrzymałoby aktywny picker (overlay.js) — nie
    // wstrzykujemy drugi raz.
    const alive = await new Promise((resolve) => IonSEO.sendToTab(tabId, { type: P.MSG.PING }, (r) => resolve(r), frameId));
    if (alive && alive.ok && alive.version === chrome.runtime.getManifest().version) return true;
    try {
      await chrome.scripting.insertCSS({ target: { tabId, allFrames: true }, files: P.CONTENT_CSS });
      await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: P.CONTENT_FILES });
    } catch {
      try {
        await chrome.scripting.insertCSS({ target: { tabId }, files: P.CONTENT_CSS });
        await chrome.scripting.executeScript({ target: { tabId }, files: P.CONTENT_FILES });
      } catch {
        return false;
      }
    }
    for (let i = 0; i < 5; i++) {
      const res = await new Promise((resolve) => IonSEO.sendToTab(tabId, { type: P.MSG.PING }, (r) => resolve(r), frameId));
      if (res && res.ok) return true;
      await P.sleep(100);
    }
    return false;
  };

  // Lista ramek, do których mamy dostęp (shared/frames.js — wzorzec IonScrape).
  P.refreshFrames = async function refreshFrames() {
    P.state.frames = [];
    if (!P.state.tab || !P.hasAccess()) return P.renderFrames();
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId: P.state.tab.id, allFrames: true },
        func: P.Frames.probe,
      });
      P.state.frames = P.Frames.fromInjectionResults(results);
    } catch {
      P.state.frames = [];
    }
    if (!P.state.frames.some((f) => f.frameId === P.state.frameId)) P.state.frameId = 0;
    return P.renderFrames();
  };

  P.renderFrames = function renderFrames() {
    const { frameRow, frameSelect } = P.els;
    if (!frameRow || !frameSelect) return;
    const frames = P.state.frames;
    P.show(frameRow, frames.length > 1);
    frameSelect.textContent = '';
    for (const f of frames) {
      const opt = document.createElement('option');
      opt.value = String(f.frameId);
      opt.textContent = P.Frames.label(f);
      if (f.frameId === P.state.frameId) opt.selected = true;
      frameSelect.appendChild(opt);
    }
  };

  // v1.0.1: wyłączony moduł (Ustawienia → Moduły) → Przegląd; mega menu,
  // podzakładki i pasek boczny (launcher.js) odświeżane przy każdej zmianie.
  P.switchView = function switchView(view) {
    if (P.viewEnabled && !P.viewEnabled(view)) view = 'overview';
    P.state.view = view;
    for (const sec of document.querySelectorAll('.ion-view')) P.show(sec, sec.id === `view-${view}`);
    P.renderPending(view); // PF-01: widok odłożony po analizie — render teraz, przed onShow
    if (P.views[view] && P.views[view].onShow) P.views[view].onShow();
    if (P.refreshNav) P.refreshNav();
    if (P.rememberView) P.rememberView(view);
    // Ostatni widok per karta (storage.session; wraca po przełączeniu kart).
    if (P.state.tab && chrome.storage && chrome.storage.session) chrome.storage.session.set({ [`ionseo_view_${P.state.tab.id}`]: view });
  };

  P.restoreTabView = async function restoreTabView(tabId) {
    if (!chrome.storage || !chrome.storage.session) return null;
    const key = `ionseo_view_${tabId}`;
    const saved = await new Promise((r) => chrome.storage.session.get([key], (res) => r(res && res[key])));
    if (typeof saved === 'string' && document.getElementById(`view-${saved}`) && saved !== P.state.view) P.switchView(saved);
    return saved || null;
  };

  /*
   * Render zakładek po analizie + odznaki w nawigacji (MS-05).
   * PF-01 (v1.2.0, D-124): od razu tylko bieżący widok (i widoki bez własnej
   * sekcji); ukryte widoki trafiają do kolejki i renderują się pojedynczo w
   * czasie bezczynności (requestIdleCallback, zapas: setTimeout) albo
   * natychmiast przy przełączeniu na nie (P.renderPending w switchView).
   * Wynik w DOM jest ten sam — zmienia się tylko kolejność pracy.
   */
  let pending = new Map(); // nazwa widoku → analiza do wyrenderowania
  let idleHandle = null;
  const idle = (fn) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 1000 }) : setTimeout(fn, 0));
  function flushOne() {
    idleHandle = null;
    const next = pending.keys().next();
    if (next.done) return;
    P.renderPending(next.value);
    if (pending.size) idleHandle = idle(flushOne);
  }
  P.renderPending = function renderPending(view) {
    if (!pending.has(view)) return false;
    const a = pending.get(view);
    pending.delete(view);
    if (P.views[view]) P.views[view].render(a);
    return true;
  };
  P.pendingViews = () => [...pending.keys()];
  P.flushPendingViews = function flushPendingViews() {
    for (const v of [...pending.keys()]) P.renderPending(v);
  };
  P.renderViews = function renderViews(a) {
    pending = new Map();
    for (const [name, view] of Object.entries(P.views)) {
      const sec = document.getElementById(`view-${name}`);
      if (sec && name !== P.state.view && sec.classList.contains('ion-hidden')) pending.set(name, a);
      else view.render(a);
    }
    if (P.refreshNav) P.refreshNav();
    if (P.renderTodo) P.renderTodo(a);
    if (P.introSeen) P.introSeen(); // v1.6.3 (WU-13)
    if (pending.size && !idleHandle) idleHandle = idle(flushOne);
  };

  // Stan per karta w storage.session (wraca po ponownym otwarciu panelu;
  // service worker czyści go przy tabs.onRemoved).
  P.saveTabState = function saveTabState() {
    if (!P.state.tab) return Promise.resolve();
    return P.Storage.setTabState(P.state.tab.id, { picked: P.state.picked, selection: P.state.selection });
  };

  P.restoreTabState = async function restoreTabState(tabId) {
    const saved = await P.Storage.getTabState(tabId);
    P.state.picked = (saved && saved.picked) || null;
    P.state.selection = (saved && saved.selection) || null;
  };

  // ---------- Analiza strony (główna ramka) ----------

  // Czysta analiza PageScan modułami shared/seo/* (bez DOM strony).
  // Dane HTTP (re-fetch, robots.txt) dotyczą konkretnego adresu — po
  // nawigacji/zmianie adresu przez SPA są nieaktualne.
  P.httpFor = function httpFor(scan) {
    const h = P.state.http;
    return h && scan && P.state.tab && h.tabId === P.state.tab.id && IonSEO.Canonical.noHash(h.url) === IonSEO.Canonical.noHash(scan.url) ? h : null;
  };

  // Nagłówki i linki z zakresu elementu (F-PCK-06), gdy jest ustawiony;
  // Przegląd i lista problemów zawsze dotyczą całej strony.
  P.part = function part(a, name) {
    return a.scope ? a.scope[name] : a[name];
  };

  function scopedParts(scan) {
    const sc = P.state.scope;
    if (!sc || !sc.ids) return null;
    const inScope = (x) => sc.ids.has(x.id);
    return {
      headings: IonSEO.Headings.analyze(scan.headings.filter(inScope)),
      links: IonSEO.Links.analyze(Object.assign({}, scan, { links: scan.links.filter(inScope), pseudoLinks: (scan.pseudoLinks || []).filter(inScope) }), { ignoreTracking: P.state.ignoreTracking }),
    };
  }

  // Progi z Ustawień (F-CFG-01) w formacie shared/seo/serpWidth.js.
  P.thresholds = () => (P.state.settings || P.Storage.DEFAULT_SETTINGS).thresholds;
  P.limits = function limits() {
    const th = P.thresholds();
    return { title: { minChars: th.titleMin, maxChars: th.titleMax, maxPx: th.titleMaxPx }, description: { minChars: th.descMin, maxChars: th.descMax, maxPx: th.descMaxPx } };
  };

  // Linki zwrotne hreflang (popup/modules/indexing.js) dla bieżącego adresu.
  P.hreflangReturnFor = function hreflangReturnFor(scan) {
    const r = P.state.hreflangReturn;
    return r && scan && P.state.tab && r.tabId === P.state.tab.id && r.url === IonSEO.Canonical.noHash(scan.url) ? r : null;
  };

  P.buildAnalysis = function buildAnalysis(scan) {
    const S = IonSEO;
    const meta = S.Meta.analyze(scan, { limits: P.limits() });
    const http = P.httpFor(scan);
    const canonical = S.Canonical.analyze({ url: scan.url, scan, raw: http && http.raw, headers: http && http.headers, target: http && http.canonicalTarget });
    const headings = S.Headings.analyze(scan.headings);
    const images = S.Images.analyze(scan);
    const schema = S.Schema.analyze(scan);
    // v0.5.0: hreflang (F-IDX-02), wyniki rozszerzone (F-SCH-02; słownik
    // schema.org tylko, jeśli użytkownik go wczytał), dostępność (F-A11Y-01).
    const hreflang = S.Hreflang.analyze({ pageUrl: scan.url, html: meta.hreflang, header: http && http.headers ? http.headers.hreflang : [], canonical: canonical.effective });
    const ret = P.hreflangReturnFor(scan);
    if (ret && ret.findings) hreflang.findings = hreflang.findings.concat(ret.findings);
    // v1.6.0 (F-09 a, b, c, f): języki strony (html lang / Content-Language / og:locale / treść) i hreflang w mapie witryny.
    const metaOf = (pred) => ((scan.metas || []).find(pred) || {}).content || null;
    const hdrLang = http && http.headers ? ((http.headers.list || []).find((x) => x.name === 'content-language') || {}).value || null : null;
    const i18n = S.Hreflang.i18n({
      pageLang: scan.lang,
      contentLanguage: hdrLang || metaOf((m) => String(m.httpEquiv || '').toLowerCase() === 'content-language'),
      ogLocale: metaOf((m) => String(m.property || '').toLowerCase() === 'og:locale'),
      selfCode: hreflang.selfCode,
      sample: scan.aeo ? scan.aeo.sample : '',
    });
    hreflang.findings = hreflang.findings.concat(i18n.findings.filter((f) => f.id === 'hreflang-self-lang'));
    i18n.findings = i18n.findings.filter((f) => f.id !== 'hreflang-self-lang');
    const sm = P.sitemapFor ? P.sitemapFor(scan) : null;
    if (sm && sm.found && sm.found.entry && sm.found.entry.alternates) {
      hreflang.sitemap = S.Hreflang.sitemapCompare({ alternates: sm.found.entry.alternates, entries: hreflang.entries });
      hreflang.findings = hreflang.findings.concat(hreflang.sitemap.findings);
    }
    return {
      scan,
      meta,
      social: S.Social.analyze(scan, meta),
      headings,
      links: S.Links.analyze(scan, { ignoreTracking: P.state.ignoreTracking }),
      images,
      schema,
      rich: S.RichResults.validate(schema, S.SchemaVocab || null, { visible: P.richVisible ? P.richVisible(scan) : null }),
      hreflang,
      i18n,
      a11y: S.A11y.analyze(P.state.a11yFacts, { images, headings }),
      canonical,
      indexing: S.Indexability.evaluate({ scan, meta, http, canonical }),
      url: S.UrlHygiene.analyze(scan.url, canonical.effective),
      http: http ? { findings: http.redirects.findings } : { findings: [] },
      // v0.6.0 (ADV): pełny łańcuch przekierowań nawigacji (F-HTTP-03).
      hops: (P.hopsFor && P.hopsFor(scan)) || { findings: [] },
      scope: scopedParts(scan),
      frameworks: scan.frameworks || [],
      // v1.1.0: problemy z zakładek Zasoby / Cache / Ciasteczka (dane tylko po ich odczycie).
      resources: { findings: P.resFor && P.resFor() ? P.resFor().analysis.findings : [] },
      cache: { findings: P.cacheFor && P.cacheFor() ? P.cacheFor().analysis.findings : [] },
      cookies: { findings: P.cookiesFor && P.cookiesFor() ? P.cookiesFor().analysis.findings : [] },
    };
  };

  // Id elementów z zakresu — po każdym skanie (nowe id) i po zmianie zakresu.
  P.refreshScopeIds = async function refreshScopeIds() {
    const sc = P.state.scope;
    if (!sc) return null;
    const res = await P.sendToTab({ type: P.MSG.SCOPE_IDS, selector: sc.selector }, 0);
    sc.found = !!(res && res.ok && res.found);
    sc.ids = new Set(sc.found ? res.ids : []);
    return sc;
  };

  // Przelicza analizę na tym samym skanie (np. po pobraniu danych HTTP) i
  // odświeża wszystkie zakładki.
  P.rebuildAnalysis = function rebuildAnalysis() {
    const st = P.state;
    if (!st.scan || !st.analysis) return null;
    const { tabId, at } = st.analysis;
    st.analysis = Object.assign(P.buildAnalysis(st.scan), { tabId, at });
    P.renderViews(st.analysis);
    if (P.sendBadgeValues) P.sendBadgeValues(); // v1.7.0: po HTTP, zmianie progów / ustawień (audyt i długości przeliczone)
    return st.analysis;
  };

  // Wszystkie findings z modułów, posortowane: błędy → ostrzeżenia → info.
  const SEVERITY_ORDER = { error: 0, warning: 1, info: 2 };
  P.allFindings = function allFindings(a) {
    if (!a) return [];
    const list = [];
    for (const [module, part] of Object.entries(a)) {
      if (part && Array.isArray(part.findings)) for (const f of part.findings) list.push(Object.assign({ module }, f));
    }
    return list.sort((x, y) => SEVERITY_ORDER[x.severity] - SEVERITY_ORDER[y.severity]);
  };

  let running = null;
  P.scanHooks = [];

  // Analiza głównej ramki (D-20). Równoległe wywołania dzielą jeden przebieg.
  P.analyze = async function analyze() {
    const st = P.state;
    if (!st.tab || !P.hasAccess()) {
      P.setAnalyzeStatus(P.t('analyzeNoAccess'));
      return null;
    }
    if (running) return running;
    const tabId = st.tab.id;
    running = (async () => {
      st.analyzing = true;
      P.setAnalyzeStatus(P.t('analyzeRunning'));
      if (!st.contentReady) st.contentReady = await P.injectContent(tabId, 0);
      if (st.highlighted) await P.clearHighlight();
      const res = st.contentReady ? await P.sendToTab({ type: P.MSG.SCAN_PAGE, frameId: 0 }, 0) : null;
      if (!st.tab || st.tab.id !== tabId) return null; // karta zmieniła się w trakcie
      if (!res || !res.ok || !res.scan) {
        P.setAnalyzeStatus(P.t('analyzeFailed'));
        return null;
      }
      st.scan = res.scan;
      // v1.6.2 (WU-04): PDF, obraz, JSON itp. — analiza on-page nie ma zastosowania; zostaje „Sprawdź HTTP” (status, X-Robots-Tag).
      const ct = String(res.scan.contentType || '').toLowerCase().split(';')[0].trim();
      st.nonHtml = ct && ct !== 'text/html' && ct !== 'application/xhtml+xml' ? ct : null;
      if (st.nonHtml) {
        st.analysis = null;
        st.text = null;
        if (P.showChangedBar) P.showChangedBar(null);
        P.setAnalyzeStatus(P.t('analyzeNonHtml', st.nonHtml));
        return null;
      }
      if (P.showChangedBar) P.showChangedBar(null);
      st.text = null; // id bloków tekstu należały do poprzedniego skanu
      // v0.5.0: lokalne odczyty DOM po skanie (dostępność, reguły użytkownika) —
      // przed zbudowaniem analizy, żeby audyt miał komplet danych.
      for (const hook of P.scanHooks) {
        try {
          await hook(tabId);
        } catch {
          /* hook nie może zatrzymać analizy */
        }
      }
      if (st.scope) await P.refreshScopeIds();
      st.analysis = Object.assign(P.buildAnalysis(res.scan), { tabId, at: Date.now() });
      P.renderViews(st.analysis);
      const settled = res.scan.settle;
      P.setAnalyzeStatus(P.t('analyzeDone', res.scan.domNodes, res.scan.durationMs) + (settled && settled.changed && settled.changed.length ? ` ${P.t('analyzeSettled', settled.waitedMs)}` : ''));
      P.sendAnalysisBadge();
      if (P.sendBadgeValues) P.sendBadgeValues(); // v1.7.0: plakietka z dwiema wartościami z Ustawień
      return st.analysis;
    })();
    let analysis = null;
    try {
      analysis = await running;
    } finally {
      running = null;
      st.analyzing = false;
    }
    // D-32: automatyczne pobranie (same-origin) tylko po włączeniu w Ustawieniach.
    if (analysis && P.runHttpCheck && !P.httpFor(analysis.scan) && (await P.Storage.getSettings()).autoFetch) await P.runHttpCheck({ auto: true });
    return analysis;
  };

  /*
   * v1.4.0 (F-HTTP-06, D-145): badge „po analizie” bez trybu zaawansowanego —
   * NI (Googlebot: noindex w meta / X-Robots-Tag / surowym HTML) > CSR (raport
   * „co widzi bot”: H1 albo większość słów dopiero po JS). Decyzję, czy badge
   * w ogóle pokazać (Ustawienia → badgeAnalysis, pierwszeństwo ADV i NOJS),
   * podejmuje service worker.
   */
  P.analysisBadgeCode = function analysisBadgeCode(a) {
    if (!a) return '';
    const g = a.indexing && a.indexing.bots ? a.indexing.bots.find((b) => b.bot.id === 'googlebot') : null;
    if (g && g.reasons.some((r) => /^idx-noindex-(meta|header|js|raw)$/.test(r.code))) return 'NI';
    const ssr = P.ssrFor && P.ssrFor();
    if (ssr && ssr.report && ssr.report.reasons.some((r) => r === 'botRiskH1' || r === 'botRiskWords')) return 'CSR';
    return '';
  };
  P.sendAnalysisBadge = function sendAnalysisBadge() {
    const st = P.state;
    if (!st.tab || !st.analysis || !(st.settings && st.settings.badgeAnalysis)) return;
    try {
      chrome.runtime.sendMessage({ type: P.MSG.BADGE_ANALYSIS, tabId: st.tab.id, url: st.scan ? st.scan.url : st.tab.url, code: P.analysisBadgeCode(st.analysis) }, () => void chrome.runtime.lastError);
    } catch {
      /* SW niedostępny */
    }
  };

  P.resetAnalysis = function resetAnalysis() {
    P.state.nonHtml = null;
    P.state.scan = null;
    P.state.analysis = null;
    P.state.http = null;
    P.state.sitemap = null;
    P.state.pendingOrigins = [];
    P.state.text = null;
    P.state.perf = null;
    P.state.a11yFacts = null;
    P.state.customResults = null;
    P.state.hreflangReturn = null;
    if (P.state.linkStatus && P.state.linkStatus.queue) P.state.linkStatus.queue.cancel();
    P.state.linkStatus = null;
    P.state.scope = null; // zakres elementu dotyczy jednej strony
    setHighlighted(null);
    pending.clear();
    for (const view of Object.values(P.views)) view.clear();
    P.setAnalyzeStatus('');
    if (P.showChangedBar) P.showChangedBar(null);
    if (P.refreshNav) P.refreshNav();
    if (P.renderTodo) P.renderTodo(null);
  };

  P.setAnalyzeStatus = function setAnalyzeStatus(text) {
    if (P.els.analyzeStatus) P.els.analyzeStatus.textContent = text || '';
    // ON-04: „Analizuj” przed pierwszą analizą, „Analizuj ponownie” po niej; bez dostępu nieaktywny.
    const btn = P.els.btnAnalyze;
    if (btn) {
      btn.textContent = P.t(P.state.analysis ? 'btnAnalyze' : 'btnAnalyzeFirst');
      btn.disabled = !P.hasAccess();
    }
    if (P.refreshEmptyStates) P.refreshEmptyStates();
  };

  // ---------- Podświetlenia na stronie (content/highlighter.js) ----------

  // Napisy legendy nakładki (✕ na stronie, PG-01) — content script nie ma strings.js.
  P.overlayUi = (group) => ({ title: P.t('overlayLegendTitle', P.overlayLabel(group)), close: P.t('overlayOff') });
  P.overlayLabel = function overlayLabel(group) {
    if (group === 'findings') return P.t('findingsTitle');
    const view = P.GROUP_VIEWS[group];
    return view && P.VIEW_META && P.VIEW_META[view] ? P.t(P.VIEW_META[view][1]) : group;
  };

  // opts.legend (v1.5.0, F-12): legenda kolorów z panelu [{kind, text}] — inaczej z etykiet pozycji.
  P.highlight = async function highlight(group, items, opts = {}) {
    const msg = { type: P.MSG.HIGHLIGHT, group, items, ui: P.overlayUi(group) };
    if (Array.isArray(opts.legend) && opts.legend.length) msg.legend = opts.legend;
    const res = await P.sendToTab(msg, 0);
    if (res && res.ok) {
      if (P.state.highlighted && P.state.highlighted !== group) await P.sendToTab({ type: P.MSG.CLEAR_HIGHLIGHT, group: P.state.highlighted }, 0);
      setHighlighted(group);
    }
    return res;
  };

  P.clearHighlight = async function clearHighlight() {
    setHighlighted(null);
    return P.sendToTab({ type: P.MSG.CLEAR_HIGHLIGHT }, 0);
  };

  // Jedna grupa podświetleń naraz; zakładki aktualizują swoje przełączniki,
  // pasek „Nakładka: … ✕” w panelu pokazuje aktywną grupę (PG-01).
  function setHighlighted(group) {
    P.state.highlighted = group;
    for (const view of Object.values(P.views)) if (view.onHighlight) view.onHighlight(group);
    const bar = P.els.overlayBar;
    if (bar) {
      P.show(bar, !!group);
      if (P.els.overlayBarText) P.els.overlayBarText.textContent = group ? P.t('overlayActive', P.overlayLabel(group)) : '';
    }
  }
  P.setHighlighted = setHighlighted;

  // Nakładkę zamknięto na stronie (✕ w legendzie albo Esc) — sam stan panelu, bez wiadomości.
  P.onOverlayCleared = function onOverlayCleared() {
    if (P.state.highlighted) setHighlighted(null);
  };

  P.scrollToElement = function scrollToElement(id) {
    return P.sendToTab({ type: P.MSG.SCROLL_TO_ELEMENT, id }, 0);
  };

  // Klik w etykietę na stronie → zakładka grupy, przewinięcie i mignięcie
  // wiersza z data-el-id.
  P.GROUP_VIEWS = {};
  P.onOverlayClick = function onOverlayClick(message) {
    const view = P.GROUP_VIEWS[message.group];
    if (view) P.switchView(view);
    const v = P.views[P.state.view];
    if (v && v.reveal) v.reveal(message.id, message.group); // np. właściwa strona tabeli
    const sec = document.getElementById(`view-${P.state.view}`);
    const row = sec && [...sec.querySelectorAll('[data-el-id]')].find((n) => n.dataset.elId === message.id);
    if (!row) return false;
    if (row.scrollIntoView) row.scrollIntoView({ block: 'center' });
    row.classList.remove('ion-flash');
    void row.offsetWidth;
    row.classList.add('ion-flash');
    return true;
  };

  // Lista findings (ikona wagi + komunikat ze strings.js). Klik w finding
  // wskazujący elementy → podświetlenie ich na stronie i przewinięcie.
  const SEVERITY_ICON = { error: '⛔', warning: '⚠️', info: 'ℹ️' };
  /*
   * opts.related (v1.4.1, U-23, D-156): problemy z innych kart TEGO SAMEGO
   * widoku. Gdy ta lista jest pusta, a w widoku są błędy lub ostrzeżenia,
   * zamiast „✅ Brak wykrytych problemów” pokazujemy zdanie o zakresie karty
   * (opts.scopeKey) — bez sprzecznego „wszystko OK”.
   */
  /*
   * v1.6.1 (WU-05): „✅ Brak wykrytych problemów” wolno pokazać tylko wtedy, gdy CAŁA karta nie ma błędów ani ostrzeżeń.
   * Każde wywołanie renderFindings sprawdza kartę i podmienia takie wspólne zdanie na zakresowe („Brak uwag w tej sekcji.”).
   */
  const BAD_SEL = '.ion-finding.error, .ion-finding.warning, .ion-badge.err, .ion-badge.warn, .ion-row-warn';
  P.reconcileNone = function reconcileNone(from) {
    const card = from && from.closest && from.closest('.ion-card');
    if (!card) return;
    const bad = !!card.querySelector(BAD_SEL);
    for (const p of card.querySelectorAll('p[data-none="1"]')) {
      if (bad) p.textContent = P.t('findingsNoneSection');
      else p.textContent = P.t('findingsNone');
    }
  };

  P.renderFindings = function renderFindings(container, findings, opts = {}) {
    container.textContent = '';
    if (!findings.length) {
      const ok = document.createElement('p');
      ok.className = 'ion-muted';
      const elsewhere = opts.elsewhere || (opts.related || []).some((f) => f && (f.severity === 'error' || f.severity === 'warning'));
      ok.textContent = opts.noneKey ? P.t(opts.noneKey) : elsewhere && opts.scopeKey ? P.t(opts.scopeKey) : P.t('findingsNone');
      if (!opts.noneKey && !(elsewhere && opts.scopeKey)) ok.dataset.none = '1';
      container.appendChild(ok);
      P.reconcileNone(container);
      return;
    }
    const ul = document.createElement('ul');
    ul.className = 'ion-findings';
    for (const f of findings) {
      const li = document.createElement('li');
      li.className = `ion-finding ${f.severity}`;
      li.append(P.severityIcon(f.severity), ` ${P.t(f.msgKey, ...f.params)}`);
      if (f.elementIds && f.elementIds.length) {
        li.title = P.t('findingShowOnPage');
        P.makeClickable(li, async () => {
          await P.highlight('findings', f.elementIds.map((id) => ({ id, label: P.t('findingLabel'), kind: f.severity })));
          await P.scrollToElement(f.elementIds[0]);
        });
      }
      ul.appendChild(li);
    }
    container.appendChild(ul);
    P.reconcileNone(container);
  };

  // Schowek (przyciski „Kopiuj”); status w elemencie `statusEl`.
  P.copyText = async function copyText(text, statusEl) {
    try {
      await navigator.clipboard.writeText(text);
      if (statusEl) statusEl.textContent = P.t('copied');
      if (IonSEO.Rating) IonSEO.Rating.success();
      return true;
    } catch {
      if (statusEl) statusEl.textContent = P.t('copyFailed');
      return false;
    }
  };

  // v1.5.1 (D-191): podpowiedź elementu klikalnego — klucz strings.js + podstawienia (shared/tooltip.js).
  P.tip = (node, key, ...args) => (IonSEO.Tooltip ? IonSEO.Tooltip.set(node, key, ...args) : node);

  P.el = function el(tag, className, text) {
    const n = document.createElement(tag);
    if (className) n.className = className;
    // v1.6.3 (WU-12): tytuł karty to nagłówek w drzewie dostępności (nawigacja po nagłówkach w czytniku ekranu).
    if (className && /(?:^|\s)ion-card-title(?:\s|$)/.test(className)) {
      n.setAttribute('role', 'heading');
      n.setAttribute('aria-level', '2');
    }
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };

  // Ikona stanu (emoji) ukryta przed czytnikiem ekranu + słowo stanu dla czytnika
  // („błąd”, „OK”…), żeby stan nie był przekazywany wyłącznie ikoną i kolorem.
  P.statusIcon = function statusIcon(icon, label, className) {
    const box = P.el('span', className || null);
    const i = P.el('span', null, icon);
    i.setAttribute('aria-hidden', 'true');
    box.append(i, P.el('span', 'ion-sr-only', `${label}: `));
    return box;
  };
  const SEVERITY_LABEL = { error: 'sevError', warning: 'sevWarning', info: 'sevInfo' };
  P.severityIcon = (severity) => P.statusIcon(SEVERITY_ICON[severity] || '', P.t(SEVERITY_LABEL[severity] || 'sevInfo'));

  // Element klikalny także z klawiatury (Tab + Enter/Spacja): wiersze nagłówków,
  // findings, wiersze tabel, oś czasu. Wiersz tabeli zachowuje rolę wiersza.
  // v1.5.1 (D-191): tipKey = podpowiedź „co się stanie” (klucz strings.js), jeśli wiersz nie ma własnego title.
  P.makeClickable = function makeClickable(node, handler, tipKey) {
    node.classList.add('ion-clickable');
    if (tipKey && !node.dataset.tip && !node.hasAttribute('title')) P.tip(node, tipKey);
    node.tabIndex = 0;
    if (node.tagName !== 'TR') node.setAttribute('role', 'button');
    node.addEventListener('click', handler);
    node.addEventListener('keydown', (e) => {
      if (e.target !== node || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      handler(e);
    });
    return node;
  };

  // Komunikat w pasku pod zakładkami (akcje PPM). Tylko textContent.
  P.setNotice = function setNotice(text, url) {
    const { menuNotice, menuNoticeText, menuNoticeUrl } = P.els;
    if (!menuNotice) return;
    menuNoticeText.textContent = text || '';
    menuNoticeUrl.textContent = url ? P.t('actionUrlLabel', url) : '';
    P.show(menuNoticeUrl, !!url);
    P.show(menuNotice, !!text);
  };
})(window);
