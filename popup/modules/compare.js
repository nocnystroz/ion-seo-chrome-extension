/*
 * Ion SEO — v1.5.0 widok Raport → „Porównanie” (F-02 b, F-07, D-175):
 * dwie migawki (albo migawka i bieżąca analiza) obok siebie. Ten sam adres =
 * „przed / po wdrożeniu” (zmiany title, meta, nagłówków, canonical, schema,
 * wynik na wspólnych regułach, naprawione / pogorszone reguły); różne adresy =
 * „dwa adresy” (moja strona vs konkurent, produkcja vs staging, PL vs EN).
 * Bez żądań i bez nowych uprawnień — porównuje zapisane skróty
 * (shared/compare.js). Eksport: raport do druku / .html / .md / .xlsx.
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state } = P;
  const C = () => IonSEO.Compare;
  const CURRENT = 'current';
  const STATUS_KEYS = { unchanged: 'cmpSame', changed: 'cmpChanged', added: 'cmpAdded', removed: 'cmpRemoved' };
  const RULE_ST = { pass: 'auditPass', warn: 'auditWarn', fail: 'auditFail' };

  let snaps = [];
  let last = null;

  function hostPath(u) {
    try {
      const x = new URL(u);
      return `${x.hostname}${x.pathname}`;
    } catch {
      return String(u || '');
    }
  }

  function optionLabel(s) {
    return `${new Date(s.at).toLocaleString()} · ${hostPath(s.url)} · ${t('snapScore', s.auditScore === null || s.auditScore === undefined ? '—' : s.auditScore)}`;
  }

  // Listy wyboru: wszystkie migawki (dowolny adres) + „bieżąca analiza” po stronie B.
  P.renderCompareOptions = async function renderCompareOptions() {
    if (!els.cmpA) return [];
    snaps = (await IonSEO.History.list()).sort((x, y) => y.at - x.at);
    const keepA = els.cmpA.value;
    const keepB = els.cmpB.value;
    for (const sel of [els.cmpA, els.cmpB]) sel.textContent = '';
    const cur = document.createElement('option');
    cur.value = CURRENT;
    cur.textContent = t('cmpCurrent');
    els.cmpB.appendChild(cur);
    for (const s of snaps) {
      for (const sel of [els.cmpA, els.cmpB]) {
        const o = document.createElement('option');
        o.value = s.id;
        o.textContent = optionLabel(s);
        sel.appendChild(o);
      }
    }
    // Domyślnie: A = najnowsza migawka bieżącego adresu (inaczej najnowsza w ogóle), B = bieżąca analiza.
    const curUrl = state.analysis ? IonSEO.Canonical.noHash(state.analysis.scan.url) : '';
    const sameUrl = snaps.find((s) => s.url === IonSEO.NetRecords.redactUrl(curUrl));
    if (keepA && snaps.some((s) => s.id === keepA)) els.cmpA.value = keepA;
    else if (sameUrl) els.cmpA.value = sameUrl.id;
    if (keepB && (keepB === CURRENT || snaps.some((s) => s.id === keepB))) els.cmpB.value = keepB;
    else els.cmpB.value = CURRENT;
    els.btnCmpRun.disabled = !snaps.length;
    els.cmpStatus.textContent = snaps.length ? '' : t('cmpNeedSnapshot');
    return snaps;
  };

  function pick(id) {
    if (id === CURRENT) return P.snapshotCurrent();
    return snaps.find((s) => s.id === id) || null;
  }

  function fmtScalar(key, v) {
    if (key === 'url' || key === 'headingCounts') return v === null || v === undefined || v === '' ? '—' : String(v);
    return P.snapFmtValue(key, v);
  }

  // Wartość pola listy po jednej stronie (pełna lista — tryb „dwa adresy”).
  function fmtList(key, list) {
    const l = list || [];
    return l.length ? l.map((x) => P.snapFmtItem(key, x)).join('\n') : '—';
  }

  function ruleName(id) {
    const r = IonSEO.AuditRules.RULES.find((x) => x.id === id);
    if (!r) return id;
    const th = P.thresholds();
    return t(r.titleKey, ...(r.params ? r.params(th) : []));
  }

  /*
   * Wynik porównania w postaci niezależnej od DOM (też do eksportu i testów):
   * { mode, a, b, audit, rules, rows:[{key, label, status, statusLabel, a, b, words?}] }
   */
  P.compareData = function compareData(a, b) {
    const mode = C().mode(a, b);
    const rows = C().rows(a, b).map((r) => {
      const label = t(P.SNAP_KEYS[r.key]);
      let av;
      let bv;
      if (r.kind === 'list') {
        if (mode === 'before-after') {
          av = r.removed.length ? r.removed.map((x) => `− ${P.snapFmtItem(r.key, x)}`).join('\n') : r.status === 'unchanged' ? fmtList(r.key, r.before) : '—';
          bv = r.added.length ? r.added.map((x) => `+ ${P.snapFmtItem(r.key, x)}`).join('\n') : r.status === 'unchanged' ? t('cmpSame') : '—';
        } else {
          av = fmtList(r.key, r.before);
          bv = fmtList(r.key, r.after);
        }
      } else {
        av = fmtScalar(r.key, r.before);
        bv = fmtScalar(r.key, r.after);
      }
      // Diff słowo po słowie tylko „przed / po” — przy dwóch różnych adresach to zwykłe dwie wartości obok siebie.
      return { key: r.key, kind: r.kind, label, status: r.status, statusLabel: t(STATUS_KEYS[r.status]), a: av, b: bv, words: mode === 'before-after' ? r.words || null : null };
    });
    const ac = C().audit(a, b);
    const rl = C().rules(a, b);
    return { mode, a: { url: a.url, at: a.at, current: !a.id }, b: { url: b.url, at: b.at, current: !b.id }, audit: ac, rules: rl, rows };
  };

  function sideLabel(s) {
    return s.current ? t('cmpCurrent') : `${new Date(s.at).toLocaleString()} · ${hostPath(s.url)}`;
  }

  function auditLine(d) {
    const ac = d.audit;
    if (!ac.known) return t('snapAuditUnknownScope');
    if (!ac.common) return t('snapAuditNoCommon');
    return t('snapAuditCommon', ac.common, ac.before, ac.after) + (ac.sameScope ? '' : ` ${t('snapScopeDiffers')}`);
  }

  function ruleLines(list) {
    return list.map((x) => `${ruleName(x.id)}: ${t(RULE_ST[x.before])} → ${t(RULE_ST[x.after])}`);
  }

  function wordCells(words) {
    // Diff słowo po słowie: <del> / <ins> + znaki „−” „+” dla czytnika ekranu i druku bez kolorów.
    const before = P.el('div', 'ion-cmp-words');
    const after = P.el('div', 'ion-cmp-words');
    for (const w of words) {
      if (w.op === 'eq') {
        before.appendChild(document.createTextNode(w.text));
        after.appendChild(document.createTextNode(w.text));
      } else if (w.op === 'del') before.appendChild(P.el('del', null, w.text));
      else after.appendChild(P.el('ins', null, w.text));
    }
    return [before, after];
  }

  function render(d) {
    const box = els.cmpOutput;
    box.textContent = '';
    box.appendChild(P.el('p', 'ion-muted', d.mode === 'before-after' ? t('cmpModeBeforeAfter', hostPath(d.a.url)) : t('cmpModePair')));
    box.appendChild(P.el('p', 'ion-muted', `A: ${sideLabel(d.a)} · B: ${sideLabel(d.b)}`));
    box.appendChild(P.el('p', `ion-finding ${!d.audit.known || !d.audit.sameScope ? 'warning' : 'info'} ion-cmp-audit`, auditLine(d)));
    if (d.rules.known && (d.rules.fixed.length || d.rules.regressed.length)) {
      for (const [list, key, cls] of [[d.rules.fixed, 'cmpFixed', 'info'], [d.rules.regressed, 'cmpRegressed', 'warning']]) {
        if (!list.length) continue;
        const det = P.el('details', `ion-cmp-rules ion-cmp-${key}`);
        det.appendChild(P.el('summary', `ion-finding ${cls}`, t(key, list.length)));
        const ul = P.el('ul', 'ion-findings');
        for (const line of ruleLines(list)) ul.appendChild(P.el('li', null, line));
        det.appendChild(ul);
        box.appendChild(det);
      }
    }
    const only = d.mode === 'before-after' && els.cmpOnlyChanges.checked;
    const rows = only ? d.rows.filter((r) => r.status !== 'unchanged') : d.rows;
    if (!rows.length) {
      box.appendChild(P.el('p', 'ion-finding info', t('snapNoChanges')));
      return;
    }
    const wrap = P.el('div', 'ion-table-wrap');
    const tbl = P.el('table', 'ion-table ion-cmp-table');
    const head = P.el('tr');
    for (const k of ['colField', 'cmpColA', 'cmpColB']) head.appendChild(P.el('th', null, t(k)));
    tbl.appendChild(head);
    for (const r of rows) {
      const tr = P.el('tr', r.status === 'unchanged' ? '' : 'ion-row-warn');
      tr.dataset.key = r.key;
      const th = P.el('td', null, r.label);
      if (r.status !== 'unchanged') th.appendChild(P.el('span', 'ion-muted ion-block', r.statusLabel));
      tr.appendChild(th);
      if (r.words) {
        const [x, y] = wordCells(r.words);
        const ta = P.el('td', 'ion-col-text');
        const tb = P.el('td', 'ion-col-text');
        ta.appendChild(x);
        tb.appendChild(y);
        tr.append(ta, tb);
      } else {
        tr.appendChild(P.el('td', 'ion-col-text', r.a));
        tr.appendChild(P.el('td', 'ion-col-text', r.b));
      }
      tbl.appendChild(tr);
    }
    wrap.appendChild(tbl);
    box.appendChild(wrap);
  }

  P.compareRun = function compareRun() {
    const a = pick(els.cmpA.value);
    const b = pick(els.cmpB.value);
    if (!a || !b) {
      els.cmpStatus.textContent = t(!b && els.cmpB.value === CURRENT ? 'needAnalysis' : 'cmpNeedSnapshot');
      return null;
    }
    if (a === b || (a.id && a.id === b.id)) {
      els.cmpStatus.textContent = t('cmpSameSnapshot');
      return null;
    }
    last = P.compareData(a, b);
    render(last);
    P.show(els.cmpExport, true);
    els.cmpStatus.textContent = t('cmpDone', last.rows.filter((r) => r.status !== 'unchanged').length, last.rows.length);
    return last;
  };

  // ---------- eksport (dane w formacie raportu: ten sam generator HTML / MD) ----------
  P.compareReportData = function compareReportData(d) {
    d = d || last;
    if (!d) return null;
    const now = new Date();
    const labels = {
      heading: d.mode === 'before-after' ? t('cmpReportHeadingBA') : t('cmpReportHeadingPair'),
      url: t('rpUrl'), pageTitle: t('rpPageTitle'), generated: t('rpGenerated'), none: t('rpNone'), footer: t('rpFooter'),
      colField: t('colField'), colValue: t('colValue'), preparedBy: t('rpPreparedBy'), preparedFor: t('rpPreparedFor'), comment: t('rpComment'), logoAlt: t('rpLogoAlt'),
    };
    const brand = state.reportBrand || {};
    const sections = [];
    const brief = [[t('cmpColA'), sideLabel(d.a)], [t('cmpColB'), sideLabel(d.b)], [t('cmpAuditRow'), auditLine(d)]];
    if (d.rules.known) {
      brief.push([t('cmpFixedRow'), ruleLines(d.rules.fixed).join('\n') || '—']);
      brief.push([t('cmpRegressedRow'), ruleLines(d.rules.regressed).join('\n') || '—']);
    }
    sections.push({ title: t('cmpSummaryTitle'), columns: [t('colField'), t('colValue')], rows: brief, widths: ['28%', '72%'] });
    sections.push({ title: t('cmpTableTitle'), columns: [t('colField'), t('cmpColA'), t('cmpColB'), t('colStatus')], rows: d.rows.map((r) => [r.label, r.a, r.b, r.statusLabel]), widths: ['18%', '35%', '35%', '12%'] });
    return {
      meta: { version: chrome.runtime.getManifest().version, generatedAt: now.toISOString(), generatedLocal: now.toLocaleString(), url: d.mode === 'before-after' ? d.a.url : `${d.a.url} ↔ ${d.b.url}`, title: '', lang: IonSEO.getLang(), fileLabel: t('fileCompare') },
      labels,
      header: { contractor: brand.contractor || '', logo: brand.logo || null, client: els.reportClient ? els.reportClient.value.trim().slice(0, 160) : '', comment: '' },
      sections,
    };
  };

  P.compareSheets = function compareSheets(d) {
    d = d || last;
    if (!d) return [];
    const cols = [{ key: 'field', label: t('colField') }, { key: 'a', label: t('cmpColA') }, { key: 'b', label: t('cmpColB') }, { key: 'status', label: t('colStatus') }];
    const ruleCols = [{ key: 'rule', label: t('rpColRule') }, { key: 'before', label: t('snapBefore') }, { key: 'after', label: t('snapAfter') }];
    const ruleRows = d.rules.known ? d.rules.fixed.concat(d.rules.regressed).map((x) => ({ rule: ruleName(x.id), before: t(RULE_ST[x.before]), after: t(RULE_ST[x.after]) })) : [];
    return [
      { name: t('cmpTableTitle'), columns: cols, rows: d.rows.map((r) => ({ field: r.label, a: r.a, b: r.b, status: r.statusLabel })) },
      { name: t('cmpRulesSheet'), columns: ruleCols, rows: ruleRows },
    ];
  };

  function fileBase() {
    const host = last ? hostPath(last.a.url).split('/')[0] : 'strona';
    return IonSEO.Export.filenameBase(host, t('fileCompare'));
  }

  P.bindCompareEvents = function bindCompareEvents() {
    if (!els.btnCmpRun) return;
    els.btnCmpRun.addEventListener('click', () => P.compareRun());
    els.cmpOnlyChanges.addEventListener('change', () => last && render(last));
    els.btnCmpOpen.addEventListener('click', () => {
      const data = P.compareReportData();
      if (data) P.reportOpen(data);
    });
    els.btnCmpHtml.addEventListener('click', () => {
      const data = P.compareReportData();
      if (data) IonSEO.ReportHtml.downloadHtml(data, fileBase()).then(() => (els.cmpStatus.textContent = t('rpSaved')));
    });
    els.btnCmpMd.addEventListener('click', () => {
      const data = P.compareReportData();
      if (data) IonSEO.Export.downloadMarkdown(IonSEO.ReportHtml.markdown(data), fileBase());
    });
    els.btnCmpXlsx.addEventListener('click', () => {
      if (last) IonSEO.Export.exportXlsx(P.compareSheets(), fileBase());
    });
  };
})();
