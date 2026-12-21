# 03 — Plan wdrożenia: Ion SEO

> Wersja 1.0 (2026-12-20): **S0–S13 wdrożone, v1.0.0 = paczka wydawnicza** (S13: `_locales`, polityka prywatności, przegląd końcowy, materiały CWS — D-95…D-99; ręczny przebieg §7.4 → `RECZNA-LISTA-KONTROLNA.md`). Wcześniej: S0–S12 (v0.2.0 = MVP: SSR vs CSR; v0.3.0 = mapa AJAX; **v0.4.0 = wydajność (web-vitals 6.2.3), statusy linków, lista URL, PPM „Sprawdź ten link/obraz”; v0.5.0 = audyt ~60 reguł z profilami i regułami użytkownika, raport do druku/PDF i Markdown, migawki z porównaniem, hreflang z linkami zwrotnymi, A11Y podstawowe, Narzędzia (CSS off, obrysy, informacje, zoom), progi w Ustawieniach; v0.6.0 = tryb zaawansowany `webRequest` jako opt-in (pełny łańcuch przekierowań, badge przy nawigacji, PPM „Śledź przekierowania” z hopami, kolumna „Hopy” w Liście URL), pełna walidacja F-SCH-02 (21 typów, RDFa, typy wartości i enumeracje, @id, zgodność z widoczną treścią, podświetlenie)**), decyzje w [DECYZJE.md](DECYZJE.md) (… S7/S8: D-53…D-63, S9/S10: D-64…D-77, S11/S12: D-78…D-94). **F-SCH-02 w wersji podstawowej przeniesione z S12 do S10** (D-68: reguły 12 typów + słownik schema.org 30.1 leniwie); S12 = uzupełnienie (RDFa, więcej typów, zakresy wartości, aktualizacja reguł). Odstępstwa S9/S10: `shared/queue.js` (wspólna kolejka statusów, listy URL i hreflang), `shared/seo/urlStatus.js`, `content/auditScan.js` (fakty A11Y + reguły użytkownika) obok `devTools.js` w `CONTENT_FILES`, `popup/report.html` + `reportPage.js` (raport w karcie rozszerzenia), `popup/modules/{audit,linkStatus,urlCheck,hreflang,richResults}.js`; zakładka `perf`, `batch`, `tools`, `audit`. Odstępstwa S11/S12: listenery `webRequest` z szerokim filtrem i bramką zgody zamiast filtra z whitelisty (D-79, wymóg MV3), `shared/seo/redirectChain.js`, `popup/modules/advanced.js`, `tests/server/redirectServer.js`; **Chromium dostarcza zdarzenia opcjonalnego `webRequest` dopiero po ponownym uruchomieniu wtyczki (D-93)**. `debugger` nie wdrożony (O-1). **Zakres (D-94): custom extraction F-CNT-09, mini-crawler, przepisy, paginacja i harmonogramy — poza zakresem, użyj IonScrape**. Następny: S13 (v1.0.0: `_locales`, polityka prywatności, README, testy ręczne §7.4). Wzorzec 1:1: **IonScrape** (osobne repozytorium tego samego autora).
> Powiązane: [01-PRZEGLAD-FUNKCJI.md](01-PRZEGLAD-FUNKCJI.md) (ID funkcji), [../ROADMAP.md](../ROADMAP.md), [02-ROADMAP.md](02-ROADMAP.md).

## 1. Stack i uzasadnienie

| Warstwa | Wybór | Uzasadnienie |
|---|---|---|
| Język | **Czysty JavaScript (ES2022), bez TypeScript** | Spójność z IonScrape. Brak kroku budowania: plik w repo = plik w paczce, a debugowanie w Chrome odbywa się na kodzie źródłowym. Typy opisujemy w JSDoc (`@typedef`) dla podpowiedzi w edytorze, bez kompilatora |
| Moduły | **Klasyczne skrypty dopisujące się do globalnych przestrzeni**: `window.IonSEO` (shared + content), `window.IonPanel` (moduły panelu), `self.IonSEO` w SW (`importScripts`) | Ten sam plik ładuje się trzema drogami: `<script src>` w HTML, `files:[…]` w `chrome.scripting.executeScript` i `importScripts()` w SW. Wzorzec IIFE `(function (global) {…})(typeof window !== 'undefined' ? window : self)` |
| Bundler | **Brak** (bez Vite, WXT, CRXJS) | Zero zależności runtime; paczka to kopia katalogów (`build-zip.sh`); recenzja CWS czyta czytelny kod |
| UI | **Bez frameworka**: `<template>` w `popup.html` + DOM API + `data-str` dla napisów | Jak IonScrape. Panel to tabele, listy i przyciski, więc framework nie daje tu przewagi |
| Biblioteki | Zwendorowane w `lib/` z plikiem licencji: `readability.min.js` (Apache-2.0), `turndown.min.js` + `turndown-plugin-gfm.min.js` (MIT), `xlsx.full.min.js` (SheetJS, Apache-2.0), **nowe:** `web-vitals.attribution.iife.js` (Apache-2.0) [W: nazwa pliku buildu IIFE do potwierdzenia przy vendorowaniu] | Bez CDN (MV3 zakazuje zdalnego kodu). Każdy plik zaczyna się banerem: nazwa, wersja, licencja |
| Testy | **jsdom + `node tests/run.js`** z własnym runnerem asercji (`tests/helpers.js`) i `tests/fakeBrowser.js` (mock `chrome.*`) | Testy ładują **prawdziwe pliki** wtyczki do jsdom tą samą metodą co `executeScript`. `package.json` ma tylko `jsdom` w `devDependencies` |
| E2E | Playwright z załadowaną wtyczką, **później** (Pomysły) | Najpierw ręczna lista kontrolna w Chrome (§7.4), jak w IonScrape |
| Ciężkie obliczenia | **Web Worker w panelu** (`shared/workers/diffWorker.js`) | Diff raw ↔ rendered, indeks T1 i n-gramy dużych stron bez blokowania UI; bez `offscreen` |

## 2. Architektura MV3

