/*
 * Ion SEO — zakładka „Narzędzia” (v0.5.0, inspiracja Web Developer):
 * F-DEV-01 wyłącz CSS (z przywróceniem bez przeładowania), F-DEV-02 obrysy
 * (landmarki, nagłówki, tabele, ramki, przestarzałe znaczniki, zasoby http),
 * F-DEV-03 informacje o stronie (meta, link, skrypty, style, nazwy cookies),
 * F-DEV-05 powiększenie strony 25–200% (chrome.tabs.setZoom — bez
 * dodatkowych uprawnień). F-DEV-04 „bez JS” = sandbox w zakładce SSR vs CSR.
 * v1.1.0: F-DEV-06 „Wyłącz JS na tej karcie” — popup/modules/jsOff.js.
 */
(function () {
  const P = window.IonPanel;
  const { els, t, state, MSG } = P;

  P.GROUP_VIEWS['dev-outline'] = 'tools';
  const OUTLINE_KEYS = { landmarks: 'olLandmarks', headings: 'olHeadings', tables: 'olTables', frames: 'olFrames', deprecated: 'olDeprecated', insecure: 'olInsecure' };
  const PARTY_KEYS = { first: 'partyFirst', third: 'partyThird', inline: 'partyInline' };

  async function ensureContent() {
    if (!state.tab || !P.hasAccess()) {
      els.toolsStatus.textContent = t('analyzeNoAccess');
      return false;
    }
    if (!state.contentReady) state.contentReady = await P.injectContent(state.tab.id, 0);
    return state.contentReady;
  }

  function setCssButton(off) {
    els.btnToolsCss.textContent = t(off ? 'btnCssOn' : 'btnCssOff');
    els.btnToolsCss.setAttribute('aria-pressed', off ? 'true' : 'false');
  }

  P.toolsToggleCss = async function toolsToggleCss() {
    if (!(await ensureContent())) return null;
    const cur = await P.sendToTab({ type: MSG.DEV_STATE }, 0);
    const res = await P.sendToTab({ type: MSG.DEV_TOGGLE_CSS, off: !(cur && cur.cssOff) }, 0);
    if (!res || !res.ok) {
      els.toolsStatus.textContent = t('toolsFailed');
      return null;
    }
    setCssButton(res.cssOff);
    els.toolsStatus.textContent = res.cssOff ? t('cssOffDone', res.sheets, res.adopted, res.inline) : t('cssOnDone');
    return res;
  };

  P.toolsOutline = async function toolsOutline() {
    if (state.highlighted === 'dev-outline') {
      await P.clearHighlight();
      return null;
    }
    if (!(await ensureContent())) return null;
    const res = await P.sendToTab({ type: MSG.DEV_OUTLINE, kind: els.toolsOutlineKind.value }, 0);
    if (!res || !res.ok) {
      els.toolsStatus.textContent = t('highlightFailed');
      return null;
    }
    // Nakładka już pokazana przez content script — panel tylko zapamiętuje grupę.
    if (state.highlighted && state.highlighted !== 'dev-outline') await P.sendToTab({ type: MSG.CLEAR_HIGHLIGHT, group: state.highlighted }, 0);
    P.setHighlighted('dev-outline');
    els.toolsStatus.textContent = t('outlineShown', res.shown, res.total, res.invisible);
    return res;
  };

  function table(container, heads, rows) {
    container.textContent = '';
    if (!rows.length) {
      container.appendChild(P.el('p', 'ion-muted', t('tableEmpty')));
      return;
    }
    const wrap = P.el('div', 'ion-table-wrap');
    const tbl = P.el('table', 'ion-table');
    const tr = P.el('tr');
    for (const h of heads) tr.appendChild(P.el('th', null, t(h)));
    tbl.appendChild(tr);
    for (const r of rows) {
      const row = P.el('tr');
      r.forEach((v, i) => row.appendChild(P.el('td', i === 1 ? 'ion-col-url' : 'ion-col-text', v === null || v === undefined ? '' : v)));
      tbl.appendChild(row);
    }
    wrap.appendChild(tbl);
    container.appendChild(wrap);
  }

  P.toolsInfo = async function toolsInfo() {
    if (!(await ensureContent())) return null;
    const res = await P.sendToTab({ type: MSG.DEV_INFO }, 0);
    if (!res || !res.ok) {
      els.toolsStatus.textContent = t('toolsFailed');
      return null;
    }
    state.devInfo = res;
    P.show(els.toolsInfoOut, true);
    const third = res.scripts.filter((s) => s.party === 'third').length;
    els.toolsInfoSummary.textContent = t('infoSummary', res.metas.length, res.links.length, res.scripts.length, third, res.styles.length, res.cookies.length, res.doctype || '—', res.compatMode);
    table(els.toolsMetas, ['colTag', 'colValue'], res.metas.map((m) => [m.key, m.value]));
    table(els.toolsLinks, ['colRel', 'colUrl', 'colDetails'], res.links.map((l) => [l.rel, l.href, l.extra]));
    table(els.toolsScripts, ['colParty', 'colUrl', 'colDetails'], res.scripts.map((s) => [t(PARTY_KEYS[s.party]), s.src || t('infoInline', s.size), [s.type, s.flags].filter(Boolean).join(' ')]));
    table(els.toolsStyles, ['colParty', 'colUrl', 'colDetails'], res.styles.map((s) => [t(PARTY_KEYS[s.party]), s.href || t('infoInline', s.size), s.media]));
    table(els.toolsCookies, ['colName', 'colLength'], res.cookies.map((c) => [c.name, c.length]));
    return res;
  };

  // F-DEV-05: powiększenie karty (Chrome zapamiętuje je per domena).
  P.toolsZoom = async function toolsZoom(percent) {
    if (!state.tab) return null;
    const factor = Math.min(200, Math.max(25, parseInt(percent, 10) || 100)) / 100;
    try {
      await chrome.tabs.setZoom(state.tab.id, factor);
      const cur = await chrome.tabs.getZoom(state.tab.id);
      els.toolsZoomValue.textContent = `${Math.round(cur * 100)}%`;
      els.toolsZoom.value = String(Math.round(cur * 100));
      return cur;
    } catch {
      els.toolsStatus.textContent = t('zoomFailed');
      return null;
    }
  };

  async function syncZoom() {
    if (!state.tab || !chrome.tabs.getZoom) return;
    try {
      const cur = await chrome.tabs.getZoom(state.tab.id);
      els.toolsZoom.value = String(Math.round(cur * 100));
      els.toolsZoomValue.textContent = `${Math.round(cur * 100)}%`;
    } catch {
      /* karta bez dostępu (np. chrome://) */
    }
  }

  P.views.tools = {
    render() {
      P.show(els.toolsPlaceholder, false);
      P.show(els.toolsResults, true);
      // v1.1.0 (F-DEV-06): stan „bez JS” tej karty (przycisk, pasek, badge).
      if (P.jsOffStatus) P.jsOffStatus();
    },
    clear() {
      P.show(els.toolsPlaceholder, true);
      P.show(els.toolsResults, false);
      P.show(els.toolsInfoOut, false);
      setCssButton(false);
      els.toolsStatus.textContent = '';
    },
    async onShow() {
      if (P.jsOffStatus) P.jsOffStatus();
      await syncZoom();
      if (state.contentReady) {
        const cur = await P.sendToTab({ type: MSG.DEV_STATE }, 0);
        setCssButton(!!(cur && cur.cssOff));
      }
    },
    onHighlight(group) {
      els.btnToolsOutline.textContent = t(group === 'dev-outline' ? 'btnHighlightOff' : 'btnHighlightOn');
      els.btnToolsOutline.setAttribute('aria-pressed', group === 'dev-outline' ? 'true' : 'false');
    },
  };

  P.bindToolsEvents = function bindToolsEvents() {
    for (const [kind, key] of Object.entries(OUTLINE_KEYS)) {
      const opt = P.el('option', null, t(key));
      opt.value = kind;
      els.toolsOutlineKind.appendChild(opt);
    }
    els.btnToolsCss.addEventListener('click', () => P.toolsToggleCss());
    els.btnToolsOutline.addEventListener('click', () => P.toolsOutline());
    els.toolsOutlineKind.addEventListener('change', async () => {
      if (state.highlighted === 'dev-outline') {
        await P.clearHighlight();
        P.toolsOutline();
      }
    });
    els.btnToolsInfo.addEventListener('click', () => P.toolsInfo());
    els.toolsZoom.addEventListener('change', () => P.toolsZoom(els.toolsZoom.value));
    els.toolsZoom.addEventListener('input', () => (els.toolsZoomValue.textContent = `${els.toolsZoom.value}%`));
    els.btnToolsZoomReset.addEventListener('click', () => P.toolsZoom(100));
    setCssButton(false);
  };
})();
