/*
 * Ion SEO — diff Myersa O((N+M)·D) dla F-SSR-04 (treść słowo po słowie,
 * metryka „% słów tylko po JS”) i F-SSR-10 (źródło vs DOM, linia po linii).
 * Czysta logika bez DOM: działa w Web Workerze panelu
 * (shared/workers/diffWorker.js, importScripts) i w testach Node.
 *
 * Koszt ograniczony z dwóch stron: limit tokenów/linii (przycięcie z flagą
 * truncated) i limit D (liczby edycji). Treść porównujemy dwupoziomowo —
 * najpierw bloki (akapity), potem słowa tylko wewnątrz par zmienionych
 * bloków — więc strona czysto CSR (raw ≈ 0 słów) nie kosztuje N·M.
 * Przekroczenie limitu D nie daje fałszywego „równe”: fragment oznaczamy
 * jako usunięty + dodany i ustawiamy coarse = true (pewność niska).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const LIMITS = { tokens: 50000, blocks: 5000, lines: 50000, blockD: 4000, tokenD: 2000, lineD: 5000 };

  // Myers na tablicach liczb → przebiegi [[op, n]] (op: 'e' | 'd' | 'i')
  // albo null, gdy D > maxD.
  function myers(a, b, maxD) {
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    let ea = a.length;
    let eb = b.length;
    while (ea > start && eb > start && a[ea - 1] === b[eb - 1]) {
      ea--;
      eb--;
    }
    const A = a.slice(start, ea);
    const B = b.slice(start, eb);
    const N = A.length;
    const Mn = B.length;
    const core = [];
    if (!N && Mn) core.push(['i', Mn]);
    else if (N && !Mn) core.push(['d', N]);
    else if (N && Mn) {
      const max = N + Mn;
      const limit = Math.min(max, maxD);
      const off = max + 1;
      const v = new Int32Array(2 * max + 3);
      const trace = [];
      let found = -1;
      outer: for (let d = 0; d <= limit; d++) {
        trace.push(v.slice(off - d - 1, off + d + 2));
        for (let k = -d; k <= d; k += 2) {
          let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
          let y = x - k;
          while (x < N && y < Mn && A[x] === B[y]) {
            x++;
            y++;
          }
          v[off + k] = x;
          if (x >= N && y >= Mn) {
            found = d;
            break outer;
          }
        }
      }
      if (found < 0) return null;
      const rev = [];
      let x = N;
      let y = Mn;
      for (let d = found; d >= 0; d--) {
        const snap = trace[d];
        const get = (k) => snap[k + d + 1];
        const k = x - y;
        const prevK = k === -d || (k !== d && get(k - 1) < get(k + 1)) ? k + 1 : k - 1;
        const prevX = d === 0 ? 0 : get(prevK);
        const prevY = d === 0 ? 0 : prevX - prevK;
        while (x > prevX && y > prevY) {
          rev.push('e');
          x--;
          y--;
        }
        if (d > 0) rev.push(x === prevX ? 'i' : 'd');
        x = prevX;
        y = prevY;
      }
      for (let i = rev.length - 1; i >= 0; i--) pushRun(core, rev[i], 1);
    }
    const out = [];
    if (start) out.push(['e', start]);
    for (const r of core) pushRun(out, r[0], r[1]);
    if (a.length - ea) pushRun(out, 'e', a.length - ea);
    return out;
  }

  function pushRun(runs, op, n) {
    if (!n) return;
    const last = runs[runs.length - 1];
    if (last && last[0] === op) last[1] += n;
    else runs.push([op, n]);
  }

  // Napisy → liczby (wspólny słownik dla obu stron).
  function interner() {
    const map = new Map();
    return (s) => {
      let id = map.get(s);
      if (id === undefined) {
        id = map.size;
        map.set(s, id);
      }
      return id;
    };
  }

  function words(text) {
    return String(text || '').split(/\s+/).filter(Boolean);
  }

  function wordKey(w) {
    return w.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  }

  function clipBlocks(blocks, state) {
    const out = [];
    let n = 0;
    for (const b of blocks.slice(0, LIMITS.blocks)) {
      const w = words(b);
      if (n + w.length > LIMITS.tokens) {
        state.truncated = true;
        const rest = LIMITS.tokens - n;
        if (rest > 0) out.push(w.slice(0, rest).join(' '));
        break;
      }
      n += w.length;
      out.push(b);
    }
    if (blocks.length > LIMITS.blocks) state.truncated = true;
    return out;
  }

  /*
   * diffBlocks(rawBlocks[], renderedBlocks[]) → {
   *   segments:[{op:'eq'|'ins'|'del', text}], inserted, deleted, equal,
   *   renderedWords, rawWords, pctAfterJs, truncated, coarse }
   * Słowa porównujemy bez wielkości liter i interpunkcji; tekst segmentów jest
   * oryginalny (strona wyrenderowana dla eq/ins, surowa dla del).
   */
  function diffBlocks(rawBlocks, renderedBlocks) {
    const state = { truncated: false, coarse: false };
    const A = clipBlocks(rawBlocks || [], state);
    const B = clipBlocks(renderedBlocks || [], state);
    const intern = interner();
    const keyOf = (b) => intern(words(b).map(wordKey).join(' '));
    const ka = A.map(keyOf);
    const kb = B.map(keyOf);
    let runs = myers(ka, kb, LIMITS.blockD);
    if (!runs) {
      state.coarse = true;
      runs = [['d', A.length], ['i', B.length]].filter((r) => r[1]);
    }
    const segs = [];
    const stats = { inserted: 0, deleted: 0, equal: 0 };
    const emit = (op, list) => {
      if (!list.length) return;
      const last = segs[segs.length - 1];
      if (last && last.op === op) last.words.push(...list);
      else segs.push({ op, words: list.slice() });
      stats[op === 'eq' ? 'equal' : op === 'ins' ? 'inserted' : 'deleted'] += list.length;
    };
    let i = 0;
    let j = 0;
    for (let r = 0; r < runs.length; r++) {
      const [op, n] = runs[r];
      if (op === 'e') {
        for (let t = 0; t < n; t++) emit('eq', words(B[j + t]));
        i += n;
        j += n;
        continue;
      }
      // Para „usunięte bloki + dodane bloki” → diff słów wewnątrz.
      let dn = 0;
      let inN = 0;
      while (r < runs.length && runs[r][0] !== 'e') {
        if (runs[r][0] === 'd') dn += runs[r][1];
        else inN += runs[r][1];
        r++;
      }
      r--;
      const wa = A.slice(i, i + dn).flatMap(words);
      const wb = B.slice(j, j + inN).flatMap(words);
      i += dn;
      j += inN;
      if (!wa.length || !wb.length) {
        emit('del', wa);
        emit('ins', wb);
        continue;
      }
      const ta = wa.map((w) => intern('\u0001' + wordKey(w)));
      const tb = wb.map((w) => intern('\u0001' + wordKey(w)));
      const wr = myers(ta, tb, LIMITS.tokenD);
      if (!wr) {
        state.coarse = true;
        emit('del', wa);
        emit('ins', wb);
        continue;
      }
      let x = 0;
      let y = 0;
      for (const [o, m] of wr) {
        if (o === 'e') {
          emit('eq', wb.slice(y, y + m));
          x += m;
          y += m;
        } else if (o === 'd') {
          emit('del', wa.slice(x, x + m));
          x += m;
        } else {
          emit('ins', wb.slice(y, y + m));
          y += m;
        }
      }
    }
    const renderedWords = stats.equal + stats.inserted;
    return {
      segments: segs.map((s) => ({ op: s.op, text: s.words.join(' ') })),
      inserted: stats.inserted,
      deleted: stats.deleted,
      equal: stats.equal,
      renderedWords,
      rawWords: stats.equal + stats.deleted,
      pctAfterJs: renderedWords ? Math.round((stats.inserted / renderedWords) * 1000) / 10 : null,
      truncated: state.truncated,
      coarse: state.coarse,
    };
  }

  // diffLines(a[], b[]) → { runs:[[op, n]] | null, truncated, tooManyChanges }
  function diffLines(a, b) {
    const truncated = a.length > LIMITS.lines || b.length > LIMITS.lines;
    const A = a.slice(0, LIMITS.lines);
    const B = b.slice(0, LIMITS.lines);
    const intern = interner();
    const runs = myers(A.map((l) => intern(l.trim())), B.map((l) => intern(l.trim())), LIMITS.lineD);
    return { runs, truncated, tooManyChanges: !runs };
  }

  IonSEO.WordDiff = { LIMITS, myers, diffBlocks, diffLines, words, wordKey };
})(typeof window !== 'undefined' ? window : self);
