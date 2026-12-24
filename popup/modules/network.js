/*
 * Ion SEO — zakładka „Mapa AJAX” (v0.3.0): które żądania sieciowe wypełniły
 * które elementy. F-NET-01 (rejestr żądań: hook MAIN + Resource Timing),
 * F-NET-02 (korelacja T1/T2/T4 + stos skryptu, shared/seo/correlate.js),
 * F-NET-03 („Skąd pochodzi ten element” — karta elementu i PPM), F-NET-04
 * (klik w żądanie → podświetlenie wypełnionych elementów), F-NET-05
 * (rekonstrukcja ciał GET), F-NET-06 (skrypty wstawiające elementy SEO),
 * F-SSR-05 (oś czasu pojawiania się elementów), F-SCH-03 (żądanie/skrypt
 * JSON-LD w zakładce Schema).
 *
 * Trzy etapy (01 §6.5): 1) „Analizuj mapę AJAX” — po fakcie, Resource Timing
 * + ciała tylko z rekonstrukcji; 2) „Obserwuj na żywo” — hooki MAIN od teraz
 * (grant activeTab wystarcza); 3) „Przeładuj z nagrywaniem” — stała zgoda na
 * domenę, skrypty od document_start (background/recorder.js), stabilizacja
 * 2 s / limit 30 s / „Zakończ”. Hooki działają tylko w trakcie obserwacji
 * lub nagrywania; wyłącznik „bez hooków sieci” zostawia sam MutationObserver.
 *
 * Prywatność: ciała odpowiedzi tylko w pamięci panelu i (jeśli nie wyłączono)
 * w storage.session karty; eksport domyślnie BEZ ciał, z ostrzeżeniem.
 * Dane strony wyłącznie przez textContent.
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state, MSG } = P;
  const NR = () => IonSEO.NetRecords;
  const C = () => IonSEO.Correlate;

  P.GROUP_VIEWS.net = 'network';

  const MAIN_FILES = ['content/main/netHook.js', 'content/main/domHook.js'];
  const POLL_MS = 500;
  const METHOD_KEYS = { 'T1-content': 'netMethodT1', 'T2-sync': 'netMethodT2', 'T4-time': 'netMethodT4', 'script-stack': 'netMethodStack' };
  const CONF_KEYS = { high: 'confHigh', medium: 'confMedium', low: 'confLow' };
  const KIND_KEYS = { fetch: 'netKindFetch', xhr: 'netKindXhr', ws: 'netKindWs', sse: 'netKindSse', script: 'netKindScript', resource: 'netKindResource' };
  const SOURCE_KEYS = { hook: 'netSourceHook', 'resource-timing': 'netSourceRt', mutation: 'netSourceMutation' };
  const ITEM_KIND_KEYS = { title: 'kindTitle', meta: 'kindMeta', canonical: 'kindCanonical', lang: 'kindLang', hreflang: 'kindHreflang', heading: 'kindHeading', link: 'kindLink', image: 'kindImage', jsonld: 'kindJsonld', text: 'kindText' };
  const MAX_TIMELINE = 200;

  state.net = null;
  let pendingRec = null; // {tabId, at} — nagranie czeka na przeładowanie karty
  let poll = null;
  let reqTable = null;
  let mapTable = null;
  let selected = null; // id żądania wybranego w tabeli

  const setStatus = (text) => els.netStatus && (els.netStatus.textContent = text || '');
  const ms = (v) => (typeof v === 'number' ? `${Math.round(v)} ms` : '—');

  function clip(s, n) {
    s = String(s || '');
    return s.length > n ? s.slice(0, n) + '…' : s;
  }

  P.netFor = function netFor() {
    const n = state.net;
    return n && n.result && state.tab && n.tabId === state.tab.id && state.scan && n.url === String(state.scan.url).replace(/#.*$/, '') ? n : null;
  };

  function recById(n, id) {
    if (!n.byId) n.byId = new Map(n.records.map((r) => [r.id, r]));
    return n.byId.get(id) || null;
  }

  P.netRequestLabel = function netRequestLabel(r) {
    if (!r) return '—';
    const m = r.method || (r.kind === 'script' ? 'GET' : '');
    const p = NR().path(NR().redactUrl(r.url));
    return `${m ? m + ' ' : ''}${clip(p, 90)}${r.status ? ` · ${r.status}` : ''}`;
  };

  function attLabel(att) {
    const t3 = att.evidence && att.evidence.t3Raised ? ` ${t('netT3Raised', t(CONF_KEYS[att.evidence.t3Raised]))}` : '';
    return `${t(METHOD_KEYS[att.method])} · ${t('colConfidence')}: ${t(CONF_KEYS[att.confidence])}${t3}`;
  }

  // ---------- ustawienia: „bez hooków sieci”, zapis ciał ----------
  async function settings() {
    const s = await P.Storage.getSettings();
    return { hooks: s.netHooks !== false, bodies: s.recBodies !== false, t3: s.netHooks !== false && s.netT3 === true };
  }

  // ---------- etap 2: obserwacja na żywo ----------
  P.netLive = async function netLive() {
    if (!state.tab || !P.hasAccess()) return setStatus(t('httpNoAccess'));
    const tabId = state.tab.id;
    if (!state.contentReady) state.contentReady = await P.injectContent(tabId, 0);
    const opts = await settings();
    const res = await P.sendToTab({ type: MSG.NET_HOOK_START, t3: opts.t3 }, 0);
    if (!res || !res.ok) return setStatus(t('netStartFailed'));
    if (opts.hooks) {
      try {
        await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, world: 'MAIN', files: MAIN_FILES });
      } catch {
        setStatus(t('netMainFailed'));
      }
    }
    state.net = { tabId, url: String(state.scan ? state.scan.url : state.tab.url).replace(/#.*$/, ''), mode: 'live', hooks: opts.hooks, startedAt: Date.now() };
    startPolling();
    renderState();
    return true;
  };

  // ---------- etap 3: przeładuj z nagrywaniem ----------
  P.netRecord = async function netRecord() {
    if (!state.tab) return null;
    // Stała zgoda na domenę (registerContentScripts) — prośba w geście kliknięcia.
    if (state.access !== 'granted') {
      await P.onAllowDomain();
      if (state.access !== 'granted') {
        setStatus(t('netRecordNeedsPermission', state.hostname || ''));
        return null;
      }
    }
    const opts = await settings();
    const tabId = state.tab.id;
    const res = await new Promise((resolve) => chrome.runtime.sendMessage({ type: MSG.REC_START, tabId, noHooks: !opts.hooks }, (r) => resolve(chrome.runtime.lastError ? null : r)));
    if (!res || !res.ok) {
      setStatus(t('netRecordFailed', (res && res.error) || '—'));
      return null;
    }
    pendingRec = { tabId, at: Date.now(), hooks: opts.hooks };
    setStatus(t('netRecordReloading'));
    return res;
  };

  // Po przeładowaniu (render zakładki) — przejęcie trwającego nagrania.
  async function adoptRecording() {
    if (!pendingRec || !state.tab || pendingRec.tabId !== state.tab.id) return false;
    for (let i = 0; i < 20; i++) {
      const st = await P.sendToTab({ type: MSG.REC_STATUS }, 0);
      if (st && st.ok && st.mode === 'record') {
        state.net = { tabId: state.tab.id, url: String(state.scan.url).replace(/#.*$/, ''), mode: 'record', hooks: pendingRec.hooks && st.mainReady !== false, startedAt: pendingRec.at };
        pendingRec = null;
        startPolling();
        renderState();
        return true;
      }
      if (Date.now() - pendingRec.at > 60000) break;
      await P.sleep(150);
    }
    pendingRec = null;
    setStatus(t('netRecordNotStarted'));
    chrome.runtime.sendMessage({ type: MSG.REC_STOP, tabId: state.tab.id }, () => void chrome.runtime.lastError);
    return false;
  }

  function startPolling() {
    stopPolling();
    poll = setInterval(async () => {
      const n = state.net;
      if (!n || (n.mode !== 'live' && n.mode !== 'record') || !state.tab || state.tab.id !== n.tabId) return stopPolling();
      const st = await P.sendToTab({ type: MSG.REC_STATUS }, 0);
      if (!st || !st.ok) return;
      n.status = st;
      renderState();
      // Nagranie kończy się samo po stabilizacji (2 s bez mutacji i żądań) albo po 30 s.
      if (n.mode === 'record' && (st.stable || st.timedOut) && !n.finishing) P.netFinish();
    }, POLL_MS);
  }

  function stopPolling() {
    if (poll) clearInterval(poll);
    poll = null;
  }

  // Zakończ obserwację/nagrywanie: hooki MAIN wyłączone, potem analiza.
  P.netFinish = async function netFinish() {
    const n = state.net;
    if (!n || n.finishing) return null;
    n.finishing = true;
    stopPolling();
    await P.sendToTab({ type: MSG.NET_HOOK_STOP }, 0);
    if (n.mode === 'record') chrome.runtime.sendMessage({ type: MSG.REC_STOP, tabId: n.tabId }, () => void chrome.runtime.lastError);
    return P.netAnalyze({ fresh: true, mode: n.mode });
  };

  /*
   * Analiza mapy AJAX dla bieżącego stanu strony. opts.fresh: ponowny skan
   * DOM (elementy dopisane po pierwszej analizie) i nowe SSR vs CSR.
   */
  let running = null;
  P.netAnalyze = async function netAnalyze(opts = {}) {
    if (running) return running;
    if (!state.tab || !P.hasAccess()) {
      setStatus(t('httpNoAccess'));
      return null;
    }
    running = (async () => {
      const tabId = state.tab.id;
      setStatus(t('netAnalyzing'));
      if (!state.contentReady) state.contentReady = await P.injectContent(tabId, 0);
      const prev = state.net;
      if (opts.fresh || !state.analysis) await P.analyze();
      if (!state.analysis || !state.tab || state.tab.id !== tabId) return null;
      // SSR vs CSR mówi, które elementy dopisał JS (D-44: w geście, ten sam re-fetch).
      // Surowy HTML z pamięci (ten sam adres) — po AJAX zmienia się tylko DOM.
      if (!P.ssrFor() || opts.fresh) await P.runSsr({ variant: 'user' });
      const ssr = P.ssrFor();
      if (!ssr) {
        setStatus(t('netNeedsSsr'));
        return null;
      }
      const opt = await settings();
      const snap = await P.sendToTab({ type: MSG.NET_EVENTS }, 0);
      if (!snap || !snap.ok) {
        setStatus(t('netEventsFailed'));
        return null;
      }
      let records = NR().merge(snap);
      // Panel otwarty ponownie / content script bez zapisu: nagranie z storage.session.
      if (!records.some((r) => r.source === 'hook')) {
        const saved = await P.Storage.get(IonSEO.recSessionKey(tabId), null, 'session');
        if (saved && saved.state === 'done' && saved.url === ssr.url && Array.isArray(saved.records) && saved.records.some((r) => r.source === 'hook')) {
          records = saved.records;
          opts.mode = opts.mode || saved.mode;
        }
      }
      // Ciała zrekonstruowane wcześniej (F-NET-05) dla tego samego adresu zostają.
      if (prev && prev.url === ssr.url && prev.records) {
        for (const r of prev.records) {
          if (!r.reconstructed) continue;
          const i = records.findIndex((x) => x.url === r.url && x.kind === r.kind && typeof x.body !== 'string');
          if (i >= 0) records[i] = Object.assign({}, records[i], { body: r.body, reconstructed: true, contentType: r.contentType, reconstructedStatus: r.reconstructedStatus });
        }
      }
      const n = { tabId, url: ssr.url, mode: opts.mode || (snap.status && snap.status.mode) || 'after', hooks: snap.status ? snap.status.mainReady : false, snapshot: { status: snap.status, nav: snap.nav, dropped: snap.dropped, shadowRoots: snap.shadowRoots, bodyBytes: snap.bodyBytes }, records, at: Date.now(), bodiesSaved: opt.bodies };
      state.net = n;
      await correlateNow(n);
      setStatus(t('netDone', n.records.length, n.result.stats.attributed, n.result.stats.total));
      await persist(n);
      renderAll();
      P.renderSsrEverywhere(); // znaczniki źródła w Schema i karcie elementu
      return n;
    })();
    try {
      return await running;
    } finally {
      running = null;
    }
  };

  async function correlateNow(n) {
    const ssr = P.ssrFor();
    const ids = ssr.result.items.filter((x) => x.id).map((x) => x.id);
    const el = await P.sendToTab({ type: MSG.NET_ELEMENTS, ids }, 0);
    n.info = (el && el.ok && el.items) || {};
    n.heads = (el && el.ok && el.heads) || [];
    n.result = C().run({ records: n.records, ssrItems: ssr.result.items, info: n.info, heads: n.heads, jsonld: state.scan.jsonld || [], baseUrl: ssr.url });
    n.byId = null;
    n.byItem = new Map(n.result.items.map((x) => [x.id, x]));
    n.candidates = NR().reconstructCandidates(n.records, P.tabOrigin());
    return n.result;
  }

  // storage.session (nigdy local): rekordy zredagowane, ciała wg ustawienia.
  async function persist(n) {
    const key = IonSEO.recSessionKey(n.tabId);
    // WK-03: storage.session ma wspólny limit 10 MB (nagrania innych kart, kopie cofania, HAR). Gdy brakuje miejsca —
    // zapis bez ciał z komunikatem; gdy i to się nie mieści — „nie zapisano”, nigdy cichy sukces.
    const [total, own] = await Promise.all([P.Storage.bytesInUse(null, 'session'), P.Storage.bytesInUse(key, 'session')]);
    const plan = NR().planStorage(n.records, { bodies: n.bodiesSaved, usedByOthers: total === null ? null : total - (own || 0), quota: (chrome.storage.session && chrome.storage.session.QUOTA_BYTES) || 10485760 });
    const { store, bodies } = plan;
    let note = plan.note;
    const compact = n.result.items.filter((x) => x.attribution || x.scripts.length).map((x) => ({ id: x.id, attribution: x.attribution, scripts: x.scripts, first: x.first }));
    const ok = await P.Storage.set(key, { state: 'done', url: n.url, at: n.at, mode: n.mode, records: store.records, attributed: compact, stats: n.result.stats, bodiesSaved: bodies }, 'session');
    n.stored = { bytes: store.bytes, trimmed: store.trimmed, ok, bodiesDropped: note !== '' };
    if (!ok) note = 'netNotSaved';
    if (note) setStatus(t(note));
  }

  // ---------- F-NET-05: rekonstrukcja ciał GET ----------
  P.netReconstruct = async function netReconstruct() {
    const n = P.netFor();
    if (!n || !n.candidates || !n.candidates.length) return null;
    setStatus(t('netReconstructing', n.candidates.length));
    let done = 0;
    const missing = [];
    for (const c of n.candidates) {
      const res = await P.fetchUrl(c.url, 'net');
      if (res && res.error === 'needs-permission') {
        missing.push(res.origin);
        continue;
      }
      if (!res || !res.ok) continue;
      const i = n.records.findIndex((r) => r.id === c.id);
      if (i >= 0) {
        n.records[i] = NR().reconstructed(n.records[i], res);
        done++;
      }
    }
    for (const o of missing) P.addPendingOrigin(o);
    n.missingOrigins = [...new Set(missing)];
    await correlateNow(n);
    await persist(n);
    renderAll();
    P.renderSsrEverywhere();
    setStatus(t('netReconstructDone', done) + (n.missingOrigins.length ? ` ${t('netReconstructNeedPerm', n.missingOrigins.length)}` : ''));
    return done;
  };

  // ---------- widok ----------
  function renderState() {
    const n = state.net;
    const active = n && (n.mode === 'live' || n.mode === 'record') && !n.finishing;
    P.show(els.btnNetStop, !!active);
    els.btnNetLive.disabled = !!active;
    els.btnNetRecord.disabled = !!active;
    const st = n && n.status;
    if (active) {
      els.netLiveState.textContent = t(n.mode === 'record' ? 'netRecording' : 'netObserving', st ? Math.round(st.elapsed / 100) / 10 : 0, st ? st.requests : 0, st ? st.mutations : 0, st ? st.pending : 0) + (n.hooks ? '' : ` ${t('netNoHooksNote')}`);
    } else els.netLiveState.textContent = '';
  }

  function renderSummary(n) {
    const box = els.netSummary;
    box.textContent = '';
    const s = n.result.stats;
    const modeKey = { record: 'netModeRecord', live: 'netModeLive', after: 'netModeAfter' }[n.mode] || 'netModeAfter';
    box.appendChild(P.el('p', null, t(modeKey)));
    const chips = P.el('div', 'ion-chips');
    const bySource = {};
    for (const r of n.records) bySource[r.source] = (bySource[r.source] || 0) + 1;
    chips.appendChild(P.el('span', 'ion-chip', t('netChipRequests', n.records.length)));
    for (const [src, c] of Object.entries(bySource)) chips.appendChild(P.el('span', 'ion-chip', `${t(SOURCE_KEYS[src] || 'netSourceHook')}: ${c}`));
    const rec = n.records.filter((r) => r.reconstructed).length;
    if (rec) chips.appendChild(P.el('span', 'ion-chip', t('netChipReconstructed', rec)));
    chips.appendChild(P.el('span', 'ion-chip', t('netChipAttributed', s.attributed, s.total)));
    for (const c of ['high', 'medium', 'low']) if (s.byConfidence[c]) chips.appendChild(P.el('span', `ion-chip ion-conf-${c}`, `${t(CONF_KEYS[c])}: ${s.byConfidence[c]}`));
    box.appendChild(chips);
    const methods = Object.entries(s.byMethod).map(([m, c]) => `${t(METHOD_KEYS[m])}: ${c}`).join(' · ');
    if (methods) box.appendChild(P.el('p', 'ion-muted', methods));
    // v1.4.0 (D-144): eksperyment T3 — ile przypisań T1 podniósł kontekst asynchroniczny.
    if (s.t3Raised) box.appendChild(P.el('p', 'ion-muted', t('netT3Summary', s.t3Raised)));
    // Ograniczenia i ostrzeżenia — zawsze widoczne.
    const notes = [t('netNoteHeuristic')];
    if (n.mode === 'after') notes.push(t('netNoteAfter'));
    if (n.mode === 'live') notes.push(t('netNoteLive'));
    if (!n.hooks && n.mode !== 'after') notes.push(t('netNoteNoHooks'));
    if (n.snapshot.nav && n.snapshot.nav.length) notes.push(t('netNoteSoftNav', n.snapshot.nav.length));
    if (n.snapshot.dropped) notes.push(t('netNoteDropped', n.snapshot.dropped));
    if (n.snapshot.shadowRoots) notes.push(t('netNoteShadow', n.snapshot.shadowRoots));
    if (n.result.index.truncated) notes.push(t('netNoteIndexTruncated'));
    notes.push(t('netNoteInvisible'));
    const ul = P.el('ul', 'ion-findings');
    for (const x of notes) ul.appendChild(P.el('li', 'ion-finding info', `ℹ️ ${x}`));
    box.appendChild(ul);
    // F-NET-05: lista adresów do ponownego pobrania (potwierdzenie = przycisk).
    const c = n.candidates || [];
    P.show(els.netReconstructBox, c.length > 0);
    els.netReconstructList.textContent = '';
    for (const x of c.slice(0, 30)) els.netReconstructList.appendChild(P.el('li', 'ion-wrap-anywhere', `GET ${NR().redactUrl(x.url)}${x.sameOrigin ? '' : ` — ${t('netNeedsDomain')}`}`));
    els.btnNetReconstruct.textContent = t('btnNetReconstruct', c.length);
    P.show(els.btnNetAllowOrigins, !!(n.missingOrigins && n.missingOrigins.length));
    els.netStoredNote.textContent = n.stored ? t(n.bodiesSaved ? 'netStoredWithBodies' : 'netStoredNoBodies', Math.round(n.stored.bytes / 1024)) + (n.stored.trimmed ? ` ${t('netStoredTrimmed')}` : '') : '';
  }

  function requestRows(n) {
    const kind = els.netFilterKind.value;
    const onlyUsed = els.netOnlyUsed.checked;
    const q = els.netSearch.value.trim().toLowerCase();
    return n.records.filter((r) => (kind === 'all' || r.kind === kind) && (!onlyUsed || (n.result.byRequest[r.id] || []).length) && (!q || String(r.url).toLowerCase().includes(q)));
  }

  function ensureTables() {
    if (reqTable) return;
    reqTable = P.createTable({
      container: els.netTable,
      pageSize: 50,
      columns: [
        { labelKey: 'colKind', value: (r) => t(KIND_KEYS[r.kind] || 'netKindResource'), role: 'badge' },
        { labelKey: 'colRequest', value: (r) => P.netRequestLabel(r), cls: 'ion-col-text', role: 'primary' },
        { labelKey: 'colType', value: (r) => clip(r.contentType || '', 40), role: 'secondary' },
        { labelKey: 'colStart', value: (r) => ms(r.start) },
        { labelKey: 'colDuration', value: (r) => (typeof r.start === 'number' && typeof r.end === 'number' ? ms(r.end - r.start) : '—') },
        { labelKey: 'colSize', value: (r) => (typeof r.size === 'number' ? `${Math.round(r.size / 102.4) / 10} KB` : '—') },
        { labelKey: 'colSource', value: (r) => t(SOURCE_KEYS[r.source] || 'netSourceHook') + (r.reconstructed ? ` + ${t('netReconstructedShort')}` : '') },
        { labelKey: 'colElements', value: (r) => String((P.netFor() ? P.netFor().result.byRequest[r.id] || [] : []).length) },
      ],
      rowId: (r) => 'req:' + r.id,
      rowClass: (r) => (r.id === selected ? 'ion-row-selected' : r.error ? 'ion-row-warn' : ''),
      onRowClick: (r) => P.netSelectRequest(r.id),
    });
    mapTable = P.createTable({
      container: els.netMapTable,
      pageSize: 50,
      columns: [
        { labelKey: 'colOrigin', value: (x) => P.originShort(x.origin), cls: 'ion-col-origin', role: 'badge' },
        { labelKey: 'colKind', value: (x) => t(ITEM_KIND_KEYS[x.kind] || 'kindText') },
        { labelKey: 'colValue', value: (x) => clip(x.value, 120), cls: 'ion-col-text', role: 'primary' },
        { labelKey: 'colRequest', value: (x) => (x.attribution ? P.netRequestLabel(recById(P.netFor(), x.attribution.requestId)) : '—'), cls: 'ion-col-text', role: 'secondary' },
        { labelKey: 'colMethod', value: (x) => (x.attribution ? t(METHOD_KEYS[x.attribution.method]) : x.candidates.length ? t('netCandidates', x.candidates.length) : '—') },
        { labelKey: 'colConfidence', value: (x) => (x.attribution ? t(CONF_KEYS[x.attribution.confidence]) : '—') },
        { labelKey: 'colAppeared', value: (x) => ms(x.first) },
        { labelKey: 'colScript', value: (x) => (x.scripts.length ? clip(NR().path(x.scripts[x.scripts.length - 1]), 60) : '') },
      ],
      rowId: (x) => x.elementId,
      rowClass: (x) => `o-row o-${x.origin}`,
      onRowClick: (x) => {
        if (x.elementId) P.scrollToElement(x.elementId);
        if (x.attribution) P.netSelectRequest(x.attribution.requestId, true);
      },
    });
  }

  function mapRows(n) {
    const f = els.netMapFilter.value;
    return n.result.items.filter((x) => (x.origin === 'csr-added' || x.origin === 'ssr-modified' || x.scripts.length) && (f === 'all' || (f === 'attributed' ? !!x.attribution : f === 'none' ? !x.attribution : x.attribution && x.attribution.confidence === f)));
  }

  function renderTables(n) {
    ensureTables();
    const rows = requestRows(n);
    els.netCount.textContent = t('netCount', rows.length, n.records.length);
    reqTable.setRows(rows);
    const m = mapRows(n);
    els.netMapCount.textContent = t('netMapCount', m.length);
    mapTable.setRows(m);
  }

  // F-NET-04: klik w żądanie → szczegóły + podświetlenie elementów na stronie.
  P.netSelectRequest = async function netSelectRequest(id, noHighlight) {
    const n = P.netFor();
    if (!n) return null;
    const r = recById(n, id);
    if (!r) return null;
    selected = id;
    const box = els.netDetail;
    box.textContent = '';
    P.show(box, true);
    box.appendChild(P.el('div', 'ion-card-title', P.netRequestLabel(r)));
    const dl = P.el('dl', 'ion-dl ion-wrap-anywhere');
    const row = (k, v) => {
      if (v === null || v === undefined || v === '') return;
      dl.append(P.el('dt', null, t(k)), P.el('dd', null, String(v)));
    };
    row('netDetailUrl', NR().redactUrl(r.url));
    row('netDetailKind', t(KIND_KEYS[r.kind] || 'netKindResource'));
    row('netDetailStatus', r.status);
    row('netDetailType', r.contentType);
    row('netDetailTimes', `${ms(r.start)} → ${ms(r.headersAt)} → ${ms(r.end)}`);
    row('netDetailSource', t(SOURCE_KEYS[r.source] || 'netSourceHook') + (r.reconstructed ? ` · ${t('netReconstructedLong')}` : '') + (r.unconfirmed ? ` · ${t('netUnconfirmed')}` : ''));
    if (r.gql) row('netDetailGraphql', `${r.gql.op || '—'} · ${r.gql.query}`);
    if (r.headers && Object.keys(r.headers).length) row('netDetailHeaders', Object.entries(NR().redactHeaders(r.headers)).map(([k, v]) => `${k}: ${v}`).join('\n'));
    if (r.messages) row('netDetailMessages', t('netMessagesCount', r.messages.length) + (r.messagesCapped ? ` ${t('netCapped')}` : ''));
    if (r.noBody) row('netDetailNoBody', t({ opaque: 'netNoBodyOpaque', type: 'netNoBodyType', budget: 'netNoBodyBudget' }[r.noBody] || 'netNoBodyOther'));
    if (r.error) row('netDetailError', r.error);
    box.appendChild(dl);
    const body = typeof r.body === 'string' ? r.body : r.messages ? r.messages.map((m) => m.data || (m.bin ? `[bin ${m.size} B]` : '')).join('\n') : '';
    if (body) {
      const d = P.el('details', 'ion-raw');
      d.appendChild(P.el('summary', null, t('netBodyPreview', Math.round(body.length / 1024))));
      d.appendChild(P.el('p', 'ion-muted', t('netBodyWarning')));
      d.appendChild(P.el('pre', null, clip(body, 20000)));
      box.appendChild(d);
    }
    const ids = n.result.byRequest[id] || [];
    const items = ids.map((x) => n.byItem.get(x)).filter(Boolean);
    box.appendChild(P.el('p', null, t('netFilled', items.length)));
    const ul = P.el('ul', 'ion-findings');
    for (const it of items.slice(0, 200)) {
      const li = P.el('li', `ion-finding ${it.attribution.confidence === 'low' ? 'warning' : 'info'}`, `${t(ITEM_KIND_KEYS[it.kind] || 'kindText')}: ${clip(it.value, 100)} — ${attLabel(it.attribution)}`);
      if (it.elementId) {
        P.makeClickable(li, () => P.scrollToElement(it.elementId), 'tipRowScroll');
      }
      ul.appendChild(li);
    }
    box.appendChild(ul);
    if (reqTable) reqTable.setRows(requestRows(n));
    if (!noHighlight) {
      const hl = items.filter((x) => x.elementId).map((x) => ({ id: x.elementId, label: `${t(CONF_KEYS[x.attribution.confidence])}`, kind: { high: 'default', medium: 'warning', low: 'info' }[x.attribution.confidence], title: `${P.netRequestLabel(r)} · ${attLabel(x.attribution)}` }));
      if (hl.length) {
        const res = await P.highlight('net', hl);
        els.netHlStatus.textContent = res && res.ok ? t('highlightShown', res.shown) : t('highlightFailed');
      } else els.netHlStatus.textContent = t('netNothingToHighlight');
    }
    return items.length;
  };

  // F-SSR-05: oś czasu (ms od startu nawigacji) — elementy i żądania.
  function renderTimeline(n) {
    const box = els.netTimeline;
    box.textContent = '';
    const items = n.result.items.filter((x) => typeof x.first === 'number' && x.origin !== 'ssr-removed').sort((a, b) => a.first - b.first);
    if (!items.length) {
      box.appendChild(P.el('p', 'ion-muted', t(n.mode === 'after' ? 'netTimelineNeedsRecording' : 'netTimelineEmpty')));
      return;
    }
    const reqs = n.records.filter((r) => typeof r.start === 'number');
    const max = Math.max(1, ...items.map((x) => x.first), ...reqs.map((r) => r.end || r.start));
    box.appendChild(P.el('p', 'ion-muted', t(n.mode === 'record' ? 'netTimelineFromNav' : 'netTimelineFromInjection', Math.round(max))));
    const list = P.el('div', 'ion-timeline');
    const bar = (cls, from, to, label, title) => {
      const line = P.el('div', 'ion-tl-row');
      line.appendChild(P.el('span', 'ion-tl-label', label));
      const track = P.el('span', 'ion-tl-track');
      const b = P.el('span', `ion-tl-bar ${cls}`);
      b.style.left = `${(100 * from) / max}%`;
      b.style.width = `${Math.max(0.6, (100 * (to - from)) / max)}%`;
      b.title = title;
      track.appendChild(b);
      line.appendChild(track);
      return line;
    };
    const merged = [];
    for (const r of reqs) merged.push({ t: r.start, node: bar(`req k-${r.kind}`, r.start, r.end || r.start, `${ms(r.start)} ${clip(P.netRequestLabel(r), 50)}`, `${P.netRequestLabel(r)} · ${ms(r.start)} → ${ms(r.end)}`) });
    for (const x of items.slice(0, MAX_TIMELINE)) {
      const node = bar(`el o-${x.origin}`, x.first, x.first, `${ms(x.first)} ${P.originShort(x.origin)} ${clip(x.value, 50)}`, `${t(ITEM_KIND_KEYS[x.kind] || 'kindText')}: ${clip(x.value, 120)}${x.attribution ? ` · ${P.netRequestLabel(recById(n, x.attribution.requestId))}` : ''}`);
      if (x.elementId) {
        P.makeClickable(node, () => P.scrollToElement(x.elementId), 'tipRowScroll');
      }
      merged.push({ t: x.first, node });
    }
    merged.sort((a, b) => a.t - b.t);
    for (const m of merged) list.appendChild(m.node);
    box.appendChild(list);
    if (items.length > MAX_TIMELINE) box.appendChild(P.el('p', 'ion-muted', t('netTimelineMore', items.length - MAX_TIMELINE)));
  }

  function renderAll() {
    const n = P.netFor();
    P.show(els.netOutput, !!n);
    renderState();
    if (!n) return;
    renderSummary(n);
    renderTables(n);
    renderTimeline(n);
    if (selected && recById(n, selected)) P.netSelectRequest(selected, true);
    else P.show(els.netDetail, false);
  }

  // ---------- eksport (F-EXP-01) — domyślnie bez ciał ----------
  P.netRows = function netRows() {
    const n = P.netFor();
    return n ? NR().exportRows(n.records, n.result, { bodies: !!(els.netExportBodies && els.netExportBodies.checked) }) : [];
  };

  P.netMapRows = function netMapRows() {
    const n = P.netFor();
    if (!n) return [];
    return mapRows(n).map((x) => ({
      origin: P.originLabel(x.origin),
      kind: t(ITEM_KIND_KEYS[x.kind] || 'kindText'),
      value: x.value,
      request: x.attribution ? P.netRequestLabel(recById(n, x.attribution.requestId)) : '',
      method: x.attribution ? t(METHOD_KEYS[x.attribution.method]) : '',
      confidence: x.attribution ? t(CONF_KEYS[x.attribution.confidence]) : '',
      appeared: typeof x.first === 'number' ? Math.round(x.first) : '',
      script: x.scripts.map((u) => NR().redactUrl(u)).join(' | '),
    }));
  };

  P.netJson = function netJson() {
    const n = P.netFor();
    if (!n) return null;
    const bodies = !!(els.netExportBodies && els.netExportBodies.checked);
    return {
      url: n.url,
      mode: n.mode,
      at: n.at,
      bodiesIncluded: bodies,
      stats: n.result.stats,
      requests: NR().forStorage(n.records, { bodies, budget: Infinity }).records,
      elements: n.result.items.filter((x) => x.attribution || x.scripts.length || typeof x.first === 'number').map((x) => ({ elementId: x.elementId, kind: x.kind, origin: x.origin, value: x.value, appearedMs: x.first, attribution: x.attribution, scripts: x.scripts.map((u) => NR().redactUrl(u)), candidates: x.candidates })),
    };
  };

  // ---------- F-NET-03: „Skąd pochodzi ten element” ----------
  P.netForElement = async function netForElement(selector) {
    const n = P.netFor();
    if (!n) return null;
    const ids = await P.sendToTab({ type: MSG.ELEMENT_IDS, selector }, 0);
    if (!ids || !ids.ok || !ids.found) return { missing: true };
    let row = (ids.self && n.byItem.get(ids.self)) || null;
    let via = 'self';
    if (!row || (!row.attribution && !row.scripts.length)) {
      const anc = ids.ancestor && n.byItem.get(ids.ancestor);
      if (anc && (anc.attribution || anc.scripts.length || !row)) {
        row = anc;
        via = 'ancestor';
      }
    }
    const within = (ids.within || []).map((x) => n.byItem.get(x)).filter((x) => x && x.attribution);
    return { row, via, within };
  };

  P.renderElementSource = async function renderElementSource() {
    const box = els.elSource;
    if (!box) return null;
    box.textContent = '';
    const el = state.picked;
    const n = P.netFor();
    P.show(els.btnElSource, !!el && !n && !el.frameId);
    if (!el) return null;
    if (el.frameId) {
      box.appendChild(P.el('p', 'ion-muted', t('elSsrFrameOnly')));
      return null;
    }
    if (!n) {
      box.appendChild(P.el('p', 'ion-muted', t('elSourceNone')));
      return null;
    }
    const r = await P.netForElement(el.selector);
    box.textContent = '';
    if (!r || r.missing) {
      box.appendChild(P.el('p', 'ion-muted', t('elSsrMissing')));
      return null;
    }
    const row = r.row;
    if (row && row.attribution) {
      const a = row.attribution;
      const rec = recById(n, a.requestId);
      const p = P.el('p', `ion-finding ${a.confidence === 'low' ? 'warning' : 'info'}`);
      p.textContent = `${r.via === 'ancestor' ? t('elSourceViaAncestor') + ' ' : ''}${P.netRequestLabel(rec)} — ${attLabel(a)}`;
      box.appendChild(p);
      const dl = P.el('dl', 'ion-dl ion-wrap-anywhere');
      dl.append(P.el('dt', null, t('netDetailUrl')), P.el('dd', null, NR().redactUrl(rec.url)));
      dl.append(P.el('dt', null, t('colAppeared')), P.el('dd', null, `${ms(row.first)}${rec && typeof rec.end === 'number' ? ` · ${t('elSourceResponseAt', ms(rec.headersAt || rec.end))}` : ''}`));
      if (a.conflicts && a.conflicts.length) dl.append(P.el('dt', null, t('elSourceConflicts')), P.el('dd', null, a.conflicts.map((c) => `${c.method ? t(METHOD_KEYS[c.method]) : c.attr} → ${P.netRequestLabel(recById(n, c.requestId))}`).join('; ')));
      box.appendChild(dl);
      const ex = C().excerpt(rec, row.value);
      if (ex && ex.text) {
        box.appendChild(P.el('p', 'ion-muted', t('elSourceExcerpt')));
        const pre = P.el('pre', 'ion-excerpt');
        if (ex.at >= 0) pre.append(document.createTextNode(ex.text.slice(0, ex.at)), P.el('mark', null, ex.text.slice(ex.at, ex.at + ex.length)), document.createTextNode(ex.text.slice(ex.at + ex.length)));
        else pre.textContent = ex.text;
        box.appendChild(pre);
      }
    } else if (row && (row.origin === 'csr-added' || row.origin === 'ssr-modified')) {
      box.appendChild(P.el('p', 'ion-finding warning', t('elSourceUnknown', P.originLabel(row.origin)) + (row.candidates.length ? ` ${t('netCandidates', row.candidates.length)}` : '')));
    } else if (row) box.appendChild(P.el('p', 'ion-finding info', t('elSourceSsr', P.originLabel(row.origin))));
    if (row && row.scripts.length) box.appendChild(P.el('p', 'ion-muted ion-wrap-anywhere', t('elSourceScripts', row.scripts.map((u) => NR().path(NR().redactUrl(u))).join(' ← '))));
    if (r.within.length) {
      const reqs = new Map();
      for (const x of r.within) reqs.set(x.attribution.requestId, (reqs.get(x.attribution.requestId) || 0) + 1);
      box.appendChild(P.el('p', null, t('elSourceWithin', r.within.length, [...reqs].map(([id, c]) => `${P.netRequestLabel(recById(n, id))} ×${c}`).join('; '))));
    }
    if (!row && !r.within.length) box.appendChild(P.el('p', 'ion-muted', t('elSsrNoItems')));
    return r;
  };

  // F-SCH-03: żądanie / skrypt bloku JSON-LD (zakładka Schema).
  P.netSourceText = function netSourceText(elementId) {
    const n = P.netFor();
    const x = n && elementId ? n.byItem.get(elementId) : null;
    if (!x) return null;
    const parts = [];
    if (x.attribution) parts.push(t('schemaNetRequest', P.netRequestLabel(recById(n, x.attribution.requestId)), attLabel(x.attribution)));
    if (x.scripts.length) parts.push(t('schemaNetScript', NR().path(NR().redactUrl(x.scripts[x.scripts.length - 1]))));
    return parts.length ? parts.join(' · ') : null;
  };

  // ---------- rejestracja zakładki ----------
  P.views.network = {
    render(a) {
      P.show(els.networkPlaceholder, !a);
      P.show(els.networkResults, !!a);
      if (a && pendingRec && state.tab && pendingRec.tabId === state.tab.id && !state.net) adoptRecording();
      renderAll();
    },
    clear() {
      P.show(els.networkPlaceholder, true);
      P.show(els.networkResults, false);
      P.show(els.netOutput, false);
      // Nawigacja kończy obserwację na żywo (hooki zniknęły razem z dokumentem).
      if (state.net && (state.net.mode === 'live' || state.net.mode === 'record') && !state.net.finishing) stopPolling();
      const keepRecording = state.net && state.net.mode === 'record' && !state.net.result && !state.net.finishing;
      if (!keepRecording) state.net = null;
      selected = null;
      if (els.netDetail) P.show(els.netDetail, false);
      for (const el of [els.netHlStatus, els.netLiveState]) if (el) el.textContent = '';
      if (!pendingRec) setStatus('');
    },
    onHighlight(group) {
      if (group !== 'net' && els.netHlStatus) els.netHlStatus.textContent = '';
    },
  };

  // v1.6.3 (WK-15 a): zapis mapy AJAX w pamięci strony jest usuwany, gdy panel się zamyka (nic nie zostaje w karcie bez właściciela).
  // Trwające nagrywanie (bez wyniku) nie jest ruszane. Fire-and-forget — przy pagehide nie ma czasu czekać na odpowiedź.
  P.netDiscard = function netDiscard() {
    const n = state.net;
    if (!n || n.finishing || !n.result || typeof n.tabId !== 'number') return false;
    try {
      chrome.tabs.sendMessage(n.tabId, { type: MSG.NET_DISCARD }, { frameId: 0 }, () => void chrome.runtime.lastError);
    } catch {
      /* karta już nie istnieje */
    }
    return true;
  };

  P.bindNetworkEvents = async function bindNetworkEvents() {
    window.addEventListener('pagehide', () => P.netDiscard());
    const opt = (sel, value, text) => {
      const o = P.el('option', null, text);
      o.value = value;
      sel.appendChild(o);
    };
    opt(els.netFilterKind, 'all', t('filterAll'));
    for (const k of Object.keys(KIND_KEYS)) opt(els.netFilterKind, k, t(KIND_KEYS[k]));
    for (const [v, k] of [['attributed', 'netMapAttributed'], ['none', 'netMapNone'], ['high', 'confHigh'], ['medium', 'confMedium'], ['low', 'confLow'], ['all', 'filterAll']]) opt(els.netMapFilter, v, t(k));
    P.bindBusy(els.btnNetAnalyze, () => P.netAnalyze({ fresh: true }));
    els.btnNetLive.addEventListener('click', () => P.netLive());
    // Prośba o zgodę musi paść synchronicznie w geście — netRecord woła onAllowDomain od razu.
    els.btnNetRecord.addEventListener('click', () => P.netRecord());
    els.btnNetStop.addEventListener('click', () => P.netFinish());
    P.bindBusy(els.btnNetReconstruct, () => P.netReconstruct());
    els.btnNetAllowOrigins.addEventListener('click', () => P.requestPendingOrigins().then((ok) => ok && P.netReconstruct()));
    for (const el of [els.netFilterKind, els.netOnlyUsed, els.netMapFilter]) el.addEventListener('change', () => P.netFor() && renderTables(P.netFor()));
    els.netSearch.addEventListener('input', () => P.netFor() && renderTables(P.netFor()));
    P.bindBusy(els.btnElSource, () => P.netAnalyze({ fresh: true }));
    const s = await settings();
    els.netNoHooks.checked = !s.hooks;
    els.netSaveBodies.checked = s.bodies;
    els.netNoHooks.addEventListener('change', () => P.Storage.updateSettings({ netHooks: !els.netNoHooks.checked }));
    els.netSaveBodies.addEventListener('change', () => P.Storage.updateSettings({ recBodies: els.netSaveBodies.checked }));
  };
})();
