/*
 * Ion SEO — raport strony (F-EXP-03 HTML do druku/PDF, F-EXP-04 Markdown,
 * v0.5.0): audyt z wynikiem, podsumowanie, problemy, indeksacja, a jeśli
 * były uruchomione — SSR vs CSR, wydajność, statusy linków, dostępność,
 * wyniki rozszerzone i hreflang. Napisy tłumaczymy tutaj (język UI), więc
 * popup/report.html tylko renderuje gotowe dane (shared/export/reportHtml.js).
 *
 * „Otwórz raport do druku” zapisuje dane w storage.session (`ionseo_report`,
 * do zamknięcia przeglądarki) i otwiera kartę rozszerzenia; plik .html i
 * .md trafiają do Pobranych przez chrome.downloads. Nic nie opuszcza
 * przeglądarki.
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state } = P;

  P.REPORT_KEY = 'ionseo_report';
  const SEV_KEYS = { error: 'sevError', warning: 'sevWarning', info: 'sevInfo' };

  function labels() {
    const keys = {
      heading: 'rpHeading', url: 'rpUrl', pageTitle: 'rpPageTitle', generated: 'rpGenerated', score: 'rpScore', profile: 'rpProfile', scoreNote: 'rpScoreNote',
      categories: 'rpCategories', rules: 'rpRules', summary: 'summaryTitle', findings: 'findingsTitle', findingsNone: 'findingsNone', none: 'rpNone', footer: 'rpFooter',
      colCategory: 'colCategory', colScore: 'rpColScore', colPass: 'auditPass', colWarn: 'auditWarn', colFail: 'auditFail', colNa: 'auditNa', colStatus: 'colStatus', colRule: 'rpColRule', colDetail: 'colDetails', colField: 'colField', colValue: 'colValue',
    };
    return Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, t(v)]));
  }

  function sections(a) {
    const out = [];
    const http = P.httpFor(a.scan);
    out.push({
      title: t('rpIndexing'),
      columns: [t('colBot'), t('colVerdict'), t('colReasons')],
      rows: a.indexing.bots.map((b) => [b.bot.name, P.verdictLabel(b, a.indexing.partial), b.reasons.map((r) => t(r.msgKey, ...r.params)).join(' · ')]),
      widths: ['20%', '25%', '55%'],
      note: http ? null : t('rpNoteHttp'),
    });
    if (a.hreflang.entries.length) {
      out.push({ title: t('rpHreflang'), columns: [t('colHreflangCode'), t('colUrl'), t('colSource'), t('colIssues')], rows: a.hreflang.entries.map((e) => [e.code, e.abs, e.source, e.parsed.problem || '']), widths: ['14%', '56%', '12%', '18%'] });
    }
    if (a.rich.nodes.length) {
      out.push({
        title: t('rpRich', a.rich.rulesDate),
        columns: [t('colType'), t('colSource'), t('rpColErrors'), t('rpColWarnings')],
        rows: a.rich.nodes.filter((n) => n.family).map((n) => [n.types.join(', '), `${n.source} #${n.block}`, n.issues.filter((i) => i.severity === 'error').map((i) => i.prop).join(', '), n.issues.filter((i) => i.severity === 'warning').map((i) => i.prop).join(', ')]),
        widths: ['22%', '14%', '32%', '32%'],
      });
    }
    const ssr = P.ssrReliable && P.ssrReliable();
    if (ssr) out.push({ title: t('rpSsr'), columns: [t('colField'), t('colValue')], rows: [[t('sumSsr'), P.ssrSummaryText()], [t('rpSsrLinks'), ssr.report.links.pct === null ? '—' : `${ssr.report.links.pct}%`], [t('rpSsrRisk'), (ssr.report.reasons || []).map((r) => t(r)).join(' · ') || '—']], widths: ['30%', '70%'] });
    const perf = P.perfFor && P.perfFor();
    if (perf) out.push({ title: t('rpPerf'), columns: [t('colMetric'), t('colValue'), t('colRating')], rows: P.perfRows().map((r) => [r.metric, r.value, r.rating]), widths: ['30%', '35%', '35%'], note: t('rpPerfNote') });
    const ls = P.linkStatusFor && P.linkStatusFor();
    if (ls && ls.summary) {
      out.push({ title: t('rpLinks'), columns: [t('colUrl'), t('colStatus'), t('colCategory')], rows: P.linkStatusRowsForExport().filter((r) => !/^OK/.test(r.category)).slice(0, 200).map((r) => [r.url, r.status, r.category]), widths: ['64%', '12%', '24%'], note: t('rpLinksNote', ls.summary.checked) });
    }
    if (a.a11y.available) out.push({ title: t('rpA11y'), columns: [t('colStatus'), t('colDetails')], rows: a.a11y.checks.map((c) => [{ text: t(P.AUDIT_STATUS_KEYS[c.status]), cls: `st st-${c.status}` }, t(c.msgKey, ...c.params)]), widths: ['16%', '84%'], note: t('rpA11yNote') });
    out.push({ title: t('headingsTitle'), columns: [t('colLevel'), t('colText')], rows: a.headings.headings.slice(0, 150).map((h) => [`H${h.level}`, h.text || (h.imgOnly ? `[img] ${h.imgAlt || ''}` : '')]), widths: ['12%', '88%'] });
    return out;
  }

  // Dane raportu (gotowe napisy) — też do testów i eksportu Markdown.
  P.reportData = function reportData() {
    const a = state.analysis;
    if (!a) return null;
    const audit = P.auditFor();
    const now = new Date();
    return {
      meta: { version: chrome.runtime.getManifest().version, generatedAt: now.toISOString(), generatedLocal: now.toLocaleString(), url: a.scan.url, title: a.meta.title.text, lang: IonSEO.getLang() },
      labels: labels(),
      score: audit ? audit.score : null,
      profileLabel: audit ? t(P.AUDIT_PROFILE_KEYS[audit.profile]) : '',
      categories: audit ? audit.categories.map((c) => ({ label: t(P.AUDIT_CAT_KEYS[c.cat]), score: c.score, counts: c.counts })) : [],
      rules: audit ? audit.results.filter((r) => r.status !== 'pass').map((r) => ({ status: r.status, statusLabel: t(P.AUDIT_STATUS_KEYS[r.status]), cat: r.cat, catLabel: t(P.AUDIT_CAT_KEYS[r.cat]), title: P.auditRuleTitle(r), detail: P.auditRuleDetail(r) })) : [],
      summary: P.EXPORT_TABLES.summary.rows(a).map((r) => ({ field: r.field, value: r.value === null || r.value === undefined ? '' : String(r.value) })),
      findings: P.allFindings(a).map((f) => ({ severity: f.severity, severityLabel: t(SEV_KEYS[f.severity]), module: f.module, message: t(f.msgKey, ...f.params) })),
      sections: sections(a),
    };
  };

  function base() {
    const a = state.analysis;
    let host = 'strona';
    try {
      host = new URL(a.scan.url).hostname;
    } catch {
      /* zostaje domyślny */
    }
    return IonSEO.Export.filenameBase(host, t('fileReport'));
  }

  P.reportOpen = async function reportOpen() {
    const data = P.reportData();
    if (!data) return null;
    await chrome.storage.session.set({ [P.REPORT_KEY]: data });
    const tab = await chrome.tabs.create({ url: chrome.runtime.getURL('popup/report.html') });
    els.reportStatus.textContent = t('rpOpened');
    return tab;
  };

  P.bindReportEvents = function bindReportEvents() {
    els.btnReportOpen.addEventListener('click', () => P.reportOpen());
    els.btnReportHtml.addEventListener('click', () => {
      const data = P.reportData();
      if (data) IonSEO.ReportHtml.downloadHtml(data, base()).then(() => (els.reportStatus.textContent = t('rpSaved')));
    });
    els.btnReportMd.addEventListener('click', () => {
      const data = P.reportData();
      if (data) IonSEO.Export.downloadMarkdown(IonSEO.ReportHtml.markdown(data), base());
    });
    els.btnReportCopy.addEventListener('click', () => {
      const data = P.reportData();
      if (data) P.copyText(IonSEO.ReportHtml.markdown(data), els.reportStatus);
    });
  };
})();
