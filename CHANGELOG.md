# Changelog — Ion SEO

Zmiany ważne dla użytkownika. Szczegóły techniczne: [ROADMAP.md](ROADMAP.md) i [docs/DECYZJE.md](docs/DECYZJE.md).
User-facing changes. Technical details: [ROADMAP.md](ROADMAP.md) and [docs/DECYZJE.md](docs/DECYZJE.md) (Polish).

## 1.12.0

**PL**
- Nowe języki interfejsu: niemiecki, francuski, hiszpański, portugalski (Brazylia) i włoski.
- Domyślny język wynika z języka Chrome; gdy nie ma tłumaczenia — angielski (wcześniej polski). Wybór języka przeniesiony z Ustawień do stopki (w panelu i w Ustawieniach).

**EN**
- New interface languages: German, French, Spanish, Portuguese (Brazil) and Italian.
- The default language follows Chrome's language, falling back to English (it used to be Polish). The language picker moved from Settings to the footer (panel and Settings).

## 1.11.1

**PL**
- Menu pod ikoną: przełączniki („Pokaż na stronie”, wyłączenie JavaScriptu, blokada trackerów) mają ptaszek, gdy są włączone na aktywnej karcie.
- Przy akcjach usuwających dane pozycja zmienia się na „⚠ Kliknij ponownie”, dopóki czeka na potwierdzenie.

**EN**
- Icon menu: toggles (“Show on page”, disabling JavaScript, tracker blocking) are ticked while on for the active tab.
- Actions that delete data show “⚠ Click again” while waiting for confirmation.

## 1.11.0

**PL**
- Prośba o ocenę w Chrome Web Store: po 7 dniach i 5 dniach użycia, po pobraniu pliku lub skopiowaniu. Po zamknięciu wraca po 30 dniach; po kliknięciu „Oceń” znika. Licznik tylko lokalnie. Link „Oceń” także w stopce.

**EN**
- A request to rate in the Chrome Web Store: after 7 days and 5 days of use, following a download or copy. Returns 30 days after closing; gone once you click “Rate”. Counter stays local. A “Rate” link is in the footer too.

## 1.10.1

**PL**
- Zgłoszenie błędu do autora ze stopki panelu i Ustawień: GitHub (wersja i przeglądarka wpisane) albo formularz kontaktowy. Adres sprawdzanej strony nie jest dołączany.

**EN**
- Report a bug from the panel and Settings footer: GitHub (version and browser prefilled) or the contact form. The checked page's address is not included.

## 1.10.0

**PL**
- Blokowanie kodów śledzących, żeby nie zbierać danych o sobie: wyłączone (domyślnie) / na stronach z listy / wszędzie. Kategorie: analityka, Google Tag Manager, piksele reklamowe, nagrywanie sesji.
- Dodanie strony jednym kliknięciem w panelu (Prywatność) i z menu ikony; lista i tryb w Ustawieniach; plakietka „BLK” i pasek w panelu; raport mówi, że blokada działała.
- Bez nowych wymaganych uprawnień: Chrome pyta o `declarativeNetRequestWithHostAccess` i dostęp do stron dopiero przy włączaniu.
- Ograniczenia: tagowanie po stronie serwera i pod własną domeną strony nie jest wykrywane; lista nie jest wyczerpująca.

**EN**
- Tracker blocking so you don't pollute your own stats: off (default) / on listed sites / everywhere. Categories: analytics, Google Tag Manager, ad pixels, session recording.
- One click in the panel (Privacy) or the icon menu; list and mode in Settings; “BLK” badge and a panel bar; the report says blocking was on.
- No new required permissions: Chrome asks for `declarativeNetRequestWithHostAccess` and site access only when you turn it on.
- Limits: server-side and first-party tagging is not detected; the list is not exhaustive.

## 1.9.0 — w przygotowaniu / upcoming

**PL**
- Widok „Technologie” i szybka akcja „Jakie technologie?”: CMS, sklepy (m.in. Shoper, IdoSell, RedCart), wtyczki SEO, analityka, piksele, tag managery, czat, płatności, CDN, hosting, buildery, fonty. Przy każdym wyniku dowód, wersja gdy jawna; wyniki trafiają do raportu.
- Opcjonalna pełna baza enthec/webappanalyzer (GPL-3.0): pobierana z GitHuba po kliknięciu (także przez „Włącz pełne możliwości”), zapisywana lokalnie, można ją usunąć. Adres sprawdzanej strony nigdzie nie wychodzi.
- Menu ikony: pozycja CrUX Vis ma dopisek „tylko popularne strony” (dla pozostałych CrUX nie ma danych).
- Bez nowych uprawnień.

