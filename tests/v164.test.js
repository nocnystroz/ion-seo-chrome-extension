/*
 * v1.6.4 „Ikona jak „o” z logo ion301” (D-244…D-249) — ikona na pasku Chrome.
 *  - ikony 16 / 32 / 48 / 128 to PNG RGBA o właściwych rozmiarach, z kołową tarczą (przezroczyste narożniki);
 *  - kolory: tarcza #08351A, obwódka #3CB538, „o” białe; „o” leży w środku tarczy (nie lupa z uchwytem);
 *  - kontrast „o” do tarczy i obwódki do jasnego / ciemnego paska Chrome (WCAG);
 *  - wariant 16 px jest uproszczony: „o” zajmuje większą część tarczy niż w 32 px;
 *  - sumy MD5 przypięte (generator deterministyczny), kształt „o” wczytywany z assets/brand/ion301-logo.svg;
 *  - wersja 1.6.4, manifest bez nowych uprawnień i bez zmian w ikonach akcji; plakietka (badge) nietknięta;
 *  - dokumentacja: decyzje, sekcja 6o listy ręcznej, README, kafelki CWS.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { suite, assertEqual, assertDeepEqual, assertTrue } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const buf = (f) => fs.readFileSync(path.join(ROOT, f));

// Minimalny dekoder PNG (8 bit, RGBA, bez przeplotu) — wystarcza do ikon z Pillow.
function decodePng(b) {
  assertTrue(b.slice(1, 4).toString() === 'PNG', 'sygnatura PNG');
  let off = 8;
  let ihdr = null;
  const idat = [];
  while (off < b.length) {
    const len = b.readUInt32BE(off);
    const type = b.slice(off + 4, off + 8).toString();
    const data = b.slice(off + 8, off + 8 + len);
    if (type === 'IHDR') ihdr = { w: data.readUInt32BE(0), h: data.readUInt32BE(4), depth: data[8], color: data[9], inter: data[12] };
    if (type === 'IDAT') idat.push(data);
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = 4;
  const stride = ihdr.w * bpp;
  const px = Buffer.alloc(ihdr.h * stride);
  for (let y = 0; y < ihdr.h; y++) {
    const f = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= bpp ? px[y * stride + x - bpp] : 0;
      const up = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? px[(y - 1) * stride + x - bpp] : 0;
      let r;
      if (f === 0) r = v;
      else if (f === 1) r = v + a;
      else if (f === 2) r = v + up;
      else if (f === 3) r = v + ((a + up) >> 1);
      else {
        const p = a + up - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - c);
        r = v + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c);
      }
      px[y * stride + x] = r & 255;
    }
  }
  return { ...ihdr, at: (x, y) => [...px.slice(y * stride + x * 4, y * stride + x * 4 + 4)] };
}

const lum = (rgb) => {
  const [r, g, b] = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const near = (px, rgb, tol) => rgb.every((v, i) => Math.abs(px[i] - v) <= tol) && px[3] >= 250;

const PLATE = [8, 53, 26];
const RIM = [60, 181, 56];
const WHITE = [255, 255, 255];
const BAR_LIGHT = [241, 243, 244]; // jasny pasek Chrome (#f1f3f4)
const BAR_DARK = [32, 33, 36]; // ciemny pasek Chrome (#202124)

const ICON_MD5 = {
  'icons/icon16.png': '5fdee35d60ebbdd038d8f89463db2643',
  'icons/icon32.png': 'd2b9713c9ad9abe1b2bce123800ca0c0',
  'icons/icon48.png': '39d989ee67249d2ddb08f316335b362a',
  'icons/icon128.png': '569d9688c963de9362724c1113deb00a',
};

module.exports = async function run() {
  suite('v1.6.4 — ikony: PNG RGBA, kołowa tarcza, kolory marki ion301');
  const img = {};
  for (const s of [16, 32, 48, 128]) {
    const f = `icons/icon${s}.png`;
    const d = decodePng(buf(f));
    img[s] = d;
    assertTrue(d.w === s && d.h === s && d.depth === 8 && d.color === 6 && d.inter === 0, `${f}: ${s}×${s}, RGBA 8 bit`);
    assertEqual(d.at(0, 0)[3], 0, `${f}: narożnik przezroczysty (tarcza kołowa, nie kwadrat)`);
    assertEqual(d.at(s - 1, s - 1)[3], 0, `${f}: przeciwległy narożnik przezroczysty`);
  }
  for (const s of [32, 48, 128]) {
    const d = img[s];
    const mid = Math.floor(s / 2);
    assertTrue(near(d.at(mid, mid), PLATE, 40), `icon${s}: środek (otwór „o”) w kolorze tarczy #08351A (${d.at(mid, mid)})`);
    assertTrue(near(d.at(mid, Math.round(s * 0.5 - s * 0.16)), WHITE, 60) || near(d.at(mid, Math.round(s * 0.5 - s * 0.18)), WHITE, 60), `icon${s}: nad otworem biała kreska „o”`);
    // obwódka: najbardziej zielony piksel w środkowym rzędzie przy lewej krawędzi
    const rimPx = d.at(Math.max(1, Math.round(s * 0.03)), mid);
    assertTrue(near(rimPx, RIM, 40), `icon${s}: obwódka #3CB538 przy krawędzi (${rimPx})`);
  }

  suite('v1.6.4 — „o” wyśrodkowane (nie lupa z uchwytem), wariant 16 px uproszczony');
  // Środek ciężkości „bieli” ważony (kreska „o” + antyaliasing), bez progu — próg zaburzał wynik przy 16 px.
  const whiteStats = (d) => {
    let n = 0; let sx = 0; let sy = 0; let wsum = 0;
    for (let y = 0; y < d.h; y++) {
      for (let x = 0; x < d.w; x++) {
        const p = d.at(x, y);
        const w = Math.max(0, (Math.min(p[0], p[1], p[2]) - 100) / 155) * (p[3] / 255);
        wsum += w; sx += (x + 0.5) * w; sy += (y + 0.5) * w;
        if (p[0] > 230 && p[1] > 230 && p[2] > 230 && p[3] > 230) n++;
      }
    }
    return { n, cx: sx / wsum / d.w, cy: sy / wsum / d.h, share: wsum / (d.w * d.h) };
  };
  for (const s of [16, 32, 128]) {
    const w = whiteStats(img[s]);
    assertTrue(Math.abs(w.cx - 0.5) < 0.03 && Math.abs(w.cy - 0.5) < 0.03, `icon${s}: środek ciężkości bieli w środku (${w.cx.toFixed(3)}, ${w.cy.toFixed(3)}) — brak uchwytu lupy`);
  }
  const s16 = whiteStats(img[16]);
  const s32 = whiteStats(img[32]);
  assertTrue(s16.share > s32.share * 1.15, `wariant 16 px: więcej bieli niż w 32 px (${(s16.share * 100).toFixed(1)}% vs ${(s32.share * 100).toFixed(1)}%) — grubsza kreska „o”`);
  assertTrue(s16.n >= 20, `icon16: „o” ma ≥ 20 pełnych białych pikseli (jest ${s16.n})`);
  // otwór „o” w 16 px nie zlewa się z kreską: w środkowym rzędzie biel → tarcza → biel
  const row = [];
  for (let x = 0; x < 16; x++) row.push(img[16].at(x, 8));
  const whites = row.map((p) => p[0] > 200 && p[1] > 200 && p[3] > 200);
  const first = whites.indexOf(true);
  const last = whites.lastIndexOf(true);
  assertTrue(first >= 0 && whites.slice(first, last + 1).includes(false), 'icon16: w środkowym rzędzie widać otwór między dwiema białymi kreskami');

  suite('v1.6.4 — kontrast (WCAG) w jasnym i ciemnym pasku Chrome');
  assertTrue(contrast(WHITE, PLATE) >= 12, `biały „o” na tarczy ≥ 12:1 (${contrast(WHITE, PLATE).toFixed(1)}:1)`);
  assertTrue(contrast(PLATE, BAR_LIGHT) >= 10, `tarcza na jasnym pasku ≥ 10:1 (${contrast(PLATE, BAR_LIGHT).toFixed(1)}:1)`);
  assertTrue(contrast(RIM, BAR_DARK) >= 4.5, `obwódka na ciemnym pasku ≥ 4,5:1 (${contrast(RIM, BAR_DARK).toFixed(1)}:1) — sama ciemna tarcza ma ${contrast(PLATE, BAR_DARK).toFixed(1)}:1`);
  assertTrue(contrast(RIM, PLATE) >= 3, `obwódka od tarczy ≥ 3:1 (${contrast(RIM, PLATE).toFixed(1)}:1)`);
  assertTrue(contrast(WHITE, BAR_DARK) >= 15, 'biały „o” widoczny też przez obwódkę na ciemnym pasku');

  suite('v1.6.4 — generator deterministyczny, kształt „o” z pliku logo');
  const md5 = (f) => crypto.createHash('md5').update(buf(f)).digest('hex');
  assertDeepEqual(Object.keys(ICON_MD5).filter((f) => md5(f) !== ICON_MD5[f]), [], 'sumy MD5 ikon zgodne z przypiętymi (dwa przebiegi generatora = te same sumy)');
  const py = read('scripts/make-icons.py');
  assertTrue(/assets" \/ "brand" \/ "ion301-logo\.svg"/.test(py) && /read_text/.test(py), 'make-icons.py wczytuje „o” z assets/brand/ion301-logo.svg (bez kopii konturu)');
  assertTrue(/uv run --with pillow python scripts\/make-icons\.py/.test(py) && !/pip install/.test(py), 'make-icons.py: uruchamianie przez uv, bez pip');
  const logo = read('assets/brand/ion301-logo.svg');
  assertTrue(logo.includes('d="M68.7 1.6Q58 1.6 49.9 -2.2'), 'w logo jest ścieżka „o” rozpoznawana przez generator (M68.7 1.6…)');
  assertTrue(/60, 181, 56/.test(py) && /8, 53, 26/.test(py), 'make-icons.py: barwy marki #3CB538 i #08351A');

  suite('v1.6.4 — wersja, manifest, plakietka nietknięta');
  const man = JSON.parse(read('manifest.json'));
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  // 1.7.0 (D-251): wersja rośnie — test pilnuje spójności trzech plików i że nie jest starsza niż 1.6.4.
  const ver = (v) => v.split('.').map(Number).reduce((a, n) => a * 1000 + n, 0);
  assertTrue(man.version === pkg.version && pkg.version === lock.version && lock.version === lock.packages[''].version && ver(man.version) >= ver('1.6.4'), 'wersja ≥ 1.6.4 i identyczna w manifest.json, package.json i package-lock.json');
  assertDeepEqual(man.icons, { 16: 'icons/icon16.png', 32: 'icons/icon32.png', 48: 'icons/icon48.png', 128: 'icons/icon128.png' }, 'manifest.icons: te same ścieżki 16 / 32 / 48 / 128');
  assertDeepEqual(man.action.default_icon, { 16: 'icons/icon16.png', 32: 'icons/icon32.png' }, 'action.default_icon: 16 i 32 (Chrome skaluje na HiDPI z 32)');
  assertDeepEqual(man.permissions, ['storage', 'activeTab', 'scripting', 'downloads', 'sidePanel', 'contextMenus'], 'uprawnienia bez zmian');
  const bg = read('background/background.js');
  assertTrue(/ANALYSIS_BADGE/.test(bg) && /setBadgeText/.test(read('background/badge.js')), 'plakietka z 1.4.0 (ANALYSIS_BADGE, „JS off”) istnieje; od 1.7.0 rysuje ją jeden właściciel (background/badge.js, D-252)');
  assertTrue(!/icon/i.test((bg.match(/ANALYSIS_BADGE\s*=\s*\{[^}]*\}/) || [''])[0]), 'ikona i plakietka są niezależne: ANALYSIS_BADGE nie odwołuje się do plików ikon');

  suite('v1.6.4 — dokumentacja, kafelki CWS');
  const dec = read('docs/DECYZJE.md');
  for (const id of ['D-244', 'D-245', 'D-246', 'D-247', 'D-248', 'D-249', 'D-250']) assertTrue(dec.includes(`| ${id} |`), `DECYZJE.md: ${id}`);
  assertTrue(/IonScrape/.test(dec.split('| D-244 |')[1].split('\n')[0]) || /IonScrape/.test(dec.split('| D-246 |')[1].split('\n')[0]), 'DECYZJE.md: ocena odróżnialności od IonScrape');
  assertTrue(/akceptacj\w+ (należy|zostaje) do właściciela|decyzja właściciela/i.test(dec.split('| D-246 |')[1].split('\n')[0]), 'DECYZJE.md: akceptacja ikony zostawiona właścicielowi');
  const chk = read('docs/RECZNA-LISTA-KONTROLNA.md');
  assertTrue(/## 6o\. Nowe w v1\.6\.4/.test(chk) && /6o\.1/.test(chk) && /jasn\w+ i ciemn\w+ motyw|jasny.*ciemny/.test(chk.split('## 6o.')[1]), 'lista ręczna: sekcja 6o (ikona na prawdziwym pasku, jasny / ciemny motyw)');
  const readme = read('README.md');
  assertTrue(/Current version: 1\.\d+\.\d+/.test(readme) && /Aktualna wersja: 1\.\d+\.\d+/.test(readme), 'README: wersja (EN + PL; aktualną pilnuje v170.test.js)');
  assertTrue(/What’s new in 1\.6\.4/.test(readme) && /Nowości w 1\.6\.4/.test(readme), 'README: opis zmian 1.6.4 (EN + PL)');
  assertTrue(/ROADMAP|v1\.6\.4/.test(read('ROADMAP.md')) && /v1\.6\.4/.test(read('ROADMAP.md')), 'ROADMAP: wpis v1.6.4');
  assertTrue(/ION_CWS_ONLY/.test(read('scripts/make-cws-assets.js')), 'make-cws-assets.js: tryb ION_CWS_ONLY=promo (same kafelki)');
  for (const [f, w, h] of [['docs/cws/assets/promo-small-440x280.png', 440, 280], ['docs/cws/assets/promo-marquee-1400x560.png', 1400, 560]]) {
    const b = buf(f);
    assertTrue(b.readUInt32BE(16) === w && b.readUInt32BE(20) === h, `${f}: ${w}×${h}`);
  }
};
