/*
 * Ion SEO — wspólne stałe komunikatów między panelem / content scriptem /
 * service workerem. Źródło: IonScrape (shared/messaging.js), adaptacja.
 *
 * Klasyczny (nie-modułowy) skrypt ładowany trzema drogami: <script src> w HTML,
 * `files:[...]` w chrome.scripting.executeScript oraz importScripts() w SW.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  IonSEO.MSG = {
    PING: 'ionseo/ping',
    SET_TARGET_TAB: 'ionseo/set-target-tab',
    TAB_UPDATED: 'ionseo/tab-updated', // SW → panel: karta skończyła ładowanie (nawigacja) {tabId, active}
    MENU_ACTION: 'ionseo/menu-action',
    // Picker elementów (panel -> content script i z powrotem)
    START_PICK: 'ionseo/start-pick',
    STOP_PICK: 'ionseo/stop-pick',
    ELEMENT_PICKED: 'ionseo/element-picked',
    PICK_CANCELLED: 'ionseo/pick-cancelled',
    // Element pod ostatnim prawym kliknięciem (PPM „dla tego elementu”)
    GET_CONTEXT_ELEMENT: 'ionseo/get-context-element',
    GET_SELECTION: 'ionseo/get-selection',
    // Analiza strony (content/pageScan.js) i nakładka (content/highlighter.js)
    SCAN_PAGE: 'ionseo/scan-page',
    PAGE_CHANGED: 'ionseo/page-changed', // v1.4.1 (F-03): content → panel {scannedAt, fields} — strona zmieniła się po analizie
    SCAN_BACKGROUNDS: 'ionseo/scan-backgrounds', // CSS background-image na żądanie (F-IMG-03)
    HIGHLIGHT: 'ionseo/highlight',
    CLEAR_HIGHLIGHT: 'ionseo/clear-highlight',
    SCROLL_TO_ELEMENT: 'ionseo/scroll-to-element',
    ELEMENT_CLICKED: 'ionseo/element-clicked', // nakładka → panel {id, group}
    DESCRIBE_ELEMENT: 'ionseo/describe-element', // v1.0.1: {id} → {selector} („Kopiuj jako zadanie”)
    OVERLAY_CLEARED: 'ionseo/overlay-cleared', // nakładka zamknięta na stronie (✕ / Esc) → panel {reason}
    // Treść strony (v0.1.4): bloki tekstu, zakres elementu, HTML do Markdown
    SCAN_TEXT: 'ionseo/scan-text',
    SCOPE_IDS: 'ionseo/scope-ids',
    ELEMENT_IDS: 'ionseo/element-ids', // v0.2.0: id elementu, przodka i wnętrza (SSR elementu)
    GET_PAGE_HTML: 'ionseo/get-page-html',
    // Ponowne pobranie dokumentu i pliki z tej samej domeny (content/rawFetch.js)
    RAW_FETCH: 'ionseo/raw-fetch',
    FETCH_SAME_ORIGIN: 'ionseo/fetch-same-origin',
    FETCH_ABORT: 'ionseo/fetch-abort',
    // v0.3.0 — mapa AJAX (content/mutationLog.js, background/recorder.js)
    NET_HOOK_START: 'ionseo/net-hook-start', // panel → content: obserwacja „na żywo”
    NET_HOOK_STOP: 'ionseo/net-hook-stop', // zatrzymaj hooki MAIN i MutationObserver
    NET_EVENTS: 'ionseo/net-events', // pobierz zapis żądań (+ Resource Timing)
    NET_ELEMENTS: 'ionseo/net-elements', // czas pojawienia się i T2 dla id elementów
    NET_DISCARD: 'ionseo/net-discard', // usuń zapis z pamięci strony
    REC_START: 'ionseo/rec-start', // panel → SW: zarejestruj skrypty + tabs.reload
    REC_STOP: 'ionseo/rec-stop', // panel → SW: wyrejestruj (sprzątanie)
    REC_STATUS: 'ionseo/rec-status', // panel → content: stan nagrania / stabilizacja
    REC_HELLO: 'ionseo/rec-hello', // content (document_start) → SW: „czy nagrywać tę kartę?”
    // v0.4.0 — wydajność (content/cwv.js, wstrzykiwany na żądanie z lib/web-vitals)
    CWV_RESULT: 'ionseo/cwv-result', // bieżące metryki, zasoby i id elementów LCP/CLS/INP
    // v0.5.0 — narzędzia (content/devTools.js) i audyt (content/auditScan.js)
    DEV_TOGGLE_CSS: 'ionseo/dev-toggle-css', // {off:boolean} wyłącz/przywróć style strony
    DEV_OUTLINE: 'ionseo/dev-outline', // {kind} elementy do obrysu (landmarki, tabele, ukryte…)
    DEV_INFO: 'ionseo/dev-info', // meta, link, skrypty, style, nazwy cookies
    DEV_STATE: 'ionseo/dev-state', // czy style są wyłączone
    A11Y_SCAN: 'ionseo/a11y-scan', // fakty dostępności (F-A11Y-01)
    AUDIT_CUSTOM: 'ionseo/audit-custom', // {rules} reguły użytkownika (selektor + warunek, F-CFG-02)
    // v0.6.0 — tryb zaawansowany webRequest (background/advanced.js), panel → SW
    ADV_HOPS: 'ionseo/adv-hops', // {tabId} → {active, enabled, permission, chains}
    ADV_TRACE_BEGIN: 'ionseo/adv-trace-begin', // {url} → {active, token}
    ADV_TRACE_END: 'ionseo/adv-trace-end', // {token} → {chains}
    // v1.1.0 — zasoby, cache, ciasteczka (content/resScan.js, wstrzykiwany na żądanie)
    // v1.2.0: HAR i nagłówki cache przez webRequest (background/harCapture.js), moduł Prywatność / RODO.
    HAR_STATUS: 'ionseo/har-status', // panel → SW: {active, reason} — czy pełne nagłówki są możliwe
    HAR_ARM: 'ionseo/har-arm', // {tabId, purpose:'har'|'cache'} → zbieraj nagłówki tej karty (TTL 90 s)
    HAR_TAKE: 'ionseo/har-take', // {tabId} → {entries} i skasowanie
    PRIVACY_SCAN: 'ionseo/privacy-scan', // panel → content/privacyScan.js: sygnały CMP, formularze, dokumenty, higiena
    RES_SCAN: 'ionseo/res-scan', // Resource Timing z fazami + DOM (skrypty/style w <head>, obrazy, elementy z adresami)
    STORAGE_INFO: 'ionseo/storage-info', // Service Workery, Cache Storage (nazwy, liczba wpisów), Web Storage (liczba kluczy), baner zgód
    SW_UNREGISTER: 'ionseo/sw-unregister', // {scope} wyrejestruj SW strony (po potwierdzeniu)
    STORAGE_BACKUP: 'ionseo/storage-backup', // kopia Web Storage do „trybu czystego” (tylko do storage.session)
    STORAGE_RESTORE: 'ionseo/storage-restore', // {backup} przywróć Web Storage
    STORAGE_CLEAR: 'ionseo/storage-clear', // {what} wyczyść magazyny originu (bez browsingData; po potwierdzeniu)
    DOC_COOKIES: 'ionseo/doc-cookies', // document.cookie (tryb bez uprawnienia cookies)
    // v1.1.0 — „Wyłącz JS na tej karcie” (background/jsOff.js, declarativeNetRequest), panel → SW
    JSOFF_SET: 'ionseo/jsoff-set', // {tabId, on} → {ok, on, error?}; stan: storage.session ionseo_jsoff*
    BLOCK_SYNC: 'ionseo/block-sync', // v1.10.0: zastosuj settings.block w regułach DNR → {ok, error, rules}
    JSOFF_RESET: 'ionseo/jsoff-reset', // zdejmij wszystkie reguły (przed permissions.remove)
    // v1.4.0 — SERP (content/serpScan.js, na żądanie) i badge po analizie bez ADV (F-HTTP-06, background.js)
    SERP_SCAN: 'ionseo/serp-scan', // wyniki organiczne, PAA, podobne wyszukiwania, przegląd od AI (tylko widoczne)
    BADGE_ANALYSIS: 'ionseo/badge-analysis', // panel → SW: {tabId, url, code:'NI'|'CSR'|''} badge karty do następnej nawigacji
    // v1.7.0 — plakietka z dwiema wartościami z Ustawień (background/badge.js, shared/badge.js)
    BADGE_VALUES: 'ionseo/badge-values', // panel → SW: {tabId, url, values:{id:{t,l,d?}}} wartości po analizie (≤ 4 znaki, poziom ok/warn/err)
  };

  // Klucze chrome.storage.session.
  IonSEO.MENU_PENDING_KEY = 'ionseo_menu_pending';
  IonSEO.tabSessionKey = (tabId) => 'ionseo_tab_' + tabId;
  IonSEO.recSessionKey = (tabId) => 'ionseo_rec_' + tabId; // nagranie karty (tylko session)
  // v1.1.0 „Wyłącz JS”: stan zapisuje SW (background/jsOff.js), panel tylko czyta.
  IonSEO.JSOFF_KEYS = { state: 'ionseo_jsoff', restart: 'ionseo_jsoff_restart', stuck: 'ionseo_jsoff_stuck' };

  // Wysyła wiadomość do content scriptu na karcie. ZAWSZE adresujemy konkretną
  // ramkę (domyślnie główną, frameId 0) — content script bywa wstrzyknięty do
  // wielu ramek, a odpowiedź bez frameId przyszłaby z losowej.
  // Błąd „Receiving end does not exist” jest normalny (brak content scriptu).
  IonSEO.sendToTab = function sendToTab(tabId, message, callback, frameId) {
    try {
      chrome.tabs.sendMessage(tabId, message, { frameId: frameId || 0 }, (response) => {
        if (chrome.runtime.lastError) {
          if (callback) callback(null, chrome.runtime.lastError);
          return;
        }
        if (callback) callback(response, null);
      });
    } catch (err) {
      if (callback) callback(null, err);
    }
  };
})(typeof window !== 'undefined' ? window : self);
