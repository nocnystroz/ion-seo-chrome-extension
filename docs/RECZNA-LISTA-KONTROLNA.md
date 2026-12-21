# Ion SEO 1.3.0 — ręczna lista kontrolna w Chrome stabilnym

Konsolidacja wszystkich punktów „niezweryfikowane w prawdziwym Chrome” z O-3 (DECYZJE.md), raportów sprintów (ROADMAP.md, v0.1.0–v0.6.0) i 03-PLAN §7.4. Tych kroków **nie da się wykonać automatycznie**: headless Chromium nie klika ikony na pasku, nie pokazuje natywnego okna zgody ani menu PPM, nie renderuje panelu bocznego, a Chrome stabilny (137+) ignoruje `--load-extension`. Wszystko inne jest sprawdzane przez `npm test` (jsdom) i `scripts/verify-chromium.js` (Chromium: 200/200 dla v1.0.0, 273/273 dla v1.2.0).

**Waga:** **B** = blokuje wydanie/publikację (podstawowa ścieżka użytkownika), **J** = jakość/trafność (wynik trafia do ROADMAP jako poprawka 1.0.x, nie blokuje).
**Wynik:** wpisz ✅ / ❌ + krótka uwaga (strona, wersja Chrome). Błąd znaleziony ręcznie dostaje test regresji (03-PLAN §11 pkt 2).

## 0. Przygotowanie

| # | Krok | Oczekiwany wynik | Wynik |
|---|---|---|---|
| 0.1 | Zanotuj wersję Chrome stabilnego (`chrome://version`) i system | — | |
| 0.2 | `./scripts/build-zip.sh`, rozpakuj `dist/ion-seo-v1.3.0.zip` do pustego katalogu; `chrome://extensions` → Tryb dewelopera → Załaduj rozpakowane | Wtyczka „Ion SEO” 1.3.0 bez błędów; ikona widoczna (przypnij ją) | |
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
