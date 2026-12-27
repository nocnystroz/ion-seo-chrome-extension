/*
 * Ion SEO — raport strony (F-EXP-03 HTML do druku/PDF, F-EXP-04 Markdown,
 * v0.5.0): audyt z wynikiem, podsumowanie, problemy, indeksacja, a jeśli
 * były uruchomione — SSR vs CSR, wydajność, statusy linków, dostępność,
 * wyniki rozszerzone i hreflang. Napisy tłumaczymy tutaj (język UI), więc
 * popup/report.html tylko renderuje gotowe dane (shared/export/reportHtml.js).
 *
 * v1.5.0 (F-04, D-172…D-174): dwa szablony —
 *   „Dla developera” (dev, domyślny = dotychczasowy raport + zalecenia z „dlaczego” i „co zrobić”),
 *   „Dla klienta” (client: werdykt, najważniejsze zalecenia pogrupowane wg priorytetu, sekcja
 *   „Nie sprawdzono”, bez list technicznych i instrukcji dla operatora).
 * Nagłówek: wykonawca i opcjonalne logo z Ustawień (storage.local `ionseo_report_brand`),
 * klient / projekt i komentarz wpisywane w widoku Raport (storage.session — do zamknięcia przeglądarki).
 * Adresy w raporcie przechodzą przez NetRecords.redactUrl (parametry wyglądające na sekrety),
 * wartości ciasteczek nigdy nie trafiają do raportu (reguły podają tylko nazwy).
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
  P.REPORT_BRAND_KEY = 'ionseo_report_brand';
  P.REPORT_FORM_KEY = 'ionseo_report_form';
  P.REPORT_TEMPLATES = ['dev', 'client'];
  const SEV_KEYS = { error: 'sevError', warning: 'sevWarning', info: 'sevInfo' };
  const PRIO_KEYS = { high: 'rpPrioHigh', medium: 'rpPrioMedium', low: 'rpPrioLow' };
  const CLIENT_MAX = 8;
  const LIMITS = { contractor: 120, client: 160, comment: 2000 };
  const redact = (u) => (IonSEO.NetRecords ? IonSEO.NetRecords.redactUrl(u) : u);

  function labels(template, host) {
    const keys = {
      heading: 'rpHeading', url: 'rpUrl', pageTitle: 'rpPageTitle', generated: 'rpGenerated', score: 'rpScore', profile: 'rpProfile', scoreNote: 'rpScoreNote',
      categories: 'rpCategories', rules: 'rpRules', summary: 'summaryTitle', findings: 'findingsTitle', findingsNone: 'findingsNone', none: 'rpNone', footer: 'rpFooter',
      colCategory: 'colCategory', colScore: 'rpColScore', colPass: 'auditPass', colWarn: 'auditWarn', colFail: 'auditFail', colNa: 'auditNa', colStatus: 'colStatus', colRule: 'rpColRule', colDetail: 'colDetails', colField: 'colField', colValue: 'colValue',
      preparedBy: 'rpPreparedBy', preparedFor: 'rpPreparedFor', comment: 'rpComment', recommendations: 'rpRecommendations', recNone: 'rpRecNone', why: 'rpWhy', fix: 'rpFix', found: 'rpFound', docs: 'rpDocs',
      notCheckedTitle: 'rpNotCheckedTitle', logoAlt: 'rpLogoAlt',
    };
    const out = Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, t(v)]));
    if (template === 'client') {
      out.heading = t('rpcHeading', host || '—');
      out.scoreNote = t('rpcScoreNote');
      out.footer = t('rpcFooter');
    }
    return out;
  }

  // ---------- nagłówek (wykonawca, logo, klient, komentarz) ----------
  // Logo: tylko obraz rastrowy jako data URL (PNG / JPEG / WebP), ≤ 200 KB po zdekodowaniu.
  // SVG odrzucamy — może nieść skrypty i odwołania zewnętrzne (raport ma być bez nich).
  const LOGO_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
  P.REPORT_LOGO_MAX = 200 * 1024;
  P.reportLogoValid = function reportLogoValid(dataUrl) {
    if (typeof dataUrl !== 'string' || !LOGO_RE.test(dataUrl)) return false;
    const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    return Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0) <= P.REPORT_LOGO_MAX;
  };
  const clip = (v, n) => String(v || '').replace(/\s+$/g, '').slice(0, n);

  P.reportBrand = async function reportBrand() {
    const raw = await P.Storage.get(P.REPORT_BRAND_KEY, null);
    const b = raw && typeof raw === 'object' ? raw : {};
    state.reportBrand = { contractor: clip(b.contractor, LIMITS.contractor).trim(), logo: P.reportLogoValid(b.logo) ? b.logo : null };
    return state.reportBrand;
  };

  function header() {
    const brand = state.reportBrand || { contractor: '', logo: null };
    return {
      contractor: brand.contractor || '',
      logo: brand.logo || null,
      client: els.reportClient ? clip(els.reportClient.value, LIMITS.client).trim() : '',
      comment: els.reportComment ? clip(els.reportComment.value, LIMITS.comment).trim() : '',
    };
  }

  P.reportTemplate = function reportTemplate() {
    const v = els.reportTemplate ? els.reportTemplate.value : 'dev';
    return P.REPORT_TEMPLATES.includes(v) ? v : 'dev';
  };

  // ---------- zalecenia: priorytet i grupy ----------
  // Wysoki: błąd reguły o wadze ≥ 2 albo każdy błąd indeksacji (najdroższe pomyłki SEO).
  // Średni: pozostałe błędy i ostrzeżenia o wadze 3. Niski: reszta ostrzeżeń.
  // v1.6.1 (WU-01): reguła będąca powodem, dla którego Google nie zaindeksuje strony, zawsze trafia do „Priorytet wysoki”.
  const BLOCK_RULE = { 'idx-status': 'http-status', 'idx-redirect': 'http-status', 'idx-noindex-header': 'noindex', 'idx-noindex-js': 'noindex', 'idx-noindex-meta': 'noindex', 'idx-noindex-raw': 'noindex', 'idx-unavailable-after': 'noindex', 'idx-robots-blocked': 'robots-allowed', 'idx-robots-unreachable': 'robots-allowed', 'idx-canonicalised': 'canonical-valid' };
  function indexBlockers(a) {
    const g = a && a.indexing && a.indexing.bots.find((b) => b.bot.id === 'googlebot');
    const reasons = g && g.verdict !== 'indexable' ? g.reasons.filter((r) => r.blocking) : [];
    return { reasons, rules: new Set(reasons.map((r) => BLOCK_RULE[r.code]).filter(Boolean)) };
  }
  P.reportPriority = function reportPriority(r, blockRules) {
    if (blockRules && blockRules.has(r.id) && (r.status === 'fail' || r.status === 'warn')) return 'high';
    if (r.status === 'fail' && (r.weight >= 2 || r.cat === 'indexing')) return 'high';
    if (r.status === 'fail' || r.weight >= 3) return 'medium';
    return 'low';
  };

  // v1.6.3 (WU-14): „Stan: 5” bez jednostki → „5 obrazów” (jednostka z kategorii / identyfikatora reguły); inne szczegóły bez zmian.
  const UNIT_KEYS = [[/^img-/, 'adUnitImages'], [/^links?-/, 'adUnitLinks'], [/^(h1-|headings-)/, 'adUnitHeadings']];
  function detailOf(r) {
    if (r.detail && r.detail[0] === 'adCount') {
      const unit = UNIT_KEYS.find(([re]) => re.test(r.id));
      return t(unit ? unit[1] : 'adUnitItems', r.detail[1]);
    }
    return P.auditRuleDetail(r);
  }

  function recommendationItems(audit, blockRules) {
    const order = { high: 0, medium: 1, low: 2 };
    return audit.results
      .filter((r) => r.status === 'fail' || r.status === 'warn')
      .map((r) => {
        const adv = P.auditRuleAdvice(r);
        // v1.6.0 (D-204): oficjalna dokumentacja reguły (shared/seo/ruleDocs.js) — tylko w raporcie dla developera.
        const docs = IonSEO.RuleDocs ? IonSEO.RuleDocs.forRule(r.id).map((url) => ({ url, label: IonSEO.RuleDocs.label(url) })) : [];
        return { id: r.id, status: r.status, statusLabel: t(P.AUDIT_STATUS_KEYS[r.status]), cat: r.cat, catLabel: t(P.AUDIT_CAT_KEYS[r.cat]), priority: P.reportPriority(r, blockRules), weight: r.weight, title: P.auditRuleTitle(r), detail: detailOf(r), why: adv.why, fix: adv.fix, docs };
      })
      .sort((x, y) => order[x.priority] - order[y.priority] || (x.status === y.status ? 0 : x.status === 'fail' ? -1 : 1) || y.weight - x.weight);
  }

  function groupRecommendations(items) {
    return ['high', 'medium', 'low'].map((key) => ({ key, label: t(PRIO_KEYS[key]), items: items.filter((i) => i.priority === key) })).filter((g) => g.items.length);
  }

  // „Nie sprawdzono”: kategorie z regułami bez danych — w raporcie dla klienta bez instrukcji dla operatora.
  function notCheckedItems(audit) {
    return audit.categories.filter((c) => c.counts.na > 0 && c.cat !== 'custom').map((c) => t('rpNotCheckedItem', t(P.AUDIT_CAT_KEYS[c.cat]), c.counts.na));
  }

  function notChecked(audit) {
    const cats = audit.categories.filter((c) => c.counts.na > 0).map((c) => `${t(P.AUDIT_CAT_KEYS[c.cat])} (${c.counts.na})`);
    return cats.length ? t('rpNotChecked', cats.join(', ')) : '';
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
      out.push({ title: t('rpHreflang'), columns: [t('colHreflangCode'), t('colUrl'), t('colSource'), t('colIssues')], rows: a.hreflang.entries.map((e) => [e.code, redact(e.abs), e.source, e.parsed.problem || '']), widths: ['14%', '56%', '12%', '18%'] });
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
      out.push({ title: t('rpLinks'), columns: [t('colUrl'), t('colStatus'), t('colCategory')], rows: P.linkStatusRowsForExport().filter((r) => !/^OK/.test(r.category)).slice(0, 200).map((r) => [redact(r.url), r.status, r.category]), widths: ['64%', '12%', '24%'], note: t('rpLinksNote', ls.summary.checked) });
    }
    if (a.a11y.available) out.push({ title: t('rpA11y'), columns: [t('colStatus'), t('colDetails')], rows: a.a11y.checks.map((c) => [{ text: t(P.AUDIT_STATUS_KEYS[c.status]), cls: `st st-${c.status}` }, t(c.msgKey, ...c.params)]), widths: ['16%', '84%'], note: t('rpA11yNote') });
    const tech = P.techRows ? P.techRows() : [];
    if (tech.length) out.push({ title: t('tabTech'), columns: [t('colType'), t('colField'), t('colValue'), t('colDetails')], rows: tech, widths: ['18%', '24%', '10%', '48%'] });
    out.push({ title: t('headingsTitle'), columns: [t('colLevel'), t('colText')], rows: a.headings.headings.slice(0, 150).map((h) => [`H${h.level}`, h.text || (h.imgOnly ? `[img] ${h.imgAlt || ''}` : '')]), widths: ['12%', '88%'] });
    return out;
  }

  // Raport dla klienta: krótkie podsumowanie strony (werdykt, title, description, H1, canonical).
  function clientSummary(a) {
    const g = a.indexing.bots.find((b) => b.bot.id === 'googlebot');
    const h1 = a.headings.headings.filter((h) => h.level === 1).map((h) => h.text).filter(Boolean);
    return [
      { field: t('rpcIndexable'), value: g ? P.verdictLabel(g, a.indexing.partial) : '—' },
      { field: t('rpcTitle'), value: a.meta.title.text || t('rpcMissing') },
      { field: t('rpcDescription'), value: a.meta.description.text || t('rpcMissing') },
      { field: t('rpcH1'), value: h1.length ? h1.slice(0, 3).join(' · ') : t('rpcMissing') },
      { field: t('rpcCanonical'), value: a.meta.canonical.href ? redact(a.meta.canonical.href) : t('rpcMissing') },
    ];
  }

  /*
   * Dane raportu (gotowe napisy) — też do testów i eksportu Markdown.
   * opts.template: 'dev' (domyślny) | 'client'; bez opts — wybór z widoku Raport.
   */
  P.reportData = function reportData(opts = {}) {
    const a = state.analysis;
    if (!a) return null;
    const template = P.REPORT_TEMPLATES.includes(opts.template) ? opts.template : P.reportTemplate();
    const audit = P.auditFor();
    const now = new Date();
    let host = '';
    try {
      host = new URL(a.scan.url).hostname;
    } catch {
      /* zostaje pusty */
    }
    const blockers = indexBlockers(a);
    const items = audit ? recommendationItems(audit, blockers.rules) : [];
    const L = labels(template, host);
    const data = {
      template,
      meta: { version: chrome.runtime.getManifest().version, generatedAt: now.toISOString(), generatedLocal: now.toLocaleString(), url: redact(a.scan.url), title: a.meta.title.text, lang: IonSEO.getLang(), fileLabel: template === 'client' ? t('fileReportClient') : t('fileReport') },
      labels: L,
      header: Object.assign({}, header(), opts.header || {}),
      score: audit ? audit.score : null,
      profileLabel: audit ? t(P.AUDIT_PROFILE_KEYS[audit.profile]) : '',
      categories: audit ? audit.categories.filter((c) => template !== 'client' || c.score !== null).map((c) => ({ label: t(P.AUDIT_CAT_KEYS[c.cat]), score: c.score, counts: c.counts })) : [],
      // v1.4.1 (F-04 pkt 3, D-156): reguły bez danych nie są wierszami raportu
      // („Brak danych — otwórz zakładkę…” to instrukcja dla operatora), tylko jednym
      // zdaniem z kategoriami; obok wyniku — pokrycie.
      coverage: audit ? t('auditCoverage', audit.coverage.checked, audit.coverage.total) : '',
      rules: audit ? audit.results.filter((r) => r.status === 'fail' || r.status === 'warn').map((r) => ({ status: r.status, statusLabel: t(P.AUDIT_STATUS_KEYS[r.status]), cat: r.cat, catLabel: t(P.AUDIT_CAT_KEYS[r.cat]), title: P.auditRuleTitle(r), detail: detailOf(r) })) : [],
      // v1.5.0 (F-04): zalecenia pogrupowane wg priorytetu, z „dlaczego” i „co zrobić”.
      recommendations: groupRecommendations(template === 'client' ? items.slice(0, CLIENT_MAX) : items),
      recommendationsMore: template === 'client' && items.length > CLIENT_MAX ? t('rpcMore', items.length - CLIENT_MAX) : '',
      notCheckedItems: audit ? notCheckedItems(audit) : [],
      // v1.6.1 (WU-01): ramka pod nagłówkiem, gdy Googlebot nie zaindeksuje strony — oba szablony.
      indexBlock: blockers.reasons.length ? t('rpIndexBlock', blockers.reasons.map((r) => t(r.msgKey, ...r.params).replace(/[.\s]+$/, '')).join('; ')) : '',
    };
    if (template === 'client') {
      for (const g of data.recommendations) for (const it of g.items) delete it.docs; // dokumentacja — tylko dla developera
      // Zastrzeżenie w PIERWSZYM akapicie, gdy wśród zaleceń są ciasteczka (Fable 5.9, O-4).
      if (items.slice(0, CLIENT_MAX).some((i) => i.cat === 'privacy')) data.notice = t('rpcPrivacyNotice');
      if (P.blockActive && P.blockActive()) data.notice = [data.notice, t('blockReportNote')].filter(Boolean).join(' ');
      data.summary = clientSummary(a);
      data.notCheckedNote = data.notCheckedItems.length ? t('rpcNotCheckedNote') : '';
      return data;
    }
    if (P.blockActive && P.blockActive()) data.notice = t('blockReportNote');
    data.notChecked = audit ? notChecked(audit) : '';
    if (IonSEO.RuleDocs && items.some((i) => i.docs && i.docs.length)) data.docsNote = t(IonSEO.RuleDocs.isStale() ? 'rpDocsNoteStale' : 'rpDocsNote', IonSEO.RuleDocs.REVIEWED);
    // v1.6.3 (WU-14): w raporcie „nie sprawdzono” zamiast odsyłacza do zakładki (instrukcja dla operatora, nie dla czytelnika raportu).
    const NOT_RUN = t('sumSsrNone');
    data.summary = P.EXPORT_TABLES.summary.rows(a).map((r) => ({ field: r.field, value: r.value === null || r.value === undefined ? '' : String(r.value) === NOT_RUN ? t('rpNotCheckedShort') : String(r.value) }));
    data.findings = P.allFindings(a).map((f) => ({ severity: f.severity, severityLabel: t(SEV_KEYS[f.severity]), module: f.module, message: t(f.msgKey, ...f.params) }));
    data.sections = sections(a);
    return data;
  };

  function base(data) {
    const a = state.analysis;
    let host = 'strona';
    try {
      host = new URL(a.scan.url).hostname;
    } catch {
      /* zostaje domyślny */
    }
    return IonSEO.Export.filenameBase(host, (data && data.meta.fileLabel) || t('fileReport'));
  }

  P.reportOpen = async function reportOpen(data) {
    data = data || P.reportData();
    if (!data) return null;
    await chrome.storage.session.set({ [P.REPORT_KEY]: data });
    const tab = await chrome.tabs.create({ url: chrome.runtime.getURL('popup/report.html') });
    els.reportStatus.textContent = t('rpOpened');
    return tab;
  };

  // Klient / projekt i komentarz: storage.session (do zamknięcia przeglądarki), nie storage.local.
  async function saveForm() {
    if (!els.reportClient) return;
    await chrome.storage.session.set({ [P.REPORT_FORM_KEY]: { template: P.reportTemplate(), client: clip(els.reportClient.value, LIMITS.client), comment: clip(els.reportComment.value, LIMITS.comment) } });
  }

  function renderBrandNote() {
    if (!els.reportBrandNote) return;
    const b = state.reportBrand || {};
    els.reportBrandNote.textContent = b.contractor || b.logo ? t('rpBrandSet', b.contractor || '—', b.logo ? t('yes') : t('no')) : t('rpBrandNone');
  }

  P.bindReportEvents = function bindReportEvents() {
    els.btnReportOpen.addEventListener('click', () => P.reportOpen());
    els.btnReportHtml.addEventListener('click', () => {
      const data = P.reportData();
      if (data) IonSEO.ReportHtml.downloadHtml(data, base(data)).then(() => (els.reportStatus.textContent = t('rpSaved')));
    });
    els.btnReportMd.addEventListener('click', () => {
      const data = P.reportData();
      if (data) IonSEO.Export.downloadMarkdown(IonSEO.ReportHtml.markdown(data), base(data));
    });
    els.btnReportCopy.addEventListener('click', () => {
      const data = P.reportData();
      if (data) P.copyText(IonSEO.ReportHtml.markdown(data), els.reportStatus);
    });
    if (els.reportClient) {
      for (const el of [els.reportTemplate, els.reportClient, els.reportComment]) el.addEventListener('change', () => saveForm());
      if (els.reportClient.maxLength !== undefined) {
        els.reportClient.maxLength = LIMITS.client;
        els.reportComment.maxLength = LIMITS.comment;
      }
      if (els.btnReportBrand) els.btnReportBrand.addEventListener('click', () => chrome.runtime.openOptionsPage && chrome.runtime.openOptionsPage());
      chrome.storage.session.get([P.REPORT_FORM_KEY]).then((res) => {
        const f = res && res[P.REPORT_FORM_KEY];
        if (!f) return;
        if (P.REPORT_TEMPLATES.includes(f.template)) els.reportTemplate.value = f.template;
        els.reportClient.value = clip(f.client, LIMITS.client);
        els.reportComment.value = clip(f.comment, LIMITS.comment);
      });
    }
    P.reportBrand().then(renderBrandNote);
    if (chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'local' && changes[P.REPORT_BRAND_KEY]) P.reportBrand().then(renderBrandNote);
      });
    }
  };
})();
