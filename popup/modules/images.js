/*
 * Ion SEO — zakładka „Obrazy”: tabela obrazów (F-IMG-01), podświetlenia
 * (F-IMG-02) i — na żądanie — obrazy z CSS background-image (F-IMG-03).
 * Panel NIE pokazuje miniatur: wczytanie obrazu w panelu byłoby nowym
 * żądaniem do serwera (D-23).
 */
(function () {
  const P = window.IonPanel;
  const { els, t, state } = P;

  P.GROUP_VIEWS.images = 'images';

  const ISSUE_KEYS = { 'no-alt': 'imgIssueNoAlt', broken: 'imgIssueBroken', oversized: 'imgIssueOversized', heavy: 'imgIssueHeavy', 'no-dims': 'imgIssueNoDims', 'lazy-js': 'imgIssueLazyJs' };
  const HIGHLIGHTS = { noalt: 'no-alt', broken: 'broken', oversized: 'oversized', heavy: 'heavy' };
  const FILTERS = {
    all: () => true,
    'no-alt': (i) => i.issues.includes('no-alt'),
    'empty-alt': (i) => i.alt === '',
    broken: (i) => i.issues.includes('broken'),
    oversized: (i) => i.issues.includes('oversized'),
    heavy: (i) => i.issues.includes('heavy'),
    'no-dims': (i) => i.issues.includes('no-dims'),
    lazy: (i) => i.loading === 'lazy' || i.issues.includes('lazy-js'),
  };

  let table = null;

  const kb = (bytes) => (typeof bytes === 'number' ? `${Math.round(bytes / 102.4) / 10} KB` : t('valueUnknown'));
  const dims = (w, h) => (w || h ? `${w}×${h}` : '—');

  const COLUMNS = [
    { labelKey: 'colImage', value: (i) => i.currentSrc || i.abs || i.lazySrc || '—', cls: 'ion-col-url', role: 'secondary' },
    { labelKey: 'colAlt', value: (i) => (i.alt === null ? t('valueMissing') : i.alt === '' ? t('altEmptyDecorative') : i.alt), cls: 'ion-col-text', role: 'primary' },
    { labelKey: 'colFormat', value: (i) => i.format || '—' },
    { labelKey: 'colNatural', value: (i) => dims(i.naturalW, i.naturalH) },
    { labelKey: 'colRendered', value: (i) => dims(i.renderedW, i.renderedH) },
    { labelKey: 'colWeight', value: (i) => kb(i.bytes) },
    { labelKey: 'colLoading', value: (i) => i.loading || '—' },
    { labelKey: 'colIssues', value: (i) => i.issues.map((x) => t(ISSUE_KEYS[x])).join(', '), role: 'badge' },
  ];

  function applyFilter() {
    const a = state.analysis;
    if (!a || !table) return;
    const rows = a.images.images.filter(FILTERS[els.imagesFilter.value] || FILTERS.all);
    table.setRows(rows);
    els.imagesCount.textContent = t('imagesShown', rows.length, a.images.images.length);
  }

  function renderSummary(a) {
    const s = a.images.summary;
    els.imagesChips.textContent = '';
    const chips = [['chipTotal', s.total], ['imgIssueNoAlt', s.noAlt], ['altEmptyDecorative', s.emptyAlt], ['imgIssueBroken', s.broken], ['imgIssueOversized', s.oversized], ['imgIssueHeavy', s.heavy], ['imgIssueNoDims', s.noDims], ['chipLazy', s.lazy]];
    const FILTER_OF = { chipTotal: 'all', imgIssueNoAlt: 'no-alt', altEmptyDecorative: 'empty-alt', imgIssueBroken: 'broken', imgIssueOversized: 'oversized', imgIssueHeavy: 'heavy', imgIssueNoDims: 'no-dims', chipLazy: 'lazy' };
    const opts = new Set([...els.imagesFilter.options].map((o) => o.value));
    P.filterChips(els.imagesChips, chips.map(([key, n]) => ({ text: `${t(key)}: ${n}`, count: n, filter: opts.has(FILTER_OF[key]) ? FILTER_OF[key] : null })), els.imagesFilter);
    const counts = {};
    for (const [k, issue] of Object.entries(HIGHLIGHTS)) counts[k] = a.images.images.filter((i) => i.issues.includes(issue)).length;
    counts.alttext = a.images.images.length;
    P.updateHlSelect(els.imagesHlKind, counts, els.btnImagesHighlight);
    els.imagesWeight.textContent = t('imagesWeight', kb(s.bytesTotal), s.bytesKnown, s.total);
  }

  async function toggleHighlight() {
    const a = state.analysis;
    if (!a) return;
    if (state.highlighted === 'images') {
      await P.clearHighlight();
      return;
    }
    const kind = els.imagesHlKind.value;
    if (kind === 'alttext') {
      const res = await P.highlight('images', P.altOverlayItems(a), { legend: altLegend(a) });
      els.imagesStatus.textContent = res && res.ok ? t('highlightShown', res.shown) : t('highlightFailed');
      return;
    }
    const issue = HIGHLIGHTS[kind];
    const items = a.images.images.filter((i) => i.issues.includes(issue)).map((i) => ({ id: i.id, label: t(ISSUE_KEYS[issue]), kind, title: i.currentSrc || i.abs }));
    const res = await P.highlight('images', items);
    els.imagesStatus.textContent = res && res.ok ? t('highlightShown', res.shown) : t('highlightFailed');
  }

  /*
   * v1.5.0 (F-12, D-181): tekst alt na obrazach (jak w Web Developer). Etykieta = treść alt
   * (nakładka przycina do 80 znaków, pełny tekst w podpowiedzi); brak alt — czerwona „brak alt”;
   * alt="" (dekoracyjny) — szara etykieta. Tylko DOM tej karty, bez sieci.
   */
  P.altOverlayItems = function altOverlayItems(a) {
    return a.images.images.map((i) => {
      if (i.alt === null) return { id: i.id, label: t('imgAltLabelMissing'), kind: 'noalt', title: `${t('imgAltLabelMissing')} · ${i.currentSrc || i.abs || ''}` };
      if (i.alt === '') return { id: i.id, label: t('imgAltLabelEmpty'), kind: 'altempty', title: `${t('altEmptyDecorative')} · ${i.currentSrc || i.abs || ''}` };
      return { id: i.id, label: t('imgAltLabel', i.alt), kind: 'alt', title: `alt: ${i.alt}` };
    });
  };

  function altLegend(a) {
    const imgs = a.images.images;
    const n = (f) => imgs.filter(f).length;
    return [
      ['alt', 'imgAltLegendText', n((i) => !!i.alt)],
      ['altempty', 'imgAltLegendEmpty', n((i) => i.alt === '')],
      ['noalt', 'imgAltLegendMissing', n((i) => i.alt === null)],
    ].filter(([, , c]) => c > 0).map(([kind, key, c]) => ({ kind, text: t(key, c) }));
  }

  function setToggle(on) {
    els.btnImagesHighlight.textContent = on ? t('btnHighlightOff') : t('btnHighlightOn');
    els.btnImagesHighlight.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  // F-IMG-03: getComputedStyle wszystkich elementów — tylko po kliknięciu.
  async function scanBackgrounds() {
    const a = state.analysis;
    if (!a) return;
    els.imagesBgStatus.textContent = t('bgScanning');
    const res = await P.sendToTab({ type: P.MSG.SCAN_BACKGROUNDS }, 0);
    if (!res || !res.ok) {
      els.imagesBgStatus.textContent = t('analyzeFailed');
      return;
    }
    a.scan.backgroundImages = res.backgrounds;
    a.images.background = res.backgrounds;
    renderBackgrounds(res.backgrounds);
  }

  function renderBackgrounds(bg) {
    els.imagesBgStatus.textContent = t('bgFound', bg.items.length) + (bg.truncated ? ` ${t('bgTruncated')}` : '');
    const tbl = P.createTable({
      container: els.imagesBgTable,
      columns: [
        { labelKey: 'colElement', value: (r) => r.tag },
        { labelKey: 'colImage', value: (r) => r.urls.join(' · '), cls: 'ion-col-url' },
        { labelKey: 'colWeight', value: (r) => kb(r.bytes) },
      ],
      rowId: (r) => r.id,
      onRowClick: (r) => P.scrollToElement(r.id),
    });
    tbl.setRows(bg.items);
  }

  P.views.images = {
    render(a) {
      P.show(els.imagesPlaceholder, false);
      P.show(els.imagesResults, true);
      renderSummary(a);
      P.renderFindings(els.imagesFindings, a.images.findings);
      table = P.createTable({ container: els.imagesTable, columns: COLUMNS, rowId: (i) => i.id, onRowClick: (i) => P.scrollToElement(i.id), rowClass: (i) => (i.issues.some((x) => x !== 'no-dims') ? 'ion-row-warn' : '') });
      applyFilter();
      els.imagesTruncated.textContent = a.scan.truncated.images ? t('truncatedList', a.images.images.length) : '';
      els.imagesBgTable.textContent = '';
      els.imagesBgStatus.textContent = '';
      els.imagesStatus.textContent = '';
    },
    clear() {
      P.show(els.imagesPlaceholder, true);
      P.show(els.imagesResults, false);
      table = null;
    },
    onHighlight: (group) => setToggle(group === 'images'),
    reveal(id) {
      if (!table) return;
      els.imagesFilter.value = 'all';
      applyFilter();
      table.reveal(id);
    },
  };

  P.bindImagesEvents = function bindImagesEvents() {
    els.imagesFilter.addEventListener('change', applyFilter);
    els.btnImagesHighlight.addEventListener('click', toggleHighlight);
    els.imagesHlKind.addEventListener('change', () => {
      if (state.highlighted === 'images') {
        state.highlighted = null;
        toggleHighlight();
      }
    });
    P.bindBusy(els.btnImagesBg, scanBackgrounds);
  };
})();
