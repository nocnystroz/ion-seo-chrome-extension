/*
 * v1.7.0 „Plakietka na ikonie” (D-251…D-260) — dwie wartości z Ustawień na ikonie paska Chrome.
 *  - shared/badge.js: ≤ 4 znaki, jeden kolor wg wagi, para „3·2”, wartości z łańcucha (webRequest) i z analizy w panelu;
 *  - kolejka priorytetów — JEDEN właściciel plakietki per karta (background/badge.js), bez wyścigów między modułami;
 *  - Ustawienia: wybór wartości, podgląd na żywo, domyślnie wyłączone, eksport / import, tooltipy, PL / EN;
 *  - service worker: odszumianie, czyszczenie przy nawigacji i zamknięciu karty, restart SW (stan w storage.session);
 *  - uprawnienia bez zmian (zero stałych, webRequest tylko opt-in trybu zaawansowanego), zero telemetrii, brak wartości ciasteczek;
 *  - dokumentacja: decyzje D-251…D-260, sekcja 6p listy ręcznej, README, ROADMAP, wersja 1.7.0.
 * Zasada (WK-09): żadnych asercji opartych na zegarze ściennym — tylko stany i limity oczekiwania.
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertDeepEqual, assertTrue } = require('./helpers');
const { createFakeBrowser, loadServiceWorker, waitFor, addWebApis } = require('./fakeBrowser');
const { startRedirectServer } = require('./server/redirectServer');
const { bootPanel } = require('./popup.test.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function loadLib() {
  const sandbox = { self: {} };
  new Function('self', read('shared/strings.js'))(sandbox.self);
  new Function('self', read('shared/badge.js'))(sandbox.self);
  new Function('self', read('shared/seo/redirectChain.js'))(sandbox.self);
  return sandbox.self.IonSEO;
}

async function bootOptions(browser) {
  const html = read('options/options.html');
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'chrome-extension://test/options/options.html' });
  const w = dom.window;
  Object.defineProperty(w, 'innerWidth', { value: 1200, configurable: true });
  w.chrome = browser.api;
  addWebApis(w);
  for (const s of w.document.querySelectorAll('script')) w.eval(fs.readFileSync(path.resolve(path.join(ROOT, 'options'), s.getAttribute('src')), 'utf8'));
  await waitFor(() => w.IonOptions && w.IonOptions.ready);
  await w.IonOptions.ready;
  return { w, doc: w.document, O: w.IonOptions };
}

const change = (w, el) => el.dispatchEvent(new w.Event('change', { bubbles: true }));
const msgs = (browser, type) => browser.runtimeMessages.filter((m) => m && m.type === type);

module.exports = async function run() {
  const IonSEO = loadLib();
  const B = IonSEO.BadgeLib;

  suite('v1.7.0 — shared/badge.js: ≤ 4 znaki, jeden kolor wg wagi');
  assertEqual(B.MAX_CHARS, 4, 'limit 4 znaki');
  assertDeepEqual(B.COLORS, { ok: '#237b23', warn: '#b54708', err: '#b42318' }, 'kolory stanów z palety wtyczki (zieleń marki, „CSR”, „NI”)');
  assertEqual(B.clip('123456'), '1234', 'clip: przycięcie do 4 znaków');
  assertEqual(B.clip(' a\u0007b '), 'ab', 'clip: znaki sterujące usunięte');
  assertEqual(B.num(7), '7', 'num: 7');
  assertEqual(B.num(1500), '999+', 'num: od 1000 „999+” (4 znaki)');
  assertEqual(B.num(-1) + B.num(NaN) + B.num('x'), '', 'num: wartości spoza zakresu → pusto');
  assertDeepEqual(B.IDS, ['chain', 'status', 'redirects', 'index', 'errors', 'warnings', 'score', 'lcp', 'render', 'titleLen', 'descLen', 'h1'], 'lista wartości do wyboru (12)');
  assertTrue(B.ITEMS.every((i) => IonSEO.STR.pl[i.labelKey] && IonSEO.STR.en[i.labelKey]), 'każda wartość ma etykietę PL i EN');
  assertDeepEqual(B.ITEMS.filter((i) => i.webRequest).map((i) => i.id), ['chain', 'status', 'redirects'], 'tylko status i przekierowania mogą pochodzić z webRequest');
  // v1.8.0 (D-274): plakietka domyślnie włączona (w 1.7.x — wyłączona).
  assertDeepEqual(B.DEFAULTS, { badgeOn: true, badgeMain: 'chain', badgeSecond: 'index', badgePair: false }, 'domyślnie włączona (v1.8.0); główna „status + przekierowania”, druga indeksowalność');

  suite('v1.7.0 — wartości z łańcucha nawigacji (jak Link Redirect Trace)');
  {
    const R = IonSEO.RedirectChain;
    const hop = (url, status, location) => ({ url, status, location });
    const chain301 = { hops: [hop('https://a.pl/', 301, 'https://a.pl/b'), hop('https://a.pl/b', 200)], redirects: 1, loop: false, temporary: [] };
    const v1 = B.fromChain(chain301);
    assertDeepEqual([v1.chain.t, v1.chain.l, v1.status.t, v1.status.l, v1.redirects.t, v1.redirects.l], ['301', 'ok', '200', 'ok', '1', 'ok'], '301 → 200: „301” (kod pierwszego hopu), status 200, 1 przekierowanie');
    assertEqual(v1.chain.d, '301 → 200', 'szczegół do podpowiedzi: kody hopów');
    const chain4 = { hops: [hop('https://a.pl/', 301, 'x'), hop('https://a.pl/b', 302, 'y'), hop('https://a.pl/c', 307, 'z'), hop('https://a.pl/d', 308, 'w'), hop('https://a.pl/e', 200)], redirects: 4, loop: false, temporary: [302, 307] };
    const v4 = B.fromChain(chain4);
    assertDeepEqual([v4.chain.t, v4.chain.l, v4.redirects.t, v4.redirects.l], ['301', 'err', '4', 'err'], '4 przekierowania: błąd (≥ 3), kod pierwszego hopu');
    assertEqual(B.fromChain({ hops: [hop('https://a.pl/', 301, 'x'), hop('https://a.pl/b', 301, 'y'), hop('https://a.pl/c', 200)], redirects: 2, loop: false, temporary: [] }).redirects.l, 'warn', '2 przekierowania: uwaga');
    assertEqual(B.fromChain({ hops: [hop('https://a.pl/', 302, 'x'), hop('https://a.pl/b', 200)], redirects: 1, loop: false, temporary: [302] }).chain.l, 'warn', 'przekierowanie tymczasowe 302: uwaga');
    const v404 = B.fromChain({ hops: [hop('https://a.pl/', 301, 'x'), hop('https://a.pl/b', 404)], redirects: 1, loop: false, temporary: [] });
    assertDeepEqual([v404.status.t, v404.status.l, v404.chain.l], ['404', 'err', 'err'], 'status końcowy 404: błąd');
    const plain = B.fromChain({ hops: [hop('https://a.pl/', 200)], redirects: 0, loop: false, temporary: [] });
    assertDeepEqual([plain.chain.t, plain.chain.l, plain.redirects.t], ['200', 'ok', '0'], 'bez przekierowań: „200”, 0');
    const loop = B.fromChain({ hops: [hop('https://a.pl/', 301, 'https://a.pl/b'), hop('https://a.pl/b', 301, 'https://a.pl/')], redirects: 2, loop: true, temporary: [] });
    assertDeepEqual([loop.chain.t, loop.chain.l, loop.status.t], ['LOOP', 'err', 'LOOP'], 'pętla: „LOOP”');
    const hidden = B.fromChain({ hops: [hop('https://a.pl/', 301, 'https://obca.pl/'), { url: 'https://obca.pl/', hidden: true }], redirects: 1, loop: false, temporary: [] });
    assertTrue(!hidden.status && hidden.chain.t === '301', 'hop na domenie bez zgody: bez zgadywania statusu końcowego');
    assertDeepEqual(B.fromChain(null), {}, 'brak łańcucha → brak wartości');
    assertTrue(R && typeof R.badge === 'function', 'RedirectChain.badge istnieje');
    assertTrue(R.badge(R.analyze([hop('http://a.pl/', 301, 'http://a.pl/b'), hop('http://a.pl/b', 410)])).critical === true && !R.badge(R.analyze([hop('http://a.pl/', 301, 'http://a.pl/b'), hop('http://a.pl/b', 200)])).critical, 'RedirectChain.badge: pole critical (błąd łańcucha) tylko dla LOOP / ERR / ≥ 400');
    const secret = B.fromChain({ hops: [hop('https://a.pl/?token=SEKRET&session=abc', 301, 'https://a.pl/b?cookie=XYZ'), hop('https://a.pl/b?cookie=XYZ', 200)], redirects: 1, loop: false, temporary: [] });
    assertTrue(!/SEKRET|XYZ|token|cookie|https?:/i.test(JSON.stringify(secret)), 'wartości z łańcucha nie zawierają adresów, parametrów ani ciasteczek');
  }

  suite('v1.7.0 — wartości z analizy w panelu (bez nowych żądań)');
  {
    const v = B.fromAnalysis({ status: 200, redirectCount: 0, noindex: false, canonicalOther: false, auditCounts: { fail: 3, warn: 5 }, auditScore: 72, lcpMs: 2400, lcpRating: 'needs-improvement', render: 'ssr', titleLen: 54, descLen: 20, h1Count: 1 });
    assertDeepEqual([v.status.t, v.status.l, v.chain.t, v.redirects.t], ['200', 'ok', '200', '0'], 'status 200, bez przekierowań: łańcuch = „200”');
    assertDeepEqual([v.index.t, v.index.l], ['IDX', 'ok'], 'indeksowalność: IDX');
    assertDeepEqual([v.errors.t, v.errors.l, v.warnings.t, v.warnings.l], ['3', 'err', '5', 'warn'], 'błędy i ostrzeżenia audytu');
    assertDeepEqual([v.score.t, v.score.l], ['72', 'warn'], 'wynik audytu 72 → uwaga');
    assertDeepEqual([v.lcp.t, v.lcp.l], ['2.4s', 'warn'], 'LCP 2,4 s → „2.4s”, uwaga');
    assertDeepEqual([v.render.t, v.titleLen.t, v.titleLen.l, v.descLen.l, v.h1.t, v.h1.l], ['SSR', '54', 'ok', 'warn', '1', 'ok'], 'SSR, długość title / description wg progów, jeden H1');
    assertDeepEqual([B.fromAnalysis({ noindex: true }).index.t, B.fromAnalysis({ noindex: false, canonicalOther: true }).index.t], ['NI', 'CAN'], 'noindex → NI, canonical gdzie indziej → CAN');
    assertEqual(B.fromAnalysis({ redirectCount: 2, status: 200 }).chain.t, 'R2', 'bez webRequest znamy tylko liczbę przekierowań: „R2”');
    assertEqual(B.fromAnalysis({ lcpMs: 12400, lcpRating: 'poor' }).lcp.t, '12s', 'LCP ≥ 10 s: „12s”');
    assertDeepEqual(B.fromAnalysis({}), {}, 'brak danych → brak wartości');
    assertEqual(B.fromAnalysis({ titleLen: 0 }).titleLen.l, 'err', 'brak title → błąd');
    assertEqual(B.fromAnalysis({ h1Count: 2 }).h1.l, 'warn', 'dwa H1 → uwaga');
    assertEqual(B.fromAnalysis({ titleLen: 40, limits: { titleMin: 45, titleMax: 60 } }).titleLen.l, 'warn', 'progi z Ustawień');
  }

  suite('v1.7.0 — składanie plakietki: główna + druga, para, kolor');
  {
    const vals = B.sample('ok');
    const cfg = { badgeOn: true, badgeMain: 'redirects', badgeSecond: 'errors', badgePair: false };
    const c1 = B.compose(cfg, B.sample('warn'), IonSEO.t);
    assertDeepEqual([c1.text, c1.color, c1.level], ['2', B.COLORS.warn, 'warn'], 'główna wartość na plakietce, kolor wg jej wagi');
    assertTrue(c1.title.split('\n').length === 3 && /Liczba przekierowań/.test(c1.title) && /Liczba błędów audytu/.test(c1.title), 'druga wartość w podpowiedzi (3 linie: tytuł + 2 wartości)');
    const c2 = B.compose(Object.assign({}, cfg, { badgePair: true }), B.sample('err'), IonSEO.t);
    assertDeepEqual([c2.text, c2.level, c2.color], ['3·6', 'err', B.COLORS.err], 'para „3·6”, kolor = gorsza z dwóch');
    const c3 = B.compose({ badgeOn: true, badgeMain: 'chain', badgeSecond: 'index', badgePair: true }, B.sample('warn'), IonSEO.t);
    assertEqual(c3.text, '301', 'para za długa (301·CAN) → sama główna wartość');
    assertTrue(c3.level === 'warn', 'kolor zgodny z tym, co widać');
    assertEqual(B.compose({ badgeOn: false }, vals, IonSEO.t), null, 'wyłączona → null');
    assertEqual(B.compose(cfg, {}, IonSEO.t), null, 'brak wartości → null (nic nie pokazujemy)');
    const only2 = B.compose(cfg, { errors: { t: '0', l: 'ok' } }, IonSEO.t);
    assertEqual(only2.text, '0', 'brak głównej, jest druga → pokazujemy drugą');
    // niezmiennik: każda para, każdy stan, każdy tryb → ≤ 4 znaki i jeden z trzech kolorów
    let bad = 0;
    let n = 0;
    for (const main of B.IDS) for (const second of ['', ...B.IDS]) for (const lvl of ['ok', 'warn', 'err']) for (const pair of [false, true]) {
      const c = B.compose({ badgeOn: true, badgeMain: main, badgeSecond: second, badgePair: pair }, B.sample(lvl), IonSEO.t);
      n++;
      if (!c || c.text.length > 4 || c.text.length < 1 || !Object.values(B.COLORS).includes(c.color)) bad++;
    }
    assertTrue(bad === 0 && n === 12 * 13 * 3 * 2, `niezmiennik: ${n} kombinacji → zawsze 1–4 znaki i kolor z palety`);
    assertDeepEqual(B.config({ badgeOn: 1, badgeMain: 'zzz', badgeSecond: 'zzz', badgePair: 'tak' }), { on: true, main: 'chain', second: 'index', pair: false }, 'config: nieznane id i nie-boolean → domyślne (v1.8.0: on = true)');
    assertEqual(B.config({ badgeOn: false }).on, false, 'config: jawne false zostaje false');
    assertDeepEqual(B.config({ badgeOn: true, badgeMain: 'lcp', badgeSecond: 'lcp' }), { on: true, main: 'lcp', second: '', pair: false }, 'config: druga = główna → druga pusta');
    assertEqual(B.config({ badgeOn: true, badgeMain: 'lcp', badgeSecond: 'none' }).second, '', 'config: „none” = brak drugiej');
  }

  suite('v1.7.0 — kolejka priorytetów (jeden właściciel plakietki)');
  {
    assertDeepEqual(B.PRIORITY, ['quick', 'nojs', 'adv-critical', 'block', 'metric', 'adv', 'analysis', 'block-low'], 'kolejność: komunikat szybkiej akcji (kilka sekund) > NOJS > błąd łańcucha > plakietka z Ustawień > R<n> / NI (ADV) > NI / CSR po analizie');
    const e = (text, extra) => Object.assign({ text, color: '#000', title: 't' }, extra || {});
    const all = [
      { source: 'analysis', entry: e('CSR') },
      { source: 'adv', entry: e('R2') },
      { source: 'metric', entry: e('301') },
      { source: 'adv', entry: e('404', { critical: true }) },
      { source: 'nojs', entry: e('NOJS') },
    ];
    const order = [];
    let rest = all.slice();
    while (rest.length) {
      const w = B.pick(rest);
      order.push(w.rank);
      rest = rest.filter((c) => !(c.source === w.source && c.entry === w.entry));
    }
    assertDeepEqual(order, ['nojs', 'adv-critical', 'metric', 'adv', 'analysis'], 'zdejmowanie zwycięzców po kolei daje dokładnie kolejkę priorytetów');
    assertEqual(B.pick([{ source: 'adv', entry: e('') }, { source: 'metric', entry: null }]), null, 'puste propozycje nie wygrywają');
    assertEqual(B.pick([{ source: 'x', entry: e('A') }]), null, 'nieznane źródło ignorowane');
    const rev = B.pick(all.slice().reverse());
    assertEqual(rev.rank, 'nojs', 'wynik nie zależy od kolejności zgłoszeń (brak wyścigu)');
    assertDeepEqual(B.normalizeValues({ chain: { t: '301', l: 'warn', d: 'x'.repeat(200) }, evil: { t: 'x', l: 'ok' }, status: { t: '12345678', l: 'bogus' }, h1: 'no', score: { t: '' } }), { chain: { t: '301', l: 'warn', d: 'x'.repeat(80) }, status: { t: '1234', l: 'ok' } }, 'normalizeValues: tylko znane id, ≤ 4 znaki, znane poziomy, szczegół ≤ 80');
  }

  suite('v1.7.0 — ustawienia: domyślne (od v1.8.0 włączone), walidacja, eksport / import');
  {
    const browser = createFakeBrowser({ granted: [] });
    const sw = loadServiceWorker(browser);
    try {
      const S = sw.IonSEO.Storage;
      const d = await S.getSettings();
      assertDeepEqual([d.badgeOn, d.badgeMain, d.badgeSecond, d.badgePair], [true, 'chain', 'index', false], 'domyślnie: plakietka włączona (v1.8.0)');
      assertDeepEqual(S.DEFAULT_SETTINGS.badgeOn, true, 'DEFAULT_SETTINGS.badgeOn = true (v1.8.0)');
      const s2 = await S.updateSettings({ badgeOn: true, badgeMain: 'nonsens', badgeSecond: 'lcp', badgePair: true });
      assertDeepEqual([s2.badgeOn, s2.badgeMain, s2.badgeSecond, s2.badgePair], [true, 'chain', 'lcp', true], 'zapis przechodzi walidację (nieznane id → domyślne)');
      const s3 = await S.updateSettings({ badgeMain: 'lcp' });
      assertEqual(s3.badgeSecond, '', 'druga = główna → wyzerowana');
    } finally {
      sw.cleanup();
    }
    const browser2 = createFakeBrowser({ granted: [] });
    const sw2 = loadServiceWorker(browser2);
    try {
      const { O, doc } = await bootOptions(browser2);
      await sw2.IonSEO.Storage.updateSettings({ badgeOn: true, badgeMain: 'titleLen', badgeSecond: 'h1', badgePair: true, adv: false });
      const exp = await O.settingsExportData();
      assertDeepEqual([exp.settings.badgeOn, exp.settings.badgeMain, exp.settings.badgeSecond, exp.settings.badgePair], [true, 'titleLen', 'h1', true], 'eksport ustawień (D-183) obejmuje klucze plakietki');
      assertTrue(!('adv' in exp.settings), 'eksport nadal bez trybu zaawansowanego');
      const res = await O.settingsImport(JSON.stringify({ format: 'ion-seo-settings', v: 1, settings: { badgeOn: true, badgeMain: 'score', badgeSecond: 'score', badgePair: true } }));
      assertTrue(res.ok && res.done.includes('settings'), 'import przyjęty');
      const after = await sw2.IonSEO.Storage.getSettings();
      assertDeepEqual([after.badgeOn, after.badgeMain, after.badgeSecond, after.badgePair], [true, 'score', '', true], 'import: klucze plakietki zapisane i zwalidowane (druga = główna → pusta)');
      const res2 = await O.settingsImport(JSON.stringify({ format: 'ion-seo-settings', v: 1, settings: { badgeOn: 'yes', badgeMain: { x: 1 }, badgeSecond: 7, badgePair: 'no' } }));
      const after2 = await sw2.IonSEO.Storage.getSettings();
      // v1.7.2 (F-05, D-265): nieprawidłowy typ jest ODRZUCANY (zostaje poprzednia wartość), a nie zamieniany po cichu na domyślną.
      assertTrue(res2.ok && after2.badgeOn === true && after2.badgeMain === 'score' && after2.badgeSecond === '' && after2.badgePair === true && res2.rejected.length === 4, 'import: nieprawidłowe typy odrzucone (poprzednie wartości zostają), bez wyjątku');
      assertTrue(!!doc.getElementById('badge-card'), 'karta plakietki w Ustawieniach');
    } finally {
      sw2.cleanup();
    }
  }

  suite('v1.7.0 — Ustawienia: wybór wartości, podgląd na żywo, tooltipy PL / EN');
  {
    const browser = createFakeBrowser({ granted: [] });
    const sw = loadServiceWorker(browser);
    try {
      const { w, doc, O } = await bootOptions(browser);
      const on = doc.getElementById('badge-on');
      const main = doc.getElementById('badge-main');
      const second = doc.getElementById('badge-second');
      const pair = doc.getElementById('badge-pair');
      assertTrue(on && on.checked, 'przełącznik domyślnie włączony (v1.8.0)');
      assertEqual(main.options.length, B.ITEMS.length, 'lista wartości głównych = 12');
      assertEqual(second.options.length, B.ITEMS.length + 1, 'lista drugiej = 12 + „— brak —”');
      assertDeepEqual([main.value, second.value, pair.checked], ['chain', 'index', false], 'wartości domyślne w polach');
      const figs = () => [...doc.querySelectorAll('#badge-preview .ion-badge-fig')];
      assertEqual(figs().length, 3, 'podgląd: trzy stany (w porządku / uwagi / błędy)');
      assertDeepEqual(figs().map((f) => f.querySelector('.ion-badge-chip').textContent), ['200', '301', '404'], 'podgląd: główna wartość w każdym stanie');
      assertDeepEqual(figs().map((f) => f.querySelector('.ion-badge-chip').dataset.level), ['ok', 'warn', 'err'], 'podgląd: poziom (kolor) wg wagi');
      assertTrue(!doc.getElementById('badge-preview').classList.contains('ion-badge-off'), 'domyślnie włączona: podgląd nieprzyciemniony');
      assertTrue(figs().every((f) => f.querySelector('.ion-badge-chip').textContent.length <= 4), 'podgląd: ≤ 4 znaki');
      assertTrue(/Indeksowalność/.test(figs()[0].querySelector('.ion-badge-tip').textContent), 'podgląd: druga wartość w podpowiedzi ikony');
      // zmiana wartości → podgląd i zapis od razu
      main.value = 'redirects';
      change(w, main);
      second.value = 'errors';
      pair.checked = true;
      change(w, pair);
      on.checked = true;
      change(w, on);
      assertTrue(await waitFor(() => browser.local.data.ionseo_settings && browser.local.data.ionseo_settings.badgeOn === true && browser.local.data.ionseo_settings.badgePair === true), 'zapis w storage.local po zmianie');
      assertTrue(await waitFor(() => figs().map((f) => f.querySelector('.ion-badge-chip').textContent).join() === '0·0,2·0,3·6'), 'podgląd na żywo: pary „0·0”, „2·0”, „3·6”');
      assertTrue(!doc.getElementById('badge-preview').classList.contains('ion-badge-off'), 'włączona: podgląd nieprzyciemniony');
      const chip = figs()[2].querySelector('.ion-badge-chip');
      assertTrue(chip.style.background !== '' && /rgb\(180, 35, 24\)|#b42318/i.test(chip.style.background), 'kolor plakietki błędu = #b42318');
      // druga nie może być tą samą co główna
      second.value = 'redirects';
      change(w, second);
      assertTrue(await waitFor(() => browser.local.data.ionseo_settings.badgeSecond === ''), 'druga = główna → zapisana jako „brak”');
      assertEqual(doc.getElementById('badge-second').value, '', 'pole drugiej pokazuje „— brak —”');
      // źródło statusu / przekierowań
      assertTrue(/analiza z panelu/.test(doc.getElementById('badge-source').textContent), 'źródło: analiza z panelu (tryb zaawansowany wyłączony)');
      await O.enableAdvanced();
      assertTrue(await waitFor(() => /webRequest/.test(doc.getElementById('badge-source').textContent)), 'po włączeniu trybu zaawansowanego: źródło = webRequest');
      assertTrue(/NOJS/.test(doc.getElementById('badge-card').textContent) && /CSR/.test(doc.getElementById('badge-card').textContent), 'karta opisuje kolejkę priorytetów');
      // tooltipy (data-tip) i teksty PL / EN
      const tips = [...doc.querySelectorAll('#badge-card [data-tip]')].map((e) => e.dataset.tip);
      assertTrue(tips.length >= 4 && tips.every((k) => IonSEO.STR.pl[k] && IonSEO.STR.en[k]), `tooltipy data-tip (${tips.length}) mają teksty PL i EN`);
      const keys = Object.keys(IonSEO.STR.pl).filter((k) => /^(optBadge(Title|On|Hint|Main|Second|None|Pair|Preview|Source|Priority|NeedsAnalysis)|tipOptBadge|badgeMetricTitle|badgeItem)/.test(k));
      assertTrue(keys.length >= 33 && keys.every((k) => IonSEO.STR.en[k] && IonSEO.STR.en[k] !== IonSEO.STR.pl[k]), `${keys.length} kluczy plakietki: PL ≠ EN, żaden pusty`, keys.filter((k) => !IonSEO.STR.en[k] || IonSEO.STR.en[k] === IonSEO.STR.pl[k]).join(','));
      assertTrue(!/title="/.test(read('options/options.html').split('id="badge-card"')[1].split('id="badge-status"')[0]), 'karta plakietki: bez natywnych atrybutów title (tylko data-tip)');
      assertEqual(browser.stats.apiRequests.length, 1, 'jedyna prośba o uprawnienie to webRequest z przełącznika trybu zaawansowanego (nie z karty plakietki)');
    } finally {
      sw.cleanup();
    }
  }

  suite('v1.7.0 — service worker: jeden właściciel plakietki, kolejka, odszumianie');
  {
    const url = 'https://sklep.pl/oferta';
    const browser = createFakeBrowser({ pages: { [url]: '<html><head><title>Oferta</title></head><body><h1>Oferta</h1></body></html>' }, granted: ['https://sklep.pl/*'] });
    browser.local.data.ionseo_settings = { badgeOn: false, badgeMain: 'titleLen', badgeSecond: 'h1' };
    let sw = loadServiceWorker(browser);
    try {
      const tab = await browser.openTab(url);
      const Bd = () => sw.IonSEO.Badge;
      const send = (type, extra) => new Promise((r) => browser.api.runtime.sendMessage(Object.assign({ type, tabId: tab, url }, extra), r));
      const values = (o) => B.fromAnalysis(Object.assign({ titleLen: 42, h1Count: 1 }, o || {}));
      // domyślnie wyłączona: wiadomość odrzucona, ikona nietknięta
      const off = await send('ionseo/badge-values', { values: values() });
      assertTrue(off && off.ok === false && off.error === 'off' && !browser.badges.size, 'plakietka wyłączona: wartości z panelu odrzucone, chrome.action nietknięte');
      assertTrue(!Object.keys(browser.session.data).some((k) => k.startsWith('ionseo_badge_')), 'wyłączona: nic w storage.session');
      // z content scriptu (nie ze strony rozszerzenia) — ignorowane
      const foreign = await new Promise((r) => browser.api.runtime.sendMessage({ type: 'ionseo/badge-values', tabId: tab, url, values: values() }, r, { url: 'https://sklep.pl/', tab: { id: tab } }));
      assertTrue(foreign === undefined || foreign === null || foreign.ok === undefined, 'wiadomość spoza strony rozszerzenia ignorowana');

      await sw.IonSEO.Storage.updateSettings({ badgeOn: true, badgeMain: 'titleLen', badgeSecond: 'h1', badgePair: false });
      const ok = await send('ionseo/badge-values', { values: values() });
      assertTrue(ok && ok.ok === true, 'włączona: wartości przyjęte');
      assertTrue(await waitFor(() => browser.badges.get(tab) && browser.badges.get(tab).text === '42'), 'na plakietce główna wartość (długość title = 42)');
      const b1 = browser.badges.get(tab);
      assertEqual(b1.color, B.COLORS.ok, 'kolor OK (zieleń)');
      assertTrue(/Długość title \(znaki\): 42/.test(b1.title) && /Liczba nagłówków H1: 1/.test(b1.title), 'druga wartość w podpowiedzi ikony (setTitle)');
      assertTrue(`ionseo_badge_${tab}` in browser.session.data && !Object.keys(browser.local.data).some((k) => /badge_\d/.test(k)), 'stan karty w storage.session, nic w storage.local');

      // wartość spoza listy / zła długość: odrzucone przez walidację
      await send('ionseo/badge-values', { values: { titleLen: { t: '99999999', l: 'ok' }, hack: { t: 'x', l: 'ok' } } });
      assertTrue(await waitFor(() => browser.badges.get(tab).text === '9999'), 'tekst przycięty do 4 znaków, nieznane id odrzucone');
      await send('ionseo/badge-values', { values: values() });
      assertTrue(await waitFor(() => browser.badges.get(tab).text === '42'), 'kolejna analiza podmienia wartości');

      // priorytety na jednej karcie
      const offer = (src, text, extra) => Bd().offer(tab, src, Object.assign({ text, color: '#112233', title: `T-${text}` }, extra || {}));
      await offer('analysis', 'CSR');
      assertEqual(browser.badges.get(tab).text, '42', 'plakietka z Ustawień wygrywa z „CSR” po analizie');
      await offer('adv', 'R4');
      assertEqual(browser.badges.get(tab).text, '42', 'plakietka z Ustawień wygrywa z informacyjnym „R4” trybu zaawansowanego');
      await offer('adv', '404', { critical: true });
      assertEqual(browser.badges.get(tab).text, '404', 'błąd łańcucha (404) wygrywa z plakietką z Ustawień');
      await offer('nojs', 'NOJS');
      assertEqual(browser.badges.get(tab).text, 'NOJS', 'NOJS wygrywa ze wszystkim');
      await Bd().offer(tab, 'nojs', null);
      assertEqual(browser.badges.get(tab).text, '404', 'po cofnięciu NOJS wraca wynik kolejki (bez ręcznego „przywracania”)');
      await Bd().offer(tab, 'adv', null);
      assertEqual(browser.badges.get(tab).text, '42', 'po cofnięciu błędu łańcucha wraca plakietka z Ustawień');
      await sw.IonSEO.Storage.updateSettings({ badgeOn: false });
      assertTrue(await waitFor(() => browser.badges.get(tab).text === ''), 'wyłączenie plakietki: ikona czysta (analysis nie włączone — „CSR” się nie pokazuje)');
      assertTrue(!(browser.session.data[`ionseo_badge_${tab}`] || { vals: {} }).vals.panel, 'wyłączenie: wartości z panelu usunięte');
      await sw.IonSEO.Storage.updateSettings({ badgeAnalysis: true });
      assertTrue(await waitFor(() => browser.badges.get(tab).text === 'CSR'), 'badgeAnalysis włączone: „CSR” po analizie widać, gdy nic ważniejszego nie ma');
      await Bd().offer(tab, 'analysis', null);
      await sw.IonSEO.Storage.updateSettings({ badgeOn: true });
      await send('ionseo/badge-values', { values: values() });
      assertTrue(await waitFor(() => browser.badges.get(tab).text === '42'), 'ponowne włączenie + analiza: plakietka wraca');

      // odszumianie: 40 szybkich zmian → kilka rysowań, wynik końcowy poprawny
      const before = Bd().stats.applied;
      const burst = [];
      for (let i = 1; i <= 40; i++) burst.push(send('ionseo/badge-values', { values: values({ titleLen: i }) }));
      await Promise.all(burst);
      assertTrue(await waitFor(() => browser.badges.get(tab).text === '40'), 'seria 40 aktualizacji: wynik końcowy = ostatnia wartość');
      const drawn = Bd().stats.applied - before;
      assertTrue(drawn <= 12, `odszumianie: 40 zmian → ${drawn} rysowań chrome.action (≤ 12)`);

      // zmiana wartości w Ustawieniach przerysowuje ze stanu — bez nowej analizy
      await sw.IonSEO.Storage.updateSettings({ badgeMain: 'h1', badgeSecond: 'titleLen', badgePair: true });
      assertTrue(await waitFor(() => browser.badges.get(tab).text === '1·40'), 'zmiana w Ustawieniach → para „1·40” bez ponownej analizy');

      // restart service workera: stan odtwarzalny ze storage.session
      sw.cleanup();
      sw = loadServiceWorker(browser);
      assertTrue(`ionseo_badge_${tab}` in browser.session.data, 'po restarcie SW stan karty nadal w storage.session');
      await sw.IonSEO.Storage.updateSettings({ badgeMain: 'titleLen', badgeSecond: 'h1', badgePair: false });
      assertTrue(await waitFor(() => browser.badges.get(tab).text === '40'), 'po restarcie SW zmiana ustawień przerysowuje plakietkę z zapisanych wartości');

      // nawigacja: dane z panelu znikają, ikona czysta
      await browser.navigate(tab, 'https://sklep.pl/inna');
      assertTrue(await waitFor(() => browser.badges.get(tab).text === ''), 'nawigacja karty: plakietka czyszczona');
      assertTrue(await waitFor(() => !(browser.session.data[`ionseo_badge_${tab}`] || { vals: {} }).vals.panel), 'nawigacja: wartości z panelu usunięte ze storage.session');
      const late = await send('ionseo/badge-values', { values: values(), url });
      assertTrue(late && late.ok === false && late.error === 'navigated', 'spóźniona wiadomość z analizy starej strony odrzucona (wyścig z nawigacją)');

      // zamknięcie karty: zero śladów
      await send('ionseo/badge-values', { values: values(), url: 'https://sklep.pl/inna' });
      assertTrue(await waitFor(() => `ionseo_badge_${tab}` in browser.session.data), 'wartości po nawigacji zapisane');
      await browser.api.tabs.remove(tab);
      assertTrue(await waitFor(() => !(`ionseo_badge_${tab}` in browser.session.data)), 'zamknięcie karty: stan plakietki usunięty ze storage.session (brak wycieków)');
      assertTrue(!Object.keys(browser.session.data).some((k) => k.startsWith('ionseo_badge_')), 'po zamknięciu karty żadnych kluczy ionseo_badge_*');
      await Bd().offer(tab, 'adv', { text: 'R2', color: '#1a5fb4', title: 'późne zgłoszenie' });
      await Bd().setValues(tab, 'nav', B.fromChain({ hops: [{ url: 'https://a.pl/', status: 200 }], redirects: 0, loop: false, temporary: [] }));
      await Bd().flush();
      assertTrue(!Object.keys(browser.session.data).some((k) => k.startsWith('ionseo_badge_')), 'późne zgłoszenie dla zamkniętej karty (np. łańcuch domknięty po zamknięciu karty) nie odtwarza klucza — brak wycieku');
    } finally {
      sw.cleanup();
    }
  }

  suite('v1.7.0 — webRequest (tryb zaawansowany): status i przekierowania każdej strony + priorytet błędu łańcucha');
  {
    const server = await startRedirectServer();
    try {
      const C = server.chains;
      const Bh = `http://127.0.0.1:${server.ports.http}`;
      const browser = createFakeBrowser({ granted: ['http://127.0.0.1/*', 'https://127.0.0.1/*'], network: (u, i) => server.request(u, i), grantedApis: ['webRequest'] });
      browser.local.data.ionseo_settings = { adv: true, badgeOn: true, badgeMain: 'chain', badgeSecond: 'redirects', badgePair: false };
      browser.reloadExtension();
      const sw = loadServiceWorker(browser);
      try {
        assertTrue(sw.IonSEO.Advanced.isAttached(), 'listenery webRequest tylko przy włączonym trybie zaawansowanym i uprawnieniu');
        const tab = await browser.openTab(`${Bh}/chain/final`);
        await browser.navigate(tab, C.chain.start);
        assertTrue(await waitFor(() => browser.badges.get(tab) && browser.badges.get(tab).text === '301'), 'łańcuch 301 → 302 → 307 → 308 → 200: na plakietce „301” (kod pierwszego hopu), nie „R4”');
        const b = browser.badges.get(tab);
        assertEqual(b.color, B.COLORS.err, 'cztery przekierowania: kolor błędu');
        assertTrue(/Liczba przekierowań: 4/.test(b.title) && /301 → 302 → 307 → 308 → 200/.test(b.title), 'podpowiedź: druga wartość (4 przekierowania) i kody hopów');
        await browser.navigate(tab, `${Bh}/chain/final`);
        assertTrue(await waitFor(() => browser.badges.get(tab).text === '200' && browser.badges.get(tab).color === B.COLORS.ok), 'strona bez przekierowań: „200” na zielono (status KAŻDEJ strony, bez analizy w panelu)');
        await browser.navigate(tab, C.gone.start);
        assertTrue(await waitFor(() => browser.badges.get(tab).text === '404'), 'adres końcowy 404: błąd łańcucha (priorytet 2) — „404”');
        await sw.IonSEO.Storage.updateSettings({ badgeOn: false });
        assertTrue(await waitFor(() => browser.badges.get(tab).text === '404'), 'plakietka z Ustawień wyłączona: błąd łańcucha (ADV) nadal widoczny — jeden właściciel, bez konfliktu');
        await sw.IonSEO.Storage.updateSettings({ badgeOn: true });
        await browser.navigate(tab, C.noindex.start);
        assertTrue(await waitFor(() => !!browser.badges.get(tab).text && browser.badges.get(tab).text !== '404'), 'nowa nawigacja czyści stare wartości');
        assertTrue(!Object.keys(browser.local.data).some((k) => /hops|badge_\d/.test(k)), 'webRequest: nic w storage.local');
        // wyłączenie trybu zaawansowanego zdejmuje wartości z webRequest, plakietka zostaje (z panelu)
        await sw.IonSEO.Storage.updateSettings({ adv: false });
        assertTrue(await waitFor(() => !sw.IonSEO.Advanced.isAttached()), 'adv: false → listenery zdjęte');
        assertTrue(await waitFor(() => !browser.badges.get(tab).text), 'adv: false → plakietka z danych webRequest czyszczona');
        await browser.api.tabs.remove(tab);
        assertTrue(await waitFor(() => !Object.keys(browser.session.data).some((k) => k.startsWith('ionseo_badge_'))), 'zamknięcie karty: brak kluczy plakietki');
      } finally {
        sw.cleanup();
      }
    } finally {
      await server.close();
    }
  }

  suite('v1.7.0 — panel: wartości po analizie (tylko krótkie kody, bez adresów)');
  {
    const url = 'https://sklep.pl/buty';
    const title = 'Buty sportowe damskie i męskie — sklep';
    const browser = createFakeBrowser({ pages: { [url]: `<html lang="pl"><head><title>${title}</title><meta name="description" content="Opis"></head><body><h1>Buty</h1><p>Treść</p></body></html>` }, granted: ['https://sklep.pl/*'] });
    browser.local.data.ionseo_settings = { badgeOn: true, badgeMain: 'titleLen', badgeSecond: 'h1', badgePair: true };
    const sw = loadServiceWorker(browser);
    try {
      const tab = await browser.openTab(url);
      const { P } = await bootPanel(browser);
      assertTrue(await waitFor(() => P.state.analysis), 'analiza');
      assertTrue(await waitFor(() => msgs(browser, 'ionseo/badge-values').length >= 1), 'panel wysłał wartości plakietki po analizie');
      const m = msgs(browser, 'ionseo/badge-values').at(-1);
      assertTrue(m.tabId === tab && typeof m.url === 'string' && m.values.titleLen.t === String(title.length) && m.values.h1.t === '1', 'wiadomość: id karty, adres analizy, długość title i liczba H1');
      assertTrue(!/token|cookie|set-cookie/i.test(JSON.stringify(m.values)) && Object.values(m.values).every((v) => v.t.length <= 4 && ['ok', 'warn', 'err'].includes(v.l)), 'wartości: ≤ 4 znaki, poziomy ok / warn / err, żadnych adresów ani ciasteczek');
      assertTrue(await waitFor(() => browser.badges.get(tab) && /^\d+·1$/.test(browser.badges.get(tab).text)), `na ikonie para „${title.length}·1” (długość title · H1)`);
      assertTrue(!!P.badgeValues().errors, 'panel liczy też błędy audytu lokalnie (bez żądań)');
      // wyłączona: panel nic nie wysyła
      const browser2 = createFakeBrowser({ pages: { [url]: '<html><head><title>x</title></head><body><h1>x</h1></body></html>' }, granted: ['https://sklep.pl/*'] });
      // v1.8.0: domyślnie włączona — tu świadomie wyłączona przez użytkownika (zapis z settingsRev = po 1.8.0).
      browser2.local.data.ionseo_settings = { badgeOn: false, settingsRev: 2 };
      const sw2 = loadServiceWorker(browser2);
      await browser2.openTab(url);
      const ctx2 = await bootPanel(browser2);
      assertTrue(await waitFor(() => ctx2.P.state.analysis), 'analiza (plakietka wyłączona)');
      await new Promise((r) => setTimeout(r, 400));
      assertEqual(msgs(browser2, 'ionseo/badge-values').length, 0, 'wyłączona: panel nie wysyła żadnych wartości plakietki');
      assertTrue(!browser2.badges.size, 'wyłączona: ikona bez plakietki');
      sw2.cleanup();
    } finally {
      sw.cleanup();
    }
  }

  suite('v1.7.0 — jedna kolejka: żaden inny plik nie rysuje plakietki; uprawnienia bez zmian');
  {
    const files = [];
    const walk = (dir) => {
      for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
        const rel = path.join(dir, e.name);
        if (e.isDirectory()) walk(rel);
        else if (/\.js$/.test(e.name)) files.push(rel);
      }
    };
    for (const d of ['background', 'popup', 'options', 'shared', 'content']) walk(d);
    const code = (f) => read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const painters = files.filter((f) => /setBadgeText|setBadgeBackgroundColor|action\s*\.\s*setTitle/.test(code(f)));
    assertDeepEqual(painters, ['background/badge.js'], 'chrome.action.setBadge* / setTitle woła wyłącznie background/badge.js');
    const man = JSON.parse(read('manifest.json'));
    assertDeepEqual(man.permissions, ['storage', 'activeTab', 'scripting', 'downloads', 'sidePanel', 'contextMenus'], 'stałe uprawnienia bez zmian (zero nowych)');
    assertDeepEqual(man.optional_permissions, ['webRequest', 'cookies', 'browsingData', 'declarativeNetRequestWithHostAccess'], 'opcjonalne uprawnienia bez zmian');
    assertDeepEqual(man.optional_host_permissions, ['http://*/*', 'https://*/*'], 'optional_host_permissions bez zmian');
    const bg = read('background/background.js');
    assertTrue(/importScripts\([^)]*'\.\.\/shared\/badge\.js'[^)]*'badge\.js'/.test(bg), 'background.js ładuje shared/badge.js i background/badge.js');
    const mine = read('background/badge.js') + read('shared/badge.js') + read('popup/modules/badge.js');
    assertTrue(!/\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|new Image\(|https?:\/\/(?!www\.w3\.org)/.test(mine.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')), 'zero telemetrii: kod plakietki bez żądań sieciowych i adresów');
    assertTrue(!/chrome\.cookies|document\.cookie/.test(mine), 'kod plakietki nie czyta ciasteczek (chrome.cookies, document.cookie)');
    assertTrue(!/console\.(log|debug|info|warn)/.test(read('background/badge.js') + read('shared/badge.js')), 'kod plakietki nic nie loguje');
    assertTrue(/ionseo\/badge-values/.test(read('shared/messaging.js')), 'MSG.BADGE_VALUES zdefiniowane');
    assertTrue(/BADGE_VALUES && fromExtensionPage/.test(bg), 'SW przyjmuje wartości plakietki tylko od strony rozszerzenia');
    assertTrue(/onNavigation/.test(bg) && /Badge\.forget\(tabId\)/.test(bg) && /Badge\.init\(\)/.test(bg), 'czyszczenie przy nawigacji i zamknięciu karty, odtworzenie po restarcie SW');
  }

  suite('v1.7.0 — wersja i dokumentacja');
  {
    const man = JSON.parse(read('manifest.json'));
    const pkg = JSON.parse(read('package.json'));
    const lock = JSON.parse(read('package-lock.json'));
    assertTrue(/^1\.(7|8|9|\d\d)\.\d+$/.test(man.version) && pkg.version === man.version && lock.version === man.version && lock.packages[''].version === man.version, 'wersja 1.7+ w manifest.json, package.json i package-lock.json (zgodne)');
    const dec = read('docs/DECYZJE.md');
    for (let i = 251; i <= 260; i++) assertTrue(dec.includes(`| D-${i} |`), `DECYZJE.md: D-${i}`);
    const prio = dec.split('| D-252 |')[1].split('\n')[0];
    assertTrue(/NOJS/.test(prio) && /LOOP|404|błąd łańcucha/i.test(prio) && /CSR/.test(prio) && /jeden właściciel/i.test(prio), 'DECYZJE.md: kolejka priorytetów zapisana w D-252');
    assertTrue(/Weryfikacja v1\.7\.0/.test(dec), 'DECYZJE.md: wpis weryfikacji v1.7.0');
    assertTrue(/O-9/.test(dec) && /O-10/.test(dec), 'DECYZJE.md: otwarte kwestie (O-9 ikona, O-10 plakietka na prawdziwym pasku)');
    const chk = read('docs/RECZNA-LISTA-KONTROLNA.md');
    assertTrue(/## 6p\. Nowe w v1\.7\.0/.test(chk) && /6p\.1/.test(chk) && /webRequest/.test(chk.split('## 6p.')[1]) && /kolejno\w+ priorytet|priorytet/i.test(chk.split('## 6p.')[1]), 'lista ręczna: sekcja 6p (plakietka na pasku, okno zgody webRequest, kolejność priorytetów)');
    const readme = read('README.md');
    assertTrue(/Current version: 1\.(7|8|9|\d\d)\.\d+/.test(readme) && /Aktualna wersja: 1\.(7|8|9|\d\d)\.\d+/.test(readme), 'README: wersja 1.7+ (EN + PL)');
    assertTrue(/What’s new in 1\.7\.0/.test(readme) && /Nowości w 1\.7\.0/.test(readme), 'README: opis zmian 1.7.0 (EN + PL)');
    assertTrue(/v1\.7\.0/.test(read('ROADMAP.md')), 'ROADMAP: wpis v1.7.0');
    assertTrue(/plakietk|badge/i.test(read('docs/PRIVACY.md')), 'PRIVACY.md: opis plakietki (lokalnie, bez wysyłki)');
    const mins = JSON.parse(read('tests/minAssertions.json'));
    assertTrue(typeof mins['./v170.test.js'] === 'number' && mins['./v170.test.js'] >= 100, 'minAssertions.json: próg dla v170.test.js');
    assertTrue(/'\.\/v170\.test\.js'/.test(read('tests/run.js')), 'run.js: zestaw v170 na liście');
  }
};
