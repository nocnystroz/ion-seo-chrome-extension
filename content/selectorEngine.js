/*
 * Ion SEO — generator selektorów CSS/XPath dla wybranych elementów DOM.
 * Źródło: IonScrape (content/selectorEngine.js), 1:1 bez funkcji specyficznych
 * dla scrapera list (selektory powtarzalne, extractValue, podgląd HTML).
 * Kolejność prób dla CSS: #id (jeśli unikalny) -> stabilna kombinacja klas
 * -> ścieżka nth-of-type, z wczesnym wyjściem gdy prefiks jest już unikalny.
 *
 * SHADOW DOM (otwarty): zwykły selektor CSS nie przechodzi przez granicę
 * shadow root, więc selektor elementu wewnątrz shadow DOM serializujemy jako
 * łańcuch segmentów rozdzielonych " >>> " (konwencja znana m.in. z
 * Puppeteera): "selektor-hosta >>> selektor-w-shadow-root". Każdy segment
 * jest zwykłym CSS-em liczonym w obrębie JEDNEGO drzewa (dokumentu albo
 * shadow root), a querySelectorAllDeep/querySelectorDeep rozwiązują łańcuch
 * krok po kroku przez host.shadowRoot. Selektor bez " >>> " działa dokładnie
 * jak dotąd (document.querySelectorAll). Zamknięte shadow rooty
 * (mode:"closed") są z definicji niedostępne i pozostają nieobsługiwane.
 */
