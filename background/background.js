/*
 * Ion SEO — service worker (klasyczny, importScripts). Wzorzec: IonScrape
 * (background/background.js).
 *
 * Rola:
 * (1) otwieranie panelu bocznego WŁASNYM handlerem action.onClicked
 *     (setPanelBehavior({openPanelOnActionClick:false})) — przy
 *     openPanelOnActionClick:true Chrome sam konsumuje kliknięcie,
 *     action.onClicked nie wystrzeliwuje i NIE dostajemy grantu activeTab,
 *     a na nim opiera się jednorazowa analiza (decyzja Q1);
 * (2) SET_TARGET_TAB: panel jest związany z oknem, więc mówimy mu, którą
 *     kartę obsługuje (onActivated / onUpdated / kliknięcie ikony);
 * (3) proaktywne wstrzyknięcie content scriptu na domenach ze STAŁĄ zgodą
 *     (F-UI-06), żeby PPM „dla tego elementu” znało element od razu;
 * (4) menu PPM „Ion SEO ▸” (background/contextMenu.js);
 * (5) synchronizacja whitelisty z rzeczywistymi uprawnieniami Chrome;
 * (6) v0.3.0: „Przeładuj z nagrywaniem” (background/recorder.js);
 * (7) v0.6.0: tryb zaawansowany — webRequest (background/advanced.js), tylko
 *     gdy użytkownik dał opcjonalne uprawnienie w Ustawieniach;
 * (8) v1.0.1: skrót „Wskaż element” (commands) i moduły (shared/modules.js) —
 *     wyłączony moduł nie ma pozycji PPM, nagrywania ani nasłuchu ADV;
 * (9) v1.1.0: „Wyłącz JS na tej karcie” (background/jsOff.js, sesyjna reguła
 *     declarativeNetRequest; uprawnienie opcjonalne daje wyłącznie panel w geście);
 * (10) szybkie akcje w menu PPM ikony wybrane w Ustawieniach (background/quickActions.js) —
 *     prośba o opcjonalne uprawnienie w geście kliknięcia pozycji menu.
 *
 * Bez stanu w zmiennych (SW usypia): stan w chrome.storage. Listenery
 * rejestrowane synchronicznie na górze skryptu. Nigdy nie łączy się z serwerem.
 */
importScripts('../shared/messaging.js', '../shared/strings.js', '../shared/i18n/de.js', '../shared/i18n/fr.js', '../shared/i18n/es.js', '../shared/i18n/pt.js', '../shared/i18n/it.js', '../shared/permissions.js', '../shared/badge.js', '../shared/storage.js', '../shared/modules.js', '../shared/seo/redirectChain.js', '../shared/seo/netRecords.js', 'contextMenu.js', 'recorder.js', 'badge.js', 'advanced.js', 'harCapture.js', 'jsOff.js', '../shared/seo/thirdParty.js', '../shared/seo/cookies.js', '../shared/quickActions.js', 'quickActions.js', '../shared/seo/blockList.js', 'blocker.js');

const MSG = IonSEO.MSG;

// Kopia listy z popup/modules/core.js — test (background.test.js) pilnuje,
// że obie są identyczne. Kolejność ma znaczenie.
const CONTENT_FILES = [
  'shared/messaging.js',
  'shared/httpRead.js',
  'shared/seo/textStats.js',
  'shared/seo/signatures.js',
  'shared/seo/schema.js',
  'content/selectorEngine.js',
  'content/overlay.js',
  'content/highlighter.js',
  'content/pageScan.js',
  'content/rawFetch.js',
  'content/htmlSnapshot.js',
  'content/selection.js',
  'content/mutationLog.js',
  'content/devTools.js',
  'content/auditScan.js',
  'content/content.js',
];
IonSEO.CONTENT_FILES = CONTENT_FILES;

