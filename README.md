# Ion SEO

**[English](#en)** · **[Polski](#pl)**

![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-4338ca) ![100% local](https://img.shields.io/badge/data-100%25%20local-2e7d32) ![License: MIT](https://img.shields.io/badge/license-MIT-blue)

![Ion SEO side panel next to a test page: overview, summary and SERP snippet](docs/screenshots/overview.png)

---

<a id="en"></a>
## 🇬🇧 English

Ion SEO is a Chrome extension (Manifest V3) for **on-page SEO analysis of the current page in the side panel**. It runs **100% locally**: no servers, no accounts, no telemetry. The extension only touches a page after your click or after you grant access to a specific domain.

**Current version: 1.4.0** · Chrome 116+ · plain JavaScript, no bundler, no runtime dependencies.

### What makes it different: SSR vs CSR and the AJAX map

- **SSR vs CSR, element by element.** Ion SEO compares the raw HTML (a re-fetch of the page) with the DOM after JavaScript and classifies every heading, link, text block, meta tag and JSON-LD block: server-rendered, changed by JS, streamed, only in JS data (`__NEXT_DATA__`, RSC…), client-rendered or removed. You get a class overlay on the page, a “what a bot sees without JS” report, a word-level diff, source vs DOM and a sandboxed no-JS preview. Since 1.4.0 the “as a bot” fetch can use the **Googlebot, Bingbot or GPTBot User-Agent**.
- **AJAX map — which request filled which element.** “Reload with recording” hooks `fetch`, XHR, WebSocket and EventSource from the first byte and correlates responses with DOM mutations (content matching, synchronous handlers, timing, script stacks — every attribution has a method and a confidence level). Click a request to highlight what it filled; right-click an element → “Where does this element come from”.

![SSR vs CSR class overlay](docs/screenshots/ssr-vs-csr.png)

### Features

| Area | What you get |
|---|---|
| Overview & audit | title / description in characters and pixels, robots, canonical, hreflang, H1, SERP snippet preview, CMS / framework detection, 70+ audit rules with profiles (shop, blog, local business), score 0–100, printable report / PDF, snapshots with diff |
| Content | headings tree, word stats, hidden content, **n-grams 1–4** with density and title/H1 presence, **grouping of Polish word forms** (1.4.0), **FOG-PL readability index** (1.4.0), **entities** from text, structured data and Wikipedia / Wikidata links (1.4.0), **TF-IDF vs up to 10 competitor pages** (1.4.0), copy as Markdown |
| Links & images | internal / external / uncrawlable links, pseudo-links, generic anchors, duplicate link targets, link statuses, images with alt / size / weight / lazy-loading |
| Structured data | JSON-LD, Microdata, RDFa; validation for 21 rich result types against the schema.org vocabulary; cards, Google mock-ups, `@id` graph, consistency with visible content |
| Indexing & HTTP | indexability verdict per bot, meta robots vs `X-Robots-Tag` vs raw HTML, robots.txt tester (RFC 9309), sitemaps, `llms.txt`, AI bots, redirect chain (advanced mode), URL list (up to 500 URLs) |
| SERP (1.4.0) | numbering of Google organic results on the page, TOP N export, “send to URL list / TF-IDF”, People also ask, related searches, AI Overview source domains — read from the open tab only, no requests, no clicks |
| Performance & resources | LCP, CLS, INP, FCP, TTFB with attribution (web-vitals), resources by type, 1st / 3rd party, budgets, waterfall, links to PageSpeed Insights and CrUX Vis |
| Cache, cookies, HAR | cache headers audit, reload without cache, cold vs warm start, cookie audit and management (optional permission), HAR 1.2 with redaction, import and diff |
| Privacy / GDPR | consent platforms (11 CMPs, TCF, Consent Mode v2), trackers before consent, consent banner assessment, semi-automatic consent test (you click the banner), printable report. **Technical tool, not legal advice** — see the disclaimer below |
| Tools | element picker (CSS selector, XPath, SEO data), disable CSS, outlines, zoom, disable JS on a tab (optional permission), context menu “Ion SEO ▸” |
| Export | CSV (with formula-injection protection), JSON, XLSX (multi-sheet report), Markdown |

All panel features are listed with IDs and status in [docs/01-PRZEGLAD-FUNKCJI.md](docs/01-PRZEGLAD-FUNKCJI.md) (Polish) and described in detail in [docs/README-SZCZEGOLY.md](docs/README-SZCZEGOLY.md) (Polish).

| | |
|---|---|
| ![AJAX map: requests and attributed elements](docs/screenshots/ajax-map.png) | ![On-page audit](docs/screenshots/audit.png) |
| ![Resources: budgets and waterfall](docs/screenshots/resources.png) | ![Tools menu](docs/screenshots/tools-menu.png) |

### Installation

**From GitHub Releases (recommended):**
1. Download `ion-seo-v<version>.zip` from the [Releases](../../releases) page and unzip it into an empty folder.
2. Open `chrome://extensions`, turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the folder that contains `manifest.json`.
4. Pin the Ion SEO icon. Clicking it opens the side panel (shortcut: `Alt+Shift+S`).

**From source:** clone the repository and load the project folder the same way (step 3). The source folder is the extension — there is no build step. To build the ZIP yourself: `./scripts/build-zip.sh` → `dist/ion-seo-v<version>.zip`.

After updating the code, click ⟳ next to the extension in `chrome://extensions` and reload the analysed tab.

### Permissions

| Permission | Required? | Why |
|---|---|---|
| `activeTab` | required | one-time access to the current tab after you click the icon or a context-menu item |
| `scripting` | required | inject the analysis, overlay and picker scripts into a tab you gave access to |
| `storage` | required | settings, domain list, snapshots (`local`); panel state and recordings (`session`) |
| `downloads` | required | save exports to your Downloads folder |
| `sidePanel` | required | the side panel |
| `contextMenus` | required | the “Ion SEO ▸” right-click menu |
| `http://*/*`, `https://*/*` | **optional** (`optional_host_permissions`) | permanent access to a domain **only if you grant it** in Chrome's prompt; revoke any time in Settings or `chrome://extensions` |
| `webRequest` | **optional**, off by default | advanced mode: full redirect chain, full HAR and cache headers (observation only, approved domains only, no blocking) |
| `cookies` | **optional**, off by default | full cookie list incl. HttpOnly, cookie management, clean-state consent test |
| `browsingData` | **optional**, off by default | clear cache and storage of the current tab's origin only, after confirmation |
| `declarativeNetRequestWithHostAccess` | **optional**, off by default | “Disable JS on this tab” (a session CSP rule) and, since 1.4.0, the bot User-Agent for a single “as a bot” download |

No permanent `host_permissions`, no static content scripts, no `tabs`, `history`, `debugger` or `webRequestBlocking`. A test (`tests/manifest.test.js`) keeps it that way.

### Privacy

- **100% local.** No telemetry, analytics, accounts, remote configuration or remote code (CSP `script-src 'self'`). Nothing you analyse leaves your device.
- **Network only on your click**, only to the analysed site or URLs you check yourself (HTTP check, robots.txt, sitemaps, SSR vs CSR re-fetch, link statuses, URL list, TF-IDF competitors). Requests to other domains need your permission and are sent without cookies.
- **External links open only when you click them** (PageSpeed Insights, CrUX Vis, Rich Results Test, documentation).
- Exports are saved locally; HAR files are redacted by default; cookie values never reach `storage.local`.
- Full policy (PL/EN, Chrome Web Store Limited Use statement): [docs/PRIVACY.md](docs/PRIVACY.md).

### Privacy / GDPR module — not legal advice

The Privacy / GDPR module is a **technical measurement tool**. Its findings (“Fact”, “Risk”, “Hint”) describe what the browser observed on the page; they are **not legal advice** and do not state whether a site is compliant. The rules have not been reviewed by a lawyer. Consult a qualified professional before making legal decisions.

### Out of scope

Scraping and data extraction, crawling / spidering, link score, recipes, schedules and pagination are deliberately not part of Ion SEO — it analyses the **current page**. The `debugger` permission is not used.

### Development

```bash
npm ci                           # jsdom only (tests)
npm test                         # 2350+ unit and integration tests in jsdom
node scripts/build-locales.js    # after changing the name/description in shared/strings.js
./scripts/build-zip.sh           # dist/ion-seo-v<version>.zip (checks _locales and package contents)
```

CI (GitHub Actions) runs `npm test` on Node 22 and 24. The real-Chromium check (`scripts/verify-chromium.js`, Playwright) runs locally — see its header. Contributing: [CONTRIBUTING.md](CONTRIBUTING.md) · security: [SECURITY.md](SECURITY.md) · roadmap: [ROADMAP.md](ROADMAP.md) · decisions: [docs/DECYZJE.md](docs/DECYZJE.md) (Polish).

### Recommended: IonScrape

Need scraping or data extraction? Try **IonScrape**, a separate extension: [ion301.com](https://ion301.com/?utm_source=github&utm_medium=readme&utm_campaign=ion-seo).

### License

[MIT](LICENSE) © 2026 Ion SEO contributors. Third-party components: [THIRD-PARTY.md](THIRD-PARTY.md) — note that the bundled **schema.org vocabulary is licensed separately under CC BY-SA 3.0**.

---

<a id="pl"></a>
## 🇵🇱 Polski

Ion SEO to rozszerzenie Chrome (Manifest V3) do **analizy SEO bieżącej strony w panelu bocznym**. Działa **w 100% lokalnie**: bez serwerów, kont i telemetrii. Wtyczka dotyka strony tylko po Twoim kliknięciu albo po Twojej zgodzie na konkretną domenę.

**Aktualna wersja: 1.4.0** · Chrome 116+ · czysty JavaScript, bez bundlera i zależności w trakcie działania.

### Wyróżnik: SSR vs CSR i mapa AJAX

- **SSR vs CSR dla każdego elementu.** Ion SEO porównuje surowy HTML (ponowne pobranie strony) z DOM po JavaScripcie i klasyfikuje każdy nagłówek, link, blok tekstu, meta tag i blok JSON-LD: z serwera, zmieniony przez JS, strumieniowany, tylko w danych JS (`__NEXT_DATA__`, RSC…), dodany przez JS albo usunięty. Do tego nakładka klas na stronie, raport „co widzi bot bez JS”, diff słowo po słowie, źródło vs DOM i podgląd „bez JS” w piaskownicy. Od 1.4.0 pobranie „jak bot” może użyć **User-Agent Googlebota, Bingbota albo GPTBota**.
- **Mapa AJAX — które żądanie wypełniło który element.** „Przeładuj z nagrywaniem” obserwuje `fetch`, XHR, WebSocket i EventSource od pierwszego bajtu i łączy odpowiedzi z mutacjami DOM (dopasowanie treści, synchroniczne handlery, czas, stos skryptu — każde przypisanie ma metodę i poziom pewności). Klik w żądanie podświetla to, co wypełniło; PPM na elemencie → „Skąd pochodzi ten element”.

### Funkcje

| Obszar | Co dostajesz |
|---|---|
| Przegląd i audyt | title / description w znakach i pikselach, robots, canonical, hreflang, H1, podgląd snippetu, CMS / framework, ponad 70 reguł audytu z profilami (sklep, blog, firma lokalna), wynik 0–100, raport do druku / PDF, migawki z porównaniem |
| Treść | drzewo nagłówków, statystyki, treść ukryta, **n-gramy 1–4** z gęstością i obecnością w title / H1, **grupowanie odmian** (1.4.0), **indeks FOG-PL** (1.4.0), **encje** z treści, danych strukturalnych i linków do Wikipedii / Wikidata (1.4.0), **TF-IDF vs do 10 stron konkurencji** (1.4.0), kopiowanie jako Markdown |
| Linki i obrazy | wewnętrzne / zewnętrzne / niecrawlowalne, pseudo-linki, ogólnikowe anchory, zduplikowane cele linków, statusy linków, obrazy (alt, wymiary, waga, lazy-loading) |
| Dane strukturalne | JSON-LD, Microdata, RDFa; walidacja 21 typów wyników rozszerzonych ze słownikiem schema.org; karty, makiety Google, graf `@id`, zgodność z treścią |
| Indeksacja i HTTP | werdykt indeksowalności per bot, meta robots vs `X-Robots-Tag` vs surowy HTML, tester robots.txt (RFC 9309), sitemapy, `llms.txt`, boty AI, łańcuch przekierowań (tryb zaawansowany), lista URL (do 500 adresów) |
| SERP (1.4.0) | numeracja wyników organicznych Google na stronie, eksport TOP N, „Wyślij do listy URL / TF-IDF”, podobne pytania (PAA), podobne wyszukiwania, domeny źródeł przeglądu od AI — tylko z otwartej karty, bez żądań i kliknięć |
| Wydajność i zasoby | LCP, CLS, INP, FCP, TTFB z atrybucją (web-vitals), zasoby wg typu, 1st / 3rd party, budżety, wodospad, linki do PageSpeed Insights i CrUX Vis |
| Cache, ciasteczka, HAR | audyt nagłówków cache, przeładowanie bez cache, zimny / ciepły start, audyt i zarządzanie ciasteczkami (opcjonalne uprawnienie), HAR 1.2 z redakcją, importem i porównaniem |
| Prywatność / RODO | platformy zgód (11 CMP, TCF, Consent Mode v2), trackery przed zgodą, ocena banera, półautomatyczny test zgód (to Ty klikasz w baner), raport do druku. **Narzędzie techniczne, nie porada prawna** — zastrzeżenie niżej |
| Narzędzia | wskazywanie elementu (selektor CSS, XPath, dane SEO), wyłączenie CSS, obrysy, zoom, „Wyłącz JS na tej karcie” (opcjonalne uprawnienie), menu PPM „Ion SEO ▸” |
| Eksport | CSV (z ochroną przed formułami), JSON, XLSX (raport wieloarkuszowy), Markdown |

Pełna lista funkcji z identyfikatorami i statusem: [docs/01-PRZEGLAD-FUNKCJI.md](docs/01-PRZEGLAD-FUNKCJI.md); szczegółowy opis: [docs/README-SZCZEGOLY.md](docs/README-SZCZEGOLY.md). Zrzuty ekranu — w sekcji angielskiej wyżej.

### Instalacja

**Z GitHub Releases (zalecane):**
1. Pobierz `ion-seo-v<wersja>.zip` ze strony [Releases](../../releases) i rozpakuj do pustego katalogu.
2. Otwórz `chrome://extensions` i włącz **Tryb dewelopera** (prawy górny róg).
3. Kliknij **Załaduj rozpakowane** i wskaż katalog z plikiem `manifest.json`.
4. Przypnij ikonę Ion SEO. Kliknięcie otwiera panel boczny (skrót: `Alt+Shift+S`).

**Ze źródeł:** sklonuj repozytorium i załaduj katalog projektu tak samo (krok 3) — katalog źródłowy jest wtyczką, bez kroku budowania. ZIP samodzielnie: `./scripts/build-zip.sh` → `dist/ion-seo-v<wersja>.zip`.

Po aktualizacji kodu kliknij ⟳ przy rozszerzeniu w `chrome://extensions` i odśwież analizowaną kartę.

### Uprawnienia

| Uprawnienie | Wymagane? | Po co |
|---|---|---|
| `activeTab` | wymagane | jednorazowy dostęp do bieżącej karty po kliknięciu ikony lub pozycji menu PPM |
| `scripting` | wymagane | wstrzyknięcie skryptów analizy, nakładki i wskaźnika do karty, do której dałeś dostęp |
| `storage` | wymagane | ustawienia, lista domen, migawki (`local`); stan panelu i nagrania (`session`) |
| `downloads` | wymagane | zapis eksportów w folderze Pobrane |
| `sidePanel` | wymagane | panel boczny |
| `contextMenus` | wymagane | menu „Ion SEO ▸” pod prawym przyciskiem |
| `http://*/*`, `https://*/*` | **opcjonalne** (`optional_host_permissions`) | stały dostęp do domeny **tylko po Twojej zgodzie** w oknie Chrome; cofniesz w Ustawieniach lub `chrome://extensions` |
| `webRequest` | **opcjonalne**, domyślnie wyłączone | tryb zaawansowany: pełny łańcuch przekierowań, pełny HAR i nagłówki cache (tylko obserwacja, tylko domeny ze zgodą, bez blokowania) |
| `cookies` | **opcjonalne**, domyślnie wyłączone | pełna lista ciasteczek z HttpOnly, zarządzanie, test zgód w czystym stanie |
| `browsingData` | **opcjonalne**, domyślnie wyłączone | czyszczenie cache i magazynów wyłącznie originu bieżącej karty, po potwierdzeniu |
| `declarativeNetRequestWithHostAccess` | **opcjonalne**, domyślnie wyłączone | „Wyłącz JS na tej karcie” (sesyjna reguła CSP) i od 1.4.0 User-Agent bota dla jednego pobrania „jak bot” |

Bez stałych `host_permissions`, statycznych content scriptów, `tabs`, `history`, `debugger` i `webRequestBlocking` — pilnuje tego test `tests/manifest.test.js`.

### Prywatność

- **100% lokalnie.** Bez telemetrii, analityki, kont, zdalnej konfiguracji i zdalnego kodu (CSP `script-src 'self'`). Nic, co analizujesz, nie opuszcza Twojego komputera.
- **Sieć tylko po Twoim kliknięciu**, wyłącznie do analizowanej strony albo adresów, które sam sprawdzasz (HTTP, robots.txt, sitemapy, SSR vs CSR, statusy linków, lista URL, konkurencja w TF-IDF). Inne domeny tylko po Twojej zgodzie i bez cookies.
- **Linki zewnętrzne otwierają się tylko po kliknięciu** (PageSpeed Insights, CrUX Vis, Rich Results Test, dokumentacja).
- Eksporty zapisywane lokalnie; HAR domyślnie z redakcją; wartości ciasteczek nigdy w `storage.local`.
- Pełna polityka (PL/EN, oświadczenie Limited Use dla Chrome Web Store): [docs/PRIVACY.md](docs/PRIVACY.md).

### Moduł Prywatność / RODO — to nie jest porada prawna

Moduł Prywatność / RODO to **narzędzie do pomiaru technicznego**. Jego wyniki („Fakt”, „Ryzyko”, „Wskazówka”) opisują to, co przeglądarka zaobserwowała na stronie; **nie są poradą prawną** i nie rozstrzygają, czy serwis jest zgodny z RODO lub prawem telekomunikacyjnym. Reguły nie przeszły weryfikacji prawnej. Przed decyzjami prawnymi skonsultuj się z prawnikiem lub inspektorem ochrony danych.

### Poza zakresem

Scrapowanie i ekstrakcja danych, crawling / spider, link score, przepisy, harmonogramy i paginacja świadomie nie należą do Ion SEO — wtyczka analizuje **bieżącą stronę**. Uprawnienie `debugger` nie jest używane.

### Rozwój

```bash
npm ci                           # tylko jsdom (testy)
npm test                         # ponad 2350 testów jednostkowych i integracyjnych w jsdom
node scripts/build-locales.js    # po zmianie nazwy/opisu w shared/strings.js
./scripts/build-zip.sh           # dist/ion-seo-v<wersja>.zip (sprawdza _locales i zawartość paczki)
```

CI (GitHub Actions) uruchamia `npm test` na Node 22 i 24. Weryfikacja w prawdziwym Chromium (`scripts/verify-chromium.js`, Playwright) — lokalnie, instrukcja w nagłówku skryptu. Współpraca: [CONTRIBUTING.md](CONTRIBUTING.md) · bezpieczeństwo: [SECURITY.md](SECURITY.md) · roadmapa: [ROADMAP.md](ROADMAP.md) · decyzje: [docs/DECYZJE.md](docs/DECYZJE.md).

### Polecane: IonScrape

Potrzebujesz scrapowania lub ekstrakcji danych? Sprawdź **IonScrape** — osobną wtyczkę: [ion301.com](https://ion301.com/?utm_source=github&utm_medium=readme&utm_campaign=ion-seo).

### Licencja

[MIT](LICENSE) © 2026 Ion SEO contributors. Komponenty zewnętrzne: [THIRD-PARTY.md](THIRD-PARTY.md) — dołączony **słownik schema.org ma osobną licencję CC BY-SA 3.0**.

---

<p align="center"><a href="https://buymeacoffee.com/m.slawinski">Buy me a coffee ☕</a></p>
