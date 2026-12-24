/*
 * Ion SEO — zakładka „SSR vs CSR” (v0.2.0, analiza po fakcie, 01 §6.5 etap 1):
 * F-SSR-01 (surowy HTML „jak użytkownik” / „jak bot” + ostrzeżenia o
 * rozbieżności), F-SSR-02 (tabela per element, filtry, eksport), F-SSR-03
 * (nakładka klas + legenda + tooltip), F-SSR-04 (diff słowo po słowie w Web
 * Workerze), F-SSR-06 (sandbox „bez JS”), F-SSR-07 (raport „Co widzi bot bez
 * JS”), F-SSR-08 (dane frameworka), F-SSR-10 (źródło vs DOM), F-SSR-09
 * częściowo (użytkownik vs bot, bez UA bota). Klasy liczy shared/seo/ssr*.js.
 *
 * Sieć: surowy HTML to ponowne pobranie (re-fetch) — wyłącznie po kliknięciu
 * („Analizuj SSR vs CSR”, PPM „SSR vs CSR dla tego elementu”) i wyłącznie z
 * tej samej domeny (content script) albo z panelu po stałej zgodzie („jak
 * bot”). Wynik „Sprawdź HTTP i robots.txt” jest używany ponownie bez drugiego
 * żądania. Sandbox „bez JS” ładuje zasoby strony — tylko po kliknięciu.
 * Dane strony wyłącznie przez textContent / atrybut srcdoc iframe'u z
 * sandbox="" (bez allow-scripts).
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state, MSG } = P;
  const C = () => IonSEO.SsrClassify;

  P.GROUP_VIEWS.ssr = 'render';

  const ORIGIN_KEYS = { ssr: 'originSsr', 'ssr-modified': 'originModified', 'ssr-streamed': 'originStreamed', 'js-data-only': 'originJsData', 'csr-added': 'originCsr', 'ssr-removed': 'originRemoved' };
  const SHORT_KEYS = { ssr: 'shortSsr', 'ssr-modified': 'shortModified', 'ssr-streamed': 'shortStreamed', 'js-data-only': 'shortJsData', 'csr-added': 'shortCsr', 'ssr-removed': 'shortRemoved' };
  const KIND_KEYS = { title: 'kindTitle', meta: 'kindMeta', canonical: 'kindCanonical', lang: 'kindLang', hreflang: 'kindHreflang', heading: 'kindHeading', link: 'kindLink', image: 'kindImage', jsonld: 'kindJsonld', text: 'kindText' };
  const CONF_KEYS = { high: 'confHigh', medium: 'confMedium', low: 'confLow' };
  const REASON_KEYS = { noscript: 'reasonNoscript', streamed: 'reasonStreamed', removed: 'reasonRemoved', gtm: 'reasonGtm', placeholder: 'reasonPlaceholder' };
  const SOURCE_KEYS = { 'next-data': 'fwNextData', rsc: 'fwRsc', nuxt: 'fwNuxt', 'nuxt-data': 'fwNuxtData', state: 'fwState', 'json-island': 'fwJsonIsland' };
  const ON_PAGE = new Set(['heading', 'link', 'image', 'text']);
  const PAGE_LINES = 500;
  const MAX_DIFF_SEGMENTS = 4000;

  state.raw = { user: null, bot: null };
  state.ssr = null;

  P.originLabel = (o) => t(ORIGIN_KEYS[o]);
  P.originShort = (o) => t(SHORT_KEYS[o]);

  function noHash(u) {
    return String(u || '').replace(/#.*$/, '');
  }

  function setStatus(text) {
    if (els.ssrStatus) els.ssrStatus.textContent = text || '';
  }

  // ---------- surowy HTML ----------
  P.storeRaw = function storeRaw(variant, doc) {
    if (!doc || !doc.ok || typeof doc.text !== 'string') return null;
    const info = Object.assign({}, doc);
    delete info.text;
    state.raw[variant] = { url: noHash(doc.locationHref || doc.url), html: doc.text, info, at: Date.now() };
    return state.raw[variant];
  };

  function rawFor(variant) {
    const r = state.raw[variant];
    return r && state.scan && r.url === noHash(state.scan.url) ? r : null;
  }

  // v1.4.0 (F-HTTP-07): klucz surowego HTML = wariant + UA bota ('bot:googlebot').
  const rawKey = (variant, ua) => (variant === 'bot' && ua && ua !== 'browser' ? `bot:${ua}` : variant);

  async function fetchRaw(variant, ua) {
    if (variant === 'bot') {
      const res = await P.fetchAsBot(noHash(state.scan.url), { ua });
      if (!res.ok) return { error: res.error, origin: res.origin, message: res.message };
      return P.storeRaw(rawKey('bot', ua), res);
    }
    if (!state.contentReady) state.contentReady = await P.injectContent(state.tab.id, 0);
    const doc = state.contentReady ? await P.sendToTab({ type: MSG.RAW_FETCH }, 0) : null;
    if (!doc || !doc.ok) return { error: (doc && doc.error) || 'no-content', message: doc && doc.message };
    return P.storeRaw('user', doc);
  }

  function build(entry) {
    const S = IonSEO.SsrMatch;
    const url = entry.info.finalUrl || entry.url;
    const raw = S.fromRawHtml(entry.html, url);
    const rendered = S.fromScan(state.scan, state.text);
    return { raw, rendered, result: C().classify(raw, rendered) };
  }

  /*
   * PF-02 (v1.2.0, D-125): etapy w statusie z czasem od startu — odczyt treści
   * → pobieranie surowego HTML → parsowanie → dopasowanie i klasyfikacja →
   * gotowe. Między etapami oddajemy wątek (setTimeout 0), żeby status zdążył
   * się odświeżyć przed ciężkim parsowaniem dużej strony.
   */
  const SSR_STAGES = 4;
  const yieldUi = () => new Promise((r) => setTimeout(r, 0));
  function stager() {
    const t0 = Date.now();
    // Separator dziesiętny wg języka panelu („1,2 s” po polsku, „1.2 s” po angielsku).
    const secs = () => { const v = ((Date.now() - t0) / 1000).toFixed(1); return (state.settings && state.settings.lang) === 'en' ? v : v.replace('.', ','); };
    return {
      stage: (n, key, ...params) => setStatus(t('ssrStage', n, SSR_STAGES, t(key, ...params), secs())),
      secs,
    };
  }
  async function buildStaged(entry, st) {
    const S = IonSEO.SsrMatch;
    const url = entry.info.finalUrl || entry.url;
    st.stage(3, 'ssrStageParse', Math.round(entry.html.length / 1024));
    await yieldUi();
    const raw = S.fromRawHtml(entry.html, url);
    const rendered = S.fromScan(state.scan, state.text);
    st.stage(4, 'ssrStageClassify');
    await yieldUi();
    // v1.6.3 (WU-08): oddawanie sterowania co 500 elementów — „Anuluj” i licznik żyją także na dużej stronie.
    return { raw, rendered, result: await C().classifyAsync(raw, rendered, { every: 500, yieldFn: yieldUi }) };
  }

  /*
   * Analiza SSR vs CSR. opts.variant: 'user' | 'bot' (domyślnie z selektora),
   * opts.second: drugie pobranie tego samego wariantu (wykrycie A/B),
   * opts.force: pobierz ponownie mimo surowego HTML w pamięci.
   */
  let running = null;
  P.runSsr = async function runSsr(opts = {}) {
    if (running) return running;
    if (!state.tab || !P.hasAccess()) {
      setStatus(t('httpNoAccess'));
      return null;
    }
    if (!state.analysis) await P.analyze();
    if (!state.analysis) return null;
    const variant = opts.variant || (els.ssrVariant ? els.ssrVariant.value : 'user');
    const ua = variant === 'bot' ? opts.ua || (els.ssrUa ? els.ssrUa.value : 'browser') : 'browser';
    const key = rawKey(variant, ua);
    const tabId = state.tab.id;
    // v1.5.0 (U-22): żywy licznik i „Anuluj” (kooperacyjnie, między etapami); w „Pełnym audycie” — wspólny.
    const op = opts.op || P.longOp(els.ssrStatus, { name: 'ssr' });
    const ownOp = !opts.op;
    const cancelled = () => {
      if (!op.cancelled) return false;
      setStatus(t('opCancelled'));
      return true;
    };
    running = (async () => {
      const st = stager();
      st.stage(1, 'ssrStageText');
      P.show(els.btnSsrAllow, false);
      P.show(els.btnSsrUaAllow, false);
      P.show(els.btnSsrUaRestart, false);
      if (!state.text) await P.scanText();
      if (cancelled()) return null;
      if (!state.text) {
        setStatus(t('contentScanFailed'));
        return null;
      }
      let entry = !opts.force && !opts.second ? rawFor(key) : null;
      if (!entry && opts.second) entry = rawFor(key);
      st.stage(2, entry ? 'ssrStageCached' : 'ssrStageFetch', variantLabel(variant, ua));
      if (!entry) entry = await fetchRaw(variant, ua);
      if (cancelled() || !state.tab || state.tab.id !== tabId) return null;
      if (entry.error) {
        if (entry.error === 'needs-permission') {
          setStatus(t('ssrBotNeedsPermission', state.hostname || ''));
          P.show(els.btnSsrAllow, true);
        } else if (entry.error === 'needs-dnr') {
          setStatus(t('ssrUaNeedsPermission'));
          P.show(els.btnSsrUaAllow, true);
        } else if (entry.error === 'restart') {
          setStatus(t('ssrUaRestart'));
          P.show(els.btnSsrUaRestart, true);
        } else setStatus(t('ssrFetchFailed', entry.message || entry.error));
        return null;
      }
      const main = await buildStaged(entry, st);
      if (cancelled() || !state.tab || state.tab.id !== tabId) return null;
      const warnings = C().divergence({ info: Object.assign({ variant }, entry.info), variant, raw: main.raw, rendered: main.rendered, html: entry.html });
      const cmp = { ab: null, variants: null };
      if (opts.second) {
        const again = await fetchRaw(variant, ua);
        if (cancelled()) return null;
        if (again.error) {
          setStatus(t('ssrFetchFailed', again.message || again.error));
          return null;
        }
        const other = build(again);
        cmp.ab = C().compare(main.result, other.result, 'ab');
        warnings.push(cmp.ab.differs || cmp.ab.removedDiff ? { id: 'ab', severity: 'warning', msgKey: 'ssrWarnUnstable', params: [cmp.ab.differs + cmp.ab.removedDiff] } : { id: 'ab', severity: 'info', msgKey: 'ssrInfoStable', params: [] });
      }
      // Porównanie wariantów: bot (dowolny UA) ↔ użytkownik; użytkownik ↔ ostatni pobrany bot.
      const otherEntry = key !== 'user' ? rawFor('user') : rawFor('bot') || Object.keys(state.raw).filter((k) => k.startsWith('bot:')).map(rawFor).find(Boolean) || null;
      if (otherEntry) {
        cmp.variants = C().compare(main.result, build(otherEntry).result, 'variant');
        warnings.push(cmp.variants.differs ? { id: 'variants', severity: 'warning', msgKey: 'ssrWarnVariants', params: [cmp.variants.differs] } : { id: 'variants', severity: 'info', msgKey: 'ssrInfoVariantsSame', params: [] });
      }
      C().applyCap(main.result, warnings);
      state.ssr = {
        tabId,
        url: entry.url,
        variant,
        ua,
        entry,
        raw: main.raw,
        rendered: main.rendered,
        result: main.result,
        warnings,
        compare: cmp,
        report: C().botReport(main.result, main.raw, main.rendered),
        diff: null,
        at: Date.now(),
      };
      setStatus(`${t('ssrDone', main.result.items.length, Math.round(entry.html.length / 1024))} ${t('ssrElapsed', st.secs())}`);
      P.renderSsrEverywhere();
      P.runSsrDiff();
      P.sendAnalysisBadge(); // v1.4.0 (F-HTTP-06): „CSR” po analizie SSR vs CSR
      if (P.sendBadgeValues) P.sendBadgeValues(); // v1.7.0: wartość „SSR / CSR” plakietki z Ustawień
      return state.ssr;
    })();
    try {
      return await running;
    } finally {
      running = null;
      if (ownOp) op.done();
    }
  };

  // Wynik SSR dla bieżącej analizy (ta sama karta i adres) albo null.
  P.ssrFor = function ssrFor() {
    const s = state.ssr;
    return s && state.scan && state.tab && s.tabId === state.tab.id && s.url === noHash(state.scan.url) ? s : null;
  };

  // v1.0.1 (MS-01): wynik do wniosków w innych miejscach (Przegląd, audyt, GEO,
  // znaczniki w zakładkach, migawki, raport) — null przy wyniku niewiarygodnym,
  // chyba że użytkownik świadomie kliknął „Pokaż dane mimo to”.
  P.ssrUnreliable = function ssrUnreliable() {
    const s = P.ssrFor();
    return s ? C().unreliable(s.warnings) : null;
  };
  P.ssrReliable = function ssrReliable() {
    const s = P.ssrFor();
    return s && (!P.ssrUnreliable() || s.showAnyway) ? s : null;
  };

  P.ssrItem = function ssrItem(id) {
    const s = P.ssrReliable();
    if (!s || !id) return null;
    if (!s.byId) s.byId = new Map(s.result.items.filter((x) => x.id).map((x) => [x.id, x]));
    return s.byId.get(id) || null;
  };

  // Znacznik klasy przy elemencie w innych zakładkach (F-HDR-04, F-SCH-03, linki).
  P.ssrBadge = function ssrBadge(id) {
    const it = P.ssrItem(id);
    if (!it) return null;
    const b = P.el('span', `ion-badge ion-origin o-${it.origin}`, P.originShort(it.origin));
    b.title = tooltip(it);
    return b;
  };

  // F-OVR-01: „wynik SSR (% treści tylko-CSR)” w Przeglądzie i raporcie.
  P.ssrSummaryText = function ssrSummaryText() {
    if (P.ssrFor() && !P.ssrReliable()) return t('sumSsrUnreliable');
    const s = P.ssrFor();
    if (!s) return t('sumSsrNone');
    const sum = s.result.summary;
    return t('sumSsrValue', sum.csrPct === null ? '—' : sum.csrPct, t({ high: 'botRiskHigh', medium: 'botRiskMedium', low: 'botRiskLow' }[s.report.risk]));
  };

  P.renderSsrEverywhere = function renderSsrEverywhere() {
    if (state.ssr) state.ssr.byId = null;
    if (state.analysis) P.renderViews(state.analysis);
    if (P.renderElementSsr) P.renderElementSsr();
    if (P.renderElementSource) P.renderElementSource();
  };

  // ---------- teksty ----------
  function tooltip(it) {
    const parts = [`${P.originLabel(it.origin)} · ${t(KIND_KEYS[it.kind])}`, `${t('colConfidence')}: ${t(CONF_KEYS[it.confidence])}`];
    if (it.raw && it.origin !== 'ssr-removed') parts.push(t('ssrInRaw', clip(it.raw, 120)));
    if (it.changed && it.changed.length && it.origin === 'ssr-modified') parts.push(t('ssrChanged', it.changed.join(', ')));
    if (it.reason) parts.push(t(REASON_KEYS[it.reason]));
    if (it.unstable) parts.push(t('ssrUnstable'));
    if (it.variantDiff) parts.push(t('ssrVariantDiff', P.originLabel(it.variantDiff)));
    return parts.join(' · ');
  }

  function clip(s, n) {
    s = String(s || '');
    return s.length > n ? s.slice(0, n) + '…' : s;
  }

  function notes(it) {
    const out = [];
    if (it.reason) out.push(t(REASON_KEYS[it.reason]));
    if (it.unstable) out.push(t('ssrUnstable'));
    if (it.variantDiff) out.push(t('ssrVariantDiff', P.originLabel(it.variantDiff)));
    if (it.hidden) out.push(t('ssrHiddenNow'));
    return out.join('; ');
  }

  function valueOf(it) {
    if (it.origin === 'ssr-removed') return it.raw || '';
    if (it.kind === 'link') return `${it.value || t('valueEmpty')} → ${it.href || ''}`;
    if (it.kind === 'meta' || it.kind === 'hreflang') return `${it.key}: ${it.value}`;
    return it.value;
  }

  // Elementy w zakresie (F-PCK-06: zakres elementu dotyczy też SSR vs CSR).
  function scoped(items) {
    const sc = state.scope;
    if (!sc || !sc.ids) return items;
    return items.filter((x) => x.id && sc.ids.has(x.id));
  }

  P.ssrRows = function ssrRows() {
    const s = P.ssrFor();
    if (!s) return [];
    return scoped(s.result.items).map((it) => ({
      origin: P.originLabel(it.origin),
      kind: t(KIND_KEYS[it.kind]),
      value: valueOf(it),
      raw: it.origin === 'ssr-removed' ? '' : it.raw || '',
      confidence: t(CONF_KEYS[it.confidence]),
      changed: (it.changed || []).join(', '),
      notes: notes(it),
    }));
  };

  P.ssrJson = function ssrJson() {
    const s = P.ssrFor();
    if (!s) return null;
    const bad = P.ssrUnreliable();
    return { warning: bad ? t('exportUnreliable') : undefined, unreliable: !!bad, url: s.url, variant: s.variant, userAgent: s.ua && s.ua !== 'browser' ? s.ua : null, fetchedAt: s.entry.at, warnings: s.warnings, cap: s.result.cap, summary: s.result.summary, report: s.report, items: scoped(s.result.items).map((x) => ({ kind: x.kind, key: x.key, origin: x.origin, confidence: x.confidence, value: x.value, raw: x.raw, changed: x.changed, reason: x.reason, unstable: !!x.unstable, variantDiff: x.variantDiff || null, elementId: x.id })) };
  };

  function variantLabel(variant, ua) {
    const base = t(variant === 'bot' ? 'ssrVariantBotShort' : 'ssrVariantUserShort');
    return variant === 'bot' && ua && ua !== 'browser' ? `${base} — ${P.botUa.label(ua)}` : base;
  }
  function sourceLabel(s) {
    const base = t(s.variant === 'bot' ? 'ssrSourceBot' : 'ssrSourceUser');
    return s.variant === 'bot' && s.ua && s.ua !== 'browser' ? `${base} ${t('ssrSourceUa', P.botUa.label(s.ua))}` : base;
  }

  // ---------- widok: źródło i ostrzeżenia ----------
  function renderSource(s) {
    const dl = els.ssrSource;
    dl.textContent = '';
    const i = s.entry.info;
    const at = new Date(s.entry.at);
    const rows = [
      ['ssrSourceLabel', sourceLabel(s)],
      ['httpRequested', i.url],
      ['httpFinal', i.finalUrl || i.url],
      ['httpStatusLabel', String(i.status)],
      ['httpSize', `${Math.round((i.bytes || 0) / 102.4) / 10} KB${i.truncated ? ` (${t('httpTruncated')})` : ''}`],
      ['ssrFetchedAt', `${at.toLocaleTimeString()} (${t('ssrAgo', Math.max(0, Math.round((Date.now() - s.entry.at) / 1000)))})`],
    ];
    for (const [k, v] of rows) dl.append(P.el('dt', null, t(k)), P.el('dd', null, v));
    const box = els.ssrWarnings;
    box.textContent = '';
    const ul = P.el('ul', 'ion-findings');
    const icon = { error: '⛔', warning: '⚠️', info: 'ℹ️' };
    for (const w of s.warnings) ul.appendChild(P.el('li', `ion-finding ${w.severity}`, `${icon[w.severity]} ${t(w.msgKey, ...w.params)}`));
    box.appendChild(ul);
    // MS-02: jeden znacznik pewności całego wyniku (ikona + słowo + „dlaczego”).
    const cap = P.el('p', 'ion-muted');
    cap.append(`${t('colConfidence')}: `, P.confidenceBadge(s.result.cap));
    const term = P.term('confidence');
    if (term) cap.appendChild(term);
    if (s.result.cap !== 'high') cap.append(` ${t('ssrCapNote', t(CONF_KEYS[s.result.cap]))}`);
    box.appendChild(cap);
  }

  // ---------- widok: podsumowanie ----------
  function renderSummary(s) {
    const items = scoped(s.result.items);
    const sum = state.scope ? C().summarize(items) : s.result.summary;
    els.ssrScopeNote.textContent = state.scope ? t('ssrScoped', state.scope.label || state.scope.selector) : '';
    els.ssrChips.textContent = '';
    for (const o of C().ORIGINS) {
      const chip = P.el('span', `ion-chip ion-origin o-${o}${sum.counts[o] ? '' : ' zero'}`, `${P.originLabel(o)}: ${sum.counts[o]}`);
      els.ssrChips.appendChild(chip);
    }
    const dl = P.el('dl', 'ion-dl');
    const pct = (v) => (v === null ? '—' : `${v}%`);
    dl.append(P.el('dt', null, t('ssrCsrPct')), P.el('dd', null, t('ssrPctValue', pct(sum.csrPct), sum.words['csr-added'] + sum.words['js-data-only'], sum.totalWords)));
    dl.append(P.el('dt', null, t('ssrNoJsPct')), P.el('dd', null, pct(sum.noJsPct)));
    if (sum.streamedPct) dl.append(P.el('dt', null, t('ssrStreamedPct')), P.el('dd', null, pct(sum.streamedPct)));
    dl.append(P.el('dt', null, t('ssrLinksNoJs')), P.el('dd', null, t('geoPct', sum.internalLinks.noJs, sum.internalLinks.rendered, sum.internalLinks.rendered ? Math.round((sum.internalLinks.noJs / sum.internalLinks.rendered) * 100) : '—')));
    if (s.diff && s.diff.result) dl.append(P.el('dt', null, t('ssrDiffPct')), P.el('dd', null, pct(s.diff.result.pctAfterJs)));
    els.ssrMetrics.textContent = '';
    els.ssrMetrics.appendChild(dl);
    // Tabela rodzaj × klasa.
    const tbl = P.el('table', 'ion-table ion-table-compact');
    const head = P.el('tr');
    head.appendChild(P.el('th', null, t('colKind')));
    for (const o of C().ORIGINS) head.appendChild(P.el('th', null, P.originShort(o)));
    tbl.appendChild(head);
    for (const k of C().KINDS) {
      const row = sum.byKind[k];
      if (!C().ORIGINS.some((o) => row[o])) continue;
      const tr = P.el('tr');
      tr.appendChild(P.el('td', null, t(KIND_KEYS[k])));
      for (const o of C().ORIGINS) tr.appendChild(P.el('td', row[o] ? `o-cell o-${o}` : 'ion-muted', row[o] || '·'));
      tbl.appendChild(tr);
    }
    const wrap = P.el('div', 'ion-table-wrap');
    wrap.appendChild(tbl);
    els.ssrKinds.textContent = '';
    els.ssrKinds.appendChild(wrap);
    // Legenda (te same kolory co nakładka).
    els.ssrLegend.textContent = '';
    for (const o of C().ORIGINS) {
      const row = P.el('span', 'ion-legend-item');
      row.append(P.el('i', `ion-swatch o-${o}`), document.createTextNode(`${P.originShort(o)} = ${P.originLabel(o)}`));
      els.ssrLegend.appendChild(row);
    }
  }

  // ---------- raport „Co widzi bot bez JS” (F-SSR-07) ----------
  function riskText(r) {
    return t({ high: 'botRiskHigh', medium: 'botRiskMedium', low: 'botRiskLow' }[r.risk]);
  }

  function botRows(s) {
    const r = s.report;
    const o = (x) => (x ? ` (${P.originLabel(x)})` : '');
    return [
      ['botTitleRow', r.title.raw || t('valueMissing'), r.title.rendered + o(r.title.origin)],
      ['botDescRow', r.description.raw || t('valueMissing'), r.description.rendered || t('valueMissing')],
      ['botH1Row', r.h1.raw.join(' | ') || t('valueMissing'), r.h1.rendered.join(' | ') || t('valueMissing')],
      ['botCanonicalRow', r.canonical.raw || t('valueMissing'), (r.canonical.rendered || t('valueMissing')) + o(r.canonical.origin)],
      ['botRobotsRow', r.robots.raw || t('robotsDefault'), r.robots.rendered || t('robotsDefault')],
      ['botLinksRow', t('botLinksValue', r.links.noJs, r.links.pct === null ? '—' : r.links.pct), String(r.links.rendered)],
      ['botWordsRow', t('botWordsValue', r.words.noJs, r.words.pct === null ? '—' : r.words.pct), String(r.words.total)],
    ];
  }

  function renderBot(s) {
    const box = els.ssrBot;
    box.textContent = '';
    const r = s.report;
    box.appendChild(P.el('p', `ion-finding ${r.risk === 'high' ? 'error' : r.risk === 'medium' ? 'warning' : 'info'}`, `${t('botRiskLabel')}: ${riskText(r)}`));
    if (r.reasons.length) {
      const ul = P.el('ul', 'ion-plain-list');
      for (const k of r.reasons) ul.appendChild(P.el('li', null, t(k)));
      box.appendChild(ul);
    }
    const tbl = P.el('table', 'ion-table');
    const head = P.el('tr');
    for (const k of ['colField', 'botColNoJs', 'botColWithJs']) head.appendChild(P.el('th', null, t(k)));
    tbl.appendChild(head);
    for (const [k, a, b] of botRows(s)) {
      const tr = P.el('tr', a !== b && k !== 'botLinksRow' && k !== 'botWordsRow' ? 'ion-row-warn' : null);
      tr.append(P.el('td', null, t(k)), P.el('td', 'ion-col-text', a), P.el('td', 'ion-col-text', b));
      tbl.appendChild(tr);
    }
    const wrap = P.el('div', 'ion-table-wrap');
    wrap.appendChild(tbl);
    box.appendChild(wrap);
    box.appendChild(P.el('p', 'ion-muted', t('botHint')));
  }

  P.botReportMarkdown = function botReportMarkdown() {
    const s = P.ssrFor();
    if (!s) return '';
    const Export = IonSEO.Export;
    const r = s.report;
    const lines = [`# ${t('botTitle')} — ${s.url}`, '', t('mdGenerated', new Date().toISOString().slice(0, 16).replace('T', ' ')), ''];
    if (P.ssrUnreliable()) lines.push(`> **${t('exportUnreliable')}**`, '');
    lines.push(`**${t('botRiskLabel')}:** ${riskText(r)}`, '');
    for (const k of r.reasons) lines.push(`- ${t(k)}`);
    if (r.reasons.length) lines.push('');
    lines.push(Export.rowsToMarkdown(botRows(s).map(([k, a, b]) => ({ field: t(k), noJs: a, withJs: b })), [{ key: 'field', label: t('colField') }, { key: 'noJs', label: t('botColNoJs') }, { key: 'withJs', label: t('botColWithJs') }]));
    lines.push(`## ${t('ssrSourceTitle')}`, '', `- ${t('ssrSourceLabel')}: ${sourceLabel(s)}`);
    for (const w of s.warnings) lines.push(`- ${t(w.msgKey, ...w.params)}`);
    const after = s.result.items.filter((x) => x.origin === 'csr-added' || x.origin === 'js-data-only').filter((x) => x.kind !== 'text').slice(0, 50);
    if (after.length) {
      lines.push('', `## ${t('botAfterJsTitle')}`, '');
      for (const x of after) lines.push(`- ${t(KIND_KEYS[x.kind])}: ${valueOf(x)} — ${P.originLabel(x.origin)}`);
    }
    lines.push('', t('botHint'));
    return lines.join('\n') + '\n';
  };

  // ---------- dane frameworka (F-SSR-08) ----------
  function renderFramework(s) {
    const box = els.ssrFramework;
    box.textContent = '';
    const ul = P.el('ul', 'ion-plain-list');
    for (const src of s.raw.data.sources) ul.appendChild(P.el('li', null, t(SOURCE_KEYS[src.kind], src.name || '', Math.round(src.bytes / 1024 * 10) / 10, src.count || 1)));
    if (s.raw.streaming.templates || s.raw.streaming.hidden) ul.appendChild(P.el('li', null, t('fwStreaming', s.raw.streaming.templates, s.raw.streaming.hidden)));
    for (const h of s.raw.hydration) ul.appendChild(P.el('li', null, t(h.empty ? 'fwRootEmpty' : 'fwRootFilled', h.sel)));
    if (s.raw.gtm) ul.appendChild(P.el('li', null, t('fwGtm')));
    const jsData = s.result.summary.counts['js-data-only'];
    if (jsData) ul.appendChild(P.el('li', 'ion-finding warning', t('fwJsDataItems', jsData)));
    if (!ul.children.length) ul.appendChild(P.el('li', 'ion-muted', t('fwNone')));
    box.appendChild(ul);
  }

  // ---------- tabela elementów ----------
  let table = null;
  function filteredItems(s) {
    const o = els.ssrFilterOrigin.value;
    const k = els.ssrFilterKind.value;
    const q = els.ssrSearch.value.trim().toLowerCase();
    return scoped(s.result.items).filter((x) => (o === 'all' || x.origin === o || (o === 'diff' && x.origin !== 'ssr') || (o === 'variant-diff' && !!x.variantDiff)) && (k === 'all' || x.kind === k) && (!q || `${x.value} ${x.raw || ''} ${x.href || ''}`.toLowerCase().includes(q)));
  }

  function renderTable() {
    const s = P.ssrFor();
    if (!s) return;
    const rows = filteredItems(s);
    els.ssrCount.textContent = t('ssrCount', rows.length, scoped(s.result.items).length);
    table.setRows(rows);
  }

  function ensureTable() {
    if (table) return;
    table = P.createTable({
      container: els.ssrTable,
      columns: [
        { labelKey: 'colOrigin', value: (it) => P.originShort(it.origin), cls: 'ion-col-origin', role: 'badge' },
        { labelKey: 'colKind', value: (it) => t(KIND_KEYS[it.kind]), role: 'secondary' },
        { labelKey: 'colValue', value: valueOf, cls: 'ion-col-text', role: 'primary' },
        { labelKey: 'colRaw', value: (it) => (it.origin === 'ssr-removed' ? '' : it.raw || ''), cls: 'ion-col-text' },
        { labelKey: 'colConfidence', value: (it) => t(CONF_KEYS[it.confidence]) },
        { labelKey: 'colNotes', value: (it) => [(it.changed || []).join(', '), notes(it)].filter(Boolean).join(' · ') },
      ],
      rowId: (it) => it.id,
      rowClass: (it) => `o-row o-${it.origin}${it.unstable ? ' ion-row-warn' : ''}`,
      onRowClick: (it) => {
        if (it.id) P.scrollToElement(it.id);
        if (sourceState) findInSource(it.origin === 'ssr-removed' ? it.raw : it.value);
      },
    });
  }

  // ---------- nakładka klas (F-SSR-03) ----------
  function setToggle(on) {
    els.btnSsrHighlight.textContent = on ? t('btnHighlightOff') : t('btnHighlightOn');
    els.btnSsrHighlight.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  P.highlightSsr = async function highlightSsr() {
    const s = P.ssrFor();
    if (!s) return null;
    if (state.highlighted === 'ssr') return P.clearHighlight();
    const f = els.ssrHlFilter.value;
    const items = scoped(s.result.items).filter((x) => x.id && ON_PAGE.has(x.kind) && x.origin !== 'ssr-removed' && (f === 'all' || (f === 'not-ssr' ? x.origin !== 'ssr' : x.origin === f)));
    const present = C().ORIGINS.filter((o) => o !== 'ssr-removed' && items.some((x) => x.origin === o));
    const legend = present.map((o) => ({ kind: o, text: `${P.originShort(o)} — ${P.originLabel(o)} (${items.filter((x) => x.origin === o).length})` }));
    const res = await P.sendToTab({ type: MSG.HIGHLIGHT, group: 'ssr', items: items.map((x) => ({ id: x.id, label: P.originShort(x.origin), kind: x.origin, title: tooltip(x) })), legend, ui: P.overlayUi('ssr') }, 0);
    if (res && res.ok) {
      if (state.highlighted && state.highlighted !== 'ssr') await P.sendToTab({ type: MSG.CLEAR_HIGHLIGHT, group: state.highlighted }, 0);
      P.setHighlighted('ssr');
    }
    els.ssrHlStatus.textContent = res && res.ok ? t('highlightShown', res.shown) + (res.capped ? ` ${t('highlightCapped', res.capped)}` : '') : t('highlightFailed');
    return res;
  };

  // ---------- diff treści (F-SSR-04) w Web Workerze ----------
  let worker = null;
  let jobId = 0;
  const pending = new Map();

  P.diffJob = function diffJob(type, a, b) {
    if (typeof Worker !== 'function') {
      // Środowisko bez Web Workerów (testy jsdom): to samo obliczenie w wątku panelu.
      const D = IonSEO.WordDiff;
      P.diffEngine = 'sync';
      return Promise.resolve(type === 'blocks' ? D.diffBlocks(a, b) : D.diffLines(a, b));
    }
    if (!worker) {
      worker = new Worker('../shared/workers/diffWorker.js');
      worker.onmessage = (e) => {
        const job = pending.get(e.data.id);
        if (!job) return;
        pending.delete(e.data.id);
        clearTimeout(job.timer);
        if (e.data.ok) job.resolve(e.data.result);
        else job.reject(new Error(e.data.error));
      };
      worker.onerror = (e) => {
        for (const job of pending.values()) job.reject(new Error(e.message || 'worker'));
        pending.clear();
        worker = null;
      };
    }
    const id = ++jobId;
    P.diffEngine = 'worker';
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('timeout'));
      }, 30000);
      pending.set(id, { resolve, reject, timer });
      worker.postMessage({ id, type, a, b });
    });
  };

  P.runSsrDiff = async function runSsrDiff() {
    const s = P.ssrFor();
    if (!s) return null;
    s.diff = { running: true };
    els.ssrDiffStatus.textContent = t('ssrDiffRunning');
    try {
      const result = await P.diffJob('blocks', s.raw.flow, (state.text ? state.text.blocks : []).map((b) => b.text));
      if (state.ssr !== s) return null;
      s.diff = { result };
      renderDiff(s);
      renderSummary(s);
      return result;
    } catch (err) {
      s.diff = { error: String(err.message || err) };
      els.ssrDiffStatus.textContent = t('ssrDiffFailed', s.diff.error);
      return null;
    }
  };

  function renderDiff(s) {
    const box = els.ssrDiff;
    box.textContent = '';
    const d = s.diff && s.diff.result;
    if (!d) return;
    els.ssrDiffStatus.textContent = t('ssrDiffDone', d.inserted, d.deleted, d.equal, d.pctAfterJs === null ? '—' : d.pctAfterJs) + (d.truncated ? ` ${t('ssrDiffTruncated')}` : '') + (d.coarse ? ` ${t('ssrDiffCoarse')}` : '');
    const segs = d.segments.slice(0, MAX_DIFF_SEGMENTS);
    for (const seg of segs) {
      const span = P.el(seg.op === 'eq' ? 'span' : seg.op === 'ins' ? 'ins' : 'del', `ion-diff-${seg.op}`, seg.text + ' ');
      box.appendChild(span);
    }
    if (d.segments.length > segs.length) box.appendChild(P.el('p', 'ion-muted', t('ssrDiffMore', d.segments.length - segs.length)));
  }

  // ---------- źródło vs DOM (F-SSR-10) ----------
  let sourceState = null; // {rows:[{op, a, b, text}], page, matches, at}

  P.loadSourceView = async function loadSourceView() {
    const s = P.ssrFor();
    if (!s) return null;
    els.ssrSourceStatus.textContent = t('ssrSourceLoading');
    const dom = await P.sendToTab({ type: MSG.GET_PAGE_HTML, mode: 'dom' }, 0);
    if (!dom || !dom.ok) {
      els.ssrSourceStatus.textContent = t('ssrSourceFailed');
      return null;
    }
    const V = IonSEO.SourceView;
    const a = V.fromHtml(s.entry.html);
    const b = V.fromHtml(dom.html);
    let res;
    try {
      res = await P.diffJob('lines', a.lines, b.lines);
    } catch (err) {
      els.ssrSourceStatus.textContent = t('ssrDiffFailed', String(err.message || err));
      return null;
    }
    const rows = [];
    if (res.runs) {
      let i = 0;
      let j = 0;
      for (const [op, n] of res.runs) {
        for (let k = 0; k < n; k++) {
          if (op === 'e') rows.push({ op, a: ++i, b: ++j, text: b.lines[j - 1] });
          else if (op === 'd') rows.push({ op, a: ++i, b: null, text: a.lines[i - 1] });
          else rows.push({ op, a: null, b: ++j, text: b.lines[j - 1] });
        }
      }
    } else {
      // Za dużo zmian na diff: oba wydruki jeden pod drugim (bez kolorowania par).
      a.lines.forEach((text, k) => rows.push({ op: 'd', a: k + 1, b: null, text }));
      b.lines.forEach((text, k) => rows.push({ op: 'i', a: null, b: k + 1, text }));
    }
    sourceState = { rows, page: 0, matches: [], cursor: -1 };
    const changed = rows.filter((r) => r.op !== 'e').length;
    els.ssrSourceStatus.textContent = t('ssrSourceDone', a.lines.length, b.lines.length, changed) + (res.tooManyChanges ? ` ${t('ssrSourceNoDiff')}` : '') + (a.truncated || b.truncated || res.truncated || dom.truncated ? ` ${t('ssrDiffTruncated')}` : '');
    renderSourcePage();
    return sourceState;
  };

  function renderSourcePage() {
    const box = els.ssrSourceView;
    box.textContent = '';
    if (!sourceState) return;
    const { rows } = sourceState;
    const pages = Math.max(1, Math.ceil(rows.length / PAGE_LINES));
    const pre = P.el('div', 'ion-source');
    const start = sourceState.page * PAGE_LINES;
    rows.slice(start, start + PAGE_LINES).forEach((r, k) => {
      const line = P.el('div', `ion-src-line ion-src-${r.op}${start + k === sourceState.matches[sourceState.cursor] ? ' ion-src-hit' : ''}`);
      line.append(P.el('span', 'ion-src-no', r.a === null ? '' : String(r.a)), P.el('span', 'ion-src-no', r.b === null ? '' : String(r.b)), P.el('span', 'ion-src-mark', r.op === 'e' ? ' ' : r.op === 'd' ? '−' : '+'), P.el('span', 'ion-src-text', r.text));
      pre.appendChild(line);
    });
    const pager = P.el('div', 'ion-pager');
    const prev = P.el('button', 'ion-btn secondary', t('pagerPrev'));
    P.tip(prev, 'tipPagerPrev');
    const next = P.el('button', 'ion-btn secondary', t('pagerNext'));
    P.tip(next, 'tipPagerNext');
    prev.type = next.type = 'button';
    prev.disabled = sourceState.page === 0;
    next.disabled = sourceState.page >= pages - 1;
    prev.addEventListener('click', () => {
      sourceState.page--;
      renderSourcePage();
    });
    next.addEventListener('click', () => {
      sourceState.page++;
      renderSourcePage();
    });
    pager.append(prev, P.el('span', 'ion-muted', t('pagerInfo', rows.length ? start + 1 : 0, Math.min(start + PAGE_LINES, rows.length), rows.length)), next);
    box.append(P.el('p', 'ion-muted', t('ssrSourceLegend')), pre, pager);
    const hit = pre.querySelector('.ion-src-hit');
    if (hit && hit.scrollIntoView) hit.scrollIntoView({ block: 'center' });
  }

  // Skok do elementu w widoku źródła: kolejne linie zawierające tekst.
  function findInSource(needle) {
    if (!sourceState) return false;
    const q = String(needle || '').trim().toLowerCase().slice(0, 80);
    if (!q) return false;
    if (q !== sourceState.query) {
      sourceState.query = q;
      sourceState.matches = sourceState.rows.map((r, i) => (r.text.toLowerCase().includes(q) ? i : -1)).filter((i) => i >= 0);
      sourceState.cursor = -1;
    }
    if (!sourceState.matches.length) {
      els.ssrSourceStatus.textContent = t('ssrFindNone', q);
      renderSourcePage();
      return false;
    }
    sourceState.cursor = (sourceState.cursor + 1) % sourceState.matches.length;
    sourceState.page = Math.floor(sourceState.matches[sourceState.cursor] / PAGE_LINES);
    els.ssrSourceStatus.textContent = t('ssrFindHit', sourceState.cursor + 1, sourceState.matches.length);
    renderSourcePage();
    return true;
  }

  // ---------- sandbox „bez JS” (F-SSR-06) ----------
  function frame(titleKey, srcdoc) {
    const wrap = P.el('div', 'ion-sandbox');
    wrap.appendChild(P.el('div', 'ion-card-title', t(titleKey)));
    const f = document.createElement('iframe');
    f.setAttribute('sandbox', ''); // bez allow-scripts, allow-same-origin, allow-forms, allow-popups
    f.setAttribute('referrerpolicy', 'no-referrer');
    f.setAttribute('title', t(titleKey));
    f.setAttribute('srcdoc', srcdoc);
    wrap.appendChild(f);
    return wrap;
  }

  P.openSandbox = async function openSandbox() {
    const s = P.ssrFor();
    if (!s) return null;
    const box = els.ssrSandbox;
    box.textContent = '';
    const url = s.entry.info.finalUrl || s.url;
    box.appendChild(frame('ssrSandboxRaw', IonSEO.SourceView.sandboxDoc(s.entry.html, url)));
    const snap = await P.sendToTab({ type: MSG.GET_PAGE_HTML, mode: 'document' }, 0);
    if (snap && snap.ok && snap.html) box.appendChild(frame('ssrSandboxDom', IonSEO.SourceView.sandboxDoc(snap.html, state.scan.url)));
    return box.querySelectorAll('iframe').length;
  };

  // ---------- element (PPM „SSR vs CSR dla tego elementu”, karta elementu) ----------
  P.renderElementSsr = async function renderElementSsr() {
    const box = els.elSsr;
    if (!box) return null;
    box.textContent = '';
    const el = state.picked;
    const s = P.ssrFor();
    P.show(els.btnElSsr, !!el && !s && !el.frameId);
    if (!el) return null;
    if (el.frameId) {
      box.appendChild(P.el('p', 'ion-muted', t('elSsrFrameOnly')));
      return null;
    }
    if (!s) {
      box.appendChild(P.el('p', 'ion-muted', t('elSsrNone')));
      return null;
    }
    const ids = await P.sendToTab({ type: MSG.ELEMENT_IDS, selector: el.selector }, 0);
    if (!ids || !ids.ok || !ids.found) {
      box.appendChild(P.el('p', 'ion-muted', t('elSsrMissing')));
      return null;
    }
    const r = C().forElement(s.result, ids);
    box.textContent = '';
    if (r.item) {
      const p = P.el('p', `ion-finding ${r.item.origin === 'ssr' ? 'info' : 'warning'}`);
      p.append(P.el('span', `ion-badge ion-origin o-${r.item.origin}`, P.originShort(r.item.origin)), document.createTextNode(` ${r.viaAncestor ? t('elSsrViaAncestor', P.originLabel(r.item.origin)) : P.originLabel(r.item.origin)} · ${t('colConfidence')}: `), P.confidenceBadge(r.item.confidence));
      box.appendChild(p);
      if (r.item.raw && r.item.origin !== 'ssr-removed') box.appendChild(P.el('p', 'ion-muted ion-wrap-anywhere', t('ssrInRaw', clip(r.item.raw, 300))));
    }
    if (r.items.length) {
      const sum = r.summary;
      box.appendChild(P.el('p', null, t('elSsrWithin', r.items.length, sum.csrPct === null ? '—' : sum.csrPct)));
      const chips = P.el('div', 'ion-chips');
      for (const o of C().ORIGINS) if (sum.counts[o]) chips.appendChild(P.el('span', `ion-chip ion-origin o-${o}`, `${P.originShort(o)}: ${sum.counts[o]}`));
      box.appendChild(chips);
    }
    if (!r.item && !r.items.length) box.appendChild(P.el('p', 'ion-muted', t('elSsrNoItems')));
    return r;
  };

  // ---------- rejestracja zakładki ----------
  // MS-01 / U9: przy stronie-wyzwaniu lub błędzie pobrania — zamiast wniosków
  // jedna karta „Wynik niewiarygodny”; dane surowe pod „Pokaż dane mimo to”.
  function renderUnreliable(s) {
    const bad = P.ssrUnreliable();
    const box = els.ssrUnreliable;
    els.ssrOutput.classList.toggle('ion-ssr-unreliable', !!bad && !s.showAnyway);
    P.show(box, !!bad);
    if (!bad) return;
    box.textContent = '';
    const head = P.el('div', 'ion-card-title');
    head.append(P.severityIcon('error'), ` ${t('ssrUnreliableTitle')}`);
    const term = P.term('waf');
    if (term) head.appendChild(term);
    box.appendChild(head);
    box.appendChild(P.el('p', null, t('ssrUnreliableText', `${t(bad.msgKey, ...bad.params).replace(/[.\s]+$/, '')}.`)));
    box.appendChild(P.el('p', 'ion-muted', t('ssrUnreliableTodo')));
    if (s.showAnyway) box.appendChild(P.el('p', 'ion-finding warning', t('ssrUnreliableShown')));
    const btn = P.el('button', 'ion-btn secondary', t(s.showAnyway ? 'btnSsrHideAgain' : 'btnSsrShowAnyway'));
    btn.type = 'button';
    P.tip(btn, 'tipSsrShowAnyway');
    btn.id = 'btn-ssr-show-anyway';
    btn.setAttribute('aria-pressed', s.showAnyway ? 'true' : 'false');
    btn.addEventListener('click', () => {
      s.showAnyway = !s.showAnyway;
      P.renderSsrEverywhere();
      const again = document.getElementById('btn-ssr-show-anyway');
      if (again) again.focus();
    });
    box.appendChild(btn);
  }

  function renderAll() {
    const s = P.ssrFor();
    P.show(els.ssrOutput, !!s);
    if (!s) return;
    ensureTable();
    renderUnreliable(s);
    renderSource(s);
    renderSummary(s);
    renderBot(s);
    renderFramework(s);
    renderTable();
    renderDiff(s);
    els.ssrSecondNote.textContent = s.compare.ab ? '' : t('ssrSecondHint');
  }

  P.views.render = {
    render(a) {
      P.show(els.renderPlaceholder, !a);
      P.show(els.renderResults, !!a);
      renderAll();
    },
    clear() {
      P.show(els.renderPlaceholder, true);
      P.show(els.renderResults, false);
      P.show(els.ssrOutput, false);
      state.ssr = null;
      state.raw = { user: null, bot: null };
      sourceState = null;
      if (els.ssrSourceView) els.ssrSourceView.textContent = '';
      if (els.ssrSandbox) els.ssrSandbox.textContent = '';
      if (els.ssrDiff) els.ssrDiff.textContent = '';
      for (const el of [els.ssrDiffStatus, els.ssrSourceStatus, els.ssrHlStatus]) if (el) el.textContent = '';
      setStatus('');
    },
    onHighlight: (group) => setToggle(group === 'ssr'),
  };

  P.bindRenderEvents = function bindRenderEvents() {
    const opt = (sel, value, text) => {
      const o = P.el('option', null, text);
      o.value = value;
      sel.appendChild(o);
    };
    // v1.4.1 (U-07, D-156): domyślnie „tylko różnice” (wszystko poza klasą SSR).
    opt(els.ssrFilterOrigin, 'diff', t('ssrFilterDiff'));
    opt(els.ssrFilterOrigin, 'all', t('filterAll'));
    for (const o of C().ORIGINS) opt(els.ssrFilterOrigin, o, P.originLabel(o));
    // F-SSR-09: elementy z inną klasą w wariancie „jak użytkownik” i „jak bot”.
    opt(els.ssrFilterOrigin, 'variant-diff', t('ssrFilterVariantDiff'));
    opt(els.ssrFilterKind, 'all', t('filterAll'));
    for (const k of C().KINDS) opt(els.ssrFilterKind, k, t(KIND_KEYS[k]));
    opt(els.ssrHlFilter, 'all', t('ssrHlAll'));
    opt(els.ssrHlFilter, 'not-ssr', t('ssrHlNotSsr'));
    for (const o of C().ORIGINS.filter((x) => x !== 'ssr-removed')) opt(els.ssrHlFilter, o, P.originLabel(o));
    P.bindBusy(els.btnSsrRun, () => P.runSsr({ force: !!P.ssrFor() }));
    P.bindBusy(els.btnSsrSecond, () => P.runSsr({ second: true }));
    // v0.5.0 (F-CFG-01): domyślny wariant surowego HTML z Ustawień.
    els.ssrVariant.value = (state.settings || P.Storage.DEFAULT_SETTINGS).rawVariant;
    els.ssrVariant.addEventListener('change', () => P.ssrFor() && P.runSsr());
    // v1.4.0 (F-HTTP-07): UA bota — tylko dla wariantu „jak bot”.
    Object.assign(els, { ssrUa: P.qs('#ssr-ua'), btnSsrUaAllow: P.qs('#btn-ssr-ua-allow'), btnSsrUaRestart: P.qs('#btn-ssr-ua-restart') });
    const syncUa = () => (els.ssrUa.disabled = els.ssrVariant.value !== 'bot');
    syncUa();
    els.ssrVariant.addEventListener('change', syncUa);
    els.ssrUa.addEventListener('change', () => P.ssrFor() && els.ssrVariant.value === 'bot' && P.runSsr());
    // Prośba o uprawnienie w geście (bez await przed request).
    els.btnSsrUaAllow.addEventListener('click', () =>
      P.botUa.request().then((ok) => {
        if (!ok) setStatus(t('permDenied', P.botUa.PERM));
        else P.runSsr();
      }));
    els.btnSsrUaRestart.addEventListener('click', () => chrome.runtime.reload());
    P.botUa.cleanup();
    // Zgoda w geście: onAllowDomain woła permissions.request synchronicznie.
    els.btnSsrAllow.addEventListener('click', () => P.onAllowDomain().then(() => P.hasAccess() && state.access === 'granted' && P.runSsr()));
    for (const el of [els.ssrFilterOrigin, els.ssrFilterKind]) el.addEventListener('change', renderTable);
    els.ssrSearch.addEventListener('input', renderTable);
    els.btnSsrHighlight.addEventListener('click', () => P.highlightSsr());
    els.ssrHlFilter.addEventListener('change', async () => {
      if (state.highlighted !== 'ssr') return;
      await P.clearHighlight();
      await P.highlightSsr();
    });
    els.btnBotCopyMd.addEventListener('click', () => P.ssrFor() && P.copyText(P.botReportMarkdown(), els.botStatus));
    els.btnBotMd.addEventListener('click', () => P.ssrFor() && IonSEO.Export.downloadMarkdown(P.botReportMarkdown(), IonSEO.Export.filenameBase(state.hostname || 'strona', t('fileBotReport'))));
    P.bindBusy(els.btnSsrSource, () => P.loadSourceView());
    els.btnSsrFind.addEventListener('click', () => findInSource(els.ssrSourceFind.value));
    els.ssrSourceFind.addEventListener('keydown', (e) => e.key === 'Enter' && findInSource(els.ssrSourceFind.value));
    P.bindBusy(els.btnSsrSandbox, () => P.openSandbox());
    P.bindBusy(els.btnElSsr, () => P.runSsr());
  };
})();
