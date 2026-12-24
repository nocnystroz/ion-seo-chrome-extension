# Ion SEO — Polityka prywatności / Privacy Policy

Wersja dokumentu: 1.7.0 (dotyczy Ion SEO 1.7.0; zmiany względem 1.6.4: opcjonalna plakietka na ikonie pokazuje dwie wybrane przez Ciebie wartości (np. status HTTP, liczbę przekierowań, liczbę błędów audytu) — liczone lokalnie, trzymane w `chrome.storage.session` do zamknięcia karty lub nawigacji, nigdzie nie wysyłane; domyślnie wyłączona; bez nowych uprawnień, danych wychodzących i usług zewnętrznych. Zmiany 1.6.3 względem 1.6.2: zapis mapy AJAX w pamięci strony jest usuwany, gdy zamykasz panel (komunikat `NET_DISCARD` do karty, nic nie wychodzi poza przeglądarkę); przerwane nagranie HAR jest oznaczane jako niepełne. Bez nowych uprawnień, danych ani żądań. Zmiany względem 1.6.1: „Odczytaj nagłówki wszystkich zasobów” przeładowuje kartę z pominięciem pamięci podręcznej przeglądarki, czyli pobiera zasoby strony z jej serwerów ponownie (jak Ctrl+Shift+R; tylko po kliknięciu, tylko domeny ze zgodą); bez nowych uprawnień, danych i usług. Zmiany 1.6.1 względem 1.6.0: usunięte dwa odstępstwa od zasady „żądania tylko wymienione w tej polityce” — „Kopiuj jako Markdown” nie pobiera już obrazów strony, a podgląd „bez JS” nie uruchamia już pikseli `<noscript>`, ramek ani `preload`; każde żądanie wtyczki ma limit czasu i da się je anulować; redakcja HAR obejmuje więcej sekretów (fragment `#access_token=…`, `client_secret`, `X-Authorization`, `Bearer …` w dowolnym nagłówku); zapis do `chrome.storage.session` zgłasza błąd limitu pamięci zamiast go ukrywać; bez nowych uprawnień, danych i usług zewnętrznych. Zmiany względem 1.5.1: nowe linki do oficjalnej dokumentacji (Google Search Central, web.dev, Chrome, MDN, W3C, ogp.me) w raporcie dla developera i w karcie gotowości na AI — otwierane tylko kliknięciem; „Pobierz jak GPTBot” i „Co widzi bot bez JS” w karcie gotowości na AI to te same pojedyncze żądania do domeny karty co „jak bot” w SSR vs CSR; lista żądań „Sprawdź linki zwrotne” hreflang widoczna przed kliknięciem; bez nowych uprawnień, danych i usług zewnętrznych. Zmiany względem 1.4.3: nazwa wykonawcy i opcjonalne logo do raportu w `chrome.storage.local`, klient / projekt i komentarz raportu w `chrome.storage.session`, eksport / import ustawień do pliku na Twoje kliknięcie, „Pełny audyt” wysyła na kliknięcie te same żądania do domeny karty co dotychczasowe przyciski; bez nowych uprawnień i usług zewnętrznych. Zmiany względem 1.4.2: zapamiętany układ widoku Przegląd — identyfikatory i kolejność kart w `chrome.storage.local`, bez danych stron; bez nowych uprawnień i połączeń sieciowych. Zmiany względem 1.4.1: wyłącznie wygląd — logo ion301 i paleta marki; logo jest plikiem w paczce wtyczki, nic nie jest pobierane z sieci; bez nowych uprawnień, danych i połączeń sieciowych. Zmiany względem 1.4: migawka zapisuje też zakres danych analizy, pokrycie i wyniki reguł audytu (identyfikator, stan, waga — bez treści strony), status HTTP nawigacji czytany lokalnie z danych przeglądarki (bez żądania), linki do dokumentacji dostawców botów AI otwierane tylko kliknięciem; bez nowych uprawnień i bez nowych połączeń sieciowych. Zmiany względem 1.3: „TF-IDF vs konkurencja” pobiera na kliknięcie do 10 wklejonych przez Ciebie adresów, odczyt wyników Google z otwartej karty bez żądań, opcjonalny User-Agent bota dla pobrania „jak bot” (to samo opcjonalne uprawnienie co „Wyłącz JS”), link CrUX Vis; bez nowych uprawnień. Zmiany względem 1.2: moduł Prywatność / RODO część 2 — ocena banera zgód z pomiaru wyglądu, półautomatyczny test zgód w pamięci panelu, raport RODO do druku i migawki RODO w `chrome.storage.local` bez wartości ciasteczek; bez nowych uprawnień i bez nowych połączeń sieciowych. Zmiany względem 1.1: pełny HAR 1.2 z redakcją i importem, nagłówki żądań i odpowiedzi przez opcjonalne `webRequest` dla HAR i cache, moduł Prywatność / RODO z pobraniem polityki prywatności tej samej domeny na kliknięcie, zapamiętane zwinięte karty panelu; bez nowych uprawnień. Zmiany względem 1.0: opcjonalne uprawnienia `cookies`, `browsingData`, `declarativeNetRequestWithHostAccess` i żądania HEAD „Sprawdź nagłówki cache”) · Data: 2026-12-22 · Autor i administrator: Michael Slawinski (kontakt: przez stronę https://ion301.com)

*English version below.*

---

## PL

### 1. W skrócie

Ion SEO działa **w 100% lokalnie, w Twojej przeglądarce**. Wtyczka **nie zbiera, nie wysyła, nie sprzedaje i nie udostępnia** żadnych danych użytkownika — przetwarza lokalnie treść i adres analizowanej strony (sekcja 2), ale nic z tego nie opuszcza Twojego urządzenia. Nie ma serwera, kont, telemetrii, analityki, reklam, zdalnej konfiguracji ani zdalnego kodu. Autor wtyczki nie ma dostępu do niczego, co analizujesz.

### 2. Jakie dane są przetwarzane i gdzie

| Dane | Gdzie są | Jak długo |
|---|---|---|
| Wynik analizy strony (meta, nagłówki, linki, obrazy, dane strukturalne, statusy, porównanie SSR/CSR) | pamięć otwartego panelu | do zamknięcia panelu |
| Ustawienia, lista domen ze zgodą, akceptacja zasad, własne reguły audytu | `chrome.storage.local` na tym komputerze | do usunięcia przez Ciebie lub odinstalowania |
| Migawki analizy (title, meta, nagłówki, liczby, wynik audytu; od v1.4.1 także zakres danych, pokrycie i stan reguł audytu — identyfikatory, bez treści; parametry adresu wyglądające na sekrety są maskowane; bez HTML, ciał odpowiedzi i cookies) | `chrome.storage.local` | do usunięcia w Ustawieniach (retencja ustawiana przez Ciebie) |
| Stan panelu per karta, nagrania mapy AJAX (adresy żądań, opcjonalnie ciała odpowiedzi), hopy przekierowań trybu zaawansowanego, dane raportu do druku | `chrome.storage.session` (pamięć przeglądarki) | do zamknięcia karty lub przeglądarki; nagranie także przy przejściu karty na inną domenę |
| Ciasteczka strony (v1.1.0, z wartościami) odczytane w zakładce Ciasteczka | pamięć otwartego panelu (wartości zamaskowane w UI) | do zamknięcia panelu |
| Kopia do cofnięcia ostatniej operacji na ciasteczkach i kopia „trybu czystego” (ciasteczka serwisu z wartościami, localStorage/sessionStorage strony) | `chrome.storage.session` (pamięć przeglądarki), nigdy `storage.local` | do zamknięcia przeglądarki, „Usuń kopię” albo przywrócenia |
| Plakietka na ikonie (v1.7.0, opcjonalna; krótkie kody typu „301”, „42”, poziom ok / uwaga / błąd — bez nagłówków i ciasteczek; zapisany jest też adres analizowanej strony, tylko do odrzucania spóźnionych danych po nawigacji) | `chrome.storage.session` (pamięć przeglądarki) i plakietka ikony w Chrome | do nawigacji lub zamknięcia karty, wyłączenia plakietki albo zamknięcia przeglądarki |
| Stan „Wyłącz JS na tej karcie” (numer karty) i reguła sesyjna `declarativeNetRequest` | `chrome.storage.session` i reguły sesyjne Chrome | do wyłączenia, zamknięcia karty lub przeglądarki |
| Nagrania HAR i zaimportowane pliki .har (v1.2.0; adresy, nagłówki, czasy, rozmiary — wartości nagłówków wrażliwych już zredagowane; treść odpowiedzi z importu nie jest przechowywana) | pamięć otwartego panelu | do zamknięcia panelu |
| Nagłówki `webRequest` jednej karty uzbrojonej Twoim kliknięciem dla HAR / „Odczytaj nagłówki wszystkich zasobów” (v1.2.0, tryb zaawansowany; wartości `Authorization`, tokenów, kluczy zastąpione `[redacted]` przy zapisie) | pamięć service workera i `chrome.storage.session` | do odbioru przez panel, najdłużej 90 s; kasowane przy zamknięciu karty i wyłączeniu trybu |
| Wynik modułu Prywatność / RODO (v1.2.0; platforma zgód, trackery, formularze bez wartości pól, **nazwy** ciasteczek bez wartości, sekcje polityki prywatności — sam tekst polityki nie jest zachowywany) | pamięć otwartego panelu | do zamknięcia panelu |
| Zwinięte karty panelu (v1.2.0; tylko identyfikatory kart per widok) | `chrome.storage.local` | do rozwinięcia karty |
| Układ widoku Przegląd (v1.4.3; identyfikatory kart, ich kolejność i które są ukryte — bez danych stron) | `chrome.storage.local` | do „Przywróć domyślne” (Przegląd → Dostosuj albo Ustawienia → Przegląd) lub odinstalowania |
| Nazwa wykonawcy i logo do raportu (v1.5.0; wpisane / wczytane przez Ciebie, logo jako obraz PNG / JPEG / WebP ≤ 200 KB) | `chrome.storage.local` | do „Usuń logo” / wyczyszczenia nazwy w Ustawieniach → Raport lub odinstalowania |
| Klient / projekt i komentarz raportu (v1.5.0) | `chrome.storage.session` (pamięć przeglądarki) | do zamknięcia przeglądarki |
| Test zgód (v1.3.0; stany „przed zgodą” / „po odrzuceniu” / „po akceptacji”: hosty i czasy żądań do domen zewnętrznych bez pełnych adresów, **nazwy** ciasteczek i kluczy Web Storage bez wartości, sygnały Consent Mode, stan banera) | pamięć otwartego panelu | do zamknięcia panelu lub „Wyczyść wyniki testu” |
| Migawki RODO (v1.3.0; skrót raportu: identyfikatory reguł, poziomy, hosty usług, nazwy ciasteczek — bez wartości ciasteczek, pól formularzy i pełnych adresów żądań; adres strony bez zapytania) | `chrome.storage.local` | najwyżej 30 (najstarsze usuwane); usuwasz w widoku Prywatność albo w Ustawieniach → Moduły |
| Pliki eksportu (CSV, JSON, XLSX, Markdown, HTML, HAR) | folder Pobrane, zapis przez `chrome.downloads` | tak długo, jak je przechowujesz |

Dane nie opuszczają urządzenia. Nie są synchronizowane (`chrome.storage.sync` nie jest używane).

Wartości ciasteczek (często identyfikatory sesji) nie trafiają do logów, komunikatów diagnostycznych, eksportu tabeli ani `chrome.storage.local`. Plik JSON z wartościami powstaje wyłącznie po potwierdzeniu ostrzeżenia. Usunięcie i edycja ciasteczek oraz czyszczenie danych domeny działają tylko na Twoje kliknięcie, po potwierdzeniu, i tylko dla bieżącej strony.

Nagrania mapy AJAX mogą zawierać ciała odpowiedzi analizowanej strony, a w nich dane osobowe, które ta strona Ci pokazała. Dlatego: zapis ciał można wyłączyć w Ustawieniach, nagłówki `Authorization`/`Cookie` oraz parametry adresów wyglądające na sekrety są redagowane, a eksport domyślnie ciał nie zawiera.

Plik HAR (v1.2.0) zapisywany jest domyślnie **z redakcją**: bez ciał odpowiedzi i żądań, bez nagłówków wrażliwych, ciasteczek, sekretów i danych osobowych w adresach (podgląd pokazuje, co zniknie). Zapis bez redakcji wymaga potwierdzenia ostrzeżenia — taki plik może zawierać dane logowania i dane osobowe, więc nie udostępniaj go dalej bez sprawdzenia. Moduł Prywatność / RODO to narzędzie techniczne, nie porada prawna; nie klika w banery zgód — w teście zgód (v1.3.0) decyzję w banerze podejmujesz Ty, a wtyczka tylko mierzy wygląd banera i porównuje stan przeglądarki przed i po.

### 3. Połączenia sieciowe

Wtyczka nie łączy się z żadnym serwerem swojego autora. Łączy się wyłącznie z **analizowaną stroną** (lub adresami, które sam sprawdzasz) i **tylko po Twoim kliknięciu** (wyjątek: automatyczne sprawdzanie HTTP i robots.txt po analizie, jeżeli sam je włączysz w Ustawieniach — domyślnie wyłączone):

- ponowne pobranie bieżącego dokumentu, `/robots.txt`, `/llms.txt`, sitemap (sprawdzenie HTTP, indeksacji, porównanie SSR vs CSR);
- „Pełny audyt” (v1.5.0) — jednym kliknięciem te same żądania co „Sprawdź HTTP i robots.txt” (dokument, `/robots.txt`, `/llms.txt`, cel canonical w tej samej domenie), wyłącznie do domeny karty; lista żądań jest widoczna przy przycisku przed kliknięciem; wydajność i zasoby to odczyt z karty bez sieci;
- statusy linków, lista URL, „Sprawdź ten link / obraz”, linki zwrotne hreflang, „Śledź przekierowania linku” — tylko do sprawdzanych adresów, bez cookies;
- „Pobierz ponownie (GET)” w mapie AJAX — tylko adresy z listy pokazanej przed kliknięciem (trackery analityki pominięte);
- „Wczytaj og:image” i podgląd „bez JS” — przeglądarka pobiera obraz, a w podglądzie także style, obrazy i czcionki strony **z jej serwerów i z domen zewnętrznych, z których strona je ładuje** (jak przy zwykłej wizycie). Od 1.6.1 podgląd „bez JS” **nie uruchamia** `<noscript>` (piksele GTM / Meta), ramek, `preload` / `prefetch` / `preconnect` ani skryptów, więc nie wywołuje trackerów, których zwykła wizyta z JS i banerem zgód by nie wywołała;
- „Kopiuj jako Markdown” (od 1.6.1) — zero żądań: migawka strony powstaje w dokumencie bezwładnym (bez kontekstu przeglądania), więc leniwe obrazy (`data-src`) nie są pobierane;
- „Sprawdź nagłówki cache” (v1.1.0) — żądania HEAD (przy błędzie GET ≤ 64 KB) bez cookies do ≤ 40 zasobów strony; inne domeny tylko, jeśli już mają Twoją zgodę;
- „Sprawdź treść polityki” (v1.2.0, Prywatność / RODO) — jedno pobranie strony polityki prywatności, wyłącznie z tej samej domeny co karta (link z innej domeny nie jest pobierany);
- „Porównaj” w karcie „TF-IDF vs konkurencja” (v1.4.0) — pobranie surowego HTML do 10 adresów wklejonych przez Ciebie (albo przeniesionych z widoku SERP), bez cookies; inne domeny tylko po Twojej zgodzie; pobrany HTML zostaje w pamięci panelu i nie trafia do eksportu;
- „jak bot” z User-Agent Googlebota / Bingbota / GPTBota (v1.4.0, opcjonalnie) — to samo jedno pobranie bieżącego dokumentu, z regułą zmieniającą nagłówek User-Agent tylko dla tego żądania wtyczki;
- przeładowania karty zlecone przez Ciebie (Przeładuj bez cache, test zimny/ciepły start, tryb czysty, Wyłącz JS, „Przeładuj z nagrywaniem (HAR)”, „Odczytaj nagłówki wszystkich zasobów”) — jak zwykła wizyta.

Import pliku .har nie wysyła żadnych żądań. Widok SERP (v1.4.0) czyta tylko wyniki Google już widoczne w Twojej karcie — bez żądań, kliknięć i pobierania kolejnych stron.

Żądanie do **innej domeny** niż karta wymaga Twojej zgody na tę domenę w natywnym oknie Chrome. Takie żądania są wysyłane bez cookies.

**Linki zewnętrzne otwierane tylko kliknięciem** (w nowej karcie): PageSpeed Insights, CrUX Vis (v1.4.0, origin strony) i Rich Results Test (Google otrzymuje wtedy adres analizowanej strony — to Twoja decyzja przy każdym kliknięciu), dokumentacja Google dla typów danych strukturalnych, dokumentacja crawlerów dostawców botów AI w widoku Indeksacja (v1.4.1: OpenAI, Anthropic, Google, Perplexity, Apple, Amazon, Meta, Mistral, DuckDuckGo, Common Crawl, Microsoft), oficjalna dokumentacja przy zaleceniach w raporcie dla developera i strona Google o kontrolkach treści w funkcjach AI (v1.6.0: developers.google.com, web.dev, developer.chrome.com, developer.mozilla.org, w3.org, ogp.me — sama strona dokumentacji, bez adresu analizowanej strony), linki w stopce (Buy me a coffee, strona autora, LinkedIn) i wzmianka o IonScrape w Ustawieniach.

### 4. Uprawnienia i ich cel

| Uprawnienie | Cel |
|---|---|
| `activeTab` | jednorazowy dostęp do bieżącej karty po kliknięciu ikony lub pozycji menu kontekstowego |
| `scripting` | wstrzyknięcie skryptów analizy, nakładki i wskaźnika elementu do karty, na którą masz dostęp; na czas obserwacji/nagrywania mapy AJAX — skrypty w świecie strony (MAIN), które tylko zapisują żądania wykonane przez samą stronę |
| `storage` | ustawienia, lista domen, migawki (`local`); stan panelu i nagrania (`session`) |
| `downloads` | zapis eksportów w folderze Pobrane |
| `sidePanel` | panel boczny z wynikami |
| `contextMenus` | menu „Ion SEO ▸” pod prawym przyciskiem myszy |
| `optional_host_permissions` (`http://*/*`, `https://*/*`) | **opcjonalne**: stały dostęp do konkretnej domeny, tylko gdy go przyznasz w oknie Chrome; cofniesz go w Ustawieniach lub `chrome://extensions` |
| `optional_permissions`: `webRequest` | **opcjonalne, domyślnie wyłączone**: tryb zaawansowany — pełny łańcuch przekierowań (obserwacja odpowiedzi nawigacji) oraz od v1.2.0 nagłówki żądań i odpowiedzi **jednej karty, uzbrojonej Twoim kliknięciem na czas jednego przeładowania**, dla pełnego HAR i nagłówków cache. Tylko domeny ze zgodą, bez blokowania, bez modyfikacji, bez `extraHeaders` (Cookie / Set-Cookie niewidoczne) i bez ciał; wartości nagłówków wrażliwych redagowane przy zapisie. Wyłączenie trybu oddaje uprawnienie |
| `optional_permissions`: `cookies` (v1.1.0) | **opcjonalne, domyślnie wyłączone**: pełna lista ciasteczek bieżącej strony (także HttpOnly), audyt, edycja i usuwanie na Twoje polecenie, kopia do cofnięcia w pamięci sesji. Tylko domeny ze zgodą. Wyłączenie oddaje uprawnienie |
| `optional_permissions`: `browsingData` (v1.1.0) | **opcjonalne, domyślnie wyłączone**: wyczyszczenie HTTP cache i magazynów wyłącznie originu bieżącej karty, po potwierdzeniu (także test zimnego startu). Nigdy historii ani danych innych stron |
| `optional_permissions`: `declarativeNetRequestWithHostAccess` (v1.1.0) | **opcjonalne, domyślnie wyłączone**: „Wyłącz JS na tej karcie” — sesyjna reguła dopisująca nagłówek CSP `script-src 'none'` do odpowiedzi jednej karty na domenie ze zgodą; od v1.4.0 także reguła ustawiająca User-Agent bota dla **jednego** żądania „jak bot” wysłanego przez wtyczkę (zdejmowana zaraz po pobraniu). Bez blokowania żądań i bez odczytu treści |

Wtyczka nie ma stałych `host_permissions`, statycznych content scriptów, uprawnień `tabs`, `history`, `debugger` ani `webRequestBlocking`; `cookies`, `browsingData` i `declarativeNetRequestWithHostAccess` są wyłącznie opcjonalne.

### 5. Prawa i kontrola

Ponieważ dane nie trafiają do autora, nie przetwarza on Twoich danych osobowych jako administrator w rozumieniu RODO — wszystko pozostaje pod Twoją kontrolą: usuniesz je w Ustawieniach wtyczki (migawki, domeny, reguły), czyszcząc dane rozszerzenia lub odinstalowując wtyczkę. Pliki eksportu usuwasz sam.

### 6. Oświadczenie o zgodności z zasadami Chrome Web Store (Limited Use)

Wykorzystanie informacji otrzymanych przez Ion SEO z interfejsów API przeglądarki jest zgodne z [Polityką danych użytkownika Chrome Web Store](https://developer.chrome.com/docs/webstore/program-policies/policies), w tym z wymogami **Limited Use**. Ion SEO nie zbiera ani nie przesyła danych użytkownika; dane przetwarzane lokalnie służą wyłącznie do jednego celu wtyczki (analiza SEO bieżącej strony), nie są sprzedawane, przekazywane stronom trzecim, używane do reklam ani do oceny zdolności kredytowej i nie są czytane przez ludzi.

### 7. Zmiany

Zmiany tej polityki będą publikowane pod tym samym adresem wraz z numerem wersji wtyczki, której dotyczą. Nowe połączenia sieciowe lub uprawnienia zawsze będą opisane tutaj przed wydaniem.

Wersja 1.7.0 dodaje opcjonalną plakietkę na ikonie z dwiema wartościami wybranymi przez Ciebie (status HTTP, liczba przekierowań, błędy audytu, LCP…): liczoną lokalnie z analizy w panelu, trzymaną w `chrome.storage.session` do nawigacji lub zamknięcia karty i nigdzie nie wysyłaną; domyślnie wyłączona; status HTTP i przekierowania każdej strony pochodzą wyłącznie z opcjonalnego trybu zaawansowanego (`webRequest`, domeny ze zgodą). Bez nowych uprawnień, danych wychodzących i usług zewnętrznych.

Wersja 1.6.1 usuwa dwa odstępstwa od zasady „żądania tylko wymienione w tej polityce” („Kopiuj jako Markdown” nie pobiera już leniwych obrazów strony, podgląd „bez JS” nie uruchamia pikseli `<noscript>`, ramek ani `preload`), dodaje limit czasu i anulowanie każdego żądania wtyczki, rozszerza redakcję HAR (fragment `#access_token=…`, `client_secret`, `X-Authorization`, `Bearer …` w dowolnym nagłówku) i zgłasza błąd limitu pamięci `chrome.storage.session`; bez nowych uprawnień, danych i usług zewnętrznych. Wersja 1.6.0 dodaje linki do oficjalnej dokumentacji (otwierane tylko kliknięciem, bez adresu analizowanej strony), przyciski „Co widzi bot bez JS” i „Pobierz jak GPTBot” w karcie gotowości na AI (te same pojedyncze żądania do domeny karty co „jak bot” w SSR vs CSR; User-Agent GPTBota przez to samo opcjonalne uprawnienie `declarativeNetRequestWithHostAccess`) oraz listę żądań przy „Sprawdź linki zwrotne” hreflang; wskazówki AEO, język treści i macierz zwrotności liczone są lokalnie z już pobranych danych. Bez nowych uprawnień, danych i usług zewnętrznych. Wersja 1.5.0 dodaje raport „Dla klienta” z nazwą wykonawcy, opcjonalnym logo (`chrome.storage.local`), klientem i komentarzem (`chrome.storage.session`), porównanie migawek (bez żądań), eksport / import ustawień do pliku JSON na Twoje kliknięcie (bez zgód na domeny, migawek, danych stron i wartości ciasteczek) oraz „Pełny audyt”, który na kliknięcie wysyła do domeny karty te same żądania co „Sprawdź HTTP i robots.txt” (lista żądań jest widoczna przy przycisku); bez nowych uprawnień i usług zewnętrznych. Raporty i porównania nie zawierają wartości ciasteczek, a parametry adresu wyglądające na sekrety są maskowane. Wersja 1.4.3 dodaje zapamiętany układ widoku Przegląd (które karty widać i w jakiej kolejności) — same identyfikatory kart w `chrome.storage.local`, bez danych stron; bez nowych uprawnień i połączeń sieciowych. Wersja 1.4.2 zmienia wyłącznie wygląd (logo ion301 i kolory marki). Logo jest plikiem w paczce wtyczki — nic nie jest pobierane; bez nowych uprawnień, danych i połączeń sieciowych.

---

## EN

### 1. Summary

Ion SEO runs **100% locally, in your browser**. The extension **does not collect, transmit, sell or share** any user data — it processes the content and URL of the analysed page locally (section 2), but none of it leaves your device. There is no server, no accounts, no telemetry, no analytics, no ads, no remote configuration and no remote code. The author has no access to anything you analyse.

### 2. What data is processed and where

| Data | Where | Retention |
|---|---|---|
| Page analysis results (meta, headings, links, images, structured data, statuses, SSR/CSR comparison) | memory of the open side panel | until the panel is closed |
| Settings, list of approved domains, privacy notice acceptance, custom audit rules | `chrome.storage.local` on this computer | until you delete them or uninstall |
| Analysis snapshots (title, meta, headings, counts, audit score; since v1.4.1 also the data scope, coverage and audit rule states — identifiers, no content; URL parameters that look like secrets are masked; no HTML, response bodies or cookies) | `chrome.storage.local` | until you delete them in Settings (retention set by you) |
| Per-tab panel state, AJAX map recordings (request URLs, optionally response bodies), advanced-mode redirect hops, print report data | `chrome.storage.session` (browser memory) | until the tab or browser is closed; a recording also when the tab navigates to another site |
| Page cookies (v1.1.0, with values) read in the Cookies tab | memory of the open panel (values masked in the UI) | until the panel is closed |
| Undo copy of the last cookie operation and the “clean mode” copy (site cookies with values, page localStorage/sessionStorage) | `chrome.storage.session` (browser memory), never `storage.local` | until the browser closes, “Delete copy” or restore |
| Icon badge (v1.7.0, optional; short codes such as “301”, “42”, level ok / warning / error — no headers or cookies; the analysed page’s URL is also kept, only to discard late data after navigation) | `chrome.storage.session` (browser memory) and the icon badge in Chrome | until the tab navigates or closes, the badge is turned off or the browser closes |
| “Disable JS on this tab” state (tab id) and the `declarativeNetRequest` session rule | `chrome.storage.session` and Chrome session rules | until turned off, the tab closes or the browser restarts |
| HAR recordings and imported .har files (v1.2.0; URLs, headers, timings, sizes — sensitive header values already redacted; response content from imports is not kept) | memory of the open panel | until the panel is closed |
| `webRequest` headers of one tab armed by your click for HAR / “Read headers of all resources” (v1.2.0, advanced mode; `Authorization`, token and key values replaced with `[redacted]` when recorded) | service worker memory and `chrome.storage.session` | until the panel collects them, at most 90 s; cleared when the tab closes or the mode is turned off |
| Privacy / GDPR module result (v1.2.0; consent platform, trackers, forms without field values, cookie **names** without values, privacy policy sections — the policy text itself is not kept) | memory of the open panel | until the panel is closed |
| Collapsed panel cards (v1.2.0; card identifiers per view only) | `chrome.storage.local` | until you expand the card |
| Overview layout (v1.4.3; card identifiers, their order and which are hidden — no page data) | `chrome.storage.local` | until “Restore defaults” (Overview → Customise or Settings → Overview) or uninstall |
| Report author name and logo (v1.5.0; typed / loaded by you, logo as a PNG / JPEG / WebP image ≤ 200 KB) | `chrome.storage.local` | until “Remove logo” / clearing the name in Settings → Report, or uninstall |
| Report client / project and comment (v1.5.0) | `chrome.storage.session` (browser memory) | until the browser closes |
| Consent test (v1.3.0; “before consent” / “after reject” / “after accept” states: hosts and timings of third-party requests without full URLs, cookie and Web Storage key **names** without values, Consent Mode signals, banner state) | memory of the open panel | until the panel is closed or “Clear test results” |
| GDPR snapshots (v1.3.0; report summary: rule identifiers, levels, service hosts, cookie names — no cookie values, form fields or full request URLs; page address without query) | `chrome.storage.local` | at most 30 (oldest removed); delete them in the Privacy view or Settings → Modules |
| Export files (CSV, JSON, XLSX, Markdown, HTML, HAR) | your Downloads folder via `chrome.downloads` | as long as you keep them |

Data never leaves your device and is not synced (`chrome.storage.sync` is not used).

Cookie values (often session identifiers) never go to logs, diagnostic messages, table exports or `chrome.storage.local`. A JSON file with values is created only after you confirm a warning. Deleting and editing cookies and clearing site data happen only on your click, after confirmation, and only for the current page.

AJAX map recordings may contain response bodies of the analysed site, including personal data that site showed you. Saving bodies can be turned off in Settings, `Authorization`/`Cookie` headers and secret-looking URL parameters are redacted, and exports exclude bodies by default.

HAR files (v1.2.0) are saved **redacted by default**: no response or request bodies, no sensitive headers, cookies, secrets or personal data in URLs (a preview shows what will be removed). Saving without redaction requires confirming a warning — such a file may contain credentials and personal data, so check it before sharing. The Privacy / GDPR module is a technical tool, not legal advice; it never clicks consent banners — in the consent test (v1.3.0) you make the decision in the banner, and the extension only measures the banner’s appearance and compares the browser state before and after.

### 3. Network connections

The extension never connects to any server of its author. It connects only to **the analysed site** (or URLs you check yourself) and **only when you click** (exception: automatic HTTP and robots.txt check after analysis, if you enable it in Settings — off by default):

- re-fetching the current document, `/robots.txt`, `/llms.txt`, sitemaps (HTTP check, indexability, SSR vs CSR comparison);
- “Full audit” (v1.5.0) — one click sends the same requests as “Check HTTP and robots.txt” (document, `/robots.txt`, `/llms.txt`, canonical target on the same domain), only to the tab’s domain; the request list is shown next to the button before you click; performance and resources are read from the tab without network;
- link statuses, URL list, “Check this link / image”, hreflang return links, “Trace link redirects” — only the URLs being checked, without cookies;
- “Re-fetch (GET)” in the AJAX map — only URLs listed before you click (analytics trackers skipped);
- “Check cache headers” (v1.1.0) — HEAD requests (GET ≤ 64 KB on error) without cookies for ≤ 40 page resources; other domains only if they already have your consent;
- “Check policy content” (v1.2.0, Privacy / GDPR) — one fetch of the privacy policy page, only from the same domain as the tab (a link to another domain is not fetched);
- “Compare” in the “TF-IDF vs competitors” card (v1.4.0) — raw HTML of up to 10 URLs you paste (or send from the SERP view), without cookies; other domains only after your consent; the downloaded HTML stays in panel memory and is not exported;
- “as a bot” with the Googlebot / Bingbot / GPTBot User-Agent (v1.4.0, optional) — the same single download of the current document, with a rule changing the User-Agent header for that extension request only;
- tab reloads you trigger (Reload without cache, cold/warm test, clean mode, Disable JS, “Reload with recording (HAR)”, “Read headers of all resources” — since 1.6.2 with the browser cache bypassed, i.e. every resource of the page is downloaded again, like Ctrl+Shift+R) — like a normal visit;
- “Load og:image” and the “no JS” preview — the browser loads the image, and in the preview also the page’s styles, images and fonts, **from its servers and from the external domains the page loads them from** (as on a normal visit). Since 1.6.1 the “no JS” preview **does not run** `<noscript>` content (GTM / Meta pixels), frames, `preload` / `prefetch` / `preconnect` or scripts, so it does not trigger trackers that a normal visit with JS and a consent banner would not;
- “Copy as Markdown” (since 1.6.1) — zero requests: the page snapshot is built in an inert document (no browsing context), so lazy images (`data-src`) are not fetched.

Importing a .har file sends no requests. The SERP view (v1.4.0) reads only Google results already visible in your tab — no requests, clicks or further pages.

A request to a **different domain** than the tab requires your consent for that domain in Chrome's native permission prompt. Such requests are sent without cookies.

**External links opened only by click** (in a new tab): PageSpeed Insights, CrUX Vis (v1.4.0, site origin) and Rich Results Test (Google then receives the analysed page URL — your decision on every click), Google documentation for structured data types, crawler documentation of AI bot vendors in the Indexing view (v1.4.1: OpenAI, Anthropic, Google, Perplexity, Apple, Amazon, Meta, Mistral, DuckDuckGo, Common Crawl, Microsoft), official documentation next to recommendations in the developer report and Google’s page on content controls for AI features (v1.6.0: developers.google.com, web.dev, developer.chrome.com, developer.mozilla.org, w3.org, ogp.me — the documentation page only, without the analysed page URL), footer links (Buy me a coffee, author's website, LinkedIn) and the IonScrape mention in Settings.

### 4. Permissions and purpose

| Permission | Purpose |
|---|---|
| `activeTab` | one-time access to the current tab after you click the icon or a context menu item |
| `scripting` | injecting analysis, overlay and element picker scripts into a tab you have access to; during AJAX map observation/recording — page-world (MAIN) scripts that only record requests made by the page itself |
| `storage` | settings, domain list, snapshots (`local`); panel state and recordings (`session`) |
| `downloads` | saving exports to your Downloads folder |
| `sidePanel` | the side panel with results |
| `contextMenus` | the “Ion SEO ▸” right-click menu |
| `optional_host_permissions` (`http://*/*`, `https://*/*`) | **optional**: persistent access to a specific domain, only when you grant it in Chrome's prompt; revoke in Settings or `chrome://extensions` |
| `optional_permissions`: `webRequest` | **optional, off by default**: advanced mode — full redirect chain (observing navigation responses) and, from v1.2.0, request and response headers of **one tab armed by your click for a single reload**, for full HAR and cache headers. Approved domains only, no blocking, no modification, no `extraHeaders` (Cookie / Set-Cookie invisible) and no bodies; sensitive header values redacted when recorded. Turning the mode off removes the permission |
| `optional_permissions`: `cookies` (v1.1.0) | **optional, off by default**: full cookie list of the current page (including HttpOnly), audit, editing and deleting on your command, undo copy in session memory. Approved domains only. Turning off removes the permission |
| `optional_permissions`: `browsingData` (v1.1.0) | **optional, off by default**: clearing the HTTP cache and storage of the current tab's origin only, after confirmation (also the cold-start test). Never history or other sites' data |
| `optional_permissions`: `declarativeNetRequestWithHostAccess` (v1.1.0) | **optional, off by default**: “Disable JS on this tab” — a session rule adding a CSP `script-src 'none'` header to one tab's responses on an approved domain; from v1.4.0 also a rule setting a bot User-Agent for **one** “as a bot” request sent by the extension (removed right after the download). No request blocking, no content access |

The extension has no persistent `host_permissions`, no static content scripts, and no `tabs`, `history`, `debugger` or `webRequestBlocking` permissions; `cookies`, `browsingData` and `declarativeNetRequestWithHostAccess` are optional only.

### 5. Your control

Because no data reaches the author, the author does not process your personal data as a controller under the GDPR; everything stays under your control. Delete it in the extension's Settings (snapshots, domains, rules), by clearing the extension's data, or by uninstalling it. You delete export files yourself.

### 6. Chrome Web Store Limited Use statement

The use of information received by Ion SEO from browser APIs adheres to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/policies), including the **Limited Use** requirements. Ion SEO does not collect or transmit user data; data processed locally is used solely for the extension's single purpose (SEO analysis of the current page), and is never sold, transferred to third parties, used for advertising or creditworthiness, or read by humans.

### 7. Changes

Changes to this policy will be published at the same address together with the extension version they apply to. Any new network connection or permission will be described here before release.

Version 1.7.0 adds an optional icon badge with two values you choose (HTTP status, number of redirects, audit errors, LCP…): computed locally from the panel analysis, kept in `chrome.storage.session` until the tab navigates or closes, never sent anywhere; off by default; HTTP status and redirects of every page come only from the optional advanced mode (`webRequest`, approved domains). No new permissions, outgoing data or external services.

Version 1.6.1 removes two deviations from the “requests only as listed in this policy” rule — “Copy as Markdown” no longer downloads the page’s lazy images, and the “no JS” preview no longer runs `<noscript>` pixels, frames or `preload`; every request made by the extension has a time limit and can be cancelled; HAR redaction covers more secrets (`#access_token=…` fragments, `client_secret`, `X-Authorization`, `Bearer …` in any header); writes to `chrome.storage.session` report a storage-limit error instead of hiding it. No new permissions, data or external services. Version 1.6.0 adds links to official documentation (opened only by click, without the analysed page URL), the “What a bot sees without JS” and “Fetch as GPTBot” buttons in the AI readiness card (the same single requests to the tab’s domain as “as a bot” in SSR vs CSR; GPTBot’s User-Agent via the same optional `declarativeNetRequestWithHostAccess` permission) and a request list next to hreflang “Check return links”; AEO hints, content language and the reciprocity matrix are computed locally from data already fetched. No new permissions, data or external services. Version 1.5.0 adds a “For the client” report with the author name, an optional logo (`chrome.storage.local`), client and comment (`chrome.storage.session`), snapshot comparison (no requests), settings export / import to a JSON file on your click (no domain permissions, snapshots, page data or cookie values) and a “Full audit” that, on click, sends the same requests to the tab’s domain as “Check HTTP and robots.txt” (the request list is shown next to the button); no new permissions or external services. Reports and comparisons never contain cookie values, and URL parameters that look like secrets are masked. Version 1.4.3 adds a remembered layout of the Overview view (which cards are shown and in what order) — card identifiers only in `chrome.storage.local`, no page data; no new permissions or network connections. Version 1.4.2 changes only the look (ion301 logo and brand colours). The logo is a file inside the extension package — nothing is downloaded; no new permissions, data or network connections.
