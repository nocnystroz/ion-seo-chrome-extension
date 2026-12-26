# Ion SEO — listing Chrome Web Store (PL i EN)

**Opublikowany wpis / published item:** <https://chromewebstore.google.com/detail/ion-seo/ofombgfdaodchmafncopmjilokobnmod> — Extension ID: `ofombgfdaodchmafncopmjilokobnmod`

Gotowe do wklejenia w Developer Dashboard → **Store listing**. Stan wiedzy o wymaganiach: dokumentacja CWS sprawdzona 2026-12-20 (szczegóły i źródła w [CHECKLISTA-PUBLIKACJI.md](CHECKLISTA-PUBLIKACJI.md)).

| Pole | Wartość |
|---|---|
| Nazwa (z manifestu, `__MSG_extName__`) | **Ion SEO** (7 znaków) |
| Krótki opis (z manifestu, `__MSG_extDescription__`, limit 132) | PL: „Analiza SEO strony w panelu bocznym: on-page, SSR vs CSR, mapa AJAX. W 100% lokalnie, dostęp do domeny tylko za Twoją zgodą.” (124) · EN: „SEO analysis of the page in a side panel: on-page, SSR vs CSR, AJAX map. 100% local; domain access only with your consent.” (122) |
| Kategoria | **Developer Tools** (Narzędzia dla deweloperów) — wybrać w formularzu; jeśli nazwa kategorii różni się, najbliższa „Developer Tools / Narzędzia programistyczne” |
| Język domyślny | polski (`default_locale: "pl"`); dodatkowo angielski z `_locales/en` |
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
4. `04-zasoby` (v1.1.0) — Zasoby: waga wg typu, domeny zewnętrzne z kategorią, budżety i wodospad.
5. `05-audyt` — Audyt on-page z wynikiem 0–100 i kategoriami.

---

## PL — pełny opis

Ion SEO analizuje bieżącą stronę w panelu bocznym Chrome. Wszystko liczy się lokalnie w przeglądarce: bez kont, serwerów i telemetrii.

CO SPRAWDZA
• Przegląd: title i meta description (znaki i szacowana szerokość w pikselach), meta robots, canonical, lang, hreflang, H1, wykryty CMS lub framework.
• Nagłówki H1–H6 jako drzewo z przeskokami poziomów i pustymi nagłówkami.
• Linki: wewnętrzne, zewnętrzne, nofollow/sponsored/ugc, linki niecrawlowalne, raport zduplikowanych adresów docelowych z różnymi anchorami.
• Obrazy: brak alt, wymiary, przeskalowanie, waga, lazy-loading.
• Dane strukturalne: JSON-LD, Microdata i RDFa, walidacja wymaganych i zalecanych pól dla popularnych typów wyników rozszerzonych, słownik schema.org w paczce.
• HTTP i indeksacja: status, przekierowania, X-Robots-Tag, robots.txt (RFC 9309), sitemapy, werdykt indeksowalności z powodami.
• SSR vs CSR: porównanie surowego HTML z DOM po JavaScripcie, element po elemencie, z nakładką klas na stronie i widokiem „co widzi bot bez JS”.
• Mapa AJAX: które żądania sieciowe wypełniły które elementy strony, z metodą i poziomem pewności przypisania.
• Core Web Vitals z bieżącej sesji (LCP, CLS, INP, FCP, TTFB) ze wskazaniem elementów.
• Zasoby: waga wg typu, domeny zewnętrzne z kategorią, budżety, zasoby blokujące renderowanie, duplikaty, pliki bez kompresji, za duże obrazy, wodospad z podświetlaniem elementów; eksport listy żądań (CSV/JSON/Markdown).
• Cache: co przyszło z cache, audyt nagłówków Cache-Control, Service Workery, przeładowanie bez cache, test zimnego i ciepłego startu, opcjonalne czyszczenie danych tej strony.
• Ciasteczka: lista z atrybutami Secure/HttpOnly/SameSite i klasyfikacją, audyt, opcjonalnie edycja i czyszczenie z cofnięciem oraz „tryb czysty” — test strony jak nowy użytkownik.
• HAR 1.2: nagranie jednego przeładowania strony do pliku HAR (pełne nagłówki w opcjonalnym trybie zaawansowanym), zapis z redakcją danych wrażliwych domyślnie włączoną, import plików HAR z DevTools i porównanie dwóch nagrań (przed / po).
• Prywatność / RODO (kontrole techniczne, nie porada prawna): wykrywanie platformy zgód, IAB TCF i Google Consent Mode, trackery i piksele z lokalnej bazy, usługi wczytane przed pierwszą interakcją z banerem, transfery poza EOG (heurystyka), formularze, dokumenty i higiena techniczna; ocena banera zgód (czy jest „Odrzuć”, równorzędność przycisków, zaznaczone kategorie, „cookie wall”), półautomatyczny test „przed zgodą → po odrzuceniu / po akceptacji” (decyzję w banerze podejmujesz Ty) i raport RODO do druku z zaleceniami i migawkami; wtyczka nie klika w banery.
• Wyłączenie JavaScriptu na jednej karcie (opcjonalnie), żeby zobaczyć stronę bez JS.
• Audyt on-page z wynikiem 0–100, profile (sklep, blog, firma lokalna) i własne reguły.
• Eksport do CSV, JSON, XLSX, Markdown i raportu HTML do druku.
• Menu pod prawym przyciskiem myszy: analiza strony, SSR vs CSR dla elementu, źródło elementu, sprawdzenie linku lub obrazu, n-gramy z zaznaczenia.

