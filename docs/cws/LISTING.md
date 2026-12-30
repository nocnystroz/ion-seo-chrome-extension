# Ion SEO — listing Chrome Web Store (PL i EN)

**Opublikowany wpis / published item:** <https://chromewebstore.google.com/detail/ion-seo/ofombgfdaodchmafncopmjilokobnmod> — Extension ID: `ofombgfdaodchmafncopmjilokobnmod`

Gotowe do wklejenia w Developer Dashboard → **Store listing**. Stan wiedzy o wymaganiach: dokumentacja CWS sprawdzona 2026-12-20 (szczegóły i źródła w [CHECKLISTA-PUBLIKACJI.md](CHECKLISTA-PUBLIKACJI.md)).

| Pole | Wartość |
|---|---|
| Nazwa (z manifestu, `__MSG_extName__`) | PL: **Ion SEO – audyt SEO i szybka analiza strony** (43) · EN: **Ion SEO – SEO Audit & Quick Page Analysis** (41), limit 75 |
| Krótki opis (z manifestu, `__MSG_extDescription__`, limit 132) | PL: „Analiza SEO strony w panelu bocznym: on-page, SSR vs CSR, mapa AJAX. W 100% lokalnie, dostęp do domeny tylko za Twoją zgodą.” (124) · EN: „SEO analysis of the page in a side panel: on-page, SSR vs CSR, AJAX map. 100% local; domain access only with your consent.” (122) |
| Kategoria | **Developer Tools** (Narzędzia dla deweloperów) — wybrać w formularzu; jeśli nazwa kategorii różni się, najbliższa „Developer Tools / Narzędzia programistyczne” |
| Język domyślny | angielski (`default_locale: "en"`); dodatkowo pl, de, fr, es, it, pt_BR, pt_PT z `_locales/` |
| Ikona sklepu | `icons/icon128.png` (128×128, z paczki) |
| Zrzuty ekranu (1280×800 PNG, 5 szt.) | PL: `docs/cws/assets/screenshots/pl/01…05-*.png`; EN: `docs/cws/assets/screenshots/en/01…05-*.png` |
| Mały kafelek promocyjny 440×280 | `docs/cws/assets/promo-small-440x280.png` (CWS nie lokalizuje kafelków — tekst po angielsku) |
| Marquee 1400×560 (opcjonalny) | `docs/cws/assets/promo-marquee-1400x560.png` |
| Strona domowa / wsparcie | do uzupełnienia przez właściciela (np. podstrona na ion301.com) — nie podajemy adresu, który nie istnieje |
| Polityka prywatności (URL) | **pole puste do publikacji** `docs/PRIVACY.md` pod publicznym adresem (patrz checklista) |

Zrzuty i kafelki generuje `scripts/make-cws-assets.js` (Chromium z załadowaną paczką, strona demo „Przykładowy Sklep / Example Store” na fikcyjnej domenie `przyklad.test`, bez prawdziwych marek i danych osobowych). Zrzut = strona (860 px) + prawdziwy panel wtyczki (420 px) złożone w jeden obraz, bo headless nie renderuje natywnego panelu bocznego Chrome.

Kolejność i podpisy zrzutów (CWS nie ma pola podpisu — podpisy tylko na własny użytek):
1. `01-przeglad` — Przegląd: title/description w znakach i px, robots, canonical, wynik audytu.
2. `02-ssr-vs-csr` — SSR vs CSR: klasy elementów na stronie (nakładka) i podsumowanie w panelu.
3. `03-mapa-ajax` — Mapa AJAX: żądania strony i przypisane elementy z poziomem pewności.
4. `04-har` (v1.8.0; zastępuje `04-zasoby`) — HAR: nagranie przeładowania, ścieżka do LCP i wodospad wczytywania.
5. `05-audyt` — Audyt on-page z wynikiem 0–100 i kategoriami.

---

## PL — pełny opis

Zwykły tekst do wklejenia w pole „Opis” (sklep nie obsługuje formatowania: nagłówki WIELKIMI LITERAMI z emotikonami, jedna funkcja w linii, punktor „•”). Adres listy zmian zacznie działać po wypchnięciu `CHANGELOG.md` do repozytorium.