**EN**
- “Technologies” view and “Which technologies?” quick action, with evidence for every result; included in the report.
- Optional full enthec/webappanalyzer database (GPL-3.0), downloaded from GitHub on click (also via “Turn on full capabilities”), stored locally, removable. The checked page's address is never sent.
- The CrUX Vis menu item now says “popular sites only” (CrUX has no data for others).
- No new permissions.

## 1.8.1 — w przygotowaniu / upcoming

- PL: podmenu „Pokaż na stronie” w menu PPM ikony (nagłówki, alty, obrazki bez alt, linki wewnętrzne / zewnętrzne / nofollow / bez anchora, LCP, CLS, obrysy, dane strukturalne, wyłącz CSS, wskaż element); domyślnie włączone szybkie akcje; „wewnętrzne” w podświetleniach zakładki Linki. Bez nowych uprawnień.
- EN: “Show on page” submenu in the icon's right-click menu (headings, alts, images without alt, internal / external / nofollow / anchorless links, LCP, CLS, outlines, structured data, disable CSS, pick an element); quick actions on by default; “internal” highlight in the Links tab. No new permissions.

## 1.8.0 — 2026-12-26

**PL**
- „Włącz pełne możliwości”: karta przy pierwszym uruchomieniu i ten sam przycisk w Ustawieniach. Jedno okno zgody Chrome włącza tryb zaawansowany (pełny łańcuch przekierowań, pełny HAR, nagłówki cache) i stały dostęp do strony z bieżącej karty. Można pominąć. Chrome dostarcza dane po ponownym uruchomieniu wtyczki — panel to mówi i daje przycisk.
- Liczby na ikonie wtyczki (plakietka) są domyślnie włączone. Plakietka wcześniej skonfigurowana i wyłączona zostaje wyłączona.
- HAR: ścieżka do LCP (na co poszedł czas do narysowania największego elementu) i nowy, czytelny wodospad.
- Szybkie akcje w menu prawego przycisku na ikonie wtyczki (wybierasz je w Ustawieniach): przeładowanie bez cache, czyszczenie cache, ciasteczek i danych strony, wyrejestrowanie Service Workerów, „Wyłącz JS”, PageSpeed Insights, CrUX Vis.
- Czytelność: najważniejsze rzeczy (werdykt, kluczowa liczba, co zrobić) są wyróżnione, długie wyjaśnienia schowane pod „Więcej”; wynik audytu ma werdykt słowem i ikoną.
- CrUX Vis: informacja, że pusty widok oznacza brak danych CrUX dla tej domeny.
- Bez nowych wymaganych uprawnień.

**EN**
- “Turn on full capabilities”: a card on first run and the same button in Settings. One Chrome prompt turns on advanced mode (full redirect chain, full HAR, cache headers) and permanent access to the site in the current tab. You can skip it. Chrome delivers the data after the extension restarts — the panel says so and offers a button.
- Numbers on the extension icon (badge) are on by default. If you had configured and turned the badge off, it stays off.
- HAR: path to LCP (where the time to the largest paint went) and a new, readable waterfall.
- Quick actions in the extension icon's right-click menu (chosen in Settings): reload without cache, clear cache, cookies and site data, unregister Service Workers, “Disable JS”, PageSpeed Insights, CrUX Vis.
- Readability: the key things (verdict, key number, what to do) are highlighted, long explanations are folded under “More”; the audit score has a verdict in words and an icon.
- CrUX Vis: a note that an empty view means there is no CrUX data for that domain.
- No new required permissions.

## 1.7.2 — 2026-12-25

- PL: poprawki bezpieczeństwa: import ciasteczek sprawdza domenę każdego wpisu; okno zgody obejmuje najwyżej 10 domen i domyślnie pomija adresy IP, localhost i sieci prywatne; łańcuch przekierowań redagowany przed zapisem i eksportem; import ustawień tylko ze znanymi kluczami i z potwierdzeniem flag sieciowych; linki do PageSpeed Insights i Rich Results Test bez parametrów wyglądających na sekret. (1.7.1 była wstępną paczką — wszystko wychodzi jako 1.7.2.)
- EN: security fixes: cookie import checks every entry's domain; one permission prompt covers at most 10 domains and skips IP addresses, localhost and private networks by default; the redirect chain is redacted before storage and export; settings import accepts only known keys and confirms network flags; PageSpeed Insights and Rich Results Test links drop secret-looking parameters. (1.7.1 was a preliminary build — everything ships as 1.7.2.)