PRYWATNOŚĆ
• Brak serwera wtyczki, telemetrii, analityki i zdalnego kodu.
• Wtyczka nie ma stałego dostępu do stron. Jednorazowa analiza rusza po kliknięciu ikony; stały dostęp do konkretnej domeny przyznajesz sam w oknie Chrome i możesz go cofnąć.
• Żądania sieciowe (np. ponowne pobranie strony, robots.txt, statusy linków) wysyłane są tylko po kliknięciu i tylko do analizowanej strony lub adresów, które sprawdzasz.
• Tryb zaawansowany (pełny łańcuch przekierowań), pełny dostęp do ciasteczek, czyszczenie danych strony i wyłączanie JS wymagają opcjonalnych uprawnień, które włączasz sam; domyślnie są wyłączone. Wartości ciasteczek są zamaskowane i nigdy nie opuszczają przeglądarki.

OGRANICZENIA
• Surowy HTML to ponowne pobranie strony, nie bajty z pierwotnej nawigacji; testy A/B, personalizacja lub WAF mogą dać inną odpowiedź (panel to oznacza).
• Przypisanie żądań do elementów w aplikacjach React/Vue to dopasowanie treści z poziomem pewności, nie dowód przyczynowy.
• Wyniki modułu Prywatność / RODO to fakty techniczne i ryzyka do sprawdzenia, nie ocena zgodności z prawem.
• Ion SEO nie służy do scrapowania ani ekstrakcji danych ze stron.

Interfejs po polsku i angielsku.

---

## EN — full description

Ion SEO analyses the current page in Chrome's side panel. Everything is computed locally in your browser: no accounts, no servers, no telemetry.

WHAT IT CHECKS
• Overview: title and meta description (characters and estimated pixel width), meta robots, canonical, lang, hreflang, H1, detected CMS or framework.
• H1–H6 headings as a tree, with skipped levels and empty headings.
• Links: internal, external, nofollow/sponsored/ugc, uncrawlable links, a report of duplicate link targets with different anchors.
• Images: missing alt, dimensions, oversizing, weight, lazy-loading.
• Structured data: JSON-LD, Microdata and RDFa, validation of required and recommended fields for common rich result types, schema.org vocabulary bundled.
• HTTP and indexing: status, redirects, X-Robots-Tag, robots.txt (RFC 9309), sitemaps, indexability verdict with reasons.
• SSR vs CSR: raw HTML compared with the DOM after JavaScript, element by element, with an on-page class overlay and a “what a bot sees without JS” view.
• AJAX map: which network requests filled which page elements, with the matching method and confidence level.
• Core Web Vitals from the current session (LCP, CLS, INP, FCP, TTFB) with the responsible elements.
• Resources: weight by type, third-party domains with categories, budgets, render-blocking resources, duplicates, uncompressed files, oversized images, a waterfall that highlights elements; request list export (CSV/JSON/Markdown).
• Cache: what came from the cache, Cache-Control header audit, Service Workers, reload without cache, cold vs warm start test, optional clearing of this site's data.
• Cookies: list with Secure/HttpOnly/SameSite attributes and classification, audit, optional editing and clearing with undo, and a “clean mode” that tests the page as a first-time visitor.
• HAR 1.2: record one page reload to a HAR file (full headers in the optional advanced mode), save with redaction of sensitive data on by default, import HAR files from DevTools and compare two recordings (before / after).
• Privacy / GDPR (technical checks, not legal advice): consent platform, IAB TCF and Google Consent Mode detection, trackers and pixels from a local database, services loaded before the first interaction with the banner, transfers outside the EEA (heuristic), forms, documents and technical hygiene; consent banner assessment (is there “Reject”, button equivalence, pre-ticked categories, “cookie wall”), a semi-automatic “before consent → after reject / after accept” test (you make the decision in the banner) and a printable GDPR report with recommendations and snapshots; the extension never clicks banners.
• Disable JavaScript on a single tab (optional) to see the page without JS.
• On-page audit with a 0–100 score, profiles (shop, blog, local business) and custom rules.
• Export to CSV, JSON, XLSX, Markdown and a printable HTML report.
• Right-click menu: analyse page, SSR vs CSR for an element, element source, check a link or image, n-grams from a selection.

PRIVACY
• No extension server, telemetry, analytics or remote code.
• No persistent access to websites. A one-time analysis starts when you click the icon; you grant persistent access to a specific domain yourself in Chrome's prompt and can revoke it.
• Network requests (e.g. re-fetching the page, robots.txt, link statuses) are sent only when you click, and only to the analysed site or the URLs you check.
• Advanced mode (full redirect chain), full cookie access, clearing site data and disabling JS need optional permissions that you turn on yourself; they are off by default. Cookie values are masked and never leave the browser.

LIMITATIONS
• Raw HTML is a re-fetch of the page, not the bytes of the original navigation; A/B tests, personalisation or a WAF may return a different response (the panel says so).
• In React/Vue apps, matching requests to elements is content matching with a confidence level, not proof of causation.
• Privacy / GDPR results are technical facts and risks to check, not an assessment of legal compliance.
• Ion SEO is not a scraping or data extraction tool.

Interface in Polish and English.
