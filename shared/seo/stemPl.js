/*
 * Ion SEO — grupowanie odmian (F-CNT-03, v1.4.0, D-139). Czysta logika.
 *
 * Lekki stemmer sufiksowy dla polszczyzny: obcina JEDNĄ końcówkę fleksyjną
 * (rzeczowniki, przymiotniki, czasowniki, rzeczowniki odczasownikowe) przy
 * rdzeniu ≥ 3 znaki. Bez słownika morfologicznego (za duży do paczki), więc:
 *  - celowo zachowawczo: lepiej NIE połączyć dwóch form („pies” / „psa”),
 *    niż połączyć dwa różne słowa („but” / „butelka” zostają osobno);
 *  - bez końcówek słowotwórczych (-owy, -ka, -ek): „biuro” i „biurowy” to
 *    różne słowa, nie odmiany;
 *  - oboczności (t → ci, k → c, g → dz) nie są obsługiwane;
 *  - liczby, skrótowce i słowa < 4 znaków zostają bez zmian.
 * EN: tylko liczba mnoga (-s, -es, -ies → -y) — „shoes” = „shoe”.
 * Testy: lista par „łączyć” / „nie łączyć” w tests/content2.test.js.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const MIN_STEM = 3;
  // Zamiany całych końcówek (rodziny z wymianą w temacie): -ość / -ości / -ością…
  const REPLACE = [
    ['ościami', 'ość'],
    ['ościach', 'ość'],
    ['ościom', 'ość'],
    ['ością', 'ość'],
    ['ości', 'ość'],
  ];
  // Końcówki fleksyjne. Kolejność: od najdłuższej (dopasowanie zachłanne).
  const SUFFIXES = [
    // czasowniki -ować / -ywać i ich formy
    'owała', 'owało', 'owali', 'owały', 'ować', 'ował', 'ujemy', 'ujesz', 'ywać', 'iwać',
    'uję', 'uje', 'ują',
    // przymiotniki i zaimkowe
    'iego', 'iemu', 'ego', 'emu', 'ych', 'ymi', 'ich', 'imi',
    // rzeczowniki (także odczasownikowe -anie/-enie: -ia, -iu, -iem, -iach, -iami)
    'iami', 'iach', 'ami', 'ach', 'iom', 'iem', 'owi',
    // czasowniki: czas przeszły i teraźniejszy
    'iła', 'iło', 'ili', 'iły', 'yła', 'yło', 'yli', 'yły', 'ała', 'ało', 'ali', 'ały', 'ęła', 'ęło',
    'amy', 'emy', 'imy', 'ymy', 'ają', 'asz', 'esz', 'isz', 'ysz',
    // dwuznakowe
    'ów', 'om', 'em', 'ej', 'ym', 'im', 'ie', 'ia', 'iu', 'ii', 'ać', 'eć', 'ić', 'yć', 'ił', 'ył', 'ał', 'ął',
    // jednoznakowe
    'a', 'e', 'i', 'o', 'u', 'y', 'ą', 'ę',
  ].sort((a, b) => b.length - a.length);

  const LETTERS = /^\p{Ll}+$/u;

  function pl(word) {
    const w = String(word || '').toLowerCase();
    if (w.length < 4 || !LETTERS.test(w)) return w;
    for (const [suf, rep] of REPLACE) if (w.endsWith(suf) && w.length - suf.length >= 2) return w.slice(0, -suf.length) + rep;
    if (w.endsWith('ość')) return w;
    for (const suf of SUFFIXES) {
      if (w.endsWith(suf) && w.length - suf.length >= MIN_STEM) return w.slice(0, -suf.length);
    }
    return w;
  }

  function en(word) {
    const w = String(word || '').toLowerCase();
    if (w.length < 4 || !/^[a-z]+$/.test(w)) return w;
    if (/ies$/.test(w) && w.length > 4) return w.slice(0, -3) + 'y';
    if (/(ss|us|is)$/.test(w)) return w; // class, status, analysis
    if (/(sh|ch|x|z|ss)es$/.test(w)) return w.slice(0, -2);
    if (/s$/.test(w)) return w.slice(0, -1);
    return w;
  }

  // Funkcja grupująca dla języka n-gramów ('pl' | 'en' | 'pl+en' | 'none').
  function forLang(lang) {
    if (lang === 'en') return en;
    if (lang === 'pl+en') {
      return (w) => {
        const p = pl(w);
        return p !== String(w).toLowerCase() ? p : en(w);
      };
    }
    return pl;
  }

  IonSEO.Stem = { pl, en, forLang, SUFFIXES };
})(typeof window !== 'undefined' ? window : self);
