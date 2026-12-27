/*
 * Ion SEO — plakietka (badge) na ikonie paska: czysta logika (v1.7.0, D-251…D-260).
 * Bez DOM i bez chrome.* — działa w service workerze (background/badge.js),
 * w panelu (popup/modules/badge.js) i w Ustawieniach (podgląd na żywo).
 *
 * Zasady:
 *  - plakietka ma ≤ 4 znaki i JEDEN kolor (OK / uwaga / błąd — barwy stanów
 *    z istniejących plakietek wtyczki);
 *  - wartości liczymy lokalnie z danych, które wtyczka już ma (analiza w panelu)
 *    albo z łańcucha nawigacji z webRequest (tylko tryb zaawansowany + domena ze zgodą);
 *  - w wartościach nie ma ani adresów, ani nagłówków, ani ciasteczek — tylko
 *    krótki kod i poziom;
 *  - jeden właściciel plakietki per karta: kolejka priorytetów (PRIORITY).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const LEVELS = ['ok', 'warn', 'err'];
  // Barwy stanów z istniejących plakietek (NI #b42318, CSR #b54708) i zieleń marki (--ion-primary, kontrast do bieli 5,3 : 1).
  const COLORS = { ok: '#237b23', warn: '#b54708', err: '#b42318' };
  const MAX_CHARS = 4;
  const DOT = '·';

  // Wartości do wyboru w Ustawieniach (kolejność = kolejność na liście).
  const ITEMS = [
    { id: 'chain', labelKey: 'badgeItemChain', webRequest: true },
    { id: 'status', labelKey: 'badgeItemStatus', webRequest: true },
    { id: 'redirects', labelKey: 'badgeItemRedirects', webRequest: true },
    { id: 'index', labelKey: 'badgeItemIndex' },
    { id: 'errors', labelKey: 'badgeItemErrors' },
    { id: 'warnings', labelKey: 'badgeItemWarnings' },
    { id: 'score', labelKey: 'badgeItemScore' },
    { id: 'lcp', labelKey: 'badgeItemLcp' },
    { id: 'render', labelKey: 'badgeItemRender' },
    { id: 'titleLen', labelKey: 'badgeItemTitleLen' },
    { id: 'descLen', labelKey: 'badgeItemDescLen' },
    { id: 'h1', labelKey: 'badgeItemH1' },
  ];
  const IDS = ITEMS.map((i) => i.id);
  // v1.8.0 (D-274): plakietka domyślnie WŁĄCZONA (wcześniej false); świadome wyłączenie użytkownika zostaje (shared/storage.js).
  const DEFAULTS = { badgeOn: true, badgeMain: 'chain', badgeSecond: 'index', badgePair: false };

  /*
   * KOLEJKA PRIORYTETÓW (D-252): jeden właściciel plakietki per karta, wygrywa
   * najwyższa pozycja spośród tych, które mają coś do pokazania.
   *   0. quick        — kilkusekundowy komunikat szybkiej akcji z menu ikony („?”, „OK”, „–”, „!”; background/quickActions.js)
   *   1. nojs         — „NOJS”: JavaScript wyłączony na tej karcie (bezpieczeństwo pracy użytkownika)
   *   2. adv-critical — tryb zaawansowany: pętla, błąd sieci, status ≥ 400 (LOOP / ERR / 404…)
   *   3. metric       — plakietka skonfigurowana w Ustawieniach (dwie wartości)
   *   4. adv          — tryb zaawansowany: „R<n>” / „NI” z nagłówka (informacyjne)
   *   5. analysis     — „NI” / „CSR” po analizie (badgeAnalysis, D-145)
   */
  const PRIORITY = ['quick', 'nojs', 'adv-critical', 'block', 'metric', 'adv', 'analysis', 'block-low'];

  const rank = (source, entry) => (source === 'adv' && entry && entry.critical ? 'adv-critical' : source === 'block' && entry && entry.low ? 'block-low' : source);

  // cands: [{source, entry:{text,color,title,critical?}|null}] → {source, rank, entry} | null
  function pick(cands) {
    let best = null;
    let bestIdx = Infinity;
    for (const c of cands || []) {
      if (!c || !c.entry || typeof c.entry.text !== 'string' || !c.entry.text) continue;
      const r = rank(c.source, c.entry);
      const idx = PRIORITY.indexOf(r);
      if (idx < 0 || idx >= bestIdx) continue;
      best = { source: c.source, rank: r, entry: c.entry };
      bestIdx = idx;
    }
    return best;
  }

  const worst = (levels) => levels.reduce((w, l) => (LEVELS.indexOf(l) > LEVELS.indexOf(w) ? l : w), 'ok');

  // Tekst plakietki: ≤ 4 znaki, bez znaków sterujących.
  function clip(text) {
    return String(text === null || text === undefined ? '' : text)
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .trim()
      .slice(0, MAX_CHARS);
  }

  // Liczba całkowita ≥ 0 → tekst ≤ 4 znaki („999+” od 1000).
  function num(n) {
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return '';
    return n >= 1000 ? '999+' : String(Math.round(n));
  }

  const statusLevel = (s) => (s >= 400 ? 'err' : s >= 300 ? 'warn' : 'ok');
  const redirectLevel = (n) => (n >= 3 ? 'err' : n === 2 ? 'warn' : 'ok');
  const val = (t, l, d) => {
    const out = { t: clip(t), l: LEVELS.includes(l) ? l : 'ok' };
    if (d) out.d = String(d).slice(0, 80);
    return out;
  };

  /*
   * Z łańcucha nawigacji (wynik RedirectChain.analyze) → wartości status /
   * redirects / chain. Hop na domenie bez zgody („hidden”) nie ma statusu —
   * wtedy nie zgadujemy (brak wartości).
   */
  function fromChain(res) {
    const out = {};
    if (!res || !res.hops || !res.hops.length) return out;
    const hops = res.hops;
    const last = hops[hops.length - 1];
    const n = res.redirects || 0;
    const parts = hops.map((h) => (h.hidden ? '?' : h.error ? 'ERR' : h.clientKind ? `${h.status || ''}→JS` : String(h.status || '?')));
    const detail = parts.join(' → ');
    const redirHops = hops.filter((h) => (h.status >= 300 && h.status < 400 && h.location) || h.clientKind);
    const temporary = (res.temporary || []).length > 0;
    let finalVal = null;
    if (res.loop) finalVal = val('LOOP', 'err', detail);
    else if (last.hidden) finalVal = null;
    else if (last.error) finalVal = val('ERR', 'err', detail);
    else if (typeof last.status === 'number' && last.status > 0) finalVal = val(String(last.status), statusLevel(last.status), detail);
    if (finalVal) out.status = finalVal;
    out.redirects = val(num(Math.min(n, 99)) || '0', res.loop ? 'err' : redirectLevel(n), detail);
    // „chain” (jak Link Redirect Trace): przy przekierowaniu kod pierwszego hopu („301”), inaczej status końcowy.
    if (res.loop) out.chain = val('LOOP', 'err', detail);
    else if (n > 0 && redirHops[0] && typeof redirHops[0].status === 'number' && redirHops[0].status > 0) {
      const lvl = worst([redirectLevel(n), temporary ? 'warn' : 'ok', finalVal ? statusLevel(finalVal.t === 'ERR' ? 500 : Number(finalVal.t) || 0) : 'ok']);
      out.chain = val(String(redirHops[0].status), lvl, detail);
    } else if (finalVal) out.chain = Object.assign({}, finalVal);
    return out;
  }

  /*
   * Z danych analizy w panelu (zwykłe liczby i znaczniki — panel zbiera je
   * z istniejącego stanu) → wartości. Brak danej = brak wartości.
   * ctx: { status, redirectCount, noindex, canonicalOther, auditCounts:{fail,warn},
   *        auditScore, lcpMs, lcpRating, render:'ssr'|'csr', titleLen, descLen, h1Count, limits }
   */
  function fromAnalysis(ctx) {
    const c = ctx || {};
    const out = {};
    const lim = Object.assign({ titleMin: 30, titleMax: 60, descMin: 70, descMax: 155 }, c.limits || {});
    const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
    if (isNum(c.status) && c.status > 0) out.status = val(String(c.status), statusLevel(c.status));
    if (isNum(c.redirectCount) && c.redirectCount >= 0) {
      out.redirects = val(num(Math.min(c.redirectCount, 99)), redirectLevel(c.redirectCount));
      // Bez webRequest znamy tylko liczbę przekierowań, nie kody hopów: „R2” albo status końcowy.
      if (c.redirectCount > 0) out.chain = val(`R${Math.min(c.redirectCount, 99)}`, redirectLevel(c.redirectCount));
    }
    if (!out.chain && out.status) out.chain = Object.assign({}, out.status);
    if (typeof c.noindex === 'boolean') out.index = c.noindex ? val('NI', 'err') : c.canonicalOther ? val('CAN', 'warn') : val('IDX', 'ok');
    if (c.auditCounts && isNum(c.auditCounts.fail)) {
      out.errors = val(num(c.auditCounts.fail), c.auditCounts.fail > 0 ? 'err' : 'ok');
      if (isNum(c.auditCounts.warn)) out.warnings = val(num(c.auditCounts.warn), c.auditCounts.warn > 0 ? 'warn' : 'ok');
    }
    if (isNum(c.auditScore)) out.score = val(num(c.auditScore), c.auditScore >= 80 ? 'ok' : c.auditScore >= 50 ? 'warn' : 'err');
    if (isNum(c.lcpMs) && c.lcpMs >= 0) {
      const s = c.lcpMs / 1000;
      const text = s >= 9.95 ? `${Math.min(99, Math.round(s))}s` : `${s.toFixed(1)}s`;
      out.lcp = val(text, c.lcpRating === 'good' ? 'ok' : c.lcpRating === 'poor' ? 'err' : 'warn');
    }
    if (c.render === 'ssr' || c.render === 'csr') out.render = c.render === 'csr' ? val('CSR', 'warn') : val('SSR', 'ok');
    if (isNum(c.titleLen)) out.titleLen = val(num(c.titleLen), c.titleLen === 0 ? 'err' : c.titleLen < lim.titleMin || c.titleLen > lim.titleMax ? 'warn' : 'ok');
    if (isNum(c.descLen)) out.descLen = val(num(c.descLen), c.descLen === 0 ? 'err' : c.descLen < lim.descMin || c.descLen > lim.descMax ? 'warn' : 'ok');
    if (isNum(c.h1Count)) out.h1 = val(num(c.h1Count), c.h1Count === 1 ? 'ok' : c.h1Count === 0 ? 'err' : 'warn');
    return out;
  }

  // Walidacja wartości z wiadomości panelu → SW (tylko znane id, krótkie teksty, znane poziomy).
  function normalizeValues(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const id of IDS) {
      const v = raw[id];
      if (!v || typeof v !== 'object' || typeof v.t !== 'string') continue;
      const t = clip(v.t);
      if (!t) continue;
      out[id] = val(t, v.l, typeof v.d === 'string' ? v.d : '');
    }
    return out;
  }

  // Ustawienia → konfiguracja (z domyślnymi i walidacją).
  function config(settings) {
    const s = settings || {};
    const main = IDS.includes(s.badgeMain) ? s.badgeMain : DEFAULTS.badgeMain;
    let second = s.badgeSecond === '' || s.badgeSecond === 'none' ? '' : IDS.includes(s.badgeSecond) ? s.badgeSecond : DEFAULTS.badgeSecond;
    if (second === main) second = '';
    return { on: typeof s.badgeOn === 'boolean' ? s.badgeOn : DEFAULTS.badgeOn, main, second, pair: s.badgePair === true };
  }

  /*
   * Składanie plakietki: główna wartość na plakietce, druga w podpowiedzi;
   * przy `pair` krótka para „3·2”, jeśli mieści się w 4 znakach. Kolor =
   * waga tego, co widać na plakietce (para: gorsza z dwóch).
   * t(key, ...args) — tłumaczenie (IonSEO.t); zwraca null, gdy nie ma czego pokazać.
   */
  function compose(settings, values, t) {
    const cfg = config(settings);
    if (!cfg.on) return null;
    const tr = typeof t === 'function' ? t : (k) => k;
    const vals = values || {};
    const m = vals[cfg.main] || null;
    const s = cfg.second ? vals[cfg.second] || null : null;
    const shown = m || s;
    if (!shown) return null;
    let text = shown.t;
    let level = shown.l;
    if (cfg.pair && m && s) {
      const pairText = `${m.t}${DOT}${s.t}`;
      if (pairText.length <= MAX_CHARS) {
        text = pairText;
        level = worst([m.l, s.l]);
      }
    }
    const mark = { ok: '✓', warn: '⚠', err: '✖' };
    const lines = [tr('badgeMetricTitle')];
    for (const id of [cfg.main, cfg.second]) {
      if (!id || !vals[id]) continue;
      const item = ITEMS.find((i) => i.id === id);
      lines.push(`${mark[vals[id].l]} ${tr(item.labelKey)}: ${vals[id].d ? `${vals[id].t} (${vals[id].d})` : vals[id].t}`);
    }
    return { text: clip(text), color: COLORS[level], level, title: lines.join('\n') };
  }

  // Przykładowe wartości do podglądu w Ustawieniach (stan ok / uwaga / błąd).
  function sample(level) {
    const ok = { chain: val('200', 'ok', '200'), status: val('200', 'ok'), redirects: val('0', 'ok'), index: val('IDX', 'ok'), errors: val('0', 'ok'), warnings: val('2', 'warn'), score: val('92', 'ok'), lcp: val('1.8s', 'ok'), render: val('SSR', 'ok'), titleLen: val('54', 'ok'), descLen: val('128', 'ok'), h1: val('1', 'ok') };
    if (level === 'warn') return Object.assign({}, ok, { chain: val('301', 'warn', '301 → 200'), status: val('200', 'ok'), redirects: val('2', 'warn'), index: val('CAN', 'warn'), errors: val('0', 'ok'), warnings: val('7', 'warn'), score: val('64', 'warn'), lcp: val('3.4s', 'warn'), render: val('CSR', 'warn'), titleLen: val('71', 'warn'), descLen: val('40', 'warn'), h1: val('2', 'warn') });
    if (level === 'err') return Object.assign({}, ok, { chain: val('404', 'err', '301 → 404'), status: val('404', 'err'), redirects: val('3', 'err'), index: val('NI', 'err'), errors: val('6', 'err'), warnings: val('9', 'warn'), score: val('31', 'err'), lcp: val('5.9s', 'err'), render: val('CSR', 'warn'), titleLen: val('0', 'err'), descLen: val('0', 'err'), h1: val('0', 'err') });
    return ok;
  }

  IonSEO.BadgeLib = { LEVELS, COLORS, MAX_CHARS, DOT, ITEMS, IDS, DEFAULTS, PRIORITY, rank, pick, clip, num, fromChain, fromAnalysis, normalizeValues, config, compose, sample };
})(typeof window !== 'undefined' ? window : self);
