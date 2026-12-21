/*
 * Ion SEO — analiza zaznaczonego tekstu (F-PCK-05): liczba znaków, słów i
 * zdań, składowe czytelności (D-10), nazwy własne heurystycznie, n-gramy
 * 1–4 z obecnością fraz w title/description/H1/H2 strony.
 *
 * Źródła tekstu: przycisk „Pobierz zaznaczenie” (getSelection w content
 * scripcie — z podziałem linii) albo PPM „N-gramy z zaznaczenia” /
 * „Analizuj zaznaczony tekst” (info.selectionText — działa bez dostępu do
 * strony, ale Chrome spłaszcza go do jednej linii). Przy dostępie do strony
 * panel próbuje odczytać to samo zaznaczenie z podziałem linii.
 * Dane strony renderowane wyłącznie przez textContent.
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { MSG, state, els, t } = P;

  let widget = null;
  // Porównanie bez białych znaków: Chrome spłaszcza nowe linie w selectionText.
  const squash = (s) => String(s || '').replace(/\s+/g, '');

  P.showSelection = function showSelection(text, fromMenu) {
    const value = String(text || '');
    state.selection = value ? { text: value, fromMenu: !!fromMenu } : null;
    P.renderSelection();
    P.saveTabState();
  };

  function lang() {
    const a = state.analysis;
    return a && IonSEO.Ngrams.langFor(a.scan.lang) === 'en' ? 'en' : 'pl';
  }

  P.renderSelection = function renderSelection() {
    const sel = state.selection;
    P.show(els.selectionCard, !!sel);
    if (!sel) {
      if (widget) widget.clear();
      return;
    }
    const stats = IonSEO.Selection.stats(sel.text);
    els.selectionStats.textContent = t('selectionStats', stats.chars, stats.words);
    els.selectionText.textContent = sel.text;
    els.selectionNote.textContent = sel.fromMenu ? t('selectionFromMenuNote') : t('selectionFromPageNote');
    const st = IonSEO.TextStats.analyze(sel.text, lang());
    const dl = els.selectionDetails;
    dl.textContent = '';
    for (const [k, v] of [
      ['statSentences', String(st.sentences)],
      ['statAvgSentence', t('statAvgSentenceValue', st.avgSentenceWords)],
      ['statAvgWord', t('statAvgWordValue', st.avgWordChars)],
      ['statLongWords', t('statLongWordsValue', st.longWordsPct, st.longWords, st.longWordMin)],
      [lang() === 'en' ? 'statFogEn' : 'statFog', P.fogText(st)],
    ]) dl.append(P.el('dt', null, t(k)), P.el('dd', null, v));
    els.selectionEntities.textContent = '';
    const names = IonSEO.TextStats.properNouns(sel.text);
    els.selectionEntities.appendChild(P.el('span', 'ion-muted', `${t('entitiesLabel')} `));
    if (!names.length) els.selectionEntities.appendChild(P.el('span', 'ion-muted', t('entitiesNone')));
    for (const e of names) els.selectionEntities.appendChild(P.el('span', 'ion-chip', `${e.name} ×${e.count}`));
    els.selectionPageNote.textContent = state.analysis ? '' : t('selectionNoPage');
    widget.setData({ segments: sel.text.split(/\n+/), pageLang: state.analysis ? state.analysis.scan.lang : null, fields: P.pageFields(state.analysis) }, { minCount: 1 });
  };

  P.fetchSelection = async function fetchSelection() {
    if (!P.hasAccess()) {
      P.setPickStatus(t('pickStatusNoAccess'));
      return null;
    }
    if (!state.contentReady) state.contentReady = await P.injectContent(state.tab.id, state.frameId);
    const res = await P.sendToTab({ type: MSG.GET_SELECTION });
    if (!res || !res.ok || !res.text) {
      P.setPickStatus(t('selectionNone'));
      return null;
    }
    P.setPickStatus('');
    P.showSelection(res.text, false);
    return res.text;
  };

  // Akcja PPM: tekst z menu od razu (działa bez dostępu); przy dostępie —
  // to samo zaznaczenie z content scriptu, z podziałem linii.
  P.showMenuSelection = async function showMenuSelection(action, focusNgrams) {
    P.switchView('element');
    const menuText = action.selectionText || '';
    P.showSelection(menuText, true);
    if (P.hasAccess() && menuText) {
      const frameId = action.frameId || 0;
      if (!state.contentReady) state.contentReady = await P.injectContent(state.tab.id, frameId);
      const res = await P.sendToTab({ type: MSG.GET_SELECTION }, frameId);
      if (res && res.ok && res.text && squash(res.text).startsWith(squash(menuText).slice(0, 200))) P.showSelection(res.text, false);
    }
    const target = focusNgrams ? els.selectionNgrams : els.selectionCard;
    if (target.scrollIntoView) target.scrollIntoView({ block: 'start' });
    return true;
  };

  P.bindSelectionEvents = function bindSelectionEvents() {
    widget = P.createNgramWidget(els.selectionNgrams);
  };
})();
