/*
 * Ion SEO — punkt wejścia panelu bocznego (i trybu pełnej karty ⤢):
 * bootstrap, bramka prywatności, ustalenie karty docelowej, baner dostępu.
 * Wzorzec: IonScrape (popup/popup.js). Logika zakładek: popup/modules/*.
 *
 * Panel jest związany z OKNEM, nie z kartą: kartę docelową dostaje z
 * SET_TARGET_TAB (background.js) albo — w pełnej karcie — z ?tabId=, który
 * celowo NIE zmienia się przy przełączaniu kart.
 *
 * Dostęp (decyzja Q1): stała zgoda na domenę → 'granted'; brak zgody, ale
 * świeży grant activeTab z kliknięcia ikony/PPM → 'temporary' (jednorazowa
 * analiza bez pytania o zgodę); w innym wypadku baner „Zezwól”.
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { MSG, Storage, Permissions, state, els, t } = P;

  state.pinnedTabId = (() => {
    const raw = new URLSearchParams(location.search).get('tabId');
    const n = raw ? parseInt(raw, 10) : NaN;
    return Number.isFinite(n) ? n : null;
  })();

  P.ready = new Promise((resolve) => {
    P.__resolveReady = resolve;
  });

  document.addEventListener('DOMContentLoaded', async () => {
    const settings = await Storage.getSettings();
    state.settings = settings;
    IonSEO.setLang(settings.lang);
    document.documentElement.lang = settings.lang;
    P.applyTheme(settings.theme); // v1.0.1: tryb ciemny (A11-02)

    const mainSlot = IonLayout.init({
      title: t('appTitle'),
      fullscreenSearch: () => (state.tab ? `?tabId=${state.tab.id}` : ''),
      settingsButton: true, // v1.0.1: ⚙ w nagłówku (IA-06, IS-01)
      // Przełącznik języka w stopce: panel rysuje się od nowa w wybranym języku.
      onLangChange: async (lang) => {
        await Storage.updateSettings({ lang });
        location.reload();
      },
    });

    if (await Storage.isPrivacyAccepted()) {
      IonSEO.Rating.touch();
      await startApp(mainSlot);
    } else {
      renderPrivacyGate(mainSlot, () => startApp(mainSlot));
    }
  });

  function renderPrivacyGate(mainSlot, onAccept) {
    mainSlot.textContent = '';
    mainSlot.appendChild(document.getElementById('privacy-template').content.cloneNode(true));
    IonSEO.applyStrings(mainSlot);
    mainSlot.querySelector('#btn-privacy-accept').addEventListener('click', async () => {
      await Storage.setPrivacyAccepted();
      state.showIntro = true; // ON-05: karta „Jak zacząć” raz, zaraz po bramce
      // v1.6.3 (WU-13): bramka zaakceptowana bez dostępu do karty albo panel zamknięty zaraz po niej — karta „Jak zacząć”
      // wraca przy kolejnych otwarciach (do „Nie pokazuj więcej” albo pierwszej analizy z widoczną kartą).
      // v1.8.0 (D-272): karta „Włącz pełne możliwości” — do decyzji (włącz / „Na razie pomiń”).
      await Storage.updateNav((n) => Object.assign({}, n, { introPending: true, fullPending: true }));
      await onAccept();
      // Przycisk zniknął razem z bramką — fokus na nagłówek ekranu braku dostępu (jeśli jest), inaczej na ☰ Narzędzia; nigdy <body>.
      const gateTitle = document.body.classList.contains('ion-no-access') ? document.querySelector('.ion-gate-title') : null;
      const nav = document.getElementById('btn-launcher');
      if (gateTitle) gateTitle.focus();
      else if (nav) nav.focus();
    });
    const title = mainSlot.querySelector('.ion-privacy-gate h2');
    if (title) title.focus();
    P.__resolveReady('privacy-gate');
  }

  function cacheElements() {
    Object.assign(els, {
      accessBanner: P.qs('#access-banner'),
      menuNotice: P.qs('#menu-notice'),
      menuNoticeText: P.qs('#menu-notice-text'),
      menuNoticeUrl: P.qs('#menu-notice-url'),
      overviewUrl: P.qs('#overview-url'),
      overviewAccess: P.qs('#overview-access'),
      btnAnalyze: P.qs('#btn-analyze'),
      analyzeStatus: P.qs('#analyze-status'),
      overviewResults: P.qs('#overview-results'),
      overviewSummary: P.qs('#overview-summary'),
      serpPreview: P.qs('#serp-preview'),
      overviewFindings: P.qs('#overview-findings'),
      // v1.4.3 (D-166): układ Przeglądu — tryb „Dostosuj”, pasek krytyczny, pusty stan
      btnOverviewCustomize: P.qs('#btn-overview-customize'),
      overviewCustomize: P.qs('#overview-customize'),
      btnOverviewCustomizeDone: P.qs('#btn-overview-customize-done'),
      overviewEditor: P.qs('#overview-editor'),
      overviewCritical: P.qs('#overview-critical'),
      overviewCriticalText: P.qs('#overview-critical-text'),
      btnOverviewCriticalShow: P.qs('#btn-overview-critical-show'),
      overviewEmpty: P.qs('#overview-empty'),
      headingsPlaceholder: P.qs('#headings-placeholder'),
      headingsResults: P.qs('#headings-results'),
      headingsCounts: P.qs('#headings-counts'),
      btnHeadingsHighlight: P.qs('#btn-headings-highlight'),
      btnHeadingsCopyMd: P.qs('#btn-headings-copy-md'),
      btnHeadingsCopyTsv: P.qs('#btn-headings-copy-tsv'),
      headingsStatus: P.qs('#headings-status'),
      headingsFindings: P.qs('#headings-findings'),
      headingsTree: P.qs('#headings-tree'),
      headingsEmpty: P.qs('#headings-empty'),
      headingsTruncated: P.qs('#headings-truncated'),
      btnCopySummaryMd: P.qs('#btn-copy-summary-md'),
      exportStatus: P.qs('#export-status'),
      linksPlaceholder: P.qs('#links-placeholder'),
      linksResults: P.qs('#links-results'),
      linksChips: P.qs('#links-chips'),
      linksFindings: P.qs('#links-findings'),
      linksHlKind: P.qs('#links-hl-kind'),
      btnLinksHighlight: P.qs('#btn-links-highlight'),
      linksStatus: P.qs('#links-status'),
      linksFilter: P.qs('#links-filter'),
      linksSection: P.qs('#links-section'),
      linksSearch: P.qs('#links-search'),
      linksCount: P.qs('#links-count'),
      linksTable: P.qs('#links-table'),
      linksTruncated: P.qs('#links-truncated'),
      dupIgnoreTracking: P.qs('#dup-ignore-tracking'),
      dupFilter: P.qs('#dup-filter'),
      dupCount: P.qs('#dup-count'),
      dupList: P.qs('#dup-list'),
      linksAnchors: P.qs('#links-anchors'),
      imagesPlaceholder: P.qs('#images-placeholder'),
      imagesResults: P.qs('#images-results'),
      imagesChips: P.qs('#images-chips'),
      imagesWeight: P.qs('#images-weight'),
      imagesFindings: P.qs('#images-findings'),
      imagesHlKind: P.qs('#images-hl-kind'),
      btnImagesHighlight: P.qs('#btn-images-highlight'),
      imagesStatus: P.qs('#images-status'),
      imagesFilter: P.qs('#images-filter'),
      imagesCount: P.qs('#images-count'),
      imagesTable: P.qs('#images-table'),
      imagesTruncated: P.qs('#images-truncated'),
      btnImagesBg: P.qs('#btn-images-bg'),
      imagesBgStatus: P.qs('#images-bg-status'),
      imagesBgTable: P.qs('#images-bg-table'),
      schemaPlaceholder: P.qs('#schema-placeholder'),
      schemaResults: P.qs('#schema-results'),
      schemaTypes: P.qs('#schema-types'),
      schemaFindings: P.qs('#schema-findings'),
      schemaStatus: P.qs('#schema-status'),
      schemaJsonld: P.qs('#schema-jsonld'),
      schemaMicrodata: P.qs('#schema-microdata'),
      schemaRdfa: P.qs('#schema-rdfa'),
      socialFindings: P.qs('#social-findings'),
      socialCard: P.qs('#social-card'),
      btnOgImage: P.qs('#btn-og-image'),
      ogImageInfo: P.qs('#og-image-info'),
      socialOg: P.qs('#social-og'),
      socialTwitter: P.qs('#social-twitter'),
      btnOverviewHttp: P.qs('#btn-overview-http'),
      btnHttpCheck: P.qs('#btn-http-check'),
      httpStatus: P.qs('#http-status'),
      httpPlaceholder: P.qs('#http-placeholder'),
      httpResults: P.qs('#http-results'),
      httpDoc: P.qs('#http-doc'),
      httpFindings: P.qs('#http-findings'),
      httpRedirects: P.qs('#http-redirects'),
      httpCdn: P.qs('#http-cdn'),
      httpHeaders: P.qs('#http-headers'),
      indexingPlaceholder: P.qs('#indexing-placeholder'),
      indexingResults: P.qs('#indexing-results'),
      btnIdxCheck: P.qs('#btn-idx-check'),
      idxPartial: P.qs('#idx-partial'),
      idxStatus: P.qs('#idx-status'),
      idxVerdicts: P.qs('#idx-verdicts'),
      idxPermissionCard: P.qs('#idx-permission-card'),
      idxPermissionText: P.qs('#idx-permission-text'),
      btnIdxAllow: P.qs('#btn-idx-allow'),
      idxDirectives: P.qs('#idx-directives'),
      idxCanonical: P.qs('#idx-canonical'),
      idxCanonicalFindings: P.qs('#idx-canonical-findings'),
      ovHttpStatus: P.qs('#ov-http-status'),
      idxRobots: P.qs('#idx-robots'),
      idxRobotsTester: P.qs('#idx-robots-tester'),
      robotsTestPath: P.qs('#robots-test-path'),
      robotsTestBot: P.qs('#robots-test-bot'),
      btnRobotsTest: P.qs('#btn-robots-test'),
      robotsTestResult: P.qs('#robots-test-result'),
      idxRobotsRawWrap: P.qs('#idx-robots-raw-wrap'),
      idxRobotsRaw: P.qs('#idx-robots-raw'),
      btnSitemapCheck: P.qs('#btn-sitemap-check'),
      idxSitemapStatus: P.qs('#idx-sitemap-status'),
      idxSitemap: P.qs('#idx-sitemap'),
      idxGeo: P.qs('#idx-geo'),
      idxUrl: P.qs('#idx-url'),
      changedBar: P.qs('#changed-bar'),
      changedText: P.qs('#changed-text'),
      btnChangedReanalyze: P.qs('#btn-changed-reanalyze'),
      scopeBar: P.qs('#scope-bar'),
      scopeText: P.qs('#scope-text'),
      btnScopeClear: P.qs('#btn-scope-clear'),
      contentPlaceholder: P.qs('#content-placeholder'),
      contentResults: P.qs('#content-results'),
      contentScope: P.qs('#content-scope'),
      contentStatus: P.qs('#content-status'),
      contentStats: P.qs('#content-stats'),
      contentHidden: P.qs('#content-hidden'),
      ngramWidget: P.qs('#ngram-widget'),
      ngramStatus: P.qs('#ngram-status'),
      btnMdCopy: P.qs('#btn-md-copy'),
      btnMdDownload: P.qs('#btn-md-download'),
      mdStatus: P.qs('#md-status'),
      mdPreview: P.qs('#md-preview'),
      btnElScope: P.qs('#btn-el-scope'),
      elSsr: P.qs('#el-ssr'),
      btnElSsr: P.qs('#btn-el-ssr'),
      renderPlaceholder: P.qs('#render-placeholder'),
      renderResults: P.qs('#render-results'),
      btnSsrRun: P.qs('#btn-ssr-run'),
      ssrVariant: P.qs('#ssr-variant'),
      btnSsrSecond: P.qs('#btn-ssr-second'),
      btnSsrAllow: P.qs('#btn-ssr-allow'),
      ssrSecondNote: P.qs('#ssr-second-note'),
      ssrStatus: P.qs('#ssr-status'),
      ssrOutput: P.qs('#ssr-output'),
      ssrUnreliable: P.qs('#ssr-unreliable'),
      ssrSource: P.qs('#ssr-source'),
      ssrWarnings: P.qs('#ssr-warnings'),
      ssrScopeNote: P.qs('#ssr-scope-note'),
      ssrChips: P.qs('#ssr-chips'),
      ssrMetrics: P.qs('#ssr-metrics'),
      ssrKinds: P.qs('#ssr-kinds'),
      ssrLegend: P.qs('#ssr-legend'),
      ssrHlFilter: P.qs('#ssr-hl-filter'),
      btnSsrHighlight: P.qs('#btn-ssr-highlight'),
      ssrHlStatus: P.qs('#ssr-hl-status'),
      ssrBot: P.qs('#ssr-bot'),
      btnBotCopyMd: P.qs('#btn-bot-copy-md'),
      btnBotMd: P.qs('#btn-bot-md'),
      botStatus: P.qs('#bot-status'),
      ssrFilterOrigin: P.qs('#ssr-filter-origin'),
      ssrFilterKind: P.qs('#ssr-filter-kind'),
      ssrSearch: P.qs('#ssr-search'),
      ssrCount: P.qs('#ssr-count'),
      ssrTable: P.qs('#ssr-table'),
      ssrFramework: P.qs('#ssr-framework'),
      ssrDiffStatus: P.qs('#ssr-diff-status'),
      ssrDiff: P.qs('#ssr-diff'),
      btnSsrSource: P.qs('#btn-ssr-source'),
      ssrSourceFind: P.qs('#ssr-source-find'),
      btnSsrFind: P.qs('#btn-ssr-find'),
      ssrSourceStatus: P.qs('#ssr-source-status'),
      ssrSourceView: P.qs('#ssr-source-view'),
      btnSsrSandbox: P.qs('#btn-ssr-sandbox'),
      ssrSandbox: P.qs('#ssr-sandbox'),
      btnElMd: P.qs('#btn-el-md'),
      networkPlaceholder: P.qs('#network-placeholder'),
      networkResults: P.qs('#network-results'),
      btnNetAnalyze: P.qs('#btn-net-analyze'),
      btnNetLive: P.qs('#btn-net-live'),
      btnNetRecord: P.qs('#btn-net-record'),
      btnNetStop: P.qs('#btn-net-stop'),
      netNoHooks: P.qs('#net-no-hooks'),
      netSaveBodies: P.qs('#net-save-bodies'),
      netLiveState: P.qs('#net-live-state'),
      netStatus: P.qs('#net-status'),
      netOutput: P.qs('#net-output'),
      netSummary: P.qs('#net-summary'),
      netReconstructBox: P.qs('#net-reconstruct-box'),
      netReconstructList: P.qs('#net-reconstruct-list'),
      btnNetReconstruct: P.qs('#btn-net-reconstruct'),
      btnNetAllowOrigins: P.qs('#btn-net-allow-origins'),
      netStoredNote: P.qs('#net-stored-note'),
      netFilterKind: P.qs('#net-filter-kind'),
      netOnlyUsed: P.qs('#net-only-used'),
      netSearch: P.qs('#net-search'),
      netCount: P.qs('#net-count'),
      netTable: P.qs('#net-table'),
      netDetail: P.qs('#net-detail'),
      netHlStatus: P.qs('#net-hl-status'),
      netMapFilter: P.qs('#net-map-filter'),
      netMapCount: P.qs('#net-map-count'),
      netMapTable: P.qs('#net-map-table'),
      netTimeline: P.qs('#net-timeline'),
      netExportBodies: P.qs('#net-export-bodies'),
      // v0.4.0 — wydajność, statusy linków, lista URL, PPM „Sprawdź ten link/obraz”
      perfPlaceholder: P.qs('#perf-placeholder'),
      perfResults: P.qs('#perf-results'),
      btnPerfMeasure: P.qs('#btn-perf-measure'),
      perfStatus: P.qs('#perf-status'),
      perfOutput: P.qs('#perf-output'),
      perfMetrics: P.qs('#perf-metrics'),
      perfFindings: P.qs('#perf-findings'),
      btnPerfLcp: P.qs('#btn-perf-lcp'),
      btnPerfCls: P.qs('#btn-perf-cls'),
      perfHlStatus: P.qs('#perf-hl-status'),
      perfResChips: P.qs('#perf-res-chips'),
      btnPerfResOpen: P.qs('#btn-perf-res-open'),
      perfPsi: P.qs('#perf-psi'),
      lstScope: P.qs('#lst-scope'),
      lstConcurrency: P.qs('#lst-concurrency'),
      btnLstRun: P.qs('#btn-lst-run'),
      btnLstStop: P.qs('#btn-lst-stop'),
      lstStatus: P.qs('#lst-status'),
      lstPermission: P.qs('#lst-permission'),
      lstPermissionText: P.qs('#lst-permission-text'),
      lstConsent: P.qs('#lst-consent'),
      lstGranted: P.qs('#lst-granted'),
      btnLstAllow: P.qs('#btn-lst-allow'),
      lstOutput: P.qs('#lst-output'),
      lstChips: P.qs('#lst-chips'),
      lstFindings: P.qs('#lst-findings'),
      lstFilter: P.qs('#lst-filter'),
      lstTable: P.qs('#lst-table'),
      batchInput: P.qs('#batch-input'),
      batchFile: P.qs('#batch-file'),
      btnBatchParse: P.qs('#btn-batch-parse'),
      batchParseInfo: P.qs('#batch-parse-info'),
      batchRejected: P.qs('#batch-rejected'),
      batchPermission: P.qs('#batch-permission'),
      batchPermissionText: P.qs('#batch-permission-text'),
      batchConsent: P.qs('#batch-consent'),
      batchGranted: P.qs('#batch-granted'),
      btnBatchAllow: P.qs('#btn-batch-allow'),
      batchConcurrency: P.qs('#batch-concurrency'),
      batchDelay: P.qs('#batch-delay'),
      btnBatchStart: P.qs('#btn-batch-start'),
      btnBatchPause: P.qs('#btn-batch-pause'),
      btnBatchResume: P.qs('#btn-batch-resume'),
      btnBatchStop: P.qs('#btn-batch-stop'),
      btnBatchRetry: P.qs('#btn-batch-retry'),
      batchProgress: P.qs('#batch-progress'),
      batchResultsCard: P.qs('#batch-results-card'),
      batchChips: P.qs('#batch-chips'),
      batchFilter: P.qs('#batch-filter'),
      batchTable: P.qs('#batch-table'),
      urlcheckCard: P.qs('#urlcheck-card'),
      urlcheckTitle: P.qs('#urlcheck-title'),
      urlcheckUrl: P.qs('#urlcheck-url'),
      urlcheckStatus: P.qs('#urlcheck-status'),
      urlcheckResult: P.qs('#urlcheck-result'),
      urlcheckOnpage: P.qs('#urlcheck-onpage'),
      urlcheckTraceNote: P.qs('#urlcheck-trace-note'),
      btnUrlcheckAllow: P.qs('#btn-urlcheck-allow'),
      btnUrlcheckAgain: P.qs('#btn-urlcheck-again'),
      // v0.5.0 — audyt, dostępność, raport, migawki, hreflang, wyniki rozszerzone, narzędzia
      auditPlaceholder: P.qs('#audit-placeholder'),
      auditResults: P.qs('#audit-results'),
      auditProfile: P.qs('#audit-profile'),
      auditScore: P.qs('#audit-score'),
      auditCats: P.qs('#audit-cats'),
      auditFilter: P.qs('#audit-filter'),
      auditList: P.qs('#audit-list'),
      auditStatus: P.qs('#audit-status'),
      auditVersion: P.qs('#audit-version'),
      a11yList: P.qs('#a11y-list'),
      btnReportOpen: P.qs('#btn-report-open'),
      btnReportHtml: P.qs('#btn-report-html'),
      btnReportMd: P.qs('#btn-report-md'),
      btnReportCopy: P.qs('#btn-report-copy'),
      reportStatus: P.qs('#report-status'),
      btnSnapSave: P.qs('#btn-snap-save'),
      snapStatus: P.qs('#snap-status'),
      snapList: P.qs('#snap-list'),
      snapDiff: P.qs('#snap-diff'),
      // v1.5.0 (F-04): szablon raportu, odbiorca, komentarz; porównanie (F-02 b, F-07); pełny audyt (F-02 c)
      todoFilter: P.qs('#todo-filter'),
      reportTemplate: P.qs('#report-template'),
      reportClient: P.qs('#report-client'),
      reportComment: P.qs('#report-comment'),
      reportBrandNote: P.qs('#report-brand-note'),
      btnReportBrand: P.qs('#btn-report-brand'),
      cmpA: P.qs('#cmp-a'),
      cmpB: P.qs('#cmp-b'),
      cmpOnlyChanges: P.qs('#cmp-only-changes'),
      btnCmpRun: P.qs('#btn-cmp-run'),
      cmpStatus: P.qs('#cmp-status'),
      cmpOutput: P.qs('#cmp-output'),
      cmpExport: P.qs('#cmp-export'),
      btnCmpOpen: P.qs('#btn-cmp-open'),
      btnCmpHtml: P.qs('#btn-cmp-html'),
      btnCmpMd: P.qs('#btn-cmp-md'),
      btnCmpXlsx: P.qs('#btn-cmp-xlsx'),
      btnFullAudit: P.qs('#btn-full-audit'),
      fullAuditSteps: P.qs('#full-audit-steps'),
      fullAuditReqSummary: P.qs('#full-audit-req-summary'),
      fullAuditReqList: P.qs('#full-audit-req-list'),
      fullAuditStatus: P.qs('#full-audit-status'),
      idxHreflang: P.qs('#idx-hreflang'),
      idxHreflangFindings: P.qs('#idx-hreflang-findings'),
      btnHreflangCheck: P.qs('#btn-hreflang-check'),
      hreflangStatus: P.qs('#hreflang-status'),
      hreflangPermission: P.qs('#hreflang-permission'),
      hreflangPermissionText: P.qs('#hreflang-permission-text'),
      hreflangConsent: P.qs('#hreflang-consent'),
      hreflangGranted: P.qs('#hreflang-granted'),
      btnHreflangAllow: P.qs('#btn-hreflang-allow'),
      idxHreflangReturn: P.qs('#idx-hreflang-return'),
      richMeta: P.qs('#rich-meta'),
      btnRichVocab: P.qs('#btn-rich-vocab'),
      btnRichVisible: P.qs('#btn-rich-visible'),
      richFilter: P.qs('#rich-filter'),
      schemaRrt: P.qs('#schema-rrt'),
      richStatus: P.qs('#rich-status'),
      richFindings: P.qs('#rich-findings'),
      schemaRich: P.qs('#schema-rich'),
      toolsPlaceholder: P.qs('#tools-placeholder'),
      toolsResults: P.qs('#tools-results'),
      btnToolsCss: P.qs('#btn-tools-css'),
      toolsOutlineKind: P.qs('#tools-outline-kind'),
      btnToolsOutline: P.qs('#btn-tools-outline'),
      toolsZoom: P.qs('#tools-zoom'),
      toolsZoomValue: P.qs('#tools-zoom-value'),
      btnToolsZoomReset: P.qs('#btn-tools-zoom-reset'),
      toolsStatus: P.qs('#tools-status'),
      btnToolsInfo: P.qs('#btn-tools-info'),
      toolsInfoOut: P.qs('#tools-info-out'),
      toolsInfoSummary: P.qs('#tools-info-summary'),
      toolsMetas: P.qs('#tools-metas'),
      toolsLinks: P.qs('#tools-links'),
      toolsScripts: P.qs('#tools-scripts'),
      toolsStyles: P.qs('#tools-styles'),
      toolsCookies: P.qs('#tools-cookies'),
      elSource: P.qs('#el-source'),
      btnElSource: P.qs('#btn-el-source'),
      selectionDetails: P.qs('#selection-details'),
      selectionEntities: P.qs('#selection-entities'),
      selectionPageNote: P.qs('#selection-page-note'),
      selectionNgrams: P.qs('#selection-ngrams'),
      frameRow: P.qs('#frame-row'),
      frameSelect: P.qs('#frame-select'),
      btnPick: P.qs('#btn-pick'),
      btnPickCancel: P.qs('#btn-pick-cancel'),
      btnGetSelection: P.qs('#btn-get-selection'),
      pickStatus: P.qs('#pick-status'),
      elementCard: P.qs('#element-card'),
      elTag: P.qs('#el-tag'),
      elSelector: P.qs('#el-selector'),
      elXPath: P.qs('#el-xpath'),
      elText: P.qs('#el-text'),
      elAttrs: P.qs('#el-attrs'),
      elSeo: P.qs('#el-seo'),
      elShadowNote: P.qs('#el-shadow-note'),
      copyStatus: P.qs('#copy-status'),
      selectionCard: P.qs('#selection-card'),
      // v0.6.0: tryb zaawansowany (popup/modules/advanced.js)
      advCard: P.qs('#adv-card'),
      advOff: P.qs('#adv-off'),
      advOffText: P.qs('#adv-off-text'),
      btnAdvOptions: P.qs('#btn-adv-options'),
      advOn: P.qs('#adv-on'),
      advSummary: P.qs('#adv-summary'),
      advFindings: P.qs('#adv-findings'),
      advHops: P.qs('#adv-hops'),
      btnAdvRefresh: P.qs('#btn-adv-refresh'),
      advExport: P.qs('#adv-export'),
      urlcheckChain: P.qs('#urlcheck-chain'),
      urlcheckChainSummary: P.qs('#urlcheck-chain-summary'),
      urlcheckChainFindings: P.qs('#urlcheck-chain-findings'),
      urlcheckHops: P.qs('#urlcheck-hops'),
      btnUrlcheckAllowHops: P.qs('#btn-urlcheck-allow-hops'),
      selectionStats: P.qs('#selection-stats'),
      selectionText: P.qs('#selection-text'),
      selectionNote: P.qs('#selection-note'),
      // v1.0.1 — nawigacja, nakładka, Do poprawy, Jak zacząć, Raport (UX-2…UX-8)
      overlayBar: P.qs('#overlay-bar'),
      overlayBarText: P.qs('#overlay-bar-text'),
      btnOverlayOff: P.qs('#btn-overlay-off'),
      overviewTodoCard: P.qs('#overview-todo-card'),
      overviewTodo: P.qs('#overview-todo'),
      btnTodoAll: P.qs('#btn-todo-all'),
      introCard: P.qs('#intro-card'),
      btnIntroClose: P.qs('#btn-intro-close'),
      reportPlaceholder: P.qs('#report-placeholder'),
      reportResults: P.qs('#report-results'),
    });
  }

  // ON-02: puste stany zakładek (zamiast jednego zdania w 11 zakładkach).
  const EMPTY_PLACEHOLDERS = { audit: '#audit-placeholder', report: '#report-placeholder', headings: '#headings-placeholder', links: '#links-placeholder', images: '#images-placeholder', schema: '#schema-placeholder', indexing: '#indexing-placeholder', content: '#content-placeholder', render: '#render-placeholder', network: '#network-placeholder', perf: '#perf-placeholder', tools: '#tools-placeholder', resources: '#resources-placeholder', cache: '#cache-placeholder', cookies: '#cookies-placeholder', privacy: '#privacy-placeholder' };
  function mountEmptyStates() {
    for (const [view, sel] of Object.entries(EMPTY_PLACEHOLDERS)) P.emptyState(P.qs(sel), view);
  }

  /*
   * v1.6.0 (U-17, D-205): zestaw narzędzi przy pierwszym uruchomieniu — w karcie „Jak zacząć”.
   * Domyślnie „Wszystkie” (bez zmian, D-187); wybór zapisuje ten sam stan co Ustawienia → Moduły.
   * Jeśli któryś wyłączany moduł ma już przyznane opcjonalne uprawnienie, zmiana tylko w Ustawieniach
   * (tam oddanie uprawnień i reset reguł DNR — D-102).
   */
  function mountIntroPreset() {
    const box = P.qs('#intro-preset');
    if (!box) return;
    const M = IonSEO.Modules;
    const status = P.qs('#intro-preset-status');
    const buttons = [...box.querySelectorAll('button[data-preset]')];
    const sync = () => {
      const cur = M.presetOf(state.settings || {});
      for (const b of buttons) b.setAttribute('aria-pressed', b.dataset.preset === cur ? 'true' : 'false');
    };
    sync();
    for (const b of buttons) {
      b.addEventListener('click', async () => {
        const modules = M.fromPreset(b.dataset.preset);
        const unused = M.unusedPermissions({ modules });
        const granted = [];
        for (const perm of unused) if (await P.Permissions.containsApi(perm)) granted.push(perm);
        if (granted.length) {
          status.textContent = t('introPresetUseOptions', granted.join(', '));
          return;
        }
        state.settings = await Storage.updateSettings({ modules });
        sync();
        status.textContent = t('introPresetApplied', t(b.dataset.str));
      });
    }
  }

  // v1.6.3 (WU-13): pierwsza analiza przy widocznej karcie „Jak zacząć” kończy „oczekiwanie” (karta zostaje do zamknięcia w tej sesji).
  P.introSeen = function introSeen() {
    if (!els.introCard || els.introCard.classList.contains('ion-hidden') || P.introSeen.done) return;
    P.introSeen.done = true;
    Storage.updateNav((n) => (n.introPending ? Object.assign({}, n, { introPending: false }) : n));
  };

  async function mountIntro() {
    const nav = await Storage.getNav();
    P.show(els.introCard, (!!state.showIntro || nav.introPending === true) && !nav.intro);
    mountIntroPreset();
    els.btnIntroClose.addEventListener('click', async () => {
      P.show(els.introCard, false);
      await Storage.updateNav((n) => Object.assign({}, n, { intro: true, introPending: false }));
      if (els.btnLauncher) els.btnLauncher.focus();
    });
  }

  // Skrót akcji „otwórz panel” przypisany w Chrome (chrome://extensions/shortcuts); '' gdy brak przypisania albo API.
  async function actionShortcut() {
    try {
      if (!chrome.commands || typeof chrome.commands.getAll !== 'function') return '';
      const list = await new Promise((resolve) => chrome.commands.getAll((r) => resolve(r || [])));
      const c = list.find((x) => x.name === '_execute_action');
      return c && c.shortcut ? String(c.shortcut) : '';
    } catch {
      return '';
    }
  }

  async function startApp(mainSlot) {
    mainSlot.textContent = '';
    mainSlot.appendChild(document.getElementById('app-template').content.cloneNode(true));
    IonSEO.applyStrings(mainSlot);
    cacheElements();
    state.actionShortcut = await actionShortcut();
    mountEmptyStates();
    P.bindPickEvents();
    await P.bindOverviewEvents(); // v1.4.3: układ Przeglądu z storage.local przed pierwszym renderem
    P.bindHeadingsEvents();
    P.bindLinksEvents();
    P.bindImagesEvents();
    P.bindSchemaEvents();
    P.bindHttpEvents();
    P.bindIndexingEvents();
    P.bindContentEvents();
    P.bindCompetitorsEvents();
    P.bindRenderEvents();
    await P.bindNetworkEvents();
    P.bindPerfEvents();
    P.bindLinkStatusEvents();
    P.bindBatchEvents();
    P.bindSerpEvents();
    P.bindUrlCheckEvents();
    P.bindAdvancedEvents();
    P.bindHreflangEvents();
    P.bindRichEvents();
    await P.bindAuditEvents();
    P.bindReportEvents();
    P.bindCompareEvents();
    P.bindFullAuditEvents();
    P.bindToolsEvents();
    // v1.1.0: Zasoby, Cache, Ciasteczka, „Wyłącz JS” (elementy cache'owane w modułach).
    P.bindResourcesEvents();
    P.bindCacheEvents();
    P.bindCookiesEvents();
    P.bindJsOffEvents();
    P.bindHarEvents();
  P.bindTechEvents();
    P.bindPrivacyEvents();
    P.bindPrivacyTestEvents();
    P.bindSelectionEvents();
    P.bindExportEvents();
    await P.bindLauncherEvents();
    await P.bindCardEvents(); // IA-04 (D-123): zwijane karty i skoki do sekcji
    P.applyGlossary(mainSlot);
    els.btnOverlayOff.addEventListener('click', () => P.clearHighlight());
    els.btnTodoAll.addEventListener('click', () => P.switchView('audit'));
    await mountIntro();
    await P.mountFullMode();
    await P.mountBlocker();
    P.switchView('overview');

    // v0.5.0: progi i profil z Ustawień (F-CFG-01) — zmiana w opcjach od razu
    // przelicza bieżącą analizę (bez ponownego skanu strony).
    if (chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener(async (changes, areaName) => {
        if (areaName !== 'local') return;
        if (changes[Storage.KEYS.SETTINGS]) {
          state.settings = await Storage.getSettings();
          P.applyTheme(state.settings.theme);
          P.applyNavMode();
          P.rebuildAnalysis();
          // v1.4.3: wyłączony moduł chowa jego karty Przeglądu także bez analizy (i w edytorze „Dostosuj”).
          if (P.refreshOverview && !state.analysis) P.refreshOverview();
          else if (P.overviewEditor && P.overviewEditor() && !els.overviewCustomize.classList.contains('ion-hidden')) P.overviewEditor().render(P.overviewLayout());
        }
        if (changes[Storage.KEYS.RULES] && P.reloadCustomRules) P.reloadCustomRules();
      });
    }

    chrome.runtime.onMessage.addListener((message, sender) => {
      if (!message || !message.type) return false;
      // Polecenia sterujące panelem (zmiana karty, akcje PPM) tylko od service
      // workera / stron rozszerzenia — nigdy od content scriptu w karcie (sender.tab),
      // którego stan może być zmanipulowany przez stronę (przegląd bezpieczeństwa v1.0).
      const fromExtension = !!sender && !sender.tab && (typeof sender.url !== 'string' || sender.url.startsWith(chrome.runtime.getURL('')));
      if ((message.type === MSG.SET_TARGET_TAB || message.type === MSG.TAB_UPDATED || message.type === MSG.MENU_ACTION) && !fromExtension) return false;
      if (message.type === MSG.SET_TARGET_TAB && !state.pinnedTabId) {
        loadForTab(message.tabId);
      } else if (message.type === MSG.TAB_UPDATED) {
        // Nawigacja karty docelowej (także w przypiętej pełnej karcie) albo
        // aktywnej karty, za którą podąża panel boczny.
        const mine = state.tab && state.tab.id === message.tabId;
        if (mine || (!state.pinnedTabId && message.active)) loadForTab(message.tabId);
      } else if (message.type === MSG.MENU_ACTION && !state.pinnedTabId) {
        // Pełna karta nie wykonuje akcji PPM — inaczej zrobiłyby to dwie instancje.
        P.handleMenuAction(message.action);
      } else if (message.type === MSG.ELEMENT_PICKED || message.type === MSG.PICK_CANCELLED || message.type === MSG.ELEMENT_CLICKED || message.type === MSG.OVERLAY_CLEARED) {
        if (!sender || !sender.tab || !state.tab || sender.tab.id !== state.tab.id) return false;
        if (message.type === MSG.OVERLAY_CLEARED) {
          if ((sender.frameId || 0) === 0) P.onOverlayCleared();
          return false;
        }
        if (message.type === MSG.ELEMENT_CLICKED) {
          if ((sender.frameId || 0) === 0) P.onOverlayClick(message);
          return false;
        }
        if (message.type === MSG.ELEMENT_PICKED) P.onElementPicked(message.element, sender.frameId || 0);
        else P.onPickCancelled();
      } else if (message.type === MSG.PAGE_CHANGED) {
        // v1.4.1 (F-03): tylko główna ramka karty docelowej i tylko dla bieżącego skanu.
        if (!sender || !sender.tab || !state.tab || sender.tab.id !== state.tab.id || (sender.frameId || 0) !== 0) return false;
        P.onPageChanged(message);
      }
      return false;
    });

    if (state.pinnedTabId) {
      await loadForTab(state.pinnedTabId);
    } else {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab) await loadForTab(tab.id);
      else renderAccess('unsupported');
      // Panel otwarty z menu PPM: akcja czeka w storage.session.
      await P.consumePendingMenuAction();
    }
    P.__resolveReady('app');
  }

  P.loadForTab = loadForTab;

  async function loadForTab(tabId) {
    const switching = !state.tab || state.tab.id !== tabId;
    if (switching && state.picking && state.tab) {
      await P.sendToTab({ type: MSG.STOP_PICK });
    }
    if (switching) {
      P.resetPick();
      state.frameId = 0;
      state.frames = [];
      state.pendingAction = null;
      P.setNotice('');
    }
    // Nowa karta albo nawigacja w tej samej: stary wynik jest nieaktualny.
    P.resetAnalysis();
    state.contentReady = false;
    state.origin = null;
    state.hostname = null;

    let tab;
    try {
      tab = await chrome.tabs.get(tabId);
    } catch {
      state.tab = null;
      return renderAccess('closed');
    }
    state.tab = tab;
    if (P.renderBlock) setTimeout(P.renderBlock, 0);
    await P.restoreTabState(tab.id);
    if (switching) await P.restoreTabView(tab.id);
    P.renderElementCard();
    P.renderSelection();

    // Brak tab.url = brak prawa do odczytu adresu (ani zgody, ani świeżego
    // grantu activeTab) — nie znaczy, że strona jest niewspierana.
    if (!tab.url) return renderAccess('hidden');

    state.origin = Permissions.originFromUrl(tab.url);
    if (!state.origin) return renderAccess('unsupported');
    state.hostname = Permissions.hostnameFromUrl(tab.url);

    if (await Permissions.contains([state.origin])) {
      state.access = 'granted';
      state.contentReady = await P.injectContent(tab.id, 0);
    } else {
      // Q1: jednorazowa analiza z grantu activeTab, bez trwałej zgody.
      state.contentReady = await P.injectContent(tab.id, 0);
      state.access = state.contentReady ? 'temporary' : 'none';
    }
    renderAccess(state.access);
    await P.refreshFrames();
    // Analiza jest lokalna (tylko DOM karty), więc ruszamy od razu (D-21).
    if (state.contentReady) await P.analyze();
    return state.access;
  }

  // ---------- Baner dostępu / zaślepka „brak dostępu” (v1.0.1: ON-01, ON-03, ON-06) ----------
  // Z dostępem: kompaktowy pasek kontekstu (1 linia: stan + host, podpowiedź w title).
  // Bez dostępu: JEDEN ekran zamiast treści wszystkich zakładek i nawigacji — co się
  // stało, jeden przycisk główny („Zezwól”, gdy znamy domenę), „Dlaczego?”.

  function banner(kind, text, hint, button) {
    const box = document.createElement('div');
    box.className = `ion-banner ${kind} ion-context-bar`;
    const txt = document.createElement('div');
    txt.className = 'ion-banner-text';
    const main = document.createElement('span');
    main.textContent = text;
    txt.appendChild(main);
    if (hint) box.title = hint;
    box.appendChild(txt);
    if (button) box.appendChild(allowButton(button, 'ion-btn ion-btn-small'));
    return box;
  }

  function allowButton(text, cls) {
    const actions = document.createElement('div');
    actions.className = 'ion-banner-actions';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = cls;
    btn.id = 'btn-allow-domain';
    if (IonSEO.Tooltip) IonSEO.Tooltip.set(btn, 'tipAllowBanner');
    btn.textContent = text;
    btn.addEventListener('click', onAllowDomain);
    actions.appendChild(btn);
    return actions;
  }

  // Zaślepka: tytuł, opis, (przycisk), podpowiedź, „Dlaczego?”.
  function gate(title, text, hint, button, withShortcut) {
    const box = document.createElement('div');
    box.className = 'ion-banner warn ion-gate';
    if (IonSEO.Icons) box.appendChild(IonSEO.Icons.svg('indexing', 32));
    const head = document.createElement('strong');
    head.className = 'ion-gate-title';
    head.tabIndex = -1; // v1.6.3 (WU-13): można na niego przenieść fokus po bramce
    head.textContent = title;
    const p = document.createElement('p');
    p.className = 'ion-gate-text';
    p.textContent = text;
    box.append(head, p);
    if (button) box.appendChild(allowButton(button, 'ion-btn'));
    // v1.6.3 (WU-13): skrót przypisany do ikony w Chrome (chrome.commands) — tylko gdy faktycznie przypisany.
    const shortcut = state.actionShortcut || '';
    const hintText = hint && shortcut && withShortcut ? `${hint} ${t('gateShortcut', shortcut)}` : hint;
    if (hintText) {
      const h = document.createElement('p');
      h.className = 'ion-muted';
      h.textContent = hintText;
      box.appendChild(h);
    }
    const why = document.createElement('details');
    why.className = 'ion-gate-why';
    const sum = document.createElement('summary');
    sum.textContent = t('gateWhy');
    const wp = document.createElement('p');
    wp.className = 'ion-muted';
    wp.textContent = t('gateWhyText');
    why.append(sum, wp);
    box.appendChild(why);
    return box;
  }

  function renderAccess(access) {
    state.access = access;
    const host = state.hostname || '';
    let node;
    switch (access) {
      case 'granted':
        node = banner('ok', t('bannerApproved', host));
        break;
      case 'temporary':
        node = banner('info', t('bannerTemporary', host), t('bannerTemporaryHint'), t('btnAllowAlways'));
        break;
      case 'none':
        node = gate(t('gateTitle'), t('bannerNoAccess', host), t('gateNoAccessHint'), t('btnAllow'), true);
        break;
      case 'hidden':
        node = gate(t('gateTitle'), t('bannerClickIcon'), t('bannerClickIconHint'), undefined, true);
        break;
      case 'closed':
        node = gate(t('bannerTabClosed'), t('gateClosedText'));
        break;
      default:
        node = gate(t('gateUnsupportedTitle'), t('bannerUnsupported'), t('gateUnsupportedHint'));
    }
    els.accessBanner.textContent = '';
    els.accessBanner.appendChild(node);
    document.body.classList.toggle('ion-no-access', access !== 'granted' && access !== 'temporary');
    if (P.launcherOpen && P.launcherOpen() && document.body.classList.contains('ion-no-access')) P.closeLauncher({ restoreFocus: false });
    els.overviewUrl.textContent = (state.tab && state.tab.url) || '—';
    els.overviewAccess.textContent =
      access === 'granted' ? t('accessGranted') : access === 'temporary' ? t('accessTemporary') : t('accessNone');
    P.setAnalyzeStatus(els.analyzeStatus ? els.analyzeStatus.textContent : '');
    return access;
  }
  P.renderAccess = renderAccess;

  async function onAllowDomain() {
    if (!state.hostname) return;
    // permissions.request musi paść w geście: Permissions.request woła je
    // synchronicznie w konstruktorze Promise. Prosimy od razu o http+https
    // oraz wariant www / bez www (01 F-UI-05).
    const origins = Permissions.originsForHostname(state.hostname, { includeWww: true });
    if (!origins.length) return;
    if (!(await Permissions.request(origins))) {
      P.setNotice(t('bannerAllowDenied'));
      return;
    }
    for (let i = 0; i < origins.length; i += 2) {
      await Storage.addDomain(Permissions.hostnameFromOrigin(origins[i]), origins[i]);
    }
    state.access = 'granted';
    if (!state.contentReady) state.contentReady = await P.injectContent(state.tab.id, 0);
    renderAccess('granted');
    await P.refreshFrames();
    if (!state.analysis) await P.analyze();
    await P.resumePendingAction();
  }
  P.onAllowDomain = onAllowDomain;
})();
