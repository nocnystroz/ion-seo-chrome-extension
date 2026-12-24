/*
 * v1.5.1 „tooltipy” (D-191) — testy:
 *  - reguła „każdy element klikalny ma opis”: button, a[href], [role=button|tab|switch|option],
 *    input[type=checkbox|radio] i wiersze .ion-clickable w panelu (wszystkie widoki po analizie,
 *    menu ☰ z wyszukiwaniem, edytor Przeglądu), w Ustawieniach i na stronie raportu ma
 *    podpowiedź (data-tip / title / data-tip-text / automatyczną dla linku http(s)) ALBO czytelną
 *    widoczną etykietę (tylko pole wyboru / opcja w <label> z ≥ 3 literami) — nowy przycisk bez
 *    opisu psuje ten test;
 *  - podpowiedź nie powtarza widocznego napisu, przyciski z samym symbolem mają nazwę dostępną;
 *  - komplet kluczy tip* PL / EN i statyczne <button> / <a> w HTML z data-tip;
 *  - zachowanie: najechanie myszą (z opóźnieniem), dotyk — nic, fokus z klawiatury — od razu,
 *    fokus po kliknięciu — nic, Esc chowa (i nie blokuje Esc menu), aria-describedby bez
 *    podwójnego czytania, przejęcie title bez utraty nazwy dostępnej, język PL / EN;
 *  - pozycja przy szerokości 280 / 400 / 480 px (krawędzie, dół okna) — w oknie i bez zasłaniania;
 *  - bez MutationObservera i bez kodu w content scriptach (strona nie może wykryć wtyczki).
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertDeepEqual, assertTrue } = require('./helpers');
const { createFakeBrowser, waitFor, sleep, addWebApis } = require('./fakeBrowser');
const { bootPanel } = require('./popup.test.js');
const { bootOptions } = require('./options.test.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// Elementy klikalne objęte regułą (zlecenie v1.5.1) + wiersze klikalne panelu.
const REQUIRED = 'button, a[href], [role="button"], [role="tab"], [role="switch"], [role="option"], input[type="checkbox"], input[type="radio"], .ion-clickable';
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
const letters = (s) => (String(s || '').match(/\p{L}/gu) || []).length;

const URL1 = 'https://sklep.pl/buty/turbo';
const PAGE1 = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Buty Turbo — sklep z butami do biegania</title>
<meta name="description" content="Buty do biegania Turbo — lekkie, amortyzowane, z darmową dostawą w 24 godziny i zwrotem do 30 dni.">
<link rel="canonical" href="https://sklep.pl/buty/turbo"><link rel="alternate" hreflang="en" href="https://sklep.pl/en/shoes/turbo">
<meta property="og:title" content="Buty Turbo"><meta property="og:image" content="https://sklep.pl/og.png">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Buty Turbo","offers":{"@type":"Offer","price":"399","priceCurrency":"PLN"}}</script></head>
<body><header><nav><a href="/">Start</a> <a href="/kontakt">Kontakt</a> <a href="/kontakt">Kontakt</a></nav></header>
<main><h1>Buty Turbo</h1><h2>Opis</h2><p>${'Lekkie buty do biegania po asfalcie. '.repeat(30)}</p><h3>Materiał</h3><h2>Parametry</h2>
<a href="https://zewnetrzny.pl/test" rel="nofollow">Test zewnętrzny</a> <a href="/buty">Wszystkie buty</a>
<img src="/a.jpg" alt="But z boku" width="10" height="10"><img src="/b.jpg" width="10" height="10"><img src="/c.jpg" alt="" width="10" height="10"></main>
<footer><a href="/kontakt">Kontakt</a></footer></body></html>`;

// Każdy element klikalny dokumentu bez opisu → lista „opis elementu” (pusta = OK).
function missingTips(doc, Tooltip) {
  const bad = [];
  for (const el of doc.querySelectorAll(REQUIRED)) {
    if (el.closest('#ion-tip')) continue;
    const d = Tooltip.describe(el);
    if (d.tip || d.label) continue;
    const where = el.closest('[id]');
    bad.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className ? '.' + String(el.className).split(/\s+/).join('.') : ''} „${(el.textContent || '').trim().slice(0, 30)}” w #${where ? where.id : '?'}`);
  }
  return bad;
}

// Podpowiedź = widoczny napis (powtórzenie) — tylko elementy z napisem zawierającym litery.
function repeatedTips(doc, Tooltip) {
  const bad = [];
  for (const el of doc.querySelectorAll(REQUIRED)) {
    const tip = Tooltip.tipText(el);
    const txt = (el.textContent || '').trim();
    if (!tip || letters(txt) < 3) continue;
    // Wiersz z długą treścią (np. problem) i karty: podpowiedź mówi, co zrobi klik — wystarczy, że nie jest identyczna.
    if (norm(tip) === norm(txt)) bad.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''} „${txt.slice(0, 40)}”`);
  }
  return bad;
}

function symbolOnlyWithoutName(doc, Tooltip) {
  const bad = [];
  const content = (s) => (String(s || '').match(/[\p{L}\p{N}]/gu) || []).length;
  for (const el of doc.querySelectorAll('button, [role="button"]')) {
    if (el.closest('.ion-hidden, template')) continue; // napis ustawiany dopiero przy pokazaniu
    if (letters(el.textContent) >= 2) continue;
    if (content(Tooltip.accessibleName(el)) < 2) bad.push(`${el.id || el.className} „${el.textContent.trim()}”`);
  }
  return bad;
}

module.exports = async function run() {
  const src = read('shared/tooltip.js');

  // ---------------- statycznie ----------------
  suite('v1.5.1 — podpowiedzi: klucze PL / EN i statyczny HTML');
  {
    const sb = { self: {} };
    new Function('self', read('shared/strings.js'))(sb.self);
    const S = sb.self.IonSEO.STR;
    const tipKeys = Object.keys(S.pl).filter((k) => /^tip[A-Z]/.test(k));
    assertTrue(tipKeys.length >= 150, `co najmniej 150 kluczy podpowiedzi (jest ${tipKeys.length})`);
    assertDeepEqual(tipKeys.filter((k) => !S.en[k] || !String(S.en[k]).trim()), [], 'każdy klucz tip* ma tłumaczenie EN');
    assertDeepEqual(Object.keys(S.en).filter((k) => /^tip[A-Z]/.test(k) && !S.pl[k]), [], 'EN nie ma kluczy tip* spoza PL');
    assertDeepEqual(tipKeys.filter((k) => S.pl[k] === S.en[k]), [], 'podpowiedzi PL i EN są przetłumaczone (nie identyczne)');
    assertDeepEqual(tipKeys.filter((k) => S.pl[k].length > 200 || S.en[k].length > 200), [], 'podpowiedzi krótkie (≤ 200 znaków)');
    const used = [];
    const bad = [];
    for (const f of ['popup/popup.html', 'options/options.html', 'popup/report.html']) {
      const h = read(f);
      for (const m of h.matchAll(/data-tip="([^"]+)"/g)) {
        used.push(m[1]);
        if (!S.pl[m[1]]) bad.push(`${f}: ${m[1]}`);
      }
      const noTip = [...h.matchAll(/<(button|a)\b[^>]*>/g)].map((m) => m[0]).filter((tag) => !/data-tip=/.test(tag));
      assertDeepEqual(noTip, [], `${f}: każdy <button> i <a> ma data-tip`);
      assertTrue(/<script src="\.\.\/shared\/tooltip\.js"><\/script>/.test(h), `${f}: ładuje shared/tooltip.js`);
    }
    assertDeepEqual(bad, [], 'każdy data-tip w HTML istnieje w strings.js');
    // Akcje z opcjonalnym uprawnieniem / zgodą Chrome mówią, że poproszą o zgodę; akcje z żądaniami — dokąd.
    const perm = ['tipAllowDomains', 'tipAllowCheck', 'tipAllowDomain', 'tipAllowBanner', 'tipSsrUaAllow', 'tipCachePerm', 'tipCkiPerm', 'tipJsOff', 'tipAdvOptions', 'tipNetRecord', 'tipHarRecord', 'tipTfidfRun', 'tipUrlcheckAllowHops', 'tipOptAddDomain'];
    assertDeepEqual(perm.filter((k) => !/poprosi|zgod/i.test(S.pl[k]) || !/ask|permission|consent/i.test(S.en[k])), [], 'akcje wymagające zgody / opcjonalnego uprawnienia: „poprosi o zgodę” (PL) / „asks for permission” (EN)');
    const net = ['tipHttpCheck', 'tipSsrRun', 'tipSsrSecond', 'tipSitemapCheck', 'tipFullAudit', 'tipPrvPolicy', 'tipElSsr', 'tipCacheHeaders', 'tipLstRun', 'tipHreflangCheck', 'tipBatchStart', 'tipTfidfRun', 'tipPsi', 'tipCrux', 'tipRrt', 'tipOgImage', 'tipLoadImage', 'tipSsrSandbox', 'tipNetReconstruct', 'tipUrlcheckAgain', 'tipOptCoffee', 'tipOptRecommended'];
    assertDeepEqual(net.filter((k) => !/domen|serwer|\.com|\.dev|adres|strony/i.test(S.pl[k]) || !/domain|server|\.com|\.dev|URL|site/i.test(S.en[k])), [], 'akcje wysyłające żądania mówią, do jakiej domeny / serwera');
    assertDeepEqual(['tipLauncher', 'tipNavPalette', 'tipLauncherClose', 'tipPick', 'tipOvMoveUp', 'tipOvMoveDown', 'tipRpPrint'].filter((k) => !/(Ctrl|Alt|Esc)/.test(S.pl[k]) || !/(Ctrl|Alt|Esc)/.test(S.en[k])), [], 'przyciski z samym symbolem / skrótem: skrót klawiszowy w podpowiedzi');
  }

  suite('v1.5.1 — technika: delegacja, bez obserwatora DOM, tylko strony wtyczki');
  assertTrue(!/MutationObserver\s*\(/.test(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')), 'shared/tooltip.js nie tworzy MutationObservera');
  assertTrue(/doc\.addEventListener\('pointerover'/.test(src) && /doc\.addEventListener\('focusin'/.test(src) && /doc\.addEventListener\('keydown'/.test(src), 'delegacja zdarzeń na document (pointerover, focusin, keydown)');
  assertTrue(!/innerHTML/.test(src), 'bez innerHTML (tekst przez textContent)');
  {
    const contentSrc = fs.readdirSync(path.join(ROOT, 'content'), { recursive: true }).filter((f) => String(f).endsWith('.js')).map((f) => read(path.join('content', String(f)))).join('\n');
    assertTrue(!/ion-tip|Tooltip|data-tip/.test(contentSrc), 'content scripty (nakładka na analizowanej stronie) bez podpowiedzi');
    const manifest = JSON.parse(read('manifest.json'));
    assertTrue(!JSON.stringify(manifest.web_accessible_resources || []).includes('tooltip'), 'tooltip.js nie jest zasobem dostępnym dla stron (web_accessible_resources)');
  }

  // ---------------- pozycja ----------------
  suite('v1.5.1 — pozycja podpowiedzi przy 280 / 400 / 480 px');
  {
    const sb = { self: {} };
    new Function('self', read('shared/strings.js') + '\n' + src)(sb.self);
    const { place } = sb.self.IonSEO.Tooltip;
    const bad = [];
    for (const width of [280, 400, 480]) {
      const view = { width, height: 700 };
      const cases = [
        { name: 'lewa krawędź', rect: { left: 2, right: 30, top: 10, bottom: 38, width: 28, height: 28 } },
        { name: 'prawa krawędź', rect: { left: width - 30, right: width - 2, top: 10, bottom: 38, width: 28, height: 28 } },
        { name: 'środek', rect: { left: width / 2 - 40, right: width / 2 + 40, top: 300, bottom: 330, width: 80, height: 30 } },
        { name: 'dół okna', rect: { left: 10, right: width - 10, top: 660, bottom: 690, width: width - 20, height: 30 } },
      ];
      for (const size of [{ width: 280, height: 52 }, { width: 120, height: 22 }]) {
        for (const c of cases) {
          const p = place(c.rect, size, view);
          const inside = p.left >= 6 && p.left + p.width <= width - 6 + 0.5 && p.top >= 6 && p.top + size.height <= view.height - 6 + 0.5;
          if (!inside || p.covers) bad.push(`${width}px ${c.name} ${size.width}×${size.height}: ${JSON.stringify(p)}`);
        }
      }
      const p = place(cases[3].rect, { width: 280, height: 52 }, view);
      if (p.side !== 'top') bad.push(`${width}px: przy dolnej krawędzi dymek nad elementem`);
    }
    assertDeepEqual(bad, [], 'dymek w oknie (margines 6 px), nie zasłania elementu, przy dolnej krawędzi — nad elementem');
  }

  // ---------------- panel ----------------
  suite('v1.5.1 — panel: każdy element klikalny ma opis (wszystkie widoki)');
  const browser = createFakeBrowser({ pages: { [URL1]: PAGE1, 'https://sklep.pl/robots.txt': 'User-agent: *\nAllow: /\nSitemap: https://sklep.pl/sitemap.xml' }, granted: ['https://sklep.pl/*'] });
  const tabId = await browser.openTab(URL1);
  browser.tabWindow(tabId).document.cookie = 'sesja=WARTOSC';
  const { w, doc, P } = await bootPanel(browser);
  const Tooltip = w.IonSEO.Tooltip;
  assertTrue(await waitFor(() => P.state.analysis), 'analiza strony');
  assertTrue(!!Tooltip && !!Tooltip.state(doc), 'shared/tooltip.js uruchomiony na stronie panelu');
  // Dane na żądanie (HTTP, SSR) — więcej wierszy i przycisków w widokach.
  await P.runHttpCheck();
  if (P.runSsr) await P.runSsr().catch(() => null);
  const views = [...doc.querySelectorAll('.ion-view')].map((s) => s.id.replace('view-', ''));
  for (const v of views) {
    P.switchView(v);
    await sleep(5);
  }
  if (P.flushPendingViews) P.flushPendingViews();
  P.switchView('overview');
  P.toggleOverviewCustomize(true);
  await sleep(10);
  // Menu ☰: kafle, przypinanie, wyniki wyszukiwania (widoki, polecenia, karty, Ustawienia).
  P.openLauncher();
  await sleep(10);
  const fromLauncherTiles = missingTips(doc, Tooltip);
  const search = doc.getElementById('launcher-search');
  const seen = { cmd: 0, card: 0, settings: 0 };
  for (const q of ['http', 'link', 'ustawienia', 'export', 'canonical']) {
    search.value = q;
    search.dispatchEvent(new w.Event('input'));
    await sleep(5);
    seen.cmd += doc.querySelectorAll('#launcher [data-cmd]').length;
    seen.card += doc.querySelectorAll('#launcher [data-card]:not([data-card="settings"])').length;
    seen.settings += doc.querySelectorAll('#launcher [data-card="settings"]').length;
    fromLauncherTiles.push(...missingTips(doc, Tooltip).map((x) => `[${q}] ${x}`));
  }
  assertTrue(seen.cmd > 0 && seen.card > 0 && seen.settings > 0, `menu ☰: sprawdzone wyniki wyszukiwania — polecenia, karty i „Ustawienia wtyczki” (${JSON.stringify(seen)})`);
  P.closeLauncher();
  const all = doc.querySelectorAll(REQUIRED).length;
  const missing = [...new Set([...missingTips(doc, Tooltip), ...fromLauncherTiles])];
  assertDeepEqual(missing, [], `panel: ${all} elementów klikalnych — każdy z podpowiedzią lub czytelną etykietą`);
  assertTrue(all >= 250, `sprawdzono ≥ 250 elementów klikalnych panelu (${all})`);
  assertDeepEqual(repeatedTips(doc, Tooltip), [], 'panel: podpowiedź nie powtarza widocznego napisu');
  assertDeepEqual(symbolOnlyWithoutName(doc, Tooltip), [], 'panel: przyciski z samym symbolem mają nazwę dostępną (aria-label)');

  suite('v1.5.1 — panel: najechanie, dotyk, fokus, Esc, aria-describedby');
  const tip = () => doc.getElementById('ion-tip');
  let moveX = 0;
  const over = (el, pointerType = 'mouse') => {
    // v1.6.1 (WU-07): prawdziwe najechanie myszą poprzedza pointermove — po kliknięciu dymek czeka na ruch ≥ 4 px.
    const mv = new w.MouseEvent('pointermove', { bubbles: true, clientX: (moveX += 10), clientY: 5 });
    Object.defineProperty(mv, 'pointerType', { value: pointerType });
    el.dispatchEvent(mv);
    const e = new w.MouseEvent('pointerover', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'pointerType', { value: pointerType });
    el.dispatchEvent(e);
  };
  const out = (el, to) => {
    const e = new w.MouseEvent('pointerout', { bubbles: true, relatedTarget: to || doc.body });
    Object.defineProperty(e, 'pointerType', { value: 'mouse' });
    el.dispatchEvent(e);
  };
  const key = (k, target = doc.body) => target.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true }));
  const D = Tooltip.DELAY;
  {
    const btn = doc.getElementById('btn-nav-analyze');
    over(btn);
    await sleep(D.hover / 3);
    assertTrue(!tip() || tip().hidden, 'najechanie myszą: nie od razu (opóźnienie)');
    await sleep(D.hover);
    assertTrue(tip() && !tip().hidden && tip().textContent === w.IonSEO.t('tipNavAnalyze'), 'po chwili: podpowiedź „co się stanie”', tip() && tip().textContent);
    assertEqual(tip().getAttribute('role'), 'tooltip', 'role="tooltip"');
    assertEqual(tip().getAttribute('aria-hidden'), 'true', 'dymek aria-hidden — tryb przeglądania nie czyta go drugi raz');
    assertTrue((btn.getAttribute('aria-describedby') || '').split(' ').includes('ion-tip'), 'aria-describedby="ion-tip" na czas pokazania');
    assertEqual(btn.getAttribute('aria-label'), 'Analizuj stronę ponownie', 'nazwa dostępna bez zmian');
    assertTrue(!btn.hasAttribute('title'), 'bez natywnego title (brak drugiej podpowiedzi)');
    assertTrue(tip().parentElement === doc.body && !doc.getElementById('app-body').contains(tip()), 'jeden dymek na końcu <body> (poza treścią widoków)');
    key('Escape');
    assertTrue(tip().hidden && !(btn.getAttribute('aria-describedby') || '').includes('ion-tip'), 'Esc chowa podpowiedź i zdejmuje aria-describedby');
    over(btn);
    await sleep(D.hover + 50);
    assertTrue(tip().hidden, 'po Esc nie wraca, dopóki kursor nie opuści elementu');
    out(btn);
    over(btn);
    await sleep(D.hover + 50);
    assertTrue(!tip().hidden, 'po opuszczeniu i ponownym najechaniu — znowu widoczna');
    out(btn);
    await sleep(D.hideGrace + 30);
    assertTrue(tip().hidden, 'opuszczenie elementu chowa podpowiedź');
    // Przejście kursora na sam dymek nie chowa go (WCAG 1.4.13 „hoverable”).
    over(btn);
    await sleep(D.hover + 50);
    out(btn, tip());
    await sleep(D.hideGrace + 30);
    assertTrue(!tip().hidden, 'kursor na dymku — podpowiedź zostaje');
    doc.body.dispatchEvent(new w.MouseEvent('pointerdown', { bubbles: true }));
    assertTrue(tip().hidden, 'klik (pointerdown) chowa podpowiedź');

    // Dotyk
    const pal = doc.getElementById('btn-nav-palette');
    over(pal, 'touch');
    await sleep(D.hover + 50);
    assertTrue(tip().hidden, 'dotyk (pointerType=touch) — bez podpowiedzi');

    // Fokus po kliknięciu (myszą) — bez podpowiedzi; z klawiatury — od razu.
    doc.body.dispatchEvent(new w.MouseEvent('pointerdown', { bubbles: true }));
    pal.focus();
    await sleep(5);
    assertTrue(tip().hidden, 'fokus po kliknięciu myszą — bez podpowiedzi');
    pal.blur();
    key('Tab');
    pal.focus();
    assertTrue(!tip().hidden && tip().textContent === w.IonSEO.t('tipNavPalette'), 'fokus z klawiatury (Tab) — podpowiedź od razu');
    assertTrue((pal.getAttribute('aria-describedby') || '').includes('ion-tip'), 'fokus: aria-describedby');
    pal.blur();
    assertTrue(tip().hidden && !pal.hasAttribute('aria-describedby'), 'utrata fokusu chowa podpowiedź i przywraca aria-describedby');

    // Esc nie blokuje Esc menu ☰ (podpowiedź na przycisku zamknięcia w otwartym menu).
    P.openLauncher();
    await sleep(5);
    const close = doc.getElementById('btn-launcher-close');
    key('Tab');
    close.focus();
    assertTrue(!tip().hidden, 'menu ☰: fokus z klawiatury na ✕ — podpowiedź');
    key('Escape', close);
    assertTrue(tip().hidden && !P.launcherOpen(), 'jedno Esc: chowa podpowiedź i zamyka menu (zachowanie Esc bez zmian)');

    // Przejęcie title (⤢ z shared/layout.js) bez utraty nazwy dostępnej.
    const full = doc.querySelector('.ion-fullscreen-btn');
    assertTrue(full && full.title === 'Otwórz w pełnej karcie', '⤢ ma title przed najechaniem (zgodność wstecz)');
    over(full);
    assertTrue(!full.hasAttribute('title'), 'title przejęte od razu przy najechaniu (natywna podpowiedź się nie pokaże)');
    await sleep(D.hover + 50);
    assertEqual(tip().textContent, w.IonSEO.t('tipFullscreen'), '⤢: data-tip ma pierwszeństwo przed title');
    assertEqual(full.getAttribute('aria-label'), 'Otwórz w pełnej karcie', '⤢: nazwa dostępna zostaje');
    out(full);
    await sleep(D.hideGrace + 30);

    // Podpowiedź = nazwa dostępna → bez aria-describedby (bez podwójnego czytania).
    const toggle = doc.querySelector('.ion-card-toggle');
    key('Tab');
    toggle.focus();
    assertTrue(!tip().hidden && tip().textContent === toggle.getAttribute('aria-label'), 'zwijanie karty: podpowiedź = nazwa dostępna');
    assertTrue(!(toggle.getAttribute('aria-describedby') || '').includes('ion-tip'), 'podpowiedź identyczna z nazwą — bez aria-describedby');
    toggle.blur();

    // Istniejące aria-describedby (edytor Przeglądu) zostaje po schowaniu.
    const ovBox = doc.querySelector('#overview-customize [data-ov-toggle]');
    const ovMove = doc.querySelector('#overview-customize [data-ov-move="down"]:not([disabled])');
    key('Tab');
    ovMove.focus();
    assertTrue(!tip().hidden && /Alt\+↓/.test(tip().textContent), 'edytor Przeglądu: ↓ — podpowiedź ze skrótem Alt+↓', tip().textContent);
    ovMove.blur();
    assertTrue(ovBox && /desc/.test(ovBox.getAttribute('aria-describedby') || ''), 'własne aria-describedby elementu nienaruszone');

    // Wiersz klikalny i element dodany dynamicznie po starcie (delegacja, bez rejestracji).
    const extra = P.el('button', 'ion-btn', 'Nowy');
    P.tip(extra, 'tipTile', 'Linki', 'Linki, anchory');
    doc.getElementById('app-body').appendChild(extra);
    over(extra);
    await sleep(D.hover + 50);
    assertEqual(tip().textContent, 'Przechodzi do widoku „Linki”: Linki, anchory', 'element dodany po starcie: podpowiedź z podstawieniami (data-tip-args)');
    extra.remove();
    await waitFor(() => tip().hidden && !Tooltip.state(doc).target);
    assertTrue(tip().hidden && !Tooltip.state(doc).target, 'usunięty element: dymek znika, brak referencji (bez wycieku)');

    // Język
    w.IonSEO.setLang('en');
    over(btn);
    await sleep(D.hover + 50);
    assertEqual(tip().textContent, 'Reads the current page again and refreshes all views (no network requests)', 'po przełączeniu języka — EN bez przebudowy przycisków');
    out(btn);
    w.IonSEO.setLang('pl');
    await sleep(D.hideGrace + 30);
    assertEqual(doc.querySelectorAll('#ion-tip').length, 1, 'jeden element podpowiedzi w dokumencie');
  }

  // ---------------- Ustawienia ----------------
  suite('v1.5.1 — Ustawienia: każdy element klikalny ma opis');
  {
    const b2 = createFakeBrowser({ granted: ['https://sklep.pl/*', 'http://sklep.pl/*'] });
    b2.local.data.ionseo_domains = { 'sklep.pl': { origin: 'https://sklep.pl/*', grantedAt: 1, active: true } };
    const { doc: od, w: ow } = await bootOptions(b2);
    await sleep(30);
    const T = ow.IonSEO.Tooltip;
    const n = od.querySelectorAll(REQUIRED).length;
    assertDeepEqual(missingTips(od, T), [], `Ustawienia: ${n} elementów klikalnych z opisem`);
    assertDeepEqual(repeatedTips(od, T), [], 'Ustawienia: podpowiedź nie powtarza napisu');
    const rm = od.querySelector('.btn-remove-domain');
    assertTrue(rm && /sklep\.pl/.test(T.tipText(rm)), 'przycisk „Usuń” domeny: podpowiedź z nazwą domeny');
  }

  // ---------------- strona raportu ----------------
  suite('v1.5.1 — strona raportu: przyciski i linki z opisem');
  {
    P.switchView('report');
    doc.getElementById('btn-report-open').click();
    assertTrue(await waitFor(() => browser.session.data.ionseo_report), 'dane raportu w storage.session');
    const html = read('popup/report.html');
    const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'chrome-extension://test/popup/report.html' });
    const rw = dom.window;
    rw.chrome = browser.api;
    addWebApis(rw);
    for (const s of rw.document.querySelectorAll('script')) rw.eval(fs.readFileSync(path.resolve(path.join(ROOT, 'popup'), s.getAttribute('src')), 'utf8'));
    await waitFor(() => rw.IonReport && rw.IonReport.ready);
    assertEqual(await rw.IonReport.ready, 'rendered', 'raport wyrenderowany');
    const rd = rw.document;
    assertDeepEqual(missingTips(rd, rw.IonSEO.Tooltip), [], `strona raportu: ${rd.querySelectorAll(REQUIRED).length} elementów klikalnych z opisem`);
    assertTrue(!rd.getElementById('ion-tip-css') && rd.querySelector('style').textContent.includes('@page'), 'przed pierwszym pokazaniem <head> bez zmian (styl raportu pierwszy)');
    rd.body.dispatchEvent(new rw.KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    rd.getElementById('btn-print').focus();
    assertTrue(!rd.getElementById('ion-tip').hidden && /Ctrl\+P/.test(rd.getElementById('ion-tip').textContent), 'strona raportu: „Drukuj” — podpowiedź po fokusie z klawiatury (Ctrl+P)');
    assertTrue(!!rd.getElementById('ion-tip-css'), 'styl podpowiedzi wstrzyknięty przy pierwszym pokazaniu (strona raportu nie ładuje layout.css)');
    assertTrue(/@media print\s*\{\s*#ion-tip\s*\{\s*display:\s*none/.test(rd.getElementById('ion-tip-css').textContent), 'podpowiedź nie trafia do wydruku / PDF');
  }
};
