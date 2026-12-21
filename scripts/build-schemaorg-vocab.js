#!/usr/bin/env node
/*
 * Generuje shared/seo/schemaorgVocab.js (słownik schema.org dla F-SCH-02:
 * typy z nadtypami, właściwości z domainIncludes, od v0.6.0 także zakresy
 * wartości rangeIncludes i członkowie enumeracji) z OFICJALNEGO pliku
 * vocabulary. Uruchamiany RĘCZNIE przy aktualizacji słownika (offline wobec
 * wtyczki) — wtyczka nie pobiera niczego w trakcie działania (100% lokalnie).
 *
 * Format danych (IonSEO.SchemaVocab):
 *   types:  { Typ: [nadtypy] }
 *   props:  { właściwość: [typy z domainIncludes] }
 *   ranges: { właściwość: [typy z rangeIncludes] } — POMINIĘTE, gdy zakres
 *           to wyłącznie Text (najczęstszy przypadek; oszczędza ~30 KB);
 *   enums:  { TypEnumeracji: [członkowie] } (np. ItemAvailability: InStock…).
 * Po wygenerowaniu uruchom `npm test` (tests/richResults.test.js sprawdza
 * wersję, rozmiar < 200 KB i przykładowe zakresy).
 *
 * Użycie (plik pobierz sam, np. przeglądarką albo curl):
 *   curl -sSL -o /tmp/schemaorg.jsonld https://schema.org/version/latest/schemaorg-current-https.jsonld
 *   node scripts/build-schemaorg-vocab.js /tmp/schemaorg.jsonld 30.1
 * Drugi argument: numer wersji schema.org (strona schema.org/docs/releases.html).
 */
const fs = require('fs');
const path = require('path');

const [src, version] = process.argv.slice(2);
if (!src || !version) {
  console.error('Użycie: node scripts/build-schemaorg-vocab.js <schemaorg-current-https.jsonld> <wersja>');
  process.exit(1);
}

const graph = JSON.parse(fs.readFileSync(src, 'utf8'))['@graph'];
const list = (v) => [].concat(v === undefined ? [] : v);
const name = (id) => String(id || '').replace(/^schema:/, '');
const isSchema = (id) => /^schema:/.test(String(id || ''));
const hasType = (n, t) => list(n['@type']).includes(t);

const types = {};
const props = {};
const ranges = {};
const enums = {};
for (const n of graph) {
  if (!isSchema(n['@id'])) continue;
  if (hasType(n, 'rdfs:Class')) {
    types[name(n['@id'])] = list(n['rdfs:subClassOf']).map((x) => x['@id']).filter(isSchema).map(name).sort();
  } else if (hasType(n, 'rdf:Property')) {
    props[name(n['@id'])] = list(n['schema:domainIncludes']).map((x) => x['@id']).filter(isSchema).map(name).sort();
    const r = list(n['schema:rangeIncludes']).map((x) => x['@id']).filter(isSchema).map(name).sort();
    if (r.length && !(r.length === 1 && r[0] === 'Text')) ranges[name(n['@id'])] = r;
  }
}
// Członkowie enumeracji: węzły, których @type to klasa schema.org (np.
// schema:InStock ma @type schema:ItemAvailability).
for (const n of graph) {
  if (!isSchema(n['@id'])) continue;
  for (const t of list(n['@type'])) {
    if (isSchema(t) && types[name(t)]) (enums[name(t)] = enums[name(t)] || []).push(name(n['@id']));
  }
}
for (const k of Object.keys(enums)) enums[k].sort();
const sortObj = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
const data = { version, generated: new Date().toISOString().slice(0, 10), types: sortObj(types), props: sortObj(props), ranges: sortObj(ranges), enums: sortObj(enums) };
const out = `/*
 * Ion SEO — słownik schema.org ${version} (CC BY-SA 3.0, schema.org) dla walidacji
 * F-SCH-02: typy z nadtypami (rdfs:subClassOf), właściwości z domainIncludes,
 * zakresy rangeIncludes (bez samego Text) i członkowie enumeracji.
 * PLIK GENEROWANY przez scripts/build-schemaorg-vocab.js (${data.generated}) — nie edytuj ręcznie.
 * Ładowany leniwie przez panel (popup/modules/richResults.js) dopiero po kliknięciu.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  IonSEO.SchemaVocab = ${JSON.stringify(data)};
})(typeof window !== 'undefined' ? window : self);
`;
const dest = path.join(__dirname, '..', 'shared', 'seo', 'schemaorgVocab.js');
fs.writeFileSync(dest, out);
console.log(`Zapisano ${dest}: ${Object.keys(types).length} typów, ${Object.keys(props).length} właściwości, ${Object.keys(ranges).length} zakresów, ${Object.keys(enums).length} enumeracji, ${Math.round(out.length / 1024)} KB`);
