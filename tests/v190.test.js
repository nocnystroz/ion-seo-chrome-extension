/*
 * v1.9.0 — „Technologie”: własne reguły, silnik dopasowań, pobierana baza (niezaufane dane), szybka akcja.
 */
const path = require('path');
const fs = require('fs');
const { suite, assertTrue, assertEqual, assertDeepEqual } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

module.exports = async function run() {
  const S = { };
  const win = { IonSEO: S };
  for (const f of ['shared/seo/techRules.js', 'shared/seo/tech.js', 'shared/seo/techDb.js']) new Function('window', read(f))(win);
  const { Tech, TechRules, TechDb } = S;

  suite('v1.9.0 — Technologie: własne reguły');
  const own = TechRules.entries();
  assertTrue(own.length >= 150 && new Set(own.map((e) => e.name)).size === own.length, `≥ 150 reguł bez duplikatów (${own.length})`);
  const bad = [];
  for (const e of own) {
    const pats = [...(e.url || []), ...(e.scripts || []), ...Object.values(e.meta || {}).flat(), ...Object.values(e.js || {}), ...Object.values(e.headers || {}), ...Object.keys(e.cookies || {})];
    for (const p of pats) if (p && !Tech.parsePattern(p)) bad.push(`${e.name}: ${p}`);
  }
  assertDeepEqual(bad, [], 'wszystkie wzorce się kompilują');
  for (const n of ['Shoper', 'IdoSell', 'RedCart', 'Yoast SEO', 'Google Tag Manager', 'Meta Pixel', 'Cloudflare', 'Google Fonts']) assertTrue(own.some((e) => e.name === n), `reguła: ${n}`);

  suite('v1.9.0 — Technologie: silnik');
  const signals = { metas: { generator: ['WordPress 6.5.2'] }, urls: ['/wp-content/themes/a.css', 'https://cdn.shopify.com/x.js'], js: { 'jQuery.fn.jquery': '3.7.1' }, dom: {}, inline: '', headers: { server: 'nginx/1.25.3' }, cookies: ['_ga', '_ga_ABC123'] };
  const hits = Tech.match(own, signals);
  const by = Object.fromEntries(hits.map((h) => [h.name, h]));
  assertEqual(by.WordPress.version, '6.5.2', 'wersja z meta generator');
  assertEqual(by.jQuery.version, '3.7.1', 'wersja ze zmiennej JS');
  assertEqual(by.nginx.version, '1.25.3', 'wersja z nagłówka');
  assertTrue(by.Shopify && by['Google Analytics'] && by['Google Analytics 4'], 'adres CDN i nazwy ciasteczek');
  assertTrue(hits.every((h) => h.evidence.length), 'każdy wynik ma dowód');
  assertDeepEqual(Tech.match(own, { metas: {}, urls: [], js: {}, dom: {}, inline: '', headers: {}, cookies: [] }), [], 'pusta strona → nic');
  const chain = [{ name: 'A', url: ['a\\.js'], implies: ['B\\;confidence:50'] }, { name: 'B' }, { name: 'C', url: ['a\\.js'], requires: 'Z' }, { name: 'D', url: ['a\\.js\\;confidence:10'] }, { name: 'E', url: ['(['] }];
  assertDeepEqual(Tech.match(chain, { urls: ['a.js'] }).map((h) => h.name), ['A', 'B'], 'implies / requires / próg pewności / zepsuty regex');
  assertEqual(Tech.parsePattern('a'.repeat(501)), null, 'za długi wzorzec pomijany');
  assertEqual(Tech.versionOf('\\1?tak:nie', ['x', '2']), 'tak', 'ternarny zapis wersji bez eval');
  assertEqual(Tech.versionOf('\\1', ['x', '<img>']), '', 'śmieci jako wersja odrzucone');
  assertEqual(Tech.merge([{ name: 'Word Press', version: '' }], [{ name: 'WordPress', version: '6' }]).length, 1, 'ta sama technologia z obu źródeł = jeden wiersz');

  suite('v1.9.0 — baza zewnętrzna: walidacja i pobranie');
  const clean = TechDb.sanitize([{ Ok: { cats: [1], scriptSrc: 'x', evil: 'y', js: JSON.parse('{"__proto__":{"a":"b"},"v":""}'), icon: 'z.svg' }, ['n'.repeat(81)]: {}, Bad: 'str' }], { 1: { name: 'CMS' } });
  assertDeepEqual(clean.map((e) => e.name), ['Ok'], 'tylko poprawne wpisy');
  assertDeepEqual(Object.keys(clean[0]).sort(), ['cats', 'js', 'name', 'scriptSrc'], 'tylko znane pola (bez ikon)');
  assertDeepEqual(Object.keys(clean[0].js), ['v'], '__proto__ odrzucone');
  assertTrue(/^[0-9a-f]{40}$/.test(TechDb.COMMIT) && TechDb.BASE.includes(TechDb.COMMIT), 'przypięty commit');
  assertEqual(TechDb.FILES.length, 27, '27 plików technologii');
  const store = {};
  S.Storage = { set: async (k, v) => ((store[k] = v), true), get: async (k, d) => store[k] || d, removeKeys: async (ks) => ks.forEach((k) => delete store[k]) };
  const urls = [];
  const fake = async (url, o) => {
    urls.push([url, o.credentials, o.referrerPolicy]);
    const body = url.endsWith('categories.json') ? '{"1":{"name":"CMS"}}' : url.endsWith('/a.json') ? '{"Acme":{"cats":[1],"scriptSrc":"acme"}}' : '{}';
    return { ok: true, headers: { get: () => null }, text: async () => body };
  };
  assertDeepEqual(await TechDb.download({ fetch: fake }), { ok: true, count: 1 }, 'pobranie zapisuje bazę');
  assertTrue(urls.length === 28 && urls.every(([u, c, r]) => u.startsWith(TechDb.BASE) && c === 'omit' && r === 'no-referrer'), 'tylko przypięte adresy, bez cookies i referrera');
  assertEqual((await TechDb.load()).meta.count, 1, 'odczyt');
  await TechDb.remove();
  assertEqual(await TechDb.load(), null, 'usunięcie');
  const big = await TechDb.download({ fetch: async () => ({ ok: true, headers: { get: () => null }, text: async () => 'x'.repeat(TechDb.MAX_FILE + 1) }) });
  assertDeepEqual([big.ok, big.error, await TechDb.load()], [false, 'too-large', null], 'za duży plik → nic nie zapisane');
  const http = await TechDb.download({ fetch: async () => ({ ok: false, status: 404 }) });
  assertDeepEqual([http.ok, http.error], [false, 'HTTP 404'], 'błąd HTTP zgłoszony');

  suite('v1.9.0 — wersja, uprawnienia, licencja');
  const man = JSON.parse(read('manifest.json'));
  assertEqual(man.version, '1.12.0', 'wersja 1.12.0');
  assertDeepEqual(man.permissions, ['storage', 'activeTab', 'scripting', 'downloads', 'sidePanel', 'contextMenus'], 'bez nowych wymaganych uprawnień');
  assertTrue(/webappanalyzer/.test(read('THIRD-PARTY.md')) && /GPL-3\.0/.test(read('THIRD-PARTY.md')), 'THIRD-PARTY.md: baza i licencja');
  assertTrue(!fs.existsSync(path.join(ROOT, 'shared/seo/technologies.json')), 'bazy nie ma w repozytorium');
  assertTrue(/## 1\.9\.0/.test(read('CHANGELOG.md')), 'CHANGELOG 1.9.0');
};
