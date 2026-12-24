/*
 * Ion SEO — zakładka „Treść”: statystyki (F-CNT-01), n-gramy 1–4 z
 * podświetleniem frazy na stronie (F-CNT-02), treść ukryta (F-CNT-08),
 * „Kopiuj jako Markdown” (F-CNT-07, Readability + Turndown) oraz zakres
 * analizy do elementu (F-PCK-06): pasek zakresu i P.setScopeFromPicked().
 * Tekst strony pobiera content script (MSG.SCAN_TEXT) dopiero, gdy zakładka
 * jest otwierana — to wyłącznie odczyt DOM, bez sieci.
 * Dane strony renderowane wyłącznie przez textContent.
 */
(function () {
  // v1.4.1 (U-14): frazy z samych liczb (numery z menu, paginacji, cen) pomijane w n-gramach.
  const NUMERIC_RE = /^[\d\s.,:;/%+\-–]+$/;
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state, MSG } = P;

  P.GROUP_VIEWS.phrase = 'content';

  const HIDDEN_KEYS = { details: 'hiddenDetails', 'hidden-attr': 'hiddenAttr', css: 'hiddenCss', 'aria-hidden': 'hiddenAria' };
  const MD_PREVIEW_CHARS = 4000;

  // Pola strony do sprawdzania obecności fraz (zawsze cała strona).
  P.pageFields = function pageFields(a) {
    if (!a) return null;
    const hs = a.headings.headings;
    return IonSEO.Ngrams.fieldIndex({
      title: a.meta.title.text,
      description: a.meta.description.text,
      h1: hs.filter((h) => h.level === 1).map((h) => h.text),
      h2: hs.filter((h) => h.level === 2).map((h) => h.text),
    });
  };

  // ---------- widżet n-gramów (Treść + karta zaznaczenia) ----------
  P.createNgramWidget = function createNgramWidget(container, { onPhraseClick } = {}) {
    const ui = { n: 1, includeStop: false, lang: 'auto', minCount: 2, filter: '', group: false };
    container.textContent = '';
    const controls = P.el('div', 'ion-actions');
    const seg = P.el('div', 'ion-seg');
    const nButtons = [1, 2, 3, 4].map((n) => {
      const b = P.el('button', 'ion-btn secondary ion-btn-small', t('ngramN', n));
      P.tip(b, 'tipNgramN', n);
      b.type = 'button';
      b.dataset.n = String(n);
      b.addEventListener('click', () => {
        ui.n = n;
        render();
      });
      seg.appendChild(b);
      return b;
    });
    const stopLabel = P.el('label', 'ion-inline');
    const stop = document.createElement('input');
    stop.type = 'checkbox';
    stop.className = 'ngram-stop';
    stopLabel.append(stop, P.el('span', null, t('ngramIncludeStop')));
    // F-CNT-03 (D-139): grupowanie odmian (lekki stemmer PL; EN — liczba mnoga).
    const groupLabel = P.el('label', 'ion-inline');
    const group = document.createElement('input');
    group.type = 'checkbox';
    group.className = 'ngram-group';
    groupLabel.append(group, P.el('span', null, t('ngramGroup')));
    groupLabel.title = t('ngramGroupHint');
    const lang = document.createElement('select');
    lang.className = 'ngram-lang';
    lang.setAttribute('aria-label', t('ngramLangLabel'));
    for (const [v, k] of [['auto', 'ngramLangAuto'], ['pl', 'langPl'], ['en', 'langEn'], ['pl+en', 'ngramLangBoth']]) {
      const o = P.el('option', null, t(k));
      o.value = v;
      lang.appendChild(o);
    }
    const min = document.createElement('select');
    min.className = 'ngram-min';
    min.setAttribute('aria-label', t('ngramMinLabel'));
    for (const v of [1, 2, 3, 5]) {
      const o = P.el('option', null, t('ngramMin', v));
      o.value = String(v);
      min.appendChild(o);
    }
    min.value = String(ui.minCount);
    const filter = document.createElement('input');
    filter.type = 'search';
    filter.className = 'ngram-filter';
    filter.placeholder = t('ngramFilterPlaceholder');
    filter.setAttribute('aria-label', t('ngramFilterPlaceholder'));
    controls.append(seg, stopLabel, groupLabel, lang, min, filter);
    const count = P.el('div', 'ion-muted ngram-count');
    const tableBox = P.el('div', 'ngram-table');
    container.append(controls, count, tableBox);

    const mark = (v) => (v ? '✓' : '');
    // v1.6.0 (U-03): w wąskim panelu wiersz dwuliniowy — fraza (bez łamania słów) i liczba, pod spodem gęstość i obecność.
    const where = (r) => [r.title ? 'title' : '', r.description ? 'description' : '', r.h1 ? 'H1' : '', r.h2 ? 'H2' : ''].filter(Boolean).join(', ');
    const columns = [
      { labelKey: 'colPhrase', value: (r) => r.phrase, cls: 'ion-col-text', role: 'primary' },
      { labelKey: 'colCount', value: (r) => r.count, role: 'badge' },
      { labelKey: 'colNgramLine', value: (r) => [`${r.density}%`, where(r) ? t('ngramIn', where(r)) : ''].filter(Boolean).join(' · '), role: 'secondary', listOnly: true },
      { labelKey: 'colDensity', value: (r) => `${r.density}%` },
      { labelKey: 'colInTitle', value: (r) => mark(r.title) },
      { labelKey: 'colInDescription', value: (r) => mark(r.description) },
      { labelKey: 'colInH1', value: (r) => mark(r.h1) },
      { labelKey: 'colInH2', value: (r) => mark(r.h2) },
      { labelKey: 'colVariants', value: (r) => (r.variants && r.variantCount > 1 ? r.variants.slice(0, 6).map((v) => `${v.phrase} ×${v.count}`).join(' · ') + (r.variantCount > 6 ? ' …' : '') : ''), cls: 'ion-col-text' },
    ];
    const phrasesOf = (r) => (r.variants ? r.variants.map((v) => v.phrase) : [r.phrase]);
    const table = P.createTable({ container: tableBox, columns, rowId: (r) => `phrase:${r.key || r.phrase}`, onRowClick: onPhraseClick ? (r) => onPhraseClick(r.phrase, phrasesOf(r)) : null, pageSize: 30 });
    let data = null;
    let result = null;
    let stemFields = null;

    function recompute() {
      if (!data) return;
      const key = ui.lang === 'auto' ? IonSEO.Ngrams.langFor(data.pageLang) : ui.lang;
      const stem = ui.group ? IonSEO.Stem.forLang(key) : null;
      result = IonSEO.Ngrams.compute(data.segments, { stopwords: IonSEO.Ngrams.stopwordSet(key), includeStopwords: ui.includeStop, minCount: 1, limit: 1000, stem });
      stemFields = stem && data.fields ? IonSEO.Ngrams.stemIndex(data.fields, stem) : null;
      render();
    }

    function rowsFor(n) {
      if (!result) return [];
      const q = ui.filter.trim().toLowerCase();
      const grouped = !!(ui.group && result.groups);
      const list = grouped ? result.groups[n] : result.grams[n];
      const match = (g) => !q || (grouped ? g.variants.some((v) => v.phrase.includes(q)) : g.phrase.includes(q));
      const where = (g) => (grouped ? (stemFields ? IonSEO.Ngrams.presence(stemFields, g.key) : {}) : data.fields ? IonSEO.Ngrams.presence(data.fields, g.phrase) : {});
      return list.filter((g) => g.count >= ui.minCount && !NUMERIC_RE.test(g.phrase) && match(g)).map((g) => Object.assign({}, g, where(g)));
    }

    function render() {
      for (const b of nButtons) {
        b.classList.toggle('active', Number(b.dataset.n) === ui.n);
        b.setAttribute('aria-pressed', Number(b.dataset.n) === ui.n ? 'true' : 'false');
      }
      const rows = rowsFor(ui.n);
      table.setRows(rows);
      count.textContent = result ? t('ngramCount', rows.length, result.unique[ui.n], result.totalWords) + (ui.group && result.groups ? ` ${t('ngramGroupedCount', result.groups[ui.n].length)}` : '') : '';
    }

    stop.addEventListener('change', () => {
      ui.includeStop = stop.checked;
      recompute();
    });
    group.addEventListener('change', () => {
      ui.group = group.checked;
      recompute();
    });
    lang.addEventListener('change', () => {
      ui.lang = lang.value;
      recompute();
    });
    min.addEventListener('change', () => {
      ui.minCount = Number(min.value);
      render();
    });
    // v1.6.3 (WU-08): filtr przelicza listę po 150 ms ciszy (każdy znak to nie pełne przebudowanie tabeli).
    let filterTimer = null;
    filter.addEventListener('input', () => {
      clearTimeout(filterTimer);
      filterTimer = setTimeout(() => {
        filterTimer = null;
        ui.filter = filter.value;
        render();
      }, 150);
    });

    return {
      ui,
      setData(d, opts = {}) {
        data = d;
        if (opts.minCount) {
          ui.minCount = opts.minCount;
          min.value = String(opts.minCount);
        }
        recompute();
      },
      clear() {
        data = null;
        result = null;
        table.setRows([]);
        count.textContent = '';
      },
      // Eksport: wszystkie n przy bieżących filtrach.
      exportRows() {
        return [1, 2, 3, 4].flatMap(rowsFor);
      },
      totalWords: () => (result ? result.totalWords : 0),
    };
  };

  // ---------- zakres elementu (F-PCK-06) ----------
  P.renderScope = function renderScope() {
    const sc = state.scope;
    P.show(els.scopeBar, !!sc);
    if (sc) els.scopeText.textContent = t('scopeActive', sc.label) + (sc.found === false ? ` ${t('scopeMissing')}` : '');
    const opt = els.contentScope.querySelector('option[value="element"]');
    opt.disabled = !sc;
    if (!sc && els.contentScope.value === 'element') els.contentScope.value = 'page';
  };

  P.setScopeFromPicked = async function setScopeFromPicked() {
    const el = state.picked;
    if (!el || el.frameId || !state.analysis) return false;
    state.scope = { selector: el.selector, label: `<${el.tag}> ${el.selector}`, ids: null, found: null };
    await P.refreshScopeIds();
    els.contentScope.value = 'element';
    P.rebuildAnalysis();
    P.renderScope();
    return state.scope.found;
  };

  P.clearScope = function clearScope() {
    state.scope = null;
    P.rebuildAnalysis();
    P.renderScope();
  };

  // ---------- tekst strony ----------
  let widget = null;
  let scanning = null;

  function setStatus(text) {
    els.contentStatus.textContent = text || '';
  }

  P.scanText = async function scanText() {
    if (!state.analysis) return null;
    if (scanning) return scanning;
    const selector = state.scope ? state.scope.selector : null;
    scanning = (async () => {
      setStatus(t('contentScanning'));
      const res = await P.sendToTab({ type: MSG.SCAN_TEXT, selector }, 0);
      if (!res || !res.ok) {
        setStatus(t('contentScanFailed'));
        return null;
      }
      state.text = Object.assign(res, { selector });
      setStatus('');
      renderText();
      return state.text;
    })();
    try {
      return await scanning;
    } finally {
      scanning = null;
    }
  };

  function scopeBlocks() {
    const mode = els.contentScope.value;
    return state.text.blocks.filter((b) => (mode === 'main' ? b.main : mode === 'element' ? b.inScope : true));
  }

  function visibleBlocks() {
    return scopeBlocks().filter((b) => !b.hidden);
  }

  function statsLang(a) {
    return IonSEO.Ngrams.langFor(a.scan.lang) === 'en' ? 'en' : 'pl';
  }

  function renderStats(a) {
    const tx = state.text;
    const TS = IonSEO.TextStats;
    const visible = visibleBlocks();
    const st = TS.analyze(visible.map((b) => b.text).join('\n'), statsLang(a));
    const all = tx.blocks.filter((b) => !b.hidden);
    const pageWords = all.reduce((n, b) => n + TS.countWords(b.text), 0);
    const mainWords = all.filter((b) => b.main).reduce((n, b) => n + TS.countWords(b.text), 0);
    const textChars = all.reduce((n, b) => n + b.text.length, 0);
    const pct = (x, y) => (y ? Math.round((x / y) * 1000) / 10 : 0);
    const dl = els.contentStats;
    dl.textContent = '';
    const rows = [
      ['statWords', String(st.words)],
      ['statSentences', String(st.sentences)],
      ['statChars', t('statCharsValue', st.chars, st.charsNoSpaces)],
      ['statAvgSentence', t('statAvgSentenceValue', st.avgSentenceWords)],
      ['statAvgWord', t('statAvgWordValue', st.avgWordChars)],
      ['statLongWords', t('statLongWordsValue', st.longWordsPct, st.longWords, st.longWordMin)],
      [statsLang(a) === 'en' ? 'statFogEn' : 'statFog', P.fogText(st)],
      ['statMainVsPage', t('statMainVsPageValue', mainWords, pageWords, t({ main: 'mainSrcMain', 'role-main': 'mainSrcRole', article: 'mainSrcArticle', body: 'mainSrcBody' }[tx.mainSource]))],
      ['statTextHtml', t('statPctValue', pct(textChars, tx.htmlChars))],
      ['statBoilerplate', t('statPctValue', pct(pageWords - mainWords, pageWords))],
    ];
    for (const [k, v] of rows) dl.append(P.el('dt', null, t(k)), P.el('dd', null, v));
    if (st.longestSentences.length && st.longestSentences[0].words > 25) {
      dl.append(P.el('dt', null, t('statLongestSentence')), P.el('dd', null, t('statLongestSentenceValue', st.longestSentences[0].words, st.longestSentences[0].text)));
    }
    if (tx.truncated) dl.append(P.el('dt', null, t('statTruncated')), P.el('dd', null, t('yes')));
  }

  // F-CNT-05 (D-138): indeks FOG z poziomem — zawsze „przybliżony”.
  const FOG_LEVELS = [null, 'fogLvl1', 'fogLvl2', 'fogLvl3', 'fogLvl4', 'fogLvl5', 'fogLvl6'];
  P.fogText = function fogText(st) {
    if (st.fog === null || st.fog === undefined) return t('statFogNone');
    return t('statFogValue', st.fog, t(FOG_LEVELS[st.fogLevel]));
  };

  function renderHidden() {
    const box = els.contentHidden;
    box.textContent = '';
    const hidden = scopeBlocks().filter((b) => b.hidden);
    const words = hidden.reduce((n, b) => n + IonSEO.TextStats.countWords(b.text), 0);
    box.appendChild(P.el('p', 'ion-muted', hidden.length ? t('hiddenSummary', hidden.length, words) : t('hiddenNone')));
    if (!hidden.length) return;
    const ul = P.el('ul', 'ion-plain-list');
    for (const b of hidden.slice(0, 30)) ul.appendChild(P.el('li', null, `<${b.tag}> ${t(HIDDEN_KEYS[b.hidden])}: ${IonSEO.TextStats.clip(b.text.replace(/\s+/g, ' '), 140)}`));
    box.appendChild(ul);
    if (hidden.length > 30) box.appendChild(P.el('p', 'ion-muted', t('hiddenMore', hidden.length - 30)));
  }

  // ---------- encje (F-CNT-06, D-140) ----------
  let entTable = null;
  const SRC_KEYS = { text: 'entSrcText', schema: 'entSrcSchema', link: 'entSrcLink' };

  P.entitiesFor = function entitiesFor() {
    const a = state.analysis;
    if (!a || !state.text) return null;
    const nouns = IonSEO.TextStats.properNouns(visibleBlocks().map((b) => b.text).join('\n'), 150);
    return IonSEO.Entities.build({ nouns, schema: a.schema, links: a.scan.links || [] });
  };

  function renderEntities() {
    const res = P.entitiesFor();
    state.entities = res;
    if (!res) return;
    const s = res.stats;
    els.entSummary.textContent = s.total ? t('entSummary', s.total, s.text, s.schema, s.link, s.confirmed) : t('entNone');
    P.renderFindings(els.entFindings, res.findings);
    entTable.setRows(res.entities);
  }

  async function highlightEntity(e) {
    if (e.linkIds.length) {
      const res = await P.highlight('entity', e.linkIds.map((id) => ({ id, label: e.name, kind: 'info', title: e.name })));
      els.entStatus.textContent = res && res.ok ? t('phraseShown', res.shown, e.name) : t('highlightFailed');
      if (res && res.ok) await P.scrollToElement(e.linkIds[0]);
      return;
    }
    if (e.sources.includes('text')) {
      await highlightPhrase(e.key, null, els.entStatus);
      return;
    }
    els.entStatus.textContent = t('entOnlySchema', e.name);
  }

  P.entityRows = function entityRows() {
    const res = state.entities;
    return res ? res.entities.map((e) => ({ name: e.name, sources: e.sources.map((x) => t(SRC_KEYS[x])).join(', '), types: e.types.join(', '), count: e.count, sameAs: e.sameAs.join(' '), wiki: e.wiki.map((w) => w.url).join(' ') })) : [];
  };
  P.entityJson = () => (state.entities ? state.entities.entities.map(({ linkIds, ...e }) => e) : []);

  function renderText() {
    const a = state.analysis;
    if (!a || !state.text) return;
    renderStats(a);
    renderHidden();
    widget.setData({ segments: visibleBlocks().map((b) => b.text), pageLang: a.scan.lang, fields: P.pageFields(a) });
    renderEntities();
    if (P.renderTfidf) P.renderTfidf();
  }

  async function highlightPhrase(phrase, variants, statusEl) {
    if (!state.text) return;
    const status = statusEl || els.ngramStatus;
    const list = variants && variants.length ? variants : [phrase];
    const ids = visibleBlocks()
      .filter((b) => {
        const ch = IonSEO.Ngrams.chunks(b.text);
        return list.some((v) => IonSEO.Ngrams.textContains(ch, v));
      })
      .map((b) => b.id);
    if (!ids.length) {
      status.textContent = t('phraseNotFound', phrase);
      return;
    }
    const res = await P.highlight('phrase', ids.map((id, i) => ({ id, label: `${phrase} ${i + 1}/${ids.length}`, kind: 'info', title: phrase })));
    status.textContent = res && res.ok ? t('phraseShown', res.shown, phrase) : t('highlightFailed');
    if (res && res.ok) await P.scrollToElement(ids[0]);
  }

  P.contentNgramRows = function contentNgramRows() {
    return widget ? widget.exportRows() : [];
  };

  function ensureText() {
    const selector = state.scope ? state.scope.selector : null;
    if (state.text && state.text.selector === selector) renderText();
    else P.scanText();
  }

  // ---------- Markdown (F-CNT-07) ----------
  function host() {
    try {
      return new URL(state.tab.url).hostname;
    } catch {
      return 'strona';
    }
  }

  // mode 'page' (Readability) albo 'element' (selector); zwraca Markdown albo null.
  P.toMarkdown = async function toMarkdown(mode, selector, frameId, statusEl) {
    statusEl.textContent = t('mdWorking');
    const res = await P.sendToTab({ type: MSG.GET_PAGE_HTML, mode, selector }, frameId || 0);
    if (!res || !res.ok) {
      statusEl.textContent = res && res.error === 'too-large' ? t('mdTooLarge', res.sizeMb) : res && res.error === 'not-found' ? t('mdNotFound') : t('mdFailed');
      return null;
    }
    let out;
    try {
      out = IonSEO.HtmlToMarkdown.convert(res);
    } catch {
      statusEl.textContent = t('mdFailed');
      return null;
    }
    if (!out.markdown) {
      statusEl.textContent = t('mdEmpty');
      return null;
    }
    statusEl.textContent = mode === 'page' ? (out.usedReadability ? t('mdDoneReadability') : t('mdDoneNoArticle')) : t('mdDoneElement');
    return out.markdown;
  };

  async function contentMarkdown(download) {
    const element = els.contentScope.value === 'element' && state.scope;
    const md = await P.toMarkdown(element ? 'element' : 'page', element ? state.scope.selector : null, 0, els.mdStatus);
    if (!md) return null;
    els.mdPreview.textContent = md.length > MD_PREVIEW_CHARS ? `${md.slice(0, MD_PREVIEW_CHARS)}\n…` : md;
    P.show(els.mdPreview, true);
    const note = els.mdStatus.textContent;
    if (download) await IonSEO.Export.downloadMarkdown(md, IonSEO.Export.filenameBase(host(), t('fileMarkdown')));
    else if (await P.copyText(md, els.mdStatus)) els.mdStatus.textContent = `${t('copied')} ${note}`;
    return md;
  }

  P.views.content = {
    render() {
      P.show(els.contentPlaceholder, false);
      P.show(els.contentResults, true);
      P.renderScope();
      if (state.view === 'content') ensureText();
      else if (state.text) renderText();
    },
    clear() {
      P.show(els.contentPlaceholder, true);
      P.show(els.contentResults, false);
      if (widget) widget.clear();
      els.contentStats.textContent = '';
      els.contentHidden.textContent = '';
      els.entSummary.textContent = '';
      els.entFindings.textContent = '';
      els.entStatus.textContent = '';
      if (entTable) entTable.setRows([]);
      state.entities = null;
      els.mdPreview.textContent = '';
      P.show(els.mdPreview, false);
      els.mdStatus.textContent = '';
      setStatus('');
      P.renderScope();
    },
    onShow() {
      if (state.analysis) ensureText();
    },
  };

  P.bindContentEvents = function bindContentEvents() {
    Object.assign(els, { entSummary: P.qs('#ent-summary'), entFindings: P.qs('#ent-findings'), entTable: P.qs('#ent-table'), entStatus: P.qs('#ent-status') });
    widget = P.createNgramWidget(els.ngramWidget, { onPhraseClick: (phrase, variants) => highlightPhrase(phrase, variants) });
    entTable = P.createTable({
      container: els.entTable,
      columns: [
        { labelKey: 'colEntity', value: (e) => e.name, cls: 'ion-col-text', role: 'primary' },
        { labelKey: 'colCount', value: (e) => e.count || '', role: 'badge', listOnly: true },
        { labelKey: 'colEntLine', value: (e) => [e.types.join(', '), e.sources.map((x) => t(SRC_KEYS[x])).join(', ')].filter(Boolean).join(' · '), role: 'secondary', listOnly: true },
        { labelKey: 'colEntSources', value: (e) => e.sources.map((x) => t(SRC_KEYS[x])).join(', ') },
        { labelKey: 'colEntType', value: (e) => e.types.join(', ') },
        { labelKey: 'colCount', value: (e) => e.count || '' },
        { labelKey: 'colEntKb', value: (e) => (e.wiki.length ? e.wiki.map((w) => (w.kind === 'wikidata' ? w.title : `${w.lang}.wikipedia`)).join(', ') : e.sameAs.length ? t('entSameAsN', e.sameAs.length) : ''), cls: 'ion-col-text' },
      ],
      rowId: (e) => `ent:${e.key}`,
      onRowClick: highlightEntity,
      pageSize: 50,
    });
    els.contentScope.addEventListener('change', () => state.text && renderText());
    els.btnScopeClear.addEventListener('click', () => P.clearScope());
    els.btnMdCopy.addEventListener('click', () => contentMarkdown(false));
    els.btnMdDownload.addEventListener('click', () => contentMarkdown(true));
    P.renderScope();
  };
})();
