/*
 * Ion SEO — nawigacja panelu v1.0.1 (UX-2, docs/UX-AUDYT.md „Aktualizacja:
 * mega menu / launcher”):
 *  - pasek stały: „☰ Narzędzia” · okruszek grupa › widok · ↻ analiza · paleta;
 *  - mega menu = nakładka na cały panel (role=dialog, fokus uwięziony, Esc):
 *    wyszukiwarka (to samo co paleta Ctrl+K: widoki + polecenia, PL i EN),
 *    wiersze „Ostatnie” (3) i „Przypięte” (4, gwiazdka; storage.local), kafle
 *    w 5 sekcjach (shared/modules.js → GROUPS) z licznikiem problemów;
 *  - pod paskiem jeden rząd podzakładek bieżącej grupy (role=tablist);
 *  - pełna karta (≥ 650 px): te same grupy jako stały lewy pasek;
 *  - moduły wyłączone w Ustawieniach (UX-2b) znikają z menu, palety, zakładek;
 *  - tryb „tabs” (Ustawienia → Nawigacja) = dawne zakładki (fallback na jedną wersję).
 * Identyfikatory widoków (`view-*`) i zakładek (`tab-*`) bez zmian — PPM, linki
 * z Przeglądu i testy dalej wołają P.switchView(view).
 * Polecenia palety: lokalne (DOM karty / panel) są wykonywane; sieciowe tylko
 * przewijają i ustawiają fokus na przycisku — żądanie zawsze po geście na nim
 * (D-32/D-44/D-60).
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state } = P;
  const M = IonSEO.Modules;

  // view → [ikona, klucz nazwy, klucz opisu kafla]
  const VIEW_META = {
    overview: ['overview', 'tabOverview', 'tileOverview'],
    audit: ['audit', 'tabAudit', 'tileAudit'],
    headings: ['headings', 'tabHeadings', 'tileHeadings'],
    content: ['content', 'tabContent', 'tileContent'],
    links: ['links', 'tabLinks', 'tileLinks'],
    images: ['images', 'tabImages', 'tileImages'],
    schema: ['schema', 'tabSchema', 'tileSchema'],
    indexing: ['indexing', 'tabIndexing', 'tileIndexing'],
    http: ['http', 'tabHttp', 'tileHttp'],
    render: ['render', 'tabRender', 'tileRender'],
    perf: ['perf', 'tabPerf', 'tilePerf'],
    resources: ['resources', 'tabResources', 'tileResources'],
    cache: ['cache', 'tabCache', 'tileCache'],
    cookies: ['cookies', 'tabCookies', 'tileCookies'],
    har: ['har', 'tabHar', 'tileHar'],
    privacy: ['privacy', 'tabPrivacy', 'tilePrivacy'],
    network: ['network', 'tabNetwork', 'tileNetwork'],
    tools: ['tools', 'tabTools', 'tileTools'],
    element: ['element', 'tabElement', 'tileElement'],
    serp: ['serp', 'tabSerp', 'tileSerp'],
    batch: ['batch', 'tabBatch', 'tileBatch'],
    report: ['report', 'tabReport', 'tileReport'],
  };
  P.VIEW_META = VIEW_META;

  // Polecenia palety: [id przycisku, widok, lokalne?]. Nazwa = napis przycisku.
  const COMMANDS = [
    ['btn-analyze', 'overview', true],
    ['btn-headings-highlight', 'headings', true],
    ['btn-links-highlight', 'links', true],
    ['btn-lst-run', 'links', false],
    ['btn-md-copy', 'content', true],
    ['btn-rich-visible', 'schema', true],
    ['btn-http-check', 'http', false],
    ['btn-sitemap-check', 'indexing', false],
    ['btn-ssr-run', 'render', false],
    ['btn-ssr-second', 'render', false],
    ['btn-ssr-sandbox', 'render', false],
    ['btn-perf-measure', 'perf', true],
    ['btn-res-scan', 'resources', true],
    ['btn-cache-headers', 'cache', false],
    ['btn-cache-reload', 'cache', false],
    ['btn-cache-sw', 'cache', true],
    ['btn-cki-read', 'cookies', true],
    ['btn-har-record', 'har', false],
    ['btn-cache-wr', 'cache', false],
    ['btn-prv-run', 'privacy', true],
    ['btn-prv-policy', 'privacy', false],
    ['btn-tst-before', 'privacy', true],
    ['btn-prv-report-open', 'privacy', true],
    ['btn-jsoff', 'tools', false],
    ['btn-net-analyze', 'network', false],
    ['btn-net-record', 'network', false],
    ['btn-tools-css', 'tools', true],
    ['btn-tools-outline', 'tools', true],
    ['btn-tools-info', 'tools', true],
    ['btn-serp-scan', 'serp', true],
    ['btn-pick', 'element', true],
    ['btn-report-open', 'report', true],
    ['btn-snap-save', 'report', true],
  ];

  // Część analizy (P.allFindings → module) → widok z odznaką (MS-05).
  const FINDING_VIEW = { meta: 'overview', url: 'overview', headings: 'headings', links: 'links', images: 'images', schema: 'schema', rich: 'schema', social: 'schema', indexing: 'indexing', canonical: 'indexing', hreflang: 'indexing', http: 'http', hops: 'http', a11y: 'audit', resources: 'resources', cache: 'cache', cookies: 'cookies' };

  const settings = () => state.settings || P.Storage.DEFAULT_SETTINGS;
  P.viewEnabled = (view) => M.viewOn(settings(), view);
  const groupOf = (view) => M.GROUPS.find((g) => g.views.includes(view)) || M.GROUPS[0];
  const label = (view) => t(VIEW_META[view][1]);
  const stripEmoji = (s) => String(s).replace(/^[^\p{L}\p{N}]+\s*/u, '');

  let nav = { recent: [], pinned: [] };
  let lastFocus = null;
  let activeIndex = -1;

  // ---------- odznaki problemów ----------
  function badges() {
    const out = {};
    for (const f of P.allFindings(state.analysis)) {
      const v = FINDING_VIEW[f.module];
      if (!v) continue;
      const b = (out[v] = out[v] || { error: 0, warning: 0 });
      if (f.severity === 'error') b.error++;
      else if (f.severity === 'warning') b.warning++;
    }
    return out;
  }

  function badgeEl(b) {
    if (!b || (!b.error && !b.warning)) return null;
    const n = b.error || b.warning;
    const el = P.el('span', `ion-nav-badge ${b.error ? 'err' : 'warn'}`, String(n));
    el.title = b.error ? t('navBadgeErrors', b.error) : t('navBadgeWarnings', b.warning);
    el.setAttribute('aria-label', el.title);
    return el;
  }

  // ---------- kafle i wyniki wyszukiwania ----------
  function tile(view, b, { compact = false } = {}) {
    const [icon, , descKey] = VIEW_META[view];
    const row = P.el('div', `ion-tile${compact ? ' compact' : ''}${state.view === view ? ' current' : ''}`);
    const btn = P.el('button', 'ion-tile-main');
    btn.type = 'button';
    btn.dataset.tile = view;
    btn.setAttribute('role', 'option');
    btn.title = `${label(view)} — ${t(descKey)}`; // opis bywa ucięty (2 linie) w wąskim panelu
    btn.appendChild(IonSEO.Icons.svg(icon, compact ? 16 : 20));
    const txt = P.el('span', 'ion-tile-text');
    txt.appendChild(P.el('span', 'ion-tile-name', label(view)));
    if (!compact) txt.appendChild(P.el('span', 'ion-tile-desc', t(descKey)));
    btn.appendChild(txt);
    const be = badgeEl(b);
    if (be) btn.appendChild(be);
    btn.addEventListener('click', () => choose({ view }));
    row.appendChild(btn);
    if (!compact) {
      const pinned = nav.pinned.includes(view);
      const pin = P.el('button', `ion-tile-pin${pinned ? ' on' : ''}`);
      pin.type = 'button';
      pin.appendChild(IonSEO.Icons.svg('star', 14));
      pin.setAttribute('aria-pressed', pinned ? 'true' : 'false');
      pin.setAttribute('aria-label', t(pinned ? 'navUnpin' : 'navPin', label(view)));
      pin.title = pin.getAttribute('aria-label');
      pin.addEventListener('click', () => togglePin(view));
      row.appendChild(pin);
    }
    return row;
  }

  function commandEntries() {
    return COMMANDS.filter(([id, view]) => P.viewEnabled(view) && document.getElementById(id)).map(([id, view, local]) => {
      const btn = document.getElementById(id);
      const key = btn.dataset.str;
      return { id, view, local, text: stripEmoji(btn.textContent || t(key)), alt: key ? [IonSEO.STR.pl[key], IonSEO.STR.en[key]].map(stripEmoji).join(' ') : '' };
    });
  }

  const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/ł/g, 'l');
  function matches(q, ...texts) {
    const words = norm(q).split(/\s+/).filter(Boolean);
    const hay = norm(texts.join(' '));
    return words.every((w) => hay.includes(w));
  }

  function renderLauncher() {
    const box = els.launcherResults;
    box.textContent = '';
    activeIndex = -1;
    const q = els.launcherSearch.value.trim();
    const b = badges();
    const enabled = M.enabledViews(settings());
    if (q) {
      const views = enabled.filter((v) => matches(q, label(v), t(VIEW_META[v][2]), IonSEO.STR.pl[VIEW_META[v][1]], IonSEO.STR.en[VIEW_META[v][1]], IonSEO.STR.pl[VIEW_META[v][2]], IonSEO.STR.en[VIEW_META[v][2]]));
      const cmds = commandEntries().filter((c) => matches(q, c.text, c.alt, label(c.view)));
      if (views.length) {
        box.appendChild(P.el('div', 'ion-launcher-sec', t('launcherViews')));
        const grid = P.el('div', 'ion-tiles');
        for (const v of views) grid.appendChild(tile(v, b[v]));
        box.appendChild(grid);
      }
      if (cmds.length) {
        box.appendChild(P.el('div', 'ion-launcher-sec', t('launcherCommands')));
        const list = P.el('div', 'ion-cmds');
        for (const c of cmds) {
          const btn = P.el('button', 'ion-cmd');
          btn.type = 'button';
          btn.setAttribute('role', 'option');
          btn.dataset.cmd = c.id;
          btn.appendChild(P.el('span', 'ion-cmd-name', c.text));
          btn.appendChild(P.el('span', 'ion-cmd-where', `${label(c.view)}${c.local ? '' : ` · ${t('launcherCmdGoto')}`}`));
          btn.addEventListener('click', () => choose({ command: c }));
          list.appendChild(btn);
        }
        box.appendChild(list);
      }
      if (!views.length && !cmds.length) box.appendChild(P.el('p', 'ion-muted', t('launcherNoResults', q)));
      return;
    }
    const quick = [['launcherPinned', nav.pinned], ['launcherRecent', nav.recent]];
    for (const [key, list] of quick) {
      const items = list.filter((v) => enabled.includes(v));
      if (!items.length) continue;
      box.appendChild(P.el('div', 'ion-launcher-sec', t(key)));
      const row = P.el('div', 'ion-tiles compact');
      for (const v of items) row.appendChild(tile(v, b[v], { compact: true }));
      box.appendChild(row);
    }
    // Grupy jako akordeon (<details>): w bardzo wąskim panelu (< 320 px) otwarta
    // tylko grupa bieżącego widoku — prosta lista jednokolumnowa zamiast kafli.
    const narrow = P.launcherNarrow();
    const current = groupOf(state.view);
    for (const g of M.GROUPS) {
      const views = g.views.filter((v) => enabled.includes(v));
      if (!views.length) continue;
      const det = P.el('details', 'ion-launcher-group');
      det.open = !narrow || g === current;
      const sum = P.el('summary', 'ion-launcher-sec', t(g.labelKey));
      det.appendChild(sum);
      const grid = P.el('div', 'ion-tiles');
      for (const v of views) grid.appendChild(tile(v, b[v]));
      det.appendChild(grid);
      box.appendChild(det);
    }
  }

  P.launcherNarrow = () => (typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 319px)').matches : false);

  function options() {
    // Tylko widoczne (zwinięta grupa akordeonu nie bierze udziału w ↑/↓).
    return [...els.launcherResults.querySelectorAll('[role="option"]')].filter((o) => !o.closest('details:not([open])'));
  }

  function setActive(i) {
    const opts = options();
    if (!opts.length) return;
    activeIndex = (i + opts.length) % opts.length;
    opts.forEach((o, k) => o.classList.toggle('active', k === activeIndex));
    const cur = opts[activeIndex];
    if (!cur.id) cur.id = `launcher-opt-${activeIndex}`;
    els.launcherSearch.setAttribute('aria-activedescendant', cur.id);
    if (cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' });
  }

  // ---------- otwieranie / zamykanie ----------
  P.openLauncher = function openLauncher({ query = '' } = {}) {
    // Stan „brak dostępu” omija menu (jeden ekran z „Zezwól”, ON-01).
    if (document.body.classList.contains('ion-no-access')) return false;
    lastFocus = document.activeElement;
    els.launcherSearch.value = query;
    renderLauncher();
    P.show(els.launcher, true);
    document.body.classList.add('ion-launcher-open');
    els.btnLauncher.setAttribute('aria-expanded', 'true');
    els.launcherSearch.focus();
    return true;
  };

  P.closeLauncher = function closeLauncher({ restoreFocus = true } = {}) {
    if (els.launcher.classList.contains('ion-hidden')) return false;
    P.show(els.launcher, false);
    document.body.classList.remove('ion-launcher-open');
    els.btnLauncher.setAttribute('aria-expanded', 'false');
    els.launcherSearch.removeAttribute('aria-activedescendant');
    if (restoreFocus) (lastFocus && lastFocus.isConnected ? lastFocus : els.btnLauncher).focus();
    return true;
  };

  P.launcherOpen = () => !!els.launcher && !els.launcher.classList.contains('ion-hidden');

  function choose({ view, command }) {
    P.closeLauncher({ restoreFocus: false });
    if (command) return runCommand(command);
    P.switchView(view);
    const panel = document.getElementById(`view-${view}`);
    const focusTarget = (els.navSub && els.navSub.querySelector('[aria-selected="true"]')) || panel;
    if (focusTarget && focusTarget.focus) focusTarget.focus();
    return view;
  }

  function runCommand(c) {
    P.switchView(c.view);
    const btn = document.getElementById(c.id);
    if (!btn) return null;
    if (btn.scrollIntoView) btn.scrollIntoView({ block: 'center' });
    btn.focus();
    btn.classList.remove('ion-flash');
    void btn.offsetWidth;
    btn.classList.add('ion-flash');
    if (c.local && !btn.disabled && !btn.classList.contains('ion-hidden')) btn.click();
    return c.id;
  }
  P.runPaletteCommand = (id) => {
    const c = commandEntries().find((x) => x.id === id);
    return c ? runCommand(c) : null;
  };

  async function togglePin(view) {
    nav = await P.Storage.updateNav((n) => {
      const pinned = n.pinned.includes(view) ? n.pinned.filter((v) => v !== view) : [view].concat(n.pinned).slice(0, P.Storage.NAV_PINNED);
      return Object.assign({}, n, { pinned });
    });
    renderLauncher();
    const btn = els.launcherResults.querySelector(`[data-tile="${view}"]`);
    const pin = btn && btn.parentElement.querySelector('.ion-tile-pin');
    if (pin) pin.focus();
  }

  // ---------- pasek, okruszek, podzakładki, pasek boczny ----------
  function renderCrumb() {
    const c = els.navCrumb;
    if (!c) return;
    c.textContent = '';
    const g = groupOf(state.view);
    c.appendChild(P.el('span', 'ion-crumb-group', t(g.labelKey)));
    c.appendChild(P.el('span', 'ion-crumb-sep', ' › '));
    c.appendChild(P.el('strong', 'ion-crumb-view', VIEW_META[state.view] ? label(state.view) : state.view));
  }

  function renderSubnav() {
    const box = els.navSub;
    if (!box) return;
    box.textContent = '';
    const g = groupOf(state.view);
    const views = g.views.filter(P.viewEnabled);
    const b = badges();
    const tabs = [];
    for (const v of views) {
      const btn = P.el('button', `ion-subtab${v === state.view ? ' active' : ''}`);
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.id = `subtab-${v}`;
      btn.dataset.subview = v;
      btn.setAttribute('aria-selected', v === state.view ? 'true' : 'false');
      btn.setAttribute('aria-controls', `view-${v}`);
      btn.tabIndex = v === state.view ? 0 : -1;
      btn.appendChild(P.el('span', null, label(v)));
      const be = badgeEl(b[v]);
      if (be) btn.appendChild(be);
      btn.addEventListener('click', () => P.switchView(v));
      btn.addEventListener('keydown', (e) => {
        const i = tabs.indexOf(btn);
        const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        const target = tabs[(next + tabs.length) % tabs.length];
        P.switchView(target.dataset.subview);
        const again = box.querySelector(`[data-subview="${target.dataset.subview}"]`);
        if (again) again.focus();
      });
      tabs.push(btn);
      box.appendChild(btn);
    }
    P.show(box, views.length > 1);
  }

  function renderSide() {
    const box = els.navSide;
    if (!box) return;
    box.textContent = '';
    const b = badges();
    for (const g of M.GROUPS) {
      const views = g.views.filter(P.viewEnabled);
      if (!views.length) continue;
      const sec = P.el('div', 'ion-side-group');
      sec.appendChild(P.el('div', 'ion-side-title', t(g.labelKey)));
      for (const v of views) {
        const btn = P.el('button', `ion-side-item${v === state.view ? ' active' : ''}`);
        btn.type = 'button';
        btn.dataset.side = v;
        if (v === state.view) btn.setAttribute('aria-current', 'page');
        btn.appendChild(IonSEO.Icons.svg(VIEW_META[v][0], 16));
        btn.appendChild(P.el('span', null, label(v)));
        const be = badgeEl(b[v]);
        if (be) btn.appendChild(be);
        btn.addEventListener('click', () => P.switchView(v));
        sec.appendChild(btn);
      }
      box.appendChild(sec);
    }
  }

  // Wołane z P.switchView (core.js) i po każdej analizie (odznaki).
  P.refreshNav = function refreshNav() {
    if (!els.navBar) return;
    renderCrumb();
    renderSubnav();
    renderSide();
    // ARIA: bieżący panel nazwany przez swoją podzakładkę (albo etykietą, gdy grupa ma jeden widok).
    const panel = document.getElementById(`view-${state.view}`);
    if (panel && VIEW_META[state.view]) {
      const st = els.navSub && !els.navSub.classList.contains('ion-hidden') ? els.navSub.querySelector(`#subtab-${state.view}`) : null;
      if (st) {
        panel.setAttribute('aria-labelledby', st.id);
        panel.removeAttribute('aria-label');
      } else {
        panel.removeAttribute('aria-labelledby');
        panel.setAttribute('aria-label', label(state.view));
      }
    }
    if (P.launcherOpen()) renderLauncher();
    if (P.enhanceCards) P.enhanceCards(state.view); // IA-04
  };

  P.rememberView = function rememberView(view) {
    if (!VIEW_META[view]) return;
    nav = Object.assign({}, nav, { recent: [view].concat(nav.recent.filter((v) => v !== view)).slice(0, P.Storage.NAV_RECENT) });
    P.Storage.updateNav((n) => Object.assign({}, n, { recent: [view].concat(n.recent.filter((v) => v !== view)).slice(0, P.Storage.NAV_RECENT) }));
  };

  // Tryb nawigacji i moduły z Ustawień (także po zmianie w opcjach).
  // v1.2.0 (D-122): tryb „Zakładki” usunięty — zawsze menu narzędzi.
  P.applyNavMode = function applyNavMode() {
    document.body.classList.add('ion-ui-launcher');
    if (!P.viewEnabled(state.view)) P.switchView('overview');
    else P.refreshNav();
  };

  // ---------- klawiatura ----------
  function trapFocus(e) {
    if (e.key !== 'Tab' || !P.launcherOpen()) return;
    const f = [...els.launcher.querySelectorAll('button, input')].filter((n) => !n.disabled && n.offsetParent !== null);
    const all = f.length ? f : [els.launcherSearch];
    const first = all[0];
    const last = all[all.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  const typing = (el) => !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);

  function onGlobalKey(e) {
    if (P.launcherOpen()) {
      if (e.key === 'Escape') {
        e.preventDefault();
        P.closeLauncher();
      } else trapFocus(e);
      return;
    }
    if (!document.getElementById('nav-bar')) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      P.openLauncher();
    } else if (e.key === '/' && !typing(e.target) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      P.openLauncher();
    } else if (e.altKey && !e.ctrlKey && !e.metaKey && /^[1-5]$/.test(e.key)) {
      const g = M.GROUPS[parseInt(e.key, 10) - 1];
      const v = g && g.views.find(P.viewEnabled);
      if (v) {
        e.preventDefault();
        P.switchView(v);
      }
    }
  }

  P.bindLauncherEvents = async function bindLauncherEvents() {
    Object.assign(els, {
      navBar: P.qs('#nav-bar'),
      navCrumb: P.qs('#nav-crumb'),
      navSub: P.qs('#nav-sub'),
      navSide: P.qs('#nav-side'),
      btnLauncher: P.qs('#btn-launcher'),
      btnNavAnalyze: P.qs('#btn-nav-analyze'),
      btnNavPalette: P.qs('#btn-nav-palette'),
      launcher: P.qs('#launcher'),
      launcherSearch: P.qs('#launcher-search'),
      launcherResults: P.qs('#launcher-results'),
      btnLauncherClose: P.qs('#btn-launcher-close'),
    });
    nav = await P.Storage.getNav();
    els.btnNavAnalyze.appendChild(IonSEO.Icons.svg('refresh', 16));
    els.btnNavPalette.appendChild(IonSEO.Icons.svg('search', 16));
    els.btnNavPalette.appendChild(P.el('kbd', 'ion-kbd', 'Ctrl K'));
    els.btnLauncher.addEventListener('click', () => (P.launcherOpen() ? P.closeLauncher() : P.openLauncher()));
    els.btnLauncherClose.addEventListener('click', () => P.closeLauncher());
    els.btnNavPalette.addEventListener('click', () => P.openLauncher());
    P.bindBusy(els.btnNavAnalyze, () => P.analyze());
    els.launcherSearch.addEventListener('input', renderLauncher);
    els.launcherSearch.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setActive(activeIndex + (e.key === 'ArrowDown' ? 1 : -1));
      } else if (e.key === 'Enter') {
        const opts = options();
        const cur = opts[activeIndex >= 0 ? activeIndex : 0];
        if (cur) {
          e.preventDefault();
          cur.click();
        }
      }
    });
    // Klik w tło nakładki (poza kartą menu) zamyka.
    els.launcher.addEventListener('click', (e) => {
      if (e.target === els.launcher) P.closeLauncher();
    });
    document.addEventListener('keydown', onGlobalKey);
    P.applyNavMode();
  };
})();
