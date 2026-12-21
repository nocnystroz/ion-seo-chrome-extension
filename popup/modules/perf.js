/*
 * Ion SEO — zakładka „Wydajność” (F-CWV-01…04): Core Web Vitals z jednej
 * sesji (lib/web-vitals w content/cwv.js), podświetlenie elementu LCP i
 * źródeł CLS (F-CWV-02), zasoby i waga z Resource Timing (F-CWV-03) oraz
 * link „Otwórz w PageSpeed Insights” (F-CWV-04 — wyjątek sieciowy na
 * kliknięcie: adres strony trafia do Google dopiero po kliknięciu linku).
 *
 * Pomiar to wyłącznie odczyt Performance API karty — zero żądań. Skrypty
 * pomiaru wstrzykujemy dopiero po otwarciu zakładki albo kliknięciu
 * „Zmierz” (D-64). Dane strony renderowane przez textContent.
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state, MSG } = P;

  P.CWV_FILES = ['lib/web-vitals.attribution.iife.js', 'content/cwv.js'];
  P.GROUP_VIEWS.perf = 'perf';
  const PSI_URL = 'https://pagespeed.web.dev/report?url=';
  // v1.4.0 (F-CWV-04, D-146): CrUX Vis dla ORIGINU (dane polowe; adres trafia do Google dopiero po kliknięciu linku).
  const CRUX_URL = 'https://cruxvis.withgoogle.com/#/?view=cwvsummary&identifier=origin&device=ALL&periodStart=0&periodEnd=-1&display=p75s&url=';
  const RATING_KEYS = { good: 'cwvGood', 'needs-improvement': 'cwvNi', poor: 'cwvPoor' };
  const RATING_CLS = { good: 'ok', 'needs-improvement': 'warn', poor: 'err' };
  const TYPE_KEYS = { document: 'resDocument', script: 'resScript', css: 'resCss', img: 'resImg', font: 'resFont', fetch: 'resFetch', media: 'resMedia', other: 'resOther' };
  const DESC_KEYS = { LCP: 'cwvDescLcp', CLS: 'cwvDescCls', INP: 'cwvDescInp', FCP: 'cwvDescFcp', TTFB: 'cwvDescTtfb' };
  let measuring = null;

  const kb = (b) => (typeof b === 'number' ? `${Math.round(b / 102.4) / 10} KB` : '—');
  const fmt = (name, v) => IonSEO.Perf.format(name, v);

  // Wynik dotyczy bieżącej karty i adresu (po nawigacji jest nieaktualny).
  P.perfFor = function perfFor() {
    const p = state.perf;
    return p && state.tab && p.tabId === state.tab.id && state.scan && IonSEO.Canonical.noHash(p.url) === IonSEO.Canonical.noHash(state.scan.url) ? p : null;
  };

  async function readResult() {
    return P.sendToTab({ type: MSG.CWV_RESULT }, 0);
  }

  // Wstrzyknięcie lib/web-vitals + content/cwv.js (raz na dokument) i odczyt.
  P.perfMeasure = async function perfMeasure() {
    if (measuring) return measuring;
    measuring = (async () => {
      if (!state.tab || !P.hasAccess()) {
        els.perfStatus.textContent = t('analyzeNoAccess');
        return null;
      }
      const tabId = state.tab.id;
      els.perfStatus.textContent = t('perfMeasuring');
      if (!state.contentReady) state.contentReady = await P.injectContent(tabId, 0);
      let res = state.contentReady ? await readResult() : null;
      if (!res || !res.ok) {
        try {
          await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, files: P.CWV_FILES });
        } catch {
          els.perfStatus.textContent = t('perfFailed');
          return null;
        }
        // Wpisy buforowane (LCP, FCP, layout-shift) dochodzą w osobnych zadaniach.
        await P.sleep(400);
        res = await readResult();
      }
      if (!state.tab || state.tab.id !== tabId) return null;
      if (!res || !res.ok) {
        els.perfStatus.textContent = t('perfFailed');
        return null;
      }
      state.perf = { tabId, url: state.scan ? state.scan.url : res.url, result: res, analysis: IonSEO.Perf.analyze(res), at: Date.now() };
      render();
      els.perfStatus.textContent = t('perfDone', Math.round(res.sinceMs / 100) / 10);
      return state.perf;
    })();
    try {
      return await measuring;
    } finally {
      measuring = null;
    }
  };

  // DN-02 (v1.0.1): metryka = kafel (nazwa, wartość, ocena kolorem i słowem,
  // progi); atrybucja (element LCP, źródło CLS, części INP) pod „Dlaczego?”.
  function metricTile(name, m) {
    const rating = m && m.rating;
    const tile = P.el('div', `ion-cwv-tile${rating ? ` r-${rating}` : ''}`);
    tile.dataset.metric = name;
    tile.appendChild(P.el('div', 'ion-cwv-name', name));
    tile.appendChild(P.el('div', 'ion-cwv-value', m ? fmt(name, m.value) : '—'));
    const badge = P.el('div', 'ion-cwv-rating');
    if (rating) badge.appendChild(P.el('span', `ion-badge ${RATING_CLS[rating]}`, t(RATING_KEYS[rating])));
    else badge.appendChild(P.el('span', 'ion-muted', name === 'INP' ? t('cwvNoInteraction') : t('cwvNotMeasured')));
    tile.appendChild(badge);
    const th = IonSEO.Perf.THRESHOLDS[name];
    tile.appendChild(P.el('div', 'ion-muted ion-cwv-th', t('cwvTileThresholds', fmt(name, th[0]), fmt(name, th[1]))));
    const why = P.el('details', 'ion-cwv-why');
    why.appendChild(P.el('summary', null, t('cwvWhy')));
    why.appendChild(P.el('p', 'ion-muted ion-wrap-anywhere', details(name, m)));
    tile.appendChild(why);
    return tile;
  }

  function details(name, m) {
    if (!m) return t(DESC_KEYS[name]);
    if (name === 'LCP') return [m.target ? t('cwvElement', m.target) : null, m.url ? t('cwvResource', m.url) : null, t('cwvLcpParts', fmt('TTFB', m.timeToFirstByte), fmt('TTFB', m.resourceLoadDelay), fmt('TTFB', m.resourceLoadDuration), fmt('TTFB', m.elementRenderDelay))].filter(Boolean).join(' · ');
    if (name === 'CLS') return m.noShifts ? t('cwvNoShifts') : [m.largestShiftTarget ? t('cwvLargestShift', m.largestShiftTarget, fmt('CLS', m.largestShiftValue)) : null, t('cwvShifts', m.shifts || 0)].filter(Boolean).join(' · ');
    if (name === 'INP') return [m.interactionTarget ? t('cwvElement', m.interactionTarget) : null, t('cwvInpParts', fmt('TTFB', m.inputDelay), fmt('TTFB', m.processingDuration), fmt('TTFB', m.presentationDelay))].filter(Boolean).join(' · ');
    if (name === 'FCP') return t('cwvFcpParts', fmt('TTFB', m.timeToFirstByte), fmt('TTFB', m.firstByteToFCP));
    if (name === 'TTFB') return t('cwvTtfbParts', fmt('TTFB', m.dnsDuration), fmt('TTFB', m.connectionDuration), fmt('TTFB', m.requestDuration));
    return '';
  }

  function simpleTable(container, heads, rows) {
    container.textContent = '';
    if (!rows.length) {
      container.appendChild(P.el('p', 'ion-muted', t('tableEmpty')));
      return;
    }
    const wrap = P.el('div', 'ion-table-wrap');
    const tbl = P.el('table', 'ion-table');
    const tr = P.el('tr');
    for (const h of heads) tr.appendChild(P.el('th', null, t(h)));
    tbl.appendChild(tr);
    for (const r of rows) {
      const row = P.el('tr');
      r.forEach((v, i) => row.appendChild(P.el('td', i === 0 ? 'ion-col-url' : null, v)));
      tbl.appendChild(row);
    }
    wrap.appendChild(tbl);
    container.appendChild(wrap);
  }

  function render() {
    const p = P.perfFor();
    P.show(els.perfOutput, !!p);
    if (!p) return;
    const A = p.analysis;
    const tiles = P.el('div', 'ion-cwv-tiles');
    for (const name of IonSEO.Perf.METRICS) tiles.appendChild(metricTile(name, A.metrics[name]));
    els.perfMetrics.textContent = '';
    els.perfMetrics.appendChild(tiles);
    P.renderFindings(els.perfFindings, A.findings);
    els.btnPerfLcp.disabled = !p.result.lcpId;
    els.btnPerfCls.disabled = !(p.result.clsIds || []).length;
    const R = A.resources;
    els.perfResChips.textContent = '';
    for (const [k, v] of [['resCount', R.count], ['resBytes', kb(R.bytes)], ['resUnknown', R.unknownSize], ['resCached', R.cached], ['resBlocking', R.blocking.length], ['resThirdHosts', R.thirdParty.length]]) {
      els.perfResChips.appendChild(P.el('span', `ion-chip${v ? '' : ' zero'}`, `${t(k)}: ${v}`));
    }
    simpleTable(els.perfResTypes, ['colType', 'colCount', 'colSize', 'resUnknown'], R.byType.map((r) => [t(TYPE_KEYS[r.type]), r.count, kb(r.bytes), r.unknown]));
    simpleTable(els.perfBlocking, ['colUrl', 'colType', 'colSize', 'colDuration'], R.blocking.map((r) => [IonSEO.NetRecords.redactUrl(r.url), t(TYPE_KEYS[r.type]), r.bytes === null ? t('resSizeUnknown') : kb(r.bytes), `${r.duration} ms`]));
    simpleTable(els.perfThird, ['colHost', 'colCount', 'colSize', 'resUnknown'], R.thirdParty.map((r) => [r.host, r.count, kb(r.bytes), r.unknown]));
    simpleTable(els.perfLargest, ['colUrl', 'colType', 'colSize'], R.largest.map((r) => [IonSEO.NetRecords.redactUrl(r.url), t(TYPE_KEYS[r.type]), kb(r.bytes) + (r.cached ? ` (${t('resFromCache')})` : '')]));
  }

  // Rekordy do eksportu (exports.js: TABLES.perf / TABLES.resources).
  P.perfRows = function perfRows() {
    const p = P.perfFor();
    if (!p) return [];
    return IonSEO.Perf.METRICS.map((name) => {
      const m = p.analysis.metrics[name];
      return { metric: name, value: m ? fmt(name, m.value) : '', raw: m ? m.value : '', rating: m && m.rating ? t(RATING_KEYS[m.rating]) : '', details: details(name, m) };
    });
  };
  P.perfResourceRows = function perfResourceRows() {
    const p = P.perfFor();
    if (!p) return [];
    return (p.result.resources || []).map((e) => ({ url: IonSEO.NetRecords.redactUrl(e.name), type: IonSEO.Perf.typeOf(e), initiator: e.initiatorType, transfer: e.transferSize, encoded: e.encodedBodySize, duration: Math.round(e.duration), blocking: e.renderBlockingStatus || '', size: t({ network: 'resSizeNetwork', cache: 'resFromCache', unknown: 'resSizeUnknown' }[IonSEO.Perf.sizeKind(e)]) }));
  };
  P.perfJson = function perfJson() {
    const p = P.perfFor();
    return p ? { url: p.url, measuredAt: new Date(p.at).toISOString(), metrics: p.analysis.metrics, resources: p.analysis.resources, hidden: p.analysis.hidden } : null;
  };

  async function highlight(which) {
    const group = `perf-${which}`;
    if (state.highlighted === group) {
      await P.clearHighlight();
      return;
    }
    const res = await readResult(); // świeże id (nowa analiza czyści rejestr)
    if (res && res.ok && state.perf) {
      state.perf.result = res;
      state.perf.analysis = IonSEO.Perf.analyze(res);
    }
    const items = !res || !res.ok ? [] : which === 'lcp' ? (res.lcpId ? [{ id: res.lcpId, label: 'LCP', kind: 'lcp', title: (res.metrics.LCP && res.metrics.LCP.target) || '' }] : []) : (res.clsNodes || []).filter((n) => n.id).map((n) => ({ id: n.id, label: `CLS ${n.value}`, kind: 'cls', title: n.tag }));
    if (!items.length) {
      els.perfHlStatus.textContent = t('perfNothingToHighlight');
      return;
    }
    const r = await P.highlight(group, items);
    els.perfHlStatus.textContent = r && r.ok ? t('highlightShown', r.shown) : t('highlightFailed');
    if (r && r.ok) await P.scrollToElement(items[0].id);
  }

  function setToggles(group) {
    for (const [btn, g, on, off] of [[els.btnPerfLcp, 'perf-lcp', 'btnPerfLcp', 'btnPerfLcpOff'], [els.btnPerfCls, 'perf-cls', 'btnPerfCls', 'btnPerfClsOff']]) {
      btn.textContent = t(group === g ? off : on);
      btn.setAttribute('aria-pressed', group === g ? 'true' : 'false');
    }
  }

  P.views.perf = {
    render(a) {
      P.show(els.perfPlaceholder, false);
      P.show(els.perfResults, true);
      els.perfPsi.href = PSI_URL + encodeURIComponent(a.scan.url);
      const crux = P.qs('#perf-crux');
      try {
        crux.href = CRUX_URL + encodeURIComponent(new URL(a.scan.url).origin);
      } catch {
        crux.removeAttribute('href');
      }
      render();
      // Zakładka otwarta → pomiar od razu (sam odczyt Performance API, D-64).
      if (state.view === 'perf' && !P.perfFor()) P.perfMeasure();
    },
    clear() {
      P.show(els.perfPlaceholder, true);
      P.show(els.perfResults, false);
      P.show(els.perfOutput, false);
      els.perfStatus.textContent = '';
      els.perfHlStatus.textContent = '';
    },
    onShow() {
      if (state.analysis && !P.perfFor()) P.perfMeasure();
    },
    onHighlight: setToggles,
  };

  P.bindPerfEvents = function bindPerfEvents() {
    P.bindBusy(els.btnPerfMeasure, () => P.perfMeasure());
    els.btnPerfLcp.addEventListener('click', () => highlight('lcp'));
    els.btnPerfCls.addEventListener('click', () => highlight('cls'));
    setToggles(null);
  };
})();
