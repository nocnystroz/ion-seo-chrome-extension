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
    issues: 'https://github.com/nocnystroz/ion-seo-chrome-extension/issues/new',
    contact: 'https://ion301.com/pl/kontakt/',
    reviews: 'https://chromewebstore.google.com/detail/ofombgfdaodchmafncopmjilokobnmod/reviews',
  };

  // v1.4.2 (D-161): logo ion301 wyłącznie z paczki (assets/brand/, ścieżka względna wobec
  // popup/ i options/ — obie strony leżą o jeden katalog niżej). Żadnych adresów zdalnych.
  const BRAND = {
    logo: '../assets/brand/ion301-logo.svg', // logo na ciemne tło (nagłówek)
    plate: '../assets/brand/ion301-logo-plate.svg', // logo na ciemnej „tabliczce” (jasne tła)
    alt: 'ion301',
  };

  function brandImg(src, cls) {
    const img = document.createElement('img');
    img.className = cls;
    img.src = src;
    img.alt = BRAND.alt;
    img.decoding = 'async';
    img.draggable = false;
    return img;
  }

  function buildHeader(title, isTab, fullscreenSearch, settingsButton) {
    const header = document.createElement('header');
    header.className = 'ion-header';

    const brand = document.createElement('div');
    brand.className = 'ion-header-brand';
    const sep = document.createElement('span');
    sep.className = 'ion-brand-sep';
    sep.setAttribute('aria-hidden', 'true');
    const h1 = document.createElement('h1');
    h1.textContent = title;
    brand.append(brandImg(BRAND.logo, 'ion-brand-logo'), sep, h1);
    header.appendChild(brand);

    const tools = document.createElement('div');
    tools.className = 'ion-header-tools';
    header.appendChild(tools);

    // v1.0.1 (IA-06): ⚙ otwiera Ustawienia (chrome.runtime.openOptionsPage — bez uprawnień).
    if (settingsButton) {
      const gear = document.createElement('button');
      gear.type = 'button';
      gear.className = 'ion-header-btn ion-settings-btn';
      gear.title = t('settingsTitle');
      gear.dataset.tip = 'tipSettingsBtn'; // v1.5.1 (D-191): podpowiedź „co się stanie” (shared/tooltip.js)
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
      btn.dataset.tip = 'tipFullscreen';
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

  // Zgłoszenie do autora: tylko wersja, przeglądarka i język — bez adresu sprawdzanej strony.
  function bugUrl() {
    const version = chrome.runtime.getManifest ? chrome.runtime.getManifest().version : '?';
    const browserName = (navigator.userAgent.match(/(?:Edg|OPR|Chrome)\/[\d.]+/) || ['?'])[0];
    const body = t('bugBody', version, browserName, document.documentElement.lang || '?');
    return `${LINKS.issues}?${new URLSearchParams({ title: t('bugTitle', version), body })}`;
  }

  // Nazwy języków zawsze w nich samych — żeby dało się wrócić z języka, którego się nie zna.
  const LANG_NAMES = [['en', 'English'], ['de', 'Deutsch'], ['es', 'Español'], ['fr', 'Français'], ['it', 'Italiano'], ['pl', 'Polski'], ['pt', 'Português (Brasil)']];

  function buildLangRow(onLangChange) {
    const row = document.createElement('p');
    row.className = 'ion-footer-lang';
    const select = document.createElement('select');
    select.id = 'lang-select';
    select.setAttribute('aria-label', t('optLangLabel'));
    for (const [code, name] of LANG_NAMES) {
      const o = document.createElement('option');
      o.value = code;
      o.textContent = `🌐 ${name}`;
      select.appendChild(o);
    }
    if (global.IonSEO && global.IonSEO.getLang) select.value = global.IonSEO.getLang();
    if (onLangChange) select.addEventListener('change', () => onLangChange(select.value));
    const status = document.createElement('span');
    status.id = 'lang-status';
    status.className = 'ion-muted';
    status.setAttribute('role', 'status');
    row.append(select, status);
    return row;
  }

  function buildFooter(onLangChange) {
    const footer = document.createElement('footer');
    footer.className = 'ion-footer';
    // v1.4.2 (D-161): logo ion301 nad podpisem — sam obraz (bez linku; linki stopki bez zmian, D-06).
    const p0 = document.createElement('p');
    p0.className = 'ion-footer-brand';
    p0.appendChild(brandImg(BRAND.plate, 'ion-brand-plate'));
    const p1 = document.createElement('p');
    p1.textContent = t('footerBuiltBy', new Date().getFullYear());
    const p2 = document.createElement('p');
    p2.className = 'ion-footer-links';
    p2.append(link(LINKS.coffee, t('footerCoffee')), link(LINKS.website, t('footerWebsite')), link(LINKS.linkedin, t('footerLinkedIn')));
    const p3 = document.createElement('p');
    p3.className = 'ion-footer-links ion-footer-report';
    const rate = link(LINKS.reviews, t('footerRate'));
    rate.addEventListener('click', () => global.IonSEO && global.IonSEO.Rating && global.IonSEO.Rating.rated());
    p3.append(rate, link(bugUrl(), t('footerBug')), link(LINKS.contact, t('footerContact')));
    footer.append(p0, p1, p2, p3, buildLangRow(onLangChange));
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
    bugUrl,
    BRAND,
    applyTheme,
    TAB_MODE_BREAKPOINT,
    init({ title = 'Ion SEO', fullscreenSearch = null, settingsButton = false, onLangChange = null } = {}) {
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

      page.appendChild(buildFooter(onLangChange));
      document.body.appendChild(page);
      return main;
    },
    isTabMode() {
      return window.innerWidth > TAB_MODE_BREAKPOINT;
    },
  };
})(window);
