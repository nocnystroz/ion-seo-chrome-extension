#!/usr/bin/env node
/*
 * Ion SEO — ręczna kontrola mutacyjna testów (WK-11, v1.6.2). Uruchamiana PRZED wydaniem, nie w CI.
 *
 * Dla każdej mutacji (celowy błąd logiki o jednej zmienionej wartości) robi kopię projektu w katalogu tymczasowym,
 * wprowadza błąd i uruchamia wskazane zestawy testów. Mutacja jest „wykryta”, gdy któraś ASERCJA zgłosi ❌ — wyjątek,
 * który przerywa zestaw, nie liczy się (to nie jest sprawdzenie wartości). Wynik: tabela + kod wyjścia 1, gdy coś przeżyło.
 *
 *   node scripts/mutation-check.js              # wszystkie mutacje
 *   node scripts/mutation-check.js m03 m07      # wybrane
 *   node scripts/mutation-check.js --list
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');

// id, plik, szukany tekst (musi wystąpić dokładnie raz), zamiennik, zestawy testów
const MUTATIONS = [
  ['m01', 'shared/seo/hreflang.js', 'same(h.abs, pageUrl) || (canonical && same(h.abs, canonical))', 'same(h.abs, pageUrl)', ['./v162.test.js', './v160.test.js']],
  ['m02', 'shared/seo/ssrClassify.js', 'if (!short && pd.coverage >= 0.8) return', 'if (!short && pd.coverage >= 0.95) return', ['./v162.test.js']],
  ['m03', 'shared/seo/ssrClassify.js', 'if (s.noJsPct !== null && s.noJsPct < 50) reasons.push', 'if (s.noJsPct !== null && s.noJsPct < 20) reasons.push', ['./v162.test.js']],
  ['m04', 'shared/seo/har.js', "if (NRX().isSensitiveHeader(name, hd.value) ||", "if (name === '__none__' ||", ['./v162.test.js', './har.test.js']],
  ['m05', 'shared/seo/richResults.js', "const OFFER = { type: 'Offer', required: ['price|lowPrice|priceSpecification.price'],", "const OFFER = { type: 'Offer', required: [],", ['./v162.test.js', './richResults.test.js']],
  ['m06', 'shared/seo/richResults.js', "minItems: { itemListElement: 2 }", "minItems: { itemListElement: 1 }", ['./v162.test.js', './richResults.test.js']],
  ['m07', 'shared/seo/cacheAudit.js', 'const HTML_MAX = 3600;', 'const HTML_MAX = 36000;', ['./v162.test.js', './siteData.test.js']],
  ['m08', 'shared/seo/banner.js', 'area: 1.5,', 'area: 3,', ['./v162.test.js', './privacy2.test.js']],
  ['m09', 'shared/seo/tfidf.js', 'const idf = Math.log((1 + total) / (1 + df)) + 1;', 'const idf = Math.log((1 + total) / (1 + df));', ['./v162.test.js', './content2.test.js']],
  ['m10', 'shared/seo/robotsTxt.js', "      if (key === 'crawl-delay') {\n        current.crawlDelay = value;\n        return;\n      }\n      agentRun = false;", "      agentRun = false;\n      if (key === 'crawl-delay') {\n        current.crawlDelay = value;\n        return;\n      }", ['./v162.test.js']],
  ['m11', 'shared/seo/audit.js', '!(r.partial && r.status !== \'fail\')', 'true', ['./v162.test.js']],
  ['m12', 'shared/seo/resources.js', "const weight = kind === 'network' ? transfer : kind === 'cache' ? encoded : 0;", "const weight = kind === 'network' ? transfer : 0;", ['./v162.test.js']],
  ['m13', 'shared/seo/cookiePatterns.js', "if (p.firstPartyOnly && !(pageHost && d && site(d) === site(pageHost))) continue;", '', ['./v162.test.js']],
  ['m14', 'shared/seo/indexability.js', 'if (!((scan.words || 0) < 250)) return null;', '', ['./v162.test.js']],
  ['m15', 'shared/seo/richResults.js', 'if (rv < lo || rv > hi)', 'if (false)', ['./v162.test.js']],
  // v1.8.0 (D-272, D-274): migracja plakietki i znaczniki napisów rozstrzygane na szablonie (nie na tekście strony).
  ['m16', 'shared/storage.js', 'if (out.badgeOn === false && untouched) out.badgeOn = true;', 'if (out.badgeOn === false) out.badgeOn = true;', ['./v180.test.js']],
  ['m17', 'shared/strings.js', "return subst(template(key, subs).replace(MARK_RE, ''), subs);", "return subst(template(key, subs), subs).replace(MARK_RE, '');", ['./v180.test.js']],
  ['m18', 'shared/advMode.js', "const req = origins.length ? { permissions: ['webRequest'], origins } : { permissions: ['webRequest'] };", "const req = { permissions: ['webRequest'] };", ['./v180.test.js']],
];

const RUNNER = `
const h = require('./tests/helpers');
const { waitFor } = require('./tests/fakeBrowser');
(async () => {
  for (const f of JSON.parse(process.env.MUT_SUITES)) {
    try { await require('./tests/' + f.slice(2))(); } catch (e) { h.check(false, 'zestaw ' + f + ' przerwany wyjątkiem [WYJĄTEK]', String(e && e.message).slice(0, 120)); }
  }
  for (const w of waitFor.timeouts.splice(0)) h.check(false, 'waitFor: limit [WYJĄTEK]', w);
  process.exit(h.summary() ? 0 : 1);
})();
`;

function copyProject(dst) {
  fs.cpSync(ROOT, dst, { recursive: true, filter: (src) => !/(^|[\\/])(node_modules|\.git|dist)([\\/]|$)/.test(path.relative(ROOT, src)) });
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(dst, 'node_modules'), 'dir');
}

function runOne([id, file, from, to, suites]) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `ionseo-mut-${id}-`));
  try {
    copyProject(tmp);
    const p = path.join(tmp, file);
    const src = fs.readFileSync(p, 'utf8');
    const n = src.split(from).length - 1;
    if (n !== 1) return { id, status: `BŁĄD MUTACJI (wzorzec występuje ${n}×)` };
    fs.writeFileSync(p, src.replace(from, () => to));
    const r = spawnSync(process.execPath, ['-e', RUNNER], { cwd: tmp, env: Object.assign({}, process.env, { MUT_SUITES: JSON.stringify(suites) }), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 15 * 60 * 1000 });
    const out = `${r.stdout || ''}${r.stderr || ''}`;
    const assertionFails = out.split('\n').filter((l) => l.includes('❌') && !l.includes('[WYJĄTEK]') && !l.includes('Nieudane:'));
    const exceptions = out.split('\n').filter((l) => l.includes('[WYJĄTEK]'));
    if (assertionFails.length) return { id, status: 'wykryta', detail: assertionFails[0].trim().slice(0, 110) };
    if (exceptions.length) return { id, status: 'WYJĄTEK (nie asercja)', detail: exceptions[0].trim().slice(0, 110) };
    return { id, status: 'PRZEŻYŁA' };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const args = process.argv.slice(2);
if (args.includes('--list')) {
  for (const m of MUTATIONS) console.log(`${m[0]}  ${m[1]}  ${m[4].join(' ')}`);
  process.exit(0);
}
const chosen = args.length ? MUTATIONS.filter((m) => args.includes(m[0])) : MUTATIONS;
let bad = 0;
for (const m of chosen) {
  const r = runOne(m);
  if (r.status !== 'wykryta') bad++;
  console.log(`${r.id}  ${m[1].padEnd(30)} ${r.status}${r.detail ? `  ← ${r.detail}` : ''}`);
}
console.log(bad ? `\n❌ ${bad} z ${chosen.length} mutacji nie wykryto asercją.` : `\n✅ ${chosen.length}/${chosen.length} mutacji wykrytych asercją.`);
process.exit(bad ? 1 : 0);