```text
🔍 AUDYT SEO STRONY W JEDNYM PANELU — 100% LOKALNIE

Ion SEO sprawdza SEO bieżącej strony w panelu bocznym Chrome i pokazuje, co poprawić: od title i nagłówków po renderowanie JavaScript, przekierowania i szybkość wczytywania. Najważniejsze jest na wierzchu: werdykt, kluczowa liczba i co zrobić. Wszystko liczy się lokalnie w przeglądarce, bez konta, serwera i telemetrii.

🆕 NOWOŚCI W WERSJI 1.12.0
• Interfejs po niemiecku, francusku, hiszpańsku, portugalsku i włosku, obok polskiego i angielskiego
• Menu pod ikoną pokazuje, co jest włączone: przełączniki mają ptaszek, a usuwanie danych prosi „Kliknij ponownie”

🛡️ NOWOŚCI W WERSJI 1.10.0
• Blokada trackerów: nie zbieraj danych o sobie w GA4 i pikselach — na wybranych stronach albo wszędzie (opcjonalna)

🧩 NOWOŚCI W WERSJI 1.9.0
• „Technologie”: CMS, sklep, wtyczki SEO, analityka, piksele, CDN i inne — z dowodem, także w raporcie
• Opcjonalna pełna baza technologii (enthec/webappanalyzer, GPL-3.0) pobierana z GitHuba na Twoje kliknięcie

✨ NOWOŚCI W WERSJI 1.8.1
• „Pokaż na stronie” z menu ikony: nagłówki, alty, linki wewnętrzne, zewnętrzne i nofollow, LCP, CLS, wyłączenie CSS

🚀 NOWOŚCI W WERSJI 1.8.0
• HAR: ścieżka do LCP i czytelny wodospad wczytywania
• Szybkie akcje w menu ikony: przeładowanie bez cache, czyszczenie danych strony, PageSpeed Insights, CrUX Vis
• „Włącz pełne możliwości”: jedno okno zgody zamiast szukania w Ustawieniach
• Liczby na ikonie wtyczki domyślnie włączone
• Czytelniejsze wyniki: długie wyjaśnienia pod „Więcej”

📝 ON-PAGE SEO
• Title i description w znakach i pikselach, podgląd w Google
• Meta robots, canonical, lang, hreflang, H1 i drzewo nagłówków
• Linki wewnętrzne, zewnętrzne, nofollow, niecrawlowalne i zduplikowane
• Obrazy bez alt, za duże, bez wymiarów, lazy-loading
• Dane strukturalne JSON-LD, Microdata i RDFa z walidacją pól Google
• Audyt 0–100 z profilami (sklep, blog, firma lokalna) i własnymi regułami

⚙️ TECHNICZNE SEO
• Status HTTP, robots.txt, sitemapy i werdykt indeksowalności z powodami
• SSR vs CSR: surowy HTML kontra DOM po JavaScripcie, element po elemencie
• Surowy HTML pobierany jest tylko po kliknięciu, nigdy automatycznie przy przeglądaniu
• Co widzi bot bez JavaScriptu, pobranie jak Googlebot lub GPTBot
• Mapa AJAX: które żądania wypełniły które elementy strony
• Gotowość na boty AI (AEO / GEO) i hreflang z linkami zwrotnymi

⚡ WYDAJNOŚĆ I SIEĆ
• Core Web Vitals z bieżącej sesji ze wskazaniem elementów
• HAR 1.2: nagranie przeładowania, ścieżka do LCP, wodospad, import i porównanie
• Zasoby, cache i ciasteczka strony z audytem
• Pełny łańcuch przekierowań (301, 302, 307, 308) w trybie zaawansowanym
• Linki do PageSpeed Insights i CrUX Vis

🍪 PRYWATNOŚĆ STRONY (RODO)
• Platforma zgód, IAB TCF, Google Consent Mode i trackery przed zgodą
• Ocena banera zgód i test „przed zgodą / po odrzuceniu / po akceptacji”
• Kontrole techniczne, nie porada prawna; wtyczka nie klika w banery

📊 RAPORTY I CODZIENNA PRACA
• Eksport do CSV, JSON, XLSX, Markdown i raport HTML dla klienta lub developera
• Migawki i porównanie przed / po
• Menu prawego przycisku: analiza elementu, linku, obrazu i zaznaczenia
• Liczby na ikonie wtyczki: status, przekierowania, błędy audytu i inne
• Interfejs po angielsku, polsku, niemiecku, francusku, hiszpańsku, portugalsku i włosku

🔒 TWOJA PRYWATNOŚĆ I UPRAWNIENIA
• Brak serwera wtyczki, telemetrii, analityki i zdalnego kodu
• Analiza rusza po kliknięciu ikony; stały dostęp do domeny dajesz sam w oknie Chrome i możesz go cofnąć
• Żądania sieciowe tylko po kliknięciu i do sprawdzanej strony (oraz pobranie bazy technologii z GitHuba, bez adresu strony)
• Tryb zaawansowany, ciasteczka, czyszczenie danych, „Wyłącz JS” i blokada trackerów to uprawnienia opcjonalne, domyślnie wyłączone
• Ion SEO nie służy do scrapowania danych

━━━━━━━━━━━━━━━━━━━━
📋 Lista zmian: https://github.com/nocnystroz/ion-seo-chrome-extension/blob/main/CHANGELOG.md
```

