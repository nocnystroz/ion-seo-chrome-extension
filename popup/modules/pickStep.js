/*
 * Ion SEO — zakładka „Element”: picker (F-PCK-01), karta elementu z tagiem,
 * selektorem CSS, XPath, tekstem i atrybutami (F-PCK-02, statyczna część
 * F-PCK-04), „Ogranicz analizę do tego elementu” (F-PCK-06), „Kopiuj jako
 * Markdown” elementu (F-CNT-07) i wybór ramki (F-PCK-03). Zaznaczony tekst:
 * popup/modules/selectionStep.js.
 * Dane strony renderowane WYŁĄCZNIE przez textContent.
 */
(function () {
  const P = window.IonPanel;
  const { MSG, state, els, t } = P;

  function setStatus(text) {
    if (els.pickStatus) els.pickStatus.textContent = text || '';
  }
  P.setPickStatus = setStatus;

  function setPicking(on) {
    state.picking = on;
    P.show(els.btnPick, !on);
    P.show(els.btnPickCancel, on);
  }

  P.startPick = async function startPick(frameId) {
    P.switchView('element');
    if (!P.hasAccess()) {
      setStatus(t('pickStatusNoAccess'));
      return false;
    }
    if (typeof frameId === 'number') state.frameId = frameId;
    if (!state.contentReady) state.contentReady = await P.injectContent(state.tab.id, state.frameId);
    const res = await P.sendToTab({ type: MSG.START_PICK, hint: t('pickHintBar') });
    if (!res || !res.ok) {
      setStatus(t('pickStatusFailed'));
      return false;
    }
    setPicking(true);
    setStatus(t('pickStatusPicking'));
    return true;
  };

  P.cancelPick = async function cancelPick() {
    await P.sendToTab({ type: MSG.STOP_PICK });
    setPicking(false);
    setStatus(t('pickStatusCancelled'));
  };

  P.onPickCancelled = function onPickCancelled() {
    setPicking(false);
    setStatus(t('pickStatusCancelled'));
  };

  P.onElementPicked = function onElementPicked(element, frameId) {
    setPicking(false);
    setStatus('');
    state.picked = Object.assign({}, element, { frameId: frameId || 0 });
    P.renderElementCard();
    P.saveTabState();
  };

  P.renderElementCard = function renderElementCard() {
    const el = state.picked;
    P.show(els.elementCard, !!el);
    if (!el) {
      if (P.renderElementSource) P.renderElementSource();
      return P.renderElementSsr();
    }
    els.elTag.textContent = el.tag || '';
    els.elSelector.textContent = el.selector || '';
    els.elXPath.textContent = el.xpath || t('elXPathNone');
    els.elXPath.dataset.empty = el.xpath ? '' : '1';
    els.elText.textContent = el.text ? el.text + (el.textLength > el.text.length ? ' …' : '') : t('elEmpty');
    els.elAttrs.textContent = '';
    for (const [name, value] of Object.entries(el.attrs || {})) {
      const dt = document.createElement('dt');
      dt.textContent = name;
      const dd = document.createElement('dd');
      dd.textContent = value;
      els.elAttrs.append(dt, dd);
    }
    renderSeo(el.seo);
    P.show(els.elShadowNote, !!el.inShadow);
    els.copyStatus.textContent = '';
    // F-PCK-06: zakres tylko w głównej ramce (analiza dotyczy głównej ramki, D-20).
    els.btnElScope.disabled = !!el.frameId;
    els.btnElScope.title = el.frameId ? t('scopeFrameOnly') : '';
    P.renderElementSsr();
    if (P.renderElementSource) P.renderElementSource();
  };

  // F-PCK-04 (wersja statyczna): dane SEO elementu z content/content.js.
  function renderSeo(seo) {
    els.elSeo.textContent = '';
    if (!seo) return;
    const rows = [
      ['elSeoVisible', state.picked.visible ? t('yes') : t('no')],
      ['elSeoHeading', seo.headingLevel ? `H${seo.headingLevel}` : '—'],
      ['elSeoHeadingsInside', String(seo.headingsInside)],
      ['elSeoLinks', t('elSeoLinksValue', seo.links.total, seo.links.internal, seo.links.external, seo.links.nofollow)],
      ['elSeoImages', t('elSeoImagesValue', seo.images.total, seo.images.noAlt)],
    ];
    for (const [key, value] of rows) els.elSeo.append(P.el('dt', null, t(key)), P.el('dd', null, value));
  }

  async function copyFrom(id) {
    const node = document.getElementById(id);
    if (!node || node.dataset.empty === '1') return;
    try {
      await navigator.clipboard.writeText(node.textContent);
      els.copyStatus.textContent = t('copied');
    } catch {
      els.copyStatus.textContent = t('copyFailed');
    }
  }

  P.bindPickEvents = function bindPickEvents() {
    els.btnPick.addEventListener('click', () => P.startPick());
    els.btnPickCancel.addEventListener('click', () => P.cancelPick());
    els.btnGetSelection.addEventListener('click', () => P.fetchSelection());
    els.btnElScope.addEventListener('click', async () => {
      if (!state.analysis) {
        els.copyStatus.textContent = t('needAnalysis');
        return;
      }
      const found = await P.setScopeFromPicked();
      els.copyStatus.textContent = found ? t('scopeSet') : t('scopeMissing');
    });
    els.btnElMd.addEventListener('click', async () => {
      const el = state.picked;
      if (!el) return;
      const md = await P.toMarkdown('element', el.selector, el.frameId || 0, els.copyStatus);
      if (md && (await P.copyText(md, els.copyStatus))) els.copyStatus.textContent = t('mdCopiedElement');
    });
    els.frameSelect.addEventListener('change', async () => {
      if (state.picking) await P.cancelPick();
      state.frameId = parseInt(els.frameSelect.value, 10) || 0;
      state.contentReady = await P.injectContent(state.tab.id, state.frameId);
    });
    for (const btn of document.querySelectorAll('[data-copy]')) {
      btn.addEventListener('click', () => copyFrom(btn.dataset.copy));
    }
  };

  P.resetPick = function resetPick() {
    setPicking(false);
    setStatus('');
  };
})();
