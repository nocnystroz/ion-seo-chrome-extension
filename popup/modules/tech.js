/*
 * Ion SEO — widok „Technologie” (v1.9.0): własne reguły (shared/seo/techRules.js, MIT) i opcjonalnie
 * pobrana baza enthec/webappanalyzer (shared/seo/techDb.js, GPL-3.0). Odczyt strony przez
 * chrome.scripting.executeScript w świecie MAIN (shared/seo/techCollect.js); dopasowanie bazy w workerze
 * z limitem czasu. Żadnych żądań poza pobraniem bazy po kliknięciu. Wyniki tylko w pamięci panelu.
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { state, t } = P;
  const $ = (id) => document.getElementById(id);

  const T = (P.tech = { data: null, running: null, dbMeta: null, timeoutMs: 10000 });

  const fresh = () => T.data && state.tab && T.data.tabId === state.tab.id && T.data.url === (state.tab.url || T.data.url);
  P.techFor = () => (fresh() ? T.data : null);

  const catLabel = (c) => (IonSEO.STR.pl[`techCat_${c}`] ? t(`techCat_${c}`) : c);

  async function headers(url) {
    const noHash = (u) => String(u || '').split('#')[0];
    const out = {};
    const hops = P.hopsFor ? P.hopsFor({ url }) : null;
    const last = hops && hops.hops && hops.hops[hops.hops.length - 1];
    const http = state.http && state.tab && state.http.tabId === state.tab.id && noHash(state.http.url) === noHash(url) ? state.http.doc && state.http.doc.headers : null;
    for (const src of [last && last.headers, http]) for (const [k, v] of Object.entries(src || {})) out[String(k).toLowerCase()] = String(v);
    return out;
  }

  async function cookieNames(url, fromPage) {
    const names = new Set(fromPage);
    try {
      const ok = await new Promise((r) => chrome.permissions.contains({ permissions: ['cookies'] }, (x) => (void chrome.runtime.lastError, r(!!x))));
      if (ok && chrome.cookies) for (const c of await chrome.cookies.getAll({ url })) names.add(c.name);
    } catch {
      /* brak uprawnienia — zostają nazwy widoczne w document.cookie */
    }
    return [...names];
  }

  // Baza zewnętrzna: worker zabijany po limicie czasu. → {result, partial}
  function matchDb(entries, signals) {
    if (typeof Worker !== 'function') return Promise.resolve({ result: [], partial: true });
    return new Promise((resolve) => {
      const hits = [];
      let worker = null;
      let timer = null;
      const finish = (result, partial) => {
        clearTimeout(timer);
        if (worker) worker.terminate();
        resolve({ result, partial });
      };
      try {
        worker = new Worker('../shared/workers/techWorker.js');
      } catch {
        resolve({ result: [], partial: true });
        return;
      }
      worker.onmessage = (e) => {
        if (e.data.type === 'hit') hits.push(e.data.hit);
        else if (e.data.type === 'done') finish(e.data.result, false);
        else finish(hits, true);
      };
      worker.onerror = () => finish(hits, true);
      timer = setTimeout(() => finish(hits, true), T.timeoutMs);
      worker.postMessage({ entries, signals });
    });
  }

  async function scan() {
    if (!state.tab || !P.hasAccess()) {
      status(t('analyzeNoAccess'));
      return null;
    }
    const tabId = state.tab.id;
    status(t('techRunning'));
    const own = IonSEO.TechRules.entries();
    const db = await IonSEO.TechDb.load();
    T.dbMeta = db ? db.meta : null;
    const want = IonSEO.Tech.wanted(db ? own.concat(db.entries) : own);
    let signals;
    try {
      const res = await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, world: 'MAIN', func: IonSEO.TechCollect.collect, args: [want] });
      signals = res && res[0] && res[0].result;
    } catch {
      signals = null;
    }
    if (!signals || typeof signals !== 'object') {
      status(t('techFailed'));
      return null;
    }
    signals.headers = await headers(signals.url);
    signals.cookies = await cookieNames(signals.url, signals.cookies || []);
    const ownHits = IonSEO.Tech.match(own, signals);
    const ext = db ? await matchDb(db.entries, signals) : { result: [], partial: false };
    if (!state.tab || state.tab.id !== tabId) return null;
    T.data = {
      tabId,
      url: state.tab.url || signals.url,
      items: IonSEO.Tech.merge(ownHits, ext.result).sort((a, b) => a.name.localeCompare(b.name)),
      partial: ext.partial,
      headers: Object.keys(signals.headers).length > 0,
      db: !!db,
    };
    status(t('techFound', T.data.items.length));
    render();
    return T.data;
  }
  P.techScan = () => {
    if (!T.running) T.running = scan().finally(() => (T.running = null));
    return T.running;
  };

  function status(text) {
    const el = $('tech-status');
    if (el) el.textContent = text;
  }

  // Wiersze dla panelu i raportu: [kategoria, nazwa, wersja, dowód].
  P.techRows = function techRows() {
    const d = P.techFor();
    if (!d) return [];
    return d.items
      .map((i) => [catLabel(i.cats[0]), i.name, i.version || '—', i.implied ? t('techImplied', i.implied) : i.evidence.join(' · ')])
      .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  };

  function render() {
    const box = $('tech-list');
    if (!box) return;
    box.textContent = '';
    const d = P.techFor();
    P.show($('tech-note'), !!d);
    if (!d) return;
    const notes = [d.headers ? null : t('techNoHeaders'), d.partial ? t('techPartial') : null].filter(Boolean);
    $('tech-note').textContent = notes.join(' ');
    if (!d.items.length) {
      box.appendChild(P.el('p', 'ion-muted', t('techNone')));
      return;
    }
    let cat = null;
    let ul = null;
    for (const [category, name, version, evidence] of P.techRows()) {
      if (category !== cat) {
        cat = category;
        box.appendChild(P.el('div', 'ion-card-title', category));
        ul = P.el('ul', 'ion-list-small');
        box.appendChild(ul);
      }
      const li = P.el('li');
      li.appendChild(P.el('strong', null, version === '—' ? name : `${name} ${version}`));
      li.appendChild(P.el('span', 'ion-muted ion-tech-evidence', ` — ${evidence}`));
      ul.appendChild(li);
    }
  }

  async function renderDb(message) {
    const db = await IonSEO.TechDb.load();
    T.dbMeta = db ? db.meta : null;
    const el = $('tech-db-state');
    if (!el) return;
    el.textContent = message || (db ? t('techDbHave', db.meta.count, new Date(db.meta.at).toLocaleDateString(), db.meta.commit.slice(0, 7)) : t('techDbNone'));
    P.show($('btn-tech-db-remove'), !!db);
    $('btn-tech-db').textContent = db ? t('btnTechDbAgain') : t('btnTechDb');
  }
  P.techDbRender = renderDb;

  // Także dla karty „Włącz pełne możliwości”. → {ok, count | error}
  P.techDbDownload = async function techDbDownload(onText) {
    const say = (text) => {
      const el = $('tech-db-state');
      if (el) el.textContent = text;
      if (onText) onText(text);
    };
    say(t('techDbLoading', 0, IonSEO.TechDb.FILES.length + 1));
    const res = await IonSEO.TechDb.download({ fetch: T.fetch, onProgress: (n, all) => say(t('techDbLoading', n, all)) });
    const msg = res.ok ? t('techDbDone', res.count) : t('techDbFailed', res.error);
    say(msg);
    T.data = null;
    await renderDb(msg);
    return res;
  };

  function show() {
    renderDb();
    render();
    if (!fresh() && state.tab && P.hasAccess()) P.techScan();
    else if (!fresh()) status('');
  }

  P.views.tech = {
    render() {
      render();
    },
    clear() {
      T.data = null;
      status('');
      render();
    },
    onShow: show,
  };

  P.bindTechEvents = function bindTechEvents() {
    $('btn-tech-run').addEventListener('click', () => P.techScan());
    $('btn-tech-db').addEventListener('click', async () => {
      const res = await P.techDbDownload();
      if (res.ok && state.tab && P.hasAccess()) await P.techScan();
    });
    $('btn-tech-db-remove').addEventListener('click', async () => {
      await IonSEO.TechDb.remove();
      T.data = null;
      render();
      await renderDb(t('techDbRemoved'));
    });
  };
})();
