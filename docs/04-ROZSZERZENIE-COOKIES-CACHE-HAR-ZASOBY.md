# Rozszerzenie: ciasteczka, cache, HAR i zasoby strony (propozycja v1.1)

Status: **v1.1.0 i v1.2.0 wdrożone (2026-12-20) — wszystkie funkcje z tego dokumentu ✅** (v1.3.0 nie dodaje tu nic nowego — sprawdzone, brak pozycji 📋, D-135; tryb czysty F-CKI-05 jest od v1.3.0 także krokiem 1 „Test zgód” w module Prywatność, D-133) — zakres zmieniony decyzją właściciela (D-107): zarządzanie ciasteczkami i cache weszło już w v1.1.0 (opt-in), a nie w v1.3; v1.2.0: pełny HAR 1.2 (D-126), nagłówki przez `webRequest` (D-127), zasoby przed zgodą (D-121). Legenda: ✅ wdrożone · 🟡 częściowo · 📋 zaplanowane. Decyzje: D-107…D-119, D-121, D-126, D-127 w [DECYZJE.md](DECYZJE.md). Zakres: SEO techniczne, wydajność i prywatność strony — nie scrapowanie (to IonScrape). Zasady bez zmian: 100% lokalnie, zero telemetrii, uprawnienia tylko opcjonalne i włączane świadomie.

## 1. Co już mamy (baza)
Resource Timing + rekonstrukcja żądań (F-NET-*), `netHook` (fetch/XHR/WS), zakładka Wydajność (LCP/CLS, zasoby), opcjonalne `webRequest` (łańcuchy 3xx). Brakuje: ciasteczek, diagnostyki cache, eksportu HAR i zbiorczej analizy zasobów.

## 2. Funkcje

### Moduł Zasoby (F-RES) — bez nowych uprawnień
| ID | Funkcja | Źródło danych | Koszt |
|---|---|---|---|
| F-RES-01 ✅ | Licznik i waga zasobów wg typu (HTML/CSS/JS/obrazy/fonty/media/XHR/inne), transfer vs. po rozpakowaniu, liczba żądań, liczba domen | Resource Timing (`transferSize`, `encodedBodySize`, `decodedBodySize`) | S |
| F-RES-02 ✅ | Zasoby 1st vs 3rd party, ranking domen zewnętrznych (liczba, waga, czas), klasyfikacja (analityka/reklamy/CDN/fonty/widgety) lokalną listą | Resource Timing + lokalna lista domen | M |
| F-RES-03 ✅ | Budżety: ostrzeżenia przy przekroczeniu (np. >100 żądań, >2 MB JS, >5 domen zewn.), progi w Ustawieniach | j.w. | S |
| F-RES-04 ✅ | Zasoby blokujące render (CSS/JS w `<head>` bez `async/defer`), duplikaty (ten sam plik 2×), niezminifikowane/niespakowane (brak kompresji wg `encoded` ≈ `decoded`), obrazy większe niż wyświetlane, brak `width/height`, brak lazy-load poniżej folda | DOM + Resource Timing | M |
| F-RES-05 ✅ | Oś czasu/wodospad (waterfall) uproszczony z Resource Timing; klik zasób ↔ element na stronie | Resource Timing | M |
| F-RES-06 ✅ v1.2.0 (D-121) | Zasoby ładowane PRZED zgodą (bannerem cookies) — lista żądań wykonanych do momentu interakcji z CMP; **wdrożone w widoku Prywatność / RODO**: granica = pierwsza interakcja z kartą (Event Timing `first-input`), pewność wysoka po trybie czystym lub przy widocznym banerze bez interakcji, przy zapisanej decyzji CMP — tylko wskazówka | Resource Timing + Event Timing (bez recordera) | M |

