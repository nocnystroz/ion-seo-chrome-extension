/*
 * manifest.json: uprawnienia dokładnie jak w 03-PLAN §4, brak stałych hostów
 * i statycznych content scriptów, CSP, wersja = package.json, istnienie
 * wszystkich plików, do których odwołują się manifest i strony HTML,
 * równość dwóch kopii CONTENT_FILES.
 */
const fs = require('fs');
const path = require('path');
const { suite, assertEqual, assertDeepEqual, assertTrue, CONTENT_FILES } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(ROOT, p));

function extractArray(src, marker) {
  const i = src.indexOf(marker);
  if (i < 0) return null;
  const start = src.indexOf('[', i);
  const end = src.indexOf(']', start);
  return [...src.slice(start, end).matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

const popupHtmlHas = (x) => read('popup/popup.html').includes(x);

module.exports = async function run() {
  const m = JSON.parse(read('manifest.json'));
  const pkg = JSON.parse(read('package.json'));

  suite('manifest.json — uprawnienia i bezpieczeństwo');
  assertEqual(m.manifest_version, 3, 'Manifest V3');
  assertDeepEqual(
    [...m.permissions].sort(),
    ['activeTab', 'contextMenus', 'downloads', 'scripting', 'sidePanel', 'storage'],
    'permissions = dokładnie storage, activeTab, scripting, downloads, sidePanel, contextMenus'
  );
  assertDeepEqual(m.optional_host_permissions, ['http://*/*', 'https://*/*'], 'optional_host_permissions = http(s) (zgoda per domena)');
  assertTrue(!('host_permissions' in m), 'brak stałych host_permissions');
  assertTrue(!('content_scripts' in m), 'brak statycznych content_scripts');
  assertTrue(!m.permissions.includes('debugger'), 'brak debugger w permissions');
  assertTrue(!m.permissions.includes('webRequest'), 'brak webRequest w permissions');
  assertTrue(!m.permissions.includes('tabs') && !m.permissions.includes('<all_urls>'), 'brak tabs / <all_urls>');
  // v0.6.0 (S11, D-02/D-78): webRequest WYŁĄCZNIE jako opcjonalne (tryb ADV w
  // Ustawieniach); debugger nie jest nawet opcjonalny (D-03, O-1).
  // v1.1.0: + cookies, browsingData, declarativeNetRequestWithHostAccess — WYŁĄCZNIE opcjonalne (D-107).
  assertDeepEqual(m.optional_permissions, ['webRequest', 'cookies', 'browsingData', 'declarativeNetRequestWithHostAccess'], 'optional_permissions = dokładnie webRequest, cookies, browsingData, declarativeNetRequestWithHostAccess (opt-in)');
  assertTrue(['cookies', 'browsingData', 'declarativeNetRequestWithHostAccess', 'declarativeNetRequest', 'declarativeNetRequestFeedback'].every((p) => !m.permissions.includes(p)), 'cookies, browsingData, declarativeNetRequest* NIE są w permissions (tylko opcjonalne)');
  assertTrue(!m.optional_permissions.includes('debugger') && !m.permissions.includes('debugger'), 'debugger nie jest nawet opcjonalny (D-03)');
  assertTrue(!m.permissions.includes('webRequestBlocking') && !m.optional_permissions.includes('webRequestBlocking') && !m.permissions.some((p) => /declarativeNetRequest|webNavigation|cookies|browsingData|tabs/.test(p)) && !m.optional_permissions.some((p) => /^declarativeNetRequest(Feedback)?$|webNavigation|tabs/.test(p)), 'brak webRequestBlocking, webNavigation, tabs; declarativeNetRequest tylko w wariancie WithHostAccess i tylko opcjonalnie');
  assertTrue(!('externally_connectable' in m) && !('web_accessible_resources' in m), 'brak externally_connectable i web_accessible_resources');
  // v1.0.1 (PG-05): dwa skróty klawiszowe; `commands` nie wymaga uprawnień ani nie dodaje ostrzeżeń.
  assertDeepEqual(Object.keys(m.commands || {}).sort(), ['_execute_action', 'pick-element'], 'commands: dokładnie _execute_action i pick-element');
  assertDeepEqual([m.commands._execute_action.suggested_key.default, m.commands['pick-element'].suggested_key.default], ['Alt+Shift+S', 'Alt+Shift+E'], 'commands: sugerowane Alt+Shift+S / Alt+Shift+E');
  assertTrue(Object.values(m.commands).every((c) => /^__MSG_\w+__$/.test(c.description)), 'commands: opisy z _locales');
  assertTrue(!m.permissions.includes('commands'), 'commands bez wpisu w permissions');
  assertEqual(m.content_security_policy && m.content_security_policy.extension_pages, "script-src 'self'; object-src 'self'; form-action 'none'", "CSP: script-src 'self'; object-src 'self'; form-action 'none' (F-10, v1.7.2; base-uri 'none' wycofane — D-268)");
  assertEqual(m.minimum_chrome_version, '116', 'minimum_chrome_version 116 (sidePanel.open)');

  suite('manifest.json — pliki i wersja');
  assertEqual(m.version, pkg.version, `wersja manifest.json = package.json (${m.version})`);
  assertEqual(m.version, '1.12.0', 'wersja 1.12.0 (bez nowych wymaganych uprawnień ani hostów)');
  assertEqual(m.default_locale, 'en', 'default_locale = en (domyślny język poza polskim Chrome)');
  assertEqual(m.name, '__MSG_extName__', 'name z _locales');
  assertEqual(m.description, '__MSG_extDescription__', 'description z _locales');
  assertEqual(m.action.default_title, '__MSG_extActionTitle__', 'action.default_title z _locales');
  for (const lang of ['pl', 'en']) {
    const msgs = JSON.parse(read(`_locales/${lang}/messages.json`));
    const refs = [...JSON.stringify(m).matchAll(/__MSG_([A-Za-z0-9_@]+)__/g)].map((x) => x[1]);
    assertTrue(refs.every((k) => msgs[k] && msgs[k].message), `_locales/${lang}: każde __MSG_ manifestu ma tłumaczenie`);
  }
  assertDeepEqual(Object.keys(pkg.devDependencies || {}), ['jsdom'], 'package.json: tylko jsdom w devDependencies');
  assertTrue(!pkg.dependencies, 'package.json: brak zależności runtime');
  for (const size of ['16', '32', '48', '128']) assertTrue(exists(m.icons[size]), `ikona ${size}px istnieje`);
  assertTrue(exists(m.side_panel.default_path), 'side_panel.default_path istnieje');
  assertTrue(exists(m.options_page), 'options_page istnieje');
  assertTrue(exists(m.background.service_worker), 'service worker istnieje');
  assertTrue(!m.background.type, 'service worker klasyczny (importScripts), bez type:module');

  suite('Spójność plików ładowanych przez strony i SW');
  const bg = read('background/background.js');
  const imports = [...bg.match(/importScripts\(([^)]*)\)/)[1].matchAll(/'([^']+)'/g)].map((x) => path.join('background', x[1]));
  assertTrue(imports.every((p) => exists(p)), 'wszystkie importScripts SW istnieją');
  for (const html of ['popup/popup.html', 'options/options.html', 'popup/report.html']) {
    const src = read(html);
    const refs = [...src.matchAll(/(?:src|href)="(\.\.\/[^"]+|[a-z][^":]*\.(?:js|css))"/g)].map((x) => path.join(path.dirname(html), x[1]));
    const missing = refs.filter((p) => !exists(p));
    assertDeepEqual(missing, [], `${html}: wszystkie lokalne <script>/<link> istnieją`);
    assertTrue(!/<script>(?!\s*<\/script>)|\son[a-z]+="/i.test(src), `${html}: brak skryptów inline i atrybutów on* (CSP)`);
    assertTrue(!/https?:\/\/[^"]+\.(js|css)"/.test(src), `${html}: brak zdalnych skryptów/stylów`);
  }

  suite('lib/ — zwendorowane biblioteki z licencjami (03-PLAN §1)');
  assertDeepEqual(
    fs.readdirSync(path.join(ROOT, 'lib')).sort(),
    ['READABILITY-LICENSE', 'TURNDOWN-LICENSE', 'TURNDOWN-PLUGIN-GFM-LICENSE', 'WEB-VITALS-LICENSE', 'XLSX-LICENSE', 'readability.min.js', 'turndown-plugin-gfm.min.js', 'turndown.min.js', 'web-vitals.attribution.iife.js', 'xlsx.full.min.js'],
    'lib/: SheetJS, Readability, Turndown + GFM, web-vitals (v0.4.0) — każda biblioteka z plikiem licencji'
  );
  assertTrue(/^\/\*! web-vitals 6\.2\.3 \(build attribution, IIFE\) \| Apache-2\.0/.test(read('lib/web-vitals.attribution.iife.js')) && /Apache License\s+Version 2\.0/.test(read('lib/WEB-VITALS-LICENSE')), 'baner web-vitals: nazwa, wersja, licencja + pełny tekst Apache-2.0');
  assertTrue(!/\bfetch\(|XMLHttpRequest|sendBeacon|new Image\(/.test(read('lib/web-vitals.attribution.iife.js')), 'web-vitals: bez żądań sieciowych (tylko Performance API)');
  assertTrue(!popupHtmlHas('web-vitals'), 'web-vitals nie jest ładowane w panelu (tylko na żądanie do karty)');
  assertTrue(/^\/\*! SheetJS Community Edition 0\.20\.3 \| Apache-2\.0/.test(read('lib/xlsx.full.min.js')), 'baner SheetJS: nazwa, wersja, licencja');
  assertTrue(/^\/\*! @mozilla\/readability 0\.6\.0 \| Apache-2\.0/.test(read('lib/readability.min.js')), 'baner Readability: nazwa, wersja, licencja');
  assertTrue(/^\/\*! turndown 7\.2\.5 \| MIT License/.test(read('lib/turndown.min.js')) && /^\/\*! turndown-plugin-gfm 1\.0\.2 \| MIT License/.test(read('lib/turndown-plugin-gfm.min.js')), 'banery Turndown i GFM: nazwa, wersja, licencja');
  assertTrue(/Apache License\s+Version 2\.0/.test(read('lib/XLSX-LICENSE')) && /Apache License\s+Version 2\.0/.test(read('lib/READABILITY-LICENSE')), 'pełne teksty licencji Apache-2.0');
  assertTrue(/^MIT License/.test(read('lib/TURNDOWN-LICENSE')) && /^MIT License/.test(read('lib/TURNDOWN-PLUGIN-GFM-LICENSE')), 'teksty licencji MIT');
  assertTrue(['readability.min.js', 'turndown.min.js', 'turndown-plugin-gfm.min.js'].every((f) => !/\bfetch\(|XMLHttpRequest|sendBeacon/.test(read('lib/' + f))), 'Readability/Turndown bez żądań sieciowych');
  const popupHtml = read('popup/popup.html');
  assertTrue(['xlsx.full.min.js', 'readability.min.js', 'turndown.min.js', 'turndown-plugin-gfm.min.js'].every((f) => popupHtml.includes(`<script src="../lib/${f}"></script>`)), 'biblioteki ładowane lokalnie w panelu (bez CDN)');
  const imageUsers = [];
  const walkImg = (dir) => {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = path.join(dir, e.name);
      if (e.isDirectory()) walkImg(rel);
      else if (/\.js$/.test(e.name) && /new Image\(/.test(read(rel))) imageUsers.push(rel);
    }
  };
  for (const d of ['background', 'content', 'shared', 'popup', 'options']) walkImg(d);
  assertDeepEqual(imageUsers, [path.join('popup', 'modules', 'schema.js')], 'new Image() tylko w schema.js (og:image po kliknięciu, D-23)');

  suite('Tryb zaawansowany: webRequest tylko w background/advanced.js i background/harCapture.js (v0.6.0, v1.2.0)');
  const wrUsers = [];
  const walkWr = (dir) => {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = path.join(dir, e.name);
      if (e.isDirectory()) walkWr(rel);
      else if (/\.js$/.test(e.name) && /chrome\.webRequest/.test(read(rel))) wrUsers.push(rel);
    }
  };
  for (const d of ['background', 'content', 'shared', 'popup', 'options']) walkWr(d);
  assertDeepEqual(wrUsers.sort(), [path.join('background', 'advanced.js'), path.join('background', 'harCapture.js')], 'chrome.webRequest używane wyłącznie w background/advanced.js i background/harCapture.js');
  // v1.2.0 (D-127): nagłówki HAR / cache — requestHeaders tylko w onSendHeaders, bez blocking/extraHeaders/requestBody,
  // bramka „uzbrojona karta + zakres zgody”, wartości wrażliwe redagowane przy zapisie, tylko storage.session.
  const harc = read('background/harCapture.js');
  const harcCode = harc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assertTrue(!/'blocking'|"blocking"|extraHeaders|requestBody/.test(harcCode) && (harcCode.match(/'requestHeaders'/g) || []).length === 1 && /\['onSendHeaders', \['requestHeaders'\]\]/.test(harcCode), 'harCapture.js: requestHeaders wyłącznie w onSendHeaders; bez blocking, extraHeaders, requestBody');
  assertTrue(/const cap = armed\.get\(d\.tabId\);/.test(harcCode) && /if \(!settingsOn \|\| !RC\(\)\.inScope\(d\.url, granted\)\) return null;/.test(harcCode), 'harCapture.js: bramka — tylko uzbrojona karta, tryb zaawansowany i zakres zgody domenowej');
  assertTrue(/value: sensitive\(h\.name, value\) \? '\[redacted\]'/.test(harcCode) && /IonSEO\.NetRecords\.isSensitiveHeader\(name, value\)/.test(harcCode) && !/storage\.local|'local'/.test(harcCode) && /'session'\)/.test(harcCode), 'harCapture.js: wartości nagłówków wrażliwych redagowane przy zapisie; tylko storage.session');
  assertTrue(!/permissions\.request\(/.test(harcCode), 'harCapture.js: nigdy nie prosi o uprawnienia');
  const adv = read('background/advanced.js');
  const advCode = adv.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assertTrue(!/'blocking'|"blocking"|extraHeaders|requestBody|requestHeaders/.test(adv.replace(/\/\*[\s\S]*?\*\//g, '')), 'advanced.js: bez blocking, extraHeaders, requestBody i nagłówków żądań (tylko obserwacja odpowiedzi)');
  assertTrue(/if \(!enabled \|\| !RC\(\)\.inScope\(details\.url, granted\)\)/.test(adv), 'advanced.js: każde zdarzenie przechodzi przez bramkę ADV + zakres zgody domenowej');
  assertTrue(!/storage\.local|'local'/.test(advCode) && /'session'\)/.test(advCode), 'advanced.js: hopy tylko w storage.session (nigdy local)');
  const opt = read('options/options.js');
  // v1.8.0 (D-272): logika włączania wspólna z kartą „Włącz pełne możliwości” w panelu — shared/advMode.js.
  const advMode = read('shared/advMode.js');
  assertTrue(/IonSEO\.AdvMode\.enable\(/.test(opt) && /IonSEO\.AdvMode\.disable\(\)/.test(opt) && /chrome\.permissions\.request\(req,/.test(advMode) && /permissions: \['webRequest'\]/.test(advMode) && /chrome\.permissions\.remove\(\{ permissions: \['webRequest'\] \}/.test(advMode), 'Ustawienia: request webRequest w geście (AdvMode.enable), remove przy wyłączeniu');
  assertTrue(!/permissions\.request\(\{\s*permissions/.test(read('background/advanced.js') + read('background/background.js')), 'SW nigdy nie prosi o webRequest (tylko Ustawienia w geście)');

  suite('CONTENT_FILES: background.js = popup/modules/core.js = tests/helpers.js');
  const fromBg = extractArray(bg, 'const CONTENT_FILES');
  const fromCore = extractArray(read('popup/modules/core.js'), 'CONTENT_FILES:');
  assertDeepEqual(fromBg, fromCore, 'kopie CONTENT_FILES są identyczne');
  assertDeepEqual(CONTENT_FILES, fromBg, 'helpers.js używa tej samej listy');
  assertTrue(fromBg.every((p) => exists(p)), 'wszystkie pliki CONTENT_FILES istnieją');
  assertEqual(fromBg[fromBg.length - 1], 'content/content.js', 'content.js (router) ładowany jako ostatni');

  suite('Zero zewnętrznych żądań w kodzie wtyczki');
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = path.join(dir, e.name);
      if (e.isDirectory()) walk(rel);
      else if (/\.(js|html)$/.test(e.name)) files.push(rel);
    }
  };
  for (const d of ['background', 'content', 'shared', 'popup', 'options']) walk(d);
  // v0.3.0: content/main/netHook.js OWIJA XHR/WebSocket/EventSource strony
  // (F-NET-01) — sam nie wysyła żądań: bez adresów w kodzie, bez sendBeacon,
  // a gniazda tworzy tylko z argumentami wywołania strony.
  const NET_HOOK = path.join('content', 'main', 'netHook.js');
  const offenders = files.filter((f) => f !== NET_HOOK && /XMLHttpRequest|new WebSocket|sendBeacon|EventSource\(/.test(read(f)));
  assertDeepEqual(offenders, [], 'brak XHR/WebSocket/sendBeacon/EventSource (poza hookiem strony)');
  const hookSrc = read(NET_HOOK);
  assertTrue(!/sendBeacon|https?:\/\/|\bfetch\(|new XMLHttpRequest/.test(hookSrc) && /new Orig\(url, second\) : new Orig\(url\)/.test(hookSrc) && /origFetch\.apply\(this, arguments\)/.test(hookSrc), 'netHook.js: tylko wrappery (oryginał wołany z argumentami strony), bez własnych żądań i adresów');
  for (const f of [NET_HOOK, path.join('content', 'main', 'domHook.js')]) assertTrue(!/\bchrome\.|IonSEO/.test(read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')), `${f}: bez chrome.* i IonSEO (świat MAIN)`);
  // v0.1.3: fetch wyłącznie w dwóch plikach — content/rawFetch.js (tylko
  // origin strony) i popup/modules/fetcher.js (inne domeny tylko po zgodzie).
  const fetchers = files.filter((f) => /\bfetch\(/.test(read(f)));
  assertDeepEqual(fetchers, [path.join('content', 'rawFetch.js'), path.join('shared', 'seo', 'techDb.js'), path.join('popup', 'modules', 'fetcher.js')], 'fetch() tylko w content/rawFetch.js, popup/modules/fetcher.js i shared/seo/techDb.js (v1.9.0: baza technologii na kliknięcie)');
  const rawFetchSrc = read('content/rawFetch.js');
  assertTrue(/u\.origin !== location\.origin\) return \{ ok: false, error: 'cross-origin'/.test(rawFetchSrc), 'rawFetch.js odrzuca adresy spoza originu strony');
  const fetcherSrc = read('popup/modules/fetcher.js');
  const iContains = fetcherSrc.indexOf('Permissions.contains([pattern])');
  const iFetch = fetcherSrc.indexOf('IonSEO.HttpRead.fetchResource(doFetch');
  assertTrue(iContains > 0 && iFetch > iContains && /if \(!\(await Permissions\.contains\(\[pattern\]\)\)\) return \{ ok: false, error: 'needs-permission'/.test(fetcherSrc), 'fetcher.js: fetch do innej domeny dopiero po Permissions.contains');
  assertTrue(!/credentials: 'include'/.test(fetcherSrc), 'fetcher.js: bez cookies (credentials:omit)');
  // v0.2.0: Web Worker diffu — jedyny new Worker( w render.js, plik w paczce
  // (shared/), sam worker bez żądań sieciowych i bez importów spoza wtyczki.
  const workerUsers = files.filter((f) => /new Worker\(/.test(read(f)));
  assertDeepEqual(workerUsers, [path.join('popup', 'modules', 'render.js'), path.join('popup', 'modules', 'tech.js')], 'new Worker() tylko w render.js i tech.js (pliki z paczki)');
  const workerSrc = read('shared/workers/diffWorker.js');
  assertTrue(/new Worker\('\.\.\/shared\/workers\/diffWorker\.js'\)/.test(read('popup/modules/render.js')) && exists('shared/workers/diffWorker.js'), 'worker ładowany z pliku wtyczki (CSP script-src self)');
  assertTrue(!/\bfetch\(|importScripts\(\s*['"]https?:/.test(workerSrc) && /importScripts\('\.\.\/seo\/wordDiff\.js'\)/.test(workerSrc), 'diffWorker.js: tylko lokalny importScripts, bez sieci');
  // Sandbox „bez JS”: iframe bez allow-scripts (F-SSR-06).
  const renderSrc = read('popup/modules/render.js');
  assertTrue(/setAttribute\('sandbox', ''\)/.test(renderSrc) && !/['"]allow-(scripts|same-origin|forms|popups)/.test(renderSrc), 'sandbox iframe: sandbox="" bez allow-scripts / allow-same-origin');
  const urls = new Set();
  for (const f of files) for (const u of read(f).matchAll(/https?:\/\/[a-z0-9.-]+/gi)) urls.add(u[0].toLowerCase());
  // v0.4.0: pagespeed.web.dev = wyjątek na kliknięcie (01 §7.2, F-CWV-04) — zwykły
  // <a target=_blank>, adres strony trafia tam tylko po kliknięciu linku.
  // v0.5.0: search.google.com (Rich Results Test) i developers.google.com
  // (dokumentacja typów) — też tylko linki <a target=_blank> (01 §7.2, F-SCH-02).
  // v1.2.0: eur-lex.europa.eu — odwołania prawne modułu Prywatność (link <a target=_blank> w liście odwołań).
  // v1.4.1 (D-157): dokumentacja dostawców botów (shared/seo/bots.js, pole doc) — tylko linki <a target=_blank>.
  const BOT_DOCS = ['https://developers.openai.com', 'https://support.claude.com', 'https://docs.perplexity.ai', 'https://support.apple.com', 'https://developer.amazon.com', 'https://developers.facebook.com', 'https://docs.mistral.ai', 'https://www.bing.com', 'https://duckduckgo.com', 'https://commoncrawl.org'];
  // v1.6.0 (D-204): dokumentacja reguł w raporcie dla developera (shared/seo/ruleDocs.js) — tylko dane, linki <a target=_blank>.
  const RULE_DOCS = ['https://web.dev', 'https://developer.chrome.com', 'https://developer.mozilla.org', 'https://ogp.me'];
  const allowed = [...BOT_DOCS, ...RULE_DOCS, 'https://buymeacoffee.com', 'https://ion301.com', 'https://linkedin.com', 'https://www.w3.org', 'http://www.w3.org', 'https://schema.org', 'https://pagespeed.web.dev', 'https://cruxvis.withgoogle.com', 'http://www.google.com', 'http://www.bing.com', 'https://openai.com', 'https://search.google.com', 'https://developers.google.com', 'https://eur-lex.europa.eu', 'https://raw.githubusercontent.com', 'https://github.com', 'https://chromewebstore.google.com'];
  const unknown = [...urls].filter((u) => !allowed.includes(u) && !/example\.com|^https?:\/\/(www\.)?\$|host/.test(u));
  assertDeepEqual(unknown, [], 'jedyne adresy zewnętrzne to linki stopki i wyjątki na kliknięcie (bez telemetrii)');
  assertDeepEqual(files.filter((f) => /raw\.githubusercontent\.com/.test(read(f))).filter((f) => f !== path.join('shared', 'strings.js') && !f.startsWith(path.join('shared', 'i18n'))), [path.join('shared', 'seo', 'techDb.js')], 'v1.9.0: pobranie z GitHuba tylko w techDb.js (przypięty commit, na kliknięcie)');
  const googleUsers = files.filter((f) => /search\.google\.com|developers\.google\.com/.test(read(f))).sort();
  assertDeepEqual(googleUsers, [path.join('popup', 'modules', 'richResults.js'), path.join('shared', 'seo', 'aeo.js'), path.join('shared', 'seo', 'bots.js'), path.join('shared', 'seo', 'richResults.js'), path.join('shared', 'seo', 'ruleDocs.js')], 'adresy Google (Rich Results Test, dokumentacja; v1.4.1: crawlery w bots.js; v1.6.0: kontrolki AI w aeo.js, dokumentacja reguł w ruleDocs.js) tylko w walidacji, liście botów i danych dokumentacji');
  // v1.6.0: ruleDocs.js i aeo.js — adresy wyłącznie jako stałe (bez fetch / XHR).
  for (const f of ['shared/seo/ruleDocs.js', 'shared/seo/aeo.js']) {
    const src = read(f).replace(/\/\*[\s\S]*?\*\//g, '');
    const lines = src.split('\n').filter((l) => /https?:\/\//.test(l));
    assertTrue(lines.length > 0 && lines.every((l) => /^\s*const [A-Z0-9_]+ = 'https:\/\/[^']+';$/.test(l)) && !/\bfetch\(|XMLHttpRequest|sendBeacon/.test(src), `${f}: adresy tylko jako stałe dokumentacji, bez żądań`);
  }
  // v1.4.1: adresy w bots.js wyłącznie jako dokumentacja (stałe / pole doc), w UI link w nowej karcie, noreferrer.
  const botsSrc = read('shared/seo/bots.js').replace(/\/\*[\s\S]*?\*\//g, '');
  const botUrlLines = botsSrc.split('\n').filter((l) => /https?:\/\//.test(l));
  assertTrue(botUrlLines.length > 0 && botUrlLines.every((l) => /^\s*const [A-Z_]+ = 'https:\/\/[^']+';$/.test(l) || /doc: 'https:\/\/[^']+'/.test(l)), 'bots.js: adresy tylko jako dokumentacja (stałe / doc), bez fetch');
  assertTrue(!/\bfetch\(|XMLHttpRequest/.test(botsSrc) && /a\.href = bot\.doc;\s*a\.target = '_blank';\s*a\.rel = 'noopener noreferrer';/.test(read('popup/modules/indexing.js')), 'dokumentacja botów: link w nowej karcie, noreferrer (bez żądań z wtyczki)');
  const rr = read('popup/modules/richResults.js');
  assertTrue(/P\.setToolLink\(els\.schemaRrt, RRT_URL, a\.scan\.url\)/.test(rr) && /a\.target = '_blank';\s*a\.rel = 'noopener noreferrer';/.test(rr), 'Rich Results Test i dokumentacja: linki w nowej karcie, noreferrer (bez żądań z wtyczki)');
  const scriptLoaders = files.filter((f) => /createElement\('script'\)/.test(read(f)));
  assertDeepEqual(scriptLoaders, [path.join('popup', 'modules', 'richResults.js')], "createElement('script') tylko w richResults.js");
  assertTrue(/const VOCAB_SRC = '\.\.\/shared\/seo\/schemaorgVocab\.js';/.test(rr) && /s\.src = VOCAB_SRC;/.test(rr) && exists('shared/seo/schemaorgVocab.js'), 'jedyny dynamiczny skrypt = słownik schema.org z paczki (leniwie, CSP self)');
  assertTrue(!/https?:\/\//.test(read('shared/seo/schemaorgVocab.js').replace(/\/\*[\s\S]*?\*\//, '')), 'słownik schema.org: same dane, bez adresów');
  assertDeepEqual(files.filter((f) => /eur-lex\.europa\.eu/.test(read(f))), [path.join('shared', 'seo', 'privacy.js')], 'adresy EUR-Lex tylko w odwołaniach modułu Prywatność');
  assertTrue(/a\.target = '_blank';\s*a\.rel = 'noopener noreferrer';/.test(read('popup/modules/privacy.js')), 'odwołania prawne: link w nowej karcie, noreferrer (bez żądań z wtyczki)');
  // v1.4.0 (F-HTTP-07): adresy google.com / bing.com / openai.com to fragmenty ciągów User-Agent botów, nie żądania.
  assertDeepEqual(files.filter((f) => f !== path.join('shared', 'seo', 'bots.js') && /https?:\/\/(www\.google\.com|www\.bing\.com|openai\.com)/.test(read(f))), [path.join('popup', 'modules', 'botUa.js')], 'adresy z ciągów User-Agent botów tylko w botUa.js (bots.js: dokumentacja, sprawdzona wyżej)');
  // v1.4.0 (F-CWV-04): CrUX Vis — ten sam wzorzec (link na kliknięcie, origin strony).
  // Szybkie akcje w menu ikony: ten sam adres otwierany w nowej karcie (chrome.tabs.create) dopiero po kliknięciu użytkownika.
  assertDeepEqual(files.filter((f) => /cruxvis\.withgoogle\.com/.test(read(f))).sort(), [path.join('popup', 'modules', 'perf.js'), path.join('shared', 'quickActions.js')].sort(), 'adres CrUX Vis tylko w perf.js (href linku) i szybkich akcjach');
  assertTrue(!/\bfetch\(|XMLHttpRequest/.test(read('shared/quickActions.js') + read('background/quickActions.js')) && /chrome\.tabs\.create\(props\)/.test(read('background/quickActions.js')), 'szybkie akcje PSI / CrUX: nowa karta po kliknięciu (bez żądań z wtyczki)');
  assertTrue(/id="perf-crux"[^>]*target="_blank" rel="noopener noreferrer"/.test(read('popup/popup.html')), 'CrUX Vis: link w nowej karcie (bez żądania z wtyczki)');
  const psiUsers = files.filter((f) => /pagespeed\.web\.dev/.test(read(f)));
  assertDeepEqual(psiUsers.sort(), [path.join('popup', 'modules', 'perf.js'), path.join('shared', 'quickActions.js')].sort(), 'adres PageSpeed Insights tylko w perf.js (href linku) i szybkich akcjach (nowa karta)');
  assertTrue(/P\.setToolLink\(els\.perfPsi, PSI_URL, a\.scan\.url\)/.test(read('popup/modules/perf.js')) && /a\.href = base \+ encodeURIComponent\(info\.url\)/.test(read('popup/modules/core.js')) && /id="perf-psi"[^>]*target="_blank" rel="noopener noreferrer"/.test(read('popup/popup.html')), 'PSI: link w nowej karcie (bez żądania z wtyczki)');
};
