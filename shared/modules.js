/*
 * Ion SEO — moduły funkcji (v1.0.1, UX-2b): JEDNO źródło prawdy dla
 * nawigacji panelu (mega menu, zakładki, paleta Ctrl+K), menu PPM
 * (background/contextMenu.js), wstrzykiwania skryptów modułów i Ustawień.
 *
 * Moduł = grupa widoków panelu (identyfikatory `view-*` bez zmian), pozycje
 * PPM (`kind` z contextMenu.js), opcjonalne uprawnienia, które moduł używa
 * (zwracane przez permissions.remove po wyłączeniu), oraz klucz opisu
 * zachowań (np. hooki sieci w stronie). `locked` — nie da się wyłączyć
 * (Przegląd; Element = cel akcji PPM „Wskaż element”, „Sprawdź link/obraz”).
 *
 * Grupy mega menu (sekcje kafli) są niezależne od modułów: kafel należy do
 * jednej sekcji i jednego modułu.
 *
 * Stan: ionseo_settings.modules = { [id]: false } — zapisujemy tylko
 * wyłączone (domyślnie wszystko włączone). Bez DOM — działa w SW i w panelu.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const MODULES = [
    { id: 'overview', labelKey: 'modOverview', descKey: 'modOverviewDesc', views: ['overview'], menus: ['analyze-page'], locked: true },
    { id: 'element', labelKey: 'modElement', descKey: 'modElementDesc', views: ['element'], menus: ['pick', 'check-link', 'check-image'], locked: true },
    { id: 'content', labelKey: 'modContent', descKey: 'modContentDesc', views: ['headings', 'content', 'links', 'images'], menus: ['ngrams-selection', 'analyze-selection'] },
    { id: 'schema', labelKey: 'modSchema', descKey: 'modSchemaDesc', views: ['schema'], menus: [] },
    { id: 'indexing', labelKey: 'modIndexing', descKey: 'modIndexingDesc', views: ['indexing', 'http', 'batch'], menus: ['trace-link'], permissions: ['webRequest'] },
    // v1.4.0: „jak Googlebot” w SSR vs CSR podmienia User-Agent regułą DNR (F-HTTP-07, opcjonalne uprawnienie).
    { id: 'ssr', labelKey: 'modSsr', descKey: 'modSsrDesc', views: ['render'], menus: ['ssr-element'], permissions: ['declarativeNetRequestWithHostAccess'] },
    { id: 'ajax', labelKey: 'modAjax', descKey: 'modAjaxDesc', views: ['network'], menus: ['element-source'] },
    { id: 'perf', labelKey: 'modPerf', descKey: 'modPerfDesc', views: ['perf'], menus: [] },
    // v1.1.0: zasoby (F-RES), cache (F-CCH, opcjonalne browsingData), ciasteczka (F-CKI, opcjonalne cookies).
    { id: 'resources', labelKey: 'modResources', descKey: 'modResourcesDesc', views: ['resources'], menus: [] },
    // v1.2.0: Cache czyta też nagłówki wszystkich zasobów przez webRequest (tryb zaawansowany, F-CCH-01).
    { id: 'cache', labelKey: 'modCache', descKey: 'modCacheDesc', views: ['cache'], menus: [], permissions: ['browsingData', 'webRequest'] },
    { id: 'cookies', labelKey: 'modCookies', descKey: 'modCookiesDesc', views: ['cookies'], menus: [], permissions: ['cookies'] },
    // v1.2.0: HAR 1.2 (F-HAR-01…04; pełne nagłówki z webRequest w trybie zaawansowanym) i Prywatność / RODO (F-GDPR-01, 05–09).
    { id: 'har', labelKey: 'modHar', descKey: 'modHarDesc', views: ['har'], menus: [], permissions: ['webRequest'] },
    // v1.9.0: Technologie — własne reguły i opcjonalnie baza pobrana na kliknięcie; bez uprawnień.
    { id: 'tech', labelKey: 'modTech', descKey: 'modTechDesc', views: ['tech'], menus: ['tech'] },
    { id: 'privacy', labelKey: 'modPrivacy', descKey: 'modPrivacyDesc', views: ['privacy'], menus: [] },
    { id: 'audit', labelKey: 'modAudit', descKey: 'modAuditDesc', views: ['audit', 'report'], menus: [] },
    // v1.4.0: SERP Google (F-SERP-01/02) — odczyt widocznych wyników, bez uprawnień i bez żądań.
    { id: 'serp', labelKey: 'modSerp', descKey: 'modSerpDesc', views: ['serp'], menus: [] },
    { id: 'devtools', labelKey: 'modDevtools', descKey: 'modDevtoolsDesc', views: ['tools'], menus: [], permissions: ['declarativeNetRequestWithHostAccess'] },
  ];

  // Sekcje mega menu (kolejność kafli = kolejność w `views`). Ikony: shared/icons.js.
  const GROUPS = [
    { id: 'g-overview', labelKey: 'grpOverview', views: ['overview', 'audit'] },
    { id: 'g-content', labelKey: 'grpContent', views: ['headings', 'content', 'links', 'images', 'schema'] },
    { id: 'g-indexing', labelKey: 'grpIndexing', views: ['indexing', 'http', 'render'] },
    { id: 'g-tech', labelKey: 'grpTech', views: ['perf', 'resources', 'cache', 'network', 'har', 'tools', 'tech'] },
    { id: 'g-work', labelKey: 'grpWork', views: ['element', 'cookies', 'privacy', 'serp', 'batch', 'report'] },
  ];

  // Presety w Ustawieniach: lista WŁĄCZONYCH modułów (zablokowane zawsze włączone).
  const PRESETS = {
    all: MODULES.map((m) => m.id),
    onpage: ['overview', 'element', 'content', 'schema', 'serp', 'audit'],
    technical: ['overview', 'element', 'tech', 'indexing', 'ssr', 'ajax', 'perf', 'resources', 'cache', 'cookies', 'har', 'privacy', 'audit', 'devtools'],
    minimal: ['overview', 'element'],
  };

  const byId = new Map(MODULES.map((m) => [m.id, m]));
  const viewModule = new Map();
  for (const m of MODULES) for (const v of m.views) viewModule.set(v, m.id);
  const menuModule = new Map();
  for (const m of MODULES) for (const k of m.menus) menuModule.set(k, m.id);

  // Wyłączone = jawne false w settings.modules (nieznane id ignorujemy).
  function normalize(raw) {
    const out = {};
    if (raw && typeof raw === 'object') for (const m of MODULES) if (!m.locked && raw[m.id] === false) out[m.id] = false;
    return out;
  }

  const isOn = (settings, id) => {
    const m = byId.get(id);
    if (!m) return true;
    if (m.locked) return true;
    const mods = (settings && settings.modules) || {};
    return mods[id] !== false;
  };

  const viewOn = (settings, view) => isOn(settings, viewModule.get(view));
  const menuOn = (settings, kind) => isOn(settings, menuModule.get(kind));
  const enabledViews = (settings) => GROUPS.flatMap((g) => g.views).filter((v) => viewOn(settings, v));

  // Preset → mapa settings.modules (tylko wyłączone).
  function fromPreset(name) {
    const on = new Set(PRESETS[name] || PRESETS.all);
    const out = {};
    for (const m of MODULES) if (!m.locked && !on.has(m.id)) out[m.id] = false;
    return out;
  }

  // Nazwa presetu pasującego do stanu albo 'custom'.
  function presetOf(settings) {
    const cur = JSON.stringify(normalize(settings && settings.modules));
    for (const name of Object.keys(PRESETS)) if (JSON.stringify(fromPreset(name)) === cur) return name;
    return 'custom';
  }

  // Opcjonalne uprawnienia, których żaden WŁĄCZONY moduł nie używa (do oddania).
  function unusedPermissions(settings) {
    const used = new Set();
    const all = new Set();
    for (const m of MODULES) for (const p of m.permissions || []) {
      all.add(p);
      if (isOn(settings, m.id)) used.add(p);
    }
    return [...all].filter((p) => !used.has(p));
  }

  IonSEO.Modules = { MODULES, GROUPS, PRESETS, byId: (id) => byId.get(id) || null, normalize, isOn, viewOn, menuOn, enabledViews, fromPreset, presetOf, unusedPermissions };
})(typeof window !== 'undefined' ? window : self);