### Moduł Ciasteczka (F-CKI) — opcjonalne uprawnienie `cookies`
| ID | Funkcja | Uwagi | Koszt |
|---|---|---|---|
| F-CKI-01 ✅ | Lista ciasteczek strony: nazwa, domena, ścieżka, wygaśnięcie (sesyjne/trwałe, dni), `Secure`, `HttpOnly`, `SameSite`, rozmiar, 1st/3rd party; widok bez `cookies`: tylko `document.cookie` (bez HttpOnly) z ostrzeżeniem | `chrome.cookies` (opt-in) lub `document.cookie` | M |
| F-CKI-02 ✅ | Klasyfikacja (niezbędne / analityka / marketing / funkcjonalne) lokalną bazą wzorców nazw (_ga, _fbp, _gcl_*, IDE, …) + oznaczenie „ustawione przed zgodą" | lokalna lista | M |
| F-CKI-03 ✅ | Audyt: brak `Secure`/`SameSite`, zbyt długa żywotność, ogromny rozmiar nagłówka Cookie (limit ~4 KB/ciasteczko, ~8 KB nagłówek), ciasteczka na parametrach URL | reguły w Audycie | S |
| F-CKI-04 ✅ | Edycja/usuwanie/dodanie ciasteczka, „wyczyść ciasteczka tej domeny", eksport/import JSON (do testów A/B, logowania, wersji bez zgód) | `chrome.cookies.set/remove`; potwierdzenie przed usunięciem | M |
| F-CKI-05 ✅ | „Tryb czysty": test strony po wyczyszczeniu ciasteczek+storage domeny (jak nowy użytkownik) → przeładowanie → porównanie z obecnym stanem (banner, SSR/CSR, personalizacja) | CKI-04 + SSR | M |

### Moduł Cache (F-CCH)
| ID | Funkcja | Uwagi | Koszt |
|---|---|---|---|
| F-CCH-01 ✅ HEAD na kliknięcie (v1.1.0, D-109) + „Odczytaj nagłówki wszystkich zasobów” przez `webRequest` (v1.2.0, D-127) | Polityka cache per zasób: `Cache-Control`, `Expires`, `ETag`, `Last-Modified`, `Age`, `Vary`, CDN (nagłówki `cf-cache-status`, `x-cache`, `x-served-by`…) | nagłówki z re-fetch (same-origin) lub `webRequest` (opt-in); bez nich: tylko wnioski z Resource Timing | M |
| F-CCH-02 ✅ | Status z cache przeglądarki: `transferSize == 0` = cache/memory; liczba trafień przy 2. wejściu | Resource Timing | S |
| F-CCH-03 ✅ | Audyt cache: statyczne zasoby bez długiego `max-age`, brak `immutable` przy hashowanych plikach, HTML z długim cache, brak walidatorów (ETag/Last-Modified), `no-store` na statykach, `Vary: *` | reguły w Audycie | S |
| F-CCH-04 ✅ | Czyszczenie cache: „Przeładuj bez cache" (`tabs.reload({bypassCache:true})` — bez uprawnień) oraz „Wyczyść cache/storage tej domeny" (`browsingData` z `origins`, opt-in) | potwierdzenie; opcje: cache, cookies, localStorage, IndexedDB, Service Worker | M |
| F-CCH-05 ✅ | Service Worker i Cache Storage strony: lista zarejestrowanych SW, scope, cache'y i wpisy (nazwy, liczba), „wyrejestruj SW" — ważne dla SSR/CSR (SW zmienia odpowiedzi) | `navigator.serviceWorker`, `caches` w kontekście strony | M |
| F-CCH-06 ✅ | Test „zimny vs ciepły start": dwa pomiary (po wyczyszczeniu i po ponownym wejściu), różnica liczby żądań/bajtów/LCP | CCH-04 + Wydajność | M |

### Moduł HAR (F-HAR)
| ID | Funkcja | Uwagi | Koszt |
|---|---|---|---|
| F-HAR-01 ✅ v1.2.0 (D-126, D-127) | **Eksport HAR 1.2 z nagrania** (przeładuj z nagrywaniem): żądania, odpowiedzi, czasy, rozmiary, statusy; nagłówki — pełne przy włączonym `webRequest`, w trybie podstawowym z ograniczeniami (brak nagłówków odpowiedzi cross-origin, brak ciał) i jawnym ostrzeżeniem w `_comment`/UI | recorder + netHook + webRequest | L |
| F-HAR-02 ✅ v1.2.0 | **Redakcja przed zapisem** (domyślnie ON): usunięcie `Authorization`, `Cookie`, `Set-Cookie`, tokenów w URL/POST, ciał odpowiedzi; podgląd co zostanie usunięte; ostrzeżenie, że HAR zawiera dane wrażliwe | zgodnie z D-… (redakcja jak w mapie AJAX) | M |
| F-HAR-03 ✅ v1.2.0 | **Import HAR** (z DevTools/innego narzędzia) do analizy w panelu: te same raporty zasobów, wodospad, audyt cache/cookies, bez dotykania sieci | czysto lokalnie | M |
| F-HAR-04 ✅ v1.2.0 | **Porównanie dwóch HAR/nagrań** (przed/po wdrożeniu): różnice w liczbie żądań, wadze, nowe/usunięte domeny, zmiany cache | diff | M |
| F-HAR-05 ✅ HAR-lite (D-115) | Eksport do innych formatów: CSV listy żądań, Markdown raportu zasobów, JSON | port eksporterów | S |

