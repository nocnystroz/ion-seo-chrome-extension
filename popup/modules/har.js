/*
 * Ion SEO — widok „HAR” (v1.2.0):
 *  F-HAR-01 „Przeładuj z nagrywaniem (HAR)” — ten sam mechanizm co mapa AJAX
 *           (background/recorder.js: hook fetch/XHR/WS od document_start,
 *           wymaga stałej zgody na domenę) + Resource Timing + — w trybie
 *           zaawansowanym — nagłówki z webRequest (background/harCapture.js).
 *           Bez trybu: „HAR z ograniczeniami” (jawnie w UI i w log.comment);
 *  F-HAR-02 zapis .har z redakcją domyślnie WŁĄCZONĄ, podglądem tego, co
 *           zniknie, i potwierdzeniem przy wyłączonej redakcji;
 *  F-HAR-03 import .har (DevTools / inne narzędzia) — tylko lokalnie, limity i
 *           walidacja w shared/seo/har.js; analiza: zasoby, wodospad, cache,
 *           ciasteczka (bez wartości), lista wpisów;
 *  F-HAR-04 porównanie dwóch HAR / nagrań (przed / po).
 * Nagrania i importy żyją wyłącznie w pamięci panelu (state.har) — nic w
 * storage.local, nic poza urządzeniem; zamknięcie panelu je usuwa.
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state, MSG } = P;
  const H = () => IonSEO.Har;
  const MAX_ITEMS = 6;
  const POLL_MS = 400;

  P.HAR_REASON_KEYS = { 'adv-off': 'harReasonAdvOff', 'no-permission': 'harReasonNoPerm', restart: 'harReasonRestart', 'not-attached': 'harReasonNotAttached' };
  const kb = (b) => (typeof b === 'number' && b >= 0 ? `${Math.round(b / 102.4) / 10} KB` : '—');
  let seq = 0;
  let recording = false;

  function store() {
    if (!state.har) state.har = { items: [], active: null, compare: null, pick: { a: null, b: null } };
    return state.har;
  }
  const activeItem = () => {
    const s = store();
    return s.items.find((x) => x.id === s.active) || null;
  };

  // Komunikat do SW (stan / uzbrojenie / odbiór nagłówków webRequest).
  P.harSw = (msg) => new Promise((resolve) => chrome.runtime.sendMessage(msg, (r) => resolve(chrome.runtime.lastError ? null : r)));

  async function renderMode() {
    const st = await P.harSw({ type: MSG.HAR_STATUS });
    els.harMode.textContent = st && st.active ? t('harModeFull') : `${t('harModeLimited')} ${t(P.HAR_REASON_KEYS[(st && st.reason) || 'adv-off'] || 'harReasonAdvOff')}`;
    return st;
  }

  function addItem(item) {
    const s = store();
    item.id = `h${++seq}`;
    s.items.push(item);
    while (s.items.length > MAX_ITEMS) s.items.shift();
    s.active = item.id;
    s.compare = null;
    // Domyślne porównanie: przedostatni (A, „przed”) z ostatnim (B, „po”).
    s.pick = { a: s.items.length >= 2 ? s.items[s.items.length - 2].id : null, b: item.id };
    renderAll();
    return item;
  }

  // ---------- F-HAR-01: nagranie ----------
  P.harRecord = async function harRecord() {
    if (!state.tab || recording) return null;
    // Stała zgoda na domenę (registerContentScripts) — prośba w geście kliknięcia (jak mapa AJAX).
    if (state.access !== 'granted') {
      await P.onAllowDomain();
      if (state.access !== 'granted') {
        els.harStatus.textContent = t('netRecordNeedsPermission', state.hostname || '');
        return null;
      }
    }
    recording = true;
    try {
      const tabId = state.tab.id;
      const s = await P.Storage.getSettings();
      const hooks = s.netHooks !== false;
      const bodies = s.recBodies !== false;
      const st = await renderMode();
      let wr = false;
      if (st && st.active) {
        const armed = await P.harSw({ type: MSG.HAR_ARM, tabId, purpose: 'har' });
        wr = !!(armed && armed.armed);
      }
      const res = await P.harSw({ type: MSG.REC_START, tabId, noHooks: !hooks });
      if (!res || !res.ok) {
        els.harStatus.textContent = t('netRecordFailed', (res && res.error) || '—');
        if (wr) await P.harSw({ type: MSG.HAR_TAKE, tabId });
        return null;
      }
      els.harStatus.textContent = t('netRecordReloading');
      const started = Date.now();
      let status = null;
      // Czekamy na nagrywający content script po przeładowaniu, potem na stabilizację (2 s / 30 s).
      while (Date.now() - started < 45000) {
        await P.sleep(POLL_MS);
        if (!state.tab || state.tab.id !== tabId) return null;
        const r = await P.sendToTab({ type: MSG.REC_STATUS }, 0);
        if (!r || !r.ok || r.mode !== 'record') continue;
        status = r;
        els.harStatus.textContent = t('harRecording', Math.round(r.elapsed / 100) / 10, r.requests);
        if (r.stable || r.timedOut) break;
      }
      await P.sendToTab({ type: MSG.NET_HOOK_STOP }, 0);
      await P.harSw({ type: MSG.REC_STOP, tabId });
      if (!status) {
        els.harStatus.textContent = t('netRecordNotStarted');
        if (wr) await P.harSw({ type: MSG.HAR_TAKE, tabId });
        return null;
      }
      const snap = await P.sendToTab({ type: MSG.NET_EVENTS }, 0);
      const scan = await P.resSend({ type: MSG.RES_SCAN });
      const taken = wr ? await P.harSw({ type: MSG.HAR_TAKE, tabId }) : null;
      if (!scan || !scan.ok) {
        els.harStatus.textContent = t('resFailed');
        return null;
      }
      const records = ((snap && snap.ok && snap.records) || []).map((r) => (bodies ? r : Object.assign({}, r, { body: undefined })));
      const har = H().build({ url: scan.url, title: scan.title, res: scan, records, wr: taken && taken.entries && taken.entries.length ? taken.entries : null, version: chrome.runtime.getManifest().version, comment: t('harCommentFull'), limitedComment: t('harCommentLimited') });
      const item = addItem({ source: 'record', name: t('harItemRecord', IonSEO.NetRecords.redactUrl(scan.url).replace(/^https?:\/\//, '').slice(0, 80), new Date().toLocaleTimeString()), har, limited: har.log._ionSeo.limited, warnings: (taken && taken.dropped ? [{ key: 'harWarnDropped', params: [taken.dropped] }] : []).concat(taken && taken.incomplete ? [{ key: 'harWarnIncomplete', params: [] }] : []), at: Date.now() });
      els.harStatus.textContent = t(item.limited ? 'harRecordedLimited' : 'harRecordedFull', har.log.entries.length);
      return item;
    } finally {
      recording = false;
    }
  };

  // ---------- F-HAR-03: import ----------
  P.harImportFile = async function harImportFile(file) {
    if (!file) return null;
    if (file.size > H().LIMITS.maxBytes) {
      els.harImportStatus.textContent = t('harErrTooBig', Math.round(H().LIMITS.maxBytes / 1048576));
      return null;
    }
    let text;
    try {
      text = await file.text();
    } catch {
      els.harImportStatus.textContent = t('harErrRead');
      return null;
    }
    const res = H().parse(text, { bytes: file.size, name: file.name });
    text = null;
    if (!res.ok) {
      els.harImportStatus.textContent = t(res.error, ...(res.errorParams || []));
      return null;
    }
    const item = addItem({ source: 'import', name: String(file.name || 'HAR').slice(0, 100), har: res.har, limited: false, warnings: res.warnings, at: Date.now() });
    els.harImportStatus.textContent = [t('harImported', res.har.log.entries.length)].concat(res.warnings.map((w) => t(w.key, ...w.params))).join(' ');
    return item;
  };

  // ---------- F-HAR-02: redakcja i zapis ----------
  function renderPreview(item) {
    const box = els.harPreview;
    box.textContent = '';
    const r = H().preview(item.har);
    const on = els.harRedact.checked;
    const ul = P.el('ul', 'ion-plain-list');
    const li = (text) => ul.appendChild(P.el('li', 'ion-wrap-anywhere', text));
    const names = (m) => Object.entries(m).map(([k, v]) => `${k} (${v})`).join(', ');
    if (Object.keys(r.atCapture).length) li(t('harPrevAtCapture', names(r.atCapture)));
    li(t(on ? 'harPrevHeaders' : 'harPrevHeadersOff', Object.keys(r.headers).length ? names(r.headers) : t('harPrevNone')));
    li(t(on ? 'harPrevUrls' : 'harPrevUrlsOff', r.urls));
    li(t(on ? 'harPrevBodies' : 'harPrevBodiesOff', r.bodies, kb(r.bodyBytes)));
    li(t(on ? 'harPrevCookies' : 'harPrevCookiesOff', r.cookies));
    if (r.postData) li(t(on ? 'harPrevPost' : 'harPrevPostOff', r.postData));
    li(t('harPrevInvisible'));
    box.append(P.el('p', 'ion-card-subtitle', t(on ? 'harPreviewOn' : 'harPreviewOff')), ul);
  }

  P.harSave = async function harSave() {
    const item = activeItem();
    if (!item) return null;
    const on = els.harRedact.checked;
    if (!on) {
      const ok = await P.confirmBox(els.harConfirm, { text: t('harSaveUnredactedConfirm'), detail: t('harRedactWarn') });
      if (!ok) {
        els.harSaveStatus.textContent = t('opCancelled');
        return null;
      }
    }
    const { har, report } = H().redact(item.har, { on });
    const E = IonSEO.Export;
    let host = 'har';
    try {
      const u = H().toAnalysis(item.har).url;
      host = new URL(u).hostname || 'har';
    } catch {
      /* import bez dokumentu */
    }
    const base = E.filenameBase(host, 'har');
    const blob = new Blob([JSON.stringify(har, null, 2)], { type: 'application/json;charset=utf-8' });
    await E.downloadBlob(blob, `${base}.har`);
    els.harSaveStatus.textContent = t(on ? 'harSavedRedacted' : 'harSavedRaw', har.log.entries.length, report.bodies, report.urls);
    return { har, report };
  };

  // ---------- analiza wpisu ----------
  function pageref() {
    return els.harPage.value === '__first' ? undefined : els.harPage.value;
  }

  function renderAnalysis(item) {
    const har = item.har;
    const pages = H().pagesOf(har);
    els.harPage.textContent = '';
    const first = P.el('option', null, t('harPageFirst'));
    first.value = '__first';
    els.harPage.appendChild(first);
    for (const p of pages) {
      const o = P.el('option', null, `${p.title || p.id || '—'} (${p.entries})`);
      o.value = p.id;
      els.harPage.appendChild(o);
    }
    if (item.page !== undefined) els.harPage.value = item.page;
    P.show(els.harPageRow, pages.length > 1);
    const A = H().toAnalysis(har, pageref());
    const src = item.source === 'import' ? t('harSrcImport', har.log.creator.name || '—') : t(item.limited ? 'harSrcRecordLimited' : 'harSrcRecordFull');
    els.harSummary.textContent = t('harSummary', IonSEO.NetRecords.redactUrl(A.url) || '—', A.entries.length, src);
    P.show(els.harLimited, !!item.limited);
    // Zasoby i wodospad (ten sam model co zakładka Zasoby; bez elementów strony).
    const R = IonSEO.Resources.analyze(A.scan, P.thresholds());
    P.renderResourceAnalysis(R, { chips: els.harChips, findings: els.harFindings, types: els.harTypes, party: els.harParty, domains: els.harDomains, listNote: els.harListNote, waterfall: els.harWaterfall }, { highlight: false });
    // Cache (F-CCH-03 z nagłówków HAR).
    const C = IonSEO.CacheAudit.analyze(A.cache);
    P.renderFindings(els.harCacheFindings, C.findings);
    const ct = P.createTable({
      container: els.harCache,
      pageSize: 50,
      columns: [
        { labelKey: 'colUrl', role: 'primary', value: (r) => H().redactUrl(r.url) },
        { labelKey: 'colType', role: 'badge', value: (r) => t((P.RES_TYPE_KEYS || {})[r.type] || 'resOther') },
        { labelKey: 'colStatus', value: (r) => r.status || '' },
        { labelKey: 'colCacheControl', role: 'secondary', value: (r) => P.cachePolicyText(r) || t('harNoHeaders') },
        { labelKey: 'colIssues', value: (r) => (r.findings || []).map((f) => t(f.msgKey, ...f.params)).join(' · ') },
      ],
    });
    ct.setRows(C.rows);
    // Ciasteczka (Set-Cookie / response.cookies) — atrybuty bez wartości.
    const K = IonSEO.Cookies.analyze(A.cookies);
    P.renderFindings(els.harCookiesFindings, K.findings.filter((f) => f.id !== 'cki-document-mode'));
    const kt = P.createTable({
      container: els.harCookies,
      pageSize: 50,
      columns: [
        { labelKey: 'colName', role: 'primary', value: (r) => r.name },
        { labelKey: 'colDomain', role: 'secondary', value: (r) => r.domain },
        { labelKey: 'colSecure', value: (r) => (r.secure ? t('yes') : t('no')) },
        { labelKey: 'colHttpOnly', value: (r) => (r.httpOnly ? t('yes') : t('no')) },
        { labelKey: 'colSameSite', value: (r) => r.sameSite },
        { labelKey: 'colIssues', value: (r) => (r.findings || []).map((f) => t(f.msgKey, ...f.params)).join(' · ') },
      ],
    });
    kt.setRows(K.rows);
    // Lista wpisów.
    const et = P.createTable({
      container: els.harEntries,
      pageSize: 50,
      columns: [
        { labelKey: 'colUrl', role: 'primary', value: (r) => r.url },
        { labelKey: 'colMethod', role: 'badge', value: (r) => r.method },
        { labelKey: 'colStatus', value: (r) => r.status },
        { labelKey: 'colType', value: (r) => r.type },
        { labelKey: 'colSize', value: (r) => (r.size === '' ? '' : kb(r.size)) },
        { labelKey: 'colDuration', value: (r) => `${r.time} ms` },
      ],
    });
    et.setRows(H().rows(har, pageref()));
  }

  function renderItems() {
    const s = store();
    els.harItems.textContent = '';
    P.show(els.harItemsCard, s.items.length > 0);
    for (const it of s.items) {
      const li = P.el('li', `ion-sw-row${it.id === s.active ? ' active' : ''}`);
      const radio = P.el('input');
      radio.type = 'radio';
      radio.name = 'har-active';
      radio.checked = it.id === s.active;
      radio.dataset.harItem = it.id;
      radio.addEventListener('change', () => {
        s.active = it.id;
        renderAll();
      });
      const label = P.el('label', 'ion-wrap-anywhere');
      label.append(radio, document.createTextNode(` ${it.name} · ${t('harItemEntries', it.har.log.entries.length)}${it.limited ? ` · ${t('harLimitedShort')}` : ''}`));
      const del = P.el('button', 'ion-btn secondary ion-btn-small', t('btnHarRemove'));
      P.tip(del, 'tipHarRemove');
      del.type = 'button';
      del.addEventListener('click', () => {
        s.items = s.items.filter((x) => x.id !== it.id);
        if (s.active === it.id) s.active = s.items.length ? s.items[s.items.length - 1].id : null;
        s.compare = null;
        renderAll();
      });
      li.append(label, del);
      els.harItems.appendChild(li);
    }
  }

  function renderCompareSelectors() {
    const s = store();
    P.show(els.harCompareCard, s.items.length >= 2);
    for (const [sel, key, idx] of [[els.harCmpA, 'a', s.items.length - 2], [els.harCmpB, 'b', s.items.length - 1]]) {
      sel.textContent = '';
      for (const it of s.items) {
        const o = P.el('option', null, it.name);
        o.value = it.id;
        sel.appendChild(o);
      }
      if (!s.items.some((x) => x.id === s.pick[key])) s.pick[key] = s.items[idx] ? s.items[idx].id : null;
      if (s.pick[key]) sel.value = s.pick[key];
    }
  }

  // ---------- F-HAR-04: porównanie ----------
  P.harCompare = function harCompare() {
    const s = store();
    const a = s.items.find((x) => x.id === els.harCmpA.value);
    const b = s.items.find((x) => x.id === els.harCmpB.value);
    if (!a || !b) return null;
    s.compare = { a: a.name, b: b.name, result: H().compare(a.har, b.har) };
    renderCompare();
    return s.compare.result;
  };

  const METRIC_KEYS = { requests: 'cmpRequests', transfer: 'cmpTransfer', decoded: 'cmpDecoded', domains: 'cmpDomains', third: 'cmpThird', errors: 'cmpErrors', fromCache: 'cmpFromCache', redirects: 'cmpRedirects' };
  const fmtMetric = (k, v) => (k === 'transfer' || k === 'decoded' ? kb(v) : v);

  P.harCompareRows = function harCompareRows() {
    const c = store().compare;
    if (!c) return [];
    return Object.entries(c.result.metrics).map(([k, m]) => ({ metric: t(METRIC_KEYS[k]), a: fmtMetric(k, m.a), b: fmtMetric(k, m.b), diff: (m.diff > 0 ? '+' : '') + fmtMetric(k, m.diff), pct: m.pct === null ? '' : `${m.pct > 0 ? '+' : ''}${m.pct}%` }));
  };

  function renderCompare() {
    const box = els.harCompare;
    box.textContent = '';
    const c = store().compare;
    P.show(els.harCompareExport, !!c);
    if (!c) return;
    const R = c.result;
    box.appendChild(P.el('p', 'ion-muted ion-wrap-anywhere', t('cmpHeader', c.a, c.b) + (R.a.limited || R.b.limited ? ` ${t('cmpLimitedNote')}` : '')));
    const wrap = P.el('div');
    box.appendChild(wrap);
    P.createTable({ container: wrap, columns: [{ labelKey: 'colMetric', value: (r) => r.metric }, { labelKey: 'cmpColA', value: (r) => r.a }, { labelKey: 'cmpColB', value: (r) => r.b }, { labelKey: 'cwDiffCol', value: (r) => r.diff }, { labelKey: 'cmpColPct', value: (r) => r.pct }] }).setRows(P.harCompareRows());
    const list = (key, arr) => {
      const det = P.el('details', 'ion-res-issue');
      det.appendChild(P.el('summary', null, `${t(key)}: ${arr.length}`));
      const ul = P.el('ul', 'ion-list-small');
      for (const x of arr.slice(0, 100)) ul.appendChild(P.el('li', 'ion-wrap-anywhere', H().redactUrl(x)));
      det.appendChild(ul);
      box.appendChild(det);
    };
    list('cmpThirdAdded', R.thirdAdded);
    list('cmpThirdRemoved', R.thirdRemoved);
    list('cmpDomainsAdded', R.domainsAdded);
    list('cmpDomainsRemoved', R.domainsRemoved);
    list('cmpUrlsAdded', R.sampleAdded);
    list('cmpUrlsRemoved', R.sampleRemoved);
    box.appendChild(P.el('p', 'ion-muted', t('cmpUrlCounts', R.urlsAdded, R.urlsRemoved)));
    const types = P.el('div');
    box.append(P.el('div', 'ion-card-title', t('cmpTypesTitle')), types);
    P.createTable({ container: types, columns: [{ labelKey: 'colType', value: (r) => r.type }, { labelKey: 'cmpColA', value: (r) => r.a }, { labelKey: 'cmpColB', value: (r) => r.b }] }).setRows(R.types);
    const cache = P.el('div');
    box.append(P.el('div', 'ion-card-title', t('cmpCacheTitle', R.cacheChanges.length)), cache);
    P.createTable({ container: cache, pageSize: 50, columns: [{ labelKey: 'colUrl', role: 'primary', value: (r) => H().redactUrl(r.url) }, { labelKey: 'cmpColA', value: (r) => r.a || '—' }, { labelKey: 'cmpColB', value: (r) => r.b || '—' }] }).setRows(R.cacheChanges);
  }

  P.harCompareMarkdown = function harCompareMarkdown() {
    const c = store().compare;
    if (!c) return '';
    const E = IonSEO.Export;
    const R = c.result;
    const esc = (x) => E.escapeMarkdownInline(H().redactUrl(String(x)));
    const lines = [`# ${t('harCompareTitle')}`, '', t('mdGenerated', new Date().toISOString().slice(0, 16).replace('T', ' ')), '', `- A: ${E.escapeMarkdownInline(c.a)}`, `- B: ${E.escapeMarkdownInline(c.b)}`, ''];
    if (R.a.limited || R.b.limited) lines.push(t('cmpLimitedNote'), '');
    lines.push(E.rowsToMarkdown(P.harCompareRows(), [{ key: 'metric', label: t('colMetric') }, { key: 'a', label: t('cmpColA') }, { key: 'b', label: t('cmpColB') }, { key: 'diff', label: t('cwDiffCol') }, { key: 'pct', label: t('cmpColPct') }]).trimEnd(), '');
    for (const [key, arr] of [['cmpThirdAdded', R.thirdAdded], ['cmpThirdRemoved', R.thirdRemoved], ['cmpDomainsAdded', R.domainsAdded], ['cmpDomainsRemoved', R.domainsRemoved]]) {
      lines.push(`## ${t(key)}: ${arr.length}`, '');
      for (const x of arr.slice(0, 100)) lines.push(`- ${esc(x)}`);
      lines.push('');
    }
    lines.push(`## ${t('cmpCacheTitle', R.cacheChanges.length)}`, '');
    for (const x of R.cacheChanges.slice(0, 100)) lines.push(`- ${esc(x.url)}: \`${E.escapeMarkdownInline(x.a || '—')}\` → \`${E.escapeMarkdownInline(x.b || '—')}\``);
    return lines.join('\n') + '\n';
  };

  P.harCompareJson = function harCompareJson() {
    const c = store().compare;
    if (!c) return null;
    const R = c.result;
    const r = (x) => H().redactUrl(x);
    return { format: 'ion-seo-har-compare', version: 1, a: c.a, b: c.b, metrics: R.metrics, thirdAdded: R.thirdAdded, thirdRemoved: R.thirdRemoved, domainsAdded: R.domainsAdded, domainsRemoved: R.domainsRemoved, urlsAdded: R.urlsAdded, urlsRemoved: R.urlsRemoved, sampleAdded: R.sampleAdded.map(r), sampleRemoved: R.sampleRemoved.map(r), types: R.types, cacheChanges: R.cacheChanges.map((x) => Object.assign({}, x, { url: r(x.url) })) };
  };

  P.harEntryRows = function harEntryRows() {
    const item = activeItem();
    return item ? H().rows(item.har, pageref()) : [];
  };

  function renderAll() {
    const item = activeItem();
    renderItems();
    renderCompareSelectors();
    renderCompare();
    P.show(els.harOutput, !!item);
    if (!item) return;
    renderPreview(item);
    renderAnalysis(item);
  }

  P.views.har = {
    render() {},
    clear() {},
    onShow() {
      renderMode();
      renderAll();
    },
  };

  P.bindHarEvents = function bindHarEvents() {
    Object.assign(els, {
      harMode: P.qs('#har-mode'),
      harStatus: P.qs('#har-status'),
      harImportStatus: P.qs('#har-import-status'),
      harItemsCard: P.qs('#har-items-card'),
      harItems: P.qs('#har-items'),
      harOutput: P.qs('#har-output'),
      harLimited: P.qs('#har-limited'),
      harRedact: P.qs('#har-redact'),
      harPreview: P.qs('#har-preview'),
      harConfirm: P.qs('#har-confirm'),
      harSaveStatus: P.qs('#har-save-status'),
      harSummary: P.qs('#har-summary'),
      harPageRow: P.qs('#har-page-row'),
      harPage: P.qs('#har-page'),
      harChips: P.qs('#har-chips'),
      harFindings: P.qs('#har-findings'),
      harTypes: P.qs('#har-types'),
      harParty: P.qs('#har-party'),
      harDomains: P.qs('#har-domains'),
      harListNote: P.qs('#har-list-note'),
      harWaterfall: P.qs('#har-waterfall'),
      harCacheFindings: P.qs('#har-cache-findings'),
      harCache: P.qs('#har-cache'),
      harCookiesFindings: P.qs('#har-cookies-findings'),
      harCookies: P.qs('#har-cookies'),
      harEntries: P.qs('#har-entries'),
      harCompareCard: P.qs('#har-compare-card'),
      harCmpA: P.qs('#har-cmp-a'),
      harCmpB: P.qs('#har-cmp-b'),
      harCompare: P.qs('#har-compare'),
      harCompareExport: P.qs('#har-compare-export'),
    });
    P.bindBusy(P.qs('#btn-har-record'), () => P.harRecord());
    P.bindBusy(P.qs('#btn-har-save'), () => P.harSave());
    P.qs('#btn-har-compare').addEventListener('click', () => P.harCompare());
    els.harCmpA.addEventListener('change', () => (store().pick.a = els.harCmpA.value));
    els.harCmpB.addEventListener('change', () => (store().pick.b = els.harCmpB.value));
    els.harRedact.addEventListener('change', () => {
      els.harConfirm.textContent = '';
      const item = activeItem();
      if (item) renderPreview(item);
    });
    els.harPage.addEventListener('change', () => {
      const item = activeItem();
      if (!item) return;
      item.page = els.harPage.value;
      renderAnalysis(item);
    });
    const file = P.qs('#har-file');
    file.addEventListener('change', async () => {
      const f = file.files && file.files[0];
      await P.harImportFile(f);
      file.value = '';
    });
  };
})();
