/*
 * Ion SEO — widok „Prywatność / RODO”, część 1 (v1.2.0: F-GDPR-01, 05–09).
 *
 * NARZĘDZIE TECHNICZNE, NIE PORADA PRAWNA: zastrzeżenie jest stale widoczne w
 * widoku, w raporcie (Markdown/JSON/CSV) i w README. Wpisy mają poziom Fakt
 * techniczny / Ryzyko / Wskazówka; język raportu nie orzeka o naruszeniu.
 * Reguły i odwołania mają status „do weryfikacji prawnej” (Privacy.LEGAL_REVIEW).
 *
 * Dane: content/privacyScan.js (DOM, Resource Timing, nazwy ciasteczek —
 * bez wartości), sonda w świecie MAIN (IonSEO.Cmp.mainProbe: obecność obiektów
 * CMP, __tcfapi, polecenia „consent” z dataLayer — niczego nie wywołuje),
 * nagłówki dokumentu z zakładki HTTP i analiza ciasteczek z zakładki
 * Ciasteczka, jeśli użytkownik je uruchomił. Zero żądań sieciowych, poza
 * „Sprawdź treść polityki” — na kliknięcie i WYŁĄCZNIE z tej samej domeny.
 * Wtyczka nigdy nie klika w baner zgód.
 *
 * F-RES-06 (D-121): „Zasoby przed zgodą” — żądania do domen zewnętrznych sprzed
 * pierwszej interakcji z kartą (Event Timing „first-input”), świeże wejście po
 * trybie czystym (P.cleanFor) podnosi pewność.
 *
 * v1.3.0: obszar „Baner zgód” (F-GDPR-04, shared/seo/banner.js); test zgód
 * (F-GDPR-02/03) i raport z migawkami (F-GDPR-10) — popup/modules/privacyTest.js.
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state, MSG } = P;
  const PV = () => IonSEO.Privacy;

  P.GROUP_VIEWS.privacy = 'privacy';
  const FILES = ['shared/seo/cmp.js', 'content/privacyScan.js'];
  const AREA_KEYS = { cmp: 'prvAreaCmp', banner: 'prvAreaBanner', test: 'prvAreaTest', trackers: 'prvAreaTrackers', transfers: 'prvAreaTransfers', forms: 'prvAreaForms', documents: 'prvAreaDocuments', hygiene: 'prvAreaHygiene' };
  const LEVEL_KEYS = { fact: 'prvLevelFact', risk: 'prvLevelRisk', hint: 'prvLevelHint' };
  const LEVEL_ICON = { fact: 'ℹ️', risk: '⚠️', hint: '💡' };
  const CONSENT_KEYS = { usually: 'prvConsentUsually', depends: 'prvConsentDepends', no: 'prvConsentNo', unknown: 'prvConsentUnknown' };
  const JUR_KEYS = { eea: 'prvJurEea', adequacy: 'prvJurAdequacy', dpf: 'prvJurDpf', third: 'prvJurThird', unknown: 'prvJurUnknown' };
  // Parametry wpisów do przetłumaczenia (item.tok / item.tokList).
  const TOKENS = {
    high: 'confHigh', medium: 'confMedium', low: 'confLow',
    footer: 'prvWhereFooter', header: 'prvWhereHeader', nav: 'prvWhereNav', main: 'prvWhereMain', aside: 'prvWhereAside', body: 'prvWhereBody',
    privacy: 'prvKindPrivacy', cookies: 'prvKindCookies', terms: 'prvKindTerms', contact: 'prvKindContact',
    api: 'prvSourceApi', document: 'prvSourceDocument',
    email: 'prvFieldEmail', phone: 'prvFieldPhone', name: 'prvFieldName', address: 'prvFieldAddress', birth: 'prvFieldBirth', nationalId: 'prvFieldNationalId', message: 'prvFieldMessage', file: 'prvFieldFile',
    nip: 'prvCoNip', regon: 'prvCoRegon', krs: 'prvCoKrs', vat: 'prvCoVat', legalForm: 'prvCoLegalForm', postal: 'prvCoPostal',
    yes: 'tstYes', no: 'tstNo', hidden: 'tstHidden', overlay: 'bnrHowOverlay', scroll: 'bnrHowScroll',
    'sec-admin': 'prvSecAdmin', 'sec-purposes': 'prvSecPurposes', 'sec-basis': 'prvSecBasis', 'sec-recipients': 'prvSecRecipients', 'sec-retention': 'prvSecRetention', 'sec-rights': 'prvSecRights', 'sec-complaint': 'prvSecComplaint', 'sec-cookies': 'prvSecCookies',
  };
  // Sekcje polityki (shared/seo/privacy.js POLICY_SECTIONS) — „cookies” to tu sekcja o ciasteczkach, nie dokument.
  const SEC_KEYS = { admin: 'prvSecAdmin', purposes: 'prvSecPurposes', basis: 'prvSecBasis', recipients: 'prvSecRecipients', retention: 'prvSecRetention', rights: 'prvSecRights', complaint: 'prvSecComplaint', transfers: 'prvSecTransfers', cookies: 'prvSecCookies', dpo: 'prvSecDpo' };
  const tok = (v) => (TOKENS[v] ? t(TOKENS[v]) : v);
  P.privacyTok = tok;
  const STEP_KEYS = { before: 'tstStepBefore', reject: 'tstStepReject', accept: 'tstStepAccept' };
  P.PRV_STEP_KEYS = STEP_KEYS;
  P.PRV_AREA_KEYS = AREA_KEYS;
  P.PRV_LEVEL_KEYS = LEVEL_KEYS;
  P.PRV_CONSENT_KEYS = CONSENT_KEYS;
  P.PRV_JUR_KEYS = JUR_KEYS;
  // v1.3.0: ograniczenia (UI, eksporty, raport) — jedna lista.
  const LIMIT_KEYS = ['prvLimit1', 'prvLimit2', 'prvLimit3', 'prvLimit4', 'prvLimit5', 'prvLimit6', 'prvLimit7'];
  P.PRV_LIMIT_KEYS = LIMIT_KEYS;

  P.privacyText = function privacyText(item) {
    const params = item.params.map((p, i) => {
      if ((item.tok || []).includes(i)) return tok(p);
      if ((item.tokList || []).includes(i)) return String(p).split(', ').map(tok).join(', ');
      return p;
    });
    const text = t(item.msgKey, ...params);
    return item.step ? `${t(STEP_KEYS[item.step] || 'tstStepBefore')}: ${text}` : text;
  };
  P.privacyRefsText = (item) => refsText(item);
  const refsText = (item) => (item.refs || []).map((r) => t(PV().REFS[r].labelKey)).join('; ');

  P.privacyFor = function privacyFor() {
    const p = state.privacy;
    return p && state.tab && p.tabId === state.tab.id && state.scan && IonSEO.Canonical.noHash(p.url) === IonSEO.Canonical.noHash(state.scan.url) ? p : null;
  };

  async function send(message) {
    if (!state.tab || !P.hasAccess()) return null;
    const tabId = state.tab.id;
    if (!state.contentReady) state.contentReady = await P.injectContent(tabId, 0);
    if (!state.contentReady) return null;
    let res = await P.sendToTab(message, 0);
    if (res) return res;
    try {
      await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, files: FILES });
    } catch {
      return null;
    }
    return P.sendToTab(message, 0);
  }

  // Sonda MAIN: tylko odczyt obecności obiektów i poleceń „consent” (IonSEO.Cmp.mainProbe).
  async function probe(tabId) {
    try {
      const C = IonSEO.Cmp;
      const r = await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, world: 'MAIN', func: C.mainProbe, args: [C.GLOBALS, C.CONSENT_KEYS] });
      return r && r[0] && r[0].result && typeof r[0].result === 'object' ? r[0].result : null;
    } catch {
      return null;
    }
  }

  let running = null;
  P.privacyRun = async function privacyRun() {
    if (running) return running;
    running = (async () => {
      if (!state.tab || !P.hasAccess()) {
        els.prvStatus.textContent = t('analyzeNoAccess');
        return null;
      }
      const tabId = state.tab.id;
      els.prvStatus.textContent = t('prvRunning');
      const scan = await send({ type: MSG.PRIVACY_SCAN });
      if (!state.tab || state.tab.id !== tabId) return null;
      if (!scan || !scan.ok) {
        els.prvStatus.textContent = t('resFailed');
        return null;
      }
      const pr = await probe(tabId);
      const http = state.scan ? P.httpFor(state.scan) : null;
      const headers = http && http.doc && http.doc.ok && http.doc.headers ? http.doc.headers : null;
      const ck = P.cookiesFor ? P.cookiesFor() : null;
      const fresh = !!(P.cleanFor && P.cleanFor());
      const report = PV().analyze({ scan, probe: pr, headers, cookies: ck ? ck.analysis : null, fresh });
      const prev = P.privacyFor();
      state.privacy = { tabId, url: state.scan ? state.scan.url : scan.url, scan, probe: pr, report, policy: prev ? prev.policy : null, at: Date.now() };
      render();
      els.prvStatus.textContent = t('prvDone', report.counts.risk, report.counts.hint, report.counts.fact);
      return state.privacy;
    })();
    try {
      return await running;
    } finally {
      running = null;
    }
  };

  // ---------- F-GDPR-08: treść polityki — na kliknięcie, tylko ta sama domena ----------
  function policyCandidate(p) {
    const list = (p.report.documents.links || {}).privacy || [];
    return list.find((x) => x.sameOrigin) || null;
  }

  P.privacyPolicy = async function privacyPolicy() {
    const p = P.privacyFor();
    if (!p) return null;
    const cand = policyCandidate(p);
    if (!cand) {
      els.prvPolicyStatus.textContent = t('prvPolicyNoSameOrigin');
      return null;
    }
    // Druga bramka: wyłącznie origin karty (rawFetch i tak odrzuca inne originy).
    if (new URL(cand.href).origin !== P.tabOrigin()) {
      els.prvPolicyStatus.textContent = t('prvPolicyNoSameOrigin');
      return null;
    }
    els.prvPolicyStatus.textContent = t('prvPolicyFetching', IonSEO.NetRecords.redactUrl(cand.href));
    const res = await P.fetchUrl(cand.href, 'page');
    if (!res || res.ok === false || typeof res.text !== 'string') {
      els.prvPolicyStatus.textContent = t('prvPolicyFailed', (res && (res.status || res.error)) || '—');
      return null;
    }
    const doc = new DOMParser().parseFromString(res.text, 'text/html');
    for (const el of doc.querySelectorAll('script, style, noscript, template')) el.remove();
    const result = PV().analyzePolicy({ text: doc.body ? doc.body.textContent : '', lang: doc.documentElement.getAttribute('lang') || '', pageLang: p.scan.lang, url: cand.href });
    p.policy = { url: cand.href, status: res.status, result, at: Date.now() };
    renderPolicy();
    if (P.privacyAfterRender) P.privacyAfterRender();
    els.prvPolicyStatus.textContent = t('prvPolicyDone', IonSEO.NetRecords.redactUrl(cand.href), res.status || '—');
    return p.policy;
  };

  // ---------- widok ----------
  P.privacyItemNode = (item) => itemNode(item);
  function itemNode(item) {
    const li = P.el('li', `ion-finding ion-prv-${item.level}`);
    const badge = P.statusIcon(LEVEL_ICON[item.level], t(LEVEL_KEYS[item.level]), 'ion-prv-level');
    li.append(badge, P.el('strong', null, ` ${t(LEVEL_KEYS[item.level])}: `), document.createTextNode(P.privacyText(item)));
    if ((item.evidence && item.evidence.length) || (item.refs && item.refs.length)) {
      const det = P.el('details', 'ion-prv-more');
      det.appendChild(P.el('summary', null, t('prvDetails')));
      for (const e of item.evidence || []) det.appendChild(P.el('p', 'ion-muted ion-wrap-anywhere', IonSEO.NetRecords.redactUrl(e)));
      if (item.refs && item.refs.length) det.appendChild(P.el('p', 'ion-muted', `${t('prvRefsLabel')}: ${refsText(item)} — ${t('prvRefsUnverified')}`));
      li.appendChild(det);
    }
    if (item.elementIds && item.elementIds.length) {
      li.title = t('findingShowOnPage');
      P.makeClickable(li, async (e) => {
        if (e && e.target && e.target.closest && e.target.closest('details')) return;
        await P.highlight('privacy', item.elementIds.map((id) => ({ id, label: t(AREA_KEYS[item.area]), kind: item.level === 'risk' ? 'warning' : 'info' })));
        await P.scrollToElement(item.elementIds[0]);
      });
    }
    return li;
  }

  function renderPolicy() {
    const p = P.privacyFor();
    els.prvPolicy.textContent = '';
    const cand = p ? policyCandidate(p) : null;
    const btn = P.qs('#btn-prv-policy');
    if (btn) btn.disabled = !cand;
    if (p && !cand) els.prvPolicyStatus.textContent = t(((p.report.documents.links || {}).privacy || []).length ? 'prvPolicyNoSameOrigin' : 'prvPolicyNoLink');
    if (!p || !p.policy) return;
    const R = p.policy.result;
    const ul = P.el('ul', 'ion-findings');
    for (const it of R.items) ul.appendChild(itemNode(it));
    const secs = P.el('p', 'ion-muted', R.sections.map((s) => `${s.found ? '✔' : '✖'} ${t(SEC_KEYS[s.id])}`).join(' · '));
    els.prvPolicy.append(ul, secs, P.el('p', 'ion-muted', t('prvPolicyHeuristic')));
  }

  function renderTrackers(rep) {
    const rows = rep.trackers.rows;
    const tbl = P.createTable({
      container: els.prvTrackers,
      pageSize: 50,
      columns: [
        { labelKey: 'colHost', role: 'primary', value: (r) => r.host },
        { labelKey: 'colOperator', role: 'secondary', value: (r) => r.operator || t('prvUnknownOperator') },
        { labelKey: 'colCategory', role: 'badge', value: (r) => t((P.TP_CAT_KEYS || {})[r.category] || 'tpOther') },
        { labelKey: 'colCountry', value: (r) => (r.country ? `${r.country} · ${t(JUR_KEYS[r.jurisdiction])}` : t(JUR_KEYS.unknown)) },
        { labelKey: 'colConsent', value: (r) => t(CONSENT_KEYS[r.consent]) },
        { labelKey: 'colPixels', value: (r) => r.pixels.join(', ') },
        { labelKey: 'colFirstRequest', value: (r) => (r.first === null ? '—' : `${r.first} ms`) },
      ],
    });
    tbl.setRows(rows);
  }

  // F-RES-06 (D-121): zasoby przed zgodą — status, podsumowanie, tabela.
  const BC_STATUS = { fresh: 'prvBcStatusFresh', 'no-interaction': 'prvBcStatusNoInteraction', interaction: 'prvBcStatusInteraction', stored: 'prvBcStatusStored', 'no-cmp': 'prvBcStatusNoCmp', unsupported: 'prvBcStatusUnsupported' };
  P.privacyBcStatus = function privacyBcStatus(bc) {
    if (bc.status === 'interaction') return t('prvBcStatusInteraction', bc.cutoff, bc.inputType || '—');
    if (bc.status === 'stored') return t('prvBcStatusStored', bc.decisionCookies.join(', '));
    return t(BC_STATUS[bc.status] || 'prvBcStatusUnsupported');
  };
  P.privacyBcSummary = function privacyBcSummary(bc) {
    const when = bc.cutoff === null ? t('prvBcCutoffNow') : t('prvBcCutoffInput', bc.cutoff);
    return t('prvBcSummary', when, bc.requests.total, bc.requests.hosts, bc.needConsent.length);
  };

  function renderBeforeConsent(rep) {
    const bc = rep.beforeConsent;
    els.prvBc.textContent = '';
    if (!bc) return;
    els.prvBc.appendChild(P.el('p', null, P.privacyBcStatus(bc)));
    if (bc.status === 'unsupported') return;
    els.prvBc.appendChild(P.el('p', 'ion-muted', `${P.privacyBcSummary(bc)}${bc.status === 'fresh' || bc.status === 'no-interaction' || bc.status === 'interaction' ? ` ${t('prvBcConfidence')}: ${t(TOKENS[bc.confidence])}.` : ''}`));
    if (!bc.rows.length) {
      els.prvBc.appendChild(P.el('p', 'ion-muted', t('prvBcEmpty')));
      return;
    }
    const box = P.el('div');
    els.prvBc.appendChild(box);
    const tbl = P.createTable({
      container: box,
      pageSize: 50,
      columns: [
        { labelKey: 'colHost', role: 'primary', value: (r) => r.host },
        { labelKey: 'colCategory', role: 'badge', value: (r) => t((P.TP_CAT_KEYS || {})[r.category] || 'tpOther') },
        { labelKey: 'colConsent', role: 'secondary', value: (r) => t(CONSENT_KEYS[r.consent]) },
        { labelKey: 'colFirstRequest', value: (r) => `${r.first} ms` },
        { labelKey: 'colOperator', value: (r) => r.operator || t('prvUnknownOperator') },
      ],
    });
    tbl.setRows(bc.rows.slice().sort((a, b) => a.first - b.first));
  }

  function render() {
    const p = P.privacyFor();
    P.show(els.prvOutput, !!p);
    els.prvChips.textContent = '';
    if (!p) return;
    const R = p.report;
    for (const lv of ['risk', 'hint', 'fact']) els.prvChips.appendChild(P.el('span', `ion-chip${R.counts[lv] ? '' : ' zero'}`, `${t(LEVEL_KEYS[lv])}: ${R.counts[lv]}`));
    els.prvRules.textContent = t('prvRulesNote', R.rulesVersion, R.rulesDate);
    const T = IonSEO.Trackers;
    els.prvDb.textContent = t(R.trackers.expired ? 'prvDbExpiredNote' : 'prvDbNote', T.VERSION, T.DATE, T.VALID_UNTIL, R.trackers.listVersion);
    els.prvAreas.textContent = '';
    for (const area of PV().AREAS) {
      const card = P.el('div', 'ion-card');
      card.dataset.prvArea = area;
      const list = R.byArea[area];
      const n = list.filter((x) => x.level === 'risk').length;
      card.appendChild(P.el('div', 'ion-card-title', `${t(AREA_KEYS[area])}${n ? ` — ${t('prvAreaRisks', n)}` : ''}`));
      const ul = P.el('ul', 'ion-findings');
      for (const it of list) ul.appendChild(itemNode(it));
      card.appendChild(ul);
      // v1.4.1 (3.6): pusta karta obszaru dostaje zdanie zamiast samego tytułu.
      if (!list.length) card.appendChild(P.el('p', 'ion-muted ion-prv-empty', t(area === 'banner' ? 'prvAreaBannerNone' : 'prvAreaEmpty')));
      els.prvAreas.appendChild(card);
    }
    renderTrackers(R);
    renderBeforeConsent(R);
    renderPolicy();
    if (P.privacyAfterRender) P.privacyAfterRender();
  }

  // ---------- eksport (Markdown / JSON / CSV) — zawsze z zastrzeżeniem ----------
  // v1.3.0: + wpisy testu zgód (F-GDPR-02/03, popup/modules/privacyTest.js) z oznaczeniem kroku.
  function allItems(p) {
    return p.report.items.concat(p.policy ? p.policy.result.items : [], P.consentTestItems ? P.consentTestItems() : []);
  }
  P.privacyAllItems = function privacyAllItems() {
    const p = P.privacyFor();
    return p ? allItems(p) : [];
  };

  P.PRV_STATUS_KEYS = { attention: 'prvStAttention', check: 'prvStCheck', ok: 'prvStOk', na: 'prvStNa' };
  P.PRV_WHO_KEYS = { dev: 'recWhoDev', mkt: 'recWhoMkt', dpo: 'recWhoDpo' };
  P.privacyRows = function privacyRows() {
    const p = P.privacyFor();
    if (!p) return [];
    const rows = [{ area: t('prvDisclaimerTitle'), level: '', text: t('prvDisclaimer'), evidence: '', refs: '' }];
    for (const it of allItems(p)) rows.push({ area: t(AREA_KEYS[it.area]), level: t(LEVEL_KEYS[it.level]), text: P.privacyText(it), evidence: (it.evidence || []).map((e) => IonSEO.NetRecords.redactUrl(e)).join(' | '), refs: refsText(it) });
    return rows;
  };

  P.privacyJson = function privacyJson() {
    const p = P.privacyFor();
    if (!p) return null;
    const R = p.report;
    const T = IonSEO.Trackers;
    return {
      format: 'ion-seo-privacy',
      version: 1,
      disclaimer: `${t('prvDisclaimerTitle')} ${t('prvDisclaimer')}`,
      url: IonSEO.NetRecords.redactUrl(p.url),
      measuredAt: new Date(p.at).toISOString(),
      rules: { version: R.rulesVersion, date: R.rulesDate, legalReview: R.legalReview },
      trackerDb: { version: T.VERSION, date: T.DATE, validUntil: T.VALID_UNTIL, expired: R.trackers.expired },
      counts: R.counts,
      items: allItems(p).map((it) => ({ area: it.area, level: it.level, id: it.id, text: P.privacyText(it), evidence: (it.evidence || []).map((e) => IonSEO.NetRecords.redactUrl(e)), refs: it.refs })),
      cmp: { vendors: R.cmp.vendors.map((v) => ({ id: v.id, name: v.name, confidence: v.confidence })), custom: !!R.cmp.custom, tcf: R.cmp.tcf, gpp: R.cmp.gpp, consentMode: R.cmp.consentMode },
      trackers: R.trackers.rows.map((r) => ({ host: r.host, operator: r.operator, category: r.category, country: r.country, jurisdiction: r.jurisdiction, consent: r.consent, pixels: r.pixels, first: r.first })),
      beforeConsent: R.beforeConsent ? { status: R.beforeConsent.status, confidence: R.beforeConsent.confidence, cutoffMs: R.beforeConsent.cutoff, inputType: R.beforeConsent.inputType, decisionCookies: R.beforeConsent.decisionCookies, requests: R.beforeConsent.requests, bufferFull: R.beforeConsent.bufferFull, services: R.beforeConsent.rows.map((r) => ({ host: r.host, category: r.category, consent: r.consent, firstMs: r.first })) } : null,
      policy: p.policy ? { url: IonSEO.NetRecords.redactUrl(p.policy.url), sections: p.policy.result.sections, date: p.policy.result.date, lang: p.policy.result.lang } : null,
      // v1.3.0: F-GDPR-04 (pomiar banera), F-GDPR-02/03 (test zgód), F-GDPR-10 (obszary, zalecenia).
      banner: R.banner ? { status: R.banner.status, measured: R.banner.measured } : null,
      consentTest: P.consentTestJson ? P.consentTestJson() : null,
      summary: IonSEO.PrivacyReport.summary(allItems(p)),
      recommendations: IonSEO.PrivacyReport.recommendations(allItems(p)).map((r) => ({ to: r.who, level: r.level, text: t(r.key), rules: r.rules })),
      limitations: LIMIT_KEYS.map((k) => t(k)),
    };
  };

  P.privacyMarkdown = function privacyMarkdown() {
    const p = P.privacyFor();
    if (!p) return '';
    const E = IonSEO.Export;
    const R = p.report;
    const esc = (x) => E.escapeMarkdownInline(String(x));
    const T = IonSEO.Trackers;
    const lines = [`# ${t('prvMdTitle')} — ${esc(IonSEO.NetRecords.redactUrl(p.url))}`, '', `> **${t('prvDisclaimerTitle')}** ${esc(t('prvDisclaimer'))}`, '', t('mdGenerated', new Date(p.at).toISOString().slice(0, 16).replace('T', ' ')), '', `- ${esc(t('prvRulesNote', R.rulesVersion, R.rulesDate))}`, `- ${esc(t(R.trackers.expired ? 'prvDbExpiredNote' : 'prvDbNote', T.VERSION, T.DATE, T.VALID_UNTIL, R.trackers.listVersion))}`, `- ${t('prvLevelRisk')}: ${R.counts.risk} · ${t('prvLevelHint')}: ${R.counts.hint} · ${t('prvLevelFact')}: ${R.counts.fact}`, ''];
    const items = allItems(p);
    const PR = IonSEO.PrivacyReport;
    lines.push(`## ${t('prvSummaryTitle')}`, '', E.rowsToMarkdown(PR.summary(items).map((a) => ({ area: t(AREA_KEYS[a.area]), status: t(P.PRV_STATUS_KEYS[a.status]), risk: a.counts.risk, hint: a.counts.hint, fact: a.counts.fact })), [{ key: 'area', label: t('prvColArea') }, { key: 'status', label: t('colStatus') }, { key: 'risk', label: t('prvLevelRisk') }, { key: 'hint', label: t('prvLevelHint') }, { key: 'fact', label: t('prvLevelFact') }]).trimEnd(), '', `_${esc(t('prvSummaryNote'))}_`, '');
    const recs = PR.recommendations(items);
    if (recs.length) {
      lines.push(`## ${t('prvRecsTitle')}`, '');
      for (const r of recs) lines.push(`- **${t(P.PRV_WHO_KEYS[r.who])}** — ${esc(t(r.key))}`);
      lines.push('');
    }
    for (const area of PR.AREAS) {
      if (area === 'test' && !items.some((x) => x.area === 'test')) continue;
      lines.push(`## ${t(AREA_KEYS[area])}`, '');
      for (const it of items.filter((x) => x.area === area)) {
        lines.push(`- **${t(LEVEL_KEYS[it.level])}** — ${esc(P.privacyText(it))}`);
        for (const e of (it.evidence || []).slice(0, 3)) lines.push(`  - ${esc(IonSEO.NetRecords.redactUrl(e))}`);
        if (it.refs && it.refs.length) lines.push(`  - ${t('prvRefsLabel')}: ${esc(refsText(it))} (${t('prvRefsUnverified')})`);
      }
      lines.push('');
    }
    lines.push(`## ${t('prvTrackersTitle')}`, '');
    lines.push(E.rowsToMarkdown(R.trackers.rows.map((r) => ({ host: r.host, operator: r.operator, category: t((P.TP_CAT_KEYS || {})[r.category] || 'tpOther'), country: r.country ? `${r.country} (${t(JUR_KEYS[r.jurisdiction])})` : '—', consent: t(CONSENT_KEYS[r.consent]), pixels: r.pixels.join(', ') })), [{ key: 'host', label: t('colHost') }, { key: 'operator', label: t('colOperator') }, { key: 'category', label: t('colCategory') }, { key: 'country', label: t('colCountry') }, { key: 'consent', label: t('colConsent') }, { key: 'pixels', label: t('colPixels') }]).trimEnd(), '');
    const bc = R.beforeConsent;
    if (bc) {
      lines.push(`## ${t('prvBcTitle')}`, '', esc(P.privacyBcStatus(bc)), '');
      if (bc.status !== 'unsupported') {
        lines.push(esc(P.privacyBcSummary(bc)), '');
        if (bc.rows.length) lines.push(E.rowsToMarkdown(bc.rows.map((r) => ({ host: r.host, category: t((P.TP_CAT_KEYS || {})[r.category] || 'tpOther'), consent: t(CONSENT_KEYS[r.consent]), first: `${r.first} ms` })), [{ key: 'host', label: t('colHost') }, { key: 'category', label: t('colCategory') }, { key: 'consent', label: t('colConsent') }, { key: 'first', label: t('colFirstRequest') }]).trimEnd(), '');
      }
    }
    const tt = P.consentTestTableRows ? P.consentTestTableRows() : null;
    if (tt) lines.push(`## ${t('tstTitle')}`, '', E.rowsToMarkdown(tt.rows, tt.columns).trimEnd(), '');
    lines.push(`## ${t('prvLimitsTitle')}`, '');
    for (const k of LIMIT_KEYS) lines.push(`- ${esc(t(k))}`);
    lines.push('', `## ${t('prvRefsTitle')}`, '', esc(t('prvRefsHint')), '');
    for (const r of Object.values(PV().REFS)) lines.push(`- ${esc(t(r.labelKey))}${r.url ? ` — ${r.url}` : ''}`);
    return lines.join('\n') + '\n';
  };

  function renderRefs() {
    els.prvRefs.textContent = '';
    for (const r of Object.values(PV().REFS)) {
      const li = P.el('li', 'ion-wrap-anywhere');
      if (r.url) {
        const a = P.el('a', null, t(r.labelKey));
        a.href = r.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        li.appendChild(a);
      } else li.textContent = t(r.labelKey);
      els.prvRefs.appendChild(li);
    }
  }

  P.views.privacy = {
    render(a) {
      P.show(els.privacyPlaceholder, false);
      P.show(els.privacyResults, true);
      if (state.privacy && a && a.at && a.at > state.privacy.at) state.privacy = null; // nowe id elementów
      render();
      if (state.view === 'privacy' && !P.privacyFor()) P.privacyRun();
    },
    clear() {
      state.privacy = null;
      P.show(els.privacyPlaceholder, true);
      P.show(els.privacyResults, false);
      P.show(els.prvOutput, false);
      els.prvStatus.textContent = '';
      els.prvPolicyStatus.textContent = '';
    },
    onShow() {
      if (state.analysis && !P.privacyFor()) P.privacyRun();
    },
  };

  P.bindPrivacyEvents = function bindPrivacyEvents() {
    Object.assign(els, {
      privacyPlaceholder: P.qs('#privacy-placeholder'),
      privacyResults: P.qs('#privacy-results'),
      prvStatus: P.qs('#prv-status'),
      prvChips: P.qs('#prv-chips'),
      prvRules: P.qs('#prv-rules'),
      prvDb: P.qs('#prv-db'),
      prvOutput: P.qs('#prv-output'),
      prvAreas: P.qs('#prv-areas'),
      prvTrackers: P.qs('#prv-trackers'),
      prvBc: P.qs('#prv-bc'),
      prvPolicy: P.qs('#prv-policy'),
      prvPolicyStatus: P.qs('#prv-policy-status'),
      prvRefs: P.qs('#prv-refs'),
    });
    renderRefs();
    P.bindBusy(P.qs('#btn-prv-run'), () => P.privacyRun());
    P.bindBusy(P.qs('#btn-prv-policy'), () => P.privacyPolicy());
  };
})();
