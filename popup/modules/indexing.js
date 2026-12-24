/*
 * Ion SEO — zakładka „Indeksacja”: werdykt indeksowalności per bot
 * (F-OVR-02), dyrektywy robots (F-IDX-03), spójność canonical (F-IDX-01),
 * robots.txt z testerem (F-HTTP-04), sitemapy (F-IDX-04), gotowość na boty
 * AI (F-IDX-06), higiena URL (F-IDX-05), hreflang (F-IDX-02, v0.5.0 —
 * popup/modules/hreflang.js). Logika: shared/seo/*.
 * Dane strony renderowane wyłącznie przez textContent.
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state } = P;

  const VERDICT = {
    indexable: ['verdictIndexable', 'ok'],
    'not-indexable': ['verdictNotIndexable', 'err'],
    blocked: ['verdictBlocked', 'warn'],
  };
  const SOURCE_KEYS = { dom: 'srcDom', raw: 'srcRaw', header: 'srcHeader', og: 'srcOg' };
  const ROBOTS_STATE_KEYS = { ok: 'robotsStateOk', unavailable: 'robotsStateUnavailable', unreachable: 'robotsStateUnreachable', unknown: 'robotsStateUnknown', 'not-fetched': 'robotsStateNotFetched' };
  const CATEGORY_KEYS = { search: 'botCatSearch', 'ai-search': 'botCatAiSearch', 'ai-user': 'botCatAiUser', 'ai-training': 'botCatAiTraining', 'ai-control': 'botCatAiControl' };
  const WARN_KEYS = { unparsable: 'robotsWarnUnparsable', 'unknown-key': 'robotsWarnUnknownKey', 'key-typo': 'robotsWarnTypo', 'rule-outside-group': 'robotsWarnOutside', 'rule-no-slash': 'robotsWarnNoSlash' };

  P.verdictLabel = function verdictLabel(botResult, partial) {
    const [key] = VERDICT[botResult.verdict];
    return t(key) + (partial ? ` — ${t('verdictPartial')}` : '');
  };

  function table(headKeys, rows) {
    const tbl = P.el('table', 'ion-table');
    const tr = P.el('tr');
    for (const k of headKeys) tr.appendChild(P.el('th', null, t(k)));
    tbl.appendChild(tr);
    for (const r of rows) {
      const row = P.el('tr', r.cls || null);
      for (const v of r.cells) {
        if (v && typeof v === 'object' && v.nodeType) {
          const td = P.el('td');
          td.appendChild(v);
          row.appendChild(td);
        } else row.appendChild(P.el('td', null, v === null || v === undefined ? '' : v));
      }
      tbl.appendChild(row);
    }
    const wrap = P.el('div', 'ion-table-wrap');
    wrap.appendChild(tbl);
    return wrap;
  }

  function robotsResultText(r) {
    if (r.reason === 'unknown') return t('robotsUnknownResult');
    if (r.allowed === null) return t('robotsNotChecked');
    if (r.reason === 'unavailable') return t('robotsAllowedUnavailable');
    if (r.reason === 'unreachable') return t('robotsBlockedUnreachable');
    if (r.reason === 'robots-file') return t('robotsAllowedFile');
    return r.allowed ? t('robotsAllowed') : t('robotsBlocked');
  }

  function ruleText(r) {
    return r.rule ? `${r.rule.type}: ${r.rule.path} (${t('robotsLine', r.rule.line)})` : r.group ? t('robotsNoRule', r.group) : '';
  }

  // ---------- werdykt ----------
  function renderVerdicts(a) {
    const box = els.idxVerdicts;
    box.textContent = '';
    for (const b of a.indexing.bots) {
      const card = P.el('div', 'ion-verdict');
      const head = P.el('div', 'ion-dup-head');
      head.appendChild(P.el('strong', null, b.bot.name));
      head.appendChild(P.el('span', `ion-badge ${VERDICT[b.verdict][1]}`, P.verdictLabel(b, a.indexing.partial)));
      if (b.status) head.appendChild(P.el('span', 'ion-badge', `HTTP ${b.status}`));
      card.appendChild(head);
      const reasons = P.el('div');
      P.renderFindings(reasons, b.reasons);
      card.appendChild(reasons);
      box.appendChild(card);
    }
    P.show(els.idxPartial, a.indexing.partial);
  }

  // ---------- dyrektywy ----------
  function directiveSummary(d) {
    const parts = [];
    for (const k of ['noindex', 'nofollow', 'noarchive', 'nosnippet', 'noimageindex', 'notranslate', 'indexifembedded']) if (d[k]) parts.push(k);
    if (d.maxSnippet !== null) parts.push(`max-snippet:${d.maxSnippet}`);
    if (d.maxImagePreview !== null) parts.push(`max-image-preview:${d.maxImagePreview}`);
    if (d.maxVideoPreview !== null) parts.push(`max-video-preview:${d.maxVideoPreview}`);
    if (d.unavailableAfter !== null) parts.push(`unavailable_after:${new Date(d.unavailableAfter).toISOString().slice(0, 10)}`);
    return parts.join(', ') || t('directivesNone');
  }

  function renderDirectives(a) {
    const box = els.idxDirectives;
    box.textContent = '';
    const srcs = a.indexing.sources;
    if (srcs.length) box.appendChild(table(['colSource', 'colName', 'colValue'], srcs.map((s) => ({ cells: [t(SOURCE_KEYS[s.source]), s.name, s.content] }))));
    else box.appendChild(P.el('p', 'ion-muted', t('directivesNoSources')));
    box.appendChild(P.el('div', 'ion-card-title', t('directivesEffective')));
    box.appendChild(table(['colBot', 'colDirectives'], a.indexing.bots.map((b) => ({ cells: [b.bot.name, directiveSummary(b.directives)] }))));
    box.appendChild(P.el('p', 'ion-muted', t('nosnippetCount', a.indexing.nosnippet)));
    if (!P.httpFor(a.scan)) box.appendChild(P.el('p', 'ion-muted', t('directivesNeedHttp')));
  }

  // ---------- canonical ----------
  function renderCanonical(a) {
    const c = a.canonical;
    const box = els.idxCanonical;
    box.textContent = '';
    const http = P.httpFor(a.scan);
    const dl = P.el('dl', 'ion-dl ion-wrap-anywhere');
    const val = (list, needHttp) => (list === null ? (needHttp && !http ? t('valueNotFetched') : '—') : list.length ? list.join(' · ') : t('valueMissing'));
    const rows = [
      ['srcDom', val(c.dom)],
      ['srcRaw', val(c.raw, true)],
      ['srcHeader', val(c.header, true)],
      ['srcOg', val(c.og)],
      ['canonicalEffective', c.effective ? `${c.effective} (${t(c.status === 'self' ? 'canonicalSelf' : 'canonicalOther')})` : t('valueMissing')],
    ];
    if (c.target) {
      const tg = c.target;
      rows.push(['canonicalTarget', tg.error ? t('canonicalTargetError', tg.error) : t('canonicalTargetValue', tg.status, tg.finalUrl, tg.noindex ? 'noindex' : 'index')]);
    }
    for (const [k, v] of rows) dl.append(P.el('dt', null, t(k)), P.el('dd', null, v));
    box.appendChild(dl);
    // v1.4.1 (U-23): canonical na inny adres to ostrzeżenie TEJ karty (werdykt
    // „nieindeksowalna — canonical…” i „✅ brak problemów” nie mogą stać obok siebie).
    const extra = c.status === 'other' && !c.findings.some((f) => f.severity === 'warning' || f.severity === 'error') ? [{ id: 'canon-other', severity: 'warning', msgKey: 'idxCanonicalised', params: [c.effective] }] : [];
    P.renderFindings(els.idxCanonicalFindings, extra.concat(c.findings));
  }

  function renderPermission() {
    const list = state.pendingOrigins;
    P.show(els.idxPermissionCard, list.length > 0);
    if (!list.length) return;
    els.idxPermissionText.textContent = t('permNeeded', list.map((o) => IonSEO.Permissions.hostnameFromOrigin(o)).join(', '));
  }

  // ---------- robots.txt ----------
  /*
   * v1.6.0 (U-12 w pełni, D-198): JEDNA tabela botów — w karcie robots.txt,
   * pogrupowana na wyszukiwarki i trzy decyzje właściciela strony wobec AI:
   * wyszukiwanie AI / pobranie na żądanie użytkownika / trenowanie (+ tokeny
   * kontrolne). W grupie wiersze tylko dla wyszukiwarek i wyjątków (blokada,
   * pasująca reguła, własna grupa); reszta jednym zdaniem z listą nazw.
   * Karta GEO pokazuje tylko podsumowanie decyzji i odsyła tutaj.
   */
  P.BOT_SECTIONS = [
    { id: 'search', key: 'botSecSearch', cats: ['search'] },
    { id: 'ai-search', key: 'botSecAiSearch', cats: ['ai-search'] },
    { id: 'ai-user', key: 'botSecAiUser', cats: ['ai-user'] },
    { id: 'ai-training', key: 'botSecAiTraining', cats: ['ai-training', 'ai-control'] },
  ];
  function botLink(bot) {
    if (!bot.doc) return P.el('span', null, bot.name);
    const a = P.el('a', null, bot.name);
    a.href = bot.doc;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    P.tip(a, 'tipBotDocs', bot.doc);
    return a;
  }
  function botNotes(bot) {
    return [bot.verified === false ? t('botsUnverified') : '', bot.ignoresRobots ? t('botsIgnoresRobots') : ''].filter(Boolean).join(' · ');
  }

  function renderRobots(a) {
    const box = els.idxRobots;
    box.textContent = '';
    const http = P.httpFor(a.scan);
    P.show(els.idxRobotsTester, !!(http && http.robots));
    if (!http) {
      box.appendChild(P.el('p', 'ion-muted', t('robotsNeedHttp')));
      els.idxRobotsRaw.textContent = '';
      P.show(els.idxRobotsRawWrap, false);
      return;
    }
    const r = http.robots;
    const status = r.status ? ` · HTTP ${r.status}` : '';
    box.appendChild(P.el('p', null, `${t(ROBOTS_STATE_KEYS[r.state])}${status}${r.truncated ? ` · ${t('robotsTruncated')}` : ''}`));
    const matrix = IonSEO.Bots.robotsMatrix(r, a.scan.url);
    const own = (m) => IonSEO.Bots.hasOwnGroup(r, m.bot);
    // Wyjątek = wyszukiwarka indeksująca, blokada albo własna grupa bota; reguła z grupy „*” wspólna dla wszystkich — jednym zdaniem.
    const exception = (m) => m.bot.indexing || m.allowed === false || own(m);
    for (const sec of P.BOT_SECTIONS) {
      const list = matrix.filter((m) => sec.cats.includes(m.bot.category));
      if (!list.length) continue;
      const allowedN = list.filter((m) => m.allowed !== false).length;
      const head = P.el('div', 'ion-bot-sec');
      head.dataset.sec = sec.id;
      head.append(document.createTextNode(`${t(sec.key)} `), P.el('span', 'ion-muted', t('botSecCount', allowedN, list.length)));
      box.appendChild(head);
      const shown = list.filter(exception);
      if (shown.length) {
        box.appendChild(P.listTable([
          { labelKey: 'colBot', role: 'primary' },
          { labelKey: 'colResult', role: 'badge' },
          { labelKey: 'colRule', role: 'secondary', listOnly: true },
          { labelKey: 'colVendor' },
          { labelKey: 'colCategory' },
          { labelKey: 'colRule' },
        ], shown.map((m) => {
          const rule = ruleText(m);
          const notes = botNotes(m.bot);
          return {
            cls: m.allowed === false ? 'ion-row-warn' : null,
            cells: [botLink(m.bot), robotsResultText(m), [m.bot.vendor, rule, own(m) ? t('botsOwnGroup') : '', notes].filter(Boolean).join(' · '), m.bot.vendor, t(CATEGORY_KEYS[m.bot.category]), [rule, own(m) ? t('botsOwnGroup') : '', notes].filter(Boolean).join(' · ')],
          };
        })));
      }
      const rest = list.filter((m) => !exception(m));
      if (rest.length) {
        const groups = new Map();
        for (const m of rest) {
          const k = `${robotsResultText(m)} — ${ruleText(m)}`;
          if (!groups.has(k)) groups.set(k, []);
          groups.get(k).push(m.bot.name);
        }
        for (const [k, names] of groups) {
          const d = P.el('details', 'ion-robots-rest');
          d.appendChild(P.el('summary', null, t('robotsRestBots', names.length, k)));
          d.appendChild(P.el('p', null, names.join(', ')));
          box.appendChild(d);
        }
      }
    }
    if (r.parsed) {
      if (r.parsed.sitemaps.length) box.appendChild(P.el('p', 'ion-muted ion-wrap-anywhere', t('robotsSitemaps', r.parsed.sitemaps.map((s) => s.url).join(' · '))));
      for (const w of r.parsed.warnings.slice(0, 20)) box.appendChild(P.el('p', 'ion-muted ion-wrap-anywhere', `⚠️ ${t(WARN_KEYS[w.code], w.line)}: ${w.text}`));
    }
    els.idxRobotsRaw.textContent = r.text || '';
    P.show(els.idxRobotsRawWrap, !!r.text);
    renderRobotsTest();
  }

  function renderRobotsTest() {
    const http = state.scan && P.httpFor(state.scan);
    if (!http || !http.robots) return;
    const bot = IonSEO.Bots.byId(els.robotsTestBot.value) || IonSEO.Bots.BOTS[0];
    let url;
    try {
      url = new URL(els.robotsTestPath.value.trim() || '/', http.url).href;
    } catch {
      els.robotsTestResult.textContent = t('robotsTestBadUrl');
      return;
    }
    const r = IonSEO.RobotsTxt.evaluate(http.robots, url, bot.tokens);
    els.robotsTestResult.textContent = `${bot.name} → ${url}: ${robotsResultText(r)}${ruleText(r) ? ` · ${ruleText(r)}` : ''}`;
  }

  // ---------- sitemap ----------
  function setSitemapStatus(text) {
    els.idxSitemapStatus.textContent = text || '';
  }

  P.checkSitemaps = async function checkSitemaps() {
    if (!state.analysis || state.sitemapRunning) return null;
    if (!P.httpFor(state.scan)) await P.runHttpCheck();
    const http = state.scan && P.httpFor(state.scan);
    if (!http) return null;
    state.sitemapRunning = true;
    try {
      const S = IonSEO.Sitemap;
      const queue = S.candidates(new URL(http.url).origin, http.robots);
      const seen = new Set();
      const files = [];
      let found = null;
      let total = 0;
      while (queue.length && files.length < S.MAX_FILES) {
        const item = queue.shift();
        if (seen.has(item.url)) continue;
        seen.add(item.url);
        setSitemapStatus(t('sitemapFetching', files.length + 1, item.url));
        const res = await P.fetchUrl(item.url, 'sitemap');
        const file = { url: item.url, source: item.source, status: res && res.ok ? res.status : null, error: res && !res.ok ? res.error : null, kind: null, count: 0, truncated: false, gzip: !!(res && res.gzip) };
        if (res && res.error === 'needs-permission') P.addPendingOrigin(res.origin);
        if (res && res.ok && res.status === 200) {
          const parsed = S.parse(res.text, undefined, { alternatesFor: http.url });
          Object.assign(file, { kind: parsed.kind, count: parsed.entries.length, truncated: parsed.truncated || !!res.truncated, error: parsed.error });
          if (parsed.kind === 'index') for (const e of parsed.entries) queue.push({ url: e.loc, source: 'index' });
          else if (parsed.kind === 'urlset' || parsed.kind === 'text') {
            total += parsed.entries.length;
            const f = S.find(parsed.entries, http.url);
            if (f.match && (!found || (found.match !== 'exact' && f.match === 'exact'))) found = Object.assign(f, { file: item.url });
          }
        }
        files.push(file);
      }
      if (!state.tab || !state.scan || !P.httpFor(state.scan)) return null;
      state.sitemap = { url: http.url, files, found, total, skipped: queue.filter((q) => !seen.has(q.url)).length, at: Date.now() };
      setSitemapStatus(t('sitemapDone', files.length, total));
      renderSitemap();
      renderPermission();
      // v1.6.0 (F-09 c): wersje językowe z mapy witryny trafiają do karty Hreflang (przeliczenie analizy).
      if (found && found.entry && found.entry.alternates) P.rebuildAnalysis();
      return state.sitemap;
    } finally {
      state.sitemapRunning = false;
    }
  };

  // v1.6.0: wynik „Sprawdź sitemapę” dla bieżącego adresu (hreflang z mapy witryny w analizie).
  P.sitemapFor = function sitemapFor(scan) {
    const s = state.sitemap;
    const http = scan && P.httpFor(scan);
    return s && http && s.url === http.url ? s : null;
  };

  const KIND_KEYS = { urlset: 'sitemapKindUrlset', index: 'sitemapKindIndex', text: 'sitemapKindText', invalid: 'sitemapKindInvalid', empty: 'sitemapKindEmpty' };

  function renderSitemap() {
    const box = els.idxSitemap;
    box.textContent = '';
    const s = state.sitemap;
    if (!s || !state.scan || s.url !== (P.httpFor(state.scan) || {}).url) return;
    const f = s.found;
    box.appendChild(P.el('p', `ion-finding ${f && f.match === 'exact' ? 'info' : 'warning'}`, f ? (f.match === 'exact' ? t('sitemapFound', f.file, f.entry.lastmod || '—') : t('sitemapVariant', f.entry.loc, f.file)) : t('sitemapNotFound', s.total)));
    if (f && f.entry && f.entry.alternates) box.appendChild(P.el('p', 'ion-muted', t('sitemapHreflang', f.entry.alternates.length)));
    const statusText = (x) => (x.error === 'needs-permission' ? t('sitemapNeedsPermission') : x.error && !x.status ? x.error : x.status ? `HTTP ${x.status}` : '—');
    box.appendChild(
      table(['colUrl', 'colSource', 'colStatus', 'colKind', 'colCount'], s.files.map((x) => ({ cls: x.status === 200 && x.kind !== 'invalid' ? null : 'ion-row-warn', cells: [x.url, t({ robots: 'sitemapSrcRobots', default: 'sitemapSrcDefault', index: 'sitemapSrcIndex' }[x.source]), statusText(x), x.kind ? t(KIND_KEYS[x.kind]) + (x.gzip ? ' (gzip)' : '') + (x.truncated ? ` · ${t('httpTruncated')}` : '') : '', x.count] })))
    );
    if (s.skipped) box.appendChild(P.el('p', 'ion-muted', t('sitemapSkipped', s.skipped, IonSEO.Sitemap.MAX_FILES)));
  }

  // ---------- GEO / AEO ----------
  /*
   * v1.6.0 (F-06 pkt 1–5, U-12, D-198…D-201): karta „Gotowość na boty AI”:
   *  - trzy decyzje właściciela strony (wyszukiwanie AI / pobranie na żądanie /
   *    trenowanie) jednym zdaniem i liczbami — tabela botów jest jedna, w karcie robots.txt;
   *  - sygnały cytowalności i ekstrahowalności z DOM (shared/seo/aeo.js) — wskazówki
   *    ze źródłem, bez wyniku liczbowego i bez wpływu na audyt (działają bez „Sprawdź HTTP”);
   *  - „Co widzi bot bez JS” i „Pobierz jak GPTBot” jednym kliknięciem (SSR vs CSR,
   *    wariant „jak bot”; GPTBot — opcjonalne declarativeNetRequest, jak w SSR vs CSR);
   *  - /llms.txt wyłącznie informacyjnie (nie jest regułą audytu).
   */
  const AEO_ICONS = { ok: '✓', hint: '💡', info: 'ℹ' };
  const AEO_LEVEL_KEYS = { ok: 'aeoLevelOk', hint: 'aeoLevelHint', info: 'aeoLevelInfo' };

  function renderGeoSignals(a) {
    const box = els.idxGeoSignals;
    if (!box) return;
    box.textContent = '';
    box.appendChild(P.el('div', 'ion-subtitle', t('aeoTitle')));
    box.appendChild(P.el('p', 'ion-muted', t('aeoIntro')));
    const items = IonSEO.Aeo.signals({ scan: a.scan, schema: a.schema, indexing: a.indexing });
    const ul = P.el('ul', 'ion-aeo-list');
    for (const it of items) {
      const li = P.el('li', it.level);
      li.dataset.aeo = it.id;
      li.appendChild(P.statusIcon(AEO_ICONS[it.level], t(AEO_LEVEL_KEYS[it.level]), 'ion-aeo-icon'));
      li.appendChild(P.el('span', null, t(it.msgKey, ...it.params)));
      li.appendChild(P.el('span', 'ion-aeo-src', it.source === 'google' ? t('aeoSrcGoogle', IonSEO.Aeo.SOURCES_DATE) : t('aeoSrcHeuristic')));
      ul.appendChild(li);
    }
    box.appendChild(ul);
    const doc = P.el('p', 'ion-muted');
    const link = P.el('a', null, t('aeoGoogleDoc'));
    link.href = IonSEO.Aeo.GOOGLE_AI_DOC;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    doc.append(document.createTextNode(`${t('aeoNoScore')} `), link);
    box.appendChild(doc);
  }

  // Wynik ostatniego pobrania „jak bot” (SSR vs CSR) pod przyciskami karty GEO.
  function renderGeoBot() {
    const box = els.geoBotResult;
    if (!box) return;
    box.textContent = '';
    const s = P.ssrFor();
    if (!s || s.variant !== 'bot') return;
    const rep = s.report;
    const label = s.ua && s.ua !== 'browser' ? P.botUa.label(s.ua) : t('geoBotNoJsLabel');
    const status = s.entry && s.entry.info && typeof s.entry.info.status === 'number' ? s.entry.info.status : '—';
    const p = P.el('p', `ion-finding ${rep.risk === 'high' ? 'warning' : 'info'}`, t('geoBotResult', label, status, rep.words.noJs, rep.words.total, rep.words.pct === null ? '—' : Math.round(rep.words.pct), rep.h1.raw.length ? t('yes') : t('no'), t(`botRisk${rep.risk[0].toUpperCase()}${rep.risk.slice(1)}`)));
    box.appendChild(p);
    if (P.ssrUnreliable()) box.appendChild(P.el('p', 'ion-finding warning', t('sumSsrUnreliable')));
  }

  function renderGeo(a) {
    const box = els.idxGeo;
    box.textContent = '';
    renderGeoSignals(a);
    renderGeoBot();
    const http = P.httpFor(a.scan);
    if (!http) {
      box.appendChild(P.el('p', 'ion-muted', t('geoNeedHttp')));
      return;
    }
    const ssr = P.ssrReliable();
    const g = IonSEO.Bots.aiReadiness({ robots: http.robots, url: a.scan.url, llms: http.llms, raw: http.raw, scan: a.scan, ssr: ssr ? ssr.result.summary : null });
    // v1.4.1 (F-06 pkt 1): jedno zdanie nad szczegółami — trzy decyzje właściciela strony.
    const cat = (c) => g.bots.filter((b) => b.bot.category === c);
    const allowed = (list) => list.filter((b) => b.allowed !== false).length;
    const search = cat('ai-search');
    const user = cat('ai-user');
    const train = cat('ai-training').concat(cat('ai-control'));
    box.appendChild(P.el('p', 'ion-geo-summary', t('geoSummary', allowed(search), search.length, allowed(user), user.length, train.length - allowed(train), train.length, g.noJs && g.noJs.wordsPct !== null ? `${g.noJs.wordsPct}%` : '—')));
    // v1.6.0 (F-06 pkt 1, U-12): trzy decyzje z opisem i nazwami zablokowanych botów.
    const ul = P.el('ul', 'ion-geo-decisions');
    for (const [key, hint, list] of [['geoDecSearch', 'geoDecSearchHint', search], ['geoDecUser', 'geoDecUserHint', user], ['geoDecTrain', 'geoDecTrainHint', train]]) {
      const blocked = list.filter((b) => b.allowed === false).map((b) => b.bot.name);
      const li = P.el('li');
      li.appendChild(P.el('strong', null, t(key)));
      if (blocked.length) li.appendChild(document.createTextNode(` — ${t('geoDecBlocked', blocked.join(', '))}`));
      li.appendChild(P.el('span', 'ion-muted', t(hint)));
      ul.appendChild(li);
    }
    box.appendChild(ul);
    const jump = P.el('button', 'ion-btn secondary ion-btn-small', t('geoBotsTable'));
    jump.type = 'button';
    P.tip(jump, 'tipGeoBotsTable');
    jump.addEventListener('click', () => {
      const card = els.idxRobots.closest('.ion-card');
      if (card && card.classList.contains('ion-collapsed') && P.toggleCard) P.toggleCard(card, false);
      if (els.idxRobots.scrollIntoView) els.idxRobots.scrollIntoView({ block: 'start' });
    });
    box.appendChild(jump);
    if (IonSEO.Bots.isStale()) box.appendChild(P.el('p', 'ion-finding warning', t('botsListStale', IonSEO.Bots.STALE_MONTHS)));
    box.appendChild(P.el('p', 'ion-muted', t('botsListDate', IonSEO.Bots.UPDATED)));
    const l = g.llms;
    const llmsText = !l ? '—' : l.state === 'ok' ? t('llmsOk', l.title || '—', l.links) : l.state === 'html' ? t('llmsHtml') : l.state === 'missing' ? t('llmsMissing', l.status) : t('llmsError');
    const dl = P.el('dl', 'ion-dl');
    dl.append(P.el('dt', null, '/llms.txt'), P.el('dd', null, llmsText));
    if (g.noJs) {
      dl.append(P.el('dt', null, t('geoWordsNoJs')), P.el('dd', null, t('geoPct', g.noJs.rawWords, g.noJs.words, g.noJs.wordsPct === null ? '—' : g.noJs.wordsPct)));
      dl.append(P.el('dt', null, t('geoLinksNoJs')), P.el('dd', null, t('geoPct', g.noJs.rawLinks, g.noJs.links, g.noJs.linksPct === null ? '—' : g.noJs.linksPct)));
    }
    box.appendChild(dl);
    box.appendChild(P.el('p', 'ion-muted', t('llmsInfoOnly', IonSEO.Aeo.SOURCES_DATE)));
    box.appendChild(P.el('p', 'ion-muted', t(g.noJs && g.noJs.exact ? 'geoNoJsExact' : 'geoNoJsHint')));
  }

  // „Co widzi bot bez JS” / „Pobierz jak GPTBot” — ten sam przepływ co SSR vs CSR „jak bot”.
  async function geoBot(ua) {
    const st = els.geoBotStatus;
    const op = P.longOp(st, { name: 'geo-bot' });
    st.textContent = t('geoBotRunning', ua === 'browser' ? t('geoBotNoJsLabel') : P.botUa.label(ua));
    try {
      const res = await P.runSsr({ variant: 'bot', ua, force: true, op });
      if (op.cancelled) return null;
      st.textContent = res ? t('geoBotDone') : (els.ssrStatus && els.ssrStatus.textContent) || t('geoBotFailed');
      if (state.analysis) renderGeo(state.analysis);
      return res;
    } finally {
      op.done();
    }
  }

  P.views.indexing = {
    render(a) {
      P.show(els.indexingPlaceholder, false);
      P.show(els.indexingResults, true);
      renderVerdicts(a);
      renderDirectives(a);
      renderCanonical(a);
      renderPermission();
      renderRobots(a);
      renderSitemap();
      renderGeo(a);
      P.renderFindings(els.idxUrl, a.url.findings);
      P.renderHreflang(a); // v0.5.0: F-IDX-02 (popup/modules/hreflang.js)
    },
    clear() {
      P.show(els.indexingPlaceholder, true);
      P.show(els.indexingResults, false);
      setSitemapStatus('');
    },
  };

  P.bindIndexingEvents = function bindIndexingEvents() {
    P.bindBusy(els.btnIdxCheck, () => P.runHttpCheck());
    P.bindBusy(els.btnSitemapCheck, () => P.checkSitemaps());
    // v1.6.0 (F-06 pkt 4): „jak bot” z karty GEO. GPTBot: prośba o declarativeNetRequest w geście
    // (bez await przed request; przy przyznanym uprawnieniu Chrome nie pokazuje okna).
    Object.assign(els, { idxGeoSignals: P.qs('#idx-geo-signals'), btnGeoNoJs: P.qs('#btn-geo-nojs'), btnGeoGptbot: P.qs('#btn-geo-gptbot'), geoBotStatus: P.qs('#geo-bot-status'), geoBotResult: P.qs('#geo-bot-result') });
    if (els.btnGeoNoJs) P.bindBusy(els.btnGeoNoJs, () => geoBot('browser'));
    if (els.btnGeoGptbot) {
      els.btnGeoGptbot.addEventListener('click', () => {
        if (els.btnGeoGptbot.getAttribute('aria-busy') === 'true') return;
        P.botUa.request().then((ok) => {
          if (!ok) {
            els.geoBotStatus.textContent = t('permDenied', P.botUa.PERM);
            return null;
          }
          els.btnGeoGptbot.setAttribute('aria-busy', 'true');
          els.btnGeoGptbot.disabled = true;
          return geoBot('gptbot').finally(() => {
            els.btnGeoGptbot.removeAttribute('aria-busy');
            els.btnGeoGptbot.disabled = false;
          });
        });
      });
    }
    for (const b of IonSEO.Bots.BOTS) {
      const opt = P.el('option', null, b.name);
      opt.value = b.id;
      els.robotsTestBot.appendChild(opt);
    }
    els.btnRobotsTest.addEventListener('click', renderRobotsTest);
    els.robotsTestPath.addEventListener('keydown', (e) => e.key === 'Enter' && renderRobotsTest());
    // Zgoda w geście: Permissions.request pada synchronicznie w obsłudze kliknięcia.
    els.btnIdxAllow.addEventListener('click', () => {
      P.requestPendingOrigins().then(async (granted) => {
        renderPermission();
        if (!granted) {
          els.idxStatus.textContent = t('bannerAllowDenied');
          return;
        }
        const http = state.scan && P.httpFor(state.scan);
        if (http) {
          http.canonicalTarget = await P.checkCanonicalTarget(http, state.scan, false);
          P.rebuildAnalysis();
        }
        if (state.sitemap) await P.checkSitemaps();
      });
    });
  };
})();