// v1.10.0: szerokie uprawnienia blokady (*.domena, wszystkie strony) NIE są zgodą na analizę — wstrzykujemy tylko,
// gdy zgoda dotyczy tej domeny (dokładny wzorzec albo wpis na liście zgód).
async function consentedOrigin(origin) {
  const all = await new Promise((r) => chrome.permissions.getAll((x) => r((void chrome.runtime.lastError, (x && x.origins) || []))));
  if (!all.some((o) => o.includes('*.') || o.includes('://*/'))) return true;
  if (all.includes(origin)) return true;
  const d = (await IonSEO.Storage.getDomains())[IonSEO.Permissions.hostnameFromOrigin(origin)];
  return !!(d && d.active);
}

async function injectIfApproved(tabId, url) {
  const origin = IonSEO.Permissions.originFromUrl(url);
  if (!origin) return false;
  if (!(await IonSEO.Permissions.contains([origin]))) return false;
  if (!(await consentedOrigin(origin))) return false;
  try {
    // allFrames: Chrome i tak wstrzyknie tylko do ramek z zatwierdzonych domen.
    await chrome.scripting.insertCSS({ target: { tabId, allFrames: true }, files: ['content/contentStyles.css'] });
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: CONTENT_FILES });
    return true;
  } catch (err) {
    // chrome://, Web Store itp. zawsze odrzucą wstrzyknięcie — to oczekiwane.
    console.debug('Ion SEO: pominięto wstrzyknięcie:', err && err.message);
    return false;
  }
}
IonSEO.injectIfApproved = injectIfApproved;

function notifyPanelAboutTab(tabId) {
  chrome.runtime.sendMessage({ type: MSG.SET_TARGET_TAB, tabId }, () => {
    // Panel może być zamknięty — „Receiving end does not exist” jest normalne.
    void chrome.runtime.lastError;
  });
}

// ---------------- Panel boczny ----------------

chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: false })
  .catch((err) => console.debug('Ion SEO: setPanelBehavior:', err && err.message));

chrome.action.onClicked.addListener((tab) => {
  // sidePanel.open musi paść synchronicznie w obsłudze gestu.
  let opened;
  try {
    opened = chrome.sidePanel.open({ windowId: tab.windowId });
  } catch (err) {
    console.debug('Ion SEO: nie udało się otworzyć panelu:', err && err.message);
    return;
  }
  Promise.resolve(opened)
    .catch((err) => console.debug('Ion SEO: panel:', err && err.message))
    .then(() => notifyPanelAboutTab(tab.id));
});

chrome.tabs.onActivated.addListener(({ tabId }) => notifyPanelAboutTab(tabId));

// Ptaszki w menu ikony pokazują stan aktywnej karty.
chrome.tabs.onActivated.addListener(() => IonSEO.QuickMenu.sync());
if (chrome.windows && chrome.windows.onFocusChanged) chrome.windows.onFocusChanged.addListener(() => IonSEO.QuickMenu.sync());
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') IonSEO.QuickMenu.forgetShown(tabId);
  else if (changeInfo.status === 'complete') IonSEO.QuickMenu.sync();
});
chrome.tabs.onRemoved.addListener((tabId) => IonSEO.QuickMenu.forgetShown(tabId));
chrome.runtime.onMessage.addListener((message, sender) => {
  // reason 'quick' to przełączenie z samego menu — stan zapisuje wtedy akcja.
  if (message && message.type === MSG.OVERLAY_CLEARED && message.reason !== 'quick' && sender.tab) IonSEO.QuickMenu.forgetShown(sender.tab.id);
  return false;
});

