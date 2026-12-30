/*
 * shared/strings.js: PL i EN mają te same klucze, każdy data-str w HTML i
 * każdy klucz użyty w JS istnieje, brak kluczy nieużywanych, podstawienia $n.
 */
const fs = require('fs');
const path = require('path');
const { suite, assertEqual, assertDeepEqual, assertTrue } = require('./helpers');

const ROOT = path.join(__dirname, '..');

const EXTRA = ['de', 'fr', 'es', 'pt', 'it'];

function loadStrings() {
  const sandbox = { self: {} };
  for (const file of ['shared/strings.js', ...EXTRA.map((l) => `shared/i18n/${l}.js`)]) new Function('self', fs.readFileSync(path.join(ROOT, file), 'utf8'))(sandbox.self);
  return sandbox.self.IonSEO;
}

function sources() {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = path.join(dir, e.name);
      if (e.isDirectory()) walk(rel);
      else if (/\.(js|html)$/.test(e.name) && rel !== path.join('shared', 'strings.js') && !rel.startsWith(path.join('shared', 'i18n'))) out.push(rel);
    }
  };
  for (const d of ['background', 'content', 'shared', 'popup', 'options']) walk(d);
  return out.map((f) => ({ file: f, src: fs.readFileSync(path.join(ROOT, f), 'utf8') }));
}

