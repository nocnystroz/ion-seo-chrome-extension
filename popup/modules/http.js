/*
 * Ion SEO — zakładka „HTTP” (F-HTTP-01 nagłówki odpowiedzi, F-HTTP-02
 * przekierowania w trybie podstawowym) oraz „Sprawdź HTTP i robots.txt”:
 * ponowne pobranie dokumentu, robots.txt i llms.txt z TEJ SAMEJ domeny
 * (content script, bez zgody na domenę) i celu canonical (inna domena tylko
 * po zgodzie — popup/modules/fetcher.js). Żądania wychodzą wyłącznie po
 * kliknięciu albo po włączeniu automatu w Ustawieniach (D-32).
 * Dane strony renderowane wyłącznie przez textContent.
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state, MSG } = P;

  let running = null;

  function setStatus(text) {
    for (const el of [els.httpStatus, els.idxStatus, els.ovHttpStatus]) if (el) el.textContent = text || '';
  }

  // WK-02: pasek z licznikiem i „Anuluj” stoi przy statusie WIDOCZNEGO widoku (Przegląd / Indeksacja / HTTP).
  function visibleStatusEl() {
    const byView = { overview: els.ovHttpStatus, indexing: els.idxStatus, http: els.httpStatus };
    return byView[state.view] || els.httpStatus;
  }

  // /llms.txt: plik tekstowy (Markdown). Strona HTML z kodem 200 to zwykle
  // „miękki 404” serwera, nie llms.txt.
  function summarizeLlms(res) {
    if (!res || !res.ok) return { state: 'error', error: (res && res.error) || 'network' };
    if (res.status !== 200) return { state: 'missing', status: res.status };
    const type = String(res.headers['content-type'] || '').split(';')[0].trim();
    const text = String(res.text || '');
    if (/html/i.test(type) || /^\s*</.test(text)) return { state: 'html', status: res.status, type };
    return { state: 'ok', status: res.status, type, bytes: res.bytes, title: ((/^#\s+(.+)$/m.exec(text) || [])[1] || '').slice(0, 200), links: (text.match(/\]\(\s*https?:\/\//g) || []).length };
  }

  async function checkCanonicalTarget(http, scan, sameOriginOnly) {
    const canonical = IonSEO.Canonical.analyze({ url: scan.url, scan, raw: http.raw, headers: http.headers });
    const target = canonical.effective;
    if (canonical.status !== 'other' || !/^https?:\/\//i.test(String(target || ''))) return null;
    let sameOrigin = false;
    try {
      sameOrigin = new URL(target).origin === new URL(http.url).origin;
    } catch {
      return null;
    }
    if (sameOriginOnly && !sameOrigin) return null;
    const res = await P.fetchUrl(target, 'page');
    if (res && res.error === 'needs-permission') P.addPendingOrigin(res.origin);
    return IonSEO.Canonical.summarizeTarget(res, target);
  }
  P.checkCanonicalTarget = checkCanonicalTarget;

  P.runHttpCheck = async function runHttpCheck(opts = {}) {
    const auto = !!opts.auto;
    if (running) return running;
    if (!state.tab || !P.hasAccess()) {
      setStatus(t('httpNoAccess'));
      return null;
    }
    // Bez analizy najpierw ją wykonaj; przy włączonym autoFetch analiza sama
    // pobierze dane HTTP — wtedy nie powtarzamy żądań.
    const fresh = !state.analysis;
    if (fresh) await P.analyze();
    // WU-02: nieudane pobranie dokumentu nie jest „danymi HTTP już są” — „Pełny audyt” ponawia ten krok.
    const have = state.scan && P.httpFor(state.scan);
    if ((auto || fresh) && have && have.doc && have.doc.ok) return state.http;
    if (running) return running;
    const tabId = state.tab.id;
    // v1.5.0 (U-22): żywy licznik i „Anuluj” po 3 s; w „Pełnym audycie” — wspólny pasek.
    const op = opts.op || P.longOp(visibleStatusEl(), { name: 'http' });
    const ownOp = !opts.op;
    const cancelled = () => {
      if (!op.cancelled) return false;
      setStatus(t('opCancelled'));
      return true;
    };
    running = (async () => {
      state.httpRunning = true;
      setStatus(t('httpRunning'));
      if (!state.contentReady) state.contentReady = await P.injectContent(tabId, 0);
      const doc = state.contentReady ? await P.opSend(op, { type: MSG.RAW_FETCH }, 0) : null;
      if (cancelled() || !state.tab || state.tab.id !== tabId) return null;
      if (!doc || !doc.url) {
        setStatus(t('httpFailed'));
        return null;
      }
      const url = doc.locationHref || doc.url;
      const finalUrl = doc.finalUrl || doc.url;
      const origin = new URL(url).origin;
      const raw = doc.ok ? IonSEO.RawDoc.parse(doc.text, finalUrl) : null;
      P.storeRaw('user', doc); // ten sam surowy HTML posłuży SSR vs CSR (bez drugiego żądania)
      const headers = doc.ok ? IonSEO.HttpHeaders.analyze(doc.headers, finalUrl) : null;
      // robots.txt i llms.txt równolegle: najgorszy przypadek = jeden limit czasu (20 s), nie dwa.
      const [robotsRes, llmsRes] = await Promise.all([
        P.opSend(op, { type: MSG.FETCH_SAME_ORIGIN, url: `${origin}/robots.txt`, kind: 'robots' }, 0),
        P.opSend(op, { type: MSG.FETCH_SAME_ORIGIN, url: `${origin}/llms.txt`, kind: 'llms' }, 0),
      ]);
      if (cancelled() || !state.tab || state.tab.id !== tabId) return null;
      const docInfo = Object.assign({}, doc);
      delete docInfo.text;
      const http = {
        tabId,
        url,
        doc: docInfo,
        raw,
        headers,
        redirects: IonSEO.RawDoc.redirects(doc, raw, headers),
        robots: IonSEO.RobotsTxt.fromFetch(robotsRes),
        llms: summarizeLlms(llmsRes),
        canonicalTarget: null,
        at: Date.now(),
      };
      if (state.scan && !state.nonHtml) http.canonicalTarget = await checkCanonicalTarget(http, state.scan, auto);
      state.http = http;
      if (state.nonHtml) {
        // WU-04: dokument inny niż HTML — tylko status i X-Robots-Tag, bez analizy on-page.
        const xr = headers && headers.xRobots && headers.xRobots.length ? headers.xRobots.map((g) => (g.ua ? `${g.ua}: ` : '') + g.directives.join(', ')).join(' · ') : '—';
        setStatus(doc.ok ? t('httpNonHtmlDone', doc.status, xr) : t('httpFailedNetwork', doc.message || doc.error || ''));
        return http;
      }
      P.rebuildAnalysis();
      const secs = Math.round(IonSEO.HttpRead.TIMEOUT_MS.default / 1000);
      const robotsNote = http.robots.state === 'unknown' ? ' ' + (http.robots.error === 'timeout' ? t('httpRobotsTimeout', secs) : t('httpRobotsUnknown')) : '';
      const failText = doc.error === 'timeout' ? t('httpTimeout', secs) : /failed to fetch|networkerror|load failed|network request failed/i.test(String(doc.message || '')) || doc.error === 'network' ? t('httpNetworkDown') : doc.message || doc.error || '';
      setStatus((doc.ok ? t('httpDone', doc.status, doc.ms) : t('httpFailedNetwork', failText)) + robotsNote);
      return http;
    })();
    try {
      return await running;
    } finally {
      running = null;
      state.httpRunning = false;
      if (ownOp) op.done();
    }
  };

  // ---------- widok ----------

  function kb(bytes) {
    return typeof bytes === 'number' ? `${Math.round(bytes / 102.4) / 10} KB` : '—';
  }

  function renderDoc(http) {
    const d = http.doc;
    const nav = d.nav || {};
    const dl = els.httpDoc;
    dl.textContent = '';
    const rows = d.ok
      ? [
          ['httpStatusLabel', `${d.status} ${d.statusText || ''}`.trim()],
          ['httpNavStatus', nav.responseStatus ? String(nav.responseStatus) : t('httpNavStatusUnknown')],
          ['httpRequested', d.url],
          ['httpFinal', d.redirected ? `${d.finalUrl} (${t('httpRedirectedYes')})` : d.finalUrl],
          ['httpNavRedirects', nav.redirectCount === null || nav.redirectCount === undefined ? '—' : String(nav.redirectCount)],
          ['httpNavType', nav.type || '—'],
          ['httpContentType', d.headers['content-type'] || '—'],
          ['httpSize', kb(d.bytes) + (d.truncated ? ` (${t('httpTruncated')})` : '')],
          ['httpTime', `${d.ms} ms`],
          ['httpSource', t('httpSourceUser')],
        ]
      : [
          ['httpRequested', d.url],
          ['httpError', d.message || d.error || ''],
          ['httpNavStatus', nav.responseStatus ? String(nav.responseStatus) : t('httpNavStatusUnknown')],
        ];
    for (const [k, v] of rows) dl.append(P.el('dt', null, t(k)), P.el('dd', null, v));
  }

  function renderRedirects(http) {
    const box = els.httpRedirects;
    box.textContent = '';
    const r = http.redirects;
    const items = [];
    if (r.redirected) items.push(t('redirRefetch', r.requested, r.final));
    if (r.navRedirects > 0) items.push(t('redirNav', r.navRedirects));
    for (const m of r.metaRefresh) items.push(t('redirMeta', m.delay, m.url || '—'));
    if (r.headerRefresh) items.push(t('redirHeader', r.headerRefresh.delay, r.headerRefresh.url || '—'));
    if (r.historyChanged) items.push(t('redirHistory', r.navUrl));
    if (!items.length && !r.jsRedirects.length) {
      box.appendChild(P.el('p', 'ion-muted', t('redirNone')));
      return;
    }
    const ul = P.el('ul', 'ion-plain-list');
    for (const text of items) ul.appendChild(P.el('li', null, text));
    box.appendChild(ul);
    if (r.jsRedirects.length) {
      box.appendChild(P.el('p', 'ion-muted', t('redirJsTitle', r.jsRedirects.length)));
      for (const j of r.jsRedirects) box.appendChild(P.el('code', 'ion-code-line', j.snippet));
    }
  }

  function renderHeaders(http) {
    els.httpCdn.textContent = '';
    els.httpHeaders.textContent = '';
    if (!http.headers) return;
    for (const c of http.headers.cdn) {
      const chip = P.el('span', 'ion-chip', `${c.name}`);
      chip.title = c.evidence;
      els.httpCdn.appendChild(chip);
    }
    const tbl = P.el('table', 'ion-table');
    const head = P.el('tr');
    for (const k of ['colHeader', 'colValue']) head.appendChild(P.el('th', null, t(k)));
    tbl.appendChild(head);
    for (const h of http.headers.list) {
      const tr = P.el('tr', h.important ? 'ion-row-important' : null);
      tr.append(P.el('td', 'ion-col-text', h.name), P.el('td', 'ion-col-url', h.value));
      tbl.appendChild(tr);
    }
    const wrap = P.el('div', 'ion-table-wrap');
    wrap.appendChild(tbl);
    els.httpHeaders.appendChild(wrap);
  }

  P.views.http = {
    render(a) {
      const http = P.httpFor(a.scan);
      P.show(els.httpResults, !!http);
      P.show(els.httpPlaceholder, !http);
      if (P.renderAdvCard) P.renderAdvCard();
      if (!http) return;
      renderDoc(http);
      P.renderFindings(els.httpFindings, a.http.findings);
      renderRedirects(http);
      renderHeaders(http);
    },
    clear() {
      P.show(els.httpResults, false);
      P.show(els.httpPlaceholder, true);
      if (P.renderAdvCard) P.renderAdvCard();
      setStatus('');
    },
  };

  P.bindHttpEvents = function bindHttpEvents() {
    P.bindBusy(els.btnHttpCheck, () => P.runHttpCheck());
  };
})();
