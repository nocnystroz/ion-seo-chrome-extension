/*
 * Ion SEO — szybkie akcje w menu PPM ikony wtyczki (kontekst `action`), czysta logika
 * wspólna dla service workera (background/quickActions.js) i Ustawień (options/options.js).
 *
 * Użytkownik wybiera w Ustawieniach, które akcje pojawiają się w menu ikony
 * (settings.quickActions = lista id; domyślnie pusta — menu ikony bez zmian).
 * Każda akcja działa WYŁĄCZNIE na bieżącej karcie i jej witrynie / originie:
 *  - hard-reload    — przeładowanie z pominięciem cache (bez uprawnień);
 *  - clear-cache    — HTTP cache originu karty (opcjonalne browsingData);
 *  - clear-cookies  — ciasteczka serwisu karty z kopią do cofnięcia w storage.session
 *                     (ta sama co w zakładce Ciasteczka; opcjonalne cookies + zgoda na domenę);
 *  - clear-storage  — localStorage, IndexedDB, Cache Storage i Service Workery originu (browsingData);
 *  - unregister-sw  — wyrejestrowanie Service Workerów originu (grant activeTab z kliknięcia, bez uprawnień);
 *  - js-off         — przełącznik „Wyłącz JS na tej karcie” (opcjonalne DNR + zgoda na domenę);
 *  - open-psi       — PageSpeed Insights dla adresu karty (parametry-sekrety → [redacted]);
 *  - open-crux      — CrUX Vis dla originu karty.
 * Akcja modułu wyłączonego w Ustawieniach nie trafia do menu (uprawnienia takiego modułu są oddawane).
 *
 * Chrome pokazuje w menu ikony najwyżej 6 pozycji najwyższego poziomu (ACTION_MENU_TOP_LEVEL_LIMIT):
 * przy 7+ wybranych pierwsze 5 zostaje na górze, reszta trafia do podmenu „Więcej szybkich akcji”.
 * Bez DOM i bez wywołań chrome.* — działa w SW, na stronie Ustawień i w testach.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const TOP_LIMIT = 6; // chrome.contextMenus.ACTION_MENU_TOP_LEVEL_LIMIT
  const PREFIX = 'ion-seo-qa-';
  const MORE_ID = 'ion-seo-qa-more';
  const CONFIRM_MS = 5000;
  const PSI_URL = 'https://pagespeed.web.dev/report?url=';
  const CRUX_URL = 'https://cruxvis.withgoogle.com/#/?view=cwvsummary&identifier=origin&device=ALL&periodStart=0&periodEnd=-1&display=p75s&url=';

  // perm: opcjonalne uprawnienie API; hostAccess: prośba także o zgodę na domenę karty (cookies, DNR);
  // destructive: usuwa dane (potwierdzenie drugim kliknięciem, jeśli włączone); undo: kopia do cofnięcia.
  const ACTIONS = [
    { id: 'hard-reload', titleKey: 'qaHardReload', descKey: 'qaHardReloadDesc', module: null, perm: null },
    { id: 'clear-cache', titleKey: 'qaClearCache', descKey: 'qaClearCacheDesc', module: 'cache', perm: 'browsingData', destructive: true },
    { id: 'clear-cookies', titleKey: 'qaClearCookies', descKey: 'qaClearCookiesDesc', module: 'cookies', perm: 'cookies', hostAccess: true, destructive: true, undo: true },
    { id: 'clear-storage', titleKey: 'qaClearStorage', descKey: 'qaClearStorageDesc', module: 'cache', perm: 'browsingData', destructive: true },
    { id: 'unregister-sw', titleKey: 'qaUnregisterSw', descKey: 'qaUnregisterSwDesc', module: 'cache', perm: null, destructive: true },
    { id: 'js-off', titleKey: 'qaJsOff', descKey: 'qaJsOffDesc', module: 'devtools', perm: 'declarativeNetRequestWithHostAccess', hostAccess: true },
    { id: 'open-psi', titleKey: 'qaOpenPsi', descKey: 'qaOpenPsiDesc', module: 'perf', perm: null, external: true },
    { id: 'open-crux', titleKey: 'qaOpenCrux', descKey: 'qaOpenCruxDesc', module: 'perf', perm: null, external: true },
  ];
  const IDS = ACTIONS.map((a) => a.id);
  const byId = new Map(ACTIONS.map((a) => [a.id, a]));
  const MAX = ACTIONS.length;

  // Zapis z Ustawień / importu: tylko znane id, bez duplikatów, w kolejności ACTIONS (stała kolejność menu).
  function normalize(raw) {
    const set = new Set(Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : []);
    return IDS.filter((id) => set.has(id));
  }

  const moduleOn = (settings, a) => !a.module || !IonSEO.Modules || IonSEO.Modules.isOn(settings, a.module);

  // Id widoczne w menu: wybrane i należące do włączonego modułu.
  function enabled(settings) {
    return normalize(settings && settings.quickActions).filter((id) => moduleOn(settings, byId.get(id)));
  }

  // Układ menu ikony: ≤ 6 → wszystko na górze; 7+ → 5 na górze + podmenu „Więcej” z resztą.
  function layout(ids) {
    const list = normalize(ids);
    if (list.length <= TOP_LIMIT) return { top: list, more: [] };
    return { top: list.slice(0, TOP_LIMIT - 1), more: list.slice(TOP_LIMIT - 1) };
  }

  // Właściwości chrome.contextMenus.create dla akcji (bez tytułów — tłumaczy wołający).
  function menuItems(settings) {
    const { top, more } = layout(enabled(settings));
    const out = top.map((id) => ({ id: PREFIX + id, action: id, titleKey: byId.get(id).titleKey, contexts: ['action'] }));
    if (more.length) {
      out.push({ id: MORE_ID, titleKey: 'qaMore', contexts: ['action'] });
      for (const id of more) out.push({ id: PREFIX + id, action: id, parentId: MORE_ID, titleKey: byId.get(id).titleKey, contexts: ['action'] });
    }
    return out;
  }

  const actionOf = (menuItemId) => (typeof menuItemId === 'string' && menuItemId.startsWith(PREFIX) && byId.has(menuItemId.slice(PREFIX.length)) ? menuItemId.slice(PREFIX.length) : null);

  // Adres karty → {url, origin, host} tylko dla http(s); inaczej null (chrome://, Web Store, pliki).
  function target(url) {
    let u;
    try {
      u = new URL(String(url || ''));
    } catch {
      return null;
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return { url: u.href, origin: u.origin, host: u.hostname };
  }

  // Adres do zewnętrznego narzędzia: bez sekretów z zapytania (jak P.toolUrl w panelu, v1.7.2 F-08).
  function psiUrl(url) {
    const N = IonSEO.NetRecords;
    const clean = N ? N.redactUrl(url) : String(url || '').replace(/[?#].*$/, '');
    return PSI_URL + encodeURIComponent(clean);
  }
  function cruxUrl(url) {
    const tg = target(url);
    return tg ? CRUX_URL + encodeURIComponent(tg.origin) : null;
  }

  IonSEO.QuickActions = { TOP_LIMIT, PREFIX, MORE_ID, CONFIRM_MS, MAX, ACTIONS, IDS, byId: (id) => byId.get(id) || null, normalize, enabled, layout, menuItems, actionOf, target, psiUrl, cruxUrl };
})(typeof window !== 'undefined' ? window : self);
