/*
 * Ion SEO — statusy linków w zakładce „Linki” (F-LNK-02, dokończenie
 * F-LNK-03 „zepsute”). Żądania tylko po kliknięciu „Sprawdź statusy”:
 * HEAD, przy błędzie GET (popup/modules/fetcher.js → P.checkStatus), bez
 * cookies, kolejka 1–4 równoległych z odstępem per host (shared/queue.js).
 *
 * Zakres domyślny: linki wewnętrzne (ta sama domena — content script, bez
 * nowej zgody). „Wszystkie”: domeny zewnętrzne bez zgody NIE są pytane;
 * zbieramy je i prosimy o nie JEDNYM oknem zgody (03-PLAN §4 p.3), po
 * którym sprawdzamy tylko te zablokowane cele.
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state } = P;
  const U = () => IonSEO.UrlStatus;

  const CAT_KEYS = { ok: 'lstOk', redirect: 'lstRedirect', 'client-error': 'lstClientError', 'server-error': 'lstServerError', network: 'lstNetwork', blocked: 'lstBlocked' };
  const CAT_CLS = { ok: 'ok', redirect: 'warn', 'client-error': 'err', 'server-error': 'err', network: 'err', blocked: '' };
  let table = null;
  const consent = P.consentState(); // v1.7.2 (F-02): opt-in dla adresów lokalnych i zgody nadane w tym przebiegu

  P.linkStatusFor = function linkStatusFor() {
    const s = state.linkStatus;
    return s && state.tab && s.tabId === state.tab.id && state.scan && s.url === state.scan.url ? s : null;
  };
  P.linkStatusBrokenIds = () => {
    const s = P.linkStatusFor();
    return new Set(s && s.summary ? s.summary.brokenIds : []);
  };

  function statusText(r) {
    if (r.category === 'blocked') return t('lstNeedsPermission');
    if (r.error === 'timeout') return t('lstTimeout');
    if (r.error) return t('lstError', r.error);
    return String(r.status);
  }

  const COLUMNS = [
    { labelKey: 'colUrl', value: (x) => x.target.url, cls: 'ion-col-url', role: 'primary' },
    { labelKey: 'colStatus', value: (x) => statusText(x.result), role: 'badge' },
    { labelKey: 'colCategory', value: (x) => t(CAT_KEYS[x.result.category]) },
    { labelKey: 'colFinalUrl', value: (x) => (x.result.redirected ? x.result.finalUrl : ''), cls: 'ion-col-url', role: 'secondary' },
    { labelKey: 'colCount', value: (x) => x.target.count },
    { labelKey: 'colMethod', value: (x) => x.result.method || '' },
    { labelKey: 'colDuration', value: (x) => (typeof x.result.ms === 'number' ? `${x.result.ms} ms` : '') },
  ];

  const FILTERS = {
    all: () => true,
    broken: (x) => ['client-error', 'server-error', 'network'].includes(x.result.category),
    redirect: (x) => x.result.category === 'redirect',
    blocked: (x) => x.result.category === 'blocked',
    ok: (x) => x.result.category === 'ok',
  };

  function render() {
    const s = P.linkStatusFor();
    P.show(els.lstOutput, !!(s && s.rows.length));
    P.show(els.lstPermission, !!(s && s.summary && s.summary.blockedOrigins.length && !s.running));
    P.consentGrantedRender(els.lstGranted, consent);
    if (!s) return;
    if (s.summary && s.summary.blockedOrigins.length) {
      els.lstPermissionText.textContent = t('lstPermNeeded', s.summary.blockedOrigins.length, s.summary.blockedOrigins.map((o) => IonSEO.Permissions.hostnameFromOrigin(o)).slice(0, IonSEO.Permissions.CONSENT_LIMIT).join(', '));
      P.consentRender({ extra: els.lstConsent, btn: els.btnLstAllow, origins: s.summary.blockedOrigins, st: consent, rerender: render });
    }
    if (!s.rows.length) return;
    els.lstChips.textContent = '';
    // WU-06: w trakcie sprawdzania `summary` jest jeszcze null — częściowe wyniki liczymy na bieżąco.
    const sum = s.summary || U().summarize(s.rows);
    for (const c of U().CATEGORIES) {
      const n = sum.counts[c];
      els.lstChips.appendChild(P.el('span', `ion-chip${n ? '' : ' zero'}`, `${t(CAT_KEYS[c])}: ${n}`));
    }
    P.renderFindings(els.lstFindings, sum.findings);
    if (!table) table = P.createTable({ container: els.lstTable, columns: COLUMNS, rowId: (x) => x.target.ids[0] || null, onRowClick: (x) => x.target.ids[0] && P.scrollToElement(x.target.ids[0]), rowClass: (x) => (CAT_CLS[x.result.category] === 'err' ? 'ion-row-warn' : '') });
    const f = FILTERS[els.lstFilter.value] || FILTERS.all;
    table.setRows(s.rows.filter(f));
  }

  function setRunning(on) {
    P.show(els.btnLstRun, !on);
    P.show(els.btnLstStop, on);
  }

  // Sprawdza `list` celów (domyślnie wszystkie z zakresu). Wyniki dopisuje do
  // bieżącego stanu (ponowne sprawdzenie zablokowanych podmienia ich wiersze).
  P.linkStatusRun = async function linkStatusRun(onlyTargets) {
    const a = state.analysis;
    if (!a || !state.tab) return null;
    let s = P.linkStatusFor();
    if (s && s.running) return s.promise;
    const all = U().targets(P.part(a, 'links').links, { scope: els.lstScope.value });
    const list = onlyTargets || all.list;
    if (!s || !onlyTargets) {
      s = { tabId: state.tab.id, url: a.scan.url, scope: els.lstScope.value, rows: [], summary: null, skipped: all.skipped, running: false };
      state.linkStatus = s;
      table = null;
    }
    const byUrl = new Map(s.rows.map((r, i) => [r.target.url, i]));
    const settings = await P.Storage.getSettings();
    const q = IonSEO.Queue.create(list, (target) => P.checkStatus(target.url), {
      concurrency: els.lstConcurrency.value || settings.queueConcurrency,
      delayMs: settings.queueDelayMs,
      key: (target) => target.url,
      onResult: (target, res) => {
        const row = { target, result: U().describe(res, target.url) };
        if (byUrl.has(target.url)) s.rows[byUrl.get(target.url)] = row;
        else {
          byUrl.set(target.url, s.rows.length);
          s.rows.push(row);
        }
        const st = q.state();
        els.lstStatus.textContent = t('lstProgress', st.done, st.total);
      },
    });
    s.running = true;
    s.queue = q;
    setRunning(true);
    els.lstStatus.textContent = t('lstProgress', 0, list.length);
    s.promise = q.run().then((out) => {
      s.running = false;
      s.queue = null;
      s.summary = U().summarize(s.rows);
      setRunning(false);
      els.lstStatus.textContent = (out.cancelled ? t('lstStopped', out.done, out.total) : t('lstDone', out.done)) + (s.skipped ? ` ${t('lstSkipped', s.skipped, U().MAX_TARGETS)}` : '');
      render();
      if (state.analysis) P.views.links.refreshHighlight && P.views.links.refreshHighlight();
      return s;
    });
    return s.promise;
  };

  // „Zezwól i sprawdź” — okno zgody w geście (przed jakimkolwiek await). v1.7.2 (F-02): ≤ 10 domen na okno, bez adresów
  // lokalnych / IP (chyba że opt-in); kolejne domeny — kolejnym kliknięciem.
  function onAllow() {
    const s = P.linkStatusFor();
    if (!s || !s.summary || !s.summary.blockedOrigins.length) return;
    P.consentRequest(s.summary.blockedOrigins, consent).then(({ granted, plan }) => {
      if (!plan.selected.length) return;
      if (!granted) {
        els.lstStatus.textContent = t('bannerAllowDenied');
        return;
      }
      const sel = new Set(plan.selected);
      const blocked = s.rows.filter((r) => r.result.category === 'blocked' && sel.has(r.result.origin)).map((r) => r.target);
      P.consentGrantedRender(els.lstGranted, consent);
      return P.linkStatusRun(blocked);
    });
  }

  P.linkStatusRowsForExport = function () {
    const s = P.linkStatusFor();
    return s ? s.rows.map((x) => ({ url: x.target.url, status: x.result.status === null ? '' : x.result.status, category: t(CAT_KEYS[x.result.category]), finalUrl: x.result.redirected ? x.result.finalUrl : '', count: x.target.count, kind: x.target.internal ? t('linkKindInternal') : t('linkKindExternal'), method: x.result.method || '', ms: x.result.ms === null ? '' : x.result.ms, error: x.result.error || '' })) : [];
  };
  P.linkStatusJson = function () {
    const s = P.linkStatusFor();
    return s ? { url: s.url, scope: s.scope, summary: s.summary, rows: s.rows.map((x) => Object.assign({ count: x.target.count, internal: x.target.internal }, x.result)) } : null;
  };

  P.linkStatusView = {
    render() {
      table = null;
      const s = P.linkStatusFor();
      if (!s) {
        els.lstStatus.textContent = '';
        setRunning(false);
      }
      render();
    },
  };

  P.bindLinkStatusEvents = function bindLinkStatusEvents() {
    els.btnLstRun.addEventListener('click', () => P.linkStatusRun());
    els.btnLstStop.addEventListener('click', () => {
      const s = P.linkStatusFor();
      if (s && s.queue) s.queue.cancel();
    });
    els.btnLstAllow.addEventListener('click', onAllow);
    els.lstFilter.addEventListener('change', render);
  };
})();
