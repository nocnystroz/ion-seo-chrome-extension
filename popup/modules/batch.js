/*
 * Ion SEO — zakładka „Lista URL” (F-HTTP-05; podstawa F-CRL-01): status,
 * adres końcowy, X-Robots-Tag, canonical, meta robots, title i H1 z
 * surowego HTML dla listy do 500 adresów. Wzorzec: IonScrape „Wiele URL-i
 * naraz” (shared/urlList.js — port, jedno okno zgody na wszystkie domeny).
 *
 * Zasady: żądania tylko po „Start”; ta sama domena co karta przez content
 * script (grant activeTab), inne wyłącznie po zgodzie (P.fetchUrl). Bez
 * cookies, GET z limitem 2 MB, kolejka 1–4 z odstępem per host
 * (shared/queue.js). W pamięci panelu zostaje tylko wiersz wyniku — HTML
 * jest odrzucany od razu (kryterium: 200 URL bez wycieku pamięci).
 * Działa w karcie rozszerzenia: zamknięcie panelu przerywa listę.
 * v0.6.0 (ADV, F-HTTP-03): przy włączonym trybie zaawansowanym adresy z
 * domen ze zgodą idą z panelu, a SW dopisuje kody hopów (kolumna „Hopy”).
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t } = P;

  const VERDICT_KEYS = { indexable: 'bvIndexable', 'not-found': 'bvNotFound', redirect: 'bvRedirect', noindex: 'bvNoindex', canonicalised: 'bvCanonicalised', 'non-html': 'bvNonHtml', error: 'bvError', blocked: 'bvBlocked' };
  const VERDICT_CLS = { indexable: 'ok', 'not-found': 'err', redirect: 'warn', noindex: 'err', canonicalised: 'warn', 'non-html': 'warn', error: 'err', blocked: '' };

  // Stan listy jest niezależny od karty (lista to osobne zadanie).
  const B = (P.batch = { parsed: null, rows: [], running: false, queue: null, startedAt: null, finishedAt: null });
  let table = null;
  const consent = P.consentState(); // v1.7.2 (F-02)

  function parseInput() {
    const text = els.batchInput.value;
    B.parsed = IonSEO.UrlList.parseList(text, { format: B.format || 'auto' });
    renderParse();
    return B.parsed;
  }

  async function missingOrigins(parsed) {
    const out = [];
    const tabOrigin = P.tabOrigin();
    for (const { origin } of parsed.origins) {
      // Ta sama domena co karta z dostępem → content script, bez zgody.
      if (tabOrigin && P.hasAccess() && IonSEO.Permissions.originFromUrl(tabOrigin) === origin) continue;
      if (!(await P.Permissions.contains([origin]))) out.push(origin);
    }
    return out;
  }

  async function renderParse() {
    const p = B.parsed;
    els.batchRejected.textContent = '';
    if (!p) {
      els.batchParseInfo.textContent = '';
      P.show(els.batchPermission, false);
      return;
    }
    els.batchParseInfo.textContent = t('batchParsed', p.urls.length, p.origins.length, p.duplicates, p.rejectedCount) + (p.overLimit ? ` ${t('batchOverLimit', p.limit)}` : '');
    for (const r of p.rejected.slice(0, 20)) els.batchRejected.appendChild(P.el('li', null, t('batchRejectedRow', r.line, r.value, r.reason)));
    B.missing = await missingOrigins(p);
    P.show(els.batchPermission, B.missing.length > 0);
    els.batchPermissionText.textContent = B.missing.length ? t('batchPermNeeded', B.missing.length, B.missing.map((o) => IonSEO.Permissions.hostnameFromOrigin(o)).slice(0, IonSEO.Permissions.CONSENT_LIMIT).join(', ')) : '';
    if (B.missing.length) P.consentRender({ extra: els.batchConsent, btn: els.btnBatchAllow, origins: B.missing, st: consent, rerender: renderParse });
    P.consentGrantedRender(els.batchGranted, consent);
    els.btnBatchStart.disabled = !p.urls.length;
  }

  function verdictLabel(r) {
    return t(VERDICT_KEYS[r.verdict] || 'bvError');
  }

  const COLUMNS = [
    { labelKey: 'colIndex', value: (r) => r.n },
    { labelKey: 'colUrl', value: (r) => r.url, cls: 'ion-col-url', role: 'primary' },
    { labelKey: 'colStatus', value: (r) => (r.status === null ? (r.verdict === 'blocked' ? t('lstNeedsPermission') : t('lstError', r.error || '')) : r.status) },
    { labelKey: 'colVerdict', value: verdictLabel, role: 'badge' },
    { labelKey: 'colFinalUrl', value: (r) => (r.redirected ? r.finalUrl : ''), cls: 'ion-col-url' },
    { labelKey: 'colTitle', value: (r) => r.title, cls: 'ion-col-text', role: 'secondary' },
    { labelKey: 'colH1', value: (r) => (r.h1.length > 1 ? `(${r.h1.length}) ${r.h1[0]}` : r.h1[0] || ''), cls: 'ion-col-text' },
    { labelKey: 'colMetaRobots', value: (r) => r.metaRobots },
    { labelKey: 'colXRobots', value: (r) => r.xRobots || '' },
    { labelKey: 'colCanonical', value: (r) => (r.canonicalStatus === 'self' ? t('canonicalSelf') : r.canonical), cls: 'ion-col-url' },
    { labelKey: 'colDuration', value: (r) => (typeof r.ms === 'number' ? `${r.ms} ms` : '') },
    { labelKey: 'colHops', value: (r) => (r.hops ? r.hops.join(' → ') : '') },
  ];

  /*
   * v0.6.0 (ADV): pobranie z hopami — tylko gdy tryb aktywny i jest zgoda na
   * domenę (żądanie z panelu, tabId −1). Inaczej zwykłe P.fetchUrl.
   */
  async function fetchWithHops(url) {
    const pattern = IonSEO.Permissions.originFromUrl(url);
    if (!B.adv || !pattern || !(await P.Permissions.contains([pattern]))) return P.fetchUrl(url, 'page');
    const begin = await P.advSend({ type: P.MSG.ADV_TRACE_BEGIN, url });
    if (!begin || !begin.active) return P.fetchUrl(url, 'page');
    const res = await P.fetchForTrace(url, 2 * 1024 * 1024);
    const end = await P.advSend({ type: P.MSG.ADV_TRACE_END, token: begin.token });
    const chain = ((end && end.chains) || []).filter((c) => c.hops.length).pop();
    if (res && chain) res.hops = chain.hops.map((h) => (h.hidden ? '?' : h.error ? 'ERR' : String(h.status)));
    return res;
  }


  const FILTERS = {
    all: () => true,
    problems: (r) => r.verdict !== 'indexable',
    errors: (r) => ['not-found', 'error', 'blocked'].includes(r.verdict),
    redirect: (r) => r.verdict === 'redirect',
    noindex: (r) => r.verdict === 'noindex' || r.verdict === 'canonicalised',
  };

  function renderResults() {
    P.show(els.batchResultsCard, B.rows.length > 0);
    if (!B.rows.length) return;
    const counts = {};
    for (const r of B.rows) counts[r.verdict] = (counts[r.verdict] || 0) + 1;
    els.batchChips.textContent = '';
    for (const [v, key] of Object.entries(VERDICT_KEYS)) if (counts[v]) els.batchChips.appendChild(P.el('span', `ion-chip ion-badge ${VERDICT_CLS[v]}`, `${t(key)}: ${counts[v]}`));
    if (!table) table = P.createTable({ container: els.batchTable, columns: COLUMNS, rowClass: (r) => (VERDICT_CLS[r.verdict] === 'err' ? 'ion-row-warn' : '') });
    const f = FILTERS[els.batchFilter.value] || FILTERS.all;
    table.setRows(B.rows.filter(f));
  }

  function setRunning(on, paused) {
    B.running = on;
    P.show(els.btnBatchStart, !on);
    P.show(els.btnBatchPause, on && !paused);
    P.show(els.btnBatchResume, on && !!paused);
    P.show(els.btnBatchStop, on);
    P.show(els.btnBatchRetry, !on && B.rows.some((r) => r.verdict === 'error' || r.verdict === 'blocked'));
  }

  // urls: lista do sprawdzenia; retry=true podmienia wiersze tych adresów.
  P.batchRun = async function batchRun(urls, retry = false) {
    if (B.running) return B.promise;
    const list = urls || (B.parsed || parseInput()).urls;
    if (!list.length) return null;
    const settings = await P.Storage.getSettings();
    if (!retry) {
      B.rows = [];
      table = null;
    }
    const index = new Map(B.rows.map((r, i) => [r.url, i]));
    const items = list.map((url, i) => ({ url, n: retry && index.has(url) ? B.rows[index.get(url)].n : i + 1 }));
    B.startedAt = Date.now();
    const adv = P.advSend ? await P.advSend({ type: P.MSG.ADV_HOPS, tabId: -1 }) : null;
    B.adv = !!(adv && adv.active);
    const q = IonSEO.Queue.create(items, (it) => fetchWithHops(it.url), {
      concurrency: els.batchConcurrency.value || settings.queueConcurrency,
      delayMs: els.batchDelay.value || settings.queueDelayMs,
      onResult: (it, res) => {
        // Wiersz z surowego HTML — sam HTML nie zostaje w pamięci.
        const row = Object.assign(IonSEO.UrlStatus.pageRow(res, it.url), { n: it.n, url: it.url, hops: (res && res.hops) || null });
        if (index.has(it.url)) B.rows[index.get(it.url)] = row;
        else {
          index.set(it.url, B.rows.length);
          B.rows.push(row);
        }
        const st = q.state();
        els.batchProgress.textContent = t('batchProgress', st.done, st.total);
        renderResults();
      },
    });
    B.queue = q;
    setRunning(true, false);
    els.batchProgress.textContent = t('batchProgress', 0, items.length);
    B.promise = q.run().then(async (out) => {
      B.queue = null;
      B.finishedAt = Date.now();
      setRunning(false);
      els.batchProgress.textContent = out.cancelled ? t('batchStopped', out.done, out.total) : t('batchDone', out.done, Math.round((B.finishedAt - B.startedAt) / 100) / 10);
      renderResults();
      return out;
    });
    return B.promise;
  };

  P.batchRows = () => B.rows.slice().sort((a, b) => a.n - b.n).map((r) => ({ n: r.n, url: r.url, status: r.status === null ? '' : r.status, verdict: verdictLabel(r), finalUrl: r.redirected ? r.finalUrl : '', title: r.title, titleChars: r.titleChars, description: r.description, h1: r.h1.join(' | '), metaRobots: r.metaRobots, xRobots: r.xRobots || '', canonical: r.canonical, hreflang: r.hreflang, words: r.words === null ? '' : r.words, contentType: r.contentType || '', ms: r.ms === null ? '' : r.ms, error: r.error || '', hops: r.hops ? r.hops.join(' → ') : '' }));
  P.batchJson = () => ({ startedAt: B.startedAt ? new Date(B.startedAt).toISOString() : null, rows: B.rows.slice().sort((a, b) => a.n - b.n) });

  function onFile(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    if (file.size > IonSEO.UrlList.MAX_FILE_BYTES) {
      els.batchParseInfo.textContent = t('batchFileTooBig', Math.round(IonSEO.UrlList.MAX_FILE_BYTES / 1024 / 1024));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      els.batchInput.value = String(reader.result || '');
      B.format = IonSEO.UrlList.formatForFile(file.name);
      parseInput();
    };
    reader.readAsText(file);
  }

  // Jedno natywne okno zgody (gest: bez await przed request). v1.7.2 (F-02): ≤ 10 domen, bez adresów lokalnych / IP bez opt-inu.
  function onAllow() {
    const list = [...(B.missing || [])];
    if (!list.length) return;
    P.consentRequest(list, consent).then(async ({ granted, plan }) => {
      if (plan.selected.length && !granted) els.batchParseInfo.textContent = t('bannerAllowDenied');
      await renderParse();
    });
  }

  // v1.4.0: „Wyślij do listy URL” z widoku SERP — tylko wypełnia pole i parsuje (bez pobierania).
  P.batchFill = function batchFill(urls) {
    els.batchInput.value = urls.join('\n');
    B.format = 'auto';
    return parseInput();
  };

  P.bindBatchEvents = function bindBatchEvents() {
    els.btnBatchParse.addEventListener('click', () => {
      B.format = 'auto';
      parseInput();
    });
    els.batchFile.addEventListener('change', onFile);
    els.btnBatchAllow.addEventListener('click', onAllow);
    els.btnBatchStart.addEventListener('click', () => P.batchRun());
    els.btnBatchPause.addEventListener('click', () => {
      if (!B.queue) return;
      B.queue.pause();
      setRunning(true, true);
    });
    els.btnBatchResume.addEventListener('click', () => {
      if (!B.queue) return;
      B.queue.resume();
      setRunning(true, false);
    });
    els.btnBatchStop.addEventListener('click', () => B.queue && B.queue.cancel());
    els.btnBatchRetry.addEventListener('click', () => P.batchRun(B.rows.filter((r) => r.verdict === 'error' || r.verdict === 'blocked').map((r) => r.url), true));
    els.batchFilter.addEventListener('change', renderResults);
    setRunning(false);
  };
})();
