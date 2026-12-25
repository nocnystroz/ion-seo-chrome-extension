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
  const consent = P.consentState(); // v1.7.2 (F-02): opt-in dla adresów lokalnych, zgody nadane w tym przebiegu

  const PROBLEM_KEYS = { format: 'hlpFormat', lang: 'hlpLang', 'lang-suspicious': 'hlpSuspicious', region: 'hlpRegion', 'region-numeric': 'hlpRegionNumeric' };
  const VERDICT_KEYS = { ok: 'hrOk', 'no-return': 'hrNoReturn', 'code-mismatch': 'hrCodeMismatch', status: 'hrStatus', redirect: 'hrRedirect', noindex: 'hrNoindex', 'canonical-other': 'hrCanonicalOther', blocked: 'hrBlocked', error: 'hrError' };

  const MATRIX_KEYS = { 'self-ok': ['✓', 'hrmSelfOk'], 'self-missing': ['✗', 'hrmSelfMissing'], yes: ['✓', 'hrmYes'], no: ['✗', 'hrmNo'], unknown: ['?', 'hrmUnknown'] };
  const LANG_NAMES = { pl: 'detLangPl', en: 'detLangEn', de: 'detLangDe', fr: 'detLangFr', es: 'detLangEs', it: 'detLangIt', nl: 'detLangNl' };

  // v1.6.0 (F-09 e): macierz zwrotności (wiersz wskazuje kolumnę). Tylko po „Sprawdź linki zwrotne”.
  function renderMatrix(a, ret) {
    const box = els.idxHreflangMatrix;
    if (!box) return;
    box.textContent = '';
    if (!ret || !ret.rows.length) return;
    const m = IonSEO.Hreflang.matrix({ pageUrl: a.scan.url, canonical: a.canonical.effective, entries: a.hreflang.entries, rows: ret.rows });
    if (m.versions.length < 2) return;
    box.appendChild(P.el('div', 'ion-subtitle', t('hreflangMatrixTitle')));
    box.appendChild(P.el('p', 'ion-muted', t('hreflangMatrixHint')));
    const wrap = P.el('div', 'ion-table-wrap');
    const tbl = P.el('table', 'ion-hl-matrix');
    const short = (v, i) => (v.codes.length ? v.codes.join(', ') : i === 0 ? t('hreflangMatrixThis') : '—');
    const head = P.el('tr');
    head.appendChild(P.el('th', null, t('hreflangMatrixCorner')));
    m.versions.forEach((v, i) => {
      const th = P.el('th', null, short(v, i));
      th.scope = 'col';
      th.title = v.url;
      head.appendChild(th);
    });
    tbl.appendChild(head);
    m.versions.forEach((v, i) => {
      const tr = P.el('tr');
      const th = P.el('th', null, `${short(v, i)}${v.self ? ` (${t('hreflangMatrixThis')})` : ''}`);
      th.scope = 'row';
      th.title = v.url;
      tr.appendChild(th);
      m.cells[i].forEach((c, j) => {
        const [sym, key] = MATRIX_KEYS[c];
        const td = P.el('td', `m-${c}`, sym);
        td.setAttribute('aria-label', t(key, short(v, i), short(m.versions[j], j)));
        tr.appendChild(td);
      });
      tbl.appendChild(tr);
    });
    wrap.appendChild(tbl);
    box.appendChild(wrap);
  }

  // v1.6.0 (F-09 a, b, f): języki deklarowane na stronie i heurystyka treści.
  function renderI18n(a) {
    const box = els.idxI18n;
    if (!box) return;
    box.textContent = '';
    const i = a.i18n;
    if (!i) return;
    box.appendChild(P.el('div', 'ion-subtitle', t('i18nTitle')));
    const dl = P.el('dl', 'ion-dl');
    const det = i.detected ? t('i18nDetected', t(LANG_NAMES[i.detected.lang]), i.detected.hits, i.detected.words) : t('i18nDetectedNone');
    for (const [k, v] of [['i18nHtmlLang', a.scan.lang || t('valueMissing')], ['i18nContentLanguage', i.contentLanguage || (P.httpFor(a.scan) ? t('valueMissing') : t('valueNotFetched'))], ['i18nOgLocale', i.ogLocale || t('valueMissing')], ['i18nHreflangSelf', a.hreflang.selfCode || '—'], ['i18nTextLang', det]]) dl.append(P.el('dt', null, t(k)), P.el('dd', null, v));
    box.appendChild(dl);
    P.renderFindings(box.appendChild(P.el('div')), i.findings, { noneKey: 'i18nNoMismatch' }); // WU-05: zdanie zakresowe, nie „Brak wykrytych problemów”
    box.appendChild(P.el('p', 'ion-muted', t('i18nGoogleNote')));
  }

  // v1.6.0: lista żądań „Sprawdź linki zwrotne” widoczna przed kliknięciem (jak w „Pełnym audycie”).
  function renderRequests(targets) {
    const d = els.hreflangRequests;
    if (!d) return;
    P.show(d, targets.length > 0);
    if (!targets.length) return;
    const own = state.hostname || '';
    const other = new Set(targets.map((x) => { try { return new URL(x.url).hostname; } catch { return ''; } }).filter((h) => h && h !== own));
    els.hreflangRequestsSummary.textContent = t('hreflangRequests', targets.length, other.size);
    els.hreflangRequestsList.textContent = '';
    for (const x of targets) els.hreflangRequestsList.appendChild(P.el('li', null, `GET ${IonSEO.NetRecords ? IonSEO.NetRecords.redactUrl(x.url) : x.url}`));
  }

  P.renderHreflang = function renderHreflang(a) {
    const box = els.idxHreflang;
    box.textContent = '';
    const h = a.hreflang;
    renderI18n(a);
    if (!h.entries.length) {
      box.appendChild(P.el('p', 'ion-muted', t('hreflangNone')));
      P.renderFindings(els.idxHreflangFindings, h.findings);
      P.show(els.btnHreflangCheck, false);
      renderRequests([]);
      if (els.idxHreflangMatrix) els.idxHreflangMatrix.textContent = '';
      els.idxHreflangReturn.textContent = '';
      return;
    }
    // v1.6.0 (U-03): wiersze dwuliniowe — kod i adres w pierwszych liniach, źródło i uwagi po rozwinięciu.
    box.appendChild(P.listTable([
      { labelKey: 'colHreflangCode', role: 'primary' },
      { labelKey: 'colSource', role: 'badge' },
      { labelKey: 'colUrl', role: 'secondary', cls: 'ion-col-url' },
      { labelKey: 'colIssues' },
    ], h.entries.map((e) => ({
      cls: !e.parsed.ok || e.parsed.problem ? 'ion-row-warn' : e.self ? 'ion-row-important' : null,
      cells: [e.code, e.source === 'header' ? t('srcHeader') : 'HTML', e.abs, [e.self ? t('hreflangSelf') : '', e.parsed.problem ? t(PROBLEM_KEYS[e.parsed.problem], e.parsed.suggestion || '—') : '', e.relative ? t('hreflangRelative') : ''].filter(Boolean).join(' · ')],
    }))));
    if (h.sitemap) box.appendChild(P.el('p', 'ion-muted', t(h.sitemap.same === false ? 'hreflangSitemapDiff' : 'hreflangSitemapCount', h.sitemap.count)));
    P.renderFindings(els.idxHreflangFindings, h.findings);
    const targets = IonSEO.Hreflang.returnTargets(h);
    P.show(els.btnHreflangCheck, targets.length > 0);
    renderRequests(targets);
    const ret = P.hreflangReturnFor(a.scan);
    els.idxHreflangReturn.textContent = '';
    P.show(els.hreflangPermission, !!(ret && ret.blocked.length));
    P.consentGrantedRender(els.hreflangGranted, consent);
    if (ret) {
      els.hreflangPermissionText.textContent = ret.blocked.length ? t('permNeeded', ret.blocked.map((o) => IonSEO.Permissions.hostnameFromOrigin(o)).slice(0, IonSEO.Permissions.CONSENT_LIMIT).join(', ')) : '';
      if (ret.blocked.length) P.consentRender({ extra: els.hreflangConsent, btn: els.btnHreflangAllow, origins: ret.blocked, st: consent, rerender: () => renderHreflang(a) });
      els.idxHreflangReturn.appendChild(P.listTable([
        { labelKey: 'colHreflangCode', role: 'primary' },
        { labelKey: 'colVerdict', role: 'badge' },
        { labelKey: 'colUrl', role: 'secondary', cls: 'ion-col-url' },
        { labelKey: 'colStatus' },
      ], ret.rows.map((r) => ({ cls: r.verdict === 'ok' ? null : 'ion-row-warn', cells: [r.code, t(VERDICT_KEYS[r.verdict], r.theirCode || ''), r.url, r.status === null ? '—' : r.status] }))));
    }
    renderMatrix(a, ret);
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
        const row = IonSEO.Hreflang.checkReturn({ pageUrl: scan.url, canonical: a.canonical.effective, selfCode: a.hreflang.selfCode, selfCodes: a.hreflang.selfCodes, target, res });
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
    Object.assign(els, { idxHreflangMatrix: P.qs('#idx-hreflang-matrix'), idxI18n: P.qs('#idx-i18n'), hreflangRequests: P.qs('#hreflang-requests'), hreflangRequestsSummary: P.qs('#hreflang-requests-summary'), hreflangRequestsList: P.qs('#hreflang-requests-list') });
    P.bindBusy(els.btnHreflangCheck, () => P.hreflangCheckReturn());
    // Jedno okno zgody na wszystkie domeny wersji językowych (gest: bez await przed request).
    els.btnHreflangAllow.addEventListener('click', () => {
      const ret = state.scan && P.hreflangReturnFor(state.scan);
      if (!ret || !ret.blocked.length) return;
      P.consentRequest(ret.blocked, consent).then(({ granted, plan }) => {
        if (!plan.selected.length) return;
        if (!granted) {
          els.hreflangStatus.textContent = t('bannerAllowDenied');
          return;
        }
        const sel = new Set(plan.selected);
        P.consentGrantedRender(els.hreflangGranted, consent);
        P.hreflangCheckReturn(ret.rows.filter((r) => r.verdict === 'blocked' && sel.has(r.origin)).map((r) => ({ url: r.url, code: r.code })));
      });
    });
  };
})();
