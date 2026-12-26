/*
 * Ion SEO — zakładka „Zasoby” (v1.1.0, F-RES-01…05) i eksport HAR-lite
 * (F-HAR-05: CSV/JSON/XLSX listy żądań, Markdown raportu zasobów, JSON).
 *
 * Dane: content/resScan.js (wstrzykiwany po otwarciu zakładki) — Resource
 * Timing z fazami, nawigacja i odczyt DOM. Zero żądań sieciowych, więc odczyt
 * startuje sam po otwarciu zakładki (jak Wydajność, D-64). Logika:
 * shared/seo/resources.js + lokalna lista domen shared/seo/thirdParty.js.
 * Wodospad: klik w zasób → podświetlenie i przewinięcie do elementu, który go
 * wczytał; klik w etykietę na stronie → wiersz wodospadu (F-RES-05).
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state, MSG } = P;

  P.GROUP_VIEWS.resources = 'resources';
  const TYPE_KEYS = { document: 'resDocument', script: 'resScript', css: 'resCss', img: 'resImg', font: 'resFont', fetch: 'resFetch', media: 'resMedia', other: 'resOther' };
  const CAT_KEYS = { analytics: 'tpAnalytics', ads: 'tpAds', tagmanager: 'tpTagmanager', cdn: 'tpCdn', fonts: 'tpFonts', social: 'tpSocial', video: 'tpVideo', maps: 'tpMaps', chat: 'tpChat', consent: 'tpConsent', payments: 'tpPayments', fingerprint: 'tpFingerprint', other: 'tpOther' };
  const BUDGET_KEYS = { resMaxRequests: 'thResMaxRequests', resMaxKb: 'thResMaxKb', resMaxJsKb: 'thResMaxJsKb', resMaxImgKb: 'thResMaxImgKb', resMaxThirdDomains: 'thResMaxThirdDomains' };
  const REASON_KEYS = { 'sync-script': 'resReasonSyncScript', stylesheet: 'resReasonStylesheet', browser: 'resReasonBrowser', loaded: 'resReasonLoaded', elements: 'resReasonElements' };
  P.RES_TYPE_KEYS = TYPE_KEYS; // także zakładka Cache
  P.TP_CAT_KEYS = CAT_KEYS; // także HAR i Prywatność (v1.2.0)

  let reading = null;
  const kb = (b) => (typeof b === 'number' && b > 0 ? `${Math.round(b / 102.4) / 10} KB` : b === 0 ? '0 KB' : '—');
  const redact = (u) => (IonSEO.NetRecords ? IonSEO.NetRecords.redactUrl(u) : u);

  // Wynik dotyczy bieżącej karty i adresu.
  P.resFor = function resFor() {
    const r = state.resources;
    return r && state.tab && r.tabId === state.tab.id && state.scan && IonSEO.Canonical.noHash(r.url) === IonSEO.Canonical.noHash(state.scan.url) ? r : null;
  };

  P.resRead = async function resRead() {
    if (reading) return reading;
    reading = (async () => {
      if (!state.tab || !P.hasAccess()) {
        els.resStatus.textContent = t('analyzeNoAccess');
        return null;
      }
      const tabId = state.tab.id;
      els.resStatus.textContent = t('resReading');
      const scan = await P.resSend({ type: MSG.RES_SCAN });
      if (!state.tab || state.tab.id !== tabId) return null;
      if (!scan || !scan.ok) {
        els.resStatus.textContent = t('resFailed');
        return null;
      }
      state.resources = { tabId, url: state.scan ? state.scan.url : scan.url, scan, analysis: IonSEO.Resources.analyze(scan, P.thresholds()), at: Date.now() };
      render();
      els.resStatus.textContent = t('resDone', scan.resources.length + (scan.nav ? 1 : 0));
      P.setExtraFindings('resources', state.resources.analysis.findings);
      return state.resources;
    })();
    try {
      return await reading;
    } finally {
      reading = null;
    }
  };

  function table(container, heads, rows, onClick) {
    container.textContent = '';
    if (!rows.length) {
      container.appendChild(P.el('p', 'ion-muted', t('tableEmpty')));
      return;
    }
    const wrap = P.el('div', 'ion-table-wrap');
    const tbl = P.el('table', 'ion-table');
    const head = P.el('tr');
    for (const h of heads) head.appendChild(P.el('th', null, t(h)));
    tbl.appendChild(head);
    rows.forEach((r, i) => {
      const tr = P.el('tr');
      r.cells.forEach((v, j) => tr.appendChild(P.el('td', j === 0 ? 'ion-col-url' : null, v)));
      if (r.cls) tr.className = r.cls;
      if (r.elId) tr.dataset.elId = r.elId;
      if (onClick && r.clickable !== false) P.makeClickable(tr, () => onClick(r, i), 'tipRowScroll');
      tbl.appendChild(tr);
    });
    wrap.appendChild(tbl);
    container.appendChild(wrap);
  }

  // v1.6.0 (U-03): tabele typów, domen i budżetów jako wiersze dwuliniowe w wąskim panelu (P.listTable).
  function listInto(container, columns, rows) {
    container.textContent = '';
    if (!rows.length) {
      container.appendChild(P.el('p', 'ion-muted', t('tableEmpty')));
      return;
    }
    container.appendChild(P.listTable(columns, rows));
  }

  async function showElements(ids, label) {
    const items = (ids || []).filter(Boolean).map((id) => ({ id, label: label || t('resElementLabel'), kind: 'resource' }));
    if (!items.length) {
      els.resStatus.textContent = t('resNoElement');
      return;
    }
    const r = await P.highlight('resources', items);
    els.resStatus.textContent = r && r.ok ? t('highlightShown', r.shown) : t('highlightFailed');
    if (r && r.ok) await P.scrollToElement(items[0].id);
  }

  // Wodospad zakładki Zasoby (v1.7.3: HAR ma własny — popup/modules/har.js + shared/seo/loadPath.js).
  function renderWaterfall(A, box, opts) {
    box.textContent = '';
    const end = Math.max(1, A.waterfallEnd);
    const list = P.el('ol', 'ion-wf-list');
    for (const w of A.waterfall) {
      const li = P.el('li', `ion-wf-row t-${w.type}${w.first ? '' : ' third'}${w.blocking ? ' blocking' : ''}`);
      li.dataset.wf = String(w.i);
      if (w.elementIds.length) li.dataset.elId = w.elementIds[0];
      const name = P.el('span', 'ion-wf-name ion-wrap-anywhere', redact(w.url).replace(/^https?:\/\//, ''));
      name.title = redact(w.url);
      const meta = P.el('span', 'ion-wf-meta', `${t(TYPE_KEYS[w.type])} · ${Math.round(w.start)}–${Math.round(w.start + w.duration)} ms · ${w.kind === 'unknown' ? t('resSizeUnknown') : w.cached ? t('resFromCache') : kb(w.transfer)}`);
      const track = P.el('span', 'ion-wf-track');
      track.setAttribute('aria-hidden', 'true');
      const bar = P.el('span', 'ion-wf-bar');
      bar.style.marginLeft = `${Math.min(100, (w.start / end) * 100)}%`;
      bar.style.width = `${Math.max(0.6, (w.duration / end) * 100)}%`;
      if (w.known && w.duration > 0) {
        // Fazy: oczekiwanie na serwer (TTFB) i pobieranie — proporcjonalnie.
        const wait = P.el('span', 'ion-wf-wait');
        wait.style.width = `${Math.min(100, ((w.dns + w.connect + w.queue + w.wait) / w.duration) * 100)}%`;
        bar.appendChild(wait);
        bar.title = t('resPhases', w.dns, w.connect, w.wait, w.download);
      }
      track.appendChild(bar);
      li.append(name, meta, track);
      if (opts.highlight) {
        li.title = w.elementIds.length ? t('resWfClick') : t('resWfNoElement');
        P.makeClickable(li, () => showElements(w.elementIds, t(TYPE_KEYS[w.type])));
      }
      list.appendChild(li);
    }
    box.appendChild(list);
    if (A.waterfallTruncated) box.appendChild(P.el('p', 'ion-muted', t('resWfTruncated', A.waterfallTruncated)));
  }

  /*
   * Analiza zasobów do wskazanych kontenerów (zakładka Zasoby; v1.2.0 także
   * analiza HAR z nagrania lub importu — opts.highlight:false, bez elementów strony).
   * T = {chips, findings, types, party, domains, listNote, budgets, issues, waterfall} — party, domains i waterfall opcjonalne (HAR, v1.7.3).
   */
  P.renderResourceAnalysis = function renderResourceAnalysis(A, T, opts = {}) {
    const S = A.totals;
    T.chips.textContent = '';
    for (const [k, v] of [['resCount', S.requests], ['resTransfer', kb(S.transfer)], ['resDecoded', kb(S.decoded)], ['resDomains', S.domains], ['resThirdHosts', S.thirdDomains], ['resUnknown', S.unknown], ['resCached', S.cached]]) {
      T.chips.appendChild(P.el('span', `ion-chip${v ? '' : ' zero'}`, `${t(k)}: ${v}`));
    }
    if (T.findings) P.renderFindings(T.findings, A.findings);
    // W wąskim panelu 5 kolumn; nagłówki bez „(B)”, bo wartości są w KB (zakodowany rozmiar i cache — w eksporcie).
    listInto(T.types, [{ labelKey: 'colType', role: 'primary' }, { labelKey: 'resTransfer', role: 'badge' }, { labelKey: 'colResLine', role: 'secondary', listOnly: true }, { labelKey: 'colCount' }, { labelKey: 'resTransfer' }, { labelKey: 'colDecoded' }, { labelKey: 'resUnknown' }],
      A.byType.map((x) => ({ cells: [t(TYPE_KEYS[x.type]), kb(x.transfer), t('resTypeLine', x.count, kb(x.decoded), x.unknown), x.count, kb(x.transfer), kb(x.decoded), x.unknown] })));
    if (T.party) T.party.textContent = t('resPartySummary', A.party.first.count, kb(A.party.first.transfer), A.party.third.count, kb(A.party.third.transfer), A.party.third.unknown);
    if (T.domains) listInto(T.domains, [{ labelKey: 'colHost', role: 'primary', cls: 'ion-col-url' }, { labelKey: 'colParty', role: 'badge' }, { labelKey: 'colResLine', role: 'secondary', listOnly: true }, { labelKey: 'colCategory' }, { labelKey: 'colCount' }, { labelKey: 'resTransfer' }, { labelKey: 'colTime' }],
      A.domains.map((d) => {
        const cat = d.first ? '—' : `${t(CAT_KEYS[d.category] || 'tpOther')}${d.operator ? ` (${d.operator})` : ''}`;
        const size = d.unknown === d.count ? t('resSizeUnknown') : kb(d.transfer);
        return { cells: [d.host, t(d.first ? 'partyFirst' : 'partyThird'), t('resDomainLine', d.count, size, Math.round(d.time), d.first ? '' : cat), cat, d.count, size, `${Math.round(d.time)} ms`] };
      }));
    if (T.listNote) T.listNote.textContent = t('resListNote', A.listVersion, A.listDate);
    if (T.budgets) listInto(T.budgets, [{ labelKey: 'colBudget', role: 'primary' }, { labelKey: 'colStatus', role: 'badge' }, { labelKey: 'colResLine', role: 'secondary', listOnly: true }, { labelKey: 'colValue' }, { labelKey: 'colLimit' }],
      A.budgets.map((b) => { const v = (b.atLeast ? '≥ ' : '') + b.value; return { cells: [t(BUDGET_KEYS[b.key]), b.over ? t('budgetOver') : t('budgetOk'), t('resBudgetLine', v, b.limit), v, b.limit], cls: b.over ? 'ion-row-warn' : null }; }));
    if (T.issues) renderIssues(A, T.issues, opts);
    if (T.waterfall) renderWaterfall(A, T.waterfall, opts);
  };

  function render() {
    const r = P.resFor();
    P.show(els.resOutput, !!r);
    if (!r) return;
    P.renderResourceAnalysis(r.analysis, { chips: els.resChips, findings: els.resFindings, types: els.resTypes, party: els.resParty, domains: els.resDomains, listNote: els.resListNote, budgets: els.resBudgets, issues: els.resIssues, waterfall: els.resWaterfall }, { highlight: true });
  }

  function renderIssues(A, box, opts) {
    box.textContent = '';
    const I = A.issues;
    const groups = [
      ['resIssueBlocking', I.blocking, (x) => [redact(x.url), t(TYPE_KEYS[x.type] || 'resOther'), t(REASON_KEYS[x.reason])], (x) => x.elementId],
      ['resIssueDuplicates', I.duplicates, (x) => [redact(x.url), t(TYPE_KEYS[x.type] || 'resOther'), `${x.count}× · ${t(REASON_KEYS[x.reason])}`], (x) => (x.elementIds || [])[0]],
      ['resIssueUncompressed', I.uncompressed, (x) => [redact(x.url), t(TYPE_KEYS[x.type] || 'resOther'), kb(x.bytes)], () => null],
      ['resIssueOversized', I.oversized, (x) => [redact(x.url), t('resOversizedDims', x.natural, x.shown), x.bytes === null ? t('resSizeUnknown') : kb(x.bytes)], (x) => x.elementId],
      ['resIssueNoDimensions', I.noDimensions, (x) => [redact(x.url), t('resImg'), ''], (x) => x.elementId],
      ['resIssueNoLazy', I.noLazy, (x) => [redact(x.url), x.iframe ? t('resFrame') : t('resImg'), t('resTopPx', x.top)], (x) => x.elementId],
    ];
    for (const [key, list, cells, idOf] of groups) {
      const det = P.el('details', 'ion-res-issue');
      det.appendChild(P.el('summary', null, `${t(key)}: ${list.length}`));
      const inner = P.el('div');
      table(inner, ['colUrl', 'colType', 'colDetails'], list.slice(0, 200).map((x) => ({ cells: cells(x), elId: idOf(x) || null, clickable: !!(opts.highlight && idOf(x)) })), (row) => showElements([row.elId]));
      det.appendChild(inner);
      box.appendChild(det);
    }
  }

  // ---------- eksport HAR-lite (F-HAR-05) ----------
  P.resRequestRows = function resRequestRows() {
    const r = P.resFor();
    if (!r) return [];
    return r.analysis.waterfall.map((w) => ({ n: w.i + 1, url: redact(w.url), type: w.type, host: w.host, party: w.first ? 'first' : 'third', start: Math.round(w.start), duration: Math.round(w.duration), wait: w.known ? w.wait : '', download: w.known ? w.download : '', transfer: w.transfer === null ? '' : w.transfer, size: w.size === null ? '' : w.size, source: w.kind, cached: w.cached ? t('yes') : t('no'), blocking: w.blocking ? t('yes') : t('no') }));
  };

  P.resJson = function resJson() {
    const r = P.resFor();
    if (!r) return null;
    const A = r.analysis;
    return { format: 'ion-seo-resources', version: 1, comment: t('resJsonComment'), url: redact(r.url), measuredAt: new Date(r.at).toISOString(), listVersion: A.listVersion, listDate: A.listDate, totals: A.totals, byType: A.byType, party: A.party, domains: A.domains, budgets: A.budgets, issues: A.issues, findings: A.findings, requests: P.resRequestRows() };
  };

  // Raport Markdown zasobów (F-HAR-05) — dane strony jako tekst zneutralizowany (D-97).
  P.resMarkdown = function resMarkdown() {
    const r = P.resFor();
    if (!r) return '';
    const A = r.analysis;
    const E = IonSEO.Export;
    const md = (rows, cols) => E.rowsToMarkdown(rows, cols.map(([key, labelKey]) => ({ key, label: t(labelKey) }))).trimEnd();
    const lines = [`# ${t('resMdTitle')} — ${E.escapeMarkdownInline(redact(r.url))}`, '', t('mdGenerated', new Date(r.at).toISOString().slice(0, 16).replace('T', ' ')), '', t('resMdNote'), ''];
    lines.push(`## ${t('resSummaryTitle')}`, '', md([['resCount', A.totals.requests], ['resTransfer', kb(A.totals.transfer)], ['resDecoded', kb(A.totals.decoded)], ['resDomains', A.totals.domains], ['resThirdHosts', A.totals.thirdDomains], ['resUnknown', A.totals.unknown], ['resCached', A.totals.cached]].map(([k, v]) => ({ field: t(k), value: v })), [['field', 'colField'], ['value', 'colValue']]), '');
    lines.push(`## ${t('resByTypeTitle')}`, '', md(A.byType.map((x) => ({ type: t(TYPE_KEYS[x.type]), count: x.count, transfer: kb(x.transfer), decoded: kb(x.decoded), unknown: x.unknown })), [['type', 'colType'], ['count', 'colCount'], ['transfer', 'resTransfer'], ['decoded', 'colDecoded'], ['unknown', 'resUnknown']]), '');
    lines.push(`## ${t('resPartyTitle')}`, '', md(A.domains.filter((d) => !d.first).map((d) => ({ host: d.host, category: t(CAT_KEYS[d.category] || 'tpOther'), operator: d.operator, count: d.count, transfer: kb(d.transfer) })), [['host', 'colHost'], ['category', 'colCategory'], ['operator', 'colOperator'], ['count', 'colCount'], ['transfer', 'resTransfer']]), '', t('resListNote', A.listVersion, A.listDate), '');
    lines.push(`## ${t('resBudgetsTitle')}`, '', md(A.budgets.map((b) => ({ budget: t(BUDGET_KEYS[b.key]), value: b.value, limit: b.limit, status: b.over ? t('budgetOver') : t('budgetOk') })), [['budget', 'colBudget'], ['value', 'colValue'], ['limit', 'colLimit'], ['status', 'colStatus']]), '');
    lines.push(`## ${t('resIssuesTitle')}`, '');
    const I = A.issues;
    for (const [key, list] of [['resIssueBlocking', I.blocking], ['resIssueDuplicates', I.duplicates], ['resIssueUncompressed', I.uncompressed], ['resIssueOversized', I.oversized], ['resIssueNoDimensions', I.noDimensions], ['resIssueNoLazy', I.noLazy]]) {
      lines.push(`- ${t(key)}: ${list.length}`);
      for (const x of list.slice(0, 20)) lines.push(`  - ${E.escapeMarkdownInline(redact(x.url))}`);
    }
    lines.push('', `## ${t('resRequestsTitle')}`, '', md(P.resRequestRows().slice(0, 300), [['n', 'colIndex'], ['url', 'colUrl'], ['type', 'colType'], ['start', 'colStart'], ['duration', 'colDuration'], ['transfer', 'colTransfer'], ['source', 'colSizeSource']]));
    return lines.join('\n') + '\n';
  };

  P.views.resources = {
    render(a) {
      P.show(els.resourcesPlaceholder, false);
      P.show(els.resourcesResults, true);
      // Nowa analiza strony = nowe id elementów (rejestr nakładki) — odczyt od nowa (bez sieci).
      if (state.resources && a && a.at && a.at > state.resources.at) state.resources = null;
      render();
      if (state.view === 'resources' && !P.resFor()) P.resRead();
    },
    clear() {
      state.resources = null;
      P.show(els.resourcesPlaceholder, true);
      P.show(els.resourcesResults, false);
      P.show(els.resOutput, false);
      els.resStatus.textContent = '';
    },
    onShow() {
      if (state.analysis && !P.resFor()) P.resRead();
    },
    reveal(id) {
      const row = els.resWaterfall.querySelector(`[data-el-id="${CSS.escape(id)}"]`);
      return !!row;
    },
  };

  P.bindResourcesEvents = function bindResourcesEvents() {
    Object.assign(els, {
      resourcesPlaceholder: P.qs('#resources-placeholder'),
      resourcesResults: P.qs('#resources-results'),
      btnResScan: P.qs('#btn-res-scan'),
      resStatus: P.qs('#res-status'),
      resOutput: P.qs('#res-output'),
      resChips: P.qs('#res-chips'),
      resFindings: P.qs('#res-findings'),
      resTypes: P.qs('#res-types'),
      resParty: P.qs('#res-party'),
      resDomains: P.qs('#res-domains'),
      resListNote: P.qs('#res-list-note'),
      resBudgets: P.qs('#res-budgets'),
      resIssues: P.qs('#res-issues'),
      resWaterfall: P.qs('#res-waterfall'),
    });
    P.bindBusy(els.btnResScan, () => P.resRead());
  };
})();