(function (global) {
  global.IonSEO = global.IonSEO || {};

  const SHADOW_SEP = ' >>> ';
  const SHADOW_SPLIT_RE = /\s*>>>\s*/;

  function isShadowRoot(node) {
    return !!node && node.nodeType === 11 && !!node.host;
  }

  function isDeep(selector) {
    return typeof selector === 'string' && selector.includes('>>>');
  }

  // Rodzic do budowania ścieżki: element albo shadow root (dla dzieci
  // najwyższego poziomu w shadow DOM, które nie mają parentElement).
  function parentForPath(node) {
    if (node.parentElement) return node.parentElement;
    return isShadowRoot(node.parentNode) ? node.parentNode : null;
  }

  // "Wspinaczka" w górę drzewa z przejściem przez granicę shadow (do hosta).
  function composedParent(node) {
    if (node.parentElement) return node.parentElement;
    const p = node.parentNode;
    return isShadowRoot(p) ? p.host : null;
  }

  // Czy `ancestor` zawiera `node`, także gdy `node` leży w (zagnieżdżonym)
  // shadow DOM potomka `ancestor`.
  function containsDeep(ancestor, node) {
    let n = node;
    while (n) {
      if (n === ancestor) return true;
      if (n.parentNode) n = isShadowRoot(n.parentNode) ? (n.parentNode === ancestor ? n.parentNode : n.parentNode.host) : n.parentNode;
      else n = null;
    }
    return false;
  }

  function queryAllIn(ctx, part) {
    if (part === ':scope') return ctx.nodeType === 1 ? [ctx] : [];
    return [...ctx.querySelectorAll(part)];
  }

  // Rozwiązuje selektor (także łańcuch " >>> ") od `root` (domyślnie
  // document). Rzuca wyjątkiem dla niepoprawnego CSS — jak querySelectorAll.
  function querySelectorAllDeep(selector, root) {
    const start = root || document;
    if (!isDeep(selector)) {
      if (selector === ':scope') return start.nodeType === 1 ? [start] : [];
      return [...start.querySelectorAll(selector)];
    }
    const parts = selector.split(SHADOW_SPLIT_RE).filter(Boolean);
    let contexts = [start];
    for (let i = 0; i < parts.length; i++) {
      const found = [];
      const seen = new Set();
      for (const ctx of contexts) {
        for (const el of queryAllIn(ctx, parts[i])) {
          if (!seen.has(el)) {
            seen.add(el);
            found.push(el);
          }
        }
      }
      if (i === parts.length - 1) return found;
      contexts = found.map((el) => el.shadowRoot).filter(Boolean);
      if (!contexts.length) return [];
    }
    return [];
  }

  function querySelectorDeep(selector, root) {
    const start = root || document;
    if (!isDeep(selector)) {
      if (selector === ':scope') return start.nodeType === 1 ? start : null;
      return start.querySelector(selector);
    }
    return querySelectorAllDeep(selector, start)[0] || null;
  }

  function isUnique(selector, root) {
    try {
      return (root || document).querySelectorAll(selector).length === 1;
    } catch {
      return false;
    }
  }

  // Odrzuca klasy generowane (hashowe / CSS-in-JS), np. "sc-a1b2c3", "css-9x8k2".
  function isStableClassName(cls) {
    if (!cls || cls.length <= 1) return false;
    const looksHashed = /\d/.test(cls) && /[a-z]/i.test(cls) && /^[a-z0-9_-]{6,}$/i.test(cls);
    const looksUtility = /^(col|row|mt|mb|pt|pb|p|m|w|h)-\d/.test(cls);
    if (looksHashed && !looksUtility) return false;
    return true;
  }

  function buildClassSelector(node) {
    const stable = [...(node.classList || [])].filter(isStableClassName);
    if (!stable.length) return null;
    return node.tagName.toLowerCase() + stable.map((c) => `.${CSS.escape(c)}`).join('');
  }

  // Selektor CSS w obrębie JEDNEGO drzewa (dokument albo shadow root).
  // `scope` = kontener (element) dla selektorów relatywnych, albo null.
  function cssInTree(el, scope, treeRoot) {
    // Skrót przez #id TYLKO dla selektorów niescope'owanych (pojedynczy,
    // "globalny" element, np. przycisk paginacji). Wewnątrz kontenera listy
    // (scope podany) strony bardzo często nadają unikalne id KAŻDEJ instancji
    // (np. id="product-1234"), więc użycie id złapałoby tylko JEDEN element
    // zamiast generalizować na całą listę — dlatego tu je pomijamy (tak samo
    // jak od zawsze robi to getXPath poniżej).
    if (!scope && el.id && isUnique(`#${CSS.escape(el.id)}`, treeRoot)) {
      return `#${CSS.escape(el.id)}`;
    }
    const uniqRoot = scope || treeRoot;
    const stopAt = scope || (treeRoot === document ? document.documentElement : treeRoot);
    const path = [];
    let node = el;

    while (node && node !== stopAt) {
      const parent = parentForPath(node);
      if (!parent) break;
      const classSel = buildClassSelector(node);
      if (classSel) {
        const candidate = [classSel, ...path].join(' > ');
        if (isUnique(candidate, uniqRoot)) return candidate;
      }
      let tag = node.tagName.toLowerCase();
      const sameTag = [...parent.children].filter((c) => c.tagName === node.tagName);
      if (sameTag.length > 1) {
        tag += `:nth-of-type(${sameTag.indexOf(node) + 1})`;
      }
      path.unshift(tag);
      const joined = path.join(' > ');
      if (isUnique(joined, uniqRoot)) return joined;
      node = parent;
    }
    return path.join(' > ');
  }

  function getCssSelector(el, root) {
    const scope = root && root !== document ? root : null;
    const tree = el.getRootNode ? el.getRootNode() : document;
    // Element w shadow DOM, a zakres (jeśli jest) leży poza tym shadow root:
    // selektor = (selektor hosta) >>> (selektor w shadow root).
    if (isShadowRoot(tree) && !(scope && scope.getRootNode && scope.getRootNode() === tree)) {
      const host = tree.host;
      const inner = cssInTree(el, null, tree);
      const hostSel = scope && host === scope ? ':scope' : getCssSelector(host, scope);
      return `${hostSel}${SHADOW_SEP}${inner}`;
    }
    return cssInTree(el, scope, tree && tree.nodeType === 9 ? tree : document);
  }

  // XPath nie przechodzi przez granicę shadow DOM — dla elementu w shadow
  // root (poza drzewem zakresu) zwracamy null, a UI zostaje przy CSS.
  function getXPath(el, root) {
    const tree = el.getRootNode ? el.getRootNode() : document;
    const scopeTree = root && root !== document && root.getRootNode ? root.getRootNode() : document;
    if (isShadowRoot(tree) && tree !== scopeTree) return null;
    if (el.id && !root) return `//*[@id="${el.id}"]`;
    const parts = [];
    let node = el;
    const stopAt = root && root !== document ? root : document;
    while (node && node.nodeType === 1 && node !== stopAt) {
      let i = 1;
      let sib = node.previousElementSibling;
      while (sib) {
        if (sib.nodeName === node.nodeName) i++;
        sib = sib.previousElementSibling;
      }
      parts.unshift(`${node.nodeName.toLowerCase()}[${i}]`);
      node = node.parentElement;
    }
    return (root && root !== document ? './' : '/') + parts.join('/');
  }

  global.IonSEO.Selector = {
    getCssSelector,
    getXPath,
    SHADOW_SEP,
    isShadowRoot,
    composedParent,
    containsDeep,
    querySelectorAllDeep,
    querySelectorDeep,
  };
})(typeof window !== 'undefined' ? window : self);
