/*
 * Ion SEO — widok „SERP” (F-SERP-01, F-SERP-02; v1.4.0, D-142).
 *
 * Na stronie wyników Google otwartej przez użytkownika: numeracja wyników
 * organicznych (lista + numery na stronie), eksport TOP N, „Wyślij do listy
 * URL” / „Wyślij do TF-IDF” (tylko wypełnia pole — nic nie pobiera),
 * „Podobne pytania”, podobne wyszukiwania i domeny źródeł przeglądu od AI.
 * Odczyt wyłącznie z DOM karty (content/serpScan.js na żądanie, po kliknięciu
 * „Odczytaj wyniki”): bez żądań, bez kliknięć w stronę, bez kolejnych stron.
 * Wystarcza grant activeTab (kliknięcie ikony na karcie Google).
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state, MSG } = P;

  const FILES = ['content/serpScan.js'];
  const S = (P.serp = { data: null, tabId: null });
  let table = null;

  async function send() {
    if (!state.tab || !P.hasAccess()) return null;
    const tabId = state.tab.id;
    if (!state.contentReady) state.contentReady = await P.injectContent(tabId, 0);
    if (!state.contentReady) return null;
    let res = await P.sendToTab({ type: MSG.SERP_SCAN }, 0);
    if (res) return res;
    try {
      await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, files: FILES });
    } catch {
      return null;
    }
    return P.sendToTab({ type: MSG.SERP_SCAN }, 0);
  }

  const fresh = () => S.data && state.tab && S.tabId === state.tab.id && S.data.url === state.tab.url;

  P.serpScan = async function serpScan() {
    if (!state.tab || !P.hasAccess()) {
      els.serpStatus.textContent = t('analyzeNoAccess');
      return null;
    }
    els.serpStatus.textContent = t('serpReading');
    const res = await send();
    if (!res || !res.ok) {
      els.serpStatus.textContent = t('serpFailed');
      return null;
    }
    if (!res.isSerp) {
      S.data = null;
      els.serpStatus.textContent = t('serpNotSerp');
      render();
      return res;
    }
    S.data = res;
    S.tabId = state.tab.id;
    els.serpStatus.textContent = res.organic.length ? t('serpDone', res.organic.length, res.query) : t('serpNoResults');
    render();
    return res;
  };

  function list(ul, items, text) {
    ul.textContent = '';
    if (!items.length) {
      ul.appendChild(P.el('li', 'ion-muted', t('serpNone')));
      return;
    }
    for (const x of items) ul.appendChild(P.el('li', null, text(x)));
  }

  function render() {
    const d = fresh() ? S.data : null;
    P.show(els.serpOutput, !!d);
    if (!d) {
      if (table) table.setRows([]);
      return;
    }
    els.serpSummary.textContent = t('serpSummary', d.query, d.organic.length, d.ads, d.start ? Math.floor(d.start / 10) + 1 : 1) + ` ${t('serpPartial')}`;
    table.setRows(d.organic);
    list(els.serpPaa, d.paa, (q) => q.question);
    list(els.serpRelated, d.related, (r) => r.query);
    const box = els.serpAio;
    box.textContent = '';
    if (!d.aio.present) box.appendChild(P.el('p', 'ion-muted', t('serpAioNone')));
    else {
      box.appendChild(P.el('p', null, d.aio.domains.length ? t('serpAioDomains', d.aio.domains.length, d.aio.domains.join(', ')) : t('serpAioNoSources')));
      const ul = P.el('ul', 'ion-plain-list');
      for (const s of d.aio.sources.slice(0, 20)) ul.appendChild(P.el('li', null, `${s.host} — ${s.title || s.url}`));
      box.appendChild(ul);
    }
  }

  function topUrls() {
    const d = fresh() ? S.data : null;
    if (!d) return [];
    return d.organic.slice(0, Number(els.serpTop.value) || 10).map((o) => o.url);
  }

  async function numbers() {
    const d = fresh() ? S.data : null;
    if (!d || !d.organic.length) return;
    const res = await P.highlight('serp', d.organic.map((o) => ({ id: o.id, label: `#${o.pos}`, kind: 'info', title: `${o.pos}. ${o.title}` })));
    els.serpActionStatus.textContent = res && res.ok ? t('serpNumbersShown', res.shown) : t('highlightFailed');
  }

  P.serpRows = () => (fresh() ? S.data.organic.map((o) => ({ pos: o.pos, title: o.title, url: o.url, host: o.host, snippet: o.snippet })) : []);
  P.serpFeatureRows = () => {
    if (!fresh()) return [];
    const d = S.data;
    return [].concat(
      d.paa.map((q) => ({ kind: t('serpPaaTitle'), value: q.question, url: '' })),
      d.related.map((r) => ({ kind: t('serpRelatedTitle'), value: r.query, url: '' })),
      (d.aio.sources || []).map((s) => ({ kind: t('serpAioTitle'), value: s.host, url: s.url })),
    );
  };
  // Adres SERP w eksporcie: tylko q i start (bez parametrów sesji Google: ei, sca_esv, ved…).
  const cleanSerpUrl = (u) => {
    try {
      const x = new URL(u);
      const q = new URLSearchParams();
      for (const k of ['q', 'start']) if (x.searchParams.has(k)) q.set(k, x.searchParams.get(k));
      return `${x.origin}${x.pathname}?${q}`;
    } catch {
      return '';
    }
  };
  P.serpJson = () => (fresh() ? Object.assign({}, S.data, { url: cleanSerpUrl(S.data.url), organic: S.data.organic.map(({ id, ...o }) => o), paa: S.data.paa.map((q) => q.question), aio: { present: S.data.aio.present, domains: S.data.aio.domains || [], sources: (S.data.aio.sources || []).map((s) => s.url) } }) : null);

  P.views.serp = {
    render() {},
    clear() {
      render();
    },
    onShow() {
      render();
    },
  };

  P.bindSerpEvents = function bindSerpEvents() {
    Object.assign(els, {
      serpStatus: P.qs('#serp-status'),
      serpOutput: P.qs('#serp-output'),
      serpSummary: P.qs('#serp-summary'),
      serpTop: P.qs('#serp-top'),
      serpActionStatus: P.qs('#serp-action-status'),
      serpTable: P.qs('#serp-table'),
      serpPaa: P.qs('#serp-paa'),
      serpRelated: P.qs('#serp-related'),
      serpAio: P.qs('#serp-aio'),
    });
    table = P.createTable({
      container: els.serpTable,
      columns: [
        { labelKey: 'colPosition', value: (o) => o.pos },
        { labelKey: 'colTitle', value: (o) => o.title, cls: 'ion-col-text' },
        { labelKey: 'colHost', value: (o) => o.host },
        { labelKey: 'colUrl', value: (o) => o.url, cls: 'ion-col-text' },
      ],
      rowId: (o) => o.id,
      onRowClick: (o) => P.scrollToElement(o.id),
      pageSize: 100,
    });
    P.bindBusy(P.qs('#btn-serp-scan'), () => P.serpScan());
    P.qs('#btn-serp-numbers').addEventListener('click', numbers);
    P.qs('#btn-serp-to-batch').addEventListener('click', () => {
      const urls = topUrls();
      if (!urls.length) return;
      P.batchFill(urls);
      P.switchView('batch');
    });
    P.qs('#btn-serp-to-tfidf').addEventListener('click', () => {
      const urls = topUrls();
      if (!urls.length) return;
      P.tfidfFill(urls);
      P.switchView('content');
      const card = P.qs('#tfidf-card');
      if (card && card.scrollIntoView) card.scrollIntoView({ block: 'start' });
    });
  };
})();
