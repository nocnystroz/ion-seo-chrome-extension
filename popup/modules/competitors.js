/*
 * Ion SEO — TF-IDF vs konkurencja (F-CNT-04, v1.4.0, D-141): karta w
 * widoku „Treść”.
 *
 * Żądania WYŁĄCZNIE po kliknięciu „Porównaj” i tylko do adresów wklejonych
 * przez użytkownika (≤ 10; także z „Wyślij do TF-IDF” w widoku SERP —
 * wtedy pole tylko się wypełnia, nic się nie pobiera). Inne domeny niż
 * karta — z panelu, bez cookies, po zgodzie (jedno okno na wszystkie
 * brakujące domeny, jak Lista URL); ta sama domena — content script
 * (P.fetchUrl). Pobrany HTML jest parsowany DOMParserem (bez skryptów),
 * przechowywany tylko w pamięci panelu i nie trafia do eksportu.
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state } = P;

  const T = (P.tfidf = { docs: null, result: null, missing: [], running: false, url: null });
  let table = null;
  const consent = P.consentState(); // v1.7.2 (F-02)
  const MAX = IonSEO.Tfidf.LIMITS.docs;

  function parse() {
    const p = IonSEO.UrlList.parseList(els.tfidfInput.value || '', { format: 'auto' });
    const own = state.scan ? IonSEO.Canonical.noHash(state.scan.url) : null;
    const urls = p.urls.filter((u) => IonSEO.Canonical.noHash(u) !== own);
    return { urls: urls.slice(0, MAX), over: urls.length > MAX, rejected: p.rejectedCount };
  }

  async function missingOrigins(urls) {
    const tabOrigin = P.tabOrigin();
    const out = [];
    for (const u of urls) {
      const o = IonSEO.Permissions.originFromUrl(u);
      if (!o || out.includes(o)) continue;
      if (tabOrigin && P.hasAccess() && IonSEO.Permissions.originFromUrl(tabOrigin) === o) continue;
      if (!(await P.Permissions.contains([o]))) out.push(o);
    }
    return out;
  }

  function langKey() {
    return IonSEO.Ngrams.langFor(state.analysis ? state.analysis.scan.lang : null);
  }

  // Treść główna Twojej strony: bloki z content scriptu (DOM po JS).
  function mineDoc() {
    const blocks = state.text ? state.text.blocks.filter((b) => b.main && !b.hidden) : [];
    return { id: 'mine', url: state.scan ? state.scan.url : '', mine: true, segments: blocks.map((b) => b.text), source: state.text ? state.text.mainSource : null };
  }

  function setStatus(s) {
    els.tfidfStatus.textContent = s || '';
  }

  P.tfidfRun = async function tfidfRun() {
    if (T.running) return null;
    if (!state.analysis) {
      setStatus(t('needAnalysis'));
      return null;
    }
    const { urls, over } = parse();
    if (!urls.length) {
      setStatus(t('tfidfNoUrls'));
      return null;
    }
    T.missing = await missingOrigins(urls);
    P.show(els.btnTfidfAllow, T.missing.length > 0);
    if (T.missing.length) {
      const again = () => P.consentRender({ extra: els.tfidfConsent, btn: els.btnTfidfAllow, origins: T.missing, st: consent, rerender: again });
      again();
      setStatus(t('tfidfPermNeeded', T.missing.length, T.missing.map((o) => IonSEO.Permissions.hostnameFromOrigin(o)).slice(0, 10).join(', ')));
      return null;
    }
    T.running = true;
    els.btnTfidfRun.disabled = true;
    try {
      if (!state.text) await P.scanText();
      const docs = [mineDoc()];
      const report = [];
      for (let i = 0; i < urls.length; i++) {
        setStatus(t('tfidfFetching', i + 1, urls.length) + (over ? ` ${t('tfidfOverLimit', MAX)}` : ''));
        const res = await P.fetchUrl(urls[i], 'page');
        const ct = res && res.headers ? String(res.headers['content-type'] || '') : '';
        if (!res || !res.ok || res.status >= 400 || (ct && !/html|xml/i.test(ct))) {
          report.push({ url: urls[i], ok: false, status: res && res.status, error: res && (res.error || (res.status >= 400 ? `HTTP ${res.status}` : 'type')) });
          continue;
        }
        const doc = IonSEO.Tfidf.parseHtml(res.text);
        const ex = doc ? IonSEO.Tfidf.extractMain(doc) : { segments: [], source: null, title: '' };
        docs.push({ id: `c${i}`, url: urls[i], mine: false, segments: ex.segments, source: ex.source });
        report.push({ url: urls[i], ok: true, status: res.status, title: ex.title, source: ex.source, truncated: !!res.truncated });
      }
      const key = langKey();
      const result = IonSEO.Tfidf.analyze(docs, { stopwords: IonSEO.Ngrams.stopwordSet(key), stem: IonSEO.Stem.forLang(key) });
      report.filter((r) => r.ok).forEach((r, j) => (r.words = result.stats.words[j + 1] || 0));
      T.docs = report;
      T.result = result;
      T.url = state.scan.url;
      T.mineWords = result.stats.words[0];
      setStatus(result.stats.compN ? t('tfidfDone', result.stats.compN, result.stats.gaps, result.stats.weaker, result.stats.minDf) : t('tfidfNoDocs'));
      P.renderTfidf();
      return result;
    } finally {
      T.running = false;
      els.btnTfidfRun.disabled = false;
    }
  };

  function rowsForView() {
    const r = T.result;
    if (!r) return [];
    const v = els.tfidfView.value;
    return r.rows.filter((x) => (v === 'gaps' ? x.gap || x.weaker : v === 'mine' ? x.mine > 0 : true));
  }

  P.renderTfidf = function renderTfidf() {
    const fresh = T.result && state.scan && T.url === state.scan.url;
    P.show(els.tfidfOutput, !!fresh);
    els.tfidfDocs.textContent = '';
    if (!fresh) return;
    const ul = P.el('ul', 'ion-plain-list');
    ul.appendChild(P.el('li', null, t('tfidfDocMine', T.mineWords)));
    for (const d of T.docs) ul.appendChild(P.el('li', d.ok ? null : 'ion-muted', d.ok ? t('tfidfDocOk', d.url, d.words || 0, d.status) + (d.truncated ? ` ${t('tfidfDocTrunc')}` : '') : t('tfidfDocFail', d.url, d.error || '')));
    els.tfidfDocs.appendChild(ul);
    table.setRows(rowsForView());
  };

  P.tfidfRows = () =>
    rowsForView().map((r) => ({ n: r.n, phrase: r.phrase, forms: r.forms.join(', '), mine: r.mine, mineScore: r.mineScore, compDf: `${r.compDf}/${r.compN}`, compAvgCount: r.compAvgCount, compAvgScore: r.compAvgScore, status: r.gap ? t('tfidfGap') : r.weaker ? t('tfidfWeaker') : '' }));
  P.tfidfJson = () => (T.result ? { page: T.url, docs: T.docs, stats: T.result.stats, rows: T.result.rows } : null);

  // Wypełnienie pola z widoku SERP (bez pobierania).
  P.tfidfFill = function tfidfFill(urls) {
    els.tfidfInput.value = urls.slice(0, MAX).join('\n');
    setStatus(t('tfidfFilled', Math.min(urls.length, MAX)));
  };

  function onAllow() {
    const list = [...(T.missing || [])];
    if (!list.length) return;
    // Gest: chrome.permissions.request bez await przed wywołaniem. v1.7.2 (F-02): ≤ 10 domen, bez adresów lokalnych / IP bez opt-inu.
    P.consentRequest(list, consent).then(async ({ granted, plan }) => {
      if (!plan.selected.length) return;
      if (!granted) {
        setStatus(t('bannerAllowDenied'));
        return;
      }
      T.missing = list.filter((o) => !plan.selected.includes(o));
      P.show(els.btnTfidfAllow, T.missing.length > 0);
      if (T.missing.length) P.consentRender({ extra: els.tfidfConsent, btn: els.btnTfidfAllow, origins: T.missing, st: consent, rerender: () => P.consentRender({ extra: els.tfidfConsent, btn: els.btnTfidfAllow, origins: T.missing, st: consent }) });
      else els.tfidfConsent.textContent = '';
      P.consentGrantedRender(els.tfidfGranted, consent);
      setStatus(T.missing.length ? t('tfidfPermNeeded', T.missing.length, T.missing.map((o) => IonSEO.Permissions.hostnameFromOrigin(o)).slice(0, IonSEO.Permissions.CONSENT_LIMIT).join(', ')) : t('tfidfAllowed'));
    });
  }

  P.bindCompetitorsEvents = function bindCompetitorsEvents() {
    Object.assign(els, {
      tfidfInput: P.qs('#tfidf-input'),
      btnTfidfRun: P.qs('#btn-tfidf-run'),
      btnTfidfAllow: P.qs('#btn-tfidf-allow'),
      tfidfConsent: P.qs('#tfidf-consent'),
      tfidfGranted: P.qs('#tfidf-granted'),
      tfidfStatus: P.qs('#tfidf-status'),
      tfidfDocs: P.qs('#tfidf-docs'),
      tfidfOutput: P.qs('#tfidf-output'),
      tfidfView: P.qs('#tfidf-view'),
      tfidfTable: P.qs('#tfidf-table'),
    });
    const mark = (r) => (r.gap ? t('tfidfGap') : r.weaker ? t('tfidfWeaker') : '');
    table = P.createTable({
      container: els.tfidfTable,
      columns: [
        { labelKey: 'colPhrase', value: (r) => r.phrase, cls: 'ion-col-text' },
        { labelKey: 'colTfidfMine', value: (r) => r.mine },
        { labelKey: 'colTfidfComp', value: (r) => `${r.compDf}/${r.compN}` },
        { labelKey: 'colTfidfAvg', value: (r) => r.compAvgCount },
        { labelKey: 'colTfidfScoreMine', value: (r) => r.mineScore },
        { labelKey: 'colTfidfScoreComp', value: (r) => r.compAvgScore },
        { labelKey: 'colTfidfStatus', value: mark },
      ],
      rowId: (r) => `tfidf:${r.n}:${r.key}`,
      rowClass: (r) => (r.gap ? 'ion-row-warn' : ''),
      pageSize: 50,
    });
    P.bindBusy(els.btnTfidfRun, () => P.tfidfRun());
    els.btnTfidfAllow.addEventListener('click', onAllow);
    els.tfidfView.addEventListener('change', () => P.renderTfidf());
  };
})();