```mermaid
flowchart LR
  subgraph Browser["Chrome"]
    ICON["Ikona (action.onClicked)"]
    PPM["Menu PPM 'Ion SEO ▸'"]
  end
  subgraph SW["Service worker: background/background.js"]
    BG["routing, SET_TARGET_TAB, injectIfApproved"]
    CM["contextMenu.js: removeAll→create, onClicked → storage.session + broadcast"]
    REC["recorder.js: register/unregisterContentScripts + tabs.reload"]
    ADV["advanced.js (v0.6, opt-in webRequest)"]
  end
  subgraph Panel["Panel boczny / pełna karta ⤢: popup/"]
    CORE["modules/core.js (stan per karta)"]
    MODS["modules/*: overview, headings, links, images, schema, http, indexing, content, render, network, perf, tools, report, pickStep, selectionStep, menuActions"]
    WK["Web Worker: diff, T1, n-gramy"]
  end
  subgraph Tab["Karta docelowa"]
    ISO["ISOLATED: content.js router, pageScan, rawFetch, overlay, highlighter, selection, mutationLog, cwv"]
    MAIN["MAIN: main/netHook.js, main/domHook.js"]
  end
  OPT["options/: Whitelist Manager, progi, tryb ADV, dane"]
  ICON --> BG -->|sidePanel.open| Panel
  PPM --> CM -->|pending action| CORE
  CORE -->|executeScript files| ISO
  CORE -->|executeScript world MAIN| MAIN
  CORE -->|REC_START| REC -->|document_start| ISO & MAIN
  MAIN -->|CustomEvent + token| ISO
  ISO <-->|tabs.sendMessage frameId| CORE
  CORE --> WK
```

### 2.1 Komponenty i odpowiedzialności

| Komponent | Pliki | Odpowiedzialność | Zasady |
|---|---|---|---|
| **Service worker** | `background/background.js` (klasyczny, `importScripts`) | Otwiera panel własnym handlerem `action.onClicked` (zachowuje `activeTab`), wysyła `SET_TARGET_TAB` przy `tabs.onActivated`/`onUpdated`, proaktywnie wstrzykuje na zatwierdzonych domenach, synchronizuje whitelistę (`permissions.onAdded/onRemoved`) | Bez stanu w zmiennych (SW usypia): stan w `storage.session`. Listenery rejestrowane synchronicznie na górze skryptu |
| **Menu kontekstowe** | `background/contextMenu.js` | 9 pozycji (01 F-UI-04), konteksty `page, frame, selection, link, image, editable`, `documentUrlPatterns: ['http://*/*','https://*/*']`. Rejestracja idempotentna `removeAll → create` w `onInstalled` i `onStartup`. `onClicked`: `sidePanel.open({windowId})` **przed** `await`, akcja `{id, kind, tabId, frameId, pageUrl, linkUrl, srcUrl, selectionText, at}` do `storage.session['ionseo_menu_pending']` + `runtime.sendMessage(MSG.MENU_ACTION)` | Kopia wzorca `captureMenu.js`; panel wykonuje każde `id` dokładnie raz, TTL 60 s |
| **Nagrywanie** | `background/recorder.js` | `REC_START {tabId, origin}`: sprawdza zgodę → `scripting.registerContentScripts` (ISOLATED + MAIN, `runAt:'document_start'`, `persistAcrossSessions:false`, `matches:[origin + '/*']`) → `tabs.reload`. `REC_STOP` lub timeout 60 s: `unregisterContentScripts`. Przy starcie SW sprząta osierocone rejestracje | Id rejestracji `ion-seo-rec-*`; nigdy bez zgody na domenę |
| **Tryb ADV** (v0.6) | `background/advanced.js` | Gdy `permissions.contains({permissions:['webRequest']})`: listenery `onBeforeRedirect`, `onHeadersReceived` (`responseHeaders`), `onCompleted` z filtrem `urls` = origins z whitelisty. Zapis hopów per `tabId`/`requestId` do `storage.session` | Listenery dodawane dynamicznie po `permissions.onAdded`, usuwane po `onRemoved` |
| **Panel** | `popup/popup.html/.css/.js` + `popup/modules/*.js` | UI zakładek; `popup.js` cienki (bootstrap, bramka prywatności, baner zgody); każdy moduł = jedna zakładka lub narzędzie i dopisuje się do `window.IonPanel` | Stan per karta (`IonPanel.state.byTab[tabId]`); pełna karta przypięta `?tabId=` |
| **Content (ISOLATED)** | `content/*.js` wstrzykiwane `executeScript({files: CONTENT_FILES})` | `content.js` = router wiadomości (`MSG.*`) i strażnik podwójnego wstrzyknięcia (`if (IonSEO.__loaded) return`); `pageScan.js` = jeden przebieg po DOM; `rawFetch.js` = re-fetch + nagłówki; `overlay.js` + `selectorEngine.js` = picker; `highlighter.js` = nakładka klas; `selection.js` = zaznaczenie; `mutationLog.js` = MO; `cwv.js` = web-vitals | Odpowiada zawsze z konkretnej ramki (`frameId`); dane do panelu są zserializowane i odchudzone |
| **Content (MAIN)** | `content/main/netHook.js`, `content/main/domHook.js` | Hooki `fetch`/XHR/WS/ES i DOM API (filtr SEO). Emisja `CustomEvent` z tokenem | Minimalne wrappery, wyłącznik, limity; bez dostępu do `chrome.*` |
| **Opcje** | `options/options.html/.css/.js` | Whitelist Manager, progi (F-CFG-01), reguły (F-CFG-02), przełącznik ADV z opisem konsekwencji, czyszczenie danych, retencja migawek | `layout.js` jak w panelu |

### 2.2 Przepływ „Analizuj stronę"
1. Gest (ikona lub PPM) → panel ustala kartę docelową (`SET_TARGET_TAB` / `?tabId=` / akcja z menu).
2. `core.js`: `Permissions.contains(origin)` albo grant `activeTab` (Q1) → `executeScript({target:{tabId, frameIds:[frameId]}, files: CONTENT_FILES})` (+ `insertCSS` `contentStyles.css`).
3. `MSG.SCAN_PAGE` → `pageScan.js` zwraca `PageScan` (§5.3).
4. Równolegle `MSG.RAW_FETCH` → `rawFetch.js` zwraca `RawDoc` (HTML, status, nagłówki, `redirected`, finalny URL).
5. Panel: moduły renderują zakładki; `render.js` wysyła raw + scan do Workera → `SsrResult`; `MSG.HIGHLIGHT` → nakładka.

