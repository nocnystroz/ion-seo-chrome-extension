/*
 * content/selectorEngine.js (port z IonScrape) + Shadow DOM: selektor CSS
 * (#id → klasy → nth-of-type), XPath, zapis „host >>> element”, odrzucanie
 * klas hashowych. Strony budują shadow rooty przez attachShadow({mode:'open'}).
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { suite, assertEqual, assertTrue } = require('./helpers');

const ROOT = path.join(__dirname, '..');

// Ładuje skrypty W KONTEKŚCIE okna jsdom (window.eval) — jak executeScript.
function loadPage(html, build) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://przyklad.test/' });
  const w = dom.window;
  if (!w.CSS || !w.CSS.escape) w.CSS = { escape: (s) => String(s).replace(/([^\w-])/g, '\\$1') };
  if (build) build(w.document, w);
  w.eval(fs.readFileSync(path.join(ROOT, 'content/selectorEngine.js'), 'utf8'));
  return { w, doc: w.document, S: w.IonSEO.Selector };
}

module.exports = async function run() {
  suite('selectorEngine — CSS');
  {
    const { doc, S } = loadPage(`
      <header><h1 id="tytul">Tytuł</h1></header>
      <main><article class="post"><p>a</p><p class="lead intro">b</p><p>c</p></article>
      <div class="css-1x2y3z"><span>hash</span></div></main>`);
    assertEqual(S.getCssSelector(doc.getElementById('tytul')), '#tytul', 'unikalne #id ma pierwszeństwo');
    const lead = doc.querySelector('.lead');
    const leadSel = S.getCssSelector(lead);
    assertEqual(doc.querySelectorAll(leadSel).length, 1, 'selektor klasowy jest unikalny');
    assertTrue(doc.querySelector(leadSel) === lead, 'selektor wskazuje właściwy element');
    const third = doc.querySelectorAll('article p')[2];
    const thirdSel = S.getCssSelector(third);
    assertTrue(/nth-of-type\(3\)/.test(thirdSel) && doc.querySelector(thirdSel) === third, 'bez id/klas → nth-of-type');
    const span = doc.querySelector('.css-1x2y3z span');
    assertTrue(!/css-1x2y3z/.test(S.getCssSelector(span)), 'klasy hashowe (CSS-in-JS) pomijane');
    assertTrue(doc.querySelector(S.getCssSelector(span)) === span, 'mimo to selektor trafia w element');
  }

  suite('selectorEngine — XPath');
  {
    const { doc, S } = loadPage('<div><ul><li>1</li><li>2</li></ul><p id="x">p</p></div>');
    const li2 = doc.querySelectorAll('li')[1];
    const xp = S.getXPath(li2);
    assertEqual(xp, '/html[1]/body[1]/div[1]/ul[1]/li[2]', 'XPath ścieżką z indeksami');
    assertTrue(doc.evaluate(xp, doc, null, 9, null).singleNodeValue === li2, 'XPath odnajduje element (document.evaluate)');
    assertEqual(S.getXPath(doc.getElementById('x')), '//*[@id="x"]', 'XPath przez @id');
  }

  suite('selectorEngine — Shadow DOM (" >>> ")');
  {
    const { doc, S } = loadPage('<div id="app"><product-card></product-card><product-card></product-card></div>', (d) => {
      for (const host of d.querySelectorAll('product-card')) {
        const root = host.attachShadow({ mode: 'open' });
        root.innerHTML = '<div class="box"><h2 class="name">Nazwa</h2><a class="buy" href="/kup">Kup</a></div>';
      }
    });
    const host2 = doc.querySelectorAll('product-card')[1];
    const buy = host2.shadowRoot.querySelector('.buy');
    const sel = S.getCssSelector(buy);
    assertTrue(sel.includes(' >>> '), `selektor przez granicę shadow: ${sel}`);
    const found = S.querySelectorAllDeep(sel, doc);
    assertEqual(found.length, 1, 'querySelectorAllDeep: dokładnie jeden element');
    assertTrue(found[0] === buy, 'querySelectorAllDeep trafia w element z DRUGIEGO hosta');
    assertTrue(S.querySelectorDeep(sel) === buy, 'querySelectorDeep');
    assertEqual(S.getXPath(buy), null, 'XPath w Shadow DOM → null (nie przechodzi przez granicę)');
    assertTrue(S.containsDeep(host2, buy), 'containsDeep przez granicę shadow');
    assertTrue(S.composedParent(buy.parentElement) === host2, 'composedParent wspina się do hosta');
  }
};