---

## EN — full description

Plain text for the “Description” field (the store has no formatting: CAPS headings with emoji, one feature per line, “•” bullets). The changelog URL works once `CHANGELOG.md` is pushed.

```text
🔍 FULL PAGE SEO AUDIT IN ONE SIDE PANEL — 100% LOCAL

Ion SEO checks the SEO of the current page in Chrome's side panel and shows what to fix: from the title and headings to JavaScript rendering, redirects and loading speed. The key things come first: the verdict, the key number and what to do. Everything is computed locally in your browser, with no account, server or telemetry.

🆕 NEW IN VERSION 1.12.0
• Interface in German, French, Spanish, Portuguese and Italian, next to English and Polish
• Icon menu shows what is on: toggles are ticked, deleting data says “Click again”

🛡️ NEW IN VERSION 1.10.0
• Tracker blocking: keep your own visits out of GA4 and ad pixels — on chosen sites or everywhere (opt-in)

🧩 NEW IN VERSION 1.9.0
• “Technologies”: CMS, shop, SEO plugins, analytics, pixels, CDN and more — with evidence, also in the report
• Optional full technology database (enthec/webappanalyzer, GPL-3.0) downloaded from GitHub when you click

✨ NEW IN VERSION 1.8.1
• “Show on page” from the icon menu: headings, alts, internal, external and nofollow links, LCP, CLS, disable CSS

🚀 NEW IN VERSION 1.8.0
• HAR: path to LCP and a readable loading waterfall
• Quick actions in the icon menu: reload without cache, clear site data, PageSpeed Insights, CrUX Vis
• “Turn on full capabilities”: one permission prompt instead of searching Settings
• Numbers on the extension icon on by default
• Clearer results: long explanations folded under “More”

📝 ON-PAGE SEO
• Title and description in characters and pixels, Google preview
• Meta robots, canonical, lang, hreflang, H1 and the heading tree
• Internal, external, nofollow, uncrawlable and duplicate links
• Images without alt, oversized, without dimensions, lazy-loading
• JSON-LD, Microdata and RDFa structured data with Google field validation
• 0–100 audit with profiles (shop, blog, local business) and custom rules

⚙️ TECHNICAL SEO
• HTTP status, robots.txt, sitemaps and an indexability verdict with reasons
• SSR vs CSR: raw HTML versus the DOM after JavaScript, element by element
• Raw HTML is fetched only when you click, never automatically while you browse
• What a bot sees without JavaScript, fetch as Googlebot or GPTBot
• AJAX map: which requests filled which page elements
• AI bot readiness (AEO / GEO) and hreflang with return links

⚡ PERFORMANCE AND NETWORK
• Core Web Vitals from the current session with the responsible elements
• HAR 1.2: record a reload, path to LCP, waterfall, import and compare
• Page resources, cache and cookies with an audit
• Full redirect chain (301, 302, 307, 308) in advanced mode
• Links to PageSpeed Insights and CrUX Vis

🍪 SITE PRIVACY (GDPR)
• Consent platform, IAB TCF, Google Consent Mode and trackers before consent
• Consent banner assessment and a “before consent / after reject / after accept” test
• Technical checks, not legal advice; the extension never clicks banners

📊 REPORTS AND DAILY WORK
• Export to CSV, JSON, XLSX, Markdown and an HTML report for a client or developer
• Snapshots and before / after comparison
• Right-click menu: analyse an element, link, image or selection
• Numbers on the extension icon: status, redirects, audit errors and more
• Interface in English, Polish, German, French, Spanish, Portuguese and Italian

🔒 YOUR PRIVACY AND PERMISSIONS
• No extension server, telemetry, analytics or remote code
• Analysis starts when you click the icon; you grant permanent domain access yourself in Chrome's prompt and can revoke it
• Network requests only on click and to the page you check (plus the technology database download from GitHub, without the page address)
• Advanced mode, cookies, clearing data, “Disable JS” and tracker blocking are optional permissions, off by default
• Ion SEO is not a scraping tool

━━━━━━━━━━━━━━━━━━━━
📋 Changelog: https://github.com/nocnystroz/ion-seo-chrome-extension/blob/main/CHANGELOG.md
```
