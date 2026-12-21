/*
 * Ion SEO — PPM „Sprawdź ten link”, „Sprawdź ten obraz” i „Śledź
 * przekierowania linku” (F-UI-04, v0.4.0). Adres przychodzi z menu
 * (info.linkUrl / info.srcUrl), więc działa także bez dostępu do strony.
 *
 * Klik w menu to gest, ale prośba o zgodę musi paść w panelu: adres z tej
 * samej domeny sprawdzamy od razu (content script), inną domenę — tylko po
 * zgodzie (przycisk „Zezwól i sprawdź”). Jedno żądanie HEAD (przy błędzie
 * GET), bez cookies. Bez webRequest widać tylko „czy było przekierowanie” i
 * adres końcowy. v0.6.0: przy włączonym trybie zaawansowanym „Śledź
 * przekierowania” pokazuje pełny łańcuch hopów (popup/modules/advanced.js,
 * F-HTTP-03): każdy host łańcucha tylko po zgodzie (jedno okno na brakujące).
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state } = P;

  const TITLE_KEYS = { 'check-link': 'ucTitleLink', 'check-image': 'ucTitleImage', 'trace-link': 'ucTitleTrace' };
  const CAT_KEYS = { ok: 'lstOk', redirect: 'lstRedirect', 'client-error': 'lstClientError', 'server-error': 'lstServerError', network: 'lstNetwork', blocked: 'lstBlocked' };

  function noHash(u) {
    return IonSEO.UrlStatus.noHash(u);
  }

  function dlRows(dl, rows) {
    dl.textContent = '';
    for (const [k, v] of rows) if (v !== null && v !== undefined && v !== '') dl.append(P.el('dt', null, t(k)), P.el('dd', null, v));
  }

  // Co strona mówi o tym adresie (z bieżącej analizy, bez żądań).
  function onPageRows(kind, url) {
    const a = state.analysis;
    if (!a) return [['ucOnPage', t('ucNoAnalysis')]];
    if (kind === 'check-image') {
      const img = a.images.images.find((i) => [i.currentSrc, i.abs, i.lazySrc].some((u) => u && noHash(u) === noHash(url)));
      if (!img) return [['ucOnPage', t('ucImageNotInScan')]];
      return [
        ['colAlt', img.alt === null ? t('valueNoAlt') : img.alt || t('altEmptyDecorative')],
        ['colNatural', img.naturalW ? `${img.naturalW}×${img.naturalH}` : ''],
        ['colRendered', img.renderedW ? `${img.renderedW}×${img.renderedH}` : ''],
        ['colLoading', img.loading],
        ['colIssues', img.issues.join(', ')],
      ];
    }
    const links = a.links.links.filter((l) => noHash(l.abs) === noHash(url));
    if (!links.length) return [['ucOnPage', t('ucLinkNotInScan')]];
    return [
      ['ucOccurrences', String(links.length)],
      ['colAnchor', [...new Set(links.map((l) => l.anchor || t('valueEmpty')))].join(' · ')],
      ['colRel', [...new Set(links.map((l) => l.rel.join(' ') || 'follow'))].join(' · ')],
      ['colSection', [...new Set(links.map((l) => l.section))].join(' · ')],
      ['colKind', t(links[0].kind === 'internal' ? 'linkKindInternal' : 'linkKindExternal')],
    ];
  }

  function render(c) {
    P.show(els.urlcheckCard, true);
    els.urlcheckTitle.textContent = t(TITLE_KEYS[c.kind]);
    els.urlcheckUrl.textContent = c.url;
    P.show(els.btnUrlcheckAllow, !!(c.result && c.result.category === 'blocked'));
    // Uwaga „hopy tylko w ADV” — gdy śledzenie nie dało łańcucha (ADV wyłączone).
    P.show(els.urlcheckTraceNote, c.kind === 'trace-link' && !c.trace);
    els.urlcheckTraceNote.textContent = t(c.advRestart ? 'advOffRestart' : 'ucTraceNote');
    renderChain(c);
    if (!c.result) {
      dlRows(els.urlcheckResult, []);
    } else {
      const r = c.result;
      dlRows(els.urlcheckResult, [
        ['colStatus', r.status === null ? (r.category === 'blocked' ? t('lstNeedsPermission') : t('lstError', r.error || '')) : String(r.status)],
        ['colCategory', t(CAT_KEYS[r.category])],
        ['colFinalUrl', r.redirected ? r.finalUrl : t('ucNoRedirect')],
        ['colType', r.contentType],
        ['colSize', r.contentLength === null ? null : `${Math.round(r.contentLength / 102.4) / 10} KB`],
        ['colXRobots', r.xRobots],
        ['colMethod', r.method],
        ['colDuration', typeof r.ms === 'number' ? `${r.ms} ms` : null],
      ]);
    }
    dlRows(els.urlcheckOnpage, onPageRows(c.kind, c.url));
  }

  function renderChain(c) {
    if (!els.urlcheckChain) return;
    const tr = c.trace;
    P.show(els.urlcheckChain, !!tr);
    if (!tr) return;
    els.urlcheckChainSummary.textContent = P.hopSummaryText(tr.result);
    P.renderFindings(els.urlcheckChainFindings, tr.result.findings);
    P.renderHopTable(els.urlcheckHops, tr.result);
    P.show(els.btnUrlcheckAllowHops, tr.blocked.length > 0);
  }

  // Opis wyniku z ostatniej odpowiedzi śledzenia (status, adres końcowy…).
  function describeTrace(c, tr) {
    const res = Object.assign({}, tr.response || { ok: false, error: 'network', url: c.url });
    const last = tr.result.hops[tr.result.hops.length - 1];
    if (last && !last.hidden && typeof last.status === 'number') Object.assign(res, { ok: true, status: last.status, finalUrl: last.url, redirected: tr.result.redirects > 0 });
    res.method = 'GET';
    return IonSEO.UrlStatus.describe(res, c.url);
  }

  // v0.6.0: pełny łańcuch (ADV). false = tryb wyłączony → zwykłe sprawdzenie.
  async function trace(c) {
    els.urlcheckStatus.textContent = t('advTracing');
    const tr = await P.traceRedirects(c.url);
    if (!tr.ok && tr.error === 'adv-off') {
      c.trace = null;
      c.advRestart = !!tr.restart;
      return false;
    }
    if (!tr.ok && tr.error === 'needs-permission') {
      c.trace = null;
      c.result = IonSEO.UrlStatus.describe({ ok: false, error: 'needs-permission', origin: tr.origin, url: c.url }, c.url);
      c.origin = tr.origin;
      els.urlcheckStatus.textContent = t('ucNeedsPermission', IonSEO.Permissions.hostnameFromOrigin(tr.origin || ''));
      render(c);
      return true;
    }
    if (!tr.ok) {
      // webRequest nie zobaczył żądania (np. Chrome ukrył je przed wtyczką).
      c.trace = null;
      els.urlcheckStatus.textContent = t('advNotObserved');
      return false;
    }
    c.trace = tr;
    c.result = describeTrace(c, tr);
    c.origin = null;
    els.urlcheckStatus.textContent = t('advTraceDone', tr.result.redirects, tr.hops.length);
    render(c);
    return true;
  }

  async function check(c) {
    if (c.kind === 'trace-link' && (await trace(c))) return c.result;
    els.urlcheckStatus.textContent = t('ucChecking');
    const res = await P.checkStatus(c.url);
    c.result = IonSEO.UrlStatus.describe(res, c.url);
    c.origin = res && res.origin;
    els.urlcheckStatus.textContent = c.result.category === 'blocked' ? t('ucNeedsPermission', IonSEO.Permissions.hostnameFromOrigin(c.origin || '')) : t('ucDone');
    render(c);
    return c.result;
  }

  // Wywoływane z popup/modules/menuActions.js.
  P.urlCheckFromMenu = async function urlCheckFromMenu(action) {
    const url = action.kind === 'check-image' ? action.srcUrl : action.linkUrl;
    P.switchView('element');
    const c = (state.urlCheck = { kind: action.kind, url: String(url || ''), result: null, origin: null, trace: null });
    if (!/^https?:\/\//i.test(c.url)) {
      render(c);
      els.urlcheckStatus.textContent = t('ucBadUrl');
      return false;
    }
    render(c);
    await check(c);
    return c.result.category !== 'blocked';
  };

  function onAllow() {
    const c = state.urlCheck;
    if (!c || !c.origin) return;
    // permissions.request w geście (przed await); http+https dla hosta.
    const host = IonSEO.Permissions.hostnameFromOrigin(c.origin);
    P.Permissions.request(IonSEO.Permissions.originsForHostname(host)).then((granted) => {
      if (granted) check(c);
      else els.urlcheckStatus.textContent = t('bannerAllowDenied');
    });
  }

  // Hopy na domenach bez zgody: jedno okno na wszystkie, potem śledzenie od nowa.
  function onAllowHops() {
    const c = state.urlCheck;
    if (!c || !c.trace || !c.trace.blocked.length) return;
    const origins = [...new Set(c.trace.blocked.flatMap((o) => IonSEO.Permissions.originsForHostname(IonSEO.Permissions.hostnameFromOrigin(o))))];
    P.Permissions.request(origins).then((granted) => {
      if (granted) check(c);
      else els.urlcheckStatus.textContent = t('bannerAllowDenied');
    });
  }

  P.bindUrlCheckEvents = function bindUrlCheckEvents() {
    els.btnUrlcheckAllow.addEventListener('click', onAllow);
    if (els.btnUrlcheckAllowHops) els.btnUrlcheckAllowHops.addEventListener('click', onAllowHops);
    P.bindBusy(els.btnUrlcheckAgain, () => state.urlCheck && /^https?:/i.test(state.urlCheck.url) && check(state.urlCheck));
  };
})();
