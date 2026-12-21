/*
 * Ion SEO — karta „Hreflang” w zakładce Indeksacja (F-IDX-02, v0.5.0):
 * wpisy z HTML i nagłówka Link, poprawność kodów, x-default, konflikty, a po
 * kliknięciu „Sprawdź linki zwrotne” — surowy HTML każdej wersji językowej
 * (najwyżej 50, kolejka z odstępem per host, bez cookies). Ta sama domena
 * przez content script, inne tylko po zgodzie — JEDNO okno na wszystkie.
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state } = P;

  const PROBLEM_KEYS = { format: 'hlpFormat', lang: 'hlpLang', 'lang-suspicious': 'hlpSuspicious', region: 'hlpRegion', 'region-numeric': 'hlpRegionNumeric' };
  const VERDICT_KEYS = { ok: 'hrOk', 'no-return': 'hrNoReturn', 'code-mismatch': 'hrCodeMismatch', status: 'hrStatus', redirect: 'hrRedirect', noindex: 'hrNoindex', 'canonical-other': 'hrCanonicalOther', blocked: 'hrBlocked', error: 'hrError' };

  function table(heads, rows) {
    const wrap = P.el('div', 'ion-table-wrap');
    const tbl = P.el('table', 'ion-table');
    const tr = P.el('tr');
    for (const h of heads) tr.appendChild(P.el('th', null, t(h)));
    tbl.appendChild(tr);
    for (const r of rows) {
      const row = P.el('tr', r.cls || null);
      r.cells.forEach((v, i) => row.appendChild(P.el('td', i === 1 ? 'ion-col-url' : null, v)));
      tbl.appendChild(row);
    }
    wrap.appendChild(tbl);
    return wrap;
  }

  P.renderHreflang = function renderHreflang(a) {
    const box = els.idxHreflang;
    box.textContent = '';
    const h = a.hreflang;
    if (!h.entries.length) {
      box.appendChild(P.el('p', 'ion-muted', t('hreflangNone')));
      P.show(els.btnHreflangCheck, false);
      return;
    }
    box.appendChild(table(['colHreflangCode', 'colUrl', 'colSource', 'colIssues'], h.entries.map((e) => ({
      cls: !e.parsed.ok || e.parsed.problem ? 'ion-row-warn' : e.self ? 'ion-row-important' : null,
      cells: [e.code, e.abs, e.source === 'header' ? t('srcHeader') : 'HTML', [e.self ? t('hreflangSelf') : '', e.parsed.problem ? t(PROBLEM_KEYS[e.parsed.problem], e.parsed.suggestion || '—') : '', e.relative ? t('hreflangRelative') : ''].filter(Boolean).join(' · ')],
    }))));
    P.renderFindings(els.idxHreflangFindings, h.findings);
    P.show(els.btnHreflangCheck, IonSEO.Hreflang.returnTargets(h).length > 0);
    const ret = P.hreflangReturnFor(a.scan);
    els.idxHreflangReturn.textContent = '';
    P.show(els.hreflangPermission, !!(ret && ret.blocked.length));
    if (ret) {
      els.hreflangPermissionText.textContent = ret.blocked.length ? t('permNeeded', ret.blocked.map((o) => IonSEO.Permissions.hostnameFromOrigin(o)).join(', ')) : '';
      els.idxHreflangReturn.appendChild(table(['colUrl', 'colHreflangCode', 'colStatus', 'colVerdict'], ret.rows.map((r) => ({ cls: r.verdict === 'ok' ? null : 'ion-row-warn', cells: [r.url, r.code, r.status === null ? '—' : r.status, t(VERDICT_KEYS[r.verdict], r.theirCode || '')] }))));
    }
  };

  // Linki zwrotne: wyniki dla tego adresu w state.hreflangReturn (findings
  // trafiają do analizy przy przeliczeniu — core.js).
  P.hreflangCheckReturn = async function hreflangCheckReturn(only) {
    const a = state.analysis;
    if (!a) return null;
    const scan = a.scan;
    const prev = P.hreflangReturnFor(scan);
    const targets = only || IonSEO.Hreflang.returnTargets(a.hreflang);
    const settings = await P.Storage.getSettings();
    const rows = prev && only ? prev.rows.slice() : [];
    const index = new Map(rows.map((r, i) => [r.url, i]));
    els.hreflangStatus.textContent = t('hreflangChecking', 0, targets.length);
    let done = 0;
    const q = IonSEO.Queue.create(targets, (target) => P.fetchUrl(target.url, 'page'), {
      concurrency: settings.queueConcurrency,
      delayMs: settings.queueDelayMs,
      onResult: (target, res) => {
        const row = IonSEO.Hreflang.checkReturn({ pageUrl: scan.url, canonical: a.canonical.effective, selfCode: a.hreflang.selfCode, target, res });
        if (index.has(target.url)) rows[index.get(target.url)] = row;
        else {
          index.set(target.url, rows.length);
          rows.push(row);
        }
        els.hreflangStatus.textContent = t('hreflangChecking', ++done, targets.length);
      },
    });
    await q.run();
    if (!state.tab || !state.scan || state.scan.url !== scan.url) return null;
    const blocked = [...new Set(rows.filter((r) => r.verdict === 'blocked' && r.origin).map((r) => r.origin))];
    state.hreflangReturn = { tabId: state.tab.id, url: IonSEO.Canonical.noHash(scan.url), rows, blocked, findings: IonSEO.Hreflang.returnFindings(rows), at: Date.now() };
    els.hreflangStatus.textContent = t('hreflangChecked', rows.length);
    P.rebuildAnalysis();
    return state.hreflangReturn;
  };

  P.bindHreflangEvents = function bindHreflangEvents() {
    P.bindBusy(els.btnHreflangCheck, () => P.hreflangCheckReturn());
    // Jedno okno zgody na wszystkie domeny wersji językowych (gest: bez await przed request).
    els.btnHreflangAllow.addEventListener('click', () => {
      const ret = state.scan && P.hreflangReturnFor(state.scan);
      if (!ret || !ret.blocked.length) return;
      P.Permissions.request(ret.blocked).then((granted) => {
        if (!granted) {
          els.hreflangStatus.textContent = t('bannerAllowDenied');
          return;
        }
        P.hreflangCheckReturn(ret.rows.filter((r) => r.verdict === 'blocked').map((r) => ({ url: r.url, code: r.code })));
      });
    });
  };
})();