### 2.3 Panel boczny i pełna karta
- `IonLayout.init({title:'Ion SEO', fullscreenSearch: () => '?tabId=' + state.tab.id})`, z `isTab` przy szerokości > 650 px (`layout.css` `@media (min-width:650px)`).
- Header `ion-header` (tytuł + ⤢), stopka `ion-footer`: „© {rok} Ion SEO • Built by Michael Slawinski" + linki *Buy me a coffee*, *Website* (`https://ion301.com/?utm_source=ion-seo&utm_medium=browser-extension-footer`), *LinkedIn*. Identycznie jak w IonScrape.
- Szerokie widoki (tabela linków, diff SSR, sieć, lista URL) mają w panelu podpowiedź „⤢ lepiej w pełnej karcie".

## 3. Struktura katalogów (1:1 jak IonScrape)

```
ion-seo-chrome-extension/
  manifest.json
  background/
    background.js        # SW: panel, SET_TARGET_TAB, injectIfApproved, sync whitelisty, routing MSG
    contextMenu.js       # menu PPM „Ion SEO ▸” (rejestracja + routing do panelu)
    recorder.js          # „Przeładuj z nagrywaniem” (registerContentScripts dynamicznie)
    advanced.js          # (v0.6) tryb ADV: optional webRequest
  content/
    content.js           # router wiadomości, strażnik podwójnego wstrzyknięcia
    contentStyles.css    # style pickera (host nakładki ma własny Shadow DOM)
    selectorEngine.js    # CSS/XPath, Shadow DOM „>>>” (z IonScrape)
    overlay.js           # picker: hover-highlight, klik, Esc (z IonScrape)
    highlighter.js       # nakładka klas SSR/CSR, outline, podświetlenia modułów
    pageScan.js          # jeden przebieg po DOM → PageScan
    rawFetch.js          # re-fetch dokumentu, nagłówki, robots.txt, sitemap (same-origin)
    selection.js         # getSelection(), zakres elementu
    mutationLog.js       # MutationObserver (document_start przy nagrywaniu)
    cwv.js               # adapter lib/web-vitals → wyniki do panelu
    devTools.js          # wyłącz CSS, outline, informacje
    main/
      netHook.js         # MAIN world: fetch/XHR/WebSocket/EventSource
      domHook.js         # MAIN world: atrybucja skryptu dla elementów SEO, attachShadow
  shared/
    messaging.js         # IonSEO.MSG, sendToTab(frameId), klucze storage.session
    strings.js           # napisy PL/EN (data-str, $1), IonSEO.t(), applyStrings()
    permissions.js       # zgody per domena (z IonScrape) + warianty www/http(s)
    storage.js           # storage.local/session: domeny, ustawienia, migawki, prywatność
    layout.js layout.css # ion-header, ⤢ pełna karta, ion-footer
    frames.js            # lista ramek (z IonScrape)
    urlList.js           # walidacja/deduplikacja listy URL (z IonScrape)
    diff.js history.js   # migawki i porównanie (z IonScrape, adaptacja)
    seo/                 # czysta logika, bez chrome.* (testowalna w jsdom/Node)
      meta.js headings.js links.js images.js schema.js social.js
      robotsTxt.js sitemap.js hreflang.js canonical.js indexability.js
      ngrams.js stopwords-pl.js stopwords-en.js textStats.js readabilityPl.js
      ssrMatch.js ssrClassify.js correlate.js signatures.js bots.js
      audit.js auditRules.js serpWidth.js
    export/              # download.js csv.js json.js xlsx.js markdown.js (z IonScrape)
    workers/diffWorker.js
  popup/                 # panel boczny (i tryb pełnej karty)
    popup.html popup.css popup.js
    modules/
      core.js menuActions.js pickStep.js selectionStep.js
      overview.js headings.js links.js images.js schema.js http.js indexing.js
      content.js render.js network.js perf.js tools.js report.js batch.js
  options/  options.html options.css options.js
  lib/      readability.min.js turndown*.min.js xlsx.full.min.js web-vitals*.js + *-LICENSE
  icons/    icon16/32/48/128.png
  assets/   michael_small.webp
  tests/
    run.js helpers.js fakeBrowser.js
    fixtures/{onpage,ssr,ajax,http,serp}/*.html + *.expected.json
    server/  # (v0.6) mini serwer Node do łańcuchów 3xx — bez zależności (http core)
    *.test.js
  scripts/  build-zip.sh
  dist/     ion-seo-v<wersja>.zip
  docs/     01-PRZEGLAD-FUNKCJI.md 02-ROADMAP.md 03-PLAN-WDROZENIA.md
  README.md ROADMAP.md LICENSE package.json
```

**Kolejność `CONTENT_FILES`** (jedna stała w `popup/modules/core.js`, druga kopia w `background/background.js`, a test sprawdza ich równość): `shared/messaging.js`, `shared/seo/*.js` (potrzebne w content), `content/selectorEngine.js`, `content/overlay.js`, `content/highlighter.js`, `content/pageScan.js`, `content/rawFetch.js`, `content/selection.js`, `content/devTools.js`, `content/content.js`. `mutationLog.js`, `cwv.js` i `lib/web-vitals*` wstrzykujemy osobno na żądanie.

## 4. Manifest i zasady uprawnień

```json
{
  "manifest_version": 3,
  "name": "Ion SEO",
  "version": "0.1.0",
  "description": "Analiza SEO bieżącej strony w panelu bocznym: on-page, SSR vs CSR, mapa AJAX. W 100% lokalnie — dostęp do każdej domeny wymaga Twojej zgody.",
  "icons": { "16": "icons/icon16.png", "32": "icons/icon32.png", "48": "icons/icon48.png", "128": "icons/icon128.png" },
  "action": { "default_title": "Ion SEO — otwórz panel boczny", "default_icon": { "16": "icons/icon16.png", "32": "icons/icon32.png" } },
  "permissions": ["storage", "activeTab", "scripting", "downloads", "sidePanel", "contextMenus"],
  "optional_host_permissions": ["http://*/*", "https://*/*"],
  "side_panel": { "default_path": "popup/popup.html" },
  "background": { "service_worker": "background/background.js" },
  "options_page": "options/options.html",
  "minimum_chrome_version": "116",
  "content_security_policy": { "extension_pages": "script-src 'self'; object-src 'self'" }
}
```

Od v0.6 (ADV) dochodzi `"optional_permissions": ["webRequest"]` (wdrożone w v0.6.0; prośba tylko z przełącznika w Ustawieniach, wyłączenie = `permissions.remove`; zdarzenia po ponownym uruchomieniu wtyczki — D-93). `debugger` i `declarativeNetRequestWithHostAccess` tylko po osobnej decyzji (Pomysły).

