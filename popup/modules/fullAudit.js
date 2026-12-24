/*
 * Ion SEO — v1.5.0 „Pełny audyt” jednym kliknięciem (F-02 c, D-176).
 *
 * Jedno kliknięcie wykonuje po kolei to, co dziś wymaga 4 kliknięć w 4 widokach:
 *   1. Sprawdź HTTP i robots.txt — ponowne pobranie strony, /robots.txt, /llms.txt
 *      (content script w originie karty; cel canonical tylko w tej samej domenie),
 *   2. SSR vs CSR (wariant „jak użytkownik”) — ten sam surowy HTML co w kroku 1,
 *      bez drugiego żądania,
 *   3. Wydajność — odczyt Web Vitals z karty (bez sieci),
 *   4. Zasoby — odczyt Resource Timing z karty (bez sieci).
 * Zasady (D-32, D-44, Fable 5.7): tylko po kliknięciu, nigdy automatycznie;
 * żądania wyłącznie do domeny karty i wyłącznie w zakresie istniejących zgód
 * (bez nowych uprawnień, bez UA bota — ten wymaga zgody DNR); lista żądań jest
 * widoczna przy przycisku PRZED kliknięciem. Statusy linków, sitemapy, cache,
 * ciasteczka i test zgód zostają osobno (inne domeny, uprawnienia albo dużo żądań).
 * Kroki z danymi z tej analizy są pomijane (bez powtarzania żądań); kroki
 * wyłączonych modułów — też. „Anuluj” przerywa między krokami (U-22).
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state } = P;

  let running = null;
  // Czas z jedną cyfrą po przecinku wg języka panelu („1,2 s” / „1.2 s”).
  const secs1 = (op) => {
    const v = ((Date.now() - op.startedAt) / 1000).toFixed(1);
    return (state.settings && state.settings.lang) === 'en' ? v : v.replace('.', ',');
  };

  function origin() {
    try {
      return new URL(state.tab && state.tab.url).origin;
    } catch {
      return null;
    }
  }

  // Kroki z modułem (P.viewEnabled) i tym, czy dane już są.
  function steps() {
    const on = (view) => (P.viewEnabled ? P.viewEnabled(view) : true);
    return [
      { id: 'http', labelKey: 'faStepHttp', enabled: on('http') || on('indexing'), // WU-02: krok HTTP jest wykonany tylko przy rekordzie BEZ błędu pobrania dokumentu.
        done: () => { const h = state.scan && P.httpFor(state.scan); return !!(h && h.doc && h.doc.ok); }, run: (op) => P.runHttpCheck({ auto: true, op }) },
      { id: 'ssr', labelKey: 'faStepSsr', enabled: on('render'), done: () => !!(P.ssrFor && P.ssrFor()), run: (op) => P.runSsr({ variant: 'user', op }) },
      { id: 'perf', labelKey: 'faStepPerf', enabled: on('perf'), done: () => !!(P.perfFor && P.perfFor()), run: () => P.perfMeasure() },
      { id: 'resources', labelKey: 'faStepResources', enabled: on('resources'), done: () => !!(P.resFor && P.resFor()), run: () => P.resRead() },
    ];
  }

  // Lista żądań pokazywana PRZY przycisku (przed kliknięciem). Tylko domena karty.
  P.fullAuditRequests = function fullAuditRequests() {
    const o = origin();
    if (!o) return [];
    const http = steps()[0];
    if (!http.enabled || http.done()) return [];
    const page = state.scan ? IonSEO.NetRecords.redactUrl(IonSEO.Canonical.noHash(state.scan.url)) : `${o}/`;
    const list = [
      { url: page, noteKey: 'faReqPage' },
      { url: `${o}/robots.txt`, noteKey: 'faReqRobots' },
      { url: `${o}/llms.txt`, noteKey: 'faReqLlms' },
    ];
    // Cel canonical wskazujący inny adres TEJ SAMEJ domeny (sprawdzenie statusu celu; inna domena — nigdy w pełnym audycie).
    const c = state.analysis && state.analysis.meta && state.analysis.meta.canonical;
    if (c && c.status === 'other' && c.href) {
      try {
        if (new URL(c.href).origin === o) list.push({ url: IonSEO.NetRecords.redactUrl(c.href), noteKey: 'faReqCanonical' });
      } catch {
        /* nieprawidłowy adres canonical — bez żądania */
      }
    }
    return list;
  };

  P.renderFullAuditRequests = function renderFullAuditRequests() {
    if (!els.fullAuditReqList) return;
    const list = P.fullAuditRequests();
    let host = '';
    try {
      host = new URL(state.tab && state.tab.url).hostname;
    } catch {
      /* brak adresu */
    }
    els.fullAuditReqSummary.textContent = list.length ? t('faReqSummary', list.length, host || '—') : t('faReqNone');
    els.fullAuditReqList.textContent = '';
    for (const r of list) {
      const li = P.el('li', 'ion-wrap-anywhere');
      li.append(P.el('code', null, `GET ${r.url}`), ` — ${t(r.noteKey)}`);
      els.fullAuditReqList.appendChild(li);
    }
    const left = steps().filter((s) => s.enabled && !s.done());
    els.btnFullAudit.disabled = !!running || !P.hasAccess();
    els.fullAuditSteps.textContent = left.length ? t('faStepsLeft', left.map((s) => t(s.labelKey)).join(', ')) : t('faStepsNone');
  };

  P.fullAudit = async function fullAudit() {
    if (running) return running;
    if (!state.tab || !P.hasAccess()) {
      els.fullAuditStatus.textContent = t('httpNoAccess');
      return null;
    }
    const op = P.longOp(els.fullAuditStatus, { name: 'full-audit', cancelAfterMs: 0 });
    state.fullAuditOp = op;
    const tabId = state.tab.id;
    const doneSteps = [];
    const failedSteps = [];
    running = (async () => {
      els.btnFullAudit.disabled = true;
      if (!state.analysis) await P.analyze();
      if (!state.analysis) {
        els.fullAuditStatus.textContent = t('analyzeNoAccess');
        return null;
      }
      const list = steps().filter((s) => s.enabled);
      let n = 0;
      for (const s of list) {
        n++;
        if (op.cancelled) break;
        if (s.done()) continue;
        els.fullAuditStatus.textContent = t('faRunning', n, list.length, t(s.labelKey));
        try {
          await s.run(op);
        } catch {
          /* krok, który się nie udał, zostaje bez danych — reguły pokażą „nie sprawdzono” */
        }
        if (!state.tab || state.tab.id !== tabId) return null;
        if (s.done()) doneSteps.push(s.id);
        else if (!op.cancelled) failedSteps.push(t(s.labelKey));
      }
      const audit = P.auditFor();
      const cov = audit ? t('auditCoverage', audit.coverage.checked, audit.coverage.total) : '';
      const score = audit && audit.score !== null ? audit.score : '—';
      // WU-02: „gotowy” tylko po pełnym sukcesie; inaczej „częściowy” z nazwami kroków, które się nie udały.
      els.fullAuditStatus.textContent = op.cancelled ? t('faCancelled', doneSteps.length, cov) : failedSteps.length ? t('faPartial', failedSteps.join(', '), score, cov) : t('faDone', score, cov, secs1(op));
      // Przerysowanie widoków z nowymi danymi (audyt, Przegląd, odznaki menu).
      if (state.analysis && P.rebuildAnalysis) P.rebuildAnalysis();
      return { steps: doneSteps, failed: failedSteps, cancelled: op.cancelled, audit };
    })();
    try {
      return await running;
    } finally {
      running = null;
      op.done();
      P.renderFullAuditRequests();
    }
  };

  P.bindFullAuditEvents = function bindFullAuditEvents() {
    if (!els.btnFullAudit) return;
    els.btnFullAudit.addEventListener('click', () => P.fullAudit());
  };
})();
