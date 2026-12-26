/*
 * Ion SEO — zakładka „Cache” (v1.1.0):
 *  F-CCH-02 status z cache per zasób (Resource Timing, bez sieci — odczyt sam
 *           po otwarciu zakładki);
 *  F-CCH-03 audyt polityki cache z nagłówków: dokument z zakładki HTTP (jeśli
 *           sprawdzony) + „Sprawdź nagłówki cache” (na kliknięcie: HEAD, przy
 *           błędzie GET ≤ 64 KB, bez cookies; ta sama domena z content scriptu,
 *           inne domeny tylko, gdy zgoda już jest — bez nowych okien zgody);
 *  F-CCH-04 „Przeładuj bez cache” (tabs.reload bypassCache, bez uprawnień) i
 *           „Wyczyść dane tej domeny” (wybór: HTTP cache, ciasteczka,
 *           localStorage, IndexedDB, Service Workery, Cache Storage) — HTTP
 *           cache wymaga opcjonalnego `browsingData` (origins = tylko origin
 *           karty), ciasteczka — `cookies` (z kopią do cofnięcia, D-110);
 *           magazyny bez browsingData czyści content script originu strony;
 *  F-CCH-05 Service Workery i Cache Storage strony, „Wyrejestruj”;
 *  F-CCH-06 test zimnego i ciepłego startu (dwa przeładowania).
 *  F-CCH-01 (v1.2.0) pełna polityka cache WSZYSTKICH zasobów z nagłówków
 *           odpowiedzi przez webRequest (tryb zaawansowany, opt-in): „Odczytaj
 *           nagłówki wszystkich zasobów” = jedno przeładowanie karty z
 *           background/harCapture.js (tylko domeny ze zgodą); bez trybu — re-fetch
 *           (HEAD) jak wyżej. Kolumna źródła nagłówków: HEAD / webRequest / HTTP.
 * Każda operacja zmieniająca dane: potwierdzenie w panelu, nigdy automatycznie.
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state, MSG } = P;
  const C = () => IonSEO.CacheAudit;

  const FROM_KEYS = { network: 'cchFromNetwork', cache: 'cchFromCache', revalidated: 'cchFromRevalidated', unknown: 'cchFromUnknown' };
  const CLEAR_TYPES = [
    ['cache', 'cchClearHttp', true],
    ['cookies', 'cchClearCookies', false],
    ['localStorage', 'cchClearLocal', false],
    ['indexedDB', 'cchClearIdb', false],
    ['serviceWorkers', 'cchClearSw', false],
    ['cacheStorage', 'cchClearCacheStorage', false],
  ];
  const BD = 'browsingData';
  let reading = null;
  let coldWarm = null; // {tabId, url, result}
  const kb = (b) => (typeof b === 'number' ? `${Math.round(b / 102.4) / 10} KB` : '—');
  const redact = (u) => (IonSEO.NetRecords ? IonSEO.NetRecords.redactUrl(u) : u);

  P.cacheFor = function cacheFor() {
    const c = state.cache;
    return c && state.tab && c.tabId === state.tab.id && state.scan && IonSEO.Canonical.noHash(c.url) === IonSEO.Canonical.noHash(state.scan.url) ? c : null;
  };

  function headersMap() {
    const out = Object.assign({}, (state.cache && state.cache.headers) || {});
    const http = state.scan ? P.httpFor(state.scan) : null;
    if (http && http.doc && http.doc.ok && http.doc.headers && !out[state.scan.url]) out[state.scan.url] = { status: http.doc.status, headers: http.doc.headers, src: 'http' };
    return out;
  }

  function analyze(scan) {
    return C().analyze({ url: scan.url, nav: scan.nav, resources: scan.resources, headers: headersMap() });
  }

  P.cacheRead = async function cacheRead() {
    if (reading) return reading;
    reading = (async () => {
      if (!state.tab || !P.hasAccess()) {
        els.cacheStatus.textContent = t('analyzeNoAccess');
        return null;
      }
      const tabId = state.tab.id;
      els.cacheStatus.textContent = t('resReading');
      const scan = await P.resSend({ type: MSG.RES_SCAN });
      if (!state.tab || state.tab.id !== tabId || !scan || !scan.ok) {
        els.cacheStatus.textContent = t('resFailed');
        return null;
      }
      const prev = P.cacheFor();
      state.cache = { tabId, url: state.scan ? state.scan.url : scan.url, scan, headers: prev ? prev.headers : {}, skipped: prev ? prev.skipped : 0, at: Date.now() };
      state.cache.analysis = analyze(scan);
      render();
      els.cacheStatus.textContent = t('cchReadDone', state.cache.analysis.rows.length);
      P.setExtraFindings('cache', state.cache.analysis.findings);
      return state.cache;
    })();
    try {
      return await reading;
    } finally {
      reading = null;
    }
  };

  // F-CCH-03: nagłówki zasobów statycznych — wyłącznie po kliknięciu.
  P.cacheCheckHeaders = async function cacheCheckHeaders() {
    let c = P.cacheFor() || (await P.cacheRead());
    if (!c) return null;
    const list = C().headCandidates(c.scan, 40);
    const http = state.scan ? P.httpFor(state.scan) : null;
    if (!http) list.unshift({ url: c.url.replace(/#.*$/, ''), type: 'document' });
    let done = 0;
    let skipped = 0;
    const failed = new Map();
    const out = Object.assign({}, c.headers);
    els.cacheHeadersStatus.textContent = t('cchHeadersRunning', 0, list.length);
    const queue = list.slice();
    const worker = async () => {
      while (queue.length) {
        const item = queue.shift();
        const res = await P.checkStatus(item.url);
        if (res && res.error === 'needs-permission') skipped++;
        else if (res && res.ok !== false && res.headers) out[item.url] = { status: res.status, headers: res.headers, src: 'head' };
        else {
          // Bez nagłówków z innego powodu niż brak zgody — liczymy powody, żeby status je pokazał (dawniej: cisza).
          const why = (res && (res.error || (res.status ? `HTTP ${res.status}` : ''))) || 'no-response';
          failed.set(why, (failed.get(why) || 0) + 1);
        }
        done++;
        els.cacheHeadersStatus.textContent = t('cchHeadersRunning', done, list.length);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    c = P.cacheFor();
    if (!c) {
      els.cacheHeadersStatus.textContent = t('cchHeadersStale'); // dawniej: ciche porzucenie wyniku po zmianie karty / adresu
      return null;
    }
    c.headers = out;
    c.skipped = skipped;
    c.analysis = analyze(c.scan);
    render();
    const failedTotal = [...failed.values()].reduce((a, b) => a + b, 0);
    els.cacheHeadersStatus.textContent = t('cchHeadersDone', c.analysis.checked, skipped) + (failedTotal ? ` ${t('cchHeadersFailed', failedTotal, [...failed].map(([k, v]) => `${k} ×${v}`).join(', '))}` : '');
    P.setExtraFindings('cache', c.analysis.findings);
    return c;
  };

  /*
   * F-CCH-01 przez webRequest (tryb zaawansowany): uzbrojenie karty w SW, jedno
   * przeładowanie, odbiór nagłówków odpowiedzi wszystkich zasobów domen ze zgodą.
   * Bez trybu (albo przed ponownym uruchomieniem wtyczki, D-93) — komunikat, bez żądań.
   */
  P.cacheReadWebRequest = async function cacheReadWebRequest() {
    if (!state.tab || !P.hasAccess()) return null;
    const tabId = state.tab.id;
    const st = await P.harSw({ type: MSG.HAR_STATUS });
    if (!st || !st.active) {
      els.cacheHeadersStatus.textContent = t(P.HAR_REASON_KEYS[(st && st.reason) || 'adv-off'] || 'harReasonAdvOff');
      return null;
    }
    const armed = await P.harSw({ type: MSG.HAR_ARM, tabId, purpose: 'cache' });
    if (!armed || !armed.armed) {
      els.cacheHeadersStatus.textContent = t(P.HAR_REASON_KEYS[(armed && armed.reason) || 'adv-off'] || 'harReasonAdvOff');
      return null;
    }
    els.cacheHeadersStatus.textContent = t('cchWrReloading');
    // v1.6.2 (WL-30): bez bypassCache zasoby z pamięci podręcznej nie generują żądań i webRequest ich nie widzi (im lepszy cache, tym mniej audytu).
    await P.reloadAndWait({ bypassCache: true });
    await P.sleep(1500); // zasoby ładowane po load
    const taken = await P.harSw({ type: MSG.HAR_TAKE, tabId });
    if (!state.tab || state.tab.id !== tabId) return null;
    const heads = {};
    for (const e of (taken && taken.entries) || []) {
      if (!e.responseHeaders || e.redirected || e.error) continue;
      const h = Object.create(null); // nazwy nagłówków z sieci bez kolizji z Object.prototype
      for (const x of e.responseHeaders) h[x.name.toLowerCase()] = h[x.name.toLowerCase()] !== undefined ? `${h[x.name.toLowerCase()]}, ${x.value}` : x.value;
      heads[e.url] = { status: e.status, headers: h, src: 'webRequest' };
    }
    state.contentReady = false;
    state.cache = null;
    const c = await P.cacheRead();
    if (!c) return null;
    c.headers = Object.assign({}, c.headers, heads);
    c.analysis = analyze(c.scan);
    render();
    const missing = c.analysis.rows.length - c.analysis.checked;
    els.cacheHeadersStatus.textContent = t('cchWrDone', Object.keys(heads).length, c.analysis.checked) + (missing > 0 ? ` ${t('cchWrMissing', missing)}` : '') + (taken && taken.incomplete ? ` ${t('harWarnIncomplete')}` : '');
    P.setExtraFindings('cache', c.analysis.findings);
    return c;
  };

  const SRC_KEYS = { head: 'cchSrcHead', webRequest: 'cchSrcWr', http: 'cchSrcHttp' };
  function policyText(r) {
    if (!r.policy) return '';
    const p = r.policy;
    const parts = [p.cacheControl || t('cchNoHeader')];
    if (p.age !== null) parts.push(`Age ${C().fmtAge(p.age)}`);
    parts.push(p.etag || p.lastModified ? [p.etag ? 'ETag' : '', p.lastModified ? 'Last-Modified' : ''].filter(Boolean).join('+') : t('cchNoValidatorShort'));
    if (p.vary) parts.push(`Vary: ${p.vary.slice(0, 60)}`);
    return parts.join(' · ');
  }
  P.cachePolicyText = policyText;

  function render() {
    const c = P.cacheFor();
    els.cacheChips.textContent = '';
    els.cacheTable.textContent = '';
    els.cacheFindings.textContent = '';
    if (!c) return;
    const A = c.analysis;
    for (const [k, v] of [['cchFromNetwork', A.counts.network], ['cchFromCache', A.counts.cache], ['cchFromRevalidated', A.counts.revalidated], ['cchFromUnknown', A.counts.unknown], ['cchChecked', A.checked]]) {
      els.cacheChips.appendChild(P.el('span', `ion-chip${v ? '' : ' zero'}`, `${t(k)}: ${v}`));
    }
    P.renderFindings(els.cacheFindings, A.findings);
    const tbl = P.createTable({
      container: els.cacheTable,
      pageSize: 50,
      columns: [
        { labelKey: 'colUrl', role: 'primary', value: (r) => redact(r.url) },
        { labelKey: 'colType', role: 'badge', value: (r) => t((P.RES_TYPE_KEYS || {})[r.type] || 'resOther') },
        { labelKey: 'colCacheFrom', value: (r) => t(FROM_KEYS[r.from]) },
        { labelKey: 'resTransfer', value: (r) => (r.transfer === null ? '' : kb(r.transfer)) },
        { labelKey: 'colCacheControl', role: 'secondary', value: policyText },
        { labelKey: 'colCdn', value: (r) => r.cdn || '' },
        { labelKey: 'colIssues', value: (r) => (r.findings || []).map((f) => t(f.msgKey, ...f.params)).join(' · ') },
      ],
    });
    tbl.setRows(A.rows);
  }

  // ---------- F-CCH-04: czyszczenie ----------
  async function renderPerm() {
    const has = await P.optPerm.has(BD);
    P.show(els.cachePerm, !has);
    for (const box of els.cacheClearOpts.querySelectorAll('input[data-clear]')) {
      const type = box.dataset.clear;
      const needBd = type === 'cache';
      const needCki = type === 'cookies';
      box.disabled = (needBd && !has) || (needCki && !chrome.cookies);
      box.closest('label').title = box.disabled ? t(needBd ? 'cchNeedBrowsingData' : 'cchNeedCookies') : '';
      if (box.disabled) box.checked = false;
    }
    return has;
  }

  function selected() {
    return [...els.cacheClearOpts.querySelectorAll('input[data-clear]')].filter((b) => b.checked && !b.disabled).map((b) => b.dataset.clear);
  }

  P.cacheClear = async function cacheClear() {
    const what = selected();
    if (!what.length) {
      els.cacheClearStatus.textContent = t('cchClearNothing');
      return null;
    }
    if (!state.tab || !P.hasAccess()) return null;
    const origin = P.tabOrigin();
    const cookies = what.includes('cookies') && chrome.cookies ? (await P.cookiesRead()) || [] : [];
    const info = await P.resSend({ type: MSG.STORAGE_INFO });
    const labels = what.map((w) => t(CLEAR_TYPES.find((x) => x[0] === w)[1])).join(', ');
    const detail = t('cchClearDetail', origin, cookies.length, info && info.local ? info.local.keys : '?', info ? info.registrations.length : '?', info ? info.caches.length : '?');
    const ok = await P.confirmBox(els.cacheConfirm, { text: t('cchClearConfirm', labels, origin), detail });
    if (!ok) {
      els.cacheClearStatus.textContent = t('opCancelled');
      return null;
    }
    const res = await P.clearSiteData(what, cookies);
    if (res.aborted) {
      els.cacheClearStatus.textContent = t('backupFailed');
      return null;
    }
    els.cacheClearStatus.textContent = t('cchClearDone', labels) + (res.cookies ? ` ${t('cchClearCookiesUndo', res.cookies)}` : '') + (res.fallback ? ` ${t('cchClearFallback')}` : '');
    state.cache = null;
    return res;
  };

  /*
   * Wspólne z „trybem czystym” (cookies.js): ciasteczka przez chrome.cookies
   * z kopią do cofnięcia, magazyny i HTTP cache przez browsingData dla
   * originu karty, a bez browsingData — content script (bez HTTP cache).
   */
  P.clearSiteData = async function clearSiteData(what, cookies) {
    const out = { cookies: 0, fallback: false };
    const origin = P.tabOrigin();
    if (what.includes('cookies') && chrome.cookies && cookies && cookies.length) {
      // Kopia = pełny stan ciasteczek serwisu (cofnięcie w zakładce Ciasteczka przywraca go 1:1).
      if (!(await P.cookieBackup((await P.cookiesRead()) || cookies, 'undoLabelClear'))) return Object.assign(out, { aborted: true });
      out.cookies = await P.cookiesRemove(cookies);
    }
    const types = {};
    for (const w of what) if (w !== 'cookies') types[w] = true;
    if (!Object.keys(types).length) return out;
    if (chrome.browsingData && (await P.optPerm.has(BD)) && origin) {
      await chrome.browsingData.remove({ origins: [origin] }, types);
    } else {
      out.fallback = true;
      delete types.cache;
      if (types.localStorage) types.sessionStorage = true;
      await P.resSend({ type: MSG.STORAGE_CLEAR, what: types });
    }
    return out;
  };

  // ---------- F-CCH-05 ----------
  P.cacheSwRead = async function cacheSwRead() {
    const info = await P.resSend({ type: MSG.STORAGE_INFO });
    const box = els.cacheSw;
    box.textContent = '';
    if (!info || !info.ok) {
      els.cacheSwStatus.textContent = t('resFailed');
      return null;
    }
    box.appendChild(P.el('p', 'ion-muted', t('swSummary', info.registrations.length, info.controlled ? t('yes') : t('no'), info.caches.length, info.local.keys === null ? '?' : info.local.keys, info.session.keys === null ? '?' : info.session.keys, info.indexedDB ? info.indexedDB.length : '?')));
    if (!info.supported) box.appendChild(P.el('p', 'ion-muted', t('swUnsupported')));
    const list = P.el('ul', 'ion-plain-list');
    for (const r of info.registrations) {
      const li = P.el('li', 'ion-sw-row');
      li.appendChild(P.el('span', 'ion-wrap-anywhere', t('swRow', r.scope, r.script, r.state || '—')));
      const btn = P.el('button', 'ion-btn danger ion-btn-small', t('btnSwUnregister'));
      P.tip(btn, 'tipSwUnregister');
      btn.type = 'button';
      btn.dataset.swScope = r.scope;
      btn.addEventListener('click', () => P.busy(btn, () => unregister(r.scope)));
      li.appendChild(btn);
      list.appendChild(li);
    }
    box.appendChild(list);
    if (info.caches.length) {
      box.appendChild(P.el('div', 'ion-card-title', t('cacheStorageTitle')));
      const ul = P.el('ul', 'ion-list-small');
      for (const c of info.caches) ul.appendChild(P.el('li', 'ion-wrap-anywhere', t('cacheStorageRow', c.name, c.entries === null ? '?' : c.entries)));
      box.appendChild(ul);
    }
    els.cacheSwStatus.textContent = info.controlled ? t('swControlledWarn') : '';
    return info;
  };

  async function unregister(scope) {
    const ok = await P.confirmBox(els.cacheSwConfirm, { text: t('swUnregisterConfirm', scope) });
    if (!ok) {
      els.cacheSwStatus.textContent = t('opCancelled');
      return null;
    }
    const res = await P.resSend({ type: MSG.SW_UNREGISTER, scope });
    els.cacheSwStatus.textContent = res && res.ok ? t('swUnregistered', res.unregistered) : t('resFailed');
    await P.cacheSwRead();
    return res;
  }

  // ---------- F-CCH-06: zimny vs ciepły start ----------
  async function measure() {
    await P.sleep(1500); // LCP i zasoby po load
    state.contentReady = false;
    const scan = await P.resSend({ type: MSG.RES_SCAN });
    return scan && scan.ok ? { nav: scan.nav, resources: scan.resources, lcp: scan.paints ? scan.paints.lcp : null, fcp: scan.paints ? scan.paints.fcp : null } : null;
  }

  P.cacheColdWarm = async function cacheColdWarm() {
    if (!state.tab || !P.hasAccess()) return null;
    const tabId = state.tab.id;
    const url = P.pageUrl();
    const hasBd = !!chrome.browsingData && (await P.optPerm.has(BD));
    const ok = await P.confirmBox(els.cacheCwConfirm, { text: t(hasBd ? 'cwConfirmBd' : 'cwConfirmBypass', P.tabOrigin()), danger: hasBd });
    if (!ok) {
      els.cacheCwStatus.textContent = t('opCancelled');
      return null;
    }
    els.cacheCwStatus.textContent = t('cwCold');
    if (hasBd) await chrome.browsingData.remove({ origins: [P.tabOrigin()] }, { cache: true });
    await P.reloadAndWait(hasBd ? {} : { bypassCache: true });
    const cold = await measure();
    if (cold) cold.mode = hasBd ? 'cleared' : 'bypass';
    els.cacheCwStatus.textContent = t('cwWarm');
    await P.reloadAndWait({});
    const warm = await measure();
    if (!cold || !warm || !state.tab || state.tab.id !== tabId) {
      els.cacheCwStatus.textContent = t('cwFailed');
      return null;
    }
    coldWarm = { tabId, url, result: C().compareStarts(cold, warm) };
    renderColdWarm();
    els.cacheCwStatus.textContent = t('cwDone');
    return coldWarm.result;
  };

  function renderColdWarm() {
    const box = els.cacheCw;
    box.textContent = '';
    if (!coldWarm || !state.tab || coldWarm.tabId !== state.tab.id) return;
    const R = coldWarm.result;
    const ms = (v) => (v === null ? '—' : `${v} ms`);
    const rows = [
      ['cwRequests', R.cold.requests, R.warm.requests, R.diff.requests],
      ['cwTransfer', kb(R.cold.transfer), kb(R.warm.transfer), R.diff.transfer === null ? '—' : kb(R.diff.transfer)],
      ['cwCached', R.cold.cached, R.warm.cached, R.diff.cached],
      ['cwTtfb', ms(R.cold.ttfb), ms(R.warm.ttfb), ms(R.diff.ttfb)],
      ['cwFcp', ms(R.cold.fcp), ms(R.warm.fcp), ms(R.diff.fcp)],
      ['cwLcp', ms(R.cold.lcp), ms(R.warm.lcp), ms(R.diff.lcp)],
      ['cwLoad', ms(R.cold.load), ms(R.warm.load), ms(R.diff.load)],
    ];
    const wrap = P.el('div', 'ion-table-wrap');
    const tbl = P.el('table', 'ion-table');
    const head = P.el('tr');
    for (const h of ['colMetric', 'cwColdCol', 'cwWarmCol', 'cwDiffCol']) head.appendChild(P.el('th', null, t(h)));
    tbl.appendChild(head);
    for (const [k, ...v] of rows) {
      const tr = P.el('tr');
      tr.appendChild(P.el('td', null, t(k)));
      for (const x of v) tr.appendChild(P.el('td', null, x));
      tbl.appendChild(tr);
    }
    wrap.appendChild(tbl);
    box.appendChild(wrap);
    box.appendChild(P.el('p', 'ion-muted', t(R.coldMode === 'cleared' ? 'cwModeCleared' : 'cwModeBypass') + (R.savedPct === null ? '' : ` ${t('cwSaved', R.savedPct)}`)));
  }

  P.cacheRows = function cacheRows() {
    const c = P.cacheFor();
    if (!c) return [];
    const src = (url) => (c.headers[url] && SRC_KEYS[c.headers[url].src] ? t(SRC_KEYS[c.headers[url].src]) : '');
    return c ? c.analysis.rows.map((r) => ({ url: redact(r.url), type: r.type, from: t(FROM_KEYS[r.from]), transfer: r.transfer === null ? '' : r.transfer, status: r.status || '', cacheControl: r.policy ? r.policy.cacheControl || '' : '', maxAge: r.policy && r.policy.maxAge !== null ? r.policy.maxAge : '', sMaxAge: r.policy && r.policy.sMaxAge !== null ? r.policy.sMaxAge : '', age: r.policy && r.policy.age !== null ? r.policy.age : '', etag: r.policy ? (r.policy.etag ? t('yes') : t('no')) : '', lastModified: r.policy ? (r.policy.lastModified ? t('yes') : t('no')) : '', vary: r.policy ? r.policy.vary || '' : '', cdn: r.cdn || '', headersSource: r.policy ? src(r.url) : '', issues: (r.findings || []).map((f) => t(f.msgKey, ...f.params)).join(' · ') })) : [];
  };
  P.cacheJson = function cacheJson() {
    const c = P.cacheFor();
    return c ? { url: redact(c.url), measuredAt: new Date(c.at).toISOString(), counts: c.analysis.counts, checked: c.analysis.checked, skippedNoPermission: c.skipped, findings: c.analysis.findings, rows: c.analysis.rows.map((r) => Object.assign({}, r, { url: redact(r.url) })), coldWarm: coldWarm && coldWarm.tabId === c.tabId ? coldWarm.result : null } : null;
  };

  P.views.cache = {
    render() {
      P.show(els.cachePlaceholder, false);
      P.show(els.cacheResults, true);
      render();
      renderColdWarm();
      if (state.view === 'cache') {
        renderPerm();
        if (!P.cacheFor()) P.cacheRead();
      }
    },
    clear() {
      state.cache = null;
      P.show(els.cachePlaceholder, true);
      P.show(els.cacheResults, false);
      for (const k of ['cacheStatus', 'cacheHeadersStatus', 'cacheClearStatus', 'cacheSwStatus']) els[k].textContent = '';
      els.cacheSw.textContent = '';
      els.cacheConfirm.textContent = '';
    },
    onShow() {
      renderPerm();
      if (state.analysis && !P.cacheFor()) P.cacheRead();
    },
  };

  P.bindCacheEvents = function bindCacheEvents() {
    Object.assign(els, {
      cachePlaceholder: P.qs('#cache-placeholder'),
      cacheResults: P.qs('#cache-results'),
      cacheStatus: P.qs('#cache-status'),
      cacheChips: P.qs('#cache-chips'),
      cacheFindings: P.qs('#cache-findings'),
      cacheTable: P.qs('#cache-table'),
      cacheHeadersStatus: P.qs('#cache-headers-status'),
      cachePerm: P.qs('#cache-perm'),
      cacheClearOpts: P.qs('#cache-clear-opts'),
      cacheConfirm: P.qs('#cache-confirm'),
      cacheClearStatus: P.qs('#cache-clear-status'),
      cacheSw: P.qs('#cache-sw'),
      cacheSwConfirm: P.qs('#cache-sw-confirm'),
      cacheSwStatus: P.qs('#cache-sw-status'),
      cacheCw: P.qs('#cache-cw'),
      cacheCwConfirm: P.qs('#cache-cw-confirm'),
      cacheCwStatus: P.qs('#cache-cw-status'),
    });
    for (const [type, key, checked] of CLEAR_TYPES) {
      const label = P.el('label', 'ion-www-row');
      const box = P.el('input');
      box.type = 'checkbox';
      box.dataset.clear = type;
      box.id = `cache-clear-${type}`;
      box.checked = checked;
      label.append(box, document.createTextNode(` ${t(key)}`));
      els.cacheClearOpts.appendChild(label);
    }
    P.bindBusy(P.qs('#btn-cache-scan'), () => P.cacheRead());
    P.bindBusy(P.qs('#btn-cache-headers'), () => P.cacheCheckHeaders());
    P.bindBusy(P.qs('#btn-cache-wr'), () => P.cacheReadWebRequest());
    P.qs('#btn-cache-reload').addEventListener('click', () => state.tab && chrome.tabs.reload(state.tab.id, { bypassCache: true }));
    // Prośba o browsingData — pierwsze wywołanie w obsłudze kliknięcia (gest).
    P.qs('#btn-cache-perm').addEventListener('click', () =>
      P.optPerm.request(BD).then(async (ok) => {
        els.cacheClearStatus.textContent = t(ok ? 'permGranted' : 'permDenied', BD);
        await renderPerm();
      }),
    );
    P.bindBusy(P.qs('#btn-cache-clear'), () => P.cacheClear());
    P.bindBusy(P.qs('#btn-cache-sw'), () => P.cacheSwRead());
    P.bindBusy(P.qs('#btn-cache-cw'), () => P.cacheColdWarm());
  };
})();
