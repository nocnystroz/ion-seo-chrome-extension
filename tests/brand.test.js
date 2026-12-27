/*
 * v1.4.2 — branding ion301 (D-160…D-163):
 *  - logo z ion301.com w paczce (assets/brand/), zsanityzowane SVG (biała lista elementów i atrybutów);
 *  - kopia ścieżek logo w raporcie (shared/export/reportHtml.js) zgodna z plikiem;
 *  - zero zdalnych zasobów (logo nigdy z sieci), ścieżki względne do plików z paczki;
 *  - logo w nagłówku, stopce, Ustawieniach („Polecane”) i raporcie; h1 i linki stopki bez zmian;
 *  - kontrast WCAG AA tokenów marki w jasnym i ciemnym motywie (liczony z plików CSS, nie z kopii);
 *  - kolory stanów OK / ostrzeżenie / błąd i klas SSR bez zmian, brak resztek indygo;
 *  - ikona na pasku: do 1.6.3 bez zmian (D-100), od 1.6.4 „o” z logo (D-244) — sumy MD5 pilnuje ten plik, kształt i kontrast v164.test.js;
 *  - licencja: logo i znaki ion301 poza MIT (LICENSE, THIRD-PARTY.md, README EN+PL).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertDeepEqual, assertTrue } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const exists = (f) => fs.existsSync(path.join(ROOT, f));

// ---- WCAG 2.x: luminancja względna i kontrast ----
function lum(hex) {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const x = lum(a);
  const y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
// Kolor półprzezroczysty na tle (hover): rgba(r,g,b,a) nałożony na hex.
function blend(rgba, bg) {
  const m = rgba.match(/rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/);
  const a = Number(m[4]);
  const base = bg.replace('#', '');
  const out = [1, 2, 3].map((i, k) => Math.round(Number(m[i]) * a + parseInt(base.slice(k * 2, k * 2 + 2), 16) * (1 - a)));
  return '#' + out.map((v) => v.toString(16).padStart(2, '0')).join('');
}

// Tokeny z bloku CSS (deklaracje `--ion-…: wartość`).
function tokens(block) {
  const out = {};
  for (const m of block.matchAll(/(--ion-[a-z0-9-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim().toLowerCase();
  return out;
}

const SVG_FILES = ['assets/brand/ion301-logo.svg', 'assets/brand/ion301-logo-plate.svg'];
const BRAND_FILLS = ['#FFFFFF', '#3CB538', '#08351A'];

function parseSvg(f) {
  const dom = new JSDOM(read(f), { contentType: 'image/svg+xml' });
  return dom.window.document.documentElement;
}

module.exports = async function run() {
  suite('v1.4.2 — logo ion301 w paczce (zsanityzowane SVG)');
  for (const f of SVG_FILES) {
    assertTrue(exists(f), `${f} istnieje`);
    const src = read(f);
    assertTrue(Buffer.byteLength(src) < 8 * 1024, `${f}: lekki plik (< 8 KB, jest ${Buffer.byteLength(src)} B)`);
    const svg = parseSvg(f);
    assertEqual(svg.tagName, 'svg', `${f}: korzeń <svg>`);
    assertTrue(/^-?[\d.]+ -?[\d.]+ [\d.]+ [\d.]+$/.test(svg.getAttribute('viewBox') || ''), `${f}: viewBox`);
    const els = [...svg.querySelectorAll('*')];
    const allowedEls = f.endsWith('plate.svg') ? ['path', 'rect'] : ['path'];
    assertDeepEqual([...new Set(els.map((e) => e.tagName))].filter((t) => !allowedEls.includes(t)), [], `${f}: tylko ${allowedEls.join(' / ')} (bez script, style, foreignObject, image, use, a)`);
    const allowedAttrs = { svg: ['xmlns', 'viewBox', 'width', 'height', 'role', 'aria-label'], path: ['fill', 'd'], rect: ['x', 'y', 'width', 'height', 'rx', 'fill'] };
    const badAttrs = [svg, ...els].flatMap((e) => e.getAttributeNames().filter((a) => !allowedAttrs[e.tagName].includes(a)).map((a) => `${e.tagName}@${a}`));
    assertDeepEqual(badAttrs, [], `${f}: tylko atrybuty z białej listy (bez on*, href, style, class)`);
    assertTrue(!/<script|javascript:|on[a-z]+\s*=|xlink:|href|@import|url\(|<!ENTITY|<!DOCTYPE/i.test(src), `${f}: brak skryptów, odnośników, encji i zasobów zewnętrznych`);
    const urls = [...src.matchAll(/https?:\/\/[^\s"')]+/g)].map((m) => m[0]);
    assertDeepEqual(urls, ['http://www.w3.org/2000/svg'], `${f}: jedyny adres to przestrzeń nazw SVG (nic do pobrania)`);
    const fills = [...new Set(els.map((e) => (e.getAttribute('fill') || '').toUpperCase()))];
    assertTrue(fills.every((c) => BRAND_FILLS.includes(c)), `${f}: tylko barwy marki (${fills.join(', ')})`);
    assertEqual(svg.getAttribute('aria-label'), 'ion301', `${f}: aria-label „ion301”`);
  }
  const logoPaths = [...parseSvg(SVG_FILES[0]).querySelectorAll('path')].map((p) => [p.getAttribute('fill'), p.getAttribute('d')]);
  const platePaths = [...parseSvg(SVG_FILES[1]).querySelectorAll('path')].map((p) => [p.getAttribute('fill'), p.getAttribute('d')]);
  assertTrue(logoPaths.length === 8, 'logo: 8 ścieżek (litery „ion301”, kropka i łuk w kolorze #3CB538)');
  assertDeepEqual(platePaths, logoPaths, 'tabliczka: te same ścieżki i barwy co logo (kształt znaku bez zmian)');
  const plate = parseSvg(SVG_FILES[1]);
  const rect = plate.querySelector('rect');
  assertTrue(rect && rect.getAttribute('fill').toUpperCase() === '#08351A' && plate.firstElementChild === rect, 'tabliczka: tło #08351A (ciemny kolor marki) pod znakiem');
  assertTrue(/FILES=\([^)]*\bassets\b/.test(read('scripts/build-zip.sh')), 'build-zip.sh pakuje assets/ (logo trafia do paczki)');

  suite('v1.4.2 — raport: logo inline zgodne z plikiem');
  const rdom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only', url: 'chrome-extension://test/popup/report.html' });
  rdom.window.eval(read('shared/export/reportHtml.js'));
  const RH = rdom.window.IonSEO.ReportHtml;
  assertDeepEqual(RH.BRAND_LOGO.paths.map((p) => [...p]), platePaths, 'BRAND_LOGO w reportHtml.js = ścieżki z assets/brand/ion301-logo-plate.svg');
  assertEqual(RH.BRAND_LOGO.viewBox, plate.getAttribute('viewBox'), 'BRAND_LOGO.viewBox = viewBox tabliczki');
  const data = { meta: { version: '1.4.2', generatedLocal: '22.12.2026', url: 'https://przyklad.test/', title: 'T' }, labels: { heading: 'Raport SEO', url: 'Adres', pageTitle: 'Tytuł', generated: 'Wygenerowano', footer: 'Ion SEO', none: '—' }, sections: [] };
  const art = RH.render(rdom.window.document, data);
  const bsvg = art.firstElementChild;
  assertTrue(bsvg && bsvg.tagName.toLowerCase() === 'svg' && bsvg.getAttribute('aria-label') === 'ion301' && bsvg.getAttribute('role') === 'img', 'raport: pierwszy element to logo ion301 (svg role=img)');
  assertEqual(bsvg.querySelectorAll('path').length, 8, 'raport: 8 ścieżek logo');
  assertEqual(art.querySelector('h1').textContent, 'Raport SEO', 'raport: nagłówek bez zmian');
  const html = RH.standalone(data, rdom.window.document);
  assertTrue(/<svg[^>]*class="brand"/.test(html) && !/<script/i.test(html), 'plik .html: logo osadzone inline, bez skryptów');
  assertDeepEqual([...new Set([...html.matchAll(/https?:\/\/[a-z0-9.-]+/gi)].map((m) => m[0]))].filter((u) => u !== 'https://przyklad.test' && u !== 'http://www.w3.org'), [], 'plik .html: brak adresów poza analizowaną stroną (i ewentualnie przestrzenią nazw SVG)');
  assertTrue(/print-color-adjust:\s*exact/.test(RH.CSS), 'druk: tło tabliczki drukowane (print-color-adjust: exact)');

  suite('v1.4.2 — brak zdalnych zasobów, logo z plików paczki');
  const RUNTIME_DIRS = ['popup', 'options', 'shared', 'content', 'background'];
  const runtime = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
      const rel = path.join(d, e.name);
      if (e.isDirectory()) walk(rel);
      else if (/\.(js|html|css)$/.test(e.name)) runtime.push(rel);
    }
  };
  RUNTIME_DIRS.forEach(walk);
  const remoteRes = runtime.filter((f) => /(?:src|srcset)\s*=\s*["']https?:|url\(\s*["']?https?:|@import\s+(url\()?["']?https?:|<link[^>]+href=["']https?:|\.src\s*=\s*['"`]https?:/i.test(read(f)));
  assertDeepEqual(remoteRes, [], 'żaden plik panelu, ustawień, raportu ani nakładki nie wczytuje obrazu / stylu / skryptu z sieci');
  assertDeepEqual(runtime.filter((f) => /ion301-brand|ion301\.com\/[a-z-]*\.(svg|png|webp)/i.test(read(f))), [], 'brak odwołań do plików logo na ion301.com');
  const ldom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { runScripts: 'outside-only', url: 'chrome-extension://test/popup/popup.html', pretendToBeVisual: true });
  ldom.window.IonSEO = { t: (k, ...a) => ({ footerBuiltBy: `© ${a[0]} Ion SEO • Built by Michael Slawinski`, footerCoffee: 'Buy me a coffee ☕', footerWebsite: 'Website', footerLinkedIn: 'LinkedIn' })[k] || k };
  ldom.window.chrome = { runtime: { openOptionsPage() {}, getURL: (p) => `chrome-extension://test/${p}` }, tabs: { create() {} } };
  ldom.window.eval(read('shared/layout.js'));
  const L = ldom.window.IonLayout;
  for (const k of ['logo', 'plate']) {
    const p = L.BRAND[k];
    assertTrue(/^\.\.\/assets\/brand\/[a-z0-9-]+\.svg$/.test(p) && exists(p.replace('../', '')), `IonLayout.BRAND.${k}: ścieżka względna do pliku z paczki (${p})`);
  }
  L.init({ title: 'Ion SEO', settingsButton: true });
  const ldoc = ldom.window.document;
  const hlogo = ldoc.querySelector('.ion-header .ion-header-brand img.ion-brand-logo');
  assertTrue(hlogo && hlogo.getAttribute('src') === '../assets/brand/ion301-logo.svg' && hlogo.alt === 'ion301', 'nagłówek: logo ion301 (wariant na ciemne tło) z paczki, alt „ion301”');
  assertEqual(ldoc.querySelector('.ion-header h1').textContent, 'Ion SEO', 'nagłówek: h1 nadal „Ion SEO” (nazwa wtyczki, czytniki ekranu)');
  assertTrue(!!ldoc.querySelector('.ion-header > .ion-header-tools .ion-settings-btn') && ldoc.querySelector('.ion-header').children.length === 2, 'nagłówek: [logo + h1] i narzędzia (⚙) — układ bez zmian');
  const flogo = ldoc.querySelector('.ion-footer .ion-footer-brand img.ion-brand-plate');
  assertTrue(flogo && flogo.getAttribute('src') === '../assets/brand/ion301-logo-plate.svg' && !flogo.closest('a'), 'stopka: logo na tabliczce, sam obraz (bez nowego linku)');
  assertDeepEqual([...ldoc.querySelectorAll('.ion-footer-links:not(.ion-footer-report) a')].map((a) => a.textContent), ['Buy me a coffee ☕', 'Website', 'LinkedIn'], 'stopka: te same 3 linki (D-06)');
  const opt = new JSDOM(read('options/options.html')).window.document;
  const tpl = opt.querySelector('template');
  const card = (tpl ? tpl.content : opt).querySelector('#recommended-card');
  const olog = card && card.querySelector('img.ion-recommended-logo');
  assertTrue(olog && olog.getAttribute('src') === '../assets/brand/ion301-logo-plate.svg' && olog.getAttribute('alt') === 'ion301', 'Ustawienia → Polecane: logo ion301 z paczki');
  assertTrue(card && card.querySelector('#recommended-link').getAttribute('href').startsWith('https://ion301.com/?utm_source=ion-seo'), 'Ustawienia → Polecane: link bez zmian (D-94)');

  suite('v1.4.2 — kontrast WCAG AA tokenów marki (jasny i ciemny motyw)');
  const css = read('shared/layout.css');
  const lightBlock = css.match(/:root\s*\{([\s\S]*?)\n\}/)[1] + css.match(/:root \{ --ion-hover[^}]*\}/)[0];
  const light = tokens(lightBlock);
  const dark = { ...light, ...tokens(css.match(/html\[data-theme="dark"\]\s*\{([\s\S]*?)\}/)[1]) };
  const darkBtnText = css.match(/html\[data-theme="dark"\] \.ion-btn:not\(\.secondary\):not\(\.danger\) \{ color: (#[0-9a-f]{6}); \}/)[1];
  assertEqual(light['--ion-primary'], '#237b23', 'jasny: --ion-primary = zieleń marki ion301 (wariant tekstowy)');
  assertEqual(light['--ion-brand-dark'], '#08351a', 'nagłówek: --ion-brand-dark = #08351A (ion301.com)');
  assertTrue(/\.ion-header \{[^}]*background: var\(--ion-brand-dark\)/.test(css) && /html\[data-theme="dark"\] \.ion-header \{ background: var\(--ion-brand-dark\); \}/.test(css), 'nagłówek w kolorze marki w obu motywach (logo na ciemne tło)');
  const AA = 4.5;
  const pairs = [
    ['jasny: biały tekst przycisku na --ion-primary', '#ffffff', light['--ion-primary'], AA],
    ['jasny: biały na --ion-primary-dark (hover)', '#ffffff', light['--ion-primary-dark'], AA],
    ['jasny: --ion-primary (linki, przyciski drugorzędne) na tle', light['--ion-primary'], light['--ion-bg'], AA],
    ['jasny: --ion-primary na karcie', light['--ion-primary'], light['--ion-card-bg'], AA],
    ['jasny: --ion-primary na --ion-surface-2', light['--ion-primary'], light['--ion-surface-2'], AA],
    ['jasny: --ion-primary na hover (--ion-hover na karcie)', light['--ion-primary'], blend(light['--ion-hover'], light['--ion-card-bg']), AA],
    ['jasny: chip (--ion-primary-dark na --ion-brand-light)', light['--ion-primary-dark'], light['--ion-brand-light'], AA],
    ['jasny: tekst na tle', light['--ion-text'], light['--ion-bg'], AA],
    ['jasny: tekst wyciszony na karcie', light['--ion-text-muted'], light['--ion-card-bg'], AA],
    ['nagłówek: biały tekst i ikony na --ion-brand-dark', '#ffffff', light['--ion-brand-dark'], AA],
    ['jasny: fokus (--ion-primary) na tle ≥ 3:1 (WCAG 1.4.11)', light['--ion-primary'], light['--ion-bg'], 3],
    ['ciemny: --ion-primary na tle', dark['--ion-primary'], dark['--ion-bg'], AA],
    ['ciemny: --ion-primary na karcie', dark['--ion-primary'], dark['--ion-card-bg'], AA],
    ['ciemny: --ion-primary na --ion-surface-2', dark['--ion-primary'], dark['--ion-surface-2'], AA],
    ['ciemny: --ion-primary na hover', dark['--ion-primary'], blend(dark['--ion-hover'], dark['--ion-card-bg']), AA],
    ['ciemny: ciemny tekst przycisku na --ion-primary', darkBtnText, dark['--ion-primary'], AA],
    ['ciemny: ciemny tekst przycisku na --ion-primary-dark (hover)', darkBtnText, dark['--ion-primary-dark'], AA],
    ['ciemny: tekst na tle', dark['--ion-text'], dark['--ion-bg'], AA],
    ['ciemny: tekst wyciszony na karcie', dark['--ion-text-muted'], dark['--ion-card-bg'], AA],
  ];
  const popupCss = read('popup/popup.css');
  const darkChip = popupCss.match(/html\[data-theme="dark"\] \.ion-chip \{ background: var\(--ion-brand-light\); color: (#[0-9a-f]{6}); \}/);
  assertTrue(!!darkChip, 'ciemny: chip na --ion-brand-light z jasnym tekstem');
  if (darkChip) pairs.push(['ciemny: chip', darkChip[1], dark['--ion-brand-light'], AA]);
  // Nakładka na stronie, raport i jego pasek (kolory zaszyte w plikach).
  const hl = read('content/highlighter.js');
  const overlay = hl.match(/default: '(#[0-9a-f]{6})'/)[1];
  pairs.push(['nakładka: biała etykieta na kolorze marki', '#ffffff', overlay, AA]);
  pairs.push(['picker: biała etykieta na kolorze marki', '#ffffff', read('content/contentStyles.css').match(/#ion-seo-highlight-label \{[^}]*background: (#[0-9a-f]{6})/)[1], AA]);
  const pri = read('shared/export/reportHtml.js').match(/--pri:(#[0-9a-f]{6})/)[1];
  pairs.push(['raport: --pri (nagłówek, wynik) na białym', pri, '#ffffff', AA]);
  const bar = read('popup/reportPage.js');
  pairs.push(['raport: przycisk „Drukuj” (biały na zieleni)', '#ffffff', bar.match(/button \{[^}]*background: (#[0-9a-f]{6})/)[1], AA]);
  pairs.push(['raport: przycisk drugorzędny na pasku', bar.match(/button \+ button \{ background: #fff; color: (#[0-9a-f]{6})/)[1], bar.match(/\.ion-report-bar \{[^}]*background: (#[0-9a-f]{6})/)[1], AA]);
  for (const [label, fg, bg, min] of pairs) {
    const c = contrast(fg, bg);
    assertTrue(c >= min, `${label}: ${c.toFixed(2)}:1 ≥ ${min}:1 (${fg} / ${bg})`);
  }
  assertTrue(/@media \(forced-colors: active\) \{ \.ion-brand-logo \{ forced-color-adjust: none; background: #08351a;/.test(css), 'forced-colors: białe logo ma własne tło marki (nie znika na systemowym tle nagłówka)');
  assertTrue(contrast('#3cb538', '#ffffff') < AA && !/color:\s*var\(--ion-brand-accent\)/.test(css + popupCss), 'akcent #3CB538 (2,6:1 na białym) nigdy jako kolor tekstu — tylko dekoracja');

  suite('v1.4.2 — kolory stanów bez zmian, bez resztek indygo, ikona bez zmian');
  assertTrue(/--ion-danger: #c0392b;/.test(css) && /--ion-warning-bg: #fff7e6;/.test(css) && /--ion-warning-border: #f0c36d;/.test(css), 'layout.css: błąd / ostrzeżenie bez zmian');
  assertTrue(/\.ion-badge\.ok \{ background: #e6f2ef; color: #0a4d40;/.test(popupCss) && /\.ion-badge\.warn \{ background: var\(--ion-warning-bg\); color: #8a5300; \}/.test(popupCss) && /\.ion-badge\.err \{ background: #fdecea; color: #a93226; \}/.test(popupCss), 'popup.css: odznaki OK / ostrzeżenie / błąd bez zmian');
  assertTrue(/html\[data-theme="dark"\] \.ion-badge\.ok \{ background: #1f3a33; color: #8fd9c2; \}/.test(popupCss) && /\.ion-banner\.ok \{\s*background: #eaf7f0;/.test(css), 'ciemny OK i baner OK bez zmian');
  assertTrue(/--ok:#1e8449; --warn:#b9770e; --err:#c0392b; --na:#7f8c8d;/.test(read('shared/export/reportHtml.js')), 'raport: --ok / --warn / --err / --na bez zmian');
  assertTrue(/error: '#c0392b', warning: '#d35400', info: '#1f618d'/.test(hl) && /ssr: '#1e8449', 'ssr-modified': '#d35400', 'ssr-streamed': '#7d9b16', 'js-data-only': '#b7950b', 'csr-added': '#1f618d'/.test(hl) && /h4: '#1e8449'/.test(hl), 'nakładka: kolory problemów, klas SSR i nagłówków bez zmian');
  assertTrue(contrast(overlay, '#1e8449') > 1.5, `nakładka: kolor marki ${overlay} odróżnialny od zieleni SSR / H4 #1e8449 (jasność ${contrast(overlay, '#1e8449').toFixed(2)}:1)`);
  const INDIGO = /#4338ca|#3730a3|#312e81|#a5b4fc|#818cf8|#eef0fe|#26244f|#c7d2fe|rgba\(\s*67,\s*56,\s*202|rgba\(\s*165,\s*180,\s*252/i;
  const runtimeAll = [...runtime, 'popup/report.html', 'scripts/make-cws-assets.js'];
  assertDeepEqual(runtimeAll.filter((f) => INDIGO.test(read(f))), [], 'brak resztek indygo D-100 w panelu, nakładce, raporcie i kafelkach CWS');
  const ICON_MD5 = { 'icons/icon16.png': '5fdee35d60ebbdd038d8f89463db2643', 'icons/icon32.png': 'd2b9713c9ad9abe1b2bce123800ca0c0', 'icons/icon48.png': '39d989ee67249d2ddb08f316335b362a', 'icons/icon128.png': '569d9688c963de9362724c1113deb00a' };
  const md5 = (f) => crypto.createHash('md5').update(fs.readFileSync(path.join(ROOT, f))).digest('hex');
  assertDeepEqual(Object.keys(ICON_MD5).filter((f) => md5(f) !== ICON_MD5[f]), [], 'ikona na pasku Chrome = „o” z logo ion301 na kołowej tarczy (D-244, od 1.6.4; w 1.4.2–1.6.3 koło indygo/fiolet z D-100); szczegóły i kontrast: v164.test.js');

  suite('v1.4.2 — licencja: logo i znaki ion301 poza MIT');
  const lic = read('LICENSE');
  assertTrue(/^MIT License/.test(lic) && /does NOT\s+apply to the ion301 name and logo/.test(lic) && /assets\/brand\//.test(lic) && /NIE obejmuje\s+nazwy i logo ion301/.test(lic), 'LICENSE: MIT dla kodu + uwaga EN/PL, że logo i znaki ion301 nie są na MIT');
  const tp = read('THIRD-PARTY.md');
  assertTrue(/nie są objęte licencją MIT/.test(tp) && /not covered by the MIT License/.test(tp) && /SHA-256/.test(tp), 'THIRD-PARTY.md: logo ion301 poza MIT, źródło i skrót pliku');
  const readme = read('README.md');
  assertTrue(/the MIT License covers the code only/.test(readme) && /licencja MIT obejmuje wyłącznie kod/.test(readme), 'README EN + PL: MIT tylko dla kodu, logo ion301 zastrzeżone');
  assertTrue(/<img src="assets\/brand\/ion301-logo-plate\.svg" alt="ion301"/.test(readme), 'README: logo z repozytorium (plik lokalny, nie hotlink)');
  const pkg = JSON.parse(read('package.json'));
  const man = JSON.parse(read('manifest.json'));
  assertTrue(/^1\.(7|8|9|\d\d)\.\d+$/.test(man.version) && pkg.version === man.version, 'wersja 1.7+ w manifest.json i package.json (branding z v1.4.2; ikona od 1.6.4 — D-244)');
};