## 3. Uprawnienia i prywatność
- **Nowe uprawnienia opcjonalne:** `cookies` (F-CKI-01/04/05), `browsingData` (F-CCH-04). Oba w `optional_permissions`, żądane dopiero po kliknięciu „Włącz zarządzanie ciasteczkami/cache", z opisem konsekwencji; wyłączenie = `permissions.remove`. `manifest.test.js` pilnuje, że nie ma ich w `permissions`.
- **Wrażliwość:** ciasteczka i HAR zawierają dane uwierzytelniające. Zasady: nic nie opuszcza urządzenia; dane tylko w pamięci panelu/`storage.session`; domyślna redakcja w eksporcie; jednoznaczne ostrzeżenie przed zapisem i przed „importem ciasteczek"; brak automatycznego odczytu na stronach bez zgody.
- **Polityka CWS:** więcej opcjonalnych uprawnień wydłuża recenzję — uzasadnienia dopisać do `docs/cws/`; plan B: wydanie bez `cookies`/`browsingData` (F-CKI-01 w trybie `document.cookie`).
- **Granica z IonScrape:** edycja i eksport ciasteczek służą testowaniu strony (SEO/wydajność/prywatność), nie sesjom scrapera; nie dodajemy zarządzania sesjami logowania ani automatyzacji.

## 4. Priorytety i proponowane wydanie

> **Stan po v1.2.0:** wszystkie funkcje F-RES/F-CCH/F-CKI/F-HAR wdrożone (F-HAR-01…04, F-CCH-01 przez `webRequest`, F-RES-06 — D-121, D-126, D-127). **Stan po v1.1.0:** zrealizowano F-RES-01…05, F-CCH-02…06 (F-CCH-01 częściowo), F-CKI-01…05 (opt-in `cookies`, `browsingData`), F-HAR-05 (HAR-lite) oraz F-DEV-06 „Wyłącz JS na tej karcie” (opt-in `declarativeNetRequestWithHostAccess`, D-114). Na v1.2.0: pełny HAR 1.2 z redakcją i importem (F-HAR-01…03), nagłówki cache przez `webRequest` (F-CCH-01), F-RES-06 razem z GDPR część 1. Tabela poniżej to pierwotny plan (historycznie).
| Wydanie | Zakres | Powód |
|---|---|---|
| v1.1.0 | F-RES-01…05, F-CCH-02/03 (audyt w oparciu o Resource Timing), F-CKI-01 (tryb `document.cookie`), F-HAR-05 | Bez nowych uprawnień; duża wartość dla marketera („ile ważą trackery, ile żądań") |
| v1.2.0 | F-HAR-01/02/03, F-CCH-01/05, F-RES-06 | HAR i nagłówki cache — wymaga `webRequest` opt-in; kluczowe: redakcja |
| v1.3.0 | `cookies` + `browsingData` opt-in: F-CKI-01 (pełne)/02/03/04/05, F-CCH-04/06, F-HAR-04 | Najwięcej uprawnień/ryzyka recenzji — na końcu |

## 5. Ograniczenia do pilnowania
- Resource Timing: cross-origin bez `Timing-Allow-Origin` zwraca zera dla rozmiarów — UI oznacza „nieznane", nie „0".
- HAR bez `debugger`/`webRequest` nie ma ciał odpowiedzi ani pełnych nagłówków — eksport jest „HAR z ograniczeniami" i tak jest nazwany. Pełny HAR (z ciałami) = tryb `debugger`, nadal osobna decyzja użytkownika.
- Sprawdzenie, czy zasób „był z cache", jest szacunkiem (`transferSize==0` bywa też zasobem cross-origin bez TAO).
- Klasyfikacja ciasteczek/domen to lokalna lista wzorców — wymaga utrzymania i jest wersjonowana z datą.