module.exports = async function run() {
  const IonSEO = loadStrings();
  const pl = Object.keys(IonSEO.STR.pl).sort();
  const en = Object.keys(IonSEO.STR.en).sort();

  suite('strings.js — PL i EN');
  assertDeepEqual(pl.filter((k) => !en.includes(k)), [], 'każdy klucz PL ma tłumaczenie EN');
  assertDeepEqual(en.filter((k) => !pl.includes(k)), [], 'EN nie ma kluczy spoza PL');
  assertDeepEqual(pl.filter((k) => !String(IonSEO.STR.en[k]).trim()), [], 'brak pustych napisów EN');
  // v1.6.3 (WU-09): znaczniki odmiany `{$1|jeden|kilka|wiele}` nie liczą się jako osobne podstawienie.
  const placeholders = (s) => (String(s).replace(/\{\$\d\|[^{}]*\}/g, '').match(/\$\d/g) || []).sort().join(',');
  assertDeepEqual(pl.filter((k) => placeholders(IonSEO.STR.pl[k]) !== placeholders(IonSEO.STR.en[k])), [], 'te same podstawienia $n w PL i EN');
  for (const l of EXTRA) {
    const table = IonSEO.STR[l];
    assertDeepEqual(Object.keys(table).sort(), en, `${l}: te same klucze co EN`);
    assertDeepEqual(en.filter((k) => placeholders(table[k]) !== placeholders(IonSEO.STR.en[k])), [], `${l}: te same podstawienia $n co EN`);
  }

  suite('język domyślny — wg przeglądarki (v1.12.0)');
  {
    const boot = (ui, languages = []) => {
      const self = { chrome: { i18n: { getUILanguage: () => ui } }, navigator: { languages } };
      for (const file of ['shared/strings.js', 'shared/storage.js']) new Function('self', 'chrome', fs.readFileSync(path.join(ROOT, file), 'utf8'))(self, self.chrome);
      return self.IonSEO;
    };
    assertDeepEqual(['ro', 'en-US', 'pl', 'de-AT', 'pt-BR', 'it'].map((ui) => boot(ui).defaultLang()), ['en', 'en', 'pl', 'de', 'pt', 'it'], 'Rumunia i inne bez tłumaczenia → EN');
    const old = { lang: 'pl', settingsRev: 4 };
    assertEqual(boot('ro').Storage.normalizeSettings(old).lang, 'en', 'stary domyślny „pl” w rumuńskim Chrome → EN');
    assertEqual(boot('en-US', ['en-US', 'pl']).Storage.normalizeSettings(old).lang, 'pl', 'polski wśród języków przeglądarki → zostaje');
    assertEqual(boot('ro').Storage.normalizeSettings({ lang: 'pl', settingsRev: 5 }).lang, 'pl', 'wybór zapisany od 1.12.0 zostaje');
  }

  // v1.0.1: zduplikowany klucz w literale obiektu po cichu nadpisuje wcześniejszy napis.
  {
    const src = fs.readFileSync(path.join(ROOT, 'shared/strings.js'), 'utf8');
    for (const name of ['PL', 'EN']) {
      const start = src.indexOf(`  const ${name} = {`);
      const body = src.slice(start, src.indexOf('\n  };', start));
      const seen = new Set();
      const dup = [];
      for (const m of body.matchAll(/^    ([A-Za-z0-9_]+):/gm)) {
        if (seen.has(m[1])) dup.push(m[1]);
        seen.add(m[1]);
      }
      assertDeepEqual(dup, [], `${name}: brak zduplikowanych kluczy`);
    }
  }

  suite('strings.js — t(), setLang()');
  assertEqual(IonSEO.t('menuPick'), 'Wskaż element', 'domyślnie PL');
  assertEqual(IonSEO.t('selectionStats', 10, 2), '10 znaków · 2 słowa', 'podstawienia $1/$2 (odmiana: 2 słowa — WU-09)');
  IonSEO.setLang('en');
  assertEqual(IonSEO.t('menuPick'), 'Pick element', 'po setLang("en") — EN');
  assertEqual(IonSEO.setLang('xx'), 'pl', 'nieznany język → domyślny (poza Chrome: pl)');
  assertEqual(IonSEO.t('nieistniejacyKlucz'), 'nieistniejacyKlucz', 'brak klucza → sam klucz (widoczny błąd)');

  suite('strings.js — pokrycie HTML/JS');
  const files = sources();
  const used = new Set();
  const missing = [];
  for (const { file, src } of files) {
    if (file.endsWith('.html')) {
      for (const m of src.matchAll(/data-str(?:-title|-placeholder|-aria-label)?="([^"]+)"/g)) {
        used.add(m[1]);
        if (!pl.includes(m[1])) missing.push(`${file}: ${m[1]}`);
      }
    }
    // t('klucz'), finding('id', 'sev', 'klucz') z shared/seo/*
    for (const m of src.matchAll(/\bt\('([A-Za-z0-9]+)'|\bfinding\('[^']+', '[a-z]+', '([A-Za-z0-9]+)'/g)) {
      m[1] = m[1] || m[2];
      used.add(m[1]);
      if (!pl.includes(m[1])) missing.push(`${file}: ${m[1]}`);
    }
    // v1.6.1 (WU-03): podpowiedzi P.tip(el, 'klucz', …) — wcześniej test ich nie skanował (surowy klucz w dymku).
    for (const m of src.matchAll(/\.tip\([^,()]+,\s*'([A-Za-z0-9]+)'/g)) {
      used.add(m[1]);
      if (!pl.includes(m[1])) missing.push(`${file}: ${m[1]}`);
    }
    for (const m of src.matchAll(/(?:titleKey|msgKey|labelKey): '([A-Za-z0-9]+)'/g)) {
      used.add(m[1]);
      if (!pl.includes(m[1])) missing.push(`${file}: ${m[1]}`);
      // v1.5.0 (U-10, F-04): reguła audytu arXxx → apXxx / awXxx / afXxx (AuditRules.adviceKeys).
      if (/^ar[A-Z]/.test(m[1]) && file.endsWith('auditRules.js')) {
        for (const p of ['ap', 'aw', 'af']) {
          const k = p + m[1].slice(2);
          used.add(k);
          if (!pl.includes(k)) missing.push(`${file}: ${k}`);
        }
      }
    }
  }
  assertDeepEqual(missing, [], 'każdy klucz użyty w HTML/JS istnieje w strings.js');
  const all = files.map((f) => f.src).join('\n');
  for (const m of fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8').matchAll(/__MSG_([A-Za-z0-9_@]+)__/g)) used.add(m[1]);
  used.add('moreLabel'); // v1.8.0: etykieta „Więcej” (data-more) — wołana w samym shared/strings.js (fillRich)
  // v1.9.0: kategorie technologii — klucz składany z kategorii reguły (popup/modules/tech.js).
  for (const m of fs.readFileSync(path.join(ROOT, 'shared/seo/techRules.js'), 'utf8').matchAll(/\['[^']+', '([a-z]+)', \{/g)) used.add(`techCat_${m[1]}`);
  const unused = pl.filter((k) => !used.has(k) && !new RegExp(`['"]${k}['"]`).test(all));
  assertDeepEqual(unused, [], 'brak nieużywanych kluczy');
  const hardcoded = files
    .filter((f) => f.file.endsWith('.html'))
    .filter((f) => />[^<>{}\s][^<>]*[a-ząćęłńóśźż]{3,}[^<>]*</i.test(f.src.replace(/<title>[^<]*<\/title>/, '').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<!--[\s\S]*?-->/g, '')));
  assertDeepEqual(hardcoded.map((f) => f.file), [], 'HTML bez zakodowanych na sztywno napisów (poza <title>)');
  assertTrue(used.size >= 60, `użyto ${used.size} kluczy`);

  // v1.0.0 (D-95): _locales generowane mechanicznie ze strings.js — tylko klucze
  // manifestu (__MSG_…__); panel nadal używa strings.js (przełącznik PL/EN).
  suite('_locales — generowane ze strings.js (scripts/build-locales.js)');
  const { build, manifestKeys, LANGS } = require('../scripts/build-locales.js');
  const manifestSrc = fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8');
  const mKeys = manifestKeys(manifestSrc);
  assertDeepEqual(mKeys, ['cmdOpenPanel', 'cmdPickElement', 'extActionTitle', 'extDescription', 'extName'], 'manifest odwołuje się do extName, extDescription, extActionTitle i opisów komend (v1.0.1)');
  assertDeepEqual(fs.readdirSync(path.join(ROOT, '_locales')).sort(), ['de', 'en', 'es', 'fr', 'it', 'pl', 'pt_BR', 'pt_PT'], '_locales: dokładnie te języki');
  const generated = build();
  const onDisk = {};
  for (const lang of LANGS) {
    const file = path.join(ROOT, '_locales', lang, 'messages.json');
    onDisk[lang] = fs.readFileSync(file, 'utf8');
    assertEqual(onDisk[lang], generated[lang], `_locales/${lang}/messages.json aktualny względem strings.js (inaczej: node scripts/build-locales.js)`);
    const msgs = JSON.parse(onDisk[lang]);
    assertDeepEqual(Object.keys(msgs).sort(), mKeys, `${lang}: te same klucze co manifest`);
    assertTrue(mKeys.every((k) => msgs[k].message === IonSEO.STR[lang.slice(0, 2)][k]), `${lang}: wartości = strings.js / i18n`);
  }
  assertTrue(['pl', 'en', ...EXTRA].every((l) => IonSEO.STR[l].extDescription.length <= 132 && IonSEO.STR[l].extName.length <= 75), 'napisy manifestu ≤ 132 znaki (limit description)');
};
