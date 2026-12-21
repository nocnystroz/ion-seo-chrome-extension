/*
 * Ion SEO — TF-IDF vs konkurencja (F-CNT-04, v1.4.0, D-141).
 *
 * Wejście: treść główna bieżącej strony (DOM po JS) + surowy HTML do 10
 * adresów konkurencji wklejonych przez użytkownika (pobranie z panelu po
 * kliknięciu i po zgodzie na domeny — popup/modules/competitors.js). Tu
 * czysta logika: wyciągnięcie treści głównej z dokumentu (DOMParser) i
 * porównanie fraz 1–2-wyrazowych.
 *
 * Model (prosty i jawny w UI):
 *  - tokeny i granice fraz jak w n-gramach (IonSEO.Ngrams), bez stop-słów na
 *    brzegach, odmiany zgrupowane lekkim stemmerem (IonSEO.Stem, F-CNT-03);
 *  - tf = wystąpienia / liczba słów dokumentu; idf = ln((1 + N) / (1 + df)) + 1
 *    (wygładzone, N = wszystkie dokumenty łącznie z Twoją stroną);
 *  - „luka” = fraza obecna u ≥ połowy konkurentów (min. 2), a u Ciebie brak;
 *    „słabiej” = u Ciebie tf-idf < 50% średniej konkurentów, którzy jej używają.
 * Przy 10 dokumentach idf jest mało stabilny, dlatego kolejność wyznacza
 * najpierw liczba konkurentów z frazą, potem średni tf-idf. To wskazówka do
 * pracy nad treścią (pokrycie tematu), nie wzór na ranking.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const LIMITS = { docs: 10, words: 60000, rows: 600, segments: 4000 };
  const DROP = 'script,style,noscript,template,svg,canvas,iframe,object,nav,header,footer,aside,form,dialog,[hidden],[aria-hidden="true"]';
  const BLOCK = new Set(['P', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TD', 'TH', 'BLOCKQUOTE', 'DD', 'DT', 'FIGCAPTION', 'PRE', 'CAPTION', 'SUMMARY', 'LABEL', 'BUTTON']);

  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();

  // Treść główna dokumentu: <main> → [role=main] → największy <article> → <body>.
  function pickMain(doc) {
    const main = doc.querySelector('main');
    if (main) return { el: main, source: 'main' };
    const role = doc.querySelector('[role="main"]');
    if (role) return { el: role, source: 'role-main' };
    let best = null;
    for (const a of doc.querySelectorAll('article')) if (!best || a.textContent.length > best.textContent.length) best = a;
    if (best) return { el: best, source: 'article' };
    return { el: doc.body || doc.documentElement, source: 'body' };
  }

  // Bloki tekstu (każdy blok = osobny segment, więc frazy nie łączą się przez granice).
  function extractMain(doc) {
    const title = norm(doc.title).slice(0, 300);
    const h1 = norm((doc.querySelector('h1') || {}).textContent).slice(0, 300);
    const picked = pickMain(doc);
    const root = picked.el ? picked.el.cloneNode(true) : null;
    const segments = [];
    if (root) {
      for (const x of root.querySelectorAll(DROP)) x.remove();
      for (const el of root.querySelectorAll('*')) {
        if (!BLOCK.has(el.tagName.toUpperCase()) || !root.contains(el)) continue;
        const txt = norm(el.textContent);
        if (txt) segments.push(txt);
        el.textContent = ' ';
        if (segments.length >= LIMITS.segments) break;
      }
      const rest = norm(root.textContent);
      if (rest) segments.push(rest);
    }
    return { title, h1, source: picked.source, segments };
  }

  function parseHtml(html) {
    const DP = global.DOMParser;
    if (!DP) return null;
    try {
      return new DP().parseFromString(String(html || ''), 'text/html');
    } catch {
      return null;
    }
  }

  /*
   * analyze(docs, { stopwords, stem })
   *   docs: [{ id, url, mine:boolean, segments:[string] }]
   * → { rows:[{ key, n, phrase, mine, mineScore, compDf, compN, compAvgCount, compAvgScore, gap, weaker }],
   *     stats:{ docs, compN, minDf, gaps, weaker, words:[…] } }
   */
  function analyze(docs, opts = {}) {
    const N = IonSEO.Ngrams;
    const stem = opts.stem || ((w) => w);
    const list = (docs || []).slice(0, LIMITS.docs + 1);
    const terms = new Map();
    const perDoc = [];
    list.forEach((d, i) => {
      // Limit słów: segmenty do ~LIMITS.words (ogromne strony nie zawieszą panelu).
      let budget = LIMITS.words;
      const segs = [];
      for (const s of d.segments || []) {
        if (budget <= 0) break;
        const w = String(s).split(/\s+/);
        segs.push(w.length > budget ? w.slice(0, budget).join(' ') : s);
        budget -= w.length;
      }
      const r = N.compute(segs, { stopwords: opts.stopwords || new Set(), minCount: 1, limit: 1, groupLimit: 1e7, stem, maxN: 2 });
      perDoc.push({ words: r.totalWords, mine: !!d.mine });
      for (const n of [1, 2]) {
        for (const g of r.groups[n]) {
          if (n === 1 && (/^\p{N}+$/u.test(g.key) || g.key.length < 3)) continue;
          const id = `${n}:${g.key}`;
          let x = terms.get(id);
          if (!x) terms.set(id, (x = { key: g.key, n, counts: new Array(list.length).fill(0), forms: new Map() }));
          x.counts[i] = g.count;
          for (const v of g.variants) x.forms.set(v.phrase, (x.forms.get(v.phrase) || 0) + v.count);
        }
      }
    });
    const total = list.length;
    const mineIdx = list.findIndex((d) => d.mine);
    const compIdx = list.map((d, i) => i).filter((i) => i !== mineIdx);
    const compN = compIdx.length;
    const minDf = compN >= 2 ? Math.max(2, Math.ceil(compN / 2)) : 1;
    const rows = [];
    for (const x of terms.values()) {
      const df = x.counts.filter((c) => c > 0).length;
      const idf = Math.log((1 + total) / (1 + df)) + 1;
      const score = (i) => (perDoc[i].words ? (x.counts[i] / perDoc[i].words) * idf : 0);
      const using = compIdx.filter((i) => x.counts[i] > 0);
      const compDf = using.length;
      if (!compDf && (mineIdx < 0 || !x.counts[mineIdx])) continue;
      const compAvgScore = compDf ? using.reduce((s, i) => s + score(i), 0) / compDf : 0;
      const compAvgCount = compDf ? using.reduce((s, i) => s + x.counts[i], 0) / compDf : 0;
      const mine = mineIdx >= 0 ? x.counts[mineIdx] : 0;
      const mineScore = mineIdx >= 0 ? score(mineIdx) : 0;
      const phrase = [...x.forms].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
      rows.push({
        key: x.key,
        n: x.n,
        phrase,
        forms: [...x.forms.keys()].slice(0, 8),
        mine,
        mineScore: round(mineScore * 1000),
        compDf,
        compN,
        compAvgCount: round(compAvgCount),
        compAvgScore: round(compAvgScore * 1000),
        gap: compDf >= minDf && mine === 0,
        weaker: compDf >= minDf && mine > 0 && mineScore < 0.5 * compAvgScore,
      });
    }
    rows.sort((a, b) => b.compDf - a.compDf || b.compAvgScore - a.compAvgScore || a.phrase.localeCompare(b.phrase));
    return {
      rows: rows.slice(0, LIMITS.rows),
      stats: { docs: total, compN, minDf, gaps: rows.filter((r) => r.gap).length, weaker: rows.filter((r) => r.weaker).length, words: perDoc.map((d) => d.words) },
    };
  }

  // tf-idf × 1000 z 2 miejscami — czytelne liczby w tabeli.
  function round(v) {
    return Math.round(v * 100) / 100;
  }

  IonSEO.Tfidf = { LIMITS, extractMain, parseHtml, analyze };
})(typeof window !== 'undefined' ? window : self);
