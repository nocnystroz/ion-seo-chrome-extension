/*
 * Ion SEO — zakładka „Audyt” (v0.5.0): audyt on-page z ~50 regułami i
 * wynikiem 0–100 (F-OVR-05, shared/seo/audit.js), profile i reguły
 * użytkownika (F-CFG-02), dostępność (F-A11Y-01) oraz migawki strony w
 * czasie z porównaniem (F-EXP-05, shared/history.js + shared/diff.js).
 *
 * Audyt nie wysyła żądań: korzysta z tego, co już jest (analiza DOM, a jeśli
 * użytkownik kliknął — HTTP i robots.txt, SSR vs CSR, statusy linków,
 * pomiar wydajności). Brak danych = reguła „brak danych” z podpowiedzią,
 * bez wpływu na wynik (D-69). Fakty dostępności i reguły użytkownika to
 * lokalny odczyt DOM po każdym skanie (P.scanHooks).
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state, MSG } = P;

  P.GROUP_VIEWS.audit = 'audit';
  const STATUS_ICON = { pass: '✅', warn: '⚠️', fail: '⛔', na: '➖' };
  const STATUS_LABEL = { pass: 'auditPass', warn: 'auditWarn', fail: 'auditFail', na: 'auditNa' };
  const statusIcon = (st) => P.statusIcon(STATUS_ICON[st], t(STATUS_LABEL[st]), 'ion-audit-icon');
  const STATUS_KEYS = { pass: 'auditPass', warn: 'auditWarn', fail: 'auditFail', na: 'auditNa' };
  const CAT_KEYS = { meta: 'acMeta', indexing: 'acIndexing', content: 'acContent', links: 'acLinks', images: 'acImages', schema: 'acSchema', social: 'acSocial', render: 'acRender', perf: 'acPerf', resources: 'acResources', cache: 'acCache', privacy: 'acPrivacy', a11y: 'acA11y', profile: 'acProfile', custom: 'acCustom' };
  const PROFILE_KEYS = { general: 'profileGeneral', ecommerce: 'profileEcommerce', blog: 'profileBlog', local: 'profileLocal' };
  // Gdzie kliknąć po brakujące dane (reguły „na”).
  const NA_VIEWS = { adNeedHttp: 'http', adNeedSsr: 'render', adNeedPerf: 'perf', adNeedInteraction: 'perf', adNeedLinkStatus: 'links', adNeedResources: 'resources', adNeedCache: 'cache', adNeedCacheHeaders: 'cache', adNeedCookies: 'cookies', adNeedCookiesApi: 'cookies' };
  P.AUDIT_STATUS_KEYS = STATUS_KEYS;
  P.AUDIT_CAT_KEYS = CAT_KEYS;
  P.AUDIT_PROFILE_KEYS = PROFILE_KEYS;

  // ---------- reguły użytkownika (storage.local, ionseo_rules) ----------
  P.reloadCustomRules = async function reloadCustomRules() {
    const raw = await P.Storage.get(P.Storage.KEYS.RULES, []);
    state.customRules = IonSEO.CustomRules.validate(Array.isArray(raw) ? raw : [], document).rules;
    return state.customRules;
  };

  // Po każdym skanie: fakty dostępności i reguły użytkownika (tylko odczyt DOM).
  P.scanHooks.push(async () => {
    const res = await P.sendToTab({ type: MSG.A11Y_SCAN }, 0);
    state.a11yFacts = res && res.ok ? res : null;
  });
  P.scanHooks.push(async () => {
    const rules = IonSEO.CustomRules.forProfile(state.customRules || [], profile());
    state.customResults = rules.length ? await P.sendToTab({ type: MSG.AUDIT_CUSTOM, rules }, 0) : null;
  });

  function profile() {
    return (state.settings || P.Storage.DEFAULT_SETTINGS).auditProfile;
  }

  P.auditContext = function auditContext(a) {
    const perf = P.perfFor && P.perfFor();
    const ls = P.linkStatusFor && P.linkStatusFor();
    return {
      a,
      http: P.httpFor(a.scan),
      ssr: P.ssrReliable ? P.ssrReliable() : null,
      perf: perf ? Object.assign({ lcpId: perf.result.lcpId }, perf.analysis) : null,
      links: ls && ls.summary ? ls.summary : null,
      th: P.thresholds(),
      profile: profile(),
      resources: P.resFor && P.resFor() ? P.resFor().analysis : null,
      cache: P.cacheFor && P.cacheFor() ? P.cacheFor().analysis : null,
      cookies: P.cookiesFor && P.cookiesFor() ? P.cookiesFor().analysis : null,
    };
  };

  // v1.4.1 (F-02, D-154): zakres danych tej analizy — które źródła miały dane.
  // Zapisywany w migawce, żeby „przed / po” nie porównywało różnych zakresów.
  P.dataScope = function dataScope(a) {
    const c = P.auditContext(a || state.analysis);
    const out = ['dom'];
    if (c.http && c.http.doc) out.push('http');
    if (c.http && c.http.robots && c.http.robots.state !== 'not-fetched' && c.http.robots.state !== 'unknown') out.push('robots');
    if (c.ssr) out.push('ssr');
    if (c.perf) out.push('perf');
    if (c.links) out.push('linkStatus');
    if (c.resources) out.push('resources');
    if (c.cache) out.push('cache');
    if (c.cookies) out.push('cookies');
    return out;
  };

  // Audyt zawsze z bieżącego stanu (tani — liczony przy każdym renderze).
  P.auditFor = function auditFor() {
    const a = state.analysis;
    if (!a) return null;
    const custom = state.customRules && state.customRules.length ? { rules: state.customRules, results: (state.customResults && state.customResults.results) || [] } : null;
    return IonSEO.Audit.run(P.auditContext(a), custom);
  };

  // v1.5.0 (U-10, D-172): przy błędzie / ostrzeżeniu nazwa reguły jako problem
  // („5 obrazów bez alt”, nie „Obrazy mają atrybut alt” z czerwoną ikoną).
  P.auditRuleName = (r) => (r.custom ? r.title : t(r.titleKey, ...(r.titleParams || [])));
  P.auditRuleTitle = (r) => {
    if (r.custom || (r.status !== 'fail' && r.status !== 'warn')) return P.auditRuleName(r);
    const k = IonSEO.AuditRules.adviceKeys(r.titleKey);
    return k && IonSEO.STR.pl[k.problem] ? t(k.problem, ...(r.titleParams || [])) : P.auditRuleName(r);
  };
  P.auditRuleAdvice = (r) => {
    // WU-01: canonical wskazujący inny adres ma własne „dlaczego” i „co zrobić” (zamiast ogólnego opisu spójności).
    if (r.id === 'canonical-valid' && r.detail && r.detail[0] === 'adCanonicalOther') return { why: t('awCanonicalOther'), fix: t('afCanonicalOther') };
    const k = !r.custom && IonSEO.AuditRules.adviceKeys(r.titleKey);
    return k && IonSEO.STR.pl[k.why] ? { why: t(k.why), fix: t(k.fix) } : { why: '', fix: '' };
  };
  P.auditRuleDetail = (r) => (r.detail ? t(r.detail[0], ...r.detail.slice(1)) : '');

  /*
   * v1.8.0 (czytelność, D-272): werdykt słowem + ikoną obok koloru paska (kolor nigdy sam) i jedna czynność do zrobienia.
   * Progi jak pasek: ≥ 80 dobrze, ≥ 50 do poprawy, niżej słabo; bez wyniku — brak werdyktu.
   */
  const VERDICT = { ok: ['✅', 'auditVerdictOk'], warn: ['⚠️', 'auditVerdictWarn'], err: ['⛔', 'auditVerdictErr'] };
  P.auditVerdictLevel = (score) => (typeof score !== 'number' ? null : score >= 80 ? 'ok' : score >= 50 ? 'warn' : 'err');
  function verdict(res) {
    const box = P.el('div', 'ion-score-verdict');
    const lvl = P.auditVerdictLevel(res.score);
    if (!lvl) return box;
    box.classList.add(lvl);
    const icon = P.el('span', null, VERDICT[lvl][0]);
    icon.setAttribute('aria-hidden', 'true');
    const act = res.counts.fail > 0 ? 'auditActFail' : res.counts.warn > 0 ? 'auditActWarn' : 'auditActNone';
    box.append(icon, ' ', P.el('strong', 'ion-key', t(VERDICT[lvl][1])), ` — ${t(act)}`);
    return box;
  }

  function renderScore(res) {
    els.auditScore.textContent = '';
    const big = P.el('div', 'ion-score-value', res.score === null ? '—' : String(res.score));
    const bar = P.el('div', 'ion-score-bar');
    const fill = P.el('div', `ion-score-fill ${res.score >= 80 ? 'ok' : res.score >= 50 ? 'warn' : 'err'}`);
    fill.style.width = `${res.score || 0}%`;
    bar.appendChild(fill);
    const meta = P.el('div', 'ion-muted', t('auditCounts', res.counts.pass, res.counts.warn, res.counts.fail, res.counts.na));
    const cov = P.el('div', 'ion-muted ion-audit-coverage', t('auditCoverage', res.coverage.checked, res.coverage.total));
    cov.title = t('auditCoverageHint');
    els.auditScore.append(big, bar, cov, meta, verdict(res));
    els.auditCats.textContent = '';
    for (const c of res.categories) {
      const chip = P.el('span', `ion-chip${c.score === null ? ' zero' : ''}`, `${t(CAT_KEYS[c.cat])}: ${c.score === null ? '—' : c.score}`);
      chip.title = t('auditCounts', c.counts.pass, c.counts.warn, c.counts.fail, c.counts.na);
      els.auditCats.appendChild(chip);
    }
  }

  function renderList(res) {
    const f = els.auditFilter.value;
    // v1.4.1 (U-08, D-156): domyślnie „błędy i ostrzeżenia”; reszta pod przyciskiem.
    const list = res.results.filter((r) => f === 'all' || r.status === f || (f === 'problems' && (r.status === 'fail' || r.status === 'warn')));
    els.auditList.textContent = '';
    const restNote = () => {
      if (f !== 'problems') return;
      const p = P.el('p', 'ion-muted ion-audit-rest', t('auditHiddenRest', res.counts.pass, res.counts.na));
      const btn = P.el('button', 'ion-btn secondary ion-btn-small', t('auditShowAll'));
      P.tip(btn, 'tipShowMore');
      btn.type = 'button';
      btn.addEventListener('click', () => {
        els.auditFilter.value = 'all';
        renderList(res);
      });
      p.append(' ', btn);
      els.auditList.appendChild(p);
    };
    if (!list.length) {
      els.auditList.appendChild(P.el('p', 'ion-muted', t(f === 'problems' ? 'auditNoProblems' : 'tableEmpty')));
      restNote();
      return;
    }
    for (const cat of [...new Set(list.map((r) => r.cat))]) {
      els.auditList.appendChild(P.el('div', 'ion-card-title ion-audit-cat', t(CAT_KEYS[cat])));
      const ul = P.el('ul', 'ion-audit');
      for (const r of list.filter((x) => x.cat === cat)) {
        const li = P.el('li', `ion-audit-row st-${r.status}`);
        li.dataset.rule = r.id;
        li.appendChild(statusIcon(r.status));
        const body = P.el('span', 'ion-audit-body');
        body.appendChild(P.el('span', 'ion-audit-title', P.auditRuleTitle(r)));
        const detail = P.auditRuleDetail(r);
        if (detail) body.appendChild(P.el('span', 'ion-muted ion-block', detail));
        li.appendChild(body);
        // v1.4.1 (4.2): waga tylko w podpowiedzi (bez legendy nie pomagała w decyzji).
        li.dataset.weight = String(r.weight);
        const wTitle = t('auditWeightHint', r.weight);
        li.title = wTitle;
        if (r.ids.length) {
          li.title = `${t('findingShowOnPage')} · ${wTitle}`;
          P.makeClickable(li, async () => {
            const res2 = await P.highlight('audit', r.ids.map((id) => ({ id, label: P.auditRuleTitle(r).slice(0, 40), kind: r.status === 'fail' ? 'error' : r.status === 'warn' ? 'warning' : 'info' })));
            els.auditStatus.textContent = res2 && res2.ok ? t('highlightShown', res2.shown) : t('highlightFailed');
            if (res2 && res2.ok) await P.scrollToElement(r.ids[0]);
          });
        } else if (r.status === 'na' && r.detail && NA_VIEWS[r.detail[0]]) {
          li.title = `${t('gotoModule')} · ${wTitle}`;
          P.makeClickable(li, () => P.switchView(NA_VIEWS[r.detail[0]]));
        }
        ul.appendChild(li);
      }
      els.auditList.appendChild(ul);
    }
    restNote();
  }

  function renderA11y(a) {
    const box = els.a11yList;
    box.textContent = '';
    if (!a.a11y.available) {
      box.appendChild(P.el('p', 'ion-muted', t('a11yUnavailable')));
      return;
    }
    const ul = P.el('ul', 'ion-audit');
    for (const c of a.a11y.checks) {
      const li = P.el('li', `ion-audit-row st-${c.status}`);
      li.appendChild(statusIcon(c.status));
      li.appendChild(P.el('span', 'ion-audit-body', t(c.msgKey, ...c.params)));
      if (c.ids.length) {
        P.tip(li, 'tipRowScroll');
        P.makeClickable(li, async () => {
          await P.highlight('audit', c.ids.map((id) => ({ id, label: 'A11Y', kind: 'a11y' })));
          await P.scrollToElement(c.ids[0]);
        });
      }
      ul.appendChild(li);
    }
    box.appendChild(ul);
  }

  function render() {
    const res = P.auditFor();
    if (!res) return;
    state.audit = res;
    renderScore(res);
    renderList(res);
    renderA11y(state.analysis);
    els.auditProfile.value = res.profile;
    els.auditVersion.textContent = t('auditVersion', IonSEO.AuditRules.VERSION, (state.customRules || []).length);
  }

  P.auditRows = function auditRows() {
    const res = P.auditFor();
    return res ? res.results.map((r) => ({ category: t(CAT_KEYS[r.cat]), rule: P.auditRuleTitle(r), status: t(STATUS_KEYS[r.status]), detail: P.auditRuleDetail(r), weight: r.weight, elements: r.ids.length })) : [];
  };
  P.auditJson = function auditJson() {
    const res = P.auditFor();
    return res ? { score: res.score, profile: res.profile, version: res.version, categories: res.categories, results: res.results.map((r) => ({ id: r.id, cat: r.cat, weight: r.weight, status: r.status, title: P.auditRuleTitle(r), detail: P.auditRuleDetail(r), elementIds: r.ids })) } : null;
  };

  // Wynik audytu w Przeglądzie (sumAudit).
  P.auditSummaryText = function auditSummaryText() {
    const res = state.analysis ? P.auditFor() : null;
    return res ? `${t('sumAuditValue', res.score === null ? '—' : res.score, t(PROFILE_KEYS[res.profile]), res.counts.fail, res.counts.warn)} · ${t('auditCoverage', res.coverage.checked, res.coverage.total)}` : '—';
  };

  // ---------- migawki (F-EXP-05) ----------
  const SCOPE_KEYS = { dom: 'scopeDom', http: 'scopeHttp', robots: 'scopeRobots', ssr: 'scopeSsr', perf: 'scopePerf', linkStatus: 'scopeLinkStatus', resources: 'scopeResources', cache: 'scopeCache', cookies: 'scopeCookies' };
  const SNAP_KEYS = { auditCoverage: 'snapAuditCoverage', scope: 'snapScope', title: 'snapTitle', description: 'snapDescription', robots: 'snapRobots', canonical: 'snapCanonical', indexable: 'snapIndexable', httpStatus: 'snapHttpStatus', xRobots: 'snapXRobots', lang: 'snapLang', h1: 'snapH1', headings: 'snapHeadings', hreflang: 'snapHreflang', schemaTypes: 'snapSchemaTypes', words: 'snapWords', links: 'snapLinks', images: 'snapImages', csrPct: 'snapCsrPct', auditScore: 'snapAuditScore', findings: 'snapFindings', cwv: 'snapCwv', url: 'snapUrl', headingCounts: 'snapHeadingCounts' };
  P.SNAP_KEYS = SNAP_KEYS;

  function fmtValue(key, v) {
    if (v === null || v === undefined || v === '') return '—';
    if (key === 'links') return t('snapLinksValue', v.total, v.internal, v.external, v.nofollow, v.uncrawlable);
    if (key === 'images') return t('snapImagesValue', v.total, v.noAlt);
    if (key === 'cwv') return ['LCP', 'CLS', 'INP'].map((n) => `${n} ${v[n] === null ? '—' : IonSEO.Perf.format(n, v[n])}`).join(' · ');
    if (key === 'indexable') return t({ indexable: 'verdictIndexable', 'not-indexable': 'verdictNotIndexable', blocked: 'verdictBlocked' }[v] || 'valueMissing');
    if (key === 'csrPct') return `${v}%`;
    return String(v);
  }

  function fmtItem(key, x) {
    if (key === 'headings') return `H${x.level} ${x.text}`;
    if (key === 'hreflang') return `${x.lang} → ${x.href}`;
    if (key === 'findings') return `${x.module}: ${x.id}`;
    if (key === 'scope') return SCOPE_KEYS[x] ? t(SCOPE_KEYS[x]) : String(x);
    return String(x);
  }

  P.snapFmtValue = fmtValue;
  P.snapFmtItem = fmtItem;
  // v1.5.0: migawka bieżącej analizy (bez zapisu) — porównanie z migawką i widok „Porównanie”.
  P.snapshotCurrent = function snapshotCurrent() {
    const a = state.analysis;
    if (!a) return null;
    const perf = P.perfFor && P.perfFor();
    return Object.assign(IonHistory().build({ a, findings: P.allFindings(a), http: P.httpFor(a.scan), ssr: P.ssrReliable ? P.ssrReliable() : null, audit: P.auditFor(), perf: perf ? perf.analysis : null, scope: P.dataScope(a), version: chrome.runtime.getManifest().version }), { id: null });
  };

  async function snapshotsForUrl() {
    return state.analysis ? IonHistory().forUrl(state.analysis.scan.url) : [];
  }
  const IonHistory = () => IonSEO.History;

  P.snapshotSave = async function snapshotSave() {
    const a = state.analysis;
    if (!a) return null;
    const perf = P.perfFor && P.perfFor();
    const snap = IonHistory().build({ a, findings: P.allFindings(a), http: P.httpFor(a.scan), ssr: P.ssrReliable ? P.ssrReliable() : null, audit: P.auditFor(), perf: perf ? perf.analysis : null, version: chrome.runtime.getManifest().version, scope: P.dataScope(a) });
    const res = await IonHistory().add(snap, (state.settings || P.Storage.DEFAULT_SETTINGS).snapshotsMax);
    els.snapStatus.textContent = res.saved === false ? t('snapNotSaved') : t('snapSaved', res.total, Math.round(res.bytes / 1024)) + (res.removed ? ` ${t('snapPruned', res.removed)}` : '');
    await renderSnapshots();
    if (P.renderCompareOptions) await P.renderCompareOptions();
    return res;
  };

  function renderDiff(older, newer) {
    const rows = IonHistory().compare(older, newer);
    const box = els.snapDiff;
    box.textContent = '';
    box.appendChild(P.el('p', 'ion-muted', t('snapDiffHead', new Date(older.at).toLocaleString(), newer.id ? new Date(newer.at).toLocaleString() : t('snapCurrent'))));
    // v1.4.1 (F-02b): wynik audytu porównany tylko na wspólnych regułach z danymi.
    const ac = IonHistory().compareAudit(older, newer);
    const acLine = !ac.known ? t('snapAuditUnknownScope') : ac.common ? t('snapAuditCommon', ac.common, ac.before, ac.after) : t('snapAuditNoCommon');
    const acP = P.el('p', `ion-finding ${!ac.known || !ac.sameScope ? 'warning' : 'info'} ion-snap-audit`, acLine + (ac.known && !ac.sameScope ? ` ${t('snapScopeDiffers')}` : ''));
    box.appendChild(acP);
    const changed = rows.filter((r) => r.status !== 'unchanged');
    if (!changed.length) {
      box.appendChild(P.el('p', 'ion-finding info', t('snapNoChanges')));
      return rows;
    }
    const wrap = P.el('div', 'ion-table-wrap');
    const tbl = P.el('table', 'ion-table');
    const head = P.el('tr');
    for (const k of ['colField', 'snapBefore', 'snapAfter']) head.appendChild(P.el('th', null, t(k)));
    tbl.appendChild(head);
    for (const r of changed) {
      const tr = P.el('tr', 'ion-row-warn');
      tr.appendChild(P.el('td', null, t(SNAP_KEYS[r.key])));
      if (r.kind === 'list') {
        tr.appendChild(P.el('td', 'ion-col-text', r.removed.map((x) => `− ${fmtItem(r.key, x)}`).join('\n') || '—'));
        tr.appendChild(P.el('td', 'ion-col-text', r.added.map((x) => `+ ${fmtItem(r.key, x)}`).join('\n') || '—'));
      } else {
        tr.appendChild(P.el('td', 'ion-col-text', fmtValue(r.key, r.before)));
        tr.appendChild(P.el('td', 'ion-col-text', fmtValue(r.key, r.after)));
      }
      tbl.appendChild(tr);
    }
    wrap.appendChild(tbl);
    box.appendChild(wrap);
    return rows;
  }

  // Porównanie migawki z bieżącym stanem strony (bez zapisu).
  P.snapshotCompare = function snapshotCompare(snap) {
    const a = state.analysis;
    if (!a) return null;
    const cur = P.snapshotCurrent();
    state.snapDiff = renderDiff(snap, cur);
    return state.snapDiff;
  };

  async function renderSnapshots() {
    const list = await snapshotsForUrl();
    const box = els.snapList;
    box.textContent = '';
    if (!list.length) {
      box.appendChild(P.el('p', 'ion-muted', t('snapNone')));
      return list;
    }
    const ul = P.el('ul', 'ion-snap-list');
    for (const s of list) {
      const li = P.el('li', 'ion-snap');
      li.dataset.snap = s.id;
      li.appendChild(P.el('span', null, `${new Date(s.at).toLocaleString()} · ${t('snapScore', s.auditScore === null ? '—' : s.auditScore)}${s.auditCoverage ? ` (${t('snapCoverageShort', s.auditCoverage)})` : ` (${t('snapScopeUnknownShort')})`} · v${s.version}`));
      const cmp = P.el('button', 'ion-btn secondary ion-btn-small', t('btnSnapCompare'));
      P.tip(cmp, 'tipSnapCompare');
      cmp.type = 'button';
      cmp.addEventListener('click', () => P.snapshotCompare(s));
      const del = P.el('button', 'ion-btn danger ion-btn-small', t('btnSnapDelete'));
      P.tip(del, 'tipSnapDelete');
      del.type = 'button';
      del.addEventListener('click', async () => {
        await IonHistory().remove(s.id);
        els.snapDiff.textContent = '';
        await renderSnapshots();
        if (P.renderCompareOptions) await P.renderCompareOptions();
      });
      li.append(cmp, del);
      ul.appendChild(li);
    }
    box.appendChild(ul);
    if (list.length >= 2) {
      const btn = P.el('button', 'ion-btn secondary', t('btnSnapCompareLast'));
      P.tip(btn, 'tipSnapCompareLast');
      btn.type = 'button';
      btn.addEventListener('click', () => renderDiff(list[1], list[0]));
      box.appendChild(btn);
    }
    return list;
  }
  P.renderSnapshots = renderSnapshots;

  P.views.audit = {
    render() {
      P.show(els.auditPlaceholder, false);
      P.show(els.auditResults, true);
      render();
      if (P.renderFullAuditRequests) P.renderFullAuditRequests();
    },
    clear() {
      P.show(els.auditPlaceholder, true);
      P.show(els.auditResults, false);
      els.auditStatus.textContent = '';
    },
    onShow() {
      if (state.analysis) render();
    },
  };

  // v1.0.1 (UX-4, IA-02): „Do poprawy” w Przeglądzie — reguły fail/warn
  // (błędy najpierw, potem waga), klik = pokaż na stronie albo przejdź do
  // zakładki kategorii; „Kopiuj jako zadanie” (IS-02). Pełna lista: widok Audyt.
  const CAT_VIEWS = { meta: 'overview', indexing: 'indexing', content: 'content', links: 'links', images: 'images', schema: 'schema', social: 'schema', render: 'render', perf: 'perf', resources: 'resources', cache: 'cache', privacy: 'cookies', a11y: 'audit', profile: 'audit', custom: 'audit' };
  const TODO_MAX = 8;
  // v1.5.0 (U-09, D-178): jedyna lista problemów w Przeglądzie — pełna (pierwsze 8 + „Pokaż wszystkie”),
  // z filtrem (wszystkie / błędy / wysoki priorytet), nazwy reguł jako problemy (U-10).
  let todoExpanded = false;
  P.renderTodo = function renderTodo(a) {
    const box = els.overviewTodo;
    if (!box) return;
    box.textContent = '';
    // v1.4.3 (D-166): karta „Do poprawy” w układzie Przeglądu (moduł Audyt + ustawienie karty);
    // ukryta karta nie liczy audytu.
    const on = P.overviewShows ? P.overviewShows('todo') : P.viewEnabled ? P.viewEnabled('audit') : true;
    P.show(els.overviewTodoCard, !!a && on);
    if (!a || !on) return;
    const res = P.auditFor();
    const all = res ? res.results.filter((r) => r.status === 'fail' || r.status === 'warn').sort((x, y) => (x.status === y.status ? y.weight - x.weight : x.status === 'fail' ? -1 : 1)) : [];
    const f = els.todoFilter ? els.todoFilter.value : 'all';
    const list = all.filter((r) => f === 'all' || (f === 'fail' && r.status === 'fail') || (f === 'high' && P.reportPriority && P.reportPriority(r) === 'high'));
    if (!list.length) {
      box.appendChild(P.el('p', 'ion-muted', t(all.length ? 'todoNoneFiltered' : 'todoNone')));
      return;
    }
    const ul = P.el('ul', 'ion-audit');
    for (const r of todoExpanded ? list : list.slice(0, TODO_MAX)) {
      const li = P.el('li', `ion-audit-row st-${r.status}`);
      li.dataset.rule = r.id;
      li.appendChild(statusIcon(r.status));
      const body = P.el('span', 'ion-audit-body');
      body.appendChild(P.el('span', 'ion-audit-title', P.auditRuleTitle(r)));
      const detail = P.auditRuleDetail(r);
      if (detail) body.appendChild(P.el('span', 'ion-muted ion-block', detail));
      li.appendChild(body);
      const view = CAT_VIEWS[r.cat] || 'audit';
      li.appendChild(P.taskButton(() => ({ title: P.auditRuleTitle(r), detail, elementId: r.ids[0] || null, advice: P.auditRuleAdvice(r).fix || t('taskAdviceAudit', t(CAT_KEYS[r.cat])) }), els.exportStatus));
      li.title = r.ids.length ? t('findingShowOnPage') : t('gotoModule');
      P.makeClickable(li, async () => {
        if (r.ids.length) {
          const hl = await P.highlight('audit', r.ids.map((id) => ({ id, label: P.auditRuleTitle(r).slice(0, 40), kind: r.status === 'fail' ? 'error' : 'warning' })));
          if (hl && hl.ok) await P.scrollToElement(r.ids[0]);
        } else P.switchView(view);
      });
      ul.appendChild(li);
    }
    box.appendChild(ul);
    if (list.length > TODO_MAX) {
      const btn = P.el('button', 'ion-btn secondary ion-btn-small ion-todo-more', todoExpanded ? t('todoLess') : t('todoShowAll', list.length));
      P.tip(btn, 'tipShowMore');
      btn.type = 'button';
      btn.setAttribute('aria-expanded', todoExpanded ? 'true' : 'false');
      btn.addEventListener('click', () => {
        todoExpanded = !todoExpanded;
        P.renderTodo(state.analysis);
        const again = els.overviewTodo.querySelector('.ion-todo-more');
        if (again) again.focus();
      });
      box.appendChild(btn);
    }
  };

  // v1.0.1 (UX-4): „Raport i migawki” jako osobny widok (grupa Pracownia).
  P.views.report = {
    render() {
      P.show(els.reportPlaceholder, false);
      P.show(els.reportResults, true);
      renderSnapshots();
      if (P.renderCompareOptions) P.renderCompareOptions();
    },
    clear() {
      P.show(els.reportPlaceholder, true);
      P.show(els.reportResults, false);
      els.snapDiff.textContent = '';
      els.snapStatus.textContent = '';
    },
  };

  P.bindAuditEvents = async function bindAuditEvents() {
    await P.reloadCustomRules();
    els.auditFilter.addEventListener('change', () => state.analysis && render());
    els.auditProfile.addEventListener('change', async () => {
      state.settings = await P.Storage.updateSettings({ auditProfile: els.auditProfile.value });
      // Reguły użytkownika zależą od profilu — odczyt DOM jeszcze raz.
      if (state.analysis && state.customRules && state.customRules.length) {
        const rules = IonSEO.CustomRules.forProfile(state.customRules, profile());
        state.customResults = await P.sendToTab({ type: MSG.AUDIT_CUSTOM, rules }, 0);
      }
      if (state.analysis) render();
    });
    els.btnSnapSave.addEventListener('click', () => P.snapshotSave());
    if (els.todoFilter) els.todoFilter.addEventListener('change', () => P.renderTodo(state.analysis));
  };
})();