| Uprawnienie | Do czego | Ostrzeżenie przy instalacji |
|---|---|---|
| `activeTab` | Jednorazowy dostęp do karty po geście (ikona lub PPM): URL, `executeScript` | brak |
| `scripting` | `executeScript` (ISOLATED/MAIN), `insertCSS`, `registerContentScripts` (nagrywanie) | brak (bez hostów) |
| `storage` | Ustawienia, whitelista, migawki (`local`); stan kart, akcje PPM, nagrania (`session`) | brak |
| `downloads` | Eksport CSV/JSON/XLSX/MD/HTML | „Zarządzanie pobranymi plikami" [W] |
| `sidePanel` | Panel boczny | brak |
| `contextMenus` | Menu PPM „Ion SEO ▸" | brak |
| `optional_host_permissions` | Zgoda per domena: proaktywne wstrzyknięcie, nagrywanie, re-fetch „jak bot", linki/obrazy z innych domen, lista URL | Przy prośbie: „Odczytywanie i zmiana danych na {domena}" |
| `webRequest` (optional, v0.6) | Łańcuch przekierowań, nagłówki nawigacji, badge | Przy prośbie w Ustawieniach |

**Zasady:**
1. Prośba o zgodę zawsze w **geście użytkownika** (przycisk „Zezwól" w panelu albo w Ustawieniach); nigdy z tła.
2. `originsForHostname` prosi naraz o `https://host/*` + `http://host/*`, a dla domeny z `www.` lub bez niego proponuje oba warianty (01 F-UI-05).
3. Wiele domen (lista URL, linki zewnętrzne) obsługuje **jedno** natywne okno (`permissions.request({origins:[…]})`), tak jak „Wiele URL-i" w IonScrape.
4. Wildcardy w ręcznym dodawaniu domen są odrzucane (`HOSTNAME_RE` z IonScrape).
5. Przed każdym re-fetchem z panelu i każdym `registerContentScripts`: `Permissions.contains`.

## 5. Messaging, storage i model danych

### 5.1 Komunikaty (`shared/messaging.js`, prefiks `ionseo/`)
`PING`, `SET_TARGET_TAB`, `MENU_ACTION`, `START_PICK`, `STOP_PICK`, `ELEMENT_PICKED`, `SCAN_PAGE`, `RAW_FETCH`, `FETCH_SAME_ORIGIN` (robots.txt, sitemap), `GET_SELECTION`, `HIGHLIGHT`, `CLEAR_HIGHLIGHT`, `SCROLL_TO_ELEMENT`, `ELEMENT_CLICKED` (z nakładki), `NET_HOOK_START`, `NET_HOOK_STOP`, `NET_EVENTS` (paczki zdarzeń), `REC_START`, `REC_STOP`, `REC_STATUS`, `CWV_START`, `CWV_RESULT`, `DEV_TOGGLE_CSS`, `ADV_HOPS`, `ADV_TRACE_BEGIN`, `ADV_TRACE_END` (v0.6).
`IonSEO.sendToTab(tabId, msg, cb, frameId)` zawsze adresuje konkretną ramkę (wzór IonScrape). Duże dane (> 1 MB) przechodzą przez `runtime.connect` (port) w kawałkach po 256 KB.

### 5.2 Storage

| Obszar | Klucz | Zawartość | Limit / retencja |
|---|---|---|---|
| `local` | `ionseo_privacy_accepted` | bool | — |
| `local` | `ionseo_domains` | `{[hostname]: {origin, grantedAt, active}}` | — |
| `local` | `ionseo_settings` | progi, język, wariant raw, limity, ADV on/off; v1.4.0: `netT3` (eksperyment T3), `badgeAnalysis` (badge po analizie) — oba domyślnie `false` | — |
| `local` | `ionseo_rules` | własne reguły audytu | 200 KB |
| `local` | `ionseo_snapshots` | `Snapshot[]` (§5.3) | 50 migawek / 5 MB, przycinanie najstarszych |
| `session` | `ionseo_menu_pending` | akcja PPM | TTL 60 s |
| `session` | `ionseo_tab_<tabId>` | ostatni wynik analizy (skrót) | czyszczone przy `tabs.onRemoved` |
| `session` | `ionseo_rec_<tabId>` | stan nagrywania + zdarzenia | ≤ 8 MB (limit `session` ~10 MB [W]) |
| `session` | `ionseo_hops_<tabId>` | (v0.6) hopy `webRequest` nawigacji karty | ≤ 6 łańcuchów × 30 hopów; kasowane przy zamknięciu karty i wyłączeniu ADV |
| `local` | `ionseo_cards` | (v1.2.0, IA-04) zwinięte karty per widok — same klucze kart, bez danych stron | ≤ 60 kluczy na widok |
| `local` | `ionseo_privacy_snapshots` | (v1.3.0, F-GDPR-10) migawki RODO — skrót raportu (id reguł, poziomy, hosty, nazwy ciasteczek), bez wartości i pełnych adresów, adres bez zapytania | ≤ 30 migawek / 1 MB, najstarsze usuwane; usuwanie po potwierdzeniu |
| `session` | `ionseo_harw_<tabId>` | (v1.2.0) nagłówki `webRequest` uzbrojonej karty dla HAR / cache, wartości wrażliwe zredagowane przy zapisie | TTL 90 s, ≤ 2000 wpisów; kasowane po odbiorze, zamknięciu karty, wyłączeniu ADV |
| `session` | `ionseo_adv_restart` | (v0.6) uprawnienie przyznane w trakcie działania — wymaga ponownego uruchomienia wtyczki (D-93) | znika przy przeładowaniu wtyczki |

### 5.3 Model danych (JSDoc w `shared/seo/types.js`)

```js
/** @typedef {{id:string, tag:string, selector:string, xpath?:string, frameId:number,
 *   text?:string, attrs:Record<string,string>, visible:boolean, landmark?:string}} ElementRef */
/** @typedef {{url:string, finalUrl:string, title:string, metas:Array<{name?:string,property?:string,content:string}>,
 *   links:LinkRec[], headings:HeadingRec[], images:ImageRec[], jsonld:Array<{raw:string, data?:any, error?:string, el:ElementRef}>,
 *   canonical:string[], hreflang:Array<{lang:string, href:string}>, lang?:string, robots:string[],
 *   textBlocks:Array<{el:ElementRef, text:string}>, frameworks:string[], domNodes:number, scannedAt:number}} PageScan */
/** @typedef {{variant:'user'|'bot'|'cdp', url:string, finalUrl:string, status:number, redirected:boolean,
 *   headers:Record<string,string>, html:string, bytes:number, fetchedAt:number, warnings:string[]}} RawDoc */
/** @typedef {'ssr'|'ssr-modified'|'ssr-streamed'|'js-data-only'|'csr-added'|'ssr-removed'} Origin */
/** @typedef {{elementId:string, kind:'title'|'meta'|'canonical'|'hreflang'|'heading'|'link'|'image'|'jsonld'|'text',
 *   origin:Origin, raw?:string, rendered?:string, changedAttrs?:string[], firstSeenMs?:number,
 *   attributions:Attribution[]}} SsrItem */
/** @typedef {{requestId:string, method:'T1-content'|'T2-sync'|'T3-async'|'T4-time'|'script-stack',
 *   confidence:number, evidence?:string, attr?:string}} Attribution */
/** @typedef {{id:string, kind:'fetch'|'xhr'|'ws'|'sse'|'script'|'resource', url:string, method?:string,
 *   status?:number, start:number, end?:number, size?:number, contentType?:string, body?:string,
 *   bodyTruncated?:boolean, reconstructed?:boolean, source:'hook'|'resource-timing'|'cdp'}} NetRecord */
/** @typedef {{url:string, at:number, scanDigest:object, ssrSummary:{csrPct:number, counts:Record<Origin,number>},
 *   findings:Finding[]}} Snapshot */
/** @typedef {{ruleId:string, severity:'error'|'warning'|'info', message:string, elementIds?:string[]}} Finding */
/** @typedef {{url:string, status:number, location?:string, headers:Record<string,string>, ms:number}} RedirectHop */
```

ID elementów: `elementId` = `frameId:ścieżka-nth-of-type` (stabilne w obrębie jednej analizy). Content script trzyma `Map<elementId, WeakRef<Element>>` do podświetlania i przewijania.

## 6. Prywatność i bezpieczeństwo

- **Zero komunikacji z serwerami.** Wtyczka wysyła żądania wyłącznie do analizowanej strony (re-fetch, robots.txt, sitemap, cele linków/obrazów, lista URL), i to tylko po geście i zgodzie (§4).
- **Wyjątki na kliknięcie** (01 §7.2): nowa karta z URL-em usługi (Rich Results Test, PSI, W3C). Opisane w README → Prywatność, bez dodatkowych uprawnień.
- **Brak telemetrii**, kont, analityki, zdalnej konfiguracji i zdalnego kodu (CSP `script-src 'self'`).
- **Dane lokalnie:** `storage.local` (ustawienia, whitelista, migawki), `storage.session` (wyniki kart, nagrania). „Wyczyść wszystkie dane" w Ustawieniach.
- **Dane strony traktowane jako niezaufane:** renderowanie przez `textContent` (nigdy `innerHTML` z danych strony); podgląd raw HTML tylko w `<iframe sandbox>` bez `allow-scripts`; dane z MAIN walidowane (kształt, rozmiar).
- **Cookies:** wariant „jak użytkownik" wysyła cookies strony do **tej samej** strony (same-origin). Wyniki nie opuszczają przeglądarki. Ciała odpowiedzi XHR z nagrania mogą zawierać dane osobowe, więc żyją tylko w `storage.session` i nie trafiają do migawek ani eksportu bez jawnego zaznaczenia.
- **Bramka prywatności** przy pierwszym uruchomieniu (jak IonScrape).

## 7. Strategia testów

### 7.1 Jednostkowe i integracyjne (jsdom, `npm test`)
- `tests/helpers.js`: runner (`suite`, `check`, `assertEqual`, `assertDeepEqual`, `assertTrue`) + `loadContentScripts(html, files, url)` (z IonScrape).
- `tests/fakeBrowser.js`: rozszerzony mock z IonScrape o `contextMenus` (`create`/`removeAll`/`onClicked`), `sidePanel.open`, `storage.session`, `scripting.registerContentScripts/unregisterContentScripts/getRegisteredContentScripts`, `executeScript({world:'MAIN'})` (wykonanie w osobnym kontekście `vm` z tym samym `document`), `permissions` (optional), `tabs.reload`, a od v0.6 `webRequest` (emisja hopów).

| Zestaw | Co sprawdza |
|---|---|
| `background.test.js` | panel z `action.onClicked`, `SET_TARGET_TAB`, `injectIfApproved` tylko na zatwierdzonych |
| `contextMenu.test.js` | `removeAll → create` bez duplikatów po 2× `onInstalled`; routing 9 pozycji; akcja raz (TTL, id) |
| `permissions.test.js` | odrzucanie wildcardów, warianty www/http(s), sync whitelisty |
| `selectorEngine.test.js`, `overlay.test.js`, `shadowDom.test.js` | port z IonScrape + kontrola regresji |
| `pageScan.test.js` | fixture'y `onpage/*`: meta, nagłówki, linki (absolutne, rel, landmark), obrazy, JSON-LD (także błędny) |
| `seo/*.test.js` | robots.txt (RFC 9309: najdłuższe dopasowanie, `$`, `*`), canonical, indeksowalność, hreflang, n-gramy PL (stop-words, interpunkcja, liczby), szerokość px snippetu |
| `ssr.test.js` | fixture'y `ssr/*.raw.html` + `*.rendered.html` → `*.expected.json` (klasy per element) |
| `ajax.test.js` | fixture'y `ajax/*`: jsdom z `runScripts:'dangerously'`, stub `fetch`/XHR/WS, netHook + MO → atrybucje T1/T2/T4 |
| `recorder.test.js` | register → reload → unregister; sprzątanie osieroconych rejestracji przy starcie SW |
| `export.test.js` | CSV (BOM, `;`, cudzysłowy), JSON, XLSX (arkusze), Markdown |
| `popup.test.js`, `options.test.js` | smoke całego UI na mocku: zakładki, ⤢ z `?tabId=`, bramka prywatności, baner zgody, akcja PPM z zamkniętym panelem |
| `strings.test.js` | każdy `data-str` w HTML ma klucz PL i EN; brak nieużywanych kluczy |
| `manifest.test.js` | lista uprawnień = dokładnie dozwolona (§4); brak `host_permissions`, `content_scripts`, `debugger`, `webRequest` w `permissions`; zgodność wersji `manifest.json` ↔ `package.json`; równość dwóch kopii `CONTENT_FILES` |

### 7.2 Fixture'y SSR/CSR (`tests/fixtures/ssr/`)
`pure-ssr`, `pure-csr` (pusty `#root` + render z JSON), `hydrate-replace` (identyczne węzły odtworzone), `react-streaming` (`<template id="B:0">` + `<div hidden id="S:0">`), `next-data` (`__NEXT_DATA__`), `rsc-flight` (`self.__next_f.push`), `jsonld-gtm` (JSON-LD dopisany skryptem), `noscript`, `ab-random` (dwa raw różnią się blokiem), `title-rewrite` (JS zmienia `document.title`), `canonical-js` (canonical dodany przez JS), `links-csr` (menu renderowane po JS), `lazy-images` (`data-src → src`), `shadow-open`, `sw-flag` (symulacja `serviceWorker.controller`).

### 7.3 Fixture'y AJAX (`tests/fixtures/ajax/`)
`xhr-innerhtml` (T2 wysoka), `jquery-like` (T2), `fetch-messagechannel` (render odroczony, T1), `ws-list` (WebSocket), `jsonp`, `graphql`, `rsc-text` (`text/x-component`), `common-strings` (niska unikalność → pewność niska), `prefetch-unused` (żądanie bez użycia nie może dostać atrybucji), `lazy-scroll`.

### 7.4 Ręczna lista kontrolna w Chrome (przed każdym wydaniem `0.y.0`)
Wzorem IonScrape („Do ręcznej weryfikacji w Chrome"): ikona → panel; ⤢; PPM na stronie, linku, obrazie i zaznaczeniu (z panelem otwartym i zamkniętym); domena bez zgody (prośba „kliknij jeszcze raz"); cofnięcie zgody w `chrome://extensions`; nagrywanie na 3 realnych SPA; brak błędów w konsoli strony; sandbox „bez JS"; eksport do Excela PL; uśpienie SW (`chrome://serviceworker-internals` → Stop) w trakcie akcji PPM; Chrome stabilny + Beta. **Od v1.0.0 pełna, skonsolidowana lista z polami na wynik: [RECZNA-LISTA-KONTROLNA.md](RECZNA-LISTA-KONTROLNA.md).**

### 7.5 Później
Playwright (`launchPersistentContext` z `--load-extension`, `--disable-extensions-except`), CI w GitHub Actions: `npm test` + `build-zip.sh` + artefakt. Pozycja w Pomysłach.

## 8. Wersjonowanie, paczka, publikacja

- **SemVer** jak IonScrape: `manifest.json.version` = `package.json.version` (test §7.1). Każdy punkt kolejki to podbicie `0.1.x` lub `0.y.0`; wpis ✅ w `ROADMAP.md` i sekcja w README.
- **Paczka:** `./scripts/build-zip.sh` (kopia z IonScrape, zmienione `ZIP_NAME="ion-seo-v${VERSION}.zip"`). `FILES=(manifest.json _locales background content icons lib options popup shared assets LICENSE THIRD-PARTY.md)` (od v1.0.0 z `_locales`, licencjami i kontrolą: `_locales` aktualne, brak plików deweloperskich w ZIP-ie). Bez `tests`, `docs`, `scripts`, `node_modules`, `package*.json`. Wynik: `dist/ion-seo-v<wersja>.zip`.
- **Pre-release (lokalnie):** `npm test && ./scripts/build-zip.sh`, potem załadowanie zipa w czystym profilu Chrome i lista §7.4.
- **Chrome Web Store (Q3 zmienione w S13 — materiały gotowe w `docs/cws/`, D-98; poniżej pierwotny plan, aktualna wersja: `docs/cws/CHECKLISTA-PUBLIKACJI.md`):**
  - Konto deweloperskie (opłata rejestracyjna jednorazowa [W]).
  - **Single purpose:** „Analiza SEO bieżącej strony w panelu bocznym". Każda funkcja w opisie mapuje się na ten cel (01 §0).
  - **Uzasadnienia uprawnień** w formularzu, w tym `scripting` (analiza DOM i nagrywanie po zgodzie), `optional_host_permissions` (per domena, w geście), `downloads`, `contextMenus`, `sidePanel`. Przy v0.6 dodatkowo `webRequest` (optional, tylko łańcuch przekierowań na zatwierdzonych domenach).
  - **Formularz praktyk prywatności:** brak zbierania danych. Odpowiedzi muszą odpowiadać §6; polityka prywatności pod stałym URL (np. ion301.com/ion-seo/privacy).
  - **Remote code: nie** (wszystko w paczce, `lib/` zwendorowane).
  - Listing PL + EN, 5 zrzutów (panel: Przegląd, SSR vs CSR z nakładką, Mapa AJAX, PPM, pełna karta), ikona 128 px, kafel promocyjny.
  - Strategia: najpierw **Unlisted** (Q3), publicznie po 4 tygodniach bez problemów.

## 9. Epiki, zadania i sprinty

Założenie: 1 osoba + Claude Code. Q4: **brak ograniczeń czasowych**, więc sprinty wyznaczają kolejność, a godziny są tylko szacunkiem. Szacunki obejmują testy jsdom i aktualizację README/ROADMAP. Kod przeniesiony z IonScrape liczony jako adaptacja.

| Sprint | Wydanie | Epik / zadania | h |
|---|---|---|---|
| **S0** | v0.1.0 | **Szkielet.** `manifest.json` (§4) 1 · `background.js`: panel z `action.onClicked`, `SET_TARGET_TAB`, `injectIfApproved`, sync whitelisty 3 · `contextMenu.js`: 9 pozycji, `removeAll→create`, `storage.session` + broadcast, `menuActions.js` w panelu (wykonanie raz, TTL) 4 · `layout.js/.css` (header, ⤢ `?tabId=`, stopka Ion) 2 · `strings.js` PL/EN + `applyStrings` 2 · `messaging.js`, `storage.js` 2 · `permissions.js` + baner „Zezwól" + Whitelist Manager w `options/` 3 · bramka prywatności 1 · port `overlay.js` + `selectorEngine.js` + `frames.js` + `pickStep.js` (karta elementu: tag, selektor CSS/XPath) 4 · `tests/helpers.js`, `fakeBrowser.js` (+ contextMenus, sidePanel, session, registerContentScripts), `run.js`, testy §7.1 dla szkieletu, `manifest.test.js` 6 · `build-zip.sh`, `package.json`, README (Prywatność, Instalacja), LICENSE 2 | **30** |
| S1 | v0.1.1 | `pageScan.js` + `seo/meta.js, headings.js, serpWidth.js, signatures.js` 8 · zakładki `overview.js`, `headings.js` 6 · `highlighter.js` (closed Shadow DOM, boksy, klik → panel) 5 · PPM „Analizuj stronę" / „Wskaż element" 1 · fixture'y onpage + testy 2 | 22 |
| S2 | v0.1.2 | `seo/links.js` (+ niecrawlowalne, anchory), `images.js`, `schema.js`, `social.js` 10 · zakładki `links.js`, `images.js`, `schema.js` 8 · port `shared/export/*` + XLSX arkusze + Markdown 5 · testy 3 | 26 |
| S3 | v0.1.3 | `rawFetch.js` (re-fetch, nagłówki, `redirected`, meta refresh/JS) 5 · `seo/robotsTxt.js` (RFC 9309) 5 · `canonical.js`, `indexability.js`, `bots.js`, `sitemap.js` 6 · zakładki `http.js`, `indexing.js` 4 · testy 2 | 22 |
| S4 | v0.1.4 | `seo/ngrams.js`, stop-words PL/EN, `textStats.js` 6 · `selection.js` + `selectionStep.js` + PPM „N-gramy z zaznaczenia" / „Analizuj zaznaczony tekst" 5 · zakres elementu (F-PCK-06) 2 · port Readability/Turndown → „Kopiuj jako Markdown" 3 · zakładka `content.js` + podświetlenie frazy 3 · testy 1 | 20 |
| S5 | v0.2.0 (1/2) | `seo/ssrMatch.js` (normalizacja, singletony, LCS nagłówków, multizbiory linków/obrazów, hash JSON-LD, shingle bloków) 10 · `ssrClassify.js` (6 klas, strumieniowanie, dane-JS, noscript) 6 · `diffWorker.js` 3 · fixture'y SSR + testy 5 | 24 |
| S6 | v0.2.0 (2/2) | zakładka `render.js` (tabela, filtry, eksport) 6 · nakładka klas + legenda + tooltip 4 · wariant „jak bot" + ostrzeżenia o rozbieżności 3 · sandbox „bez JS" + widok źródło vs DOM 4 · raport „Co widzi bot bez JS" + PPM „SSR vs CSR dla tego elementu" 3 | 20 |
| S7 | v0.3.0 (1/2) | **Spike** (4 h): `registerContentScripts` MAIN + `document_start` na optional host, kolejność względem skryptów strony, `tabs.reload` · `recorder.js` 4 · `main/netHook.js` (fetch, XHR, WS, ES, limity, token) 8 · `mutationLog.js` (WeakMap, stabilizacja) 4 · testy fakeBrowser 4 | 24 |
| S8 | v0.3.0 (2/2) | `seo/correlate.js` (indeks T1 z IDF, T2 `takeRecords`, T4) 8 · Resource Timing + rekonstrukcja ciał GET (F-NET-05) 3 · `domHook.js` (stack skryptu, `attachShadow`) 3 · zakładka `network.js` (lista, klik żądanie ↔ element, oś czasu F-SSR-05) 6 · PPM „Skąd pochodzi ten element" + fixture'y AJAX 4 | 24 |
| S9 | v0.4.0 | vendor `web-vitals` + `cwv.js` + zakładka `perf.js` (LCP/CLS highlight, zasoby) 8 · statusy linków (kolejka, jedno okno zgody) 6 · `batch.js` lista URL (status, final URL, meta z raw) z portem `urlList.js` 10 · PPM „Sprawdź ten link/obraz" 2 · testy 2 | 28 |
| S10 | v0.5.0 | `audit.js` + `auditRules.js` (~40 reguł) + reguły użytkownika 10 · `report.js` (HTML do druku, Markdown) 6 · migawki + diff (port `diff.js`/`history.js`) 6 · hreflang 4 · A11Y podstawowe 3 · `devTools.js` (CSS off, outline, informacje) 3 · **+ F-SCH-02 podstawa z S12 (D-68)** 12 | 44 |
| S11 ✅ | v0.6.0 (1/2) | `advanced.js` (`webRequest` opt-in: hopy, nagłówki, badge) + przełącznik ADV w opcjach + `tests/server/` 3xx 16 · ~~custom extraction~~ — poza zakresem, użyj IonScrape (D-94) | 26 |
| S12 ✅ | v0.6.0 (2/2) | ~~`schemaorg` słownik + reguły rich results ~12 typów + UI walidacji~~ — **podstawa wdrożona w S10 (D-68)**; zostaje: RDFa, kolejne typy (merchant listings, HowTo, Dataset…), zakresy wartości (`rangeIncludes`), przegląd reguł względem dokumentacji Google 8 | 8 |
| S13 ✅ | v1.0.0 | `_locales/pl|en/messages.json` z `strings.js` (skrypt mechaniczny) 4 · polityka prywatności + README pełne 4 · listing CWS, zrzuty, uzasadnienia 6 · pełny przebieg §7.4 + poprawki 8 · bufor na uwagi recenzji 4 | 26 |
| | | **Razem do v1.0** | **344** |
| v1.0.1 ✅ | v1.0.1 | Audyt UX (UX-1…UX-8, UX-2b), F-SCH-04…07 — D-101…D-106 | — |
| v1.1.0 ✅ | v1.1.0 | Zasoby, Cache, Ciasteczka, HAR-lite, „Wyłącz JS” — D-107…D-120; przebieg D w Chromium | — |
| v1.2.0 ✅ | v1.2.0 | `shared/seo/har.js` + `background/harCapture.js` + `popup/modules/har.js` (HAR 1.2, redakcja, import, porównanie) · F-CCH-01 przez `webRequest` · `shared/seo/{cmp,trackers,privacy}.js` + `content/privacyScan.js` + `popup/modules/privacy.js` (Prywatność / RODO część 1, F-RES-06 przez Event Timing) · usunięcie trybu „Zakładki” · IA-04 (`P.enhanceCards`), PF-01 (kolejka renderu), PF-02 (etapy SSR) · przebieg E w Chromium (`tests/server/privacyServer.js`) — D-121…D-130 | — |
| v1.3.0 ✅ | v1.3.0 | `shared/seo/banner.js` (F-GDPR-04, pomiar banera w `content/privacyScan.js`) · `shared/seo/consentTest.js` + `popup/modules/privacyTest.js` (F-GDPR-02/03: tryb czysty z widoku Prywatność, kroki po odrzuceniu / akceptacji klikane przez użytkownika) · `shared/seo/privacyReport.js` (F-GDPR-10: obszary, zalecenia, raport do druku przez `reportHtml.js` z `notice`, migawki `ionseo_privacy_snapshots`) · `tests/privacy2.test.js` · przebieg F w Chromium (strony `/g/`, `/g/wall` w `tests/server/privacyServer.js`) — D-132…D-137 | — |
| v1.4.0 ✅ | v1.4.0 | `shared/seo/{stemPl,entities,tfidf}.js` + `popup/modules/competitors.js` (F-CNT-03…06) · `content/serpScan.js` + `popup/modules/serp.js` (F-SERP-01/02) · `popup/modules/botUa.js` (F-HTTP-07, reguła DNR UA) · T3 w `content/main/netHook.js` / `content/mutationLog.js` / `shared/seo/correlate.js` · badge po analizie (`background/background.js`) · CrUX Vis · `.github/workflows/ci.yml` — D-138…D-150; przebieg G w Chromium | — |

**Zależności krytyczne:** S0 → wszystko; S1 (`pageScan`, `highlighter`) → S2, S5, S6; S3 (`rawFetch`) → S5; S5 → S6 → S8; spike S7 → S7/S8 (jeśli negatywny, plan B: tylko etapy 1–2 z 01 §6.5 + rekonstrukcja ciał); S9 (kolejka zgód) → S11.

**Podział pracy z Claude Code:** Claude pisze kod modułu + testy jsdom według ID funkcji i kryteriów z 02. Właściciel robi przegląd, test ręczny §7.4 i decyzje UX. Każde zadanie zaczyna się od fixture'a (test czerwony), potem implementacja.

## 10. Ryzyka i mitygacje

| # | Ryzyko | Prawd. | Wpływ | Mitygacja |
|---|---|---|---|---|
| R1 | Re-fetch daje inny HTML niż nawigacja (A/B, SW, WAF, personalizacja) | wysokie | wysoki (fałszywe wnioski) | Etykieta źródła, 2 warianty (user/bot), detekcja rozbieżności (01 §6.3), dowód „bajt w bajt" jako przyszły ADV `debugger` |
| R2 | Atrybucja AJAX w React/Vue tylko heurystyczna | wysokie | średni | T1 z IDF i progami, pewność + metoda w UI, fixture'y z odroczonym renderem, język „prawdopodobnie" w raportach |
| R3 | Hooki MAIN psują strony lub konfliktują z zone.js/Sentry | średnie | wysoki | Hooki tylko w obserwacji/nagrywaniu, minimalne wrappery, bez podmiany `Promise`, wyłącznik, test na 10 realnych stronach (kryterium v0.3) |
| R4 | `registerContentScripts` + reload nie startuje przed skryptami strony w każdym przypadku | niskie–średnie | średni | Spike S7; plan B (etapy 1–2 + rekonstrukcja ciał) |
| R5 | Wydajność na dużych DOM (30k+ węzłów, długie SPA) | średnie | średni | Jeden przebieg `pageScan`, Worker, limity (MO, ciała, tokeny), stabilizacja, komunikaty o przycięciu |
| R6 | Limit `storage.session` / `local` (~10 MB) | średnie | niski | Nagrania tylko w session z limitem 8 MB, migawki z retencją, eksport od razu |
| R7 | Uśpienie SW w trakcie akcji PPM / nagrywania | średnie | niski | Stan w `storage.session`, listenery synchroniczne, sprzątanie rejestracji przy starcie SW, TTL akcji |
| R8 | Recenzja CWS: szerokie `optional_host_permissions`, później `webRequest` | średnie | średni | Single purpose, uzasadnienia, wszystko optional i w geście, Unlisted najpierw, `debugger` poza v1.0 |
| R9 | Element pod PPM nieznany na domenie bez zgody | wysokie | niski | Komunikat „kliknij jeszcze raz" (jak IonScrape) + proaktywne wstrzyknięcie po zgodzie |
| R10 | Zmienność formatów frameworków (RSC, Nuxt) i reguł Google | średnie | niski | `signatures.js` i `auditRules.js` z datami, fixture'y per format, aktualizacja z wydaniami |
| R11 | Brak bundlera utrudni duże moduły (powtórzenia, kolejność ładowania) | niskie | niski | Wzorzec IonScrape (IIFE + namespace, wywołania po starcie), test kolejności `CONTENT_FILES`, czysta logika w `shared/seo/` |
| R12 | Licencje bibliotek (GPL Web Developer) | niskie | wysoki | Kod WD nie jest kopiowany; tylko MIT/Apache w `lib/` z plikami licencji |

## 11. Definition of Done (dla każdej funkcji F-…)

1. Kod w strukturze §3; logika bez `chrome.*` w `shared/seo/`, UI w `popup/modules/<moduł>.js`, content w `content/`.
2. Test jsdom (fixture + `expected`) dla ścieżki szczęśliwej i ≥ 1 przypadku brzegowego; `npm test` zielony; błąd znaleziony ręcznie dostaje test regresji.
3. Wszystkie napisy w `shared/strings.js` (PL + EN); brak tekstów zakodowanych w HTML/JS.
4. Brak nowych uprawnień poza §4 (sprawdza `manifest.test.js`); nowe żądanie sieciowe tylko w geście i po `Permissions.contains`.
5. Dane strony renderowane przez `textContent`; brak `innerHTML` z danych strony; limity rozmiaru.
6. Działa w panelu i w pełnej karcie (⤢); jeśli funkcja ma pozycję PPM, działa także z zamkniętym panelem.
7. Eksport (jeśli tabela): CSV/JSON/XLSX zgodne z `export.test.js`.
8. README zaktualizowany (Funkcje, ewentualnie Prywatność i Znane ograniczenia); `ROADMAP.md` ma ✅ z numerem wersji; wersja podbita w `manifest.json` i `package.json`.
9. `./scripts/build-zip.sh` buduje paczkę; ręczna lista §7.4 dla dotkniętego obszaru odhaczona w Chrome stabilnym.