// Po nawigacji wynik w panelu jest nieaktualny — także w przypiętej pełnej
// karcie i na domenie bez zgody (wtedy tab.url jest ukryty, a grant activeTab
// wygasł), więc powiadamiamy zawsze, a nie tylko dla aktywnej karty.
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  // v1.7.0: dane „po analizie” i z panelu dotyczą starego dokumentu (ładowanie / zmiana adresu).
  if (changeInfo.status === 'loading' || changeInfo.url) IonSEO.Badge.onNavigation(tabId, changeInfo);
  if (changeInfo.status !== 'complete' || !tab) return;
  // v0.6.0 (ADV): badge po zatwierdzeniu nawigacji (Chrome kasuje go przy commit).
  // v1.1.0: wskaźnik „JS wyłączony” ma pierwszeństwo przed badge ADV.
  // v1.7.0: wszystko przez jednego właściciela plakietki (background/badge.js) — Chrome kasuje ją przy commit, więc odtwarzamy.
  IonSEO.Advanced.applyBadge(tabId)
    .then(() => IonSEO.JsOff.applyBadge(tabId))
    .then(() => IonSEO.Badge.reapply(tabId));
  if ((await IonSEO.Storage.getSettings()).block.mode !== 'off') await IonSEO.Blocker.applyBadge(tabId, tab.url);
  await IonSEO.Recorder.forgetOnNavigation(tabId, tab.url);
  if (tab.url) await injectIfApproved(tabId, tab.url);
  chrome.runtime.sendMessage({ type: MSG.TAB_UPDATED, tabId, active: !!tab.active }, () => void chrome.runtime.lastError);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  IonSEO.Storage.clearTabState(tabId);
  IonSEO.Storage.removeKeys([IonSEO.recSessionKey(tabId), IonSEO.hopsSessionKey(tabId)], 'session');
  IonSEO.Advanced.forgetTab(tabId);
  IonSEO.HarCapture.forgetTab(tabId); // v1.2.0: nagłówki HAR / cache tej karty
  IonSEO.JsOff.forgetTab(tabId); // automatyczne cofnięcie „bez JS” po zamknięciu karty
  IonSEO.Badge.forget(tabId); // v1.7.0: stan plakietki karty (storage.session) i odszumianie
});

// ---------------- Tryb zaawansowany: webRequest (v0.6.0) ----------------

// Synchronicznie przy starcie workera: listenery webRequest tylko, gdy
// Chrome dał opcjonalne uprawnienie webRequest (inaczej to API nie istnieje).
IonSEO.Advanced.init();
// v1.2.0 (F-HAR-01, F-CCH-01): nagłówki żądań/odpowiedzi jednej karty na czas jednego przeładowania.
IonSEO.HarCapture.init();

// ---------------- Nagrywanie (v0.3.0) ----------------

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;
  const R = IonSEO.Recorder;
  let job = null;
  // REC_START/REC_STOP tylko ze stron rozszerzenia (panel boczny albo pełna
  // karta), REC_HELLO tylko z content scriptu w karcie.
  const fromExtensionPage = typeof sender.url === 'string' && sender.url.startsWith(chrome.runtime.getURL(''));
  if (message.type === MSG.REC_START && fromExtensionPage) job = R.start({ tabId: message.tabId, noHooks: !!message.noHooks });
  else if (message.type === MSG.REC_STOP && fromExtensionPage) job = R.stop({ tabId: message.tabId });
  else if (message.type === MSG.REC_HELLO && sender.tab && !fromExtensionPage) job = R.hello(sender);
  // v0.6.0 (ADV): hopy nawigacji karty i „Śledź przekierowania” — tylko z panelu.
  else if (message.type === MSG.ADV_HOPS && fromExtensionPage) job = IonSEO.Advanced.getHops(message.tabId);
  else if (message.type === MSG.ADV_TRACE_BEGIN && fromExtensionPage) job = IonSEO.Advanced.traceBegin(message.url);
  else if (message.type === MSG.ADV_TRACE_END && fromExtensionPage) job = IonSEO.Advanced.traceEnd(message.token);
  // v1.2.0: HAR / cache przez webRequest — stan, uzbrojenie karty przed przeładowaniem, odbiór wpisów.
  else if (message.type === MSG.HAR_STATUS && fromExtensionPage) job = IonSEO.HarCapture.status();
  else if (message.type === MSG.HAR_ARM && fromExtensionPage) job = IonSEO.HarCapture.arm(message.tabId, message.purpose);
  else if (message.type === MSG.HAR_TAKE && fromExtensionPage) job = IonSEO.HarCapture.take(message.tabId);
  // v1.1.0 (F-DEV-06): reguła „bez JS” tylko na polecenie panelu.
  else if (message.type === MSG.JSOFF_SET && fromExtensionPage) job = IonSEO.JsOff.set(message.tabId, !!message.on);
  else if (message.type === MSG.JSOFF_RESET && fromExtensionPage) job = IonSEO.JsOff.reset();
  else if (message.type === MSG.BLOCK_SYNC && fromExtensionPage) job = IonSEO.Blocker.sync();
  // v1.4.0 (F-HTTP-06, D-145): badge po analizie bez trybu zaawansowanego — tylko z panelu.
  else if (message.type === MSG.BADGE_ANALYSIS && fromExtensionPage) job = analysisBadge(message);
  // v1.7.0: wartości plakietki skonfigurowanej w Ustawieniach — tylko z panelu.
  else if (message.type === MSG.BADGE_VALUES && fromExtensionPage) job = IonSEO.Badge.panelValues(message);
  if (!job) return false;
  job.then(sendResponse, (err) => sendResponse({ ok: false, error: 'exception', message: String((err && err.message) || err).slice(0, 200) }));
  return true;
});

