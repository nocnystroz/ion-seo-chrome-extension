/*
 * Ion SEO — zakładka „Ciasteczka” (v1.1.0, F-CKI-01…05).
 *
 * Tryby (F-CKI-01):
 *  - z opcjonalnym uprawnieniem `cookies` (prośba w panelu po kliknięciu,
 *    oddanie w Ustawieniach / po wyłączeniu modułu): chrome.cookies — pełne
 *    atrybuty, HttpOnly, edycja / dodanie / usunięcie, czyszczenie, import;
 *  - bez uprawnienia: document.cookie z content scriptu — tylko nazwa=wartość,
 *    bez HttpOnly i atrybutów (ostrzeżenie w UI), wyłącznie do odczytu.
 *
 * PRYWATNOŚĆ: wartości są zamaskowane (•••) i odsłaniane pojedynczo przyciskiem
 * „Pokaż”; trzymamy je tylko w pamięci panelu. Kopia do cofnięcia ostatniej
 * operacji i kopia „trybu czystego” — wyłącznie storage.session (Chrome kasuje
 * po sesji; „Usuń kopię” od razu). Nic w storage.local, logach, eksporcie
 * tabeli (eksport tabeli jest bez wartości; eksport JSON z wartościami tylko
 * po potwierdzeniu ostrzeżenia). Każda zmiana: potwierdzenie albo jawne
 * „Zapisz”; nic automatycznie. Zakres zapisu: wyłącznie serwis strony.
 *
 * Granica z IonScrape (D-94): to narzędzie do testowania strony (SEO,
 * wydajność, prywatność), nie menedżer sesji scrapera.
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state, MSG } = P;
  const K = () => IonSEO.Cookies;

  const CAT_KEYS = { necessary: 'ckCatNecessary', functional: 'ckCatFunctional', analytics: 'ckCatAnalytics', marketing: 'ckCatMarketing', unknown: 'ckCatUnknown' };
  const SAMESITE_KEYS = { no_restriction: 'ckSameSiteNone', lax: 'ckSameSiteLax', strict: 'ckSameSiteStrict', unspecified: 'ckSameSiteUnspecified' };
  const FILTERS = ['all', 'first', 'third', 'necessary', 'functional', 'analytics', 'marketing', 'unknown', 'issues'];
  const FILTER_KEYS = { all: 'ckFilterAll', first: 'partyFirst', third: 'partyThird', necessary: 'ckCatNecessary', functional: 'ckCatFunctional', analytics: 'ckCatAnalytics', marketing: 'ckCatMarketing', unknown: 'ckCatUnknown', issues: 'ckFilterIssues' };
  const UNDO_LABELS = { undoLabelClear: 'undoLabelClear', undoLabelDelete: 'undoLabelDelete', undoLabelEdit: 'undoLabelEdit', undoLabelAdd: 'undoLabelAdd', undoLabelImport: 'undoLabelImport' };
  const PERM = 'cookies';
  const MAX_IMPORT_BYTES = 1024 * 1024;
  let loading = null;
  let clean = null; // {tabId, site, before, after}
  const revealed = new Set(); // klucze ciasteczek z odsłoniętą wartością (tylko w tej sesji panelu)

  P.cookiesFor = function cookiesFor() {
    const c = state.cookies;
    return c && state.tab && c.tabId === state.tab.id && state.scan && IonSEO.Canonical.noHash(c.url) === IonSEO.Canonical.noHash(state.scan.url) ? c : null;
  };

  const apiMode = async () => !!chrome.cookies && (await P.optPerm.has(PERM));
  P.cookiesApiMode = apiMode; // v1.3.0: test zgód w widoku Prywatność

  function pageUrls() {
    const urls = [P.pageUrl()];
    for (const l of (state.scan && state.scan.links) || []) if (l && l.abs && urls.length < 2000) urls.push(l.abs);
    return urls;
  }

  P.cookiesLoad = async function cookiesLoad() {
    if (loading) return loading;
    loading = (async () => {
      if (!state.tab || !P.hasAccess()) {
        els.ckiStatus.textContent = t('analyzeNoAccess');
        return null;
      }
      const tabId = state.tab.id;
      els.ckiStatus.textContent = t('resReading');
      const api = await apiMode();
      let raw;
      if (api) raw = (await P.cookiesRead()) || [];
      else {
        const res = await P.resSend({ type: MSG.DOC_COOKIES });
        if (!res || !res.ok) {
          els.ckiStatus.textContent = t('resFailed');
          return null;
        }
        raw = K().parseDocumentCookie(res.cookie);
      }
      if (!state.tab || state.tab.id !== tabId) return null;
      state.cookies = { tabId, url: P.pageUrl(), source: api ? 'api' : 'document', raw, at: Date.now() };
      state.cookies.analysis = K().analyze({ cookies: raw, source: state.cookies.source, url: state.cookies.url, urls: pageUrls() });
      await render();
      els.ckiStatus.textContent = t('ckiReadDone', raw.length);
      P.setExtraFindings('cookies', state.cookies.analysis.findings);
      return state.cookies;
    })();
    try {
      return await loading;
    } finally {
      loading = null;
    }
  };

  // ---------- render ----------
  function expiresText(r) {
    if (r.source !== 'api') return '—';
    if (r.session) return t('ckSession');
    if (r.days === null) return '—';
    return r.days < 1 ? t('ckHours', Math.max(0, Math.round(r.days * 24))) : t('ckDays', Math.round(r.days));
  }

  function flagsText(r) {
    if (r.source !== 'api') return t('ckFlagsUnknown');
    return [r.secure ? 'Secure' : null, r.httpOnly ? 'HttpOnly' : null, `SameSite=${t(SAMESITE_KEYS[r.sameSite])}`, r.partitioned ? 'Partitioned' : null].filter(Boolean).join(' · ');
  }

  function matchesFilter(r, f) {
    if (f === 'all') return true;
    if (f === 'first') return r.first;
    if (f === 'third') return !r.first;
    if (f === 'issues') return r.findings && r.findings.length > 0;
    return r.category === f;
  }

  function actionBtn(label, onClick, cls = 'secondary') {
    const b = P.el('button', `ion-btn ${cls} ion-btn-small`, label);
    b.type = 'button';
    P.tip(b, 'tipCkiRowAction');
    b.addEventListener('click', onClick);
    return b;
  }

  function renderTable(c) {
    const box = els.ckiTable;
    box.textContent = '';
    const f = els.ckiFilter.value || 'all';
    const rows = c.analysis.rows.filter((r) => matchesFilter(r, f));
    if (!rows.length) {
      box.appendChild(P.el('p', 'ion-muted', t('tableEmpty')));
      return;
    }
    const list = P.el('ul', 'ion-cki-list');
    for (const r of rows) {
      const li = P.el('li', `ion-cki-row${r.findings.length ? ' has-issues' : ''}`);
      li.dataset.cookie = r.key;
      const head = P.el('div', 'ion-cki-head');
      head.appendChild(P.el('strong', 'ion-wrap-anywhere', r.name || t('ckEmptyName')));
      head.appendChild(P.el('span', `ion-badge ion-ck-${r.category}`, t(CAT_KEYS[r.category]) + (r.vendor ? ` · ${r.vendor}` : '')));
      head.appendChild(P.el('span', 'ion-badge', t(r.first ? 'partyFirst' : 'partyThird')));
      li.appendChild(head);
      li.appendChild(P.el('div', 'ion-muted ion-wrap-anywhere', [r.source === 'api' ? `${r.domain}${r.path || ''}` : r.domain, expiresText(r), flagsText(r), t('ckSize', r.size)].join(' · ')));
      const val = P.el('div', 'ion-cki-value');
      const shown = revealed.has(r.key);
      const code = P.el('code', 'ion-wrap-anywhere', shown ? r.value : r.masked ? `${r.masked} (${t('ckChars', r.length)})` : t('ckEmptyValue'));
      val.appendChild(code);
      if (r.length) {
        const b = actionBtn(t(shown ? 'btnCkHide' : 'btnCkShow'), () => {
          if (revealed.has(r.key)) revealed.delete(r.key);
          else revealed.add(r.key);
          renderTable(state.cookies);
        });
        b.setAttribute('aria-pressed', shown ? 'true' : 'false');
        b.dataset.ckShow = r.key;
        val.appendChild(b);
      }
      if (c.source === 'api') {
        const e = actionBtn(t('btnCkEdit'), () => openForm(r));
        e.dataset.ckEdit = r.key;
        const d = actionBtn(t('btnCkDelete'), () => P.busy(d, () => deleteOne(r)), 'danger');
        d.dataset.ckDelete = r.key;
        val.append(e, d);
      }
      li.appendChild(val);
      if (r.findings.length) {
        const ul = P.el('ul', 'ion-list-small');
        for (const fd of r.findings) {
          const item = P.el('li', `ion-finding ${fd.severity}`);
          item.append(P.severityIcon(fd.severity), ` ${t(fd.msgKey, ...fd.params)}`);
          ul.appendChild(item);
        }
        li.appendChild(ul);
      }
      list.appendChild(li);
    }
    box.appendChild(list);
  }

  async function render() {
    const c = P.cookiesFor();
    const api = await apiMode();
    P.show(els.ckiPerm, !api);
    els.btnCkiAdd.disabled = !api || !c;
    els.btnCkiClear.disabled = !api || !c;
    els.btnCkiExport.disabled = !api || !c;
    els.ckiImportFile.disabled = !api;
    els.btnCleanRun.disabled = !api;
    // Wyłączony <button> nie dostaje zdarzeń wskaźnika — dymek z przyczyną ustawiamy też na kontenerze przycisku.
    for (const b of [els.btnCkiClear, els.btnCkiAdd, els.btnCkiExport, els.btnCleanRun]) {
      if (!b) continue;
      const own = b.dataset.tipDefault || (b.dataset.tipDefault = b.dataset.tip || '');
      P.tip(b, api ? own || null : 'tipCkiNoAccess');
      // Dymek na kontenerze tylko, gdy wszystkie jego kontrolki są wyłączone (np. obok przycisku nie ma działającego filtra).
      const box = b.parentElement;
      if (box && box.classList.contains('ion-actions')) P.tip(box, !api && [...box.querySelectorAll('button, input, select')].every((x) => x.disabled) ? 'tipCkiNoAccess' : null);
    }
    els.ckiChips.textContent = '';
    els.ckiFindings.textContent = '';
    els.ckiTable.textContent = '';
    if (!c) {
      els.ckiMode.textContent = '';
      els.btnCkiClear.textContent = t('btnCkiClear', '—');
      await renderUndo();
      renderClean();
      return;
    }
    els.ckiMode.textContent = c.source === 'api' ? t('ckiModeApi') : t('ckiModeDocument');
    els.ckiMode.className = c.source === 'api' ? 'ion-muted' : 'ion-banner warn';
    const C2 = c.analysis.counts;
    for (const [k, v] of [['ckTotal', C2.total], ['partyFirst', C2.first], ['partyThird', C2.third], ['ckHttpOnly', c.source === 'api' ? C2.httpOnly : '?'], ['ckCatAnalytics', C2.byCategory.analytics], ['ckCatMarketing', C2.byCategory.marketing], ['ckHeaderBytes', `${c.analysis.headerBytes} B`]]) {
      els.ckiChips.appendChild(P.el('span', `ion-chip${v ? '' : ' zero'}`, `${t(k)}: ${v}`));
    }
    P.renderFindings(els.ckiFindings, c.analysis.findings);
    renderTable(c);
    els.ckiListNote.textContent = t('ckListNote', c.analysis.listVersion, c.analysis.listDate);
    const inScope = c.raw.filter((x) => K().inScope(x, c.url));
    els.btnCkiClear.textContent = t('btnCkiClear', inScope.length);
    await renderUndo();
    renderClean();
  }

  async function renderUndo() {
    const b = await P.cookieUndoInfo();
    P.show(els.ckiUndo, !!b);
    if (b) els.ckiUndoText.textContent = t('ckiUndoText', t(UNDO_LABELS[b.labelKey] || 'undoLabelClear'), b.cookies.length, new Date(b.at).toLocaleTimeString());
  }

  // Surowe ciasteczko (z wartością, tylko w pamięci) dla wiersza tabeli.
  const rawOf = (r) => (r && state.cookies ? state.cookies.raw.find((x) => `${x.domain}|${x.path || ''}|${x.name}|${x.partitionKey ? 'p' : ''}` === r.key) : null);

  // Kopia do cofnięcia = PEŁNY stan ciasteczek serwisu przed operacją (cofnięcie przywraca go 1:1).
  async function backupAll(labelKey) {
    const ok = await P.cookieBackup((await P.cookiesRead()) || [], labelKey);
    if (!ok) els.ckiManageStatus.textContent = t('backupFailed'); // WK-03: bez kopii — bez operacji
    return ok;
  }

  async function reload() {
    state.cookies = null;
    await P.cookiesLoad();
  }

  // ---------- usuwanie / czyszczenie ----------
  async function deleteOne(r) {
    const raw = rawOf(r);
    if (!raw) return null;
    const ok = await P.confirmBox(els.ckiConfirm, { text: t('ckiDeleteConfirm', r.name, r.domain) });
    if (!ok) {
      els.ckiManageStatus.textContent = t('opCancelled');
      return null;
    }
    if (!(await backupAll('undoLabelDelete'))) return null;
    const n = await P.cookiesRemove([raw]);
    els.ckiManageStatus.textContent = t('ckiDeleted', n);
    await reload();
    return n;
  }

  P.cookiesClearDomain = async function cookiesClearDomain() {
    const c = P.cookiesFor() || (await P.cookiesLoad());
    if (!c || c.source !== 'api') return null;
    const list = c.raw.filter((x) => K().inScope(x, c.url));
    if (!list.length) {
      els.ckiManageStatus.textContent = t('ckiNothingToClear');
      return 0;
    }
    const ok = await P.confirmBox(els.ckiConfirm, { text: t('ckiClearConfirm', list.length, P.pageSite()), detail: t('ckiClearDetail') });
    if (!ok) {
      els.ckiManageStatus.textContent = t('opCancelled');
      return null;
    }
    if (!(await backupAll('undoLabelClear'))) return null;
    const n = await P.cookiesRemove(list);
    els.ckiManageStatus.textContent = t('ckiCleared', n);
    await reload();
    return n;
  };

  P.cookiesUndo = async function cookiesUndo() {
    const res = await P.cookieUndo();
    els.ckiManageStatus.textContent = res ? t('ckiUndone', res.restored, res.total) : t('ckiNoUndo');
    await reload();
    return res;
  };

  // ---------- edycja / dodanie ----------
  function field(labelKey, input) {
    const label = P.el('label', 'ion-form-row');
    label.appendChild(P.el('span', null, t(labelKey)));
    label.appendChild(input);
    return label;
  }

  function openForm(r) {
    const box = els.ckiForm;
    box.textContent = '';
    P.show(box, true);
    const raw = r ? rawOf(r) : null;
    const https = /^https:/i.test(P.pageUrl());
    const host = (() => {
      try {
        return new URL(P.pageUrl()).hostname;
      } catch {
        return '';
      }
    })();
    const inp = (type, value, attrs = {}) => {
      const i = P.el('input');
      i.type = type;
      if (type === 'checkbox') i.checked = !!value;
      else i.value = value === undefined || value === null ? '' : String(value);
      Object.assign(i, attrs);
      return i;
    };
    box.appendChild(P.el('div', 'ion-card-title', t(raw ? 'ckiFormEdit' : 'ckiFormAdd')));
    const name = inp('text', raw ? raw.name : '', { id: 'cki-f-name', maxLength: 256, spellcheck: false });
    const value = inp('text', raw ? raw.value : '', { id: 'cki-f-value', maxLength: 4096, spellcheck: false });
    const domainSel = P.el('select');
    domainSel.id = 'cki-f-domain';
    const site = P.pageSite();
    for (const [v, k] of [[raw ? raw.domain : host, raw ? 'ckDomainKeep' : 'ckDomainHost'], ...(raw ? [] : [[`.${site}`, 'ckDomainSite']])]) {
      const o = P.el('option', null, `${v} — ${t(k)}`);
      o.value = v;
      domainSel.appendChild(o);
    }
    const path = inp('text', raw ? raw.path : '/', { id: 'cki-f-path', maxLength: 512 });
    const days = inp('number', raw && !raw.session && raw.expirationDate ? Math.max(0, Math.round((raw.expirationDate - Date.now() / 1000) / 86400)) : '', { id: 'cki-f-days', min: 0, max: 400 });
    const secure = inp('checkbox', raw ? raw.secure : https, { id: 'cki-f-secure' });
    const httpOnly = inp('checkbox', raw ? raw.httpOnly : false, { id: 'cki-f-httponly' });
    const same = P.el('select');
    same.id = 'cki-f-samesite';
    for (const v of ['lax', 'strict', 'no_restriction', 'unspecified']) {
      const o = P.el('option', null, t(SAMESITE_KEYS[v]));
      o.value = v;
      if ((raw ? raw.sameSite : 'lax') === v) o.selected = true;
      same.appendChild(o);
    }
    box.append(field('ckFName', name), field('ckFValue', value), field('ckFDomain', domainSel), field('ckFPath', path), field('ckFDays', days), field('ckFSecure', secure), field('ckFHttpOnly', httpOnly), field('ckFSameSite', same));
    const err = P.el('p', 'ion-error');
    err.setAttribute('role', 'status');
    const row = P.el('div', 'ion-actions');
    const save = actionBtn(t('btnCkSave'), () => P.busy(save, () => submit()), '');
    save.id = 'btn-cki-f-save';
    const cancel = actionBtn(t('btnConfirmNo'), () => closeForm());
    row.append(save, cancel);
    box.append(err, row);
    name.focus();

    async function submit() {
      const n = name.value.trim();
      const d = domainSel.value;
      const sec = secure.checked;
      const ss = same.value;
      if (!n || /[;\s=,]/.test(n)) return (err.textContent = t('ckErrName'));
      if (/[;\r\n]/.test(value.value)) return (err.textContent = t('ckErrValue'));
      if (ss === 'no_restriction' && !sec) return (err.textContent = t('ckErrSameSiteNone'));
      if ((/^__Host-/.test(n) && (!sec || path.value !== '/' || d.startsWith('.'))) || (/^__Secure-/.test(n) && !sec)) return (err.textContent = t('ckErrPrefix'));
      if (!K().inScope({ domain: d }, P.pageUrl())) return (err.textContent = t('ckErrDomain'));
      const dd = days.value === '' ? null : Math.max(0, Math.min(400, Number(days.value)));
      const draft = { name: n, value: value.value, domain: d, hostOnly: !d.startsWith('.'), path: path.value.startsWith('/') ? path.value : '/', secure: sec, httpOnly: httpOnly.checked, sameSite: ss, session: dd === null, expirationDate: dd === null ? undefined : Math.round(Date.now() / 1000 + dd * 86400) };
      if (raw && raw.partitionKey) draft.partitionKey = raw.partitionKey;
      if (raw && raw.storeId) draft.storeId = raw.storeId;
      if (!(await backupAll(raw ? 'undoLabelEdit' : 'undoLabelAdd'))) return (err.textContent = t('backupFailed'));
      if (raw && (raw.name !== n || raw.path !== draft.path || raw.domain !== d)) await P.cookiesRemove([raw]);
      const okN = await P.cookiesSet([draft]);
      if (!okN) return (err.textContent = t('ckErrSet'));
      els.ckiManageStatus.textContent = t('ckiSaved', n);
      closeForm();
      await reload();
      return true;
    }
  }

  function closeForm() {
    els.ckiForm.textContent = '';
    P.show(els.ckiForm, false);
  }

  // ---------- eksport / import JSON (z wartościami) ----------
  P.cookiesExportJson = async function cookiesExportJson() {
    const c = P.cookiesFor();
    if (!c || c.source !== 'api') return null;
    const ok = await P.confirmBox(els.ckiImportConfirm, { text: t('ckiExportConfirm', c.raw.length), danger: false, yesKey: 'btnCkiExportYes' });
    if (!ok) {
      els.ckiManageStatus.textContent = t('opCancelled');
      return null;
    }
    const base = IonSEO.Export.filenameBase(P.pageSite() || 'strona', t('fileCookies'));
    return IonSEO.Export.exportJson(K().exportJson(c.raw, P.pageUrl()), base);
  };

  P.cookiesImportText = async function cookiesImportText(text) {
    const v = K().validateImport(text, P.pageUrl());
    if (!v.ok) {
      els.ckiManageStatus.textContent = t(v.error);
      return null;
    }
    const skipped = v.skipped.map((s) => `${s.name}: ${t(s.reason)}`).join(' · ');
    // v1.7.2 (F-01): okno wypisuje DOMENY DOCELOWE (unikalne, do 8, „+N więcej”) i liczbę wpisów odrzuconych za niepoprawną domenę.
    const SHOW = 8;
    const doms = v.domains || [];
    const domLine = doms.length ? t('ckiImportDomains', doms.slice(0, SHOW).join(', ') + (doms.length > SHOW ? ` ${t('ckiImportMore', doms.length - SHOW)}` : '')) : '';
    const invalidLine = v.invalid ? t('ckiImportInvalid', v.invalid) : '';
    const ok = await P.confirmBox(els.ckiImportConfirm, { text: t('ckiImportConfirm', v.cookies.length, v.skipped.length, P.pageSite()), detail: [domLine, invalidLine, skipped].filter(Boolean).join(' ') || null });
    if (!ok) {
      els.ckiManageStatus.textContent = t('opCancelled');
      return null;
    }
    if (!(await backupAll('undoLabelImport'))) return null;
    const n = await P.cookiesSet(v.cookies);
    els.ckiManageStatus.textContent = t('ckiImported', n, v.cookies.length);
    await reload();
    return n;
  };

  // ---------- F-CKI-05: tryb czysty ----------
  const hostOfUrl = (u) => {
    try {
      return new URL(u).hostname;
    } catch {
      return '';
    }
  };
  async function snapshot(withSsr) {
    const a = state.analysis;
    const info = await P.resSend({ type: MSG.STORAGE_INFO });
    const cookies = (await P.cookiesRead()) || [];
    let ssr = null;
    if (withSsr && P.runSsr) {
      await P.runSsr({ force: true });
      const s = P.ssrFor();
      ssr = s ? { csrPct: s.result.summary.csrPct, risk: s.report.risk } : null;
    }
    return {
      cookies: cookies.length,
      tracking: cookies.filter((c) => ['analytics', 'marketing'].includes(IonSEO.CookiePatterns.classify(c.name, c.domain, a && a.scan ? hostOfUrl(a.scan.url) : '').category)).length,
      banner: info && info.banner ? info.banner : null,
      local: info && info.local ? info.local.keys : null,
      sw: info ? info.registrations.length : null,
      caches: info ? info.caches.length : null,
      title: a ? a.meta.title.text : '',
      h1: a ? a.headings.counts[1] : null,
      words: a ? a.scan.words : null,
      links: a ? a.links.summary.total : null,
      ssr,
    };
  }

  async function waitForAnalysis(after, timeoutMs = 20000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (state.analysis && state.analysis.at > after && !state.analyzing) return true;
      await P.sleep(200);
    }
    return false;
  }

  // v1.3.0: opts.confirmEl / opts.statusEl — wywołanie z widoku Prywatność (test „przed zgodą”, F-GDPR-02).
  P.cleanRun = async function cleanRun(opts = {}) {
    const statusEl = opts.statusEl || els.cleanStatus;
    const confirmEl = opts.confirmEl || els.cleanConfirm;
    if (!(await apiMode()) || !state.tab || !P.hasAccess()) {
      statusEl.textContent = t('cleanNeedCookies');
      return null;
    }
    const hasBd = !!chrome.browsingData && (await P.optPerm.has('browsingData'));
    const withSsr = !!(P.ssrFor && P.ssrFor());
    const ok = await P.confirmBox(confirmEl, { text: t('cleanConfirm', P.pageSite()), detail: t(hasBd ? 'cleanDetailBd' : 'cleanDetailNoBd') + (withSsr ? ` ${t('cleanDetailSsr')}` : '') });
    if (!ok) {
      statusEl.textContent = t('opCancelled');
      return null;
    }
    const tabId = state.tab.id;
    const site = P.pageSite();
    statusEl.textContent = t('cleanBefore');
    const before = await snapshot(withSsr);
    const cookies = (await P.cookiesRead()) || [];
    const storage = await P.resSend({ type: MSG.STORAGE_BACKUP });
    // WK-03: kopia do cofnięcia MUSI się zapisać (storage.session ma limit 10 MB), inaczej czyszczenie nie rusza.
    const saved = await P.Storage.set(P.CLEAN_KEY, { at: Date.now(), site, url: P.pageUrl(), cookies, storage: storage && storage.ok ? storage : null }, 'session');
    if (!saved) {
      statusEl.textContent = t('backupFailed');
      return null;
    }
    statusEl.textContent = t('cleanClearing');
    const what = ['cookies', 'localStorage', 'indexedDB', 'serviceWorkers', 'cacheStorage'].concat(hasBd ? ['cache'] : []);
    const cleared = await P.clearSiteData(what, cookies);
    if (cleared && cleared.aborted) {
      statusEl.textContent = t('backupFailed');
      return null;
    }
    const started = Date.now();
    statusEl.textContent = t('cleanReloading');
    await P.reloadAndWait(hasBd ? {} : { bypassCache: true });
    await waitForAnalysis(started);
    if (!state.tab || state.tab.id !== tabId) return null;
    await P.sleep(800); // baner zgód bywa wstawiany po load
    const after = await snapshot(withSsr);
    clean = { tabId, site, before, after, at: Date.now() };
    renderClean();
    statusEl.textContent = t('cleanDone');
    return clean;
  };

  /*
   * F-RES-06 (D-121): wynik trybu czystego dla bieżącej karty, jeśli od niego
   * nie było nowej analizy (= ta sama wizyta po wyczyszczeniu) — Prywatność
   * traktuje wtedy stan jako „świeże wejście” (pewny stan sprzed zgody).
   */
  P.cleanFor = function cleanFor() {
    if (!clean || !state.tab || clean.tabId !== state.tab.id) return null;
    if (state.analysis && state.analysis.at > clean.at) return null;
    return clean;
  };

  P.cleanRestore = async function cleanRestore() {
    const b = await P.Storage.get(P.CLEAN_KEY, null, 'session');
    if (!b || b.site !== P.pageSite()) {
      els.cleanStatus.textContent = t('cleanNoBackup');
      return null;
    }
    const ok = await P.confirmBox(els.cleanConfirm, { text: t('cleanRestoreConfirm', b.cookies.length, P.pageSite()), danger: false });
    if (!ok) {
      els.cleanStatus.textContent = t('opCancelled');
      return null;
    }
    await P.cookiesRemove((await P.cookiesRead()) || []);
    const n = await P.cookiesSet(b.cookies);
    if (b.storage) await P.resSend({ type: MSG.STORAGE_RESTORE, backup: b.storage });
    await P.Storage.removeKeys([P.CLEAN_KEY], 'session');
    clean = null;
    els.cleanStatus.textContent = t('cleanRestored', n, b.cookies.length);
    await P.reloadAndWait({});
    return n;
  };

  async function renderCleanRestore() {
    const b = await P.Storage.get(P.CLEAN_KEY, null, 'session');
    P.show(els.btnCleanRestore, !!(b && b.site === P.pageSite()));
  }

  function renderClean() {
    renderCleanRestore();
    const box = els.cleanCompare;
    box.textContent = '';
    if (!clean || !state.tab || clean.tabId !== state.tab.id) return;
    const { before: B, after: A } = clean;
    const yn = (b) => (!b || !b.found ? t('cleanBannerNone') : `${b.vendor || t('cleanBannerGeneric')}${b.visible ? '' : ` (${t('cleanBannerHidden')})`}`);
    const rows = [
      ['cleanRowCookies', B.cookies, A.cookies],
      ['cleanRowTracking', B.tracking, A.tracking],
      ['cleanRowBanner', yn(B.banner), yn(A.banner)],
      ['cleanRowLocal', B.local, A.local],
      ['cleanRowSw', B.sw, A.sw],
      ['cleanRowTitle', B.title, A.title],
      ['cleanRowH1', B.h1, A.h1],
      ['cleanRowWords', B.words, A.words],
      ['cleanRowLinks', B.links, A.links],
    ];
    if (B.ssr || A.ssr) rows.push(['cleanRowCsr', B.ssr ? `${B.ssr.csrPct}%` : '—', A.ssr ? `${A.ssr.csrPct}%` : '—']);
    const wrap = P.el('div', 'ion-table-wrap');
    const tbl = P.el('table', 'ion-table');
    const head = P.el('tr');
    for (const h of ['colMetric', 'cleanColBefore', 'cleanColAfter']) head.appendChild(P.el('th', null, t(h)));
    tbl.appendChild(head);
    for (const [k, b, a] of rows) {
      const tr = P.el('tr', String(b) !== String(a) ? 'ion-row-warn' : null);
      tr.append(P.el('td', null, t(k)), P.el('td', 'ion-wrap-anywhere', b === null ? '—' : b), P.el('td', 'ion-wrap-anywhere', a === null ? '—' : a));
      tbl.appendChild(tr);
    }
    wrap.appendChild(tbl);
    box.appendChild(wrap);
    if (A.tracking > 0) box.appendChild(P.el('p', 'ion-banner warn', t('cleanTrackingBeforeConsent', A.tracking)));
    box.appendChild(P.el('p', 'ion-muted', t('cleanNote')));
  }

  // ---------- eksport tabeli (bez wartości) ----------
  P.cookieRows = function cookieRows() {
    const c = P.cookiesFor();
    return c ? K().redact(c.analysis.rows).map((r) => ({ name: r.name, domain: r.domain, path: r.path || '', expires: expiresText(r), secure: r.secure === null ? '' : r.secure ? t('yes') : t('no'), httpOnly: r.source === 'api' ? (r.httpOnly ? t('yes') : t('no')) : '', sameSite: r.sameSite ? t(SAMESITE_KEYS[r.sameSite]) : '', size: r.size, party: t(r.first ? 'partyFirst' : 'partyThird'), category: t(CAT_KEYS[r.category]), vendor: r.vendor, issues: (c.analysis.rows.find((x) => x.key === r.key).findings || []).map((f) => t(f.msgKey, ...f.params)).join(' · ') })) : [];
  };
  P.cookieJson = function cookieJson() {
    const c = P.cookiesFor();
    return c ? { url: IonSEO.NetRecords ? IonSEO.NetRecords.redactUrl(c.url) : c.url, source: c.source, readAt: new Date(c.at).toISOString(), listVersion: c.analysis.listVersion, listDate: c.analysis.listDate, counts: c.analysis.counts, headerBytes: c.analysis.headerBytes, findings: c.analysis.findings, cookies: K().redact(c.analysis.rows) } : null;
  };

  P.views.cookies = {
    render() {
      P.show(els.cookiesPlaceholder, false);
      P.show(els.cookiesResults, true);
      render();
      if (state.view === 'cookies' && !P.cookiesFor()) P.cookiesLoad();
    },
    clear() {
      state.cookies = null;
      revealed.clear();
      closeForm();
      P.show(els.cookiesPlaceholder, true);
      P.show(els.cookiesResults, false);
      for (const k of ['ckiStatus', 'ckiManageStatus']) els[k].textContent = '';
      for (const k of ['ckiConfirm', 'ckiImportConfirm', 'cleanConfirm']) els[k].textContent = '';
    },
    onShow() {
      if (state.analysis && !P.cookiesFor()) P.cookiesLoad();
      else render();
    },
  };

  P.bindCookiesEvents = function bindCookiesEvents() {
    Object.assign(els, {
      cookiesPlaceholder: P.qs('#cookies-placeholder'),
      cookiesResults: P.qs('#cookies-results'),
      ckiPerm: P.qs('#cki-perm'),
      ckiMode: P.qs('#cki-mode'),
      ckiStatus: P.qs('#cki-status'),
      ckiChips: P.qs('#cki-chips'),
      ckiFindings: P.qs('#cki-findings'),
      ckiFilter: P.qs('#cki-filter'),
      btnCkiAdd: P.qs('#btn-cki-add'),
      ckiTable: P.qs('#cki-table'),
      ckiForm: P.qs('#cki-form'),
      ckiListNote: P.qs('#cki-list-note'),
      btnCkiClear: P.qs('#btn-cki-clear'),
      ckiConfirm: P.qs('#cki-confirm'),
      ckiUndo: P.qs('#cki-undo'),
      ckiUndoText: P.qs('#cki-undo-text'),
      btnCkiExport: P.qs('#btn-cki-export'),
      ckiImportFile: P.qs('#cki-import-file'),
      ckiImportConfirm: P.qs('#cki-import-confirm'),
      ckiManageStatus: P.qs('#cki-manage-status'),
      btnCleanRun: P.qs('#btn-clean-run'),
      cleanConfirm: P.qs('#clean-confirm'),
      cleanStatus: P.qs('#clean-status'),
      cleanCompare: P.qs('#clean-compare'),
      btnCleanRestore: P.qs('#btn-clean-restore'),
    });
    for (const f of FILTERS) {
      const o = P.el('option', null, t(FILTER_KEYS[f]));
      o.value = f;
      els.ckiFilter.appendChild(o);
    }
    els.ckiFilter.addEventListener('change', () => state.cookies && renderTable(state.cookies));
    P.bindBusy(P.qs('#btn-cki-read'), () => reload());
    // Prośba o `cookies` (+ zgoda na domenę karty, bez której chrome.cookies nic nie zwróci) — w geście.
    P.qs('#btn-cki-perm').addEventListener('click', () =>
      P.optPerm.request(PERM, P.tabOrigins()).then(async (ok) => {
        els.ckiStatus.textContent = t(ok ? 'permGranted' : 'permDenied', PERM);
        if (ok) await reload();
      }),
    );
    els.btnCkiAdd.addEventListener('click', () => openForm(null));
    P.bindBusy(els.btnCkiClear, () => P.cookiesClearDomain());
    P.bindBusy(P.qs('#btn-cki-undo'), () => P.cookiesUndo());
    P.qs('#btn-cki-undo-drop').addEventListener('click', async () => {
      await P.cookieUndoDrop();
      els.ckiManageStatus.textContent = t('ckiUndoDropped');
      await renderUndo();
    });
    P.bindBusy(els.btnCkiExport, () => P.cookiesExportJson());
    els.ckiImportFile.addEventListener('change', async () => {
      const file = els.ckiImportFile.files && els.ckiImportFile.files[0];
      els.ckiImportFile.value = '';
      if (!file) return;
      if (file.size > MAX_IMPORT_BYTES) {
        els.ckiManageStatus.textContent = t('ckiImportTooBig');
        return;
      }
      await P.cookiesImportText(await file.text());
    });
    P.bindBusy(els.btnCleanRun, () => P.cleanRun());
    P.bindBusy(els.btnCleanRestore, () => P.cleanRestore());
  };
})();
