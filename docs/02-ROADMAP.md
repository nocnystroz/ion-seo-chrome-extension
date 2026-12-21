# 02 — Roadmapa rozszerzona: Ion SEO

> Wersja 0.3 (2026-12-20): pytania Q1–Q10 rozstrzygnięte, v0.1.0 wdrożone. **Główna roadmapa to [../ROADMAP.md](../ROADMAP.md)** (format IonScrape: ✅🚧📋, kolejka numerowana). Ten dokument jej nie powtarza. Dodaje kryteria wyjścia, zależności, wskaźniki sukcesu, widok Now/Next/Later i otwarte pytania.
> ID funkcji: [01-PRZEGLAD-FUNKCJI.md](01-PRZEGLAD-FUNKCJI.md). Zadania i godziny: [03-PLAN-WDROZENIA.md](03-PLAN-WDROZENIA.md).

Legenda: ✅ zrobione · 🚧 w toku · 📋 zaplanowane

## 1. Fazy i wydania

Numeracja jak w IonScrape: `0.1.x` to przyrosty funkcji (każdy pozwala na samodzielne użycie wtyczki rozpakowanej), `0.y.0` to kamienie milowe, `1.0.0` to publikacja w Chrome Web Store.

| Faza | Wydanie | Pkt kolejki | Cel | Szac. h |
|---|---|---|---|---|
| Szkielet | v0.1.0 | 1 | Działająca powłoka bez funkcji SEO | 30 |
| On-page | v0.1.1–0.1.4 | 2–5 | Codzienny audyt on-page bez innych wtyczek | 90 |
| **MVP** | **v0.2.0** | 6 | SSR vs CSR per element: wyróżnik | 44 |
| Wyróżnik+ | v0.3.0 | 7 | Mapa AJAX z nagrywaniem | 48 |
| Rozbudowa | v0.4.0–0.5.0 | 8–9 | Wydajność, linki, audyt, raport | 60 |
| ADV | v0.6.0 | 10 | Pełny łańcuch przekierowań (opt-in `webRequest`), walidacja schema | 46 |
| Publikacja | v1.0.0 ✅ (paczka) | 11 | `_locales`, polityka prywatności, przegląd końcowy, materiały CWS (Q3 zmienione w S13 — D-98); ręczny przebieg i publikacja — właściciel (O-2, O-3) | 26 |
| Porządki UX | v1.0.1 ✅ | 12 | Mega menu, moduły, audyt UX, dane strukturalne po ludzku (D-101…D-106) | — |
| Dane strony | v1.1.0 ✅ | 13 | Zasoby, Cache, Ciasteczka (opt-in `cookies`/`browsingData`), HAR-lite, „Wyłącz JS” (D-107…D-120) | — |
| HAR i prywatność | v1.2.0 ✅ | 14 | HAR 1.2 z redakcją, importem i porównaniem, cache przez `webRequest`, Prywatność / RODO część 1 z zasobami przed zgodą, usunięcie trybu „Zakładki”, IA-04 / PF-01 / PF-02 (D-121…D-130) | — |
| RODO część 2 | v1.3.0 ✅ | 15 | F-GDPR-02, 03, 04, 10: ocena banera z pomiaru, półautomatyczny test zgód przed / po odrzuceniu / po akceptacji, raport RODO do druku z zaleceniami i migawkami; bez nowych uprawnień (D-132…D-137) | — |
| Treść, SERP, UA bota, CI | v1.4.0 ✅ | 16 | F-CNT-03…06, F-SERP-01/02, F-HTTP-06 (bez ADV), F-HTTP-07 / F-SSR-09 (UA bota przez DNR), F-CWV-04 (CrUX Vis), T3 (eksperyment), CI, przygotowanie do GitHub (D-138…D-150) | — |
| Poza zakresem | — | — | `debugger` (F-SSR-11, F-NET-07), crawler, scrapowanie, link score (D-148) | — |

Razem do v1.0 ok. **344 h** (rozbicie: 03-PLAN-WDROZENIA §9).

