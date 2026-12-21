/*
 * Ion SEO — zaznaczony tekst na stronie (getSelection). S0: tekst i proste
 * statystyki; analiza treści (n-gramy, F-PCK-05) przychodzi w v0.1.4.
 * Menu PPM daje `info.selectionText` także bez content scriptu, ale spłaszczony
 * do jednej linii — tu bierzemy pełny tekst z zachowaniem podziału linii.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const MAX_CHARS = 100000;

  function getSelectionText() {
    const sel = typeof window.getSelection === 'function' ? window.getSelection() : null;
    const text = sel ? String(sel.toString() || '') : '';
    return text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) : text;
  }

  // Liczba znaków i słów (definicja słowa: shared/seo/textStats.js).
  function stats(text) {
    const s = String(text || '');
    return { chars: s.length, words: IonSEO.TextStats.countWords(s) };
  }

  IonSEO.Selection = { getSelectionText, stats, MAX_CHARS };
})(typeof window !== 'undefined' ? window : self);
