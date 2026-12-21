/*
 * Ion SEO — n-gramy 1–4 (F-CNT-02, F-PCK-05). Czysta logika.
 *
 * Tokeny: słowa wg definicji z textStats (litery/cyfry, łączniki i apostrofy
 * wewnątrz słowa), małe litery. N-gram nie przekracza granicy bloku ani
 * znaku interpunkcyjnego (kropka, przecinek, dwukropek, nawias, cudzysłów,
 * myślnik…), więc „buty, czerwone” nie daje frazy „buty czerwone”.
 * Stop-words (PL/EN): unigram ze stop-słowa jest pomijany, a dłuższy n-gram
 * nie może się od stop-słowa zaczynać ani na nim kończyć („buty do
 * biegania” zostaje). Przełącznik `includeStopwords` wyłącza filtr.
 * Gęstość = liczba wystąpień × n / liczba wszystkich słów × 100 (jak w
 * SEOquake). To kontrola przeoptymalizacji, nie wskaźnik rankingowy.
 * v1.4.0 (F-CNT-03, D-139): opcja `stem` (IonSEO.Stem.forLang) dodaje
 * `groups` — frazy zgrupowane po rdzeniach słów („buty do biegania” +
 * „butów do biegania”), liczone z PEŁNYCH map (przed limitem `limit`).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const WORD_RE = /[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu;
  // Granice fraz: interpunkcja zdaniowa, nawiasy, cudzysłowy, myślniki, nowe linie.
  const BREAK_RE = /[.,!?;:…()[\]{}"“”„«»‹›|/\\\n\r\t–—•·]+|\s-\s/;
  const MAX_N = 4;

  // Tekst → fragmenty bez interpunkcji → tablice tokenów.
  function chunks(text) {
    const out = [];
    for (const part of String(text || '').split(BREAK_RE)) {
      const toks = part.match(WORD_RE);
      if (toks) out.push(toks.map((w) => w.toLowerCase()));
    }
    return out;
  }

  function stopwordSet(lang) {
    const S = IonSEO.Stopwords || {};
    const pl = S.pl || new Set();
    const en = S.en || new Set();
    if (lang === 'pl') return pl;
    if (lang === 'en') return en;
    if (lang === 'none') return new Set();
    return new Set([...pl, ...en]);
  }

  // Język stop-słów z atrybutu lang strony: pl → pl, en → en, inny → pl+en.
  function langFor(pageLang) {
    const l = String(pageLang || '').toLowerCase();
    if (l.startsWith('pl')) return 'pl';
    if (l.startsWith('en')) return 'en';
    return 'pl+en';
  }

  /*
   * compute(segments, { stopwords:Set, includeStopwords, minCount, limit })
   * → { totalWords, grams: {1:[{phrase, count, density}], …, 4:[…]}, unique:{1..4} }
   */
  function compute(segments, opts = {}) {
    const stop = opts.stopwords || new Set();
    const skipStop = !opts.includeStopwords;
    const minCount = opts.minCount || 1;
    const limit = opts.limit || 500;
    const maxN = opts.maxN >= 1 && opts.maxN <= MAX_N ? opts.maxN : MAX_N; // v1.4.0: TF-IDF liczy tylko 1–2
    const maps = { 1: new Map(), 2: new Map(), 3: new Map(), 4: new Map() };
    let total = 0;
    for (const seg of segments || []) {
      for (const toks of chunks(seg)) {
        total += toks.length;
        for (let i = 0; i < toks.length; i++) {
          for (let n = 1; n <= maxN && i + n <= toks.length; n++) {
            if (skipStop && (stop.has(toks[i]) || stop.has(toks[i + n - 1]))) continue;
            const phrase = n === 1 ? toks[i] : toks.slice(i, i + n).join(' ');
            maps[n].set(phrase, (maps[n].get(phrase) || 0) + 1);
          }
        }
      }
    }
    const density = (count, n) => (total ? Math.round(((count * n) / total) * 10000) / 100 : 0);
    const grams = {};
    const unique = {};
    const groups = opts.stem ? {} : null;
    for (let n = 1; n <= MAX_N; n++) {
      unique[n] = maps[n].size;
      grams[n] = [...maps[n]]
        .filter(([, c]) => c >= minCount)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, limit)
        .map(([phrase, count]) => ({ phrase, n, count, density: density(count, n) }));
      if (groups) groups[n] = groupMap(maps[n], n, opts.stem, density, minCount, opts.groupLimit || limit);
    }
    return { totalWords: total, grams, unique, groups };
  }

  // Grupy odmian: klucz = rdzenie słów; fraza reprezentatywna = najczęstsza forma.
  function groupMap(map, n, stem, density, minCount, limit) {
    const by = new Map();
    for (const [phrase, count] of map) {
      const key = phrase.split(' ').map(stem).join(' ');
      let g = by.get(key);
      if (!g) by.set(key, (g = { key, n, count: 0, variants: [] }));
      g.count += count;
      g.variants.push({ phrase, count });
    }
    return [...by.values()]
      .filter((g) => g.count >= minCount)
      .map((g) => {
        g.variants.sort((a, b) => b.count - a.count || a.phrase.localeCompare(b.phrase));
        return { phrase: g.variants[0].phrase, key: g.key, n, count: g.count, density: density(g.count, n), variants: g.variants.slice(0, 20), variantCount: g.variants.length };
      })
      .sort((a, b) => b.count - a.count || a.phrase.localeCompare(b.phrase))
      .slice(0, limit);
  }

  // Indeks pól z tokenami zamienionymi na rdzenie (obecność grupy w title/H1…).
  function stemIndex(index, stem) {
    const out = {};
    for (const k of Object.keys(index)) out[k] = index[k].map((toks) => toks.map(stem));
    return out;
  }

  function containsSeq(tokens, seq) {
    outer: for (let i = 0; i + seq.length <= tokens.length; i++) {
      for (let j = 0; j < seq.length; j++) if (tokens[i + j] !== seq[j]) continue outer;
      return true;
    }
    return false;
  }

  // Czy fraza występuje w tekście (jako ciąg całych słów, bez przekraczania interpunkcji)?
  function textContains(chunkList, phrase) {
    const seq = String(phrase).split(' ');
    return chunkList.some((toks) => containsSeq(toks, seq));
  }

  // Indeks pól strony do sprawdzania obecności fraz (title, description, H1, H2).
  function fieldIndex({ title = '', description = '', h1 = [], h2 = [] } = {}) {
    return { title: chunks(title), description: chunks(description), h1: chunks([].concat(h1).join('\n')), h2: chunks([].concat(h2).join('\n')) };
  }

  function presence(index, phrase) {
    return { title: textContains(index.title, phrase), description: textContains(index.description, phrase), h1: textContains(index.h1, phrase), h2: textContains(index.h2, phrase) };
  }

  IonSEO.Ngrams = { MAX_N, chunks, stopwordSet, langFor, compute, textContains, fieldIndex, stemIndex, presence };
})(typeof window !== 'undefined' ? window : self);
