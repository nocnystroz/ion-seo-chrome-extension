/*
 * Ion SEO — tryb zaawansowany w panelu (v0.6.0): pełny łańcuch przekierowań
 * (F-HTTP-03) z nagrań service workera (background/advanced.js, webRequest).
 *
 *  - Zakładka HTTP: karta „Łańcuch przekierowań (ADV)” — hopy nawigacji
 *    karty (kody, Location, nagłówki, czas) + nawigacje po stronie klienta
 *    połączone heurystyką czasu (meta refresh / JS). Odczyt danych z SW to
 *    zero żądań sieciowych.
 *  - PPM „Śledź przekierowania linku”: P.traceRedirects(url) — jedno żądanie
 *    GET z panelu (bez cookies, po zgodzie na domenę), hopy z webRequest;
 *    meta refresh / nagłówek Refresh / literał JS w odpowiedzi HTML → kolejne
 *    żądanie (≤ 5), każde z tą samą bramką zgody.
 * Bez ADV: karta pokazuje, co daje tryb i link do Ustawień; nic nie wysyła.
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state, MSG, Permissions } = P;
  const RC = () => IonSEO.RedirectChain;

  const CLIENT_KEYS = { 'refresh-header': 'advKindRefresh', 'meta-refresh': 'advKindMeta', js: 'advKindJs', client: 'advKindClient' };

  function noHash(u) {
    return String(u || '').replace(/#.*$/, '');
  }

  // Panel → service worker (komunikaty ADV_*). Brak odpowiedzi = null.
  P.advSend = function advSend(message) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (res) => {
          void chrome.runtime.lastError;
          resolve(res || null);
        });
      } catch {
        resolve(null);
      }
    });
  };

  // Hopy nawigacji karty z storage.session (przez SW) — po każdym skanie.
  async function loadHops(tabId) {
    const res = await P.advSend({ type: MSG.ADV_HOPS, tabId });
    state.hops = res && res.ok ? Object.assign({ tabId, at: Date.now() }, res) : { tabId, active: false, enabled: false, permission: false, chains: [] };
    return state.hops;
  }
  P.loadHops = loadHops;
  P.scanHooks.push((tabId) => loadHops(tabId));

  /*
   * Łańcuch dla bieżącego adresu: ostatnia nawigacja kończąca się na
   * scan.url (+ poprzednie połączone przekierowaniem klienta).
   * → wynik RedirectChain.analyze z polami parts, links albo null.
   */
  P.hopsFor = function hopsFor(scan) {
    const h = state.hops;
    if (!h || !scan || !state.tab || h.tabId !== state.tab.id || !h.chains.length) return null;
    const nav = RC().navigationFor(h.chains, scan.url);
    if (!nav) return null;
    const last = nav.chains[nav.chains.length - 1];
    if (noHash((last.hops[last.hops.length - 1] || {}).url) !== noHash(scan.url)) return null;
    const hops = RC().flatten(nav.chains, nav.links);
    return Object.assign(RC().analyze(hops, { error: last.error, truncated: nav.chains.some((c) => c.truncated) }), { links: nav.links, startedAt: nav.chains[0].startedAt });
  };

  // ---------- „Śledź przekierowania linku” (PPM, F-HTTP-03) ----------

  function isHtml(res) {
    return /html/i.test(String((res && res.headers && res.headers['content-type']) || ''));
  }

  /*
   * traceRedirects(url) → { ok:true, hops, result, response, blocked:[origin] }
   *   | { ok:false, error:'adv-off'|'needs-permission'|'not-observed', origin? }
   */
  P.traceRedirects = async function traceRedirects(url) {
    // Najpierw stan trybu (bez ADV — zwykłe sprawdzenie, bez prośby o zgodę).
    const probe = await P.advSend({ type: MSG.ADV_HOPS, tabId: -1 });
    if (!probe || !probe.active) return { ok: false, error: 'adv-off', enabled: !!(probe && probe.enabled), permission: !!(probe && probe.permission), restart: !!(probe && probe.restart) };
    const parts = [];
    const links = [];
    let cur = noHash(url);
    let response = null;
    for (let i = 0; i <= RC().LIMITS.clientHops; i++) {
      const pattern = Permissions.originFromUrl(cur);
      if (!pattern) break;
      if (!(await Permissions.contains([pattern]))) {
        if (!parts.length) return { ok: false, error: 'needs-permission', origin: pattern };
        parts.push({ hops: [{ url: cur, status: null, headers: {}, hidden: true, kind: 'http' }] });
        break;
      }
      const begin = await P.advSend({ type: MSG.ADV_TRACE_BEGIN, url: cur });
      if (!begin || !begin.active) return { ok: false, error: 'adv-off', enabled: !!(begin && begin.enabled), permission: !!(begin && begin.permission) };
      response = await P.fetchForTrace(cur);
      const end = await P.advSend({ type: MSG.ADV_TRACE_END, token: begin.token });
      const chains = (end && end.ok && end.chains) || [];
      const chain = chains.filter((c) => c.hops.length).pop();
      if (!chain) {
        if (!parts.length) return { ok: false, error: 'not-observed', response };
        break;
      }
      parts.push(chain);
      const last = chain.hops[chain.hops.length - 1];
      if (!response || !response.ok || !last || last.hidden || !(last.status >= 200 && last.status < 300) || !isHtml(response)) break;
      const raw = IonSEO.RawDoc.parse(response.text || '', response.finalUrl || cur);
      const next = RC().clientTarget(raw, response.headers, response.finalUrl || cur);
      if (!next) break;
      links.push(next.kind);
      // Pętla po stronie klienta: adres już był — dopisz go i zakończ.
      if (parts.some((p) => p.hops.some((h) => noHash(h.url) === next.url))) {
        parts.push({ hops: [{ url: next.url, status: null, headers: {}, kind: 'http', repeat: true }] });
        break;
      }
      cur = next.url;
    }
    const hops = RC().flatten(parts, links);
    const lastChain = parts[parts.length - 1] || {};
    const result = RC().analyze(hops, { error: lastChain.error, truncated: parts.some((p) => p.truncated) });
    const blocked = [...new Set(hops.filter((h) => h.hidden).map((h) => Permissions.originFromUrl(h.url)).filter(Boolean))];
    return { ok: true, hops, result, response, blocked };
  };

  // ---------- widok ----------

  function kindLabel(h) {
    if (h.hidden) return t('advKindHidden');
    if (h.clientKind) return t(CLIENT_KEYS[h.clientKind] || 'advKindClient');
    if (h.error) return t('advKindError');
    if (h.status >= 300 && h.status < 400) return t('advKindHttp', h.status);
    return t('advKindFinal');
  }

  function statusText(h) {
    if (h.hidden) return '—';
    if (h.error) return h.error;
    return h.statusLine || (h.status ? String(h.status) : '—');
  }

  /*
   * Tabela hopów: #, adres, status, następny adres (Location / klient),
   * rodzaj, czas, nagłówki (rozwijane). Dane strony tylko przez textContent.
   */
  P.renderHopTable = function renderHopTable(container, result) {
    container.textContent = '';
    if (!result || !result.hops.length) return;
    const tbl = P.el('table', 'ion-table ion-hops-table');
    const head = P.el('tr');
    for (const k of ['colNumber', 'colUrl', 'colStatus', 'colLocation', 'colKind', 'colDuration', 'colHeaders']) head.appendChild(P.el('th', null, t(k)));
    tbl.appendChild(head);
    result.hops.forEach((h, i) => {
      const cls = h.hidden ? 'ion-row-muted' : h.error || h.status >= 400 ? 'ion-row-error' : h.status >= 300 || h.clientKind ? 'ion-row-redirect' : null;
      const tr = P.el('tr', cls);
      tr.dataset.hop = String(i + 1);
      tr.append(P.el('td', null, String(i + 1)), P.el('td', 'ion-col-url', h.url), P.el('td', null, statusText(h)), P.el('td', 'ion-col-url', h.location || ''), P.el('td', null, kindLabel(h)), P.el('td', null, typeof h.ms === 'number' ? `${h.ms} ms` : ''));
      const td = P.el('td');
      const names = Object.keys(h.headers || {});
      if (names.length) {
        const det = P.el('details');
        det.appendChild(P.el('summary', null, t('advHeadersCount', names.length)));
        const dl = P.el('dl', 'ion-dl ion-wrap-anywhere');
        for (const n of names) dl.append(P.el('dt', null, n), P.el('dd', null, h.headers[n]));
        det.appendChild(dl);
        td.appendChild(det);
      }
      if (h.hidden) td.appendChild(P.el('span', 'ion-muted', t('advHiddenNote')));
      tr.appendChild(td);
      tbl.appendChild(tr);
    });
    const wrap = P.el('div', 'ion-table-wrap');
    wrap.appendChild(tbl);
    container.appendChild(wrap);
  };

  P.hopSummaryText = function hopSummaryText(result) {
    if (!result) return '';
    const codes = result.hops.map((h) => (h.hidden ? '?' : h.clientKind ? `${h.status || ''}→${t(CLIENT_KEYS[h.clientKind] || 'advKindClient')}` : String(h.status || h.error || '—')));
    return t('advSummary', result.redirects, codes.join(' → '), result.finalUrl || '—');
  };

  P.renderAdvCard = function renderAdvCard() {
    if (!els.advCard) return;
    const h = state.hops;
    const active = !!(h && h.active);
    P.show(els.advOff, !active);
    P.show(els.advOn, active);
    if (!active) {
      els.advOffText.textContent = h && h.restart ? t('advOffRestart') : h && h.enabled && !h.permission ? t('advOffNoPermission') : t('advOffHint');
      return;
    }
    const a = state.analysis;
    const r = a && a.hops && a.hops.hops ? a.hops : null;
    els.advSummary.textContent = r ? P.hopSummaryText(r) : t(state.scan ? 'advNoChain' : 'needAnalysis');
    P.renderFindings(els.advFindings, r ? r.findings : []);
    P.renderHopTable(els.advHops, r);
    P.show(els.advExport, !!r);
  };

  // Wiersze eksportu (hopy nawigacji karty albo ostatniego śledzenia z PPM).
  P.hopRows = function hopRows(result) {
    if (!result) return [];
    // v1.7.2 (F-04): eksport CSV / XLSX tylko po redakcji (adresy, Location, nagłówki) — jak HAR i raporty.
    return IonSEO.RedirectChain.redactResult(result).hops.map((h, i) => ({ n: i + 1, url: h.url, status: h.hidden ? '' : h.status === null ? h.error || '' : h.status, location: h.location || '', kind: kindLabel(h), ms: typeof h.ms === 'number' ? h.ms : '', headers: Object.entries(h.headers || {}).map(([k, v]) => `${k}: ${v}`).join(' | ') }));
  };

  P.bindAdvancedEvents = function bindAdvancedEvents() {
    if (els.btnAdvOptions) els.btnAdvOptions.addEventListener('click', () => chrome.runtime.openOptionsPage && chrome.runtime.openOptionsPage());
    if (els.btnAdvRefresh) {
      els.btnAdvRefresh.addEventListener('click', async () => {
        if (!state.tab) return;
        await loadHops(state.tab.id);
        P.rebuildAnalysis();
        P.renderAdvCard();
      });
    }
  };
})();
