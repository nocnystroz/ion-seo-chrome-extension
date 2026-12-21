/*
 * Ion SEO — operacje na tekście (czysta logika, bez DOM i chrome.*).
 * Ładowane w content scripcie (pageScan, selection) i w panelu.
 * v0.1.4: statystyki treści (F-CNT-01) i składowe czytelności (D-10: długość
 * zdań i słów, odsetek długich słów — bez jednego „indeksu”), nazwy własne
 * heurystycznie (F-PCK-05). Sylaby liczone przybliżenie (grupy samogłosek).
 * v1.4.0 (F-CNT-05, D-138): indeks FOG-PL / Gunning FOG obok składowych —
 * 0,4 × (śr. długość zdania + % słów długich); „długie” = ≥ 4 sylaby (PL,
 * jak w FOG-PL z Jasnopisu) albo ≥ 3 (EN). Wynik ≈ lata edukacji, zawsze
 * z etykietą „przybliżony” (sylaby szacowane, wzór niezwalidowany dla stron WWW).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  // Słowo = ciąg liter/cyfr (także z polskimi znakami), z łącznikami i
  // apostrofami wewnątrz („biało-czerwony”, „don’t”).
  const WORD_RE = /[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu;

  function normalizeSpace(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  }

  function countWords(s) {
    const m = String(s == null ? '' : s).match(WORD_RE);
    return m ? m.length : 0;
  }

  // Przycina tekst do `max` znaków (dla danych wysyłanych do panelu).
  function clip(s, max) {
    const v = String(s == null ? '' : s);
    return v.length > max ? v.slice(0, max) : v;
  }

  function words(s) {
    return String(s == null ? '' : s).match(WORD_RE) || [];
  }

  // Zdania: koniec po . ! ? … przed wielką literą/cyfrą/cudzysłowem albo nowa linia.
  function sentences(s) {
    return String(s == null ? '' : s)
      .split(/(?<=[.!?…])\s+(?=[\p{Lu}\p{N}"„«(])|\n+/u)
      .map((x) => normalizeSpace(x))
      .filter((x) => countWords(x) > 0);
  }

  // Sylaby (przybliżenie): PL — grupy samogłosek („nie” = 1, „dziecko” = 2);
  // EN — grupy samogłosek minus nieme „e” na końcu.
  function syllables(word, lang) {
    const w = String(word).toLowerCase();
    if (lang === 'en') {
      let n = (w.match(/[aeiouy]+/g) || []).length;
      if (n > 1 && /[^aeiouy]e$/.test(w)) n--;
      return Math.max(1, n);
    }
    return Math.max(1, (w.match(/[aąeęioóuy]+/g) || []).length);
  }

  // Długie słowo: ≥ 4 sylaby (PL, jak w FOG-PL) albo ≥ 3 (EN, jak w FOG).
  function analyze(text, lang) {
    const l = lang === 'en' ? 'en' : 'pl';
    const ws = words(text);
    const sents = sentences(text);
    const longMin = l === 'en' ? 3 : 4;
    const long = ws.filter((w) => !/^\p{N}+$/u.test(w) && syllables(w, l) >= longMin).length;
    const chars = String(text || '').length;
    const letters = ws.reduce((sum, w) => sum + w.length, 0);
    const bySentence = sents.map((x) => ({ text: x, words: countWords(x) })).sort((a, b) => b.words - a.words);
    const fog = ws.length && sents.length ? Math.round(0.4 * (ws.length / sents.length + (100 * long) / ws.length) * 10) / 10 : null;
    return {
      words: ws.length,
      chars,
      charsNoSpaces: String(text || '').replace(/\s+/g, '').length,
      sentences: sents.length,
      avgSentenceWords: sents.length ? Math.round((ws.length / sents.length) * 10) / 10 : 0,
      avgWordChars: ws.length ? Math.round((letters / ws.length) * 10) / 10 : 0,
      longWords: long,
      longWordsPct: ws.length ? Math.round((long / ws.length) * 1000) / 10 : 0,
      longWordMin: longMin,
      longestSentences: bySentence.slice(0, 3).map((x) => ({ text: clip(x.text, 300), words: x.words })),
      fog,
      fogLevel: fogLevel(fog),
    };
  }

  // Poziom trudności z indeksu FOG (≈ lata edukacji): 1 bardzo łatwy … 6 specjalistyczny.
  function fogLevel(fog) {
    if (fog === null || fog === undefined) return null;
    return fog < 7 ? 1 : fog < 10 ? 2 : fog < 13 ? 3 : fog < 16 ? 4 : fog < 18 ? 5 : 6;
  }

  // Nazwy własne (heurystyka F-PCK-05): ciągi do 4 słów z wielkiej litery
  // i skrótowce (≥ 2 wielkie litery). Pierwsze słowo zdania liczy się tylko
  // wtedy, gdy to samo słowo występuje z wielkiej litery także w środku zdania.
  function properNouns(text, limit = 20) {
    const isCap = (w) => /^\p{Lu}/u.test(w);
    const isAcronym = (w) => /^\p{Lu}{2,}$/u.test(w);
    const sents = sentences(text).map(words);
    const midCaps = new Set();
    for (const ws of sents) ws.forEach((w, i) => i > 0 && isCap(w) && midCaps.add(w));
    const counts = new Map();
    for (const ws of sents) {
      let run = [];
      const flush = () => {
        if (run.length) counts.set(run.join(' '), (counts.get(run.join(' ')) || 0) + 1);
        run = [];
      };
      ws.forEach((w, i) => {
        const keep = isCap(w) && (i > 0 || isAcronym(w) || midCaps.has(w));
        if (keep && run.length < 4) run.push(w);
        else {
          flush();
          if (keep) run.push(w);
        }
      });
      flush();
    }
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([name, count]) => ({ name, count }));
  }

  IonSEO.TextStats = { WORD_RE, normalizeSpace, countWords, clip, words, sentences, syllables, analyze, fogLevel, properNouns };
})(typeof window !== 'undefined' ? window : self);
