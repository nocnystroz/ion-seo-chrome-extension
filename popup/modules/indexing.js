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
  const ROBOTS_STATE_KEYS = { ok: 'robotsStateOk', unavailable: 'robotsStateUnavailable', unreachable: 'robotsStateUnreachable', 'not-fetched': 'robotsStateNotFetched' };
  const CATEGORY_KEYS = { search: 'botCatSearch', 'ai-search': 'botCatAiSearch', 'ai-user': 'botCatAiUser', 'ai-training': 'botCatAiTraining', 'ai-control': 'botCatAiControl' };
  const WARN_KEYS = { unparsable: 'robotsWarnUnparsable', 'unknown-key': 'robotsWarnUnknownKey', 'key-typo': 'robotsWarnTypo', 'rule-outside-group': 'robotsWarnOutside', 'rule-no-slash': 'robotsWarnNoSlash' };

  P.verdictLabel = function verdictLabel(botResult, partial) {
    const [key] = VERDICT[botResult.verdict];
    return t(key) + (partial ? ` (${t('verdictPartial')})` : '');
  };

  function table(headKeys, rows) {
    const tbl = P.el('table', 'ion-table');
    const tr = P.el('tr');
    for (const k of headKeys) tr.appendChild(P.el('th', null, t(k)));
    tbl.appendChild(tr);
    for (const r of rows) {
      const row = P.el('tr', r.cls || null);
      for (const v of r.cells) row.appendChild(P.el('td', null, v === null || v === undefined ? '' : v));
      tbl.appendChild(row);
    }
    const wrap = P.el('div', 'ion-table-wrap');
    wrap.appendChild(tbl);
    return wrap;
  }

  function robotsResultText(r) {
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
    P.renderFindings(els.idxCanonicalFindings, c.findings);
  }

  function renderPermission() {
    const list = state.pendingOrigins;
    P.show(els.idxPermissionCard, list.length > 0);
    if (!list.length) return;
    els.idxPermissionText.textContent = t('permNeeded', list.map((o) => IonSEO.Permissions.hostnameFromOrigin(o)).join(', '));
  }

  // ---------- robots.txt ----------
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
    box.appendChild(table(['colBot', 'colCategory', 'colResult', 'colRule'], matrix.map((m) => ({ cls: m.allowed === false ? 'ion-row-warn' : null, cells: [m.bot.name, t(CATEGORY_KEYS[m.bot.category]), robotsResultText(m), ruleText(m)] }))));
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
          const parsed = S.parse(res.text);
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
      return state.sitemap;
    } finally {
      state.sitemapRunning = false;
    }
  };

  const KIND_KEYS = { urlset: 'sitemapKindUrlset', index: 'sitemapKindIndex', text: 'sitemapKindText', invalid: 'sitemapKindInvalid', empty: 'sitemapKindEmpty' };

  function renderSitemap() {
    const box = els.idxSitemap;
    box.textContent = '';
    const s = state.sitemap;
    if (!s || !state.scan || s.url !== (P.httpFor(state.scan) || {}).url) return;
    const f = s.found;
    box.appendChild(P.el('p', `ion-finding ${f && f.match === 'exact' ? 'info' : 'warning'}`, f ? (f.match === 'exact' ? t('sitemapFound', f.file, f.entry.lastmod || '—') : t('sitemapVariant', f.entry.loc, f.file)) : t('sitemapNotFound', s.total)));
    const statusText = (x) => (x.error === 'needs-permission' ? t('sitemapNeedsPermission') : x.error && !x.status ? x.error : x.status ? `HTTP ${x.status}` : '—');
    box.appendChild(
      table(['colUrl', 'colSource', 'colStatus', 'colKind', 'colCount'], s.files.map((x) => ({ cls: x.status === 200 && x.kind !== 'invalid' ? null : 'ion-row-warn', cells: [x.url, t({ robots: 'sitemapSrcRobots', default: 'sitemapSrcDefault', index: 'sitemapSrcIndex' }[x.source]), statusText(x), x.kind ? t(KIND_KEYS[x.kind]) + (x.gzip ? ' (gzip)' : '') + (x.truncated ? ` · ${t('httpTruncated')}` : '') : '', x.count] })))
    );
    if (s.skipped) box.appendChild(P.el('p', 'ion-muted', t('sitemapSkipped', s.skipped, IonSEO.Sitemap.MAX_FILES)));
  }

  // ---------- GEO ----------
  function renderGeo(a) {
    const box = els.idxGeo;
    box.textContent = '';
    const http = P.httpFor(a.scan);
    if (!http) {
      box.appendChild(P.el('p', 'ion-muted', t('robotsNeedHttp')));
      return;
    }
    const ssr = P.ssrReliable();
    const g = IonSEO.Bots.aiReadiness({ robots: http.robots, url: a.scan.url, llms: http.llms, raw: http.raw, scan: a.scan, ssr: ssr ? ssr.result.summary : null });
    box.appendChild(table(['colBot', 'colVendor', 'colCategory', 'colOwnGroup', 'colResult'], g.bots.map((b) => ({ cls: b.allowed === false ? 'ion-row-warn' : null, cells: [b.bot.name, b.bot.vendor, t(CATEGORY_KEYS[b.bot.category]), b.ownGroup ? t('yes') : t('no'), robotsResultText(b)] }))));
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
    box.appendChild(P.el('p', 'ion-muted', t(g.noJs && g.noJs.exact ? 'geoNoJsExact' : 'geoNoJsHint')));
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
