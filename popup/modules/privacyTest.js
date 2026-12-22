/*
 * Ion SEO — Prywatność / RODO, część 2 (v1.3.0):
 *  F-GDPR-02 test „przed zgodą” — czysty stan (tryb czysty F-CKI-05 z
 *            opcjonalnym `cookies`) albo bieżący stan z oceną pewności;
 *  F-GDPR-03 „po odrzuceniu” / „po akceptacji” — PÓŁAUTOMATYCZNIE: użytkownik
 *            klika w banerze NA STRONIE, panel zapisuje stan i porównuje
 *            (wtyczka nigdy nie klika w baner);
 *  F-GDPR-10 raport: obszary, zalecenia, raport do druku / PDF i .html,
 *            migawki w storage.local z porównaniem przed/po poprawkach.
 *
 * Stany testu tylko w pamięci panelu (bez wartości ciasteczek). Migawki: skrót
 * bez wartości (shared/seo/privacyReport.js), usuwanie po potwierdzeniu.
 * NARZĘDZIE TECHNICZNE, NIE PORADA PRAWNA — zastrzeżenie w raporcie i eksportach.
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state } = P;
  const CT = () => IonSEO.ConsentTest;
  const PR = () => IonSEO.PrivacyReport;
  const STEPS = ['before', 'reject', 'accept'];

  let test = null; // {tabId, site, before, reject, accept}

  P.consentTestFor = function consentTestFor() {
    if (!test || !state.tab || test.tabId !== state.tab.id || test.site !== P.pageSite()) return null;
    return test;
  };

  async function waitIdle(timeoutMs = 20000) {
    const start = Date.now();
    while (state.analyzing && Date.now() - start < timeoutMs) await P.sleep(150);
    return !state.analyzing;
  }

  const cookiesApi = async () => !!(P.cookiesApiMode && (await P.cookiesApiMode()));

  // Ciasteczka serwisu: z chrome.cookies (gdy przyznane) — od razu tylko nazwa i domena.
  async function cookieNames() {
    if (!(await cookiesApi())) return null;
    const list = (await P.cookiesRead()) || [];
    return list.map((c) => ({ name: c.name, domain: c.domain }));
  }

  async function captureStep(step, fresh) {
    await waitIdle();
    if (!state.tab || !P.hasAccess()) {
      els.tstStatus.textContent = t('analyzeNoAccess');
      return null;
    }
    const p = await P.privacyRun();
    if (!p) return null;
    const cookies = await cookieNames();
    return CT().capture({ step, scan: p.scan, probe: p.probe, report: p.report, cookies, fresh, site: P.pageSite(), now: Date.now() });
  }

  function setBefore(snap) {
    test = { tabId: state.tab.id, site: snap.site, before: snap, reject: null, accept: null };
  }

  // Krok 1a: czysty stan (potwierdzenie, kopia w storage.session, czyszczenie, przeładowanie).
  P.consentTestClean = async function consentTestClean() {
    if (!(await cookiesApi())) {
      els.tstStatus.textContent = t('tstNeedCookies');
      return null;
    }
    const res = await P.cleanRun({ confirmEl: els.tstConfirm, statusEl: els.tstStatus });
    if (!res) return null;
    const snap = await captureStep('before', true);
    if (!snap) return null;
    setBefore(snap);
    render();
    els.tstStatus.textContent = t('tstBeforeSaved', t('confHigh'));
    return snap;
  };

  // Krok 1b: bieżący stan bez czyszczenia (pewność z ciasteczek decyzji i interakcji).
  P.consentTestBefore = async function consentTestBefore() {
    const snap = await captureStep('before', !!(P.cleanFor && P.cleanFor()));
    if (!snap) return null;
    setBefore(snap);
    render();
    const st = CT().beforeState(snap);
    els.tstStatus.textContent = t(st.clean ? 'tstBeforeSaved' : 'tstBeforeSavedStored', P.privacyTok(st.confidence));
    return snap;
  };

  // Kroki 2 i 3: użytkownik kliknął w banerze na stronie — zapis i porównanie z „przed”.
  P.consentTestAfter = async function consentTestAfter(step) {
    const cur = P.consentTestFor();
    if (!cur || !cur.before) {
      els.tstStatus.textContent = t('tstNeedBefore');
      return null;
    }
    els.tstStatus.textContent = t('tstCapturing');
    const snap = await captureStep(step, false);
    if (!snap) return null;
    if (!P.consentTestFor()) return null;
    test[step] = snap;
    render();
    const c = CT().compare(test.before, snap);
    els.tstStatus.textContent = t('tstAfterSaved', t(P.PRV_STEP_KEYS[step]), c.items.filter((x) => x.level === 'risk').length);
    return snap;
  };

  P.consentTestReset = function consentTestReset() {
    test = null;
    render();
    els.tstStatus.textContent = t('tstResetDone');
  };

  // Wpisy testu (z oznaczeniem kroku) — do widoku, eksportów, raportu i migawek.
  P.consentTestItems = function consentTestItems() {
    const cur = P.consentTestFor();
    if (!cur || !cur.before) return [];
    const out = CT().assessBefore(cur.before).items.map((x) => Object.assign(x, { step: 'before' }));
    for (const step of ['reject', 'accept']) if (cur[step]) out.push(...CT().compare(cur.before, cur[step]).items.map((x) => Object.assign(x, { step })));
    return out;
  };

  const cell = (v) => (v === null || v === undefined ? '—' : P.privacyTok(String(v)));
  P.consentTestTableRows = function consentTestTableRows() {
    const cur = P.consentTestFor();
    if (!cur || !cur.before) return null;
    const rows = CT().table(cur).map((r) => ({ metric: t(r.key), before: cell(r.values[0]), reject: cur.reject ? cell(r.values[1]) : '—', accept: cur.accept ? cell(r.values[2]) : '—' }));
    return { rows, columns: [{ key: 'metric', label: t('colMetric') }, { key: 'before', label: t('tstStepBefore') }, { key: 'reject', label: t('tstStepReject') }, { key: 'accept', label: t('tstStepAccept') }] };
  };

  P.consentTestJson = function consentTestJson() {
    const cur = P.consentTestFor();
    if (!cur || !cur.before) return null;
    const strip = (s) => (s ? { at: new Date(s.at).toISOString(), fresh: s.fresh, reloadedAfter: false, cookieSource: s.cookieSource, cookies: s.cookies.map((c) => ({ name: c.name, domain: c.domain, category: c.category })), storageKeys: s.storage ? s.storage.names : null, consentMode: s.consentMode, gcs: s.gcs.map((g) => ({ host: g.host, gcs: g.gcs, gcd: g.gcd, startMs: g.start })), banner: s.cmp, decisionCookies: s.decisionCookies, services: s.trackers.map((r) => ({ host: r.host, consent: r.consent, firstMs: r.first })) } : null);
    const out = { before: strip(cur.before), reject: strip(cur.reject), accept: strip(cur.accept), table: P.consentTestTableRows().rows };
    for (const k of ['reject', 'accept']) if (cur[k]) out[k].reloadedAfter = CT().compare(cur.before, cur[k]).reloaded;
    return out;
  };

  // ---------- widok testu ----------
  function render() {
    if (!els.tstSteps) return;
    const cur = P.consentTestFor();
    els.tstSteps.textContent = '';
    for (const step of STEPS) {
      const s = cur && cur[step];
      const li = P.el('li', s ? 'ion-tst-done' : '');
      li.dataset.step = step;
      li.append(P.statusIcon(s ? '✔' : '○', s ? t('tstDone') : t('tstPending'), 'ion-tst-mark'), document.createTextNode(` ${t(P.PRV_STEP_KEYS[step])}: ${s ? t('tstSavedAt', new Date(s.at).toLocaleTimeString()) : t('tstNotYet')}`));
      els.tstSteps.appendChild(li);
    }
    const hasBefore = !!(cur && cur.before);
    for (const b of [els.btnTstReject, els.btnTstAccept]) if (b) b.disabled = !hasBefore;
    if (els.btnTstReset) els.btnTstReset.disabled = !cur;
    els.tstTable.textContent = '';
    els.tstItems.textContent = '';
    if (!hasBefore) return;
    const tt = P.consentTestTableRows();
    // v1.6.0 (U-03): metryka w 1. linii, wartości kroków w 2. linii (wąski panel); w pełnej karcie zwykła tabela.
    const cols = tt.columns.map((c, i) => ({ label: c.label, role: i === 0 ? 'primary' : undefined }));
    cols.splice(1, 0, { labelKey: 'colTstLine', role: 'secondary', listOnly: true });
    els.tstTable.appendChild(P.listTable(cols, tt.rows.map((r) => {
      const vals = tt.columns.map((c) => String(r[c.key]));
      return { cells: [vals[0], tt.columns.slice(1).map((c, i) => `${c.label}: ${vals[i + 1]}`).join(' · ')].concat(vals.slice(1)) };
    })));
    const items = P.consentTestItems();
    for (const step of STEPS) {
      const list = items.filter((x) => x.step === step);
      if (!list.length) continue;
      els.tstItems.appendChild(P.el('div', 'ion-subtitle', t(P.PRV_STEP_KEYS[step])));
      const ul = P.el('ul', 'ion-findings');
      for (const it of list) ul.appendChild(P.privacyItemNode(Object.assign({}, it, { step: null })));
      els.tstItems.appendChild(ul);
    }
  }

  async function renderButtons() {
    if (!els.btnTstClean) return;
    const api = await cookiesApi();
    els.btnTstClean.disabled = !api;
    P.show(els.tstNeedCookies, !api);
  }

  // ---------- F-GDPR-10: obszary, zalecenia, raport ----------
  function renderSummary() {
    const p = P.privacyFor();
    els.prvSummary.textContent = '';
    els.prvRecs.textContent = '';
    if (!p) return;
    const items = P.privacyAllItems();
    const tbl = P.el('table', 'ion-table');
    const head = P.el('tr');
    for (const k of ['prvColArea', 'colStatus', 'prvLevelRisk', 'prvLevelHint', 'prvLevelFact']) head.appendChild(P.el('th', null, t(k)));
    tbl.appendChild(head);
    for (const a of PR().summary(items)) {
      if (a.status === 'na') continue;
      const tr = P.el('tr');
      tr.dataset.area = a.area;
      tr.append(P.el('td', null, t(P.PRV_AREA_KEYS[a.area])), P.el('td', `ion-prv-st-${a.status}`, t(P.PRV_STATUS_KEYS[a.status])), P.el('td', null, String(a.counts.risk)), P.el('td', null, String(a.counts.hint)), P.el('td', null, String(a.counts.fact)));
      tbl.appendChild(tr);
    }
    const wrapS = P.el('div', 'ion-table-wrap');
    wrapS.appendChild(tbl);
    els.prvSummary.append(wrapS, P.el('p', 'ion-muted', t('prvSummaryNote')));
    const recs = PR().recommendations(items);
    if (!recs.length) {
      els.prvRecs.appendChild(P.el('p', 'ion-muted', t('prvRecsNone')));
      return;
    }
    for (const who of PR().WHO) {
      const list = recs.filter((r) => r.who === who);
      if (!list.length) continue;
      els.prvRecs.appendChild(P.el('div', 'ion-subtitle', t(P.PRV_WHO_KEYS[who])));
      const ul = P.el('ul', 'ion-plain-list');
      for (const r of list) ul.appendChild(P.el('li', r.level === 'risk' ? 'ion-prv-rec-risk' : '', `${r.level === 'risk' ? '⚠️ ' : '💡 '}${t(r.key)}`));
      els.prvRecs.appendChild(ul);
    }
  }

  P.privacyReportData = function privacyReportData() {
    const p = P.privacyFor();
    if (!p) return null;
    const R = p.report;
    const items = P.privacyAllItems();
    const now = new Date();
    const lv = (x) => ({ text: t(P.PRV_LEVEL_KEYS[x.level]), cls: x.level === 'risk' ? 'sev-warning' : x.level === 'hint' ? 'sev-info' : '' });
    const redact = (e) => IonSEO.NetRecords.redactUrl(e);
    const sections = [];
    sections.push({ title: t('prvSummaryTitle'), columns: [t('prvColArea'), t('colStatus'), t('prvLevelRisk'), t('prvLevelHint'), t('prvLevelFact')], rows: PR().summary(items).filter((a) => a.status !== 'na').map((a) => [t(P.PRV_AREA_KEYS[a.area]), { text: t(P.PRV_STATUS_KEYS[a.status]), cls: a.status === 'attention' ? 'st st-fail' : a.status === 'check' ? 'st st-warn' : 'st st-pass' }, a.counts.risk, a.counts.hint, a.counts.fact]), widths: ['34%', '24%', '14%', '14%', '14%'], note: t('prvSummaryNote') });
    const recs = PR().recommendations(items);
    sections.push({ title: t('prvRecsTitle'), columns: [t('prvColWho'), t('prvColRec')], rows: recs.map((r) => [t(P.PRV_WHO_KEYS[r.who]), `${r.level === 'risk' ? '⚠ ' : ''}${t(r.key)}`]), widths: ['22%', '78%'] });
    for (const area of PR().AREAS) {
      const list = items.filter((x) => x.area === area);
      if (!list.length) continue;
      sections.push({ title: t(P.PRV_AREA_KEYS[area]), columns: [t('prvColLevel'), t('prvColFinding'), t('prvColEvidence')], rows: list.map((x) => [lv(x), P.privacyText(x), (x.evidence || []).slice(0, 5).map(redact).join(' · ')]), widths: ['14%', '56%', '30%'] });
    }
    sections.push({ title: t('prvTrackersTitle'), columns: [t('colHost'), t('colOperator'), t('colCategory'), t('colCountry'), t('colConsent')], rows: R.trackers.rows.map((r) => [r.host, r.operator || t('prvUnknownOperator'), t((P.TP_CAT_KEYS || {})[r.category] || 'tpOther'), r.country ? `${r.country} · ${t(P.PRV_JUR_KEYS[r.jurisdiction])}` : t(P.PRV_JUR_KEYS.unknown), t(P.PRV_CONSENT_KEYS[r.consent])]), widths: ['26%', '20%', '18%', '18%', '18%'] });
    if (R.beforeConsent && R.beforeConsent.status !== 'unsupported') sections.push({ title: t('prvBcTitle'), columns: [t('colHost'), t('colConsent'), t('colFirstRequest')], rows: R.beforeConsent.rows.map((r) => [r.host, t(P.PRV_CONSENT_KEYS[r.consent]), `${r.first} ms`]), widths: ['50%', '25%', '25%'], note: `${P.privacyBcStatus(R.beforeConsent)} ${P.privacyBcSummary(R.beforeConsent)}` });
    const tt = P.consentTestTableRows();
    if (tt) sections.push({ title: t('tstTitle'), columns: tt.columns.map((c) => c.label), rows: tt.rows.map((r) => tt.columns.map((c) => r[c.key])), widths: ['34%', '22%', '22%', '22%'], note: t('tstNote') });
    if (state.prvSnapDiff) sections.push(diffSection(state.prvSnapDiff));
    sections.push({ title: t('prvLimitsTitle'), columns: [t('prvColLimit')], rows: P.PRV_LIMIT_KEYS.map((k) => [t(k)]), widths: ['100%'] });
    sections.push({ title: t('prvRefsTitle'), columns: [t('prvColRef')], rows: Object.values(IonSEO.Privacy.REFS).map((r) => [`${t(r.labelKey)}${r.url ? ` — ${r.url}` : ''}`]), widths: ['100%'], note: t('prvRefsHint') });
    return {
      meta: { version: chrome.runtime.getManifest().version, generatedAt: now.toISOString(), generatedLocal: now.toLocaleString(), url: redact(p.url), title: p.scan.title || '', lang: IonSEO.getLang(), fileLabel: t('filePrivacyReport') },
      notice: `${t('prvDisclaimerTitle')} ${t('prvDisclaimer')}`,
      labels: { heading: t('prvRpHeading'), url: t('rpUrl'), pageTitle: t('rpPageTitle'), generated: t('rpGenerated'), none: t('rpNone'), footer: t('prvRpFooter', R.rulesVersion, R.rulesDate) },
      sections,
    };
  };

  function diffSection(d) {
    const rows = [];
    const add = (labelKey, list) => {
      for (const x of list) rows.push([t(labelKey), P.privacyText(x)]);
    };
    add('prvDiffRiskNew', d.diff.riskNew);
    add('prvDiffRiskGone', d.diff.riskGone);
    add('prvDiffHintNew', d.diff.hintNew);
    add('prvDiffHintGone', d.diff.hintGone);
    if (d.diff.trackersNew.length) rows.push([t('prvDiffTrackersNew'), d.diff.trackersNew.join(', ')]);
    if (d.diff.trackersGone.length) rows.push([t('prvDiffTrackersGone'), d.diff.trackersGone.join(', ')]);
    if (d.diff.beforeNew.length) rows.push([t('prvDiffBeforeNew'), d.diff.beforeNew.join(', ')]);
    if (d.diff.beforeGone.length) rows.push([t('prvDiffBeforeGone'), d.diff.beforeGone.join(', ')]);
    return { title: t('prvDiffTitle', new Date(d.older.at).toLocaleString()), columns: [t('prvColChange'), t('prvColFinding')], rows, widths: ['24%', '76%'], note: d.diff.sameRules ? t('prvDiffNote') : t('prvDiffRulesChanged') };
  }

  const fileBase = () => {
    let host = 'strona';
    try {
      host = new URL(P.privacyFor().url).hostname;
    } catch {
      /* domyślnie */
    }
    return IonSEO.Export.filenameBase(host, t('filePrivacyReport'));
  };

  P.privacyReportOpen = async function privacyReportOpen() {
    const data = P.privacyReportData();
    if (!data) return null;
    await chrome.storage.session.set({ [P.REPORT_KEY || 'ionseo_report']: data });
    const tab = await chrome.tabs.create({ url: chrome.runtime.getURL('popup/report.html') });
    els.prvReportStatus.textContent = t('rpOpened');
    return tab;
  };
  P.privacyReportHtml = async function privacyReportHtml() {
    const data = P.privacyReportData();
    if (!data) return null;
    await IonSEO.ReportHtml.downloadHtml(data, fileBase());
    els.prvReportStatus.textContent = t('rpSaved');
    return true;
  };

  // ---------- migawki RODO ----------
  const currentSnap = () => {
    const p = P.privacyFor();
    if (!p) return null;
    return PR().build({ url: p.url, report: p.report, items: P.privacyAllItems(), policy: p.policy ? p.policy.result : null, test: P.consentTestFor(), version: chrome.runtime.getManifest().version, now: Date.now() });
  };

  P.privacySnapSave = async function privacySnapSave() {
    const snap = currentSnap();
    if (!snap) return null;
    const res = await PR().add(snap);
    els.prvSnapStatus.textContent = t('prvSnapSaved', res.total, Math.max(1, Math.round(res.bytes / 1024))) + (res.removed ? ` ${t('snapPruned', res.removed)}` : '');
    await renderSnaps();
    return res;
  };

  P.privacySnapCompare = async function privacySnapCompare(id) {
    const older = (await PR().list()).find((s) => s.id === id);
    const cur = currentSnap();
    if (!older || !cur) return null;
    state.prvSnapDiff = { older, diff: PR().compare(older, cur) };
    renderDiff();
    return state.prvSnapDiff;
  };

  P.privacySnapDelete = async function privacySnapDelete(id) {
    const snap = (await PR().list()).find((s) => s.id === id);
    if (!snap) return 0;
    const ok = await P.confirmBox(els.prvSnapConfirm, { text: t('prvSnapDeleteConfirm', new Date(snap.at).toLocaleString()) });
    if (!ok) {
      els.prvSnapStatus.textContent = t('opCancelled');
      return 0;
    }
    const n = await PR().remove(id);
    if (state.prvSnapDiff && state.prvSnapDiff.older.id === id) state.prvSnapDiff = null;
    els.prvSnapStatus.textContent = t('prvSnapDeleted');
    await renderSnaps();
    renderDiff();
    return n;
  };

  P.privacySnapClear = async function privacySnapClear() {
    const all = await PR().list();
    if (!all.length) return 0;
    const ok = await P.confirmBox(els.prvSnapConfirm, { text: t('prvSnapClearConfirm', all.length) });
    if (!ok) {
      els.prvSnapStatus.textContent = t('opCancelled');
      return 0;
    }
    await PR().clear();
    state.prvSnapDiff = null;
    els.prvSnapStatus.textContent = t('prvSnapCleared', all.length);
    await renderSnaps();
    renderDiff();
    return all.length;
  };

  async function renderSnaps() {
    if (!els.prvSnapList) return;
    const site = P.pageSite();
    const list = site ? await PR().forSite(site) : [];
    els.prvSnapList.textContent = '';
    if (!list.length) {
      els.prvSnapList.appendChild(P.el('p', 'ion-muted', t('prvSnapNone')));
      return;
    }
    const ul = P.el('ul', 'ion-snap-list');
    for (const s of list) {
      const li = P.el('li', 'ion-snap');
      li.appendChild(P.el('span', 'ion-wrap-anywhere', `${new Date(s.at).toLocaleString()} · ${s.url} · ${t('prvLevelRisk')}: ${s.counts.risk} · ${t('prvLevelHint')}: ${s.counts.hint}`));
      const cmp = P.el('button', 'ion-btn secondary ion-btn-small', t('btnSnapCompare'));
      P.tip(cmp, 'tipSnapCompare');
      cmp.type = 'button';
      cmp.dataset.prvSnapCompare = s.id;
      cmp.addEventListener('click', () => P.privacySnapCompare(s.id));
      const del = P.el('button', 'ion-btn secondary ion-btn-small', t('btnSnapDelete'));
      P.tip(del, 'tipSnapDelete');
      del.type = 'button';
      del.dataset.prvSnapDelete = s.id;
      del.setAttribute('aria-label', `${t('btnSnapDelete')}: ${new Date(s.at).toLocaleString()}`);
      del.addEventListener('click', () => P.privacySnapDelete(s.id));
      li.append(' ', cmp, ' ', del);
      ul.appendChild(li);
    }
    els.prvSnapList.appendChild(ul);
  }

  function renderDiff() {
    if (!els.prvSnapDiff) return;
    els.prvSnapDiff.textContent = '';
    const d = state.prvSnapDiff;
    if (!d) return;
    const sec = diffSection(d);
    els.prvSnapDiff.appendChild(P.el('div', 'ion-subtitle', sec.title));
    const tbl = P.el('table', 'ion-table');
    const head = P.el('tr');
    for (const k of ['prvColArea', 'prvColBefore', 'prvColAfter']) head.appendChild(P.el('th', null, t(k)));
    tbl.appendChild(head);
    for (const a of d.diff.areas) {
      if (a.before.status === 'na' && a.after.status === 'na') continue;
      const tr = P.el('tr');
      const fmt = (x) => `${t(P.PRV_STATUS_KEYS[x.status])} (${x.counts.risk}/${x.counts.hint}/${x.counts.fact})`;
      tr.append(P.el('td', null, t(P.PRV_AREA_KEYS[a.area])), P.el('td', null, fmt(a.before)), P.el('td', null, fmt(a.after)));
      tbl.appendChild(tr);
    }
    const wrapD = P.el('div', 'ion-table-wrap');
    wrapD.appendChild(tbl);
    els.prvSnapDiff.appendChild(wrapD);
    if (!sec.rows.length) els.prvSnapDiff.appendChild(P.el('p', 'ion-muted', t('prvDiffNone')));
    else {
      const ul = P.el('ul', 'ion-plain-list');
      for (const r of sec.rows) ul.appendChild(P.el('li', null, `${r[0]}: ${r[1]}`));
      els.prvSnapDiff.appendChild(ul);
    }
    els.prvSnapDiff.appendChild(P.el('p', 'ion-muted', sec.note));
  }

  P.privacyAfterRender = function privacyAfterRender() {
    render();
    renderButtons();
    renderSummary();
    renderSnaps();
    renderDiff();
  };

  P.bindPrivacyTestEvents = function bindPrivacyTestEvents() {
    Object.assign(els, {
      tstSteps: P.qs('#tst-steps'),
      tstStatus: P.qs('#tst-status'),
      tstConfirm: P.qs('#tst-confirm'),
      tstTable: P.qs('#tst-table'),
      tstItems: P.qs('#tst-items'),
      tstNeedCookies: P.qs('#tst-need-cookies'),
      btnTstClean: P.qs('#btn-tst-clean'),
      btnTstBefore: P.qs('#btn-tst-before'),
      btnTstReject: P.qs('#btn-tst-reject'),
      btnTstAccept: P.qs('#btn-tst-accept'),
      btnTstReset: P.qs('#btn-tst-reset'),
      prvSummary: P.qs('#prv-summary'),
      prvRecs: P.qs('#prv-recs'),
      prvReportStatus: P.qs('#prv-report-status'),
      prvSnapStatus: P.qs('#prv-snap-status'),
      prvSnapConfirm: P.qs('#prv-snap-confirm'),
      prvSnapList: P.qs('#prv-snap-list'),
      prvSnapDiff: P.qs('#prv-snap-diff'),
    });
    P.bindBusy(els.btnTstClean, () => P.consentTestClean());
    P.bindBusy(els.btnTstBefore, () => P.consentTestBefore());
    P.bindBusy(els.btnTstReject, () => P.consentTestAfter('reject'));
    P.bindBusy(els.btnTstAccept, () => P.consentTestAfter('accept'));
    els.btnTstReset.addEventListener('click', () => P.consentTestReset());
    P.bindBusy(P.qs('#btn-prv-report-open'), () => P.privacyReportOpen());
    P.bindBusy(P.qs('#btn-prv-report-html'), () => P.privacyReportHtml());
    P.bindBusy(P.qs('#btn-prv-snap-save'), () => P.privacySnapSave());
    P.bindBusy(P.qs('#btn-prv-snap-clear'), () => P.privacySnapClear());
    render();
  };
})();