## 2. Kryteria wyjścia i zależności

### v0.1.0 — Szkielet
**Zakres:** F-UI-01…06, F-PCK-01…03, F-CFG-01 (szkielet).
**Zależności:** brak. Kod szkieletu przenosimy z IonScrape (ten sam autor, MIT): `layout.js`, `messaging.js`, `permissions.js`, `storage.js`, `overlay.js`, `selectorEngine.js`, `frames.js`, `captureMenu.js` → `contextMenu.js`, `tests/helpers.js`, `tests/fakeBrowser.js`, `build-zip.sh`.
**Kryteria wyjścia:**
- Klik w ikonę otwiera panel; ⤢ otwiera pełną kartę z `?tabId=`, a narzędzie celuje w kartę docelową, nie w siebie.
- Menu PPM „Ion SEO ▸" ma 9 pozycji; po restarcie przeglądarki nie ma duplikatów; akcja z zamkniętym panelem wykonuje się dokładnie raz po jego otwarciu.
- Picker: hover-highlight, klik zwraca selektor CSS i XPath (także w otwartym Shadow DOM), Esc anuluje.
- Zgoda na domenę przez natywne okno; cofnięcie w `chrome://extensions` aktualizuje Whitelist Manager.
- `npm test` zielony (≥ 40 asercji: menu, routing akcji, permissions, picker, layout); `./scripts/build-zip.sh` tworzy `dist/ion-seo-v0.1.0.zip`, który ładuje się w Chrome bez błędów.
- Napisy UI wyłącznie z `shared/strings.js` (PL i EN).