/*
 * v1.4.0 (F-HTTP-06, D-145): badge „po analizie” (bez webRequest). Ustawia go
 * panel po analizie / SSR vs CSR, jeśli w Ustawieniach włączono badgeAnalysis.
 * Od v1.7.0 nie ustawia plakietki sam — zgłasza propozycję „analysis” jednemu
 * właścicielowi (background/badge.js); kolejka priorytetów: NOJS > błąd łańcucha
 * (ADV) > plakietka z Ustawień > R<n> / NI (ADV) > NI / CSR po analizie (D-252).
 * Chrome sam kasuje badge karty przy kolejnej nawigacji (commit), więc nie
 * przetrwa przejścia na inny adres; dodatkowo sprawdzamy, czy karta nadal
 * jest pod analizowanym adresem (wyścig z nawigacją).
 */
const ANALYSIS_BADGE = { NI: '#b42318', CSR: '#b54708' };
async function analysisBadge({ tabId, url, code }) {
  if (typeof tabId !== 'number' || tabId < 1 || !chrome.action) return { ok: false, error: 'bad-tab' };
  const settings = await IonSEO.Storage.getSettings();
  if (!settings.badgeAnalysis) return { ok: false, error: 'off' };
  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    return { ok: false, error: 'no-tab' };
  }
  const noHash = (u) => String(u || '').replace(/#.*$/, '');
  if (!tab || (tab.url && url && noHash(tab.url) !== noHash(url))) return { ok: false, error: 'navigated' };
  const text = Object.prototype.hasOwnProperty.call(ANALYSIS_BADGE, code) ? code : '';
  await IonSEO.Badge.offer(tabId, 'analysis', text ? { text, color: ANALYSIS_BADGE[text], title: IonSEO.t(text === 'NI' ? 'badgeTitleNi' : 'badgeTitleCsr'), url } : null);
  return { ok: true, text };
}

// Start workera (instalacja, przeglądarka, wybudzenie): osierocone rejestracje.
IonSEO.Recorder.cleanupOrphans();
IonSEO.JsOff.reconcile();
IonSEO.Blocker.sync(); // v1.10.0: reguły blokady zgodne z ustawieniami (także po restarcie po przyznaniu uprawnień)
IonSEO.Badge.init(); // v1.7.0: plakietki kart odtworzone ze storage.session po restarcie workera

// ---------------- Menu kontekstowe ----------------

// Synchronicznie na najwyższym poziomie — Chrome dostarcza kliknięcie także
// uśpionemu workerowi.
chrome.contextMenus.onClicked.addListener((info, tab) => {
  // Szybkie akcje z menu ikony (Ustawienia → Szybkie akcje): prośba o uprawnienie pada synchronicznie w tym geście.
  if (IonSEO.QuickMenu.owns(info && info.menuItemId)) return IonSEO.QuickMenu.handleClick(info, tab);
  return IonSEO.ContextMenu.handleClick(info, tab);
});

