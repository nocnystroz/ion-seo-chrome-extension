# Audyt UX panelu Ion SEO (v0.6.0) i plan porządków

Data: 2026-12-20 · Zakres: panel boczny (`popup/popup.html`), tryb pełnej karty (⤢), Ustawienia, nakładki na stronie, picker, menu PPM.
Metoda: kopia `dist/ion-seo-v0.6.0.zip` rozpakowana poza projektem, Chromium 1255 (Playwright 1.66, headless, `--load-extension`), kopia manifestu z `host_permissions: ["http://127.0.0.1/*"]` (jak D-26), strony z `tests/fixtures/*` + strona syntetyczna „duże dane” (2750 linków, 450 obrazów, 150 nagłówków, JSON-LD 30 węzłów), strona-wyzwanie WAF (503 + `cf-mitigated`) i strona o opóźnionym re-fetchu (6 s). Panel: 400 × 860 px; pełna karta: 1280 × 900 px.
Dowody: `docs/ux/*.png` (wybór 25 zrzutów), `docs/ux/metrics.json` (pomiary), skrypt `docs/ux/shots.js.txt` (do powtórzenia poza projektem). Pełny komplet 90 zrzutów: scratchpad sesji (nietrwały).

**Ważne — stan S13.** Podczas audytu S13 wprowadzał już poprawki dostępności w drzewie roboczym (nie ma ich w zipie 0.6.0): `:focus-visible`, roving tabindex + strzałki/Home/End w zakładkach, `aria-controls/labelledby`, `role="status"` banera, kontrast `h2/h3`, klas SSR i obramowań pól, `P.makeClickable` (klawiatura na wierszach), `aria-label` z `strings.js`, `prefers-reduced-motion`. Problemy rozwiązane w S13 oznaczam **[S13]** i nie planuję ich ponownie — tylko weryfikację.

---

## (a) Ocena stanu — co działa dobrze

1. **Wartość od razu.** Po otwarciu panelu na domenie z dostępem analiza startuje sama (D-21): pierwszy wynik po **0,5 s** (strona testowa) i **0,63 s** (2750 linków). Nie trzeba niczego klikać.
2. **Przegląd to dobra „strona startowa”**: podsumowanie z klikalnymi wierszami (przejście do zakładek), podgląd SERP, lista problemów pogrupowana błąd/ostrzeżenie/info, eksport. Język problemów jest konkretny i zrozumiały dla marketera („Canonical w `<body>` — Google uwzględnia go tylko w `<head>`”).
3. **Uczciwość co do pewności danych**: każdy re-fetch ma etykietę źródła, „Re-fetch ≠ oryginał”, ostrzeżenia o WAF/A/B (D-47), „brak danych” w audycie nie obniża wyniku i prowadzi do zakładki, która je zbierze. To wyróżnik produktu.
4. **Prywatność widoczna w UI**: bramka przy pierwszym uruchomieniu jest krótka (4 punkty), każda akcja sieciowa ma podpis „tylko po kliknięciu, ta sama domena”, zgody proszone w geście z kontekstem.
5. **Nakładki nie psują strony**: host `pointer-events:none`, zamknięty shadow root, małe etykiety (H2, SSR, JS-DANE…), legenda klas przy SSR. Picker pokazuje tag i wymiary, obsługuje ↑/↓/Enter/Esc.
6. **Spójność z IonScrape**: header z ⤢, stopka z linkami, paleta `#0f6e5c`, karty `ion-card`, tryb pełnej karty (max 900 px) — zgodnie z D-06.
7. **Pełna karta (1280 px)** rozwiązuje czytelność szerokich tabel (zrzut `20-links-1280-fold.png`): tabela linków jest wtedy wzorcowa.
8. **Eksporty wszędzie tam, gdzie są dane** (CSV/JSON/XLSX/MD), z jednolitym paskiem „Eksport:”.

## (b) Lista problemów

Skala: **P0** blokuje zrozumienie/zaufanie do wyniku albo podstawowy przepływ · **P1** poważnie spowalnia pracę · **P2** wyraźna niedogodność · **P3** kosmetyka. Koszt: S ≤ 0,5 dnia, M 1–2 dni, L 3+ dni. Ryzyko regresji: N/Ś/W.

### Architektura informacji i nawigacja

| ID | Waga | Problem | Dowód | Proponowana poprawka | Koszt | Ryzyko |
|---|---|---|---|---|---|---|
| IA-01 | **P0** | **15 zakładek w 4 rzędach (131 px)**. Razem z headerem (48 px) i banerem dostępu (~50 px) zajmuje ~300 px z 860 px — 35% wysokości panelu, zanim pokaże się jakakolwiek treść. Kolejność nie odpowiada zadaniom (Audyt obok Przeglądu, ale HTTP oddzielony od Indeksacji; „Element” samotnie w 4. rzędzie). Rzędy „skaczą” — kliknięcie zakładki w 3. rzędzie nie zmienia układu, ale przy innej szerokości panelu zakładki przeskakują między rzędami, więc pamięć mięśniowa nie działa. | `metrics.json → nav` (rows: 4, navHeight 131); `10-overview-400-fold.png` | Nawigacja dwupoziomowa: 5 grup (stały pasek ikon + etykiet) i podzakładki tylko bieżącej grupy (jeden rząd, przewijany poziomo). Szczegóły w (c). | L | W |
| IA-02 | P1 | **Przegląd i Audyt dublują się** (wynik audytu jest w Przeglądzie, problemy w Przeglądzie ≈ reguły fail/warn Audytu), a raport/migawki są ukryte na dole Audytu. Użytkownik nie wie, gdzie jest „lista rzeczy do poprawy”. | `11-overview-400-full.png` vs `10-audit-400-fold.png` | Jedna zakładka „Przegląd”: wynik + „Do poprawy” (fail/warn z audytu, z przejściem do zakładki) + SERP; pełna lista reguł jako podwidok „Wszystkie reguły”. Raport, migawki → grupa „Raport”. | M | Ś |
| IA-03 | P1 | **HTTP i Indeksacja rozdzielone**, a obie mają ten sam przycisk „Sprawdź HTTP i robots.txt” (oraz trzeci raz w Przeglądzie). Marketer szuka „czy strona się zaindeksuje” w jednym miejscu. | `popup.html` #btn-http-check, #btn-idx-check, #btn-overview-http | Grupa „Indeksacja” z podzakładkami Werdykt · HTTP i przekierowania · robots/sitemap · hreflang · Boty AI. Jeden przycisk akcji w pasku grupy. | M | Ś |
| IA-04 | P1 | **Zakładki-giganty bez spisu treści**: Linki 5 kart / 3005 px, Schema 6 kart / 3086 px, Audyt 4004 px, SSR 9 kart / 5172 px. Do „Statusy linków” czy „Duplikaty” trzeba przewinąć 2–3 ekrany. | `metrics.json → perTab`; `52-ssr-result-400-full.png` | Karty jako akordeony z licznikiem w nagłówku (zwinięte poza pierwszą) + przypięte „skoki” (chipy kotwic) pod podzakładkami. Stan zwinięcia pamiętany per zakładka. | M | N |
| IA-05 | P2 | Brak wyszukiwania funkcji / palety poleceń; 15 zakładek + ~60 przycisków akcji, część tylko w jednym miejscu (np. „Wyłącz CSS”, „Sandbox bez JS”, „Pobierz drugi raz”). | — | Paleta `Ctrl+K` / „/”: lista akcji i sekcji (z `strings.js`), wybór = przełączenie zakładki + przewinięcie + ewentualnie wykonanie akcji bez sieci. | M | N |
| IA-06 | P2 | Ustawienia poza panelem (osobna strona), ale część opcji (profil audytu, warianty raw, hooki) jest dublowana w zakładkach — dwa źródła prawdy. | `71-options-400.png`, `10-audit-400-fold.png` (profil) | Ikona ⚙ w headerze panelu (obok ⤢) otwiera Ustawienia; w zakładkach zostają tylko przełączniki „na tę sesję” z dopiskiem „domyślnie: Ustawienia”. | S | N |