### v0.1.1–0.1.4 — On-page
**Zależności:** v0.1.0. `content/pageScan.js` (jeden przebieg po DOM) zasila wszystkie zakładki.
**Kryteria wyjścia:**
- Na 10 stronach referencyjnych (fixture'y + 5 realnych: WordPress, WooCommerce, Shopify, Next.js, SPA React) wartości title/description/canonical/robots/H1–H6/linki zgadzają się z ręcznym sprawdzeniem w DevTools (0 rozbieżności w polach singletonowych).
- Analiza strony ≤ 1,5 s dla 3k węzłów DOM i ≤ 4 s dla 30k (pomiar `performance.now()` w content scripcie).
- Eksport CSV/JSON/XLSX każdej tabeli otwiera się poprawnie w Excelu PL (BOM, `;`).
- PPM „N-gramy z zaznaczenia" działa na domenie **bez zgody** (z `info.selectionText`).

### v0.2.0 — MVP (SSR vs CSR, analiza po fakcie)
**Zależności:** v0.1.3 (re-fetch, `rawFetch.js`), v0.1.1 (`pageScan.js`), `highlighter.js`.
**Kryteria wyjścia:**
- Fixture'y `tests/fixtures/ssr/` (czysty SSR, czysty CSR, hydratacja z wymianą węzłów, React streaming z `<template>`, Next `__NEXT_DATA__`, RSC `self.__next_f`, JSON-LD z „GTM", noscript, A/B losowy) klasyfikowane w 100% zgodnie z oczekiwanym plikiem `.expected.json`.
- Na 5 realnych stronach JS-heavy: ręczna weryfikacja 20 losowych elementów, ≥ 90% poprawnych klas.
- Ostrzeżenie o rozbieżności re-fetcha pojawia się dla strony z SW i dla strony-wyzwania (fixture).
- Widok „bez JS" (sandbox iframe) działa w pełnej karcie. Weryfikacja ręczna CSP.
- Raport „Co widzi bot bez JS" eksportowany do Markdown.

### v0.3.0 — Mapa AJAX
**Zależności:** v0.2.0; spike w Sprincie S7 (03-PLAN §9): `registerContentScripts` z `world:'MAIN'` + `document_start` + `tabs.reload` na domenie z optional host permission.
**Kryteria wyjścia:**
- Fixture'y `tests/fixtures/ajax/` (vanilla XHR → innerHTML, fetch → React-like render przez `MessageChannel`, WebSocket → lista, JSONP, lazy-load po scrollu): T1 przypisuje właściwe żądanie z pewnością ≥ „średnia" w ≥ 90% elementów CSR; T2 „wysoka" dla vanilla/jQuery.
- Narzut nagrywania na fixture SPA (5k węzłów, 50 żądań): ≤ 15% czasu do `load`.
- Wyłącznik „bez hooków sieci" działa; po zakończeniu nagrywania `getRegisteredContentScripts()` zwraca pustą listę.
- Zero błędów w konsoli strony na 10 realnych stronach z hookami.

### v0.4.0–0.5.0 — Rozbudowa
**Zależności:** v0.1.x; F-HTTP-05 korzysta z wzorca „jedno okno zgody na wiele domen" z IonScrape (`urlList.js`).
**Kryteria wyjścia:** CWV zgodne z panelem Performance DevTools ±10% (LCP/CLS); lista 200 URL bez wycieku pamięci w karcie ⤢; raport HTML drukuje się do PDF na A4 bez uciętych tabel; migawki mieszczą się w budżecie (test przycinania).

### v0.6.0 — Tryb zaawansowany (`webRequest`)
**Zależności:** decyzja właściciela (pytanie Q2); v0.4.0.
**Kryteria wyjścia:** łańcuch dla fixture 301 → 302 → 307 → 308 → 200 (lokalny serwer testowy w `tests/server/`) odtworzony w 100%; brak zdarzeń dla hostów bez zgody (test); wyłączenie ADV usuwa uprawnienie i listenery.

### v1.0.0 — Publikacja
**Zależności:** wszystkie powyższe; konto deweloperskie CWS.
**Kryteria wyjścia:** checklista CWS (03-PLAN §8) w całości odhaczona; polityka prywatności opublikowana; listing PL+EN; pozytywna recenzja (status „Published", ewentualnie najpierw „Unlisted").
**Stan (2026-12-20):** paczka `dist/ion-seo-v1.0.0.zip` gotowa (npm test 1562/1562, Chromium 200/200); polityka `docs/PRIVACY.md`, listing PL+EN, uzasadnienia, zrzuty i checklista w `docs/cws/` (D-98). Do zrobienia przez właściciela: ręczna lista [RECZNA-LISTA-KONTROLNA.md](RECZNA-LISTA-KONTROLNA.md), publikacja polityki pod URL, konto i wysyłka ([cws/CHECKLISTA-PUBLIKACJI.md](cws/CHECKLISTA-PUBLIKACJI.md)).

### v1.2.0 — HAR 1.2, cache przez `webRequest`, Prywatność / RODO część 1
**Zależności:** v1.1.0 (Zasoby, Cache, Ciasteczka, tryb czysty), v0.6.0 (tryb zaawansowany), v0.3.0 (recorder).
**Kryteria wyjścia:** HAR 1.2 z nagrania otwiera się jako poprawny JSON 1.2, redakcja domyślnie włączona i sekret z nagłówka / adresu nie trafia do pliku ani do `storage.*`; import odporny na złośliwe pliki (limity przed `JSON.parse`, bez prototype pollution); nagłówki cache wszystkich zasobów ze zgodą przez `webRequest`; moduł Prywatność bez żądań sieciowych poza „Sprawdź treść polityki” (ta sama domena), z zastrzeżeniem „nie porada prawna” w UI i eksportach; zasoby przed zgodą z granicą = pierwsza interakcja; brak trybu „Zakładki”; `npm test` i `verify-chromium.js` zielone.
**Stan (2026-12-20):** spełnione w jsdom i Chromium (przebieg E, D-130); weryfikacja prawna reguł — właściciel (O-4); ręczne punkty: [RECZNA-LISTA-KONTROLNA.md](RECZNA-LISTA-KONTROLNA.md) §12b.

### v1.4.0 — domknięcie docs/01
**Zależności:** v0.1.4 (n-gramy, `textStats`), v0.2.0 (SSR vs CSR „jak bot”), v0.3.0 (hooki MAIN, `correlate`), v0.4.0 (Lista URL), v1.1.0 (opcjonalne `declarativeNetRequestWithHostAccess`).
**Kryteria wyjścia:** bez nowych uprawnień w manifeście; SERP bez żądań i kliknięć (test statyczny + Chromium); TF-IDF: żądania tylko po kliknięciu, jedno okno zgody, bez cookies, HTML konkurencji nie w eksporcie; reguła UA tylko dla żądań wtyczki i zdejmowana po pobraniu (Chromium); T3 nigdy samo nie przypisuje; `npm test` w CI.
**Stan (2026-12-21):** spełnione w jsdom i Chromium (przebieg G, D-151); ręczne punkty: [RECZNA-LISTA-KONTROLNA.md](RECZNA-LISTA-KONTROLNA.md) §6e.

### v1.3.0 — Prywatność / RODO część 2
**Zależności:** v1.2.0 (moduł Prywatność, F-RES-06), v1.1.0 (tryb czysty F-CKI-05, opcjonalne `cookies`), v0.5.0 (raport do druku).
**Kryteria wyjścia:** wtyczka nigdy nie klika w baner (test w Chromium: na stronie tylko kliknięcie użytkownika); stan „przed zgodą” w czystym stanie wyłącznie po potwierdzeniu, z kopią tylko w `storage.session`; porównanie po odrzuceniu wskazuje usługi i ciasteczka ustawione po decyzji, a pingi Google z sygnałem odmowy nie są ryzykiem; ocena banera z pomiaru w Blinku (rozmiar, kontrast WCAG, styl, nakładka) bez fałszywych ryzyk dla banera ukrytego; raport RODO z zastrzeżeniem „nie porada prawna” w UI, druku, .html i eksportach, bez języka orzekającego (test); migawki RODO bez wartości ciasteczek, pól formularzy i zapytania w adresie, usuwanie po potwierdzeniu; bez nowych uprawnień; `npm test` i `verify-chromium.js` zielone.
**Stan (2026-12-21):** spełnione w jsdom i Chromium (przebieg F, D-137); weryfikacja prawna reguł, progów i zaleceń — właściciel (O-4); ręczne punkty: [RECZNA-LISTA-KONTROLNA.md](RECZNA-LISTA-KONTROLNA.md) §6d.

## 3. Widok Now / Next / Later

| Now (v0.1.0–0.2.0) | Next (v0.3.0–0.5.0) | Later (v0.6.0+) |
|---|---|---|
| Szkielet: panel, ⤢, PPM, picker, zgody, strings, testy, zip | Mapa AJAX + nagrywanie (F-NET-01…06) | `webRequest` opt-in: pełny łańcuch 3xx (F-HTTP-03) |
| Przegląd, nagłówki, linki, obrazy, schema, social | Oś czasu elementów (F-SSR-05) | Walidacja schema.org + rich results (F-SCH-02) |
| Indeksacja + HTTP z re-fetcha, robots.txt, AI-boty | CWV + LCP/CLS highlight | ~~Custom extraction (F-CNT-09)~~ — poza zakresem, użyj IonScrape (D-94) |
| N-gramy, zaznaczenie, Markdown | Statusy linków, lista URL (status/final URL) | `debugger` opt-in (F-SSR-11, F-NET-07) |
| **SSR vs CSR per element + nakładka + „bez JS"** | Audyt 40 reguł, raport HTML/PDF, migawki | Lista URL raw / spider, SERP, TF-IDF, odmiana PL |

## 4. Wskaźniki sukcesu

Brak telemetrii, więc mierzymy lokalnie i ręcznie.

| Wskaźnik | Cel | Jak mierzymy |
|---|---|---|
| Zastąpienie wtyczek | Po v0.2.0 właściciel nie otwiera SEOquake / SiteAnalyzer / Web Developer przy audycie on-page | Dziennik właściciela, 4 tygodnie |
| Czas „pierwszej odpowiedzi" | „Czy H1/treść/linki są w SSR?" ≤ 10 s od kliknięcia | Stoper na 10 stronach |
| Trafność SSR/CSR | ≥ 90% (realne), 100% (fixture'y) | Kryteria v0.2.0 |
| Trafność atrybucji AJAX | ≥ 90% elementów CSR z poprawnym żądaniem na fixture'ach | Kryteria v0.3.0 |
| Użycie w deliverables | Eksport SSR/CSR lub AJAX w ≥ 3 raportach dla klientów w kwartale | Właściciel |
| Stabilność | 0 zgłoszeń „wtyczka zepsuła stronę" na 50 analizowanych domenach | Lista kontrolna |
| Jakość kodu | `npm test` zielony przy każdym wydaniu; każdy znaleziony błąd ma test regresji | DoD |
| Po publikacji | Ocena ≥ 4,5, 0 odrzuceń recenzji z powodu uprawnień | CWS Dashboard |

## 5. Pytania do właściciela — rozstrzygnięte (2026-12-20)

Pełny rejestr z opcjami, uzasadnieniem i listą do sprawdzenia w Chrome: [DECYZJE.md](DECYZJE.md). Uwaga: w odpowiedzi właściciela „Q5” oznaczało port z IonScrape (tutaj Q6).

| # | Pytanie | Rozstrzygnięcie | Kto |
|---|---|---|---|
| Q1 | Analiza jednorazowa z `activeTab` bez trwałej zgody? | ✅ **Tak, wystarczy.** Trwała zgoda per domena pozostaje opcją dla funkcji wymagających fetch, rejestracji skryptów lub proaktywnego wstrzyknięcia (D-01). Wdrożone w v0.1.0 (panel: „Dostęp jednorazowy”) | właściciel |
| Q2 | `webRequest` w v0.6? `debugger`? | ✅ `webRequest`: **tak**, jako `optional_permissions` (opt-in w Ustawieniach, D-02). ⚠️ `debugger`: odpowiedź dwuznaczna, przyjęto **„opcjonalny, późny tryb zaawansowany, do potwierdzenia przed wdrożeniem”** (D-03, otwarte O-1) | właściciel |
| Q3 | CWS: publicznie / Unlisted / zip? | ✅ **Później.** Na razie bez materiałów CWS (D-04). Sama publikacja pozostaje otwarta (O-2) | właściciel |
| Q4 | Godziny tygodniowo? | ✅ **Brak ograniczeń czasowych.** Sprinty wyznaczają kolejność, a godziny są szacunkiem (D-05) | właściciel |
| Q5 | Język UI | ✅ PL domyślnie + EN od Sprintu 0, wybór w Ustawieniach (D-07). Wdrożone w v0.1.0 | Claude |
| Q6 | Port z IonScrape 1:1? | ✅ **Tak, 1:1**, łącznie ze stopką (Buy me a coffee ☕, Website z `utm_source=ion-seo`, LinkedIn, „Built by Michael Slawinski”) (D-06) | właściciel |
| Q7 | Zewnętrzny sprawdzacz przekierowań? | ✅ **Brak** (bez wysyłania URL-i do stron trzecich). Pełny łańcuch daje opt-in `webRequest` (D-08) | Claude |
| Q8 | Nazwa, ikona, kolor | ✅ „Ion SEO”, paleta IonScrape, ikona z `scripts/make-icons.py` (D-09) | Claude |
| Q9 | Wzór czytelności PL | ✅ Pokazujemy składowe, bez jednego indeksu (D-10) | Claude |
| Q10 | Integracja ze scrapling-api | ✅ **Nie** (zasada „zero serwerów”) (D-11) | Claude |

### Otwarte
- **O-1** — ostateczna decyzja o trybie `debugger` przed jego wdrożeniem (po v1.0).
- **O-2** — publikacja w Chrome Web Store (zewnętrzne konto); materiały gotowe w `docs/cws/` (D-98).
- **O-3** — ręczny przebieg w Chrome stabilnym: [RECZNA-LISTA-KONTROLNA.md](RECZNA-LISTA-KONTROLNA.md) (ścieżki, których headless nie obsługuje).
