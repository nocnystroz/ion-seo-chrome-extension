#!/usr/bin/env node
/*
 * Generuje _locales/{pl,en}/messages.json z shared/strings.js (D-95).
 * Uruchamiany RĘCZNIE po zmianie napisów manifestu:
 *
 *   node scripts/build-locales.js          → zapisuje pliki
 *   node scripts/build-locales.js --check  → kod 1, jeśli pliki są nieaktualne
 *
 * Źródłem prawdy pozostaje shared/strings.js (panel przełącza język PL/EN
 * w Ustawieniach, czego chrome.i18n nie umie — język i18n = język UI Chrome).
 * Do _locales trafiają wyłącznie klucze, do których manifest.json odwołuje się
 * przez __MSG_klucz__, więc paczka nie niesie nieużywanej kopii ~1600 napisów.
 * tests/strings.test.js sprawdza, że wygenerowane pliki są aktualne.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
// Nazwy folderów _locales: Chrome nie zna samego „pt”, więc ten sam napis idzie do pt_BR i pt_PT.
const LANGS = ['pl', 'en', 'de', 'fr', 'es', 'it', 'pt_BR', 'pt_PT'];

function loadStrings() {
  const sandbox = {};
  for (const file of ['shared/strings.js', 'shared/i18n/de.js', 'shared/i18n/fr.js', 'shared/i18n/es.js', 'shared/i18n/pt.js', 'shared/i18n/it.js']) {
    new Function('self', fs.readFileSync(path.join(ROOT, file), 'utf8'))(sandbox);
  }
  return sandbox.IonSEO.STR;
}

function manifestKeys(manifestSrc) {
  return [...new Set([...manifestSrc.matchAll(/__MSG_([A-Za-z0-9_@]+)__/g)].map((m) => m[1]))].sort();
}

// Zwraca { pl: '<json>', en: '<json>' } albo rzuca błąd z opisem.
function build() {
  const STR = loadStrings();
  const keys = manifestKeys(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  if (!keys.length) throw new Error('manifest.json nie zawiera __MSG_…__');
  const out = {};
  for (const lang of LANGS) {
    const messages = {};
    for (const key of keys) {
      const table = STR[lang.slice(0, 2)];
      const value = table && table[key];
      if (typeof value !== 'string' || !value.trim()) throw new Error(`brak napisu ${lang}.${key} w shared/strings.js`);
      // Podstawienia i literalny „$” wymagałyby placeholders/„$$” — manifest ich nie potrzebuje.
      if (value.includes('$')) throw new Error(`${lang}.${key}: znak $ nie jest obsługiwany w napisach manifestu`);
      messages[key] = { message: value };
    }
    out[lang] = JSON.stringify(messages, null, 2) + '\n';
  }
  return out;
}

function main() {
  const check = process.argv.includes('--check');
  const files = build();
  let stale = false;
  for (const lang of LANGS) {
    const file = path.join(ROOT, '_locales', lang, 'messages.json');
    const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    if (current === files[lang]) continue;
    stale = true;
    if (!check) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, files[lang]);
      console.log(`Zapisano ${path.relative(ROOT, file)}`);
    } else console.error(`Nieaktualny: ${path.relative(ROOT, file)} (uruchom node scripts/build-locales.js)`);
  }
  if (!stale) console.log('_locales aktualne');
  process.exit(check && stale ? 1 : 0);
}

if (require.main === module) main();
module.exports = { build, manifestKeys, LANGS };
