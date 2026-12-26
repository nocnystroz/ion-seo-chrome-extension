# Ion SEO 1.6.2 — ręczna lista kontrolna w Chrome stabilnym

Konsolidacja wszystkich punktów „niezweryfikowane w prawdziwym Chrome” z O-3 (DECYZJE.md), raportów sprintów (ROADMAP.md, v0.1.0–v0.6.0) i 03-PLAN §7.4. Tych kroków **nie da się wykonać automatycznie**: headless Chromium nie klika ikony na pasku, nie pokazuje natywnego okna zgody ani menu PPM, nie renderuje panelu bocznego, a Chrome stabilny (137+) ignoruje `--load-extension`. Wszystko inne jest sprawdzane przez `npm test` (jsdom) i `scripts/verify-chromium.js` (Chromium: 200/200 dla v1.0.0, 273/273 dla v1.2.0).

**Waga:** **B** = blokuje wydanie/publikację (podstawowa ścieżka użytkownika), **J** = jakość/trafność (wynik trafia do ROADMAP jako poprawka 1.0.x, nie blokuje).
**Wynik:** wpisz ✅ / ❌ + krótka uwaga (strona, wersja Chrome). Błąd znaleziony ręcznie dostaje test regresji (03-PLAN §11 pkt 2).

## 0. Przygotowanie

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 0.1 | Zanotuj wersję Chrome stabilnego (`chrome://version`) i system | — | |
| 0.2 | `./scripts/build-zip.sh`, rozpakuj `dist/ion-seo-v1.6.2.zip` do pustego katalogu; `chrome://extensions` → Tryb dewelopera → Załaduj rozpakowane | Wtyczka „Ion SEO” 1.6.1 bez błędów; ikona widoczna (przypnij ją) | |
| 0.3 | Na karcie wtyczki w `chrome://extensions` sprawdź nazwę i opis przy języku UI Chrome PL, potem EN (Ustawienia → Języki → język Chrome, restart) | PL: opis „Analiza SEO strony w panelu bocznym…”; EN: „SEO analysis of the page in a side panel…” (`_locales`, D-95) | |
| 0.4 | Szczegóły wtyczki → Uprawnienia | Tylko: odczyt i zmiana danych na stronach po kliknięciu… / pobieranie / menu; **brak** dostępu do wszystkich stron | |

## 1. Panel, ikona, pełna karta (B)

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 1.1 | Pierwsze kliknięcie ikony na zwykłej stronie https | Otwiera się panel boczny z bramką „Zanim zaczniesz”; fokus na nagłówku bramki | |
| 1.2 | „Rozumiem i akceptuję” | Bramka znika, fokus na zakładce „Przegląd”, analiza rusza sama (grant `activeTab`), baner „Dostęp jednorazowy” | |
| 1.3 | Przełącz na inną kartę z domeną bez zgody | Baner „Kliknij ikonę Ion SEO…”, brak wyników z poprzedniej karty | |
| 1.4 | Kliknij ikonę ponownie na tej karcie | Analiza nowej karty | |
| 1.5 | Nawigacja w karcie (link) bez stałej zgody | Grant wygasa → prośba o kliknięcie ikony | |
| 1.6 | Przycisk ⤢ | Pełna karta `popup.html?tabId=…` z tą samą analizą; w karcie brak ⤢ | |
| 1.7 | `chrome://extensions`, Chrome Web Store, podgląd PDF | Komunikat „Tej strony nie da się analizować” | |

## 2. Zgody na domeny (B)

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 2.1 | „Zezwól na stałe” w banerze | Natywne okno Chrome dla tej domeny → po akceptacji baner „Stały dostęp”, domena w Ustawieniach | |
| 2.2 | Odrzuć okno zgody | „Zgoda nie została udzielona”, nic się nie psuje | |
| 2.3 | Ustawienia → Usuń dostęp (domena) | Uprawnienie zniknęło także w `chrome://extensions` → Szczegóły → Dostęp do witryn | |
| 2.4 | Cofnij zgodę w `chrome://extensions` (zamiast w Ustawieniach) | Ustawienia pokazują domenę jako nieaktywną / znikniętą po odświeżeniu | |
| 2.5 | Indeksacja → „Sprawdź sitemapę” z sitemapą na innej domenie (CDN) lub canonical na innej domenie | Jedno natywne okno na brakujące domeny; po zgodzie pobranie bez cookies | |
| 2.6 | Statusy linków (zakładka Linki) z linkami zewnętrznymi; Lista URL z 3 domenami; hreflang „Sprawdź linki zwrotne” | Jedno okno zgody na wszystkie brakujące domeny, potem wyniki | |
| 2.7 | SSR vs CSR → wariant „jak bot” na domenie bez stałej zgody | Prośba o stałą zgodę w oknie Chrome | |

## 3. Menu PPM „Ion SEO ▸” (B)

Każdą pozycję sprawdź **dwa razy**: z otwartym panelem i z zamkniętym panelem.

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 3.1 | PPM na stronie → „Analizuj stronę” | Panel otwiera się (jeśli był zamknięty) i analizuje kartę | |
| 3.2 | PPM na elemencie → „Wskaż element” | Tryb pickera na stronie; klik → karta Element | |
| 3.3 | PPM na elemencie → „SSR vs CSR dla tego elementu” (domena ze zgodą i bez zgody) | Ze zgodą: klasa elementu w karcie Element; bez zgody: prośba „kliknij jeszcze raz” (R9), drugi raz działa | |
| 3.4 | PPM → „Skąd pochodzi ten element” na SPA ze zgodą | Karta Element: żądanie, metoda, pewność | |
| 3.5 | PPM na linku → „Sprawdź ten link”, „Śledź przekierowania linku”; PPM na obrazie → „Sprawdź ten obraz” | Karta wyniku w zakładce Element; inna domena → „Zezwól i sprawdź” | |
| 3.6 | Zaznacz tekst → „N-gramy z zaznaczenia”, „Analizuj zaznaczony tekst” (także na domenie bez dostępu) | Wynik w panelu (bez dostępu: tekst z menu, spłaszczony) | |
| 3.7 | `chrome://serviceworker-internals` → Stop przy Ion SEO, potem od razu pozycja PPM | SW budzi się, akcja wykonuje się raz (bez duplikatu) | |

## 4. Funkcje w prawdziwym panelu (B)

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 4.1 | Treść → „Kopiuj jako Markdown” w panelu bocznym | Markdown w schowku (wklej do edytora) | |
| 4.2 | Eksport CSV, XLSX, raport XLSX → otwórz w **Excelu z polskimi ustawieniami regionalnymi** | Polskie znaki poprawne, separator „;” dzieli kolumny, tekst „=…” nie jest formułą | |
| 4.3 | Audyt → „Otwórz raport do druku” → podgląd wydruku (A4, drukarka/PDF) | Bez uciętych tabel i długich adresów; pasek przycisków niewidoczny w druku | |
| 4.4 | SSR vs CSR → „Podgląd bez JS” w Chrome stabilnym | Ramka sandbox renderuje HTML bez skryptów, bez błędów CSP w konsoli panelu | |
| 4.5 | Mapa AJAX → „Przeładuj z nagrywaniem” na domenie, na którą zgodę dano w **prawdziwym oknie** | Karta przeładowuje się, nagranie kończy się samo, są żądania i przypisania | |
| 4.6 | Nawiguj w tej karcie na inną domenę | Nagranie znika z panelu / sesji (D-97) | |
| 4.7 | Wydajność: CWV vs panel Performance w DevTools (ta sama strona, to samo przeładowanie) | LCP i CLS w granicy ±10% | |

## 5. Tryb zaawansowany `webRequest` (B dla publikacji z `webRequest`)

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 5.1 | Ustawienia → przełącznik „Tryb zaawansowany” | Natywne okno zgody `webRequest`; po zgodzie komunikat o ponownym uruchomieniu | |
| 5.2 | „Uruchom ponownie wtyczkę” (`runtime.reload`) | Wtyczka wraca, panel działa; łańcuch przekierowań nawigacji widoczny w HTTP | |
| 5.3 | Nawigacja przez łańcuch 301 → 302 → 200 na domenie ze zgodą (np. http → https → www) | Każdy hop z kodem i Location; badge na ikonie | |
| 5.4 | Zostaw kartę na 5 min (SW uśpiony), potem nawigacja z przekierowaniem | SW budzi się zdarzeniem, hopy zapisane | |
| 5.5 | Wyłącz tryb | `webRequest` znika z uprawnień, hopy i badge skasowane | |