### Pierwszy kontakt, stany puste, akcje główne

| ID | Waga | Problem | Dowód | Proponowana poprawka | Koszt | Ryzyko |
|---|---|---|---|---|---|---|
| ON-01 | **P0** | **Stan bez dostępu jest mylący**: baner „Kliknij ikonę Ion SEO…” jest poprawny, ale pod nim Przegląd pokazuje przycisk „🔄 Analizuj **ponownie**” (nic nie robi bez dostępu) i „Sprawdź HTTP”, a pozostałe 14 zakładek mówi „Wyniki pojawią się po analizie strony (zakładka Przegląd)” — odsyła w pętlę. Brak jednej, jasnej akcji. | `02-no-access-400.png`, `03-no-access-render-400.png` | Stan „brak dostępu” jako jeden ekran-zaślepka w miejscu treści wszystkich zakładek: co się stało, 1 przycisk główny („Zezwól na {domena}” albo instrukcja z ikoną paska), 1 link „Dlaczego?”. Przycisk „Analizuj” ukryty/disabled; etykieta „Analizuj” vs „Analizuj ponownie” zależna od stanu. | S | N |
| ON-02 | P1 | **Puste stany zakładek są generyczne** — ta sama fraza w 11 zakładkach; nie mówią, co zakładka da i co ją uruchomi (np. SSR wymaga kliknięcia, Wydajność mierzy po otwarciu, Mapa AJAX wymaga obserwacji lub przeładowania). | `03-no-access-*.png`, `popup.html` (`needAnalysis` ×11) | Komponent `emptyState(icon, title, 1 zdanie wartości, przycisk główny)` per zakładka, teksty w `strings.js`. | S | N |
| ON-03 | P1 | **Brak stałego „kontekstu strony”**: URL i stan dostępu są tylko w karcie Przeglądu; po przejściu do innej zakładki nie widać, której strony/karty dotyczy wynik (ważne przy panelu podążającym za kartą i przy przypiętej pełnej karcie). Baner dostępu (zielony, „✅ Stały dostęp”) zajmuje 50 px stale, choć niesie mało informacji. | `10-*-400-fold.png` | Kompaktowy pasek kontekstu (sticky, 1 linia, ~32 px): favicon/host + skrócona ścieżka · znacznik dostępu (ikona z tooltipem: stały/tymczasowy/brak) · czas analizy · przycisk „Analizuj” (ikona ↻). Zielony baner tylko przy zmianie stanu (toast 3 s). | M | Ś |
| ON-04 | P1 | **Hierarchia akcji niespójna**: w Przeglądzie akcją główną jest „Analizuj ponownie” (rzadko potrzebna — analiza jest automatyczna), w Audycie są **dwa** przyciski główne („Otwórz raport”, „Zapisz migawkę”), w Linkach dwa („Podświetl”, „Sprawdź statusy”), w Narzędziach główny = „Wyłącz CSS”, w Schema żadnego. Emoji w części przycisków (🔄🖍🖨📸🎯🎨), w części nie. | `metrics.json → perTab.*.primary` | Zasada: max 1 przycisk główny na widok = akcja, która dociąga brakujące dane (Sprawdź HTTP, Analizuj SSR, Analizuj mapę AJAX, Zmierz, Sprawdź statusy). Podświetlenia jako przełączniki (toggle) drugorzędne. Emoji albo konsekwentnie w akcjach, albo wcale (zalecam: bez emoji w przyciskach, ikony SVG w nawigacji). | S | N |
| ON-05 | P2 | Bramka prywatności jest dobra, ale nie mówi, **co zrobić dalej** (po „Rozumiem” panel pokazuje baner „Kliknij ikonę” — drugi krok onboardingu jest niejawny). | `01-privacy-gate-400.png` | Po akceptacji: jednorazowa karta „Jak zacząć” (3 kroki z ikonami: klik w ikonę = analiza; PPM na elemencie; ⤢ szerokie tabele) z „Nie pokazuj więcej”. | S | N |
| ON-06 | P2 | Stan „strona nieobsługiwana” (about:blank, chrome://, sklep CWS) pokazuje tylko baner i pustą kartę Przeglądu z „Adres —”. | `04-unsupported-400.png` | Ten sam komponent zaślepki co ON-01, z wyjaśnieniem (strony przeglądarki/CWS są niedostępne dla rozszerzeń). | S | N |

### Gęstość informacji w wąskim panelu

| ID | Waga | Problem | Dowód | Proponowana poprawka | Koszt | Ryzyko |
|---|---|---|---|---|---|---|
| DN-01 | **P0** | **Tabele 5–8 kolumn w 400 px łamią tekst po 3–4 znaki** („Katego/ria 0”, adres w 8 liniach) — tabela linków, elementów SSR, obrazów nieczytelna; wiersz linku ~120 px wysokości, 100 wierszy = 12 000 px. Podpowiedź „⤢ Szeroka tabela — wygodniej w pełnej karcie” przerzuca problem na użytkownika. | `40-big-links-400-fold.png`, `52-ssr-result-400-full.png` (kolumna „Wartość”), `metrics.json → big_links.height 14564` | Poniżej ~560 px: **widok listy/kart** zamiast tabeli — 2 linie na rekord (linia 1: anchor pogrubiony + odznaki rodzaju/rel; linia 2: adres skrócony z elipsą w środku, `title` = pełny), szczegóły po rozwinięciu. Wspólny renderer w `popup/modules/table.js` (deklaracja kolumn: `primary`, `secondary`, `badges`, `detail`). Tabela zostaje w trybie ⤢. | L | Ś |
| DN-02 | P1 | **Tabela Core Web Vitals: kluczowa kolumna „Szczegóły” jest poza ekranem**, a jej zawartość rozpycha wiersze do ~160 px pustego miejsca (LCP, INP). Wygląda jak błąd renderowania. | `56-perf-result-400-full.png`; `popup/modules/perf.js` render() — 5 kolumn | Metryki jako 5 kafli (wartość + ocena kolorem + próg), atrybucja (element LCP, źródło CLS) w rozwijanym „Dlaczego?”. | S | N |
| DN-03 | P1 | **Długie listy bez wirtualizacji i bez przypiętych filtrów**: drzewo nagłówków na dużej stronie 10 386 px, obrazy 13 909 px, Schema 14 297 px. Filtry i licznik („Pokazano X z Y”) przewijają się poza ekran; przełączenie zakładki na dużej stronie trwa 0,8–1,0 s (render wszystkiego). | `metrics.json → big_*`; `41-big-headings-400-full.png` | Pasek filtrów + licznik `position: sticky` pod nawigacją; lista z renderem przyrostowym (np. 50 + „Pokaż więcej” albo IntersectionObserver), drzewo nagłówków zwijane od H3; render zakładki dopiero przy pierwszym otwarciu (lazy) i cache. | M | Ś |
| DN-04 | P2 | **Chipy-liczniki nie są filtrami**: w Linkach chip „nofollow: 600” obok selecta z tą samą opcją; chipy z wartością 0 zajmują tyle miejsca co niezerowe (2 rzędy szarych „0”). | `10-links-400-fold.png`, `40-big-links-400-fold.png` | Chip = klikalny filtr (aria-pressed), zera zwinięte w „+4 puste”. Select filtra usunąć tam, gdzie chipy go zastępują. | S | N |
| DN-05 | P2 | „Podświetl: [nofollow]” domyślnie wskazuje kategorię, która może mieć 0 elementów — klik „Podświetl” nic nie pokazuje na stronie. | `31-page-overlay-links.png` (0 nofollow → pusta nakładka) | Opcje selecta z licznikami, puste wyłączone; domyślnie pierwsza niepusta problemowa. | S | N |
| DN-06 | P2 | Listy definicji (`ion-dl`) w Podsumowaniu i HTTP: etykiety w kolumnie `max-content` zabierają ~45% szerokości, wartości (adresy) łamią się w 3–4 linie. | `10-overview-400-fold.png`, `13-http-after-check-400.png` | Poniżej 480 px: etykieta nad wartością (stack) albo stała kolumna 38% z elipsą etykiety. | S | N |
| DN-07 | P3 | Strona Ustawień w 400 px ma poziomy overflow (pola „Analiza i kolejki” wychodzą poza ekran, zrzut ma 441 px szerokości). | `71-options-400.png` | `min-width:0` / `grid-template-columns: 1fr minmax(0, 8rem)` w siatce pól. Plik `options/options.css` (S13 go zmienia — po S13). | S | N |

### Interakcje na stronie (picker, nakładki, PPM, klawiatura)

| ID | Waga | Problem | Dowód | Proponowana poprawka | Koszt | Ryzyko |
|---|---|---|---|---|---|---|
| PG-01 | P1 | **Nakładek nie da się wyłączyć ze strony** — tylko tym samym przyciskiem w zakładce, która je włączyła. Kilka grup naraz (nagłówki → linki → SSR) zastępuje się, ale użytkownik nie wie, która jest aktywna, gdy jest w innej zakładce. Esc działa tylko w pickerze. | `30-*`, `53-*`; `content/highlighter.js` bez obsługi klawiatury | (1) Globalny wskaźnik w pasku kontekstu panelu: „Nakładka: Nagłówki ✕”; (2) w legendzie nakładki na stronie przycisk ✕ (jedyny klikalny element obok etykiet, D-19 zachowane); (3) Esc na stronie czyści nakładkę, gdy fokus jest na stronie i picker nieaktywny. | M | Ś |
| PG-02 | P2 | Nakładka nagłówków/linków **nie ma legendy** (jest tylko przy SSR) — kolory H1…H6/nofollow/zewnętrzne trzeba znać. | `30-page-overlay-headings.png` vs `53-page-overlay-ssr.png` | Legenda dla każdej grupy (mechanizm `MAX_LEGEND` już jest). | S | N |
| PG-03 | P2 | Picker: brak paska instrukcji na stronie (↑/↓ rodzic/dziecko, Enter, Esc) — skróty znane tylko z tekstu w panelu. Etykieta „nav 1084×57” może zasłonić element nad celem przy górnej krawędzi. | `32-page-picker.png`, `33-element-picking-400.png` | Mały pasek u dołu viewportu w trakcie pickera: „Kliknij element · ↑ rodzic · ↓ dziecko · Enter wybierz · Esc anuluj”; etykieta pod boksem, gdy brak miejsca nad. | S | N |
| PG-04 | P2 | **Menu PPM: 9 pozycji, część zależna od kontekstu**, nazwy mieszają poziomy („Analizuj stronę” vs „SSR vs CSR dla tego elementu” vs „Skąd pochodzi ten element (AJAX)”). Brak separatorów grup. | `background/contextMenu.js` | Kolejność + separatory: [Analizuj stronę · Wskaż element] — [Ten element: SSR vs CSR · Skąd pochodzi (AJAX)] — [Link: Sprawdź · Śledź przekierowania] / [Obraz: Sprawdź] — [Zaznaczenie: Analizuj · N-gramy]. Nazwy krótsze, bez nawiasów. (Wymaga `type:'separator'` — zmiana testu `contextMenu.test.js`.) | S | Ś |
| PG-05 | P3 | Brak skrótów klawiszowych rozszerzenia (`commands`) — np. otwórz panel / włącz picker. | `manifest.json` | `commands`: `_execute_action` (otwórz panel) + „Wskaż element” (sugerowane `Alt+Shift+S`/`Alt+Shift+E`, zmienialne w chrome://extensions/shortcuts). Uwaga: `commands` nie dodaje ostrzeżeń o uprawnieniach. | S | N |
| PG-06 | — | Zakładki z klawiatury (roving tabindex, strzałki, Home/End), widoczny fokus, klawiatura na wierszach. | v0.6.0: fokus domyślny `auto 1px`, strzałki nie działały (`metrics.json → arrowNav`) | **[S13] w toku** — zweryfikować po S13 w nowej nawigacji (UX-2). | — | — |

### Komunikaty błędów, ostrzeżeń i pewności

| ID | Waga | Problem | Dowód | Proponowana poprawka | Koszt | Ryzyko |
|---|---|---|---|---|---|---|
| MS-01 | **P0** | **Wynik oparty na stronie-wyzwaniu WAF jest pokazany jak normalny**: ostrzeżenia (2 czerwone komunikaty) są w karcie „Źródło”, ale status mówi „Gotowe: 19 elementów”, a karta „Co widzi bot bez JS” krzyczy „Ryzyko dla crawlerów bez JS: **wysokie**”, tabela klasyfikuje treść jako CSR. Marketer zrobi zrzut tej czerwonej karty i wyśle klientowi — fałszywy alarm. | `54-ssr-error-challenge-400.png` | Gdy pewność całości = „niska” z powodu wyzwania/5xx (D-47 „Błąd”): stan **„Wynik niewiarygodny”** — zamiast wniosków jedna karta błędu (co się stało, co zrobić: wariant „jak bot”/drugie pobranie/otwórz w ⤢), dane surowe zwinięte pod „Pokaż mimo to”, eksport z nagłówkiem ostrzeżenia. Ta sama zasada w GEO „% treści bez JS” i w Audycie (reguły SSR → „brak danych”). | M | Ś |
| MS-02 | P1 | **Pewność nie ma jednolitego wizualnego języka**: SSR ma „pewność: niska/średnia/wysoka” w tekście, mapa AJAX ramki `ion-conf-*` (kolor obramowania), Przegląd „(częściowo)”, CWV „ta sesja”. Słowa „re-fetch”, „hydratacja”, „SSRa” w chipach (np. „SSRa = SSR zmieniony”) wymagają legendy. | `52-ssr-result-400-full.png`, `13-http-after-check-400.png` | Jeden komponent `confidenceBadge(level, reason)` (ikona + słowo + tooltip „dlaczego”) i słownik terminów (tooltip/„?” przy terminach: re-fetch → „ponowne pobranie”, SSR/CSR, hydratacja). Skróty w chipach zastąpić pełnymi etykietami z kolorem klasy. | M | N |
| MS-03 | P1 | **Brak wskaźnika ładowania i blokady akcji**: podczas SSR (6 s) jedynym sygnałem jest szary tekst „Analiza SSR vs CSR…”, przycisk główny pozostaje aktywny (`disabled=false`) — możliwe wielokrotne kliknięcie = wielokrotne żądania. To samo dla HTTP, statusów linków, mapy AJAX, sitemap. | `50-ssr-loading-400.png`, `metrics.json → ssrBtnDisabledWhileLoading: false` | Wspólny helper `P.busy(button, statusEl, promise)`: przycisk disabled + `aria-busy`, spinner w przycisku, czas trwania po 2 s („pobieram… 3 s”), przycisk „Anuluj” dla operacji > 5 s (AbortController jest w fetcherze). Kolejki (statusy, lista URL) mają już postęp — ujednolicić wygląd paska. | M | Ś |
| MS-04 | P2 | Ostrzeżenia trybu podstawowego są powtarzane długimi akapitami w wielu kartach (HTTP: 3 akapity o re-fetchu/ADV na jednym ekranie). | `13-http-after-check-400.png` | Jedno zdanie + „Więcej” (details); stałe objaśnienia przenieść do słownika (MS-02). | S | N |
| MS-05 | P3 | Liczba problemów nie jest widoczna poza Przeglądem/Audytem — w nawigacji brak odznak (np. Linki ⚠3). | — | Odznaki błędów/ostrzeżeń na grupach i podzakładkach nawigacji (z `analysis.findings`). | S | N |

### Język, mikrocopy, ikonografia, dostępność, tryb ciemny

| ID | Waga | Problem | Dowód | Proponowana poprawka | Koszt | Ryzyko |
|---|---|---|---|---|---|---|
| CP-01 | P2 | Mieszanie PL/EN i żargonu w UI PL: „Schema”, „SSR vs CSR”, „Mapa AJAX”, „re-fetch”, „hooki”, „Set-Cookie”, „whitelist”, „ADV”, stopka „Built by”. Część uzasadniona (termin branżowy), część nie. | zrzuty Ustawień, HTTP, stopka | Słownik terminów (zostają: SSR/CSR, canonical, noindex, hreflang, schema.org, CWV; tłumaczymy: re-fetch → ponowne pobranie, whitelist → zatwierdzone domeny, hooki → przechwytywanie żądań, ADV → „zaawansowany”). Stopka zostaje 1:1 (D-06). | S | N |
| CP-02 | P2 | Ikonografia: emoji jako ikony (📊🔎🔗⚡🖍🎯) renderują się różnie w systemach, część kart ma emoji w tytule, część nie; brak ikon w nawigacji. | zrzuty kart | Jeden zestaw ikon SVG inline (≈15 ikon, `currentColor`, `aria-hidden`) w nawigacji i tytułach kart; emoji tylko w komunikatach stanu (już mają tekst dla czytnika — [S13] `statusIcon`). | M | N |
| A11-01 | P2 | Cele dotykowe < 24 px: 2–13 na zakładkę (chipy eksportu, „Kopiuj”, selecty 22 px, `ion-btn-small`). | `metrics.json → perTab.*.smallTargets` (Schema 13, Treść 10, Linki 9) | Min. wysokość 28 px dla przycisków/selectów (WCAG 2.5.8 ≥ 24 px), chipy eksportu 26 px. | S | N |
| A11-02 | P2 | **Brak trybu ciemnego**: panel ignoruje `prefers-color-scheme: dark` — przy ciemnym motywie Chrome jasny panel obok ciemnego UI przeglądarki. Chrome nie wymusza ciemnego trybu na stronach rozszerzeń, więc to wybór, nie błąd. | `60-dark-overview-400.png` | Zmienne CSS są już w `:root` — dodać `@media (prefers-color-scheme: dark)` z paletą (tło #111816, karta #18211f, tekst #e3ece9, primary #3fb59a) + przełącznik w Ustawieniach (auto/jasny/ciemny). Podgląd SERP i karta social zostają jasne (symulują Google/FB). | M | Ś |
| A11-03 | — | Fokus, kontrast, aria zakładek, etykiety selectów, reduced motion | v0.6.0: `aria-label="filter"` po angielsku w UI PL itp. | **[S13]** — weryfikacja w UX-2 (axe/ręcznie). | — | — |

### Wydajność odczuwalna

| ID | Waga | Problem | Dowód | Proponowana poprawka | Koszt | Ryzyko |
|---|---|---|---|---|---|---|
| PF-01 | P2 | Przełączenie zakładki na dużej stronie 0,5–1,0 s (render całych tabel/drzew przy każdym `onShow`). | `metrics.json → big_*.switchMs` | Lazy render + cache per analiza (DN-03); renderowanie list w porcjach `requestIdleCallback`. | M | Ś |
| PF-02 | P3 | Wyniki pobrań (SSR, mapa AJAX) pojawiają się naraz po zakończeniu; przy wolnych stronach 5–10 s „pustki”. | `50-ssr-loading-400.png` | Etapy w statusie (pobieranie → parsowanie → klasyfikacja → gotowe) z czasem; najpierw karta „Źródło” (już znana po fetchu), potem reszta. | S | N |

### Spójność z IonScrape i „narzędzie pracy marketera”

| ID | Waga | Problem | Dowód | Proponowana poprawka | Koszt | Ryzyko |
|---|---|---|---|---|---|---|
| IS-01 | P2 | Header IonScrape (tytuł + ⤢) jest zachowany, ale w Ion SEO header nie niesie kontekstu (strona, stan) i nie ma ⚙. Stopka zajmuje ~60 px na każdym ekranie (w IonScrape popup jest krótki, tu panel jest długi). | zrzuty `*-fold` | Header: „Ion SEO” + ⚙ + ⤢ (bez zmian stylu). Stopka bez zmian treści (D-06), ale tylko na końcu przewijanej treści (już tak jest) — OK; nic nie zmieniamy poza ⚙. | S | N |
| IS-02 | P2 | Marketer pracuje w pętli „sprawdź → zanotuj → wyślij klientowi/devowi”. Brakuje „koszyka” uwag: kopiowanie pojedynczego problemu z kontekstem (URL, element, selektor) do schowka jako zadanie. | — | Akcja „Kopiuj jako zadanie” na każdym problemie (MD: problem, URL, selektor, rekomendacja). Bez nowych uprawnień. | S | N |

## (c) Proponowana architektura nawigacji panelu

Zasada: **5 grup zadaniowych** zamiast 15 równorzędnych zakładek; grupa = pytanie marketera. Identyfikatory widoków (`view-*`) i przycisków (`tab-*`) zostają, żeby nie łamać testów, PPM (`P.handleMenuAction → switchView`) ani linków z Przeglądu.

| Grupa (ikona) | Pytanie | Podzakładki (dotychczasowe widoki) |
|---|---|---|
| **Przegląd** (◎) | „Co jest nie tak z tą stroną?” | Podsumowanie (overview + „Do poprawy” z audytu) · Wszystkie reguły (audit) |
| **Treść** (¶) | „Co jest na stronie?” | Nagłówki · Treść · Linki · Obrazy · Schema i social |
| **Indeksacja** (⌕) | „Czy Google ją zobaczy i zindeksuje?” | Werdykt i dyrektywy (indexing) · HTTP i przekierowania (http) · Renderowanie JS (render) |
| **Technika** (⚙︎/⚡) | „Skąd się bierze treść i jak szybko?” | Wydajność (perf) · Mapa AJAX (network) · Narzędzia (tools) |
| **Pracownia** (✦) | „Konkretny element / wiele adresów / raport” | Element (picker) · Lista URL (batch) · Raport i migawki (z audit) |

Uzasadnienie przesunięć: SSR vs CSR trafia do Indeksacji, bo dla marketera to pytanie „czy bot widzi treść” (D-51 już wiąże go z GEO); Mapa AJAX to narzędzie diagnostyczne dla zaawansowanych → Technika; raport/migawki to wynik pracy → Pracownia.

Wireframe — panel 400 px:

```
┌──────────────────────────────────────────┐
│ Ion SEO                         [⚙] [⤢] │  header IonScrape (48 px)
├──────────────────────────────────────────┤
│ 🌐 sklep.pl/buty/asfalt  ● stały   [↻]   │  pasek kontekstu, sticky (32 px)
│ ✕ Nakładka: Nagłówki                     │  tylko gdy aktywna (PG-01)
├──────────────────────────────────────────┤
│ [◎ Przegląd⁹][¶ Treść³][⌕ Indeks.¹][⚡][✦]│  grupy: 5 × ~76 px, odznaki błędów
│ Nagłówki · Treść · Linki³ · Obrazy · Sch›│  podzakładki: 1 rząd, przewijany ←→
├──────────────────────────────────────────┤  (razem nawigacja ≈ 72 px zamiast 131)
│ [wszystkie 2750][wewn. 2000][zewn. 750] ⌄│  filtry/chipy sticky (DN-03/DN-04)
│ [🔍 szukaj w anchorze lub adresie      ] │
│ Pokazano 50 z 2750                       │
├──────────────────────────────────────────┤
│ ▸ Kategoria 0                    nav     │  lista 2-liniowa (DN-01)
│   /kategoria/0                     wewn. │
│ ▸ kliknij tutaj      ⚠ ogólnikowy  main  │
│   zewn.example.com/x/1/…?utm…  nofollow  │
│ … [Pokaż kolejne 50]                     │
├──────────────────────────────────────────┤
│ ▾ Statusy linków (sprawdź)            0  │  akordeony z licznikami (IA-04)
│ ▸ Zduplikowane targety                1  │
│ ▸ Top anchory                            │
└──────────────────────────────────────────┘
  Ctrl+K / „/” → paleta: „robots”, „wyłącz css”, „lcp”, „sandbox”… (IA-05)
```

Wireframe — stan bez dostępu (ON-01), wspólny dla wszystkich grup:

```
│ 🌐 sklep.pl                 ○ brak dostępu│
├──────────────────────────────────────────┤
│        🔒  Ion SEO nie widzi tej karty    │
│  Analiza działa po Twoim kliknięciu —    │
│  wtyczka nie czyta stron sama.           │
│  [ Zezwól na sklep.pl ]   (przycisk gł.) │
│  albo kliknij ikonę Ion SEO na pasku     │
│  Dlaczego? ›                              │
```

Pełna karta (⤢, ≥ 650 px): grupy jako pionowy pasek po lewej (180 px), podzakładki jako zakładki nad treścią, tabele zamiast list (DN-01 tylko < 560 px).

Zachowania:
- Ostatnio otwarta podzakładka w grupie pamiętana (storage.session per okno). Kliknięcie wiersza w Przeglądzie → grupa + podzakładka + przewinięcie (istniejące `switchView` + nowe `P.navigate(view, anchor)`).
- Odznaki: liczba błędów (czerwona) lub ostrzeżeń (pomarańczowa) z `analysis.findings` przypisanych do widoku; „—” = brak danych.
- Klawiatura: grupy i podzakładki = dwa osobne `tablist` (wzorzec ARIA z S13), `Alt+1…5` grupy, `Ctrl+K` paleta, `Esc` zamyka paletę / czyści nakładkę.

## (d) Plan wdrożenia w paczkach

**Warunek startu: zakończony i scalony S13 (v1.0.0).** S13 dotyka obecnie: `popup/popup.html`, `popup/popup.css`, `popup/popup.js`, `popup/modules/{core,table,overview,headings,audit,richResults}.js`, `shared/layout.css`, `shared/strings.js`, `options/*`, `manifest.json`, `_locales/*`, `background/*`, `scripts/verify-chromium.js`, `tests/{popup,http,richResults,export,manifest,audit,ajax}.test.js`. **Wszystkie paczki UX poniżej dotykają tych samych plików** — dlatego żadna nie startuje przed S13. Po S13: każda paczka = osobna gałąź od v1.0.0, `npm test` + `scripts/verify-chromium.js` zielone, zrzuty z `docs/ux/shots.js.txt` przed/po.

Kolejność wynika z ważności i zależności (szybkie P0 najpierw, potem fundament nawigacji, na nim reszta).

| Paczka | Zawartość (ID) | Pliki | Kryteria akceptacji | Wpływ na testy | Koszt |
|---|---|---|---|---|---|
| **UX-1 Zaufanie do wyników** | MS-01, MS-03, ON-01, ON-06, ON-04 (etykieta Analizuj/ponownie) | `popup/modules/{render,core,http,indexing,network,linkStatus,batch}.js`, `popup/popup.js` (renderAccess), `shared/strings.js`, `popup/popup.css` | (1) Na stronie-wyzwaniu karta „Wynik niewiarygodny”, brak czerwonego „Ryzyko wysokie”, reguły SSR w Audycie = „brak danych”; (2) każdy przycisk pobierający jest disabled + spinner w trakcie, drugi klik nie wysyła żądania; (3) bez dostępu: jedna zaślepka z jednym przyciskiem, zero „Analizuj ponownie”. | jsdom: nowe przypadki w `popupSsr.test.js` (challenge → stan niewiarygodny), `popup.test.js` (zaślepka, busy); Chromium: scenariusz `/ssr/challenge` już jest — zmienić asercje tekstu. | M |
| **UX-2 Nawigacja grupowa** | IA-01, IA-03 (scalenie przycisku), ON-03, IS-01 (⚙), MS-05, PG-06/A11-03 weryfikacja | `popup/popup.html` (nav), `popup/popup.js` (bindTabs → dwa tablisty), `popup/modules/core.js` (`switchView`, `P.navigate`, pamięć podzakładki), `shared/layout.js` (⚙), `popup/popup.css`, `shared/strings.js` | Nawigacja ≤ 80 px w 400 px; wszystkie stare `#tab-*`/`#view-*` działają (PPM, linki z Przeglądu); 1 rząd podzakładek; strzałki/Home/End w obu listach; odznaki zgodne z findings; pasek kontekstu pokazuje host i stan. | **Największy wpływ**: `popup.test.js`, `popupSsr.test.js`, `popupNetwork.test.js`, `contextMenu.test.js` (przełączenie widoku), `verify-chromium.js` (kliknięcia `#tab-*` — zachować id, ewentualnie kliknięcie wymaga najpierw grupy: dodać helper `openView(id)`). | L |
| **UX-3 Listy zamiast tabel w panelu** | DN-01, DN-02, DN-03, DN-06, PF-01 | `popup/modules/table.js` (renderer list/tabela, porcjowanie), `popup/modules/{links,images,render,network,perf,headings,schema}.js`, `popup/popup.css` | W 400 px brak tabel > 3 kolumn; wiersz linku ≤ 2 linie; filtry i licznik sticky; przełączenie zakładki na stronie 2750 linków < 300 ms; CWV jako kafle; w ⤢ tabele jak dziś. | jsdom: testy tabel czytają `#links-table tr` — dodać tryb wymuszony (`data-layout="table"`) w testach albo zmienić selektory; Chromium: dodać pomiar czasu przełączenia (≤ 300 ms) i wysokości. | L |
| **UX-4 Porządek treści zakładek** | IA-02, IA-04, ON-02, DN-04, DN-05, MS-04 | `popup/popup.html` (akordeony, empty states), `popup/modules/{overview,audit,links,images,core}.js`, `shared/strings.js` | Przegląd zawiera „Do poprawy”; Audyt bez raportu/migawek (przeniesione do Pracowni); każda zakładka ma własny pusty stan z 1 akcją; chipy filtrują; puste opcje podświetleń wyłączone. | jsdom: `audit.test.js`, `popup.test.js` (położenie przycisków raportu/migawek — id bez zmian), `export.test.js` bez zmian. | M |
| **UX-5 Nakładki i picker** | PG-01, PG-02, PG-03, PG-04, PG-05 | `content/highlighter.js`, `content/overlay.js`, `popup/modules/core.js`, `background/contextMenu.js`, `manifest.json` (`commands`), `shared/strings.js`, `_locales/*` (nazwy komend) | Nakładkę da się zamknąć: ✕ w legendzie, Esc na stronie, ✕ w panelu; legenda dla każdej grupy; pasek instrukcji pickera; PPM z separatorami; skróty widoczne w chrome://extensions/shortcuts. | jsdom: `content.test.js` (Esc, ✕ → `CLEAR_HIGHLIGHT`), `contextMenu.test.js` (separatory, liczba pozycji), `manifest.test.js` (`commands`, brak nowych uprawnień); Chromium: nakładka + Esc. | M |
| **UX-6 Język pewności i słownik** | MS-02, CP-01, PF-02 | `popup/modules/{core,render,network,overview,http}.js`, `shared/strings.js`, `popup/popup.css` | Jeden komponent pewności w SSR/AJAX/Przeglądzie/CWV; tooltip „?” przy 10 terminach; zero „re-fetch/hooki/whitelist” w UI PL; etapy w statusie SSR. | `strings.test.js` (parzystość kluczy PL/EN), asercje tekstu w `popupSsr`/`popupNetwork` i `verify-chromium.js` (szukają dosłownych zdań — aktualizacja). | M |
| **UX-7 Wygląd: ikony, cele, tryb ciemny** | CP-02, A11-01, A11-02, DN-07 | `shared/layout.css`, `popup/popup.css`, `options/options.css`, `popup/popup.html`, nowe `shared/icons.js` | Cele ≥ 24 px (pomiar jak w `metrics.json` = 0 małych celów); `prefers-color-scheme: dark` z kontrastem ≥ 4,5:1 (sprawdzić skryptem); Ustawienia bez overflow w 400 px. | Testy jsdom praktycznie bez wpływu; Chromium: zrzuty jasny/ciemny + pomiar celów. | M |
| **UX-8 Paleta poleceń i „Kopiuj jako zadanie”** | IA-05, IS-02, ON-05, IA-06 | nowy `popup/modules/palette.js`, `popup/popup.html`, `popup/modules/core.js`, `shared/strings.js`, `options/*` | `Ctrl+K` / „/” otwiera paletę, wyszukiwanie po PL/EN, Enter przechodzi do sekcji/wykonuje akcję lokalną (akcje sieciowe tylko przechodzą do przycisku — gest zostaje po stronie użytkownika); „Kopiuj jako zadanie” na problemach; karta „Jak zacząć” raz po bramce. | jsdom: nowy `palette.test.js`; Chromium: skrót + nawigacja. | M |

Ryzyka planu:
- **UX-2 i UX-3 to jedyne paczki o wysokim ryzyku** (zmiana DOM, na którym opierają się testy i `verify-chromium.js`). Mitigacja: zachowanie wszystkich `id`, helper `openView()` w testach, wdrożenie za flagą `settings.ui = 'grouped'` przez jedną wersję (domyślnie włączone, wyłączalne w Ustawieniach), usunięcie flagi w następnej.
- Każdy nowy napis → `strings.js` PL+EN (parzystość pilnuje `strings.test.js`); nazwy komend PPM/skrótów → `_locales`.
- Żadna paczka nie dodaje uprawnień ani żądań sieciowych (`commands` nie wymaga uprawnień); paleta nie może wywołać żądania bez gestu na przycisku docelowym (zgodność z D-32/D-44/D-60).

## Otwarte decyzje (rozstrzygnięte zachowawczo, do potwierdzenia przez właściciela)

| # | Pytanie | Rozstrzygnięcie zachowawcze |
|---|---|---|
| U1 | Grupowanie 5 grup vs przewijany jeden rząd 15 zakładek | **5 grup + podzakładki** (jeden rząd przewijany ukrywa 2/3 funkcji poza ekranem). Za flagą przez jedną wersję. |
| U2 | Gdzie SSR vs CSR | W **Indeksacji** (pytanie „czy bot widzi treść”); Mapa AJAX w Technice. |
| U3 | Scalenie Przeglądu z Audytem | **Tak**, ale lista reguł zostaje jako podzakładka (nic nie znika). |
| U4 | Tryb ciemny | **Auto wg systemu + przełącznik**; SERP/social zawsze jasne. |
| U5 | Emoji w przyciskach | **Usunąć z przycisków**, ikony SVG w nawigacji; emoji zostają w komunikatach stanu (z tekstem dla czytnika). |
| U6 | Skróty klawiszowe (`commands`) | **Dodać 2** z sugerowanymi klawiszami, zmienialne przez użytkownika; bez nowych uprawnień. |
| U7 | Stopka IonScrape w panelu | **Bez zmian** (D-06). |
| U8 | Esc na stronie czyści nakładkę | **Tak, tylko gdy picker nieaktywny** i tylko gdy Ion SEO ma aktywną nakładkę (nie przechwytujemy Esc stronie w innych przypadkach). |
| U9 | Wynik SSR przy wyzwaniu WAF | **Ukryć wnioski domyślnie**, dane surowe pod „Pokaż mimo to”; eksport z ostrzeżeniem. |

## Załącznik: pomiary (Chromium, v0.6.0)

- Pierwszy wynik po otwarciu panelu: 502 ms (fixture `problems`), 630 ms (2750 linków).
- Nawigacja: 15 zakładek, 4 rzędy, 131 px; header 48 px; baner dostępu ~50 px.
- Wysokość treści (400 px): Przegląd 2684, Audyt 4004, Linki 3005, Schema 3086, SSR (po analizie) 5172; duża strona: Nagłówki 10 386, Obrazy 13 909, Linki 14 564, Schema 14 297.
- Przełączenie zakładki (duża strona): 507–1011 ms.
- Cele < 24 px: Schema 13, Treść 10, Linki 9, Wydajność 8, Audyt 5.
- SSR w trakcie pobierania: przycisk główny aktywny (`disabled=false`), jedyny sygnał — tekst statusu.
- v0.6.0: fokus domyślny przeglądarki, strzałki w zakładkach nieaktywne (oba poprawiane w S13).

---

## Aktualizacja: nawigacja jako „mega menu" / launcher (decyzja użytkownika, 2026-12-20)

Użytkownik zaproponował mega menu zamiast rzędu zakładek. Wersja do wdrożenia w UX-2 (zastępuje wariant „5 grup + jeden rząd podzakładek"; identyfikatory widoków bez zmian):

- **Pasek stały u góry panelu (jedna linia, ~40 px):** przycisk `☰ Narzędzia` (otwiera mega menu) · nazwa bieżącego widoku (breadcrumb: grupa › widok) · ikony: odśwież, Ctrl+K, ustawienia. Zastępuje 4 rzędy zakładek (zysk ~90 px wysokości).
- **Mega menu = nakładka na cały panel (nie dropdown po hover — w panelu 400 px i na dotyku hover nie działa, a rozwijana lista zasłaniałaby treść):** siatka kafli pogrupowana w sekcje (Przegląd · Treść · Indeksacja i HTTP · Technika i wydajność · Pracownia), każdy kafel = ikona + nazwa + 1 linia opisu + licznik/znacznik stanu (np. liczba problemów, „nowe"). Na górze pole wyszukiwania (filtruje kafle, strzałki + Enter, to samo co paleta poleceń Ctrl+K), pod nim wiersz „Ostatnie" (3 ostatnie widoki) i „Przypięte" (do 4, przypinanie gwiazdką, zapis w storage.local).
- **W pełnej karcie (≥650 px):** to samo menu jako stały lewy pasek boczny z grupami (zwijane), bez nakładki — więcej miejsca na tabele.
- **Zachowanie:** Esc zamyka; wybór kafla zamyka menu i otwiera widok; fokus uwięziony w menu, `aria-expanded`, `role=dialog`; pamięta ostatni widok per karta; stan „brak dostępu" omija menu (jeden ekran z „Zezwól").
- **Za przełącznikiem w Ustawieniach na jedną wersję** (stare zakładki jako fallback), ze względu na testy.

---

## Aktualizacja: włączanie/wyłączanie grup funkcji w Ustawieniach (decyzja użytkownika, 2026-12-20) — paczka UX-2b

- **Ustawienia → „Moduły":** lista grup z przełącznikami (Przegląd · Treść · Indeksacja i HTTP · SSR vs CSR · Mapa AJAX · Wydajność i zasoby · Audyt i raporty · Dane strukturalne · Narzędzia deweloperskie · później: Ciasteczka/Cache/HAR). Każda grupa z jednym zdaniem opisu i listą uprawnień/zachowań, których dotyczy (np. „Mapa AJAX: hooki sieci w stronie, nagrania w pamięci").
- **Wyłączona grupa:** znika z mega menu, palety Ctrl+K i pozycji PPM („Ion SEO ▸"), jej content scripty nie są wstrzykiwane, nakładki i hooki nie startują, opcjonalne uprawnienia (`webRequest`, później `cookies`/`browsingData`) są zwracane (`permissions.remove`); dane tej grupy w storage zostają do ręcznego wyczyszczenia (przycisk „Wyczyść dane modułu").
- **Presety:** „Wszystko" · „Tylko SEO on-page" · „Techniczne SEO" · „Minimalny (tylko Przegląd)"; własny zestaw zapamiętany w storage.local; Przegląd i Ustawienia nie do wyłączenia.
- **Wdrożenie:** jedno źródło prawdy `IonSEO.modules` (id, grupa, widoki, pozycje PPM, wymagane uprawnienia) czytane przez nawigację, background (rejestracja menu PPM `removeAll→create` po zmianie ustawienia) i wstrzykiwanie; testy: wyłączony moduł nie rejestruje menu, nie wstrzykuje skryptów, nie pokazuje widoków; `manifest.test.js` bez zmian (uprawnienia nadal opcjonalne).

---

## Status wdrożenia — v1.0.1 (2026-12-20)

Pomiary: `scripts/verify-chromium.js` (przebieg UX, `ONLY=ux UX_OUT=docs/ux UX_TAG=before|after`), Chromium 1255, panel 400 × 860 px, te same sceny co w audycie (strona `problemy`, duża strona, wyzwanie WAF). Zrzuty: `docs/ux/before-*.png` (v1.0.0) i `docs/ux/after-*.png` (v1.0.1), dane `docs/ux/{before,after}-metrics.json`.

| Pomiar (400 px) | v1.0.0 | v1.0.1 |
|---|---|---|
| Nawigacja (zakładki / pasek + podzakładki) | 131 px, 4 rzędy | **70 px**, 1 pasek + 1 rząd |
| Początek treści widoku od góry panelu | 256 px | **179 px** |
| Przewinięcia (ekrany poniżej pierwszego): Przegląd · Audyt · Linki · Schema | 3 · 4 · 3 · 3 | 3 · 3 · 2 · 3 (Przegląd ma nową kartę „Do poprawy”, Schema — karty encji) |
| Duża strona: Nagłówki (wysokość / przewinięcia) | 7561 px / 8 | **2840 px / 3** (drzewo zwinięte od H2) |
| Duża strona: Linki (przełączenie) | 120 ms | 145 ms (lista dwuliniowa; wysokość nadal ~38 tys. px przez karty duplikatów — IA-04 niezrobione) |
| Cele < 24 px w widoku: Przegląd · Audyt · Linki · Schema | 2 · 5 · 9 · 17 | 0 · 0 · 1 · 0 |
| Menu narzędzi 280–480 × 500/700/900, jasny i ciemny | — | 30/30 bez poziomego przewijania, ✕ i szukaj widoczne, 16/16 kafli osiągalnych (D-104) |

| Paczka | Status | Uwagi |
|---|---|---|
| UX-1 Zaufanie do wyników | ✅ | MS-01 „Wynik niewiarygodny” (Przegląd, audyt, GEO, eksport); MS-03 `P.busy` na 17 przyciskach; ON-01/ON-06 zaślepka z jednym „Zezwól” i „Dlaczego?”; ON-04 „Analizuj” / „Analizuj ponownie”, nieaktywny bez dostępu |
| UX-2 Nawigacja | ✅ | Mega menu + paleta Ctrl+K / „/”, Ostatnie/Przypięte, podzakładki grupy, Alt+1…5, lewy pasek w pełnej karcie, odznaki (MS-05), ⚙ (IS-01), fallback „Zakładki” (D-101); ON-03 pasek kontekstu = kompaktowy baner (bez czasu analizy i ikony favicon) |
| UX-2b Moduły | ✅ | `shared/modules.js`, presety, oddawanie `webRequest`, filtrowanie PPM, „Wyczyść dane modułu” (D-102) |
| UX-3 Listy zamiast tabel | ✅ / 🚧 | DN-01 (role kolumn, < 560 px dwie linie + szczegóły po kliknięciu), DN-02 kafle CWV, DN-03 filtry sticky + drzewo nagłówków zwinięte, DN-06; **PF-01 lazy render — ✅ v1.2.0** (bieżący widok od razu, ukryte w czasie bezczynności, D-124) |
| UX-4 Porządek treści | ✅ / 🚧 | IA-02 „Do poprawy” + widok Raport, IA-03 Indeksacja/HTTP/SSR jako jedna grupa (przyciski sprawdzania nadal w obu widokach), ON-02, DN-04, DN-05, MS-04 przez słownik; **IA-04 — ✅ v1.2.0** (zwijane karty z pamięcią per widok + pasek „Przejdź do sekcji”, domyślnie rozwinięte, D-123) |
| UX-5 Nakładki i picker | ✅ | PG-01…PG-05 (D-105) |
| UX-6 Pewność i słownik | ✅ / 🚧 | `P.confidenceBadge` w SSR i karcie elementu, słownik 12 terminów („?”); mapa AJAX nadal tekstem; PF-02 etapy statusu — ✅ v1.2.0 dla SSR vs CSR (D-125; mapa AJAX bez zmian) |
| UX-7 Wygląd | ✅ / 🚧 | A11-01 cele ≥ 24 px, A11-02 tryb ciemny (auto/jasny/ciemny), DN-07; CP-02 ikony SVG w nawigacji — **emoji w przyciskach zostały** |
| UX-8 Paleta i „Kopiuj jako zadanie” | ✅ | IA-05, IS-02 (w „Do poprawy”), ON-05, IA-06 |
| Zgłoszenie „menu pokrzaczone” | ✅ | Przyczyna i poprawka: D-104; zrzuty `docs/ux/fix-before-80-*.png` → `after-80-*.png` |

---

## Aktualizacja v1.1.0 (2026-12-20)

- Nowe kafle i moduły (`IonSEO.Modules`): **Zasoby** i **Cache** w grupie „Technika i wydajność”, **Ciasteczka** w „Pracowni”; przełączniki w Ustawieniach → Moduły (Cache i Ciasteczka oddają przy wyłączeniu `browsingData` / `cookies`, Narzędzia — `declarativeNetRequestWithHostAccess` po zdjęciu reguł „bez JS”). Preset „Techniczne SEO” obejmuje wszystkie trzy.
- Wzorce z audytu zastosowane w nowych widokach: puste stany z jedną akcją (ON-02), blokada przycisków w trakcie (MS-03), potwierdzenia operacji destrukcyjnych w treści panelu (`P.confirmBox`, D-111), odznaki problemów w nawigacji (MS-05), wskaźnik „JS wyłączony” jako pasek nad treścią (jak pasek nakładki PG-01).
- Tryb „Zakładki” zostaje do v1.2 (D-120); nowe widoki mają też dawne zakładki `#tab-resources`, `#tab-cache`, `#tab-cookies`.
