/*
 * Ion SEO — zakładka „Linki”: tabela linków z filtrami (F-LNK-01),
 * podświetlenia na stronie (F-LNK-03), anchory (F-LNK-04), linki
 * niecrawlowalne i pseudo-linki (F-LNK-05) oraz raport zduplikowanych
 * targetów (F-LNK-07) z podświetleniem wystąpień grupy. Statusy celów
 * (F-LNK-02, v0.4.0): popup/modules/linkStatus.js.
 */
(function () {
  const P = window.IonPanel;
  const { els, t, state } = P;

  P.GROUP_VIEWS.links = 'links';
  P.GROUP_VIEWS.duplicates = 'links';

  const KIND_KEYS = {
    internal: 'linkKindInternal', external: 'linkKindExternal', other: 'linkKindOther',
    'no-href': 'linkKindNoHref', javascript: 'linkKindJavascript', hash: 'linkKindHash', pseudo: 'linkKindPseudo',
  };
  const PSEUDO_KEYS = { 'role-link': 'pseudoRoleLink', 'data-href': 'pseudoDataHref', onclick: 'pseudoOnclick' };
  const FLAG_KEYS = { diffAnchors: 'dupFlagDiffAnchors', mixedRel: 'dupFlagMixedRel', multiMain: 'dupFlagMultiMain', variants: 'dupFlagVariants' };

  // Filtry tabeli: id → predykat na wierszu (link albo pseudo-link).
  const FILTERS = {
    all: () => true,
    internal: (r) => r.kind === 'internal',
    external: (r) => r.kind === 'external',
    other: (r) => r.kind === 'other',
    uncrawlable: (r) => r.kind === 'pseudo' || !r.crawlable,
    nofollow: (r) => r.nofollow,
    sponsored: (r) => r.sponsored,
    ugc: (r) => r.ugc,
    empty: (r) => r.kind !== 'pseudo' && (r.kind === 'internal' || r.kind === 'external') && !r.anchor,
    image: (r) => r.anchorType === 'image',
    duplicates: (r) => r.dupCount > 1,
    generic: (r) => state.analysis && P.part(state.analysis, 'links').genericIds.includes(r.id),
  };

  // Podświetlenia (F-LNK-03): grupa → [predykat, kind koloru, klucz etykiety]
  const HIGHLIGHTS = {
    nofollow: [(r) => r.nofollow, 'nofollow', 'hlNofollow'],
    internal: [(r) => r.kind === 'internal', 'internal', 'hlInternal'],
    external: [(r) => r.kind === 'external', 'external', 'hlExternal'],
    noanchor: [FILTERS.empty, 'noanchor', 'hlNoAnchor'],
    uncrawlable: [FILTERS.uncrawlable, 'uncrawlable', 'hlUncrawlable'],
    // v0.4.0: zepsute = cel z błędem po „Sprawdź statusy” (F-LNK-02).
    broken: [(r) => P.linkStatusBrokenIds().has(r.id), 'broken', 'hlBroken'],
  };

  let table = null;

  function allRows(a) {
    return P.part(a, 'links').links.concat(P.part(a, 'links').pseudo);
  }

  function kindLabel(r) {
    if (r.kind === 'pseudo') return `${t(KIND_KEYS.pseudo)} (${t(PSEUDO_KEYS[r.reason])})`;
    return t(KIND_KEYS[r.kind]);
  }

  function anchorLabel(r) {
    if (r.kind === 'pseudo') return r.text || t('valueEmpty');
    if (r.anchor) return r.anchorType === 'image' ? `🖼 ${r.anchor}` : r.anchor;
    return r.anchorType === 'image' ? `🖼 ${t('valueNoAlt')}` : t('valueEmpty');
  }

  const COLUMNS = [
    { labelKey: 'colAnchor', value: anchorLabel, cls: 'ion-col-text', role: 'primary' },
    { labelKey: 'colUrl', value: (r) => (r.kind === 'pseudo' ? r.value : r.abs || r.href || '—'), cls: 'ion-col-url', role: 'secondary' },
    { labelKey: 'colKind', value: kindLabel, role: 'badge' },
    { labelKey: 'colRel', value: (r) => (r.rel || []).join(' ') },
    { labelKey: 'colSection', value: (r) => r.section },
    { labelKey: 'colDup', value: (r) => (r.dupCount > 1 ? `×${r.dupCount}` : '') },
    // F-LNK-01: pochodzenie SSR/CSR (puste, dopóki nie ma analizy SSR vs CSR).
    { labelKey: 'colOrigin', value: (r) => (P.ssrItem(r.id) ? P.originShort(P.ssrItem(r.id).origin) : '') },
  ];

  function applyFilters() {
    const a = state.analysis;
    if (!a || !table) return;
    const f = FILTERS[els.linksFilter.value] || FILTERS.all;
    const section = els.linksSection.value;
    const q = els.linksSearch.value.trim().toLowerCase();
    const rows = allRows(a).filter((r) => f(r) && (section === 'all' || r.section === section) && (!q || `${r.anchor || r.text || ''} ${r.abs || r.href || r.value || ''}`.toLowerCase().includes(q)));
    table.setRows(rows);
    els.linksCount.textContent = t('linksShown', rows.length, allRows(a).length);
  }

  function renderSummary(a) {
    const s = P.part(a, 'links').summary;
    els.linksChips.textContent = '';
    // [klucz, liczba, filtr tabeli] — chip = filtr (DN-04)
    const chips = [
      ['chipTotal', s.total, 'all'], ['linkKindInternal', s.internal, 'internal'], ['linkKindExternal', s.external, 'external'], ['linkKindOther', s.other, 'other'],
      ['chipUncrawlable', s.uncrawlable, 'uncrawlable'], ['nofollow', s.nofollow, 'nofollow'], ['sponsored', s.sponsored, 'sponsored'], ['ugc', s.ugc, 'ugc'],
      ['chipEmptyAnchor', s.emptyAnchor, 'empty'], ['chipDuplicates', s.duplicates, 'duplicates'],
    ];
    P.filterChips(els.linksChips, chips.map(([key, n, filter]) => ({ text: `${['nofollow', 'sponsored', 'ugc'].includes(key) ? key : t(key)}: ${n}`, count: n, filter })), els.linksFilter);
    updateHlCounts(a);
  }

  // DN-05: liczba elementów w każdej opcji podświetlenia, puste wyłączone.
  function updateHlCounts(a) {
    const rows = allRows(a);
    const counts = {};
    for (const [k, [pred]] of Object.entries(HIGHLIGHTS)) counts[k] = rows.filter(pred).length;
    P.updateHlSelect(els.linksHlKind, counts, els.btnLinksHighlight);
  }

  function renderAnchors(a) {
    els.linksAnchors.textContent = '';
    if (!P.part(a, 'links').topAnchors.length) {
      els.linksAnchors.appendChild(P.el('p', 'ion-muted', t('anchorsNone')));
      return;
    }
    const tbl = P.el('table', 'ion-table');
    const head = P.el('tr');
    for (const k of ['colAnchor', 'colCount', 'linkKindInternal', 'linkKindExternal']) head.appendChild(P.el('th', null, t(k)));
    tbl.appendChild(head);
    for (const e of P.part(a, 'links').topAnchors) {
      const tr = P.el('tr');
      for (const v of [e.anchor, e.count, e.internal, e.external]) tr.appendChild(P.el('td', null, v));
      tbl.appendChild(tr);
    }
    // v1.4.1 (U-01): w opakowaniu z własnym przewijaniem (przy 280–320 px wystawała poza panel).
    const wrap = P.el('div', 'ion-table-wrap');
    wrap.appendChild(tbl);
    els.linksAnchors.appendChild(wrap);
  }

  // ---------- F-LNK-07: duplikaty targetów ----------

  /*
   * v1.4.1 (U-06, D-156): domyślnie tylko grupy z flagą (różne anchory,
   * sprzeczny rel, wiele w treści głównej, warianty adresu). Grupy bez flag —
   * typowe powtórzenia menu / stopki z tym samym anchorem — jednym zdaniem z
   * przyciskiem „Pokaż”. Wystąpienia zwinięte; po DUP_PAGE grup „Pokaż więcej”.
   */
  const DUP_PAGE = 20;
  let dupLimit = DUP_PAGE;
  const flagged = (g) => Object.values(g.flags).some(Boolean);
  function groupMatches(g) {
    const flag = els.dupFilter.value;
    return flag === 'all' || (flag === 'flagged' ? flagged(g) : g.flags[flag]);
  }

  function renderDuplicates(a, keepLimit) {
    const box = els.dupList;
    box.textContent = '';
    if (!keepLimit) dupLimit = DUP_PAGE;
    const byId = new Map(P.part(a, 'links').links.map((l) => [l.id, l]));
    const all = P.part(a, 'links').duplicateGroups;
    const groups = all.filter(groupMatches);
    els.dupCount.textContent = t('dupGroupsShown', groups.length, all.length);
    const typical = els.dupFilter.value === 'flagged' ? all.filter((g) => !flagged(g)).length : 0;
    const showTypical = () => {
      if (!typical) return;
      const p = P.el('p', 'ion-muted ion-dup-typical', t('dupTypicalHidden', typical));
      const btn = P.el('button', 'ion-btn secondary ion-btn-small', t('dupShowAll'));
      P.tip(btn, 'tipShowMore');
      btn.type = 'button';
      btn.addEventListener('click', () => {
        els.dupFilter.value = 'all';
        renderDuplicates(a);
      });
      p.append(' ', btn);
      box.appendChild(p);
    };
    if (!groups.length) {
      box.appendChild(P.el('p', 'ion-muted', t(typical ? 'dupNoneFlagged' : 'dupNone')));
      showTypical();
      return;
    }
    for (const g of groups.slice(0, dupLimit)) {
      const card = P.el('div', 'ion-dup');
      const head = P.el('div', 'ion-dup-head');
      head.appendChild(P.el('span', 'ion-dup-key ion-wrap-anywhere', g.key));
      head.appendChild(P.el('span', 'ion-chip', `×${g.count}`));
      head.appendChild(P.el('span', 'ion-badge', t(KIND_KEYS[g.kind])));
      for (const [flag, key] of Object.entries(FLAG_KEYS)) if (g.flags[flag]) head.appendChild(P.el('span', `ion-badge ${flag === 'mixedRel' ? 'err' : 'warn'}`, t(key)));
      card.appendChild(head);
      const dl = P.el('dl', 'ion-dl ion-wrap-anywhere');
      const rows = [
        ['dupAnchors', g.anchors.map((x) => `${x.anchor || t('valueEmpty')} ×${x.count}`).join(' · ')],
        ['dupSections', Object.entries(g.sections).map(([k, n]) => `${k} ×${n}`).join(' · ')],
        ['dupRels', g.rels.map((r) => r || 'follow').join(' · ')],
        ['dupVariants', g.variants.join(' · ')],
      ];
      for (const [k, v] of rows) dl.append(P.el('dt', null, t(k)), P.el('dd', null, v));
      card.appendChild(dl);
      const actions = P.el('div', 'ion-actions');
      const hl = P.el('button', 'ion-btn secondary', t('dupHighlight'));
      P.tip(hl, 'tipDupHighlight');
      hl.type = 'button';
      hl.addEventListener('click', async () => {
        const res = await P.highlight('duplicates', g.ids.map((id, i) => ({ id, label: `${i + 1}/${g.count}`, kind: g.flags.mixedRel ? 'nofollow' : 'external', title: g.key })));
        els.linksStatus.textContent = res && res.ok ? t('highlightShown', res.shown) : t('highlightFailed');
        if (res && res.ok) await P.scrollToElement(g.ids[0]);
      });
      actions.appendChild(hl);
      card.appendChild(actions);
      const occ = P.el('details', 'ion-dup-occ-wrap');
      occ.appendChild(P.el('summary', null, t('dupOccurrences', g.count)));
      const ul = P.el('ul', 'ion-dup-occ');
      for (const id of g.ids) {
        const l = byId.get(id);
        const li = P.el('li', null, `${anchorLabel(l)} — ${l.section}${l.rel.length ? ` · ${l.rel.join(' ')}` : ''} · ${l.abs}`);
        li.dataset.elId = id;
        li.title = t('rowScrollToElement');
        P.makeClickable(li, () => P.scrollToElement(id));
        ul.appendChild(li);
      }
      occ.appendChild(ul);
      card.appendChild(occ);
      box.appendChild(card);
    }
    if (groups.length > dupLimit) {
      const more = P.el('button', 'ion-btn secondary', t('dupShowMore', groups.length - dupLimit));
      P.tip(more, 'tipShowMore');
      more.type = 'button';
      more.addEventListener('click', () => {
        dupLimit += DUP_PAGE;
        renderDuplicates(a, true);
      });
      box.appendChild(more);
    }
    showTypical();
  }

  async function toggleHighlight() {
    const a = state.analysis;
    if (!a) return;
    if (state.highlighted === 'links') {
      await P.clearHighlight();
      return;
    }
    const [pred, kind, labelKey] = HIGHLIGHTS[els.linksHlKind.value];
    const items = allRows(a).filter(pred).map((r) => ({ id: r.id, label: t(labelKey), kind, title: r.abs || r.value || '' }));
    const res = await P.highlight('links', items);
    els.linksStatus.textContent = res && res.ok ? t('highlightShown', res.shown) : t('highlightFailed');
  }

  function setToggle(on) {
    els.btnLinksHighlight.textContent = on ? t('btnHighlightOff') : t('btnHighlightOn');
    els.btnLinksHighlight.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  P.views.links = {
    render(a) {
      P.show(els.linksPlaceholder, false);
      P.show(els.linksResults, true);
      renderSummary(a);
      P.renderFindings(els.linksFindings, P.part(a, 'links').findings);
      table = P.createTable({ container: els.linksTable, columns: COLUMNS, rowId: (r) => r.id, onRowClick: (r) => P.scrollToElement(r.id), rowClass: (r) => (r.kind === 'pseudo' || !r.crawlable ? 'ion-row-warn' : '') });
      applyFilters();
      renderAnchors(a);
      renderDuplicates(a);
      els.linksTruncated.textContent = a.scan.truncated.links ? t('truncatedList', P.part(a, 'links').links.length) : '';
      els.linksStatus.textContent = '';
      P.linkStatusView.render();
    },
    // Po zakończeniu statusów: odśwież aktywne podświetlenie „zepsute”.
    refreshHighlight() {
      if (state.analysis) updateHlCounts(state.analysis);
      if (state.highlighted === 'links' && els.linksHlKind.value === 'broken') {
        state.highlighted = null;
        toggleHighlight();
      }
    },
    clear() {
      P.show(els.linksPlaceholder, true);
      P.show(els.linksResults, false);
      table = null;
    },
    onHighlight: (group) => setToggle(group === 'links'),
    reveal(id, group) {
      if (group === 'links' && table) {
        els.linksFilter.value = 'all';
        els.linksSection.value = 'all';
        els.linksSearch.value = '';
        applyFilters();
        table.reveal(id);
      }
    },
  };

  P.bindLinksEvents = function bindLinksEvents() {
    els.linksFilter.addEventListener('change', applyFilters);
    els.linksSection.addEventListener('change', applyFilters);
    els.linksSearch.addEventListener('input', applyFilters);
    els.btnLinksHighlight.addEventListener('click', toggleHighlight);
    els.linksHlKind.addEventListener('change', () => {
      if (state.highlighted === 'links') {
        state.highlighted = null;
        toggleHighlight();
      }
    });
    els.dupFilter.addEventListener('change', () => state.analysis && renderDuplicates(state.analysis));
    els.dupIgnoreTracking.addEventListener('change', () => {
      state.ignoreTracking = els.dupIgnoreTracking.checked;
      const a = state.analysis;
      if (!a) return;
      P.rebuildAnalysis();
    });
  };
})();
