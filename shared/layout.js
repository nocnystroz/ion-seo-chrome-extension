/*
 * Ion SEO — wspólny layout (header + ⤢ pełna karta + stopka) panelu i
 * ustawień. Źródło: IonScrape (shared/layout.js), napisy z shared/strings.js.
 *
 * IonLayout.init({title, fullscreenSearch}) zwraca <main>, do którego strona
 * wstawia treść. `fullscreenSearch` (może być async) zwraca query string dla
 * ⤢ — panel przekazuje tu ?tabId= karty docelowej, inaczej nowo otwarta karta
 * narzędzia stałaby się aktywną i narzędzie celowałoby samo w siebie.
 */
(function (global) {
  const t = (k, ...a) => (global.IonSEO && global.IonSEO.t ? global.IonSEO.t(k, ...a) : k);

  const TAB_MODE_BREAKPOINT = 650; // zgodne z @media (min-width:650px) w layout.css

  const LINKS = {
    coffee: 'https://buymeacoffee.com/m.slawinski',
    website: 'https://ion301.com/?utm_source=ion-seo&utm_medium=browser-extension-footer',
    linkedin: 'https://linkedin.com/in/michael301',
  };

  function buildHeader(title, isTab, fullscreenSearch, settingsButton) {
    const header = document.createElement('header');
    header.className = 'ion-header';

    const h1 = document.createElement('h1');
    h1.textContent = title;
    header.appendChild(h1);

    const tools = document.createElement('div');
    tools.className = 'ion-header-tools';
    header.appendChild(tools);

    // v1.0.1 (IA-06): ⚙ otwiera Ustawienia (chrome.runtime.openOptionsPage — bez uprawnień).
    if (settingsButton) {
      const gear = document.createElement('button');
      gear.type = 'button';
      gear.className = 'ion-header-btn ion-settings-btn';
      gear.title = t('settingsTitle');
      gear.setAttribute('aria-label', t('settingsTitle'));
      gear.textContent = '⚙';
      gear.addEventListener('click', () => chrome.runtime.openOptionsPage());
      tools.appendChild(gear);
    }

    if (!isTab) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ion-fullscreen-btn';
      btn.title = t('fullscreenTitle');
      btn.setAttribute('aria-label', t('fullscreenTitle'));
      btn.textContent = '⤢';
      btn.addEventListener('click', async () => {
        const path = location.pathname.replace(/^\//, '');
        const search = fullscreenSearch ? await fullscreenSearch() : location.search;
        chrome.tabs.create({ url: chrome.runtime.getURL(path) + (search || '') });
      });
      tools.appendChild(btn);
    }
    return header;
  }

  function link(href, text) {
    const a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = text;
    return a;
  }

  function buildFooter() {
    const footer = document.createElement('footer');
    footer.className = 'ion-footer';
    const p1 = document.createElement('p');
    p1.textContent = t('footerBuiltBy', new Date().getFullYear());
    const p2 = document.createElement('p');
    p2.className = 'ion-footer-links';
    p2.append(link(LINKS.coffee, t('footerCoffee')), link(LINKS.website, t('footerWebsite')), link(LINKS.linkedin, t('footerLinkedIn')));
    footer.append(p1, p2);
    return footer;
  }

  // v1.0.1 (A11-02): tryb ciemny — 'auto' wg prefers-color-scheme (śledzone na
  // żywo), 'light', 'dark'. CSS czyta html[data-theme="dark"]; podgląd SERP i
  // karta social zostają jasne (symulują Google/FB).
  let mq = null;
  function applyTheme(theme) {
    const root = document.documentElement;
    const media = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    const resolve = () => (theme === 'dark' || (theme !== 'light' && media && media.matches) ? 'dark' : 'light');
    root.dataset.theme = resolve();
    root.dataset.themePref = theme || 'auto';
    if (mq && mq.removeEventListener && mq.__ion) mq.removeEventListener('change', mq.__ion);
    mq = media;
    if (mq && mq.addEventListener) {
      mq.__ion = () => (root.dataset.theme = resolve());
      mq.addEventListener('change', mq.__ion);
    }
    return root.dataset.theme;
  }

  global.IonLayout = {
    LINKS,
    applyTheme,
    TAB_MODE_BREAKPOINT,
    init({ title = 'Ion SEO', fullscreenSearch = null, settingsButton = false } = {}) {
      const isTab = window.innerWidth > TAB_MODE_BREAKPOINT;
      document.body.classList.toggle('ion-tab-mode', isTab);

      const old = document.querySelector('.ion-page');
      if (old) old.remove();

      const page = document.createElement('div');
      page.className = 'ion-page';
      page.appendChild(buildHeader(title, isTab, fullscreenSearch, settingsButton));

      const main = document.createElement('main');
      main.id = 'ion-main-slot';
      page.appendChild(main);

      page.appendChild(buildFooter());
      document.body.appendChild(page);
      return main;
    },
    isTabMode() {
      return window.innerWidth > TAB_MODE_BREAKPOINT;
    },
  };
})(window);