## 6. Dostępność panelu (B dla v1.0 — nowe w S13)

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 6.1 | Tylko klawiatura: Tab do listy zakładek, ←/→, Home/End | Jeden przystanek Tab na listę, strzałki zmieniają zakładkę, widoczny obrys fokusu | |
| 6.2 | Tab po wierszach nagłówków / problemów / tabeli linków, Enter | Przewinięcie do elementu na stronie (jak kliknięcie) | |
| 6.3 | Czytnik ekranu (NVDA/Orca/VoiceOver) na zakładce Audyt | Odczytuje „OK / Ostrzeżenie / Błąd” przy regułach, nie nazwy emoji; nazwy pól wyszukiwania i filtrów | |
| 6.4 | Zmiana języka panelu na EN w Ustawieniach | Etykiety dostępności także po angielsku | |

## 6a. Nowe w v1.0.1 — nawigacja, moduły, skróty, nakładki, dane strukturalne (B)

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 6a.1 | Panel boczny zwężony do minimum, potem szeroki; klik „☰ Narzędzia” | Menu na cały panel, wyszukiwarka i ✕ zawsze widoczne, kafle przewijane w pionie, bez poziomego paska; przy bardzo wąskim panelu jedna kolumna (grupy rozwijane) — D-104 | |
| 6a.2 | Ctrl+K i „/” w panelu, wpisz „robots”, „wyłącz css”, „headings”; ↑/↓, Enter, Esc | Paleta filtruje widoki i polecenia (PL/EN); polecenie lokalne wykonane, sieciowe tylko ustawia fokus na przycisku; Esc zamyka i wraca fokus | |
| 6a.3 | Gwiazdka na kaflu, zamknij i otwórz panel | „Przypięte” i „Ostatnie” nad sekcjami | |
| 6a.4 | Pełna karta ⤢ | Lewy pasek grup, bez przycisku ☰ | |
| 6a.5 | ~~Ustawienia → Nawigacja: „Zakładki”~~ — tryb usunięty w v1.2.0 (D-122), zob. 6c.10 | — | — |
| 6a.6 | Ustawienia → Moduły: wyłącz „Mapa AJAX” i „SSR vs CSR”, potem preset „Minimalny” | Pozycje znikają z menu, palety i PPM („Ion SEO ▸”); po „Wszystko” wracają | |
| 6a.7 | Włączony tryb zaawansowany, potem wyłącz moduł „Indeksacja i HTTP” | Tryb ADV wyłączony, `webRequest` zwrócone (chrome://extensions → Szczegóły) | |
| 6a.8 | chrome://extensions/shortcuts | Dwie komendy Ion SEO (Alt+Shift+S, Alt+Shift+E); Alt+Shift+E na stronie otwiera panel i picker | |
| 6a.9 | Podświetl nagłówki, potem ✕ w legendzie na stronie; podświetl znów i Esc na stronie | Nakładka znika, w panelu przełącznik i pasek „Nakładka na stronie” wyłączone; Esc w polu formularza strony działa normalnie, gdy nakładki nie ma | |
| 6a.10 | PPM na stronie | Grupy oddzielone separatorami, krótkie nazwy | |
| 6a.11 | Strona za Cloudflare z wyzwaniem → SSR vs CSR | Karta „Wynik niewiarygodny”, bez „Ryzyko wysokie”; „Pokaż dane mimo to” działa | |
| 6a.12 | Motyw ciemny Chrome (i Ustawienia → Motyw: Ciemny) | Panel i Ustawienia ciemne, czytelne; podgląd SERP i karta social jasne | |
| 6a.13 | Zakładka Schema na 3 realnych stronach (Product, Article, LocalBusiness) | Karty czytelne, makieta z zastrzeżeniem, graf @id, „Wczytaj obraz” = jedno żądanie dopiero po kliknięciu | |

## 6b. Nowe w v1.1.0 — zasoby, cache, ciasteczka, „Wyłącz JS” (B; dla publikacji bez tych uprawnień — plan B D-118 — tylko 6b.1–6b.3 i 6b.6)

| # | Krok | Oczekiwane | ✅/❌ |
|---|---|---|---|
| 6b.1 | Zakładka **Zasoby** na realnym sklepie | Liczby i waga wg typu, domeny zewnętrzne z kategorią, „nieznany” dla zasobów bez TAO, klik w wodospadzie podświetla element, zero żądań w DevTools → Network | |
| 6b.2 | Eksport HAR-lite: CSV listy żądań i raport Markdown | Otwierają się w Excelu PL / edytorze; adresy z parametrami-sekretami zamaskowane | |
| 6b.3 | **Cache** → „Sprawdź nagłówki cache” | W DevTools → Network tylko żądania HEAD/GET do tej domeny (i domen ze zgodą), bez cookies; reguły audytu cache wypełnione | |
| 6b.4 | **Ciasteczka** → „Włącz pełny dostęp” | **Natywne okno zgody Chrome** (cookies + domena), po zgodzie lista z HttpOnly; odmowa = tryb document.cookie bez zmian | |
| 6b.5 | „Wyczyść ciasteczka tej domeny” → potwierdź → „Cofnij” na stronie z logowaniem | Wylogowanie po wyczyszczeniu, po „Cofnij” sesja wraca (HttpOnly przywrócone), wartości nie są widoczne bez „Pokaż” | |
| 6b.6 | Zamknij i otwórz przeglądarkę | Kopia do cofnięcia zniknęła (storage.session) | |
| 6b.7 | **Cache** → „Włącz czyszczenie danych (browsingData)” | Natywne okno zgody z ostrzeżeniem o historii przeglądania; po „Wyczyść wybrane dane” — w `chrome://settings/content/all` dane tylko tej domeny zniknęły, inne strony bez zmian | |
| 6b.8 | Test zimny/ciepły start na realnej stronie | Zimny: więcej bajtów, ciepły: trafienia w cache | |
| 6b.9 | **Tryb czysty** na stronie z CMP (Cookiebot/OneTrust) | Baner wykryty po czystym wejściu, ciasteczka śledzące przed zgodą policzone, „Przywróć poprzedni stan” przywraca sesję | |
| 6b.10 | **Narzędzia → „Wyłącz JS i przeładuj”** | Okno zgody (declarativeNetRequestWithHostAccess + domena); jeśli komunikat „uruchom ponownie wtyczkę” — przycisk działa (`runtime.reload`) i po nim JS się wyłącza (D-114: sprawdź, czy Chrome stabilny też tego wymaga) | |
| 6b.11 | Strona bez JS: badge „NOJS”, pasek w panelu, analiza działa; „Włącz JS z powrotem”; zamknięcie karty | Reguła znika (nowa karta tej strony ma JS) | |
| 6b.12 | Ustawienia → Uprawnienia opcjonalne: wyłącz każde z trzech | `chrome://extensions` → Szczegóły → uprawnienia znikają; po wyłączeniu DNR karta z „bez JS” po przeładowaniu ma JS | |

## 6c. Nowe w v1.2.0 — HAR 1.2, cache przez `webRequest`, Prywatność / RODO, nawigacja (B; punkty 6c.1–6c.5 wymagają trybu zaawansowanego — przy publikacji bez `webRequest` sprawdź tylko „HAR z ograniczeniami”)

| # | Krok | Oczekiwane | ✅/❌ |
|---|---|---|---|
| 6c.1 | Tryb zaawansowany włączony **i wtyczka uruchomiona ponownie** (D-93) → widok **HAR** → „Przeładuj z nagrywaniem (HAR)” na realnej stronie ze zgodą | Status „Pełne nagłówki: tryb zaawansowany aktywny”, po przeładowaniu lista wpisów z nagłówkami odpowiedzi; bez trybu — baner „HAR z ograniczeniami” | |
| 6c.2 | „Zapisz HAR” (redakcja włączona) → otwórz plik w **Chrome DevTools → Network → Import HAR** | Plik otwiera się, nazwa `ion-seo-<host>-har-<data>.har`; brak wartości `Authorization`/`Cookie`, tokenów w adresach i ciał (podgląd przed zapisem zgodny z plikiem) | |
| 6c.3 | Odznacz redakcję → „Zapisz HAR” | Potwierdzenie z ostrzeżeniem; „Anuluj” nic nie zapisuje | |
| 6c.4 | **Import** pliku HAR wyeksportowanego z DevTools Chrome (i z Firefoksa, jeśli dostępny), > 5 MB | Wczytany lokalnie (DevTools → Network panelu: zero żądań), zasoby, wodospad, audyt cache i ciasteczka bez wartości; porównanie z nagraniem pokazuje różnice | |
| 6c.5 | **Cache** → „Odczytaj nagłówki wszystkich zasobów (tryb zaawansowany)” | Jedno przeładowanie karty, kolumna źródła „webRequest” dla zasobów domen ze zgodą; po wyłączeniu trybu przycisk mówi, że tryb jest wyłączony | |
| 6c.6 | **Prywatność / RODO** na 3 realnych stronach z CMP (Cookiebot, OneTrust, Usercentrics/Didomi) i jednej bez banera | Właściwy dostawca, TCF/Consent Mode tam, gdzie są; zastrzeżenie „to nie jest porada prawna” widoczne; DevTools → Network: **zero żądań** do chwili kliknięcia „Sprawdź treść polityki” (potem jedno, ta sama domena) | |
| 6c.7 | Zasoby przed zgodą: Ciasteczka → **Tryb czysty**, potem Prywatność **bez klikania w stronę** | Karta „Zasoby przed zgodą”: „Świeże wejście po trybie czystym”, pewność wysoka; po kliknięciu w stronę i „Analizuj ponownie” — granica „Pierwsza interakcja: … ms (pointerdown)” | |
| 6c.8 | Ta sama strona po akceptacji banera i przeładowaniu (bez trybu czystego) | Status „Platforma zgód zapisała już decyzję (…)”, **bez** wpisu „Ryzyko” o zasobach przed zgodą | |
| 6c.9 | Eksport raportu prywatności MD/JSON/CSV | Zastrzeżenie na początku, sekcja „Zasoby przed zgodą”, brak e-maili i wartości pól | |
| 6c.10 | Nawigacja: brak „Ustawienia → Nawigacja panelu”; podzakładki grupy strzałkami ←/→, Home/End; czytnik ekranu ogłasza podzakładkę i panel | Tryb „Zakładki” usunięty (D-122); fokus po bramce prywatności na „☰ Narzędzia” | |
| 6c.11 | Zwijanie kart (▾) w Linkach / SSR / Audycie, pasek „Przejdź do sekcji”, zamknij i otwórz panel | Zwinięte karty pamiętane per widok; skok rozwija kartę i przewija do niej; „Zwiń / Rozwiń wszystkie” | |
| 6c.12 | SSR vs CSR na wolnej stronie (> 3 s) | Status przechodzi „Etap 1/4 … 4/4” z czasem, na końcu „Czas: X s.” | |
| 6c.13 | Nakładka (podświetlenia, picker) i raport do druku | Kolor marki indygo zamiast zieleni; statusy OK nadal zielone | |

## 6d. Nowe w v1.3.0 — ocena banera, test zgód, raport RODO i migawki (B dla publikacji modułu Prywatność; punkty 6d.3–6d.6 wymagają opcjonalnego `cookies` albo okna incognito)

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 6d.1 | Prywatność / RODO na 3 realnych stronach z różnymi CMP (np. Cookiebot, OneTrust, Usercentrics w shadow DOM) w **czystym stanie** | Obszar „Baner zgód”: rozpoznane „Akceptuj” / „Odrzuć” / „Ustawienia”, pomiar (wymiary, kontrast) zgodny z tym, co widać; baner w iframe innej domeny → „nie znaleziono banera” (wskazówka), bez fałszywych ryzyk | |
| 6d.2 | Strona z „cookie wall” (nakładka bez „Odrzuć”) i strona z linkiem „Ustawienia cookies” w stopce | `bnr-wall` = Ryzyko; „Na stronie jest stały sposób zmiany decyzji” = Fakt | |
| 6d.3 | Prywatność → „1. Przed zgodą — czysty stan” w prawdziwym panelu bocznym (z przyznanym `cookies`) | Potwierdzenie w karcie „Test zgód”; po „Tak” ciasteczka serwisu znikają, strona się przeładowuje, baner jest widoczny, krok 1 „zapisany” (pewność wysoka) | |
| 6d.4 | Na stronie kliknij „Odrzuć wszystkie” w banerze, odczekaj 3 s, „2. Zapisz stan po odrzuceniu” — także na CMP, który **przeładowuje stronę** po decyzji | Wpis „Platforma zgód zapisała decyzję”; po przeładowaniu „porównano całe nowe wczytanie”; trackery po odrzuceniu (jeśli są) jako Ryzyko; GA z G100 jako Wskazówka | |
| 6d.5 | Ponownie krok 1 (czysty stan), potem „Akceptuj wszystkie” na stronie i „3. Zapisz stan po akceptacji” | Consent Mode „granted” i nowe usługi jako Fakty; tabela 3 kolumn wypełniona | |
| 6d.6 | Bez uprawnienia `cookies`: okno incognito (po włączeniu „Zezwól w trybie incognito” w `chrome://extensions`) → „1. Przed zgodą — bieżący stan” → Odrzuć → krok 2 | Przycisk „czysty stan” wyłączony ze wskazówką o incognito; w incognito pewność średnia, wynik porównania jak w 6d.4 | |
| 6d.7 | Ciasteczka → „Przywróć poprzedni stan” po teście | Wraca stan sprzed testu (także HttpOnly), np. zalogowanie | |
| 6d.8 | „Otwórz raport do druku / PDF” → Drukuj → Zapisz jako PDF w Chrome stabilnym; „Pobierz raport .html” | Zastrzeżenie „nie porada prawna” pod nagłówkiem, obszary, zalecenia, test zgód; tabele bez ucinania na A4; plik `raport-rodo-*.html` bez skryptów | |
| 6d.9 | „Zapisz migawkę RODO” → popraw coś na stronie testowej (np. dodaj „Odrzuć”) → „Porównaj z bieżącą” → „Usuń” | Ryzyko „ustąpiło”; usunięcie dopiero po „Tak”; Ustawienia → Moduły → Prywatność → „Wyczyść dane modułu” usuwa wszystkie migawki | |
| 6d.10 | Czytnik ekranu na karcie „Test zgód” i tabeli obszarów | Kroki, statusy (`role=status`) i potwierdzenie (`alertdialog`) czytane w sensownej kolejności | |

## 6e. Nowe w v1.4.0 — SERP, TF-IDF, odmiany, FOG, encje, „jak Googlebot”, badge po analizie, T3, CrUX Vis (B)

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 6e.1 | Prawdziwe wyniki Google (google.pl i google.com, zalogowany i nie) → widok SERP → „Odczytaj wyniki z tej strony” | Liczba i kolejność wyników organicznych zgodna z tym, co widać (bez reklam, map, wideo, „Top stories”); PAA, podobne wyszukiwania i domeny przeglądu od AI, jeśli są widoczne; **zero** żądań w DevTools → Network | |
| 6e.2 | „Pokaż numerację na stronie”, potem ✕ / Esc | Numery #1…#N przy tytułach wyników; usunięcie nakładki | |
| 6e.3 | „Wyślij do listy URL” i „Wyślij do TF-IDF” | Pole wypełnione, widok przełączony, nic nie pobrane do czasu kliknięcia „Sprawdź” / „Porównaj” | |
| 6e.4 | Treść → TF-IDF: 3–5 realnych stron konkurencji → „Porównaj” | Jedno natywne okno zgody na wszystkie domeny; luki sensowne dla tematu; strony z WAF / 403 pokazane jako niepobrane | |
| 6e.5 | N-gramy → „grupuj odmiany” na polskim artykule | Odmiany jednego słowa w jednym wierszu (kolumna „Odmiany”); różne słowa nie są łączone | |
| 6e.6 | Statystyki → indeks FOG-PL na 3 tekstach (prosty, poradnik, tekst prawniczy) | Rosnący indeks i poziomy; etykieta „przybliżony” | |
| 6e.7 | Karta „Encje” na stronie z Organization / Person + linkami do Wikipedii | Encje z kilku źródeł, wskazówka o braku `sameAs`; klik → podświetlenie | |
| 6e.8 | SSR vs CSR → „jak bot” + User-Agent „Googlebot (smartfon)” **w Chrome stabilnym**: najpierw bez uprawnienia, „Zezwól na User-Agent bota”, potem ponownie | Natywne okno zgody `declarativeNetRequestWithHostAccess`; jeśli Chrome wymaga restartu wtyczki (jak D-114) — komunikat i przycisk; serwer widzi UA Googlebota (np. log serwera / strona echo UA), karta strony nie | |
| 6e.9 | Ustawienia → „Badge na ikonie po analizie” włączone; strona z `noindex`; potem nawigacja | „NI” po analizie, znika po przejściu na inny adres; przy włączonym trybie zaawansowanym badge przekierowań ma pierwszeństwo | |
| 6e.10 | Ustawienia → eksperyment T3 włączony → mapa AJAX „Przeładuj z nagrywaniem” na realnym SPA (React z MessageChannel) | Strona działa bez błędów konsoli; podsumowanie „Eksperyment T3: … podniósł pewność N przypisań” (może być 0 — kontekst gubi się na Promise) | |
| 6e.11 | Wydajność → „Otwórz w CrUX Vis” | Nowa karta CrUX Vis z originem strony | |
| 6e.12 | Windows → Kontrast (forced-colors) | Przyciski, fokus i wiersze z ostrzeżeniem czytelne w kolorach systemowych | |

## 6f. Nowe w v1.4.1 — poprawki z przeglądu (status nawigacji, pokrycie audytu, zmiany po analizie, wąski panel, paleta, dane referencyjne) (B)

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 6f.1 | Realna strona 404 i 410 (np. literówka w adresie sklepu) → klik ikony, **bez** „Sprawdź HTTP” | Przegląd: „Status HTTP: 404 (status nawigacji…)”, werdykt „nieindeksowalna — wstępnie…”, brak „soft 404 przy statusie 200”; w DevTools → Network żadnych żądań wtyczki | |
| 6f.2 | Ta sama strona otwarta przez „Wstecz” (bfcache) | Status „nie pobrano” zamiast błędnego 200; po „Sprawdź HTTP” — 404 | |
| 6f.3 | SPA (np. sklep na Next.js) → przejście na inną podstronę bez przeładowania → „Analizuj” | Status nawigacji nie jest przypisany nowemu adresowi (wiersz „nie pobrano”) | |
| 6f.4 | Strona, która podmienia `<title>` przez JS kilka sekund po załadowaniu (np. czat, licznik koszyka w tytule) — otwórz panel od razu po załadowaniu | Po zmianie: żółty pasek „Strona zmieniła się po analizie: title” + „Analizuj ponownie”; po kliknięciu pasek znika; na zwykłych stronach (karuzele, reklamy) pasek się **nie** pojawia | |
| 6f.5 | Otwórz panel w ciągu 1 s od załadowania realnej strony CSR | Status analizy może zawierać „poczekała N ms”; czas do wyniku akceptowalny (≤ ~3 s) | |
| 6f.6 | Audyt → zapisz migawkę → „Sprawdź HTTP”, „Analizuj SSR vs CSR” → porównaj z migawką | Wiersz „Wynik audytu na N wspólnych regułach: X → X” (bez zmian na stronie) i ostrzeżenie o innym zakresie danych; stara migawka z 1.4.0 → „zakres nieznany” | |
| 6f.7 | Prawdziwy panel boczny przeciągnięty do minimalnej szerokości (~320 px): Linki, Cache, Schema (strona z grafem `@id`), Treść, Zasoby | Bez poziomego przewijania panelu; graf i tabele przewijają się wewnątrz kart; okruszek pokazuje pełną nazwę widoku; w tabelach słowa nie są dzielone w środku | |
| 6f.8 | Linki na realnym sklepie (menu + stopka) | Domyślnie tylko grupy z flagą; zdanie „Ukryto N typowych powtórzeń” i „Pokaż wszystkie grupy” | |
| 6f.9 | Ctrl+K: „canonical”, „lcp”, „nofollow”, „eksport”, „migawka”, „ustawienia”, „słowa kluczowe” | Każde zapytanie ma wynik; „canonical” w sekcji „Karty” przewija do karty Canonical; „ustawienia” otwiera stronę Ustawień | |
| 6f.10 | Indeksacja → „Sprawdź HTTP” → karta GEO; klik w nazwę bota | Zdanie podsumowania nad tabelą; data „stan na 2026-12-22”; link otwiera dokumentację dostawcy w nowej karcie (sprawdź, czy adresy nadal działają — Bingbot i Bytespider oznaczone „nie potwierdzono”) | |
| 6f.11 | Strona z `FAQPage` w JSON-LD → Schema | Karta FAQ z odznaką „wycofany” i informacją o 7 maja 2026; brak makiety FAQ „jak może wyglądać w Google”; Rich Results Test na tej stronie nie pokazuje FAQ | |
| 6f.12 | Raport do druku dla strony z niepełnymi danymi | Zamiast wierszy „Brak danych — otwórz zakładkę…” jedno zdanie „Nie sprawdzono: …”; obok wyniku pokrycie | |

## 6g. Nowe w v1.4.2 — branding ion301 (logo, paleta) (B)

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 6g.1 | Prawdziwy panel boczny przeciągnięty do minimalnej szerokości, motyw jasny i ciemny Chrome (Ustawienia Ion SEO → Motyw: auto) | W nagłówku logo ion301 (biało-zielone na ciemnej zieleni), kreska i „Ion SEO” w całości; ⚙ i ⤢ widoczne; zielona linia pod nagłówkiem | |
| 6g.2 | DevTools panelu → Network, odśwież panel i Ustawienia | Logo ładowane wyłącznie z `chrome-extension://…/assets/brand/`; żadnych żądań do ion301.com ani CDN | |
| 6g.3 | Stopka panelu i Ustawienia → „Polecane” | Logo na ciemnej „tabliczce”; linki stopki bez zmian; w ciemnym motywie tabliczka słabo odcina się od karty, ale znak czytelny (do oceny właściciela) | |
| 6g.4 | Raport do druku → podgląd wydruku Chrome, **bez** zaznaczonej opcji „Grafika tła” | Logo z ciemnym tłem drukuje się (tło jest częścią SVG, nie tłem CSS); nagłówek i wynik w zieleni; kolory OK / ostrzeżenie / błąd jak wcześniej | |
| 6g.5 | Pasek Chrome (jasny i ciemny motyw przeglądarki) obok IonScrape | Ikona Ion SEO bez zmian (koło indygo / fiolet z pomarańczowym słupkiem) — łatwo odróżnić od zielonego kwadratu IonScrape (D-100) | |
| 6g.6 | Nakładka na stronie: picker (Alt+Shift+E), „Pokaż na stronie”, obrysy landmarków — na jasnej i ciemnej stronie | Ramka i etykieta w ciemnej zieleni marki #0d4a24, czytelne; zieleń klasy SSR / H4 w nakładce odróżnialna od koloru marki | |
| 6g.7 | Czytnik ekranu w nagłówku | Odczyt „ion301, grafika” i nagłówek „Ion SEO” | |

## 6h. Nowe w v1.4.3 — konfigurowalny Przegląd (B)

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 6h.1 | Profil z danymi z 1.4.2 (aktualizacja wtyczki, bez zmian w ustawieniach) → otwórz panel na dowolnej stronie | Przegląd wygląda jak w 1.4.2 (te same karty i wiersze w tej samej kolejności); jedyna nowość: przycisk „✎ Dostosuj” w karcie „Przegląd strony” (od 1.5.0 karta „Problemy” domyślnie ukryta — D-178) | |
| 6h.2 | Prawdziwy panel boczny w minimalnej szerokości → „✎ Dostosuj” → przeciągnij ⠿ „Raport i eksport” na górę listy myszą i touchpadem | Znacznik miejsca wstawienia (linia), po upuszczeniu karta Raport na górze Przeglądu; brak poziomego przewijania | |
| 6h.3 | Tylko klawiatura: Tab do „Dostosuj”, Enter, Tab do przełącznika, Spacja, Tab do ↑, Enter kilka razy, Alt+↓ na przełączniku, Escape | Każda zmiana od razu w Przeglądzie; fokus nie ginie (na górze z ↑ przechodzi na ↓); Escape zamyka i wraca na „Dostosuj” | |
| 6h.4 | Czytnik ekranu (NVDA + Chrome albo VoiceOver) przy krokach 6h.3 | Odczyt nazw przycisków („Przesuń wyżej: Meta”) i komunikatów („„Meta” — pozycja 2 z 13.”, „… ukryta w Przeglądzie.”) | |
| 6h.5 | Zestawy Minimalny / Audytor SEO / Developer / Content, potem „Przywróć domyślne”; zamknij i otwórz panel ponownie | Zestaw zachowany po ponownym otwarciu; po resecie układ jak w 6h.1 | |
| 6h.6 | Otwarte jednocześnie: panel i Ustawienia → Przegląd; zmień zestaw w Ustawieniach | Panel odświeża Przegląd bez przeładowania; odwrotnie (zmiana w panelu) — lista w Ustawieniach też | |
| 6h.7 | Ustawienia → Moduły: wyłącz „Audyt i raporty”, potem „SSR vs CSR” | Z Przeglądu znikają wynik audytu, „Do poprawy” i wiersz SSR vs CSR; w edytorze uwaga „moduł wyłączony”, przełącznik nieaktywny; po włączeniu modułów karty wracają | |
| 6h.8 | Ukryj „Indeksowalność i HTTP”, wejdź na stronę z `noindex` (albo 404) | Nad kartami żółty pasek „Uwaga — Googlebot: nieindeksowalna …” z „Pokaż kartę”; na stronie indeksowalnej paska brak | |
| 6h.9 | Włącz „Core Web Vitals” w Dostosuj, sprawdź DevTools panelu → Network / Sources strony | Wiersz „nie zmierzono” bez wstrzykiwania web-vitals; po otwarciu Wydajności wiersz pokazuje LCP / CLS / INP | |
| 6h.10 | Motyw ciemny Chrome, panel 280 / 480 px, edytor otwarty | Tekst czytelny, przyciski ↑ ↓ ≥ 24 px, nic nie wychodzi poza panel | |


## 6i. Nowe w v1.5.0 — raport i porównanie (B)

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 6i.1 | Ustawienia → Raport: nazwa wykonawcy + logo PNG; widok Raport: „Dla klienta”, klient, komentarz → „Otwórz raport do druku / PDF” → Drukuj → Zapisz jako PDF (A4) | 1–2 strony A4: „Raport SEO: host”, logo i „Przygotował(a)”, „Dla”, komentarz, wynik z pokryciem, ≤ 8 zaleceń w grupach priorytetu z „Dlaczego to ważne” / „Co zrobić”, „Nie sprawdzono”; brak słów „kliknij”, „zakładka”, „brak danych”; logo ostre w PDF | |
| 6i.2 | Nowa domena po kliknięciu ikony (grant `activeTab`, bez stałej zgody) → Audyt → rozwiń „Żądania przy pełnym audycie” → „▶ Pełny audyt”; DevTools strony → Network | Lista żądań widoczna PRZED kliknięciem; po kliknięciu tylko żądania z listy, wszystkie do domeny karty; kroki HTTP, SSR vs CSR, wydajność, zasoby mają dane; drugi klik nie wysyła nic | |
| 6i.3 | Wolna strona (throttling „Slow 3G” w DevTools strony) → „Sprawdź HTTP” i SSR vs CSR | Po 1 s licznik „⏱ N s”, po 3 s „Anuluj”; po „Anuluj” komunikat „Anulowano — nic nie zmieniono.”, panel działa dalej | |
| 6i.4 | Obrazy → „Podświetl: tekst alt na obrazach” na stronie z galerią | Każdy obraz ma etykietę „alt: …”, brak alt — czerwona „brak alt”, alt="" — szara; legenda z liczbami; ✕ w legendzie zamyka | |
| 6i.5 | **Obserwacja do U-15 (D-182)**: kilka razy przejdź na nową domenę z otwartym panelem; raz kliknij ikonę, raz naciśnij Alt+Shift+S | Zanotuj: jak często panel pokazuje ekran braku dostępu, czy Alt+Shift+S nadaje dostęp tak jak klik ikony (wynik decyduje o wdrożeniu U-15) | |
| 6i.6 | Ustawienia → Dane lokalne → „Eksportuj ustawienia”, w drugim profilu Chrome „Importuj z pliku” | Ustawienia, układ Przeglądu, reguły i wykonawca przeniesione; zgody na domeny NIE (trzeba nadać); tryb zaawansowany wyłączony; w pliku brak wartości ciasteczek i adresów stron | |
| 6i.7 | Raport → zapisz migawkę, zmień title na stronie (np. w CMS), „Analizuj”, „Porównanie”: A = migawka, B = bieżąca analiza; potem migawka innej domeny jako A | Przed / po: title słowo po słowie (− / +), wynik na wspólnych regułach, poprawione / pogorszone reguły; dwa adresy: tabela wszystkich pól; eksport .md / .xlsx / .html otwiera się w Excelu PL i przeglądarce | |
| 6i.8 | Motyw ciemny, panel 280 / 480 px: Raport (formularz, porównanie), Audyt (pełny audyt), Do poprawy z filtrem | Tekst czytelny, nic nie wychodzi poza panel, przyciski ≥ 24 px | |

## 6j. Nowe w v1.5.1 — podpowiedzi (tooltipy) (B)

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 6j.1 | Panel boczny w prawdziwym Chrome, zwężony do minimum (~280 px), potem rozciągnięty do ~480 px: najedź myszą na ☰, ↻, ⌕, ⚙, ⤢ i na przycisk przy dolnej krawędzi okna | Po ~0,5 s dymek pod elementem (przy dole — nad nim), w całości w panelu, nie zasłania elementu; brak drugiej, natywnej podpowiedzi Chrome | |
| 6j.2 | Tab po przyciskach paska nawigacji i widoku Przegląd; na jednym z nich Esc | Dymek od razu przy fokusie z klawiatury; Esc go chowa (fokus zostaje); klik myszą nie pokazuje dymka | |
| 6j.3 | ☰ Narzędzia → Tab do ✕ → Esc | Jedno Esc chowa dymek i zamyka menu; po powrocie fokusu na ☰ dymek się NIE pokazuje | |
| 6j.4 | Czytnik ekranu (NVDA + Chrome albo VoiceOver): Tab na ↻, na „Sprawdź HTTP i robots.txt” i na przełącznik zwijania karty | Nazwa przycisku, potem opis z podpowiedzi — każdy tekst przeczytany raz; przy zwijaniu karty (podpowiedź = nazwa) bez opisu; w trybie przeglądania dymek nie jest czytany jako treść | |
| 6j.5 | Ekran dotykowy (laptop 2 w 1 albo emulacja w DevTools z prawdziwym dotykiem): dotknij kilku przycisków | Akcje działają od pierwszego dotknięcia, bez dymków | |
| 6j.6 | Motyw ciemny i jasny; Windows: tryb wysokiego kontrastu (forced colors) | Dymek czytelny (ciemny na jasnym motywie, jasny na ciemnym); w wysokim kontraście ma ramkę i kolory systemu | |
| 6j.7 | Pełna karta ⤢, Ustawienia (przyciski, „Usuń dostęp” przy domenie, ↑ ↓ w edytorze Przeglądu) i strona raportu („Drukuj”) → podgląd wydruku | Dymki działają tak samo; w podglądzie wydruku / PDF dymka nie ma | |
| 6j.8 | Język EN w Ustawieniach → wróć do panelu, najedź na kilka przycisków | Podpowiedzi po angielsku bez przeładowania panelu | |
| 6j.9 | Strona analizowana z otwartym panelem: DevTools strony → Elements, wyszukaj `ion-tip` / `data-tip` | Brak — podpowiedzi istnieją tylko na stronach wtyczki | |

## 6k. Nowe w v1.6.0 — AEO i hreflang (B)

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 6k.1 | Realny serwis wielojęzyczny (≥ 3 wersje, część w innej domenie): Indeksacja → Hreflang → rozwiń „Żądania przy „Sprawdź linki zwrotne”” → „Sprawdź linki zwrotne” → zgoda na inne domeny → macierz; potem „Sprawdź sitemapę” na serwisie z `xhtml:link` w dużej mapie (≥ 10 tys. adresów) | Lista żądań zgodna z tym, co poszło (DevTools → Network panelu); jedno okno zgody; macierz N × N bez żądań do adresów spoza listy; mapa witryny bez zawieszenia panelu, liczba wersji przy wpisie strony | |
| 6k.2 | Karta „Gotowość na boty AI” na artykule blogowym i na stronie produktu | Trzy decyzje z nazwami zablokowanych botów; sygnały z poziomem i źródłem; brak liczby / oceny; tekst nie sugeruje czynników rankingowych | |
| 6k.3 | „Pobierz jak GPTBot” bez wcześniej przyznanego `declarativeNetRequest` | Okno zgody Chrome w geście; po zgodzie (ewentualnie po restarcie wtyczki — komunikat jak w SSR vs CSR) wynik pod przyciskami; serwer widzi UA GPTBota, nawigacja karty — zwykły UA | |
| 6k.4 | Prawdziwy panel boczny 280–480 px: Treść (n-gramy, encje), Zasoby (typy, domeny, budżety), Indeksacja (boty, hreflang), Prywatność → test zgód | Wiersze dwuliniowe bez łamania słów; klik wiersza rozwija szczegóły; ▸ przy botach rozwija bez otwierania linku | |
| 6k.5 | Rich Results Test na realnym produkcie z ofertą i na wydarzeniu: porównaj z kartą wyników rozszerzonych | Brak błędów, których RRT nie zgłasza; Event online (bez adresu) — błąd jak w RRT („wydarzenia muszą mieć fizyczną lokalizację”) | |
| 6k.6 | Raport dla developera (druk / PDF i .html) → kliknij 3 linki „Dokumentacja” | Otwierają się w nowej karcie; strony istnieją; raport dla klienta bez linków | |
| 6k.7 | Wydajność na stronie z dużym obrazem hero (`loading="lazy"`) i na stronie z tłem CSS | Pasek 4 części LCP; ostrzeżenie o lazy z „Pokaż element LCP”; wskazówka o tle CSS; po 2–3 kliknięciach na stronie licznik INP rośnie | |
| 6k.8 | Pierwsze uruchomienie (nowy profil): bramka → „Jak zacząć” → „Tylko SEO on-page” → menu ☰ → „Pokaż wszystkie narzędzia” | Zestaw zmienia się od razu, Ustawienia → Moduły pokazują ten sam stan; „Pokaż wszystkie” przywraca wszystkie kafle | |
| 6k.9 | Indeksacja przy 400 px: „Sekcje (N) ▾” → wybierz „Hreflang” | Lista się zamyka, widok przewija do karty, fokus na jej przełączniku | |

## 6l. Nowe w v1.6.1 — wiarygodny werdykt i prywatność (B)

Punkty niezweryfikowane w prawdziwym Chrome (headless dał ten sam wynik w przebiegach L i N, D-219). PDF w przeglądarce PDF Chrome i eksport XLSX po podniesieniu SheetJS — patrz sekcja 6m (v1.6.2).

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 6l.1 | Raport „Dla klienta” (druk / PDF) dla strony z canonical na inny adres i dla strony 404 | Ramka „Google nie zaindeksuje tej strony: …” pod nagłówkiem, powód w „Priorytet wysoki”, całość nadal 2 strony A4; strona z samym `utm_*` bez ramki | |
| 6l.2 | Serwer, który przyjmuje połączenie i nie odpowiada na `/robots.txt` (np. `nc -l`), „Sprawdź HTTP” w Przeglądzie; potem statusy linków do zawieszonego hosta | Pasek z licznikiem i „Anuluj” widoczny w Przeglądzie; „Anuluj” przywraca przycisk w ≤ 1 s; bez „Anuluj” po 20 s „robots.txt: brak odpowiedzi w 20 s”, werdykt wstępny; statusy linków kończą się „limit czasu” w ≤ 11 s na adres | |
| 6l.3 | SPA (np. React Router) z serwerem zwracającym 404 dla głębokiego adresu otwartego przez `pushState`; odwrotnie — powłoka 404 z poprawną trasą | Werdykt i „Status HTTP” zgodne ze statusem ponownego pobrania bieżącego adresu, nigdy „indeksowalna” + „404” naraz | |
| 6l.4 | Realne banery zgód (≥ 5 platform, PL / EN / DE) z przyciskami „Odmowa”, „Odmów”, „Reject non-essential”, „No, thanks”; potem drugie wejście po udzielonej zgodzie bez trybu czystego | Fakt „jest przycisk odrzucenia”; brak „Ryzyka: nie rozpoznano przycisku odrzucenia”; przy drugim wejściu wskazówka „zgoda mogła pochodzić z wcześniejszej wizyty”, nie ryzyko | |
| 6l.5 | HAR z redakcją ze strony z logowaniem OAuth (`#access_token=…`, `client_secret`, nagłówek `X-Authorization` / `Bearer …`) | W pliku brak tokenów, sekretów i `Bearer …`; zostają nazwy nieszkodliwe | |
| 6l.6 | Kilka nagrań mapy AJAX na 3 kartach (łącznie ≥ 8 MB), potem tryb czysty i „Wyczyść ciasteczka” | Komunikat „Nie udało się zapisać kopii — operacja wstrzymana”, ciasteczka i dane strony nietknięte; kolejne nagranie zapisane bez ciał z komunikatem | |
| 6l.7 | Strona z GTM `<noscript>`, ramkami i leniwymi obrazami: „Kopiuj jako Markdown”, potem „Widok bez JS (sandbox)” — z otwartym panelem Sieć DevTools karty | Zero nowych żądań po „Kopiuj jako Markdown”; podgląd bez żądań do pikseli `<noscript>`, ramek i `preload` | |
| 6l.8 | Panel boczny 280–480 px (wysokość ≈ 420): Tab przez cały widok; kliknięcie podzakładki bez ruchu myszy; czytnik ekranu | Dymek widoczny także dla elementów spoza ekranu; po kliknięciu podzakładki nie wraca; opis czytany raz | |
| 6l.9 | „Sprawdź HTTP” na serwisie, którego `robots.txt` przekierowuje na inną domenę (www ↔ CDN) | „Nie udało się pobrać robots.txt z przeglądarki … sprawdź ręcznie”, werdykt „indeksowalna — wstępnie”, reguła „nie sprawdzono”; ręczne otwarcie robots.txt potwierdza | |
| 6l.10 | Przejdź wszystkie widoki na stronie z błędem hreflang (`en-UK`) i ostrzeżeniem schema | Żadna karta nie ma „✅ Brak wykrytych problemów” obok błędu / ostrzeżenia; „Pełny audyt” bez sieci pisze „częściowy” | |

## 6m. Nowe w v1.6.2 — trafność reguł (B)

Punkty niezweryfikowane w prawdziwym Chrome (headless dał ten sam wynik w przebiegach O i E, D-228). Fakty o regułach Google — stan dokumentacji na 2026-12-24.

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 6m.1 | PDF z własnej strony otwarty w przeglądarce PDF Chrome, potem obraz `.png` otwarty jako dokument; panel | „To dokument application/pdf, nie strona HTML…”, brak wyniku audytu i raportu; „Sprawdź HTTP” pokazuje status i `X-Robots-Tag` | |
| 6m.2 | Eksport XLSX (Raport / Linki / Audyt) z SheetJS 0.20.3, otwarcie w Excelu PL i LibreOffice | Plik otwiera się bez ostrzeżenia, polskie znaki i liczby poprawne, brak formuł z danych strony | |
| 6m.3 | Serwis ze średnim cache (CSS z `max-age=60`) i włączonym trybem zaawansowanym: Cache → „Odczytaj nagłówki wszystkich zasobów” dwa razy z rzędu | Za każdym razem tyle samo nagłówków (nie mniej przy drugim wejściu), `cch-static-short` dla zasobu z krótkim cache, komunikat „N zasobów bez nagłówków” tylko przy brakach | |
| 6m.4 | Strona z `<a name>`, `<a id>`, `<a aria-current>`, linkiem w SVG, ikoną SVG, obrazem 2× i pikselem 1×1 | Linki: tylko prawdziwe niedostępne; link SVG ma poprawny adres; brak flag „za duży” / „brak alt” dla ikony, 2× i piksela | |
| 6m.5 | Strona z `["Organization","LocalBusiness"]` i własnym `aggregateRating`; strona z `["HowTo","Recipe"]`; produkt z `AggregateOffer` | Błędy wymaganych pól liczone dla obu typów; info „Google nie pokaże gwiazdek dla ocen własnej firmy”; `AggregateOffer` bez `availability` / `priceValidUntil` w zaleceniach; Rich Results Test zgodny w tych przypadkach | |
| 6m.6 | Realne ciasteczka Google (`SID`, `__Secure-3PSID` na google.com / youtube.com) w oknie z zalogowanym kontem; test zgód na stronie z osadzonym YouTube | Klasyfikowane jako marketing / Google, nie „niezbędne”; `session` / `sid` na obcych domenach „nieznane” | |
| 6m.7 | Porównanie przed / po: analiza → migawka → „Sprawdź HTTP” → druga migawka na tej samej stronie z `X-Robots-Tag: noindex` | Brak „regresji” na wspólnych regułach; reguła `noindex` pojawia się dopiero w drugiej migawce | |
| 6m.8 | Strona z elementem własnym (Web Component) z deklaratywnym shadow DOM (`<template shadowrootmode>`) i z ponad 1000 nagłówkami / 2000 obrazami | SSR vs CSR: treść z DSD liczy się jako „bez JS”; przy przyciętej liście ostrzeżenie „lista przycięta”, bez fałszywych „usuniętych przez JS” | |

## 6n. Nowe w v1.6.3 — panel: dostępność, wydajność, porządki (B)

Punkty niezweryfikowane w prawdziwym Chrome i z czytnikiem ekranu (headless dał ten sam wynik w przebiegu P, D-243).

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 6n.1 | Czytnik ekranu (NVDA / VoiceOver) w panelu: nawigacja po nagłówkach (H) w widokach Przegląd, Linki, Indeksacja, Cache | Każda karta jest nagłówkiem poziomu 2; fokus na węźle grafu `@id` ma widoczny obrys | |
| 6n.2 | Ciemny i jasny motyw, panel 280 px: przycisk „Zatrzymaj” (danger), tabela Prywatność z „do sprawdzenia”, makieta og:image bez obrazu | Czytelne, bez bladego tekstu; pola wyboru w Cache nie odrywają się od etykiet, cel dotykowy ≥ 24 px | |
| 6n.3 | Pierwsze uruchomienie: zaakceptuj bramkę na karcie bez dostępu, zamknij panel, otwórz ponownie; potem ustaw skrót w `chrome://extensions/shortcuts` | Karta „Jak zacząć” wraca do „Nie pokazuj więcej”; fokus na nagłówku ekranu braku dostępu; wzmianka o skrócie tylko gdy przypisany | |
| 6n.4 | Duża strona (sklep z 5000 linków) na wolniejszej maszynie: „Analizuj SSR vs CSR”, „Pełny audyt”, Linki przy 400 px | Panel reaguje (licznik i „Anuluj” żyją), Linki: 30 wierszy + „Pokaż więcej”; zanotuj najdłuższe zadanie (Performance w DevTools panelu) | |
| 6n.5 | Strona doładowująca treść po 4–5 s od `load` | Pasek „Strona zmieniła się po analizie: nagłówki, linki” w ≤ 1 s od dociągnięcia | |
| 6n.6 | Nagranie „Przeładuj z nagrywaniem (HAR)” na realnym serwisie; w trakcie uśpij service worker (chrome://serviceworker-internals → Stop) | „Nagranie niepełne…” w statusie, wpisy sprzed restartu zachowane | |
| 6n.7 | Mapa AJAX na stronie z własnym `fetch`; potem zamknij panel i otwórz ponownie | Po zamknięciu panelu zapis w karcie usunięty (ponowna analiza nie widzi starych rekordów z hooka); rekord bez Resource Timing opisany „niepotwierdzone” | |
| 6n.8 | Polskie komunikaty: strona z 1, 2, 5, 22 obrazami bez alt; zaznaczenie 1, 2, 5 słów | Poprawna odmiana („1 obraz”, „2 obrazy”, „5 obrazów”) w audycie, raporcie i statystykach | |

## 6o. Nowe w v1.6.4 — ikona jak „o” z logo ion301 (B)

Niezweryfikowane w prawdziwym Chrome (headless nie ma paska narzędzi; D-245, D-246). **Akceptacja wyglądu ikony należy do właściciela.**

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 6o.1 | Załaduj paczkę 1.6.4 (`chrome://extensions` → tryb dewelopera), przypnij ikonę. **Jasny motyw** Chrome (i jasny pasek): obejrzyj ikonę w 100 % i przy powiększeniu systemu 200 % | Ciemna tarcza z białym „o” wyraźna, otwór „o” widoczny, nic nie rozmyte | |
| 6o.2 | **Ciemny motyw** Chrome (pasek #202124 / #35363a) i okno incognito | Jaskrawa obwódka odcina tarczę od paska, białe „o” czytelne; ikona nie „znika” | |
| 6o.3 | Ikona w menu rozszerzeń (puzzle), na `chrome://extensions` (48 px) i w kafelku sklepu po wgraniu (128 px) | Ten sam znak, bez artefaktów na krawędzi koła | |
| 6o.4 | Zainstaluj obok IonScrape, przypnij obie, jasny i ciemny motyw | Obie ikony odróżnialne na pierwszy rzut oka (D-246); zapisz decyzję: **akceptuję / wracam do D-100 / wariant z inną obwódką** | |
| 6o.5 | Kafelki CWS (`docs/cws/assets/promo-*.png`) | Ikona na ciemnozielonym tle czytelna dzięki jaskrawej obwódce | |

## 6p. Nowe w v1.7.0 — plakietka na ikonie (B)

Niezweryfikowane w prawdziwym Chrome (headless nie ma paska narzędzi, a okno zgody `webRequest` to UI przeglądarki; D-251…D-259). Kolejność priorytetów (D-252): **NOJS → błąd łańcucha (LOOP / ERR / ≥ 400) → plakietka z Ustawień → „R<n>” / „NI” trybu zaawansowanego → „NI” / „CSR” po analizie.**

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 6p.1 | Zainstaluj paczkę 1.7.0, przypnij ikonę. Ustawienia → „Plakietka na ikonie”: przełącznik **wyłączony** domyślnie. Otwórz kilka stron | Na ikonie żadnej plakietki (poza NI / CSR, jeśli włączone osobno) | |
| 6p.2 | Włącz plakietkę, wartość główna = „Liczba błędów audytu”, druga = „Wynik audytu”. Wejdź na stronę ze zgodą, kliknij „Analizuj” | Po analizie na ikonie liczba błędów (≤ 4 znaki), kolor zielony / pomarańczowy / czerwony wg wagi; po najechaniu — podpowiedź z obiema wartościami i znacznikami ✓ ⚠ ✖. Podgląd w Ustawieniach wygląda tak samo jak na pasku (porównaj kolor i krój) | |
| 6p.3 | Zaznacz „Pokaż obie wartości jako parę” | Na ikonie para „3·72” albo sama główna, jeśli para nie mieści się w 4 znakach; odczyt na jasnym i ciemnym pasku Chrome | |
| 6p.4 | Przejdź w karcie na inną stronę / przeładuj / wróć (Wstecz) | Plakietka znika przy nawigacji (dane starej strony) i wraca dopiero po nowej analizie; brak „starej liczby” na nowej stronie | |
| 6p.5 | Wartość główna = „Status + przekierowania”. Bez trybu zaawansowanego: otwórz stronę z przekierowaniem 301 i kliknij „Sprawdź HTTP” | Na ikonie „R1” albo status (np. „200”), bez zgadywania kodu hopa; Ustawienia mówią „źródło: analiza z panelu” | |
| 6p.6 | Włącz **tryb zaawansowany** w Ustawieniach (okno zgody Chrome na `webRequest`: czy treść ostrzeżenia jest zrozumiała), przyznaj zgodę na domenę; jeśli Chrome tego wymaga — „Uruchom ponownie wtyczkę” | Ustawienia: „źródło: webRequest”. Wejście w link ze 301 → 302 → 200 na domenie ze zgodą pokazuje na ikonie „301” (bez klikania „Analizuj”), kolor wg liczby przekierowań; w podpowiedzi „301 → 302 → 200” | |
| 6p.7 | Odmów zgody w oknie `webRequest` / cofnij ją w `chrome://extensions` | Plakietka dalej działa po analizie z panelu; Ustawienia pokazują „analiza z panelu”; żadnych błędów w konsoli SW | |
| 6p.8 | **Kolejka priorytetów** na jednej karcie: (a) włączona plakietka z Ustawień, (b) wejdź na adres, który kończy się 404 po przekierowaniu, (c) wyłącz JS na karcie (Narzędzia), (d) cofnij wyłączenie JS | (b) na ikonie „404” (czerwony) zamiast wartości z Ustawień; (c) „NOJS” zasłania wszystko; (d) wraca poprzedni wynik kolejki — bez „migotania” i bez zostawionego starego tekstu | |
| 6p.9 | Włącz też „Badge na ikonie po analizie” (NI / CSR) i wejdź na stronę z noindex | Wygrywa plakietka z Ustawień (wyższy priorytet); po jej wyłączeniu widać „NI” | |
| 6p.10 | Zamknij kartę, otwórz nową; w `chrome://serviceworker-internals` zatrzymaj service worker wtyczki w trakcie pracy (plakietka widoczna) i zmień wartość główną w Ustawieniach | Plakietka przerysowana po wybudzeniu SW (stan z `storage.session`); po zamknięciu karty brak „osieroconych” plakietek na innych kartach | |
| 6p.11 | Szybko przełączaj karty i wiele razy klikaj „Analizuj” | Ikona nie migocze; brak widocznego opóźnienia panelu | |
| 6p.12 | Ustawienia → Eksport ustawień, ustaw inne wartości, Import pliku | Wartości plakietki wracają z pliku; tryb zaawansowany nadal wyłączony (nie importuje się) | |
| 6p.13 | Przełącz język UI PL ↔ EN i wyświetl podpowiedzi (najazd, klawiatura) na elementach karty | Teksty i tooltipy w obu językach, ten sam sens; podpowiedź ikony w języku UI | |
| 6p.14 | Ikona przy powiększeniu systemu 200 % i na ekranie HiDPI | Plakietka czytelna, tekst nie ucięty (≤ 4 znaki) | |

## 6q. Nowe w v1.7.2 — poprawki bezpieczeństwa (B)

Niezweryfikowane w prawdziwym Chrome (natywne okno zgody `permissions.request` i zapis ciasteczek to UI / silnik przeglądarki; D-261…D-270, O-11). Testy jsdom i Chromium (Playwright) pokrywają logikę, ale nie to, co użytkownik widzi w oknie Chrome.

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 6q.1 | **F-01 — import ciasteczek ze złośliwym plikiem.** Na stronie `https://example.com/` włącz pełny dostęp do ciasteczek (opt-in), wyeksportuj JSON, zapisz kopię i edytuj: dopisz wpisy z `domain` równym `bank.pl/.example.com`, `evil.com?.example.com`, `EXAMPLE.COM`, `user@bank.pl` oraz poprawne `.example.com` i `cdn.example.com`. Import pliku | Okno potwierdzenia wypisuje domeny docelowe (`example.com`, `cdn.example.com`) i liczbę odrzuconych wpisów z niepoprawną domeną (4); po potwierdzeniu w `chrome://settings/content/all?searchSubpage=bank.pl` **brak** ciasteczek od wtyczki, na example.com tylko poprawne wpisy; „Cofnij” przywraca poprzedni stan | |
| 6q.2 | Import pliku z ≥ 12 różnymi subdomenami tego samego serwisu | Okno potwierdzenia pokazuje 8 domen i „+N więcej”; brak ucięcia przycisków w wąskim panelu | |
| 6q.3 | **F-02 — okno zgody z wieloma domenami.** Otwórz stronę z linkami do ≥ 25 różnych domen zewnętrznych (np. lista partnerów, katalog), Linki → zakres „Wszystkie” → „Sprawdź statusy” | Baner: „Nie sprawdzono celów w N domenach…”, **zwijana** pełna lista wszystkich domen, przycisk „Zezwól i sprawdź (10 z N)” | |
| 6q.4 | Kliknij przycisk | Natywne okno Chrome wymienia **≤ 10** domen (czy lista jest czytelna i czy ostrzeżenie Chrome jest zrozumiałe); po zgodzie sprawdzone tylko te domeny, baner zostaje z kolejnymi („10 z N − 10”); kolejne kliknięcia — kolejne okna | |
| 6q.5 | Strona z linkami do `http://localhost:3000/`, `http://127.0.0.1/`, `http://192.168.0.5/`, `http://10.0.0.1/`, `http://printer.local/` | Domyślnie pominięte (informacja „Pominięto N adresów IP / lokalnych…”), zero żądań do nich; po zaznaczeniu opt-inu pojawia się wyraźne ostrzeżenie, a okno Chrome obejmuje te hosty | |
| 6q.6 | Po przebiegu: „Cofnij zgody z tego przebiegu” | Zgody znikają: `chrome://extensions` → Szczegóły wtyczki → Dostęp do witryny oraz Ustawienia → Zatwierdzone domeny nie zawierają domen z przebiegu; zgoda na domenę bieżącej karty nietknięta | |
| 6q.7 | Lista URL z 25 domenami i dwoma adresami lokalnymi; hreflang: strona z ≥ 11 wersjami językowymi na różnych domenach → „Sprawdź linki zwrotne” → „Zezwól…” | To samo zachowanie: ≤ 10 domen w oknie, pełna lista przed zgodą, filtr lokalnych, cofnięcie zgód | |
| 6q.8 | **F-04 — tryb zaawansowany.** Włącz tryb zaawansowany, wejdź na adres z przekierowaniem i parametrem `?access_token=ABC123`, HTTP → „Łańcuch przekierowań”, eksport CSV / JSON / XLSX | W tabeli i w plikach `[redacted]` zamiast tokenu; kody i kolejność hopów bez zmian | |
| 6q.9 | **F-05 — import ustawień.** Wyeksportuj ustawienia, w pliku ustaw `"autoFetch": true`, `"netT3": true` i dopisz klucz `"zlosliwy": 1`, zaimportuj | Natywne okno potwierdzenia wymienia flagi; po „Anuluj” flagi bez zmian, reszta ustawień zapisana, status informuje o niezmienionych flagach i pominiętym kluczu | |
| 6q.10 | **F-08 — linki narzędzi.** Karta z adresem `?token=SEKRET&page=2` → Wydajność → „PageSpeed Insights”; Dane strukturalne → „Rich Results Test” | Adres w otwartej karcie narzędzia ma `token=[redacted]` i `page=2`; obok linku informacja o zmianie | |
| 6q.11 | **F-10 — CSP.** Przejdź po panelu, Ustawieniach, raporcie do druku i eksporcie; konsola stron rozszerzenia | Brak błędów CSP (`form-action`); „Kopiuj jako Markdown” zachowuje linki względne jako bezwzględne, podgląd „bez JS” ładuje obrazy i style strony; wszystko działa jak w 1.7.0 | |

## 6r. Nowe w v1.8.0 — pełne możliwości, plakietka domyślnie, czytelność (B)

Niezweryfikowane w prawdziwym Chrome: natywne okno zgody z `webRequest` + domeną w jednym wywołaniu, `chrome.runtime.reload()` z panelu i aktualizacja z prawdziwym profilem 1.7.2 (D-272…D-276). Testy jsdom i przebieg Chromium headless tego nie pokażą.

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 6r.1 | Świeży profil, instalacja paczki, otwórz panel na `https://example.com/`, zaakceptuj bramkę | Karta „Włącz pełne możliwości” nad „Jak zacząć”: 3 korzyści, zdanie o ponownym uruchomieniu, „Włącz pełne możliwości” i „Na razie pomiń” | |
| 6r.2 | Kliknij „Włącz pełne możliwości” | **Jedno** natywne okno Chrome wymienia odczyt ruchu (webRequest) i dostęp do example.com; po zgodzie karta: „⏳ Zgoda przyznana. Uruchom ponownie wtyczkę…” + przycisk | |
| 6r.3 | Kliknij „Uruchom ponownie wtyczkę”, otwórz panel ponownie, wejdź na adres z przekierowaniem 301 | Panel zamknięty przy restarcie (oczekiwane); po ponownym otwarciu karta nie wraca; HTTP → łańcuch hopów; na ikonie kod pierwszego hopu | |
| 6r.4 | Drugi świeży profil: „Na razie pomiń”; zamknij i otwórz panel | Karta nie wraca; Ustawienia → „Włącz pełne możliwości” prosi tylko o webRequest | |
| 6r.5 | Odmowa w oknie Chrome | „Chrome nie przyznał uprawnień — nic się nie zmieniło”; tryb zaawansowany wyłączony | |
| 6r.6 | Profil z 1.7.2 (ustawienia zapisane, plakietka nigdy nie włączana) → aktualizacja paczki | Plakietka włączona po pierwszej analizie; profil z 1.7.2, gdzie plakietka miała zmienione wartości i była wyłączona → zostaje wyłączona | |
| 6r.7 | Panel 300 px, jasny i ciemny motyw: Audyt, Indeksacja, Wydajność, HAR | Wyróżnienia czytelne, „Więcej ▸” rozwija i zwija (klawiatura: Tab + Enter), werdykt audytu „✅ Dobrze — …” | |
| 6r.8 | Wydajność → „Otwórz w CrUX Vis” dla strony bez ruchu (np. lokalny serwer testowy z publiczną domeną) | Pusty widok w CrUX Vis zgodny z podpowiedzią pod linkiem | |

## 7. Trafność i odporność na realnych stronach (J)

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 7.1 | SSR vs CSR na **5 realnych stronach JS-heavy** (np. Next.js, Nuxt, React SPA, sklep z hydratacją), ocena 20 elementów | Trafność klas ≥ 90% (kryterium v0.2.0) | |
| 7.2 | „Przeładuj z nagrywaniem” na **10 realnych stronach** | Zero nowych błędów w konsoli strony (kryterium v0.3.0), strona działa normalnie | |
| 7.3 | Mapa AJAX na **3 realnych SPA** (React/Vue z prawdziwym schedulerem, Angular/zone.js) | Przypisania sensowne; brak „wysokiej” pewności dla błędnych dopasowań | |
| 7.4 | Nakładka na ciężkich stronach: SPA, `transform` na `<html>`, `<dialog>` w top-layer | Boksy w miejscu elementów, strona klikalna | |
| 7.5 | „Wyłącz CSS”, obrysy, zoom na ciężkiej SPA | Przywrócenie bez przeładowania | |
| 7.6 | Analiza bardzo dużej realnej strony (≥ 30 tys. węzłów, np. długa kategoria sklepu) | ≤ 4 s do wyniku (w Chromium na stronie syntetycznej: 0,3 s / 30k), panel responsywny | |
| 7.7 | Lista URL: 200 realnych adresów w karcie ⤢ | Bez nadmiernego zużycia pamięci (Menedżer zadań Chrome), kolejka kończy się | |
| 7.8 | Walidacja danych strukturalnych vs **Rich Results Test** na 5 realnych stronach (Product, Article, FAQ, Breadcrumb, LocalBusiness/RDFa) | Te same błędy wymagane; różnice zapisz (reguły [W] z 2025 r.) | |
| 7.9 | robots.txt i sitemapy dużych serwisów (indeks sitemap, .gz) | Wynik bez zawieszenia panelu | |
| 7.10 | Łańcuchy przekierowań na realnych migracjach (CDN, HSTS, cache 301 przeglądarki), szybkie kliknięcie linku z przekierowaniem JS | Heurystyka klienta nie łączy obcych nawigacji | |
| 7.11 | Podgląd snippetu vs prawdziwy wynik Google dla 3 stron | Ucięcie w podobnym miejscu (szacunek, nie gwarancja) | |
| 7.12 | Chrome Beta: przejdź skrótowo sekcje 1–3 | Bez różnic | |

## 8. Podsumowanie przebiegu

| Data | Wersja Chrome | System | Sekcje B: ✅/❌ | Sekcje J: uwagi | Kto |
|---|---|---|---|---|---|
| | | | | | |
