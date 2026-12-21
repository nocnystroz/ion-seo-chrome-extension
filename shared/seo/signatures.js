/*
 * Ion SEO — wykrywanie CMS, platform sklepowych i frameworków renderowania
 * (F-OVR-04). Działa na obiekcie Document (content script lub jsdom), bez
 * chrome.*. Content script w świecie ISOLATED NIE widzi zmiennych JS strony
 * (np. window.__NUXT__), więc wszystkie sygnatury opierają się na DOM:
 * meta generator, adresy skryptów i arkuszy, treść skryptów inline,
 * atrybuty i identyfikatory elementów.
 *
 * Sygnatury się starzeją (03-PLAN R10): każda ma datę ostatniej weryfikacji.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const VERIFIED = '2026-12';
  const MAX_INLINE_SCRIPTS = 200;
  const MAX_INLINE_CHARS = 4000;

  // test(sig) → tekst dowodu (string) albo null.
  const SIGNATURES = [
    { id: 'wordpress', name: 'WordPress', kind: 'cms', test: (s) => s.gen(/wordpress/) || s.asset(/\/wp-(content|includes)\//) },
    { id: 'woocommerce', name: 'WooCommerce', kind: 'shop', test: (s) => s.gen(/woocommerce/) || s.bodyClass(/\bwoocommerce\b/) || s.asset(/\/plugins\/woocommerce\//) },
    { id: 'shopify', name: 'Shopify', kind: 'shop', test: (s) => s.asset(/cdn\.shopify\.com|\/cdn\/shop\//) || s.inline(/\bShopify\.(theme|shop)\b/) },
    { id: 'prestashop', name: 'PrestaShop', kind: 'shop', test: (s) => s.gen(/prestashop/) || s.inline(/\bvar prestashop\s*=|\bprestashop\s*=\s*\{/) },
    { id: 'magento', name: 'Magento / Adobe Commerce', kind: 'shop', test: (s) => s.sel('script[type="text/x-magento-init"]') || s.asset(/\/static\/version\d+\/frontend\//) },
    { id: 'joomla', name: 'Joomla', kind: 'cms', test: (s) => s.gen(/joomla/) },
    { id: 'drupal', name: 'Drupal', kind: 'cms', test: (s) => s.gen(/drupal/) || s.sel('[data-drupal-selector]') || s.inline(/\bDrupal\.settings\b|drupal-settings-json/) },
    { id: 'wix', name: 'Wix', kind: 'cms', test: (s) => s.gen(/wix\.com/) || s.asset(/static\.wixstatic\.com|static\.parastorage\.com/) },
    { id: 'squarespace', name: 'Squarespace', kind: 'cms', test: (s) => s.gen(/squarespace/) || s.asset(/static1\.squarespace\.com/) },
    { id: 'webflow', name: 'Webflow', kind: 'cms', test: (s) => s.gen(/webflow/) || s.htmlAttr('data-wf-site') },
    { id: 'nextjs', name: 'Next.js', kind: 'framework', test: (s) => s.sel('script#__NEXT_DATA__') || s.inline(/self\.__next_f\.push/) || s.asset(/\/_next\/static\//) },
    { id: 'nuxt', name: 'Nuxt', kind: 'framework', test: (s) => s.sel('#__nuxt') || s.sel('script#__NUXT_DATA__') || s.inline(/window\.__NUXT__\s*=/) || s.asset(/\/_nuxt\//) },
    { id: 'gatsby', name: 'Gatsby', kind: 'framework', test: (s) => s.sel('#___gatsby') || s.gen(/gatsby/) },
    { id: 'remix', name: 'Remix / React Router', kind: 'framework', test: (s) => s.inline(/window\.__remixContext\s*=|window\.__reactRouterContext\s*=/) },
    { id: 'sveltekit', name: 'SvelteKit', kind: 'framework', test: (s) => s.sel('[data-sveltekit-preload-data],[data-sveltekit-reload]') || s.inline(/__sveltekit_[a-z0-9]+\s*=/) },
    { id: 'astro', name: 'Astro', kind: 'framework', test: (s) => s.sel('astro-island') || s.gen(/astro/) },
    { id: 'angular', name: 'Angular', kind: 'framework', test: (s) => s.attrAnywhere('ng-version') },
    { id: 'react', name: 'React', kind: 'framework', test: (s) => s.sel('[data-reactroot]') ? 'data-reactroot' : null },
    { id: 'vue', name: 'Vue', kind: 'framework', test: (s) => s.sel('[data-v-app]') || s.dataVAttr() },
  ];

  function collectSignals(doc) {
    const generators = [...doc.querySelectorAll('meta[name="generator" i]')].map((m) => String(m.getAttribute('content') || ''));
    const assets = [
      ...[...doc.querySelectorAll('script[src]')].map((e) => e.getAttribute('src')),
      ...[...doc.querySelectorAll('link[href]')].map((e) => e.getAttribute('href')),
    ].filter(Boolean);
    const inline = [];
    for (const sc of doc.querySelectorAll('script:not([src])')) {
      if (inline.length >= MAX_INLINE_SCRIPTS) break;
      inline.push(String(sc.textContent || '').slice(0, MAX_INLINE_CHARS));
    }
    const bodyClass = (doc.body && doc.body.getAttribute('class')) || '';
    const short = (v) => String(v).slice(0, 120);
    return {
      gen: (re) => {
        const g = generators.find((x) => re.test(x.toLowerCase()));
        return g ? `meta generator: ${short(g)}` : null;
      },
      asset: (re) => {
        const a = assets.find((x) => re.test(x));
        return a ? short(a) : null;
      },
      inline: (re) => {
        for (const text of inline) {
          const m = re.exec(text);
          if (m) return `inline script: ${short(m[0])}`;
        }
        return null;
      },
      bodyClass: (re) => (re.test(bodyClass) ? `body.class: ${short(bodyClass)}` : null),
      sel: (selector) => {
        try {
          return doc.querySelector(selector) ? selector : null;
        } catch {
          return null;
        }
      },
      htmlAttr: (name) => (doc.documentElement && doc.documentElement.hasAttribute(name) ? `<html ${name}>` : null),
      attrAnywhere: (name) => {
        const el = doc.querySelector(`[${name}]`);
        return el ? `${name}="${short(el.getAttribute(name))}"` : null;
      },
      // Scoped CSS Vue (data-v-xxxxxxxx) — sprawdzamy tylko pierwsze węzły.
      dataVAttr: () => {
        const els = doc.body ? doc.body.getElementsByTagName('*') : [];
        const n = Math.min(els.length, 2000);
        for (let i = 0; i < n; i++) {
          for (const a of els[i].attributes) if (/^data-v-[0-9a-f]{6,8}$/.test(a.name)) return a.name;
        }
        return null;
      },
    };
  }

  function detect(doc) {
    if (!doc || !doc.querySelectorAll) return [];
    const s = collectSignals(doc);
    const out = [];
    for (const sig of SIGNATURES) {
      let evidence = null;
      try {
        evidence = sig.test(s);
      } catch {
        evidence = null;
      }
      if (evidence) out.push({ id: sig.id, name: sig.name, kind: sig.kind, evidence: String(evidence) });
    }
    return out;
  }

  IonSEO.Signatures = { VERIFIED, SIGNATURES, detect };
})(typeof window !== 'undefined' ? window : self);