// v1.0.1 (PG-05): skrót klawiszowy „Wskaż element” — ten sam przepływ co PPM
// (gest skrótu daje grant activeTab i pozwala otworzyć panel). Skrót
// _execute_action Chrome obsługuje sam (action.onClicked powyżej).
chrome.commands.onCommand.addListener((name, tab) => {
  return IonSEO.ContextMenu.handleCommand(name, tab);
});

chrome.runtime.onInstalled.addListener(() => IonSEO.ContextMenu.registerMenus());
chrome.runtime.onStartup.addListener(() => IonSEO.ContextMenu.registerMenus());

// Zmiana języka albo modułów w Ustawieniach → menu z nowymi tytułami / bez
// pozycji wyłączonych modułów.
chrome.storage.onChanged.addListener((changes, areaName) => {
  // „Wyłącz JS” przełączane także z panelu; blokada — z panelu i Ustawień.
  if ((areaName === 'session' && changes[IonSEO.JSOFF_KEYS.state]) || (areaName === 'local' && changes[IonSEO.Storage.KEYS.SETTINGS])) IonSEO.QuickMenu.sync();
  if (areaName !== 'local' || !changes[IonSEO.Storage.KEYS.SETTINGS]) return;
  const oldS = changes[IonSEO.Storage.KEYS.SETTINGS].oldValue || {};
  const newS = changes[IonSEO.Storage.KEYS.SETTINGS].newValue || {};
  const mods = (s) => JSON.stringify(IonSEO.Modules.normalize(s.modules));
  const modulesChanged = mods(oldS) !== mods(newS);
  const quick = (s) => JSON.stringify(IonSEO.QuickActions.normalize(s.quickActions));
  if (oldS.lang !== newS.lang || modulesChanged || quick(oldS) !== quick(newS)) IonSEO.ContextMenu.registerMenus();
  // Wyłączenie ADV (albo modułu Indeksacja): listenery zdjęte, hopy i badge usunięte (D-79).
  if (oldS.adv !== newS.adv || modulesChanged) {
    IonSEO.Advanced.onSettingsChanged(oldS, newS);
    IonSEO.HarCapture.onSettingsChanged(oldS, newS);
  }
  if (JSON.stringify(oldS.block) !== JSON.stringify(newS.block)) IonSEO.Blocker.sync();
  IonSEO.Badge.onSettingsChanged(oldS, newS); // v1.7.0: włączenie / wyłączenie / zmiana wartości plakietki
});

// ---------------- Synchronizacja whitelisty ----------------

// Uprawnienia zmienione spoza naszego UI (np. cofnięcie w chrome://extensions).
chrome.permissions.onAdded.addListener(async (added) => {
  const origins = ((added && added.origins) || []).filter((o) => !o.includes('*.') && !o.includes('://*/'));
  IonSEO.Blocker.sync();
  IonSEO.Advanced.onPermissionsAdded(added);
  IonSEO.HarCapture.onPermissionsAdded(added);
  for (const origin of origins || []) {
    const hostname = IonSEO.Permissions.hostnameFromOrigin(origin);
    const domains = await IonSEO.Storage.getDomains();
    if (!domains[hostname] || !domains[hostname].active) await IonSEO.Storage.addDomain(hostname, origin);
  }
});

chrome.permissions.onRemoved.addListener(async (removed) => {
  const { origins } = removed || {};
  IonSEO.Advanced.onPermissionsRemoved(removed);
  IonSEO.HarCapture.onPermissionsRemoved(removed);
  IonSEO.JsOff.onPermissionsRemoved(removed);
  IonSEO.Blocker.sync();
  for (const origin of origins || []) {
    const hostname = IonSEO.Permissions.hostnameFromOrigin(origin);
    // Host jest „aktywny”, dopóki zostaje choć jeden protokół (http/https).
    const still = await IonSEO.Permissions.contains([`https://${hostname}/*`]) || (await IonSEO.Permissions.contains([`http://${hostname}/*`]));
    if (!still) await IonSEO.Storage.deactivateDomain(hostname);
  }
});
