/*
 * Ion SEO — szacowanie szerokości tytułu i opisu w wynikach Google (F-OVR-03).
 * Czysta logika, bez DOM.
 *
 * Decyzja D-18 (docs/DECYZJE.md): zamiast canvas.measureText używamy stałej
 * tabeli szerokości znaków Arial (jednostki 1/1000 em; Arial jest metrycznie
 * zgodny z Helvetica). Wynik nie zależy od fontów zainstalowanych w systemie
 * (na Linuksie „Arial” w canvas to często inny font) i da się go testować.
 * To PRZYBLIŻENIE: bez kerningu i pogrubienia fraz z zapytania. UI oznacza je
 * jako „szacunkowo”. Progi: tytuł 20 px ≤ 580 px, opis 14 px ≤ 990 px
 * (desktop, 01 F-CFG-01).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const ASCII = {
    ' ': 278, '!': 278, '"': 355, '#': 556, $: 556, '%': 889, '&': 667, "'": 191, '(': 333, ')': 333,
    '*': 389, '+': 584, ',': 278, '-': 333, '.': 278, '/': 278, ':': 278, ';': 278, '<': 584, '=': 584,
    '>': 584, '?': 556, '@': 1015, '[': 278, '\\': 278, ']': 278, '^': 469, _: 556, '`': 333, '{': 334,
    '|': 260, '}': 334, '~': 584,
    A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 500, K: 667, L: 556, M: 833,
    N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
    a: 556, b: 556, c: 500, d: 556, e: 556, f: 278, g: 556, h: 556, i: 222, j: 222, k: 500, l: 222, m: 833,
    n: 556, o: 556, p: 556, q: 556, r: 333, s: 500, t: 278, u: 556, v: 500, w: 722, x: 500, y: 500, z: 500,
  };
  for (let d = 0; d <= 9; d++) ASCII[String(d)] = 556;

  // Znaki spoza ASCII, których nie da się sprowadzić do litery bazowej (NFD).
  const EXTRA = {
    'ł': 222, 'Ł': 556, 'ß': 611, 'æ': 889, 'Æ': 1000, 'œ': 944, 'Œ': 1000, 'ø': 611, 'Ø': 778, 'đ': 556, 'Đ': 722,
    '–': 556, '—': 1000, '„': 333, '“': 333, '”': 333, '‘': 222, '’': 222, '‚': 222, '«': 556, '»': 556,
    '…': 1000, '•': 350, '·': 278, '€': 556, '£': 556, '×': 584, '©': 737, '®': 737, '™': 1000, '°': 400,
    '\u00a0': 278,
  };
  const DEFAULT_WIDTH = 556; // nieznany znak łaciński/symbol
  const WIDE_WIDTH = 1000; // CJK, emoji

  const LIMITS = {
    title: { fontPx: 20, maxPx: 580, minChars: 30, maxChars: 60 },
    description: { fontPx: 14, maxPx: 990, minChars: 70, maxChars: 155 },
  };

  function charUnits(ch) {
    if (ASCII[ch] !== undefined) return ASCII[ch];
    if (EXTRA[ch] !== undefined) return EXTRA[ch];
    const base = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (base && base !== ch && ASCII[base[0]] !== undefined) return ASCII[base[0]];
    if (/[\u0300-\u036f\u200b-\u200d\ufeff]/.test(ch)) return 0; // znaki łączące / zerowej szerokości
    const cp = ch.codePointAt(0);
    if (cp >= 0x2e80) return WIDE_WIDTH;
    return DEFAULT_WIDTH;
  }

  function measure(text, fontPx) {
    let units = 0;
    for (const ch of String(text || '')) units += charUnits(ch);
    return (units * fontPx) / 1000;
  }

  // Tekst przycięty tak, jak robi to Google: do pełnego słowa + „ …”.
  function truncate(text, fontPx, maxPx) {
    const s = String(text || '').replace(/\s+/g, ' ').trim();
    if (measure(s, fontPx) <= maxPx) return { text: s, truncated: false };
    const ellipsis = ' …';
    const budget = maxPx - measure(ellipsis, fontPx);
    let px = 0;
    let cut = 0;
    const chars = [...s];
    for (let i = 0; i < chars.length; i++) {
      px += (charUnits(chars[i]) * fontPx) / 1000;
      if (px > budget) break;
      cut = i + 1;
    }
    let head = chars.slice(0, cut).join('');
    const lastSpace = head.lastIndexOf(' ');
    if (lastSpace > head.length * 0.6) head = head.slice(0, lastSpace);
    return { text: head.replace(/[\s,;:.-]+$/, '') + ellipsis, truncated: true };
  }

  // Ocena pola (title/description): długość w znakach i px, status, podgląd.
  // `override` (v0.5.0, F-CFG-01): progi z Ustawień {minChars, maxChars, maxPx}.
  function evaluate(kind, text, override) {
    const lim = Object.assign({}, LIMITS[kind], override || {});
    const s = String(text || '').replace(/\s+/g, ' ').trim();
    const px = Math.round(measure(s, lim.fontPx));
    const chars = [...s].length;
    const cut = truncate(s, lim.fontPx, lim.maxPx);
    return {
      chars,
      px,
      maxPx: lim.maxPx,
      tooLongPx: px > lim.maxPx,
      tooLongChars: chars > lim.maxChars,
      tooShortChars: chars > 0 && chars < lim.minChars,
      preview: cut.text,
      truncated: cut.truncated,
    };
  }

  IonSEO.SerpWidth = { LIMITS, charUnits, measure, truncate, evaluate };
})(typeof window !== 'undefined' ? window : self);