## 1.7.0 — 2026-12-24

- PL: plakietka na ikonie z dwiema wartościami wybranymi w Ustawieniach (np. status i przekierowania, indeksowalność, błędy audytu, LCP).
- EN: icon badge with two values chosen in Settings (e.g. status and redirects, indexability, audit errors, LCP).

## 1.6.4 — 2026-12-24

- PL: nowa ikona — litera „o” z logo ion301. · EN: new icon — the “o” from the ion301 logo.

## 1.6.3 — 2026-12-24

- PL: panel szybszy na dużych stronach, lepszy kontrast i dostępność, porządki. · EN: faster panel on large pages, better contrast and accessibility, clean-ups.

## 1.6.2 — 2026-12-24

- PL: trafniejsze reguły (dane strukturalne, mniej fałszywych alarmów, wyniki wstępne poza migawkami). · EN: more accurate rules (structured data, fewer false alarms, preliminary results kept out of snapshots).

## 1.6.1 — 2026-12-23

- PL: wiarygodniejszy werdykt (brak danych to „nieznany”, nie błąd), limity czasu i „Anuluj” dla żądań, więcej redakcji w HAR. · EN: more reliable verdict (missing data is “unknown”, not an error), timeouts and “Cancel” for requests, more HAR redaction.

## 1.6.0 — 2026-12-22

- PL: gotowość na boty AI (AEO / GEO), hreflang z macierzą linków zwrotnych, linki do dokumentacji przy regułach. · EN: AI bot readiness (AEO / GEO), hreflang with a return-link matrix, documentation links next to rules.

## 1.5.1 — 2026-12-22

- PL: podpowiedzi po najechaniu na elementy klikalne. · EN: tooltips on clickable elements.

## 1.5.0 — 2026-12-22

- PL: raport dla klienta i dla developera, pełny audyt jednym kliknięciem, porównanie przed / po, eksport i import ustawień. · EN: client and developer reports, one-click full audit, before / after comparison, settings export and import.

## 1.4.3 — 2026-12-22

- PL: konfigurowalny Przegląd (pokaż, ukryj, kolejność). · EN: configurable Overview (show, hide, order).

## 1.4.2 — 2026-12-22

- PL: wygląd w barwach ion301. · EN: ion301 branding.

## 1.4.1 — 2026-12-22

- PL: poprawki po przeglądzie: wiarygodność pierwszego werdyktu, wąski panel. · EN: review fixes: reliability of the first verdict, narrow panel.

## 1.4.0 — 2026-12-21

- PL: TF-IDF vs konkurencja, odmiany słów, czytelność, encje, analiza wyników Google, „jak Googlebot”, link CrUX Vis. · EN: TF-IDF vs competitors, word forms, readability, entities, Google results analysis, “as Googlebot”, CrUX Vis link.

## 1.3.0 — 2026-12-21

- PL: Prywatność / RODO część 2: ocena banera zgód, test zgód, raport RODO. · EN: Privacy / GDPR part 2: consent banner assessment, consent test, GDPR report.

## 1.2.0 — 2026-12-20

- PL: pełny HAR 1.2 z redakcją, importem i porównaniem; nagłówki cache przez tryb zaawansowany; Prywatność / RODO część 1. · EN: full HAR 1.2 with redaction, import and comparison; cache headers via advanced mode; Privacy / GDPR part 1.

## 1.1.0 — 2026-12-20

- PL: Zasoby, Cache, Ciasteczka, HAR-lite, „Wyłącz JS na tej karcie”. · EN: Resources, Cache, Cookies, HAR-lite, “Disable JS on this tab”.

## 1.0.1 — 2026-12-20

- PL: nowa nawigacja (☰ Narzędzia, Ctrl+K), moduły do wyłączenia, tryb ciemny, dane strukturalne po ludzku. · EN: new navigation (☰ Tools, Ctrl+K), modules you can turn off, dark mode, human-friendly structured data.

## 1.0.0 — 2026-12-20

- PL: pierwsze wydanie: interfejs PL / EN, polityka prywatności. · EN: first release: PL / EN interface, privacy policy.
