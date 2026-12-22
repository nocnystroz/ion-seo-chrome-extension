<p><img src="assets/brand/ion301-logo-plate.svg" alt="ion301" height="40"></p>

# Ion SEO

**[English](#en)** · **[Polski](#pl)**

![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-237b23) ![100% local](https://img.shields.io/badge/data-100%25%20local-2e7d32) ![License: MIT](https://img.shields.io/badge/license-MIT-blue)

![Ion SEO side panel next to a test page: overview, summary and SERP snippet](docs/screenshots/overview.png)

---

<a id="en"></a>
## 🇬🇧 English

Ion SEO is a Chrome extension (Manifest V3) for **on-page SEO analysis of the current page in the side panel**. It runs **100% locally**: no servers, no accounts, no telemetry. The extension only touches a page after your click or after you grant access to a specific domain.

**Current version: 1.6.0** · Chrome 116+ · plain JavaScript, no bundler, no runtime dependencies.

**What’s new in 1.6.0** (AEO and hreflang): the **AI bot readiness** card now answers the three decisions a site owner makes about AI — *AI search*, *user-triggered fetches* and *model training* — in one sentence with the names of blocked bots, and shows **citability and extractability signals** read from the page (snippet controls `nosnippet` / `max-snippet` / `data-nosnippet`, a concise paragraph under the H1, question headings, lists and tables, date and author visible and matching the structured data, `sameAs`). Every signal names its source — Google documentation or an editorial heuristic not confirmed by AI vendors — and there is deliberately **no “AEO score”**; `llms.txt` is information only (Google states that Search ignores it). **“What a bot sees without JS”** and **“Fetch as GPTBot”** run with one click from that card. All bots now live in **one table** in the robots.txt card, grouped the same way. **Hreflang**: page language consistency (`<html lang>`, `Content-Language`, `og:locale`, the page’s own hreflang code and a function-word heuristic of the content language), hreflang from the sitemap (`xhtml:link`) compared with the page, an **N × N reciprocity matrix** after “Check return links” (only the versions listed on the page — no crawling; the request list is shown before you click), and target versions whose `lang` contradicts their code. **Performance**: “your device and network — not a user’s phone” label, ratings worded “in this session”, PageSpeed Insights / CrUX Vis at the top, an **LCP breakdown** bar (TTFB, load delay, load time, render delay), hints for the LCP element (`loading="lazy"`, no `fetchpriority="high"`, CSS background, no preload) and INP with an interaction counter. The **developer report** links each recommendation to official documentation (Google Search Central, web.dev, Chrome, MDN, W3C; list checked 2026-12-22, opened only when clicked). Google’s recommended fields for Product, Merchant listing, Event (online events removed), VideoObject and Review were reviewed against the current docs. Narrow-panel tables (n-grams, entities, resources, budgets, bots, hreflang, consent test) use two-line rows without breaking words, section chips collapse into one “Sections (N)” row, and the first-run card lets you pick a tool set (all tools by default). No new permissions.

**In 1.5.1** (tooltips): every clickable element of the extension — buttons, icon buttons (☰ ↻ ⌕ ⚙ ⤢ ✕ ↑ ↓ ☆), view tabs, menu tiles, chips, clickable rows, copy / export buttons and links in the side panel, the full tab, Settings and the printable report page — now explains **what will happen** when you hover it with the mouse or reach it with the keyboard (Tab). Tooltips say when Chrome will **ask for permission** (domain access, `cookies`, `browsingData`, `declarativeNetRequest`) and **where a request goes** (only this tab’s domain, other domains after your permission, PageSpeed Insights / CrUX Vis / Rich Results Test); icon buttons also show their keyboard shortcut. Esc hides a tooltip, touch does not show them, they stay inside the 280–480 px panel, meet WCAG AA contrast in both themes and are announced once by screen readers (`aria-describedby`). Nothing is added to the pages you analyse. A test now fails whenever a new clickable element has no description. No new permissions.

![Tooltip on the “Analyse again” button in the side panel](docs/screenshots/tooltip.png)

**In 1.5.0** (report and comparison): **two report templates** — “For the client” (1–2 A4 pages: your name and optional logo from Settings → Report, client / project and a comment, score with coverage, up to 8 recommendations grouped by priority, each with *why it matters* and *what to do*, a “Not checked” section, no operator instructions) and “For the developer” (the full technical report with every recommendation); print / PDF, .html and .md. **Comparison**: any two snapshots, or a snapshot and the current analysis — the same address gives *before / after* (title and description word by word, headings, canonical, schema, score on common rules, improved and regressed rules), different addresses are shown side by side (your page vs a competitor, production vs staging); export to print / .html / .md / .xlsx. **▶ Full audit** in the Audit view runs HTTP + robots.txt, SSR vs CSR, performance and resources with one click — only on click, only to the tab’s domain, with the request list shown next to the button. Also: audit rules named as problems (“Images without an alt attribute”), one “To fix” list with a filter (the “Issues” card is hidden by default), a live timer and **Cancel** for long operations, alt text written on images in the overlay, one “Check consistency” button at the top of Structured data, Performance links to Resources instead of copying its tables, settings export / import (JSON, without domain permissions, snapshots or cookie values). No new permissions; reports never contain cookie values and URL secrets are masked.

![“For the client” report: author, client, comment, recommendations by priority, “Not checked”](docs/screenshots/report-client.png)

**What’s new in 1.4.3** (customisable Overview): the panel’s main view is now yours to arrange. **✎ Customise** in the Overview (or Settings → Overview) lets you show or hide each section — audit score with coverage, indexability and HTTP, meta, headings, quick metrics, structured data, CMS / framework, SSR vs CSR at a glance, Core Web Vitals (new, off by default), Google preview, To fix, Issues, Report — and reorder them by dragging or with keyboard-accessible ↑ ↓ buttons (screen reader announcements). Presets: Minimal, SEO auditor, Developer, Content, plus Default and “Restore defaults”. Hidden sections do no work (e.g. the audit is not computed for a hidden score), sections of modules disabled in Settings → Modules disappear on their own, and if you hide indexability a critical problem (noindex, HTTP error, robots block) still shows a warning bar. Existing users see exactly the same Overview as before until they change something; the layout is stored locally (`chrome.storage.local`, card identifiers only) and does not affect exports or the report. No new permissions.

![Customise the Overview: switches, ↑ ↓ buttons, presets](docs/screenshots/overview-customize.png)

**In 1.4.2** (branding): the ion301 logo in the panel header, footer, Settings (“Recommended”), the full tab and the printable report; the panel, page overlay, report and Chrome Web Store tiles use the ion301 brand palette (green #237b23 / #08351A, contrast checked for WCAG AA in light and dark themes by a test). The logo ships inside the extension — nothing is loaded from the network. The toolbar icon is unchanged, so Ion SEO stays easy to tell apart from IonScrape. No new permissions, no change in what data is processed.

**In 1.4.1** (fixes from an independent review): the HTTP status of the page is read from the browser’s navigation timing on the first analysis, so a 404 is no longer reported as “indexable” before you click “Check HTTP”; the audit score shows its coverage (“checked 59 of 70 rules”) and snapshots compare the score only on rules that had data in both; a bar tells you when the page changed after the analysis (e.g. a title set by JavaScript); no horizontal scrolling in the 280–480 px panel; duplicate links in menu + footer collapsed into one line; Ctrl+K understands SEO terms (canonical, LCP, nofollow, export…); the AI bot list and Google rich result rules were reviewed on 2026-12-22 with links to vendor documentation (FAQ rich results are marked as retired by Google since 7 May 2026).

### What makes it different: SSR vs CSR and the AJAX map

- **SSR vs CSR, element by element.** Ion SEO compares the raw HTML (a re-fetch of the page) with the DOM after JavaScript and classifies every heading, link, text block, meta tag and JSON-LD block: server-rendered, changed by JS, streamed, only in JS data (`__NEXT_DATA__`, RSC…), client-rendered or removed. You get a class overlay on the page, a “what a bot sees without JS” report, a word-level diff, source vs DOM and a sandboxed no-JS preview. Since 1.4.0 the “as a bot” fetch can use the **Googlebot, Bingbot or GPTBot User-Agent**.
- **AJAX map — which request filled which element.** “Reload with recording” hooks `fetch`, XHR, WebSocket and EventSource from the first byte and correlates responses with DOM mutations (content matching, synchronous handlers, timing, script stacks — every attribution has a method and a confidence level). Click a request to highlight what it filled; right-click an element → “Where does this element come from”.

![SSR vs CSR class overlay](docs/screenshots/ssr-vs-csr.png)

### Features

| Area | What you get |
|---|---|
| Overview & audit | **customisable Overview** (show / hide / reorder sections, presets, 1.4.3), title / description in characters and pixels, robots, canonical, hreflang, H1, HTTP status of the navigation, SERP snippet preview, CMS / framework detection, 70+ audit rules with profiles (shop, blog, local business), score 0–100 with coverage, printable report / PDF **for the client or the developer** (1.5.0), snapshots with diff (score compared on common rules), **before / after and two-address comparison with export**, **one-click full audit** |
| Content | headings tree, word stats, hidden content, **n-grams 1–4** with density and title/H1 presence, **grouping of Polish word forms** (1.4.0), **FOG-PL readability index** (1.4.0), **entities** from text, structured data and Wikipedia / Wikidata links (1.4.0), **TF-IDF vs up to 10 competitor pages** (1.4.0), copy as Markdown |
| Links & images | internal / external / uncrawlable links, pseudo-links, generic anchors, duplicate link targets, link statuses, images with alt / size / weight / lazy-loading |
| Structured data | JSON-LD, Microdata, RDFa; validation for 20 rich result types against the schema.org vocabulary (rules reviewed 2026-12-22, recommended fields of Product, Merchant listing, Event, VideoObject and Review updated in 1.6.0; FAQ, HowTo, ClaimReview, SpecialAnnouncement flagged as retired); cards, Google mock-ups, `@id` graph, consistency with visible content |
| Indexing & HTTP | indexability verdict per bot, meta robots vs `X-Robots-Tag` vs raw HTML, robots.txt tester (RFC 9309) with **one bot table** grouped into search engines / AI search / user-triggered fetches / training (1.6.0), sitemaps, **hreflang** with page language consistency, sitemap `xhtml:link` and a reciprocity matrix (1.6.0), **AI readiness**: three decisions and citability signals with sources, no score (1.6.0), `llms.txt` (information only), redirect chain (advanced mode), URL list (up to 500 URLs) |
| SERP (1.4.0) | numbering of Google organic results on the page, TOP N export, “send to URL list / TF-IDF”, People also ask, related searches, AI Overview source domains — read from the open tab only, no requests, no clicks |
| Performance & resources | LCP, CLS, INP, FCP, TTFB with attribution (web-vitals), **LCP breakdown and LCP element hints** (1.6.0), resources by type, 1st / 3rd party, budgets, waterfall, links to PageSpeed Insights and CrUX Vis |
| Cache, cookies, HAR | cache headers audit, reload without cache, cold vs warm start, cookie audit and management (optional permission), HAR 1.2 with redaction, import and diff |
| Privacy / GDPR | consent platforms (11 CMPs, TCF, Consent Mode v2), trackers before consent, consent banner assessment, semi-automatic consent test (you click the banner), printable report. **Technical tool, not legal advice** — see the disclaimer below |
| Tools | element picker (CSS selector, XPath, SEO data), disable CSS, outlines, zoom, disable JS on a tab (optional permission), context menu “Ion SEO ▸” |
| Export | CSV (with formula-injection protection), JSON, XLSX (multi-sheet report), Markdown |

All panel features are listed with IDs and status in [docs/01-PRZEGLAD-FUNKCJI.md](docs/01-PRZEGLAD-FUNKCJI.md) (Polish) and described in detail in [docs/README-SZCZEGOLY.md](docs/README-SZCZEGOLY.md) (Polish).

| | |
|---|---|
| ![AJAX map: requests and attributed elements](docs/screenshots/ajax-map.png) | ![On-page audit](docs/screenshots/audit.png) |
| ![Resources: budgets and waterfall](docs/screenshots/resources.png) | ![Tools menu](docs/screenshots/tools-menu.png) |
| ![AI bot readiness: three decisions, “Fetch as GPTBot” (1.6.0)](docs/screenshots/geo-aeo.png) | ![Hreflang: language versions, sitemap check and reciprocity matrix (1.6.0)](docs/screenshots/hreflang-matrix.png) |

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
- **External links open only when you click them** (PageSpeed Insights, CrUX Vis, Rich Results Test, documentation — since 1.4.1 also the crawler documentation pages of AI bot vendors in the Indexing view, since 1.6.0 official documentation links in the developer report and Google’s AI content controls page in the AI readiness card). The extension never fetches these pages itself.
- Exports are saved locally; HAR files are redacted by default; cookie values never reach `storage.local`.
- Full policy (PL/EN, Chrome Web Store Limited Use statement): [docs/PRIVACY.md](docs/PRIVACY.md).

### Privacy / GDPR module — not legal advice

The Privacy / GDPR module is a **technical measurement tool**. Its findings (“Fact”, “Risk”, “Hint”) describe what the browser observed on the page; they are **not legal advice** and do not state whether a site is compliant. The rules have not been reviewed by a lawyer. Consult a qualified professional before making legal decisions.

### Out of scope

Scraping and data extraction, crawling / spidering, link score, recipes, schedules and pagination are deliberately not part of Ion SEO — it analyses the **current page**. The `debugger` permission is not used.

### Development

```bash
npm ci                           # jsdom only (tests)
npm test                         # 2400+ unit and integration tests in jsdom
node scripts/build-locales.js    # after changing the name/description in shared/strings.js
./scripts/build-zip.sh           # dist/ion-seo-v<version>.zip (checks _locales and package contents)
```

CI (GitHub Actions) runs `npm test` on Node 22 and 24. The real-Chromium check (`scripts/verify-chromium.js`, Playwright) runs locally — see its header. Contributing: [CONTRIBUTING.md](CONTRIBUTING.md) · security: [SECURITY.md](SECURITY.md) · roadmap: [ROADMAP.md](ROADMAP.md) · decisions: [docs/DECYZJE.md](docs/DECYZJE.md) (Polish).

### Recommended: IonScrape

Need scraping or data extraction? Try **IonScrape**, a separate extension: [ion301.com](https://ion301.com/?utm_source=github&utm_medium=readme&utm_campaign=ion-seo).

### License

[MIT](LICENSE) © 2026 Ion SEO contributors — **the MIT License covers the code only**. The **ion301 name and logo** (`assets/brand/`, and the logo copy in `shared/export/reportHtml.js`) and the author’s photo are **not** MIT-licensed: they remain the property of their owner (ion301.com), all rights reserved — remove or replace them in forks and redistributions (see the notice at the end of [LICENSE](LICENSE)). Third-party components: [THIRD-PARTY.md](THIRD-PARTY.md) — note that the bundled **schema.org vocabulary is licensed separately under CC BY-SA 3.0**.

---

<a id="pl"></a>
## 🇵🇱 Polski

Ion SEO to rozszerzenie Chrome (Manifest V3) do **analizy SEO bieżącej strony w panelu bocznym**. Działa **w 100% lokalnie**: bez serwerów, kont i telemetrii. Wtyczka dotyka strony tylko po Twoim kliknięciu albo po Twojej zgodzie na konkretną domenę.

**Aktualna wersja: 1.6.0** · Chrome 116+ · czysty JavaScript, bez bundlera i zależności w trakcie działania.

**Nowości w 1.6.0** (AEO i hreflang): karta **„Gotowość na boty AI”** odpowiada na trzy decyzje właściciela strony wobec AI — *wyszukiwanie AI*, *pobranie na żądanie użytkownika* i *trenowanie modeli* — jednym zdaniem z nazwami zablokowanych botów i pokazuje **sygnały cytowalności i ekstrahowalności** odczytane ze strony (kontrolki fragmentów `nosnippet` / `max-snippet` / `data-nosnippet`, zwięzły akapit pod H1, nagłówki-pytania, listy i tabele, data i autor widoczne i zgodne z danymi strukturalnymi, `sameAs`). Przy każdym sygnale źródło — dokumentacja Google albo heurystyka redakcyjna bez potwierdzenia dostawców AI — i celowo **bez „oceny AEO”**; `llms.txt` tylko informacyjnie (Google pisze, że wyszukiwarka go ignoruje). **„Co widzi bot bez JS”** i **„Pobierz jak GPTBot”** — jednym kliknięciem z tej karty. Wszystkie boty są w **jednej tabeli** w karcie robots.txt, w tych samych grupach. **Hreflang**: spójność języka strony (`<html lang>`, `Content-Language`, `og:locale`, kod hreflang tej strony i heurystyka języka treści po słowach funkcyjnych), hreflang z mapy witryny (`xhtml:link`) porównany ze stroną, **macierz zwrotności N × N** po „Sprawdź linki zwrotne” (tylko wersje wymienione na stronie — bez crawlowania; lista żądań widoczna przed kliknięciem) oraz wersje, których `lang` przeczy kodowi. **Wydajność**: etykieta „Twoje urządzenie i sieć — nie telefon użytkownika”, ocena „w tej sesji”, PageSpeed Insights / CrUX Vis na górze, **rozbicie LCP** na pasku (TTFB, opóźnienie zasobu, wczytywanie, opóźnienie renderowania), wskazówki dla elementu LCP (`loading="lazy"`, brak `fetchpriority="high"`, tło z CSS, brak preload) i INP z licznikiem interakcji. **Raport dla developera** linkuje każde zalecenie do oficjalnej dokumentacji (Google Search Central, web.dev, Chrome, MDN, W3C; lista sprawdzona 2026-12-22, otwierana dopiero po kliknięciu). Zalecane pola Google dla Product, Merchant listing, Event (bez wydarzeń online), VideoObject i Review przejrzane z aktualną dokumentacją. Tabele w wąskim panelu (n-gramy, encje, zasoby, budżety, boty, hreflang, test zgód) mają wiersze dwuliniowe bez łamania słów, chipy sekcji zwijają się do jednego wiersza „Sekcje (N)”, a karta „Jak zacząć” pozwala wybrać zestaw narzędzi (domyślnie wszystkie). Bez nowych uprawnień.

**W 1.5.1** (podpowiedzi): każdy klikalny element wtyczki — przyciski, przyciski z ikoną (☰ ↻ ⌕ ⚙ ⤢ ✕ ↑ ↓ ☆), podzakładki, kafle menu, chipy, klikalne wiersze, przyciski kopiowania / eksportu i linki w panelu bocznym, pełnej karcie, Ustawieniach i na stronie raportu — po najechaniu myszą albo po dojściu klawiaturą (Tab) mówi, **co się stanie**. Podpowiedź informuje, kiedy Chrome **poprosi o zgodę** (dostęp do domeny, `cookies`, `browsingData`, `declarativeNetRequest`) i **dokąd pójdzie żądanie** (tylko domena tej karty, inne domeny po Twojej zgodzie, PageSpeed Insights / CrUX Vis / Rich Results Test); przy przyciskach z samym symbolem — także skrót klawiszowy. Esc chowa podpowiedź, dotyk jej nie pokazuje, mieści się w panelu 280–480 px, ma kontrast WCAG AA w obu motywach, a czytnik ekranu czyta ją raz (`aria-describedby`). Na analizowanych stronach nic się nie pojawia. Test nie przejdzie, jeśli nowy element klikalny nie ma opisu. Bez nowych uprawnień.

**W 1.5.0** (raport i porównanie): **dwa szablony raportu** — „Dla klienta” (1–2 strony A4: Twoja nazwa i opcjonalne logo z Ustawień → Raport, klient / projekt i komentarz, wynik z pokryciem, do 8 zaleceń pogrupowanych wg priorytetu, każde z *dlaczego to ważne* i *co zrobić*, sekcja „Nie sprawdzono”, bez instrukcji dla operatora) i „Dla developera” (pełny raport techniczny ze wszystkimi zaleceniami); druk / PDF, .html i .md. **Porównanie**: dowolne dwie migawki albo migawka i bieżąca analiza — ten sam adres to *przed / po* (title i description słowo po słowie, nagłówki, canonical, schema, wynik na wspólnych regułach, poprawione i pogorszone reguły), różne adresy — obok siebie (strona vs konkurent, produkcja vs staging); eksport do druku / .html / .md / .xlsx. **▶ Pełny audyt** w widoku Audyt uruchamia jednym kliknięciem HTTP + robots.txt, SSR vs CSR, wydajność i zasoby — tylko po kliknięciu, tylko do domeny karty, z listą żądań przy przycisku. Do tego: reguły audytu nazwane jako problemy („Obrazy bez atrybutu alt”), jedna lista „Do poprawy” z filtrem (karta „Problemy” domyślnie ukryta), żywy licznik i **Anuluj** przy długich operacjach, tekst alt wypisany na obrazach w nakładce, jeden przycisk „Sprawdź zgodność” na górze Danych strukturalnych, Wydajność odsyła do Zasobów zamiast kopiować ich tabele, eksport / import ustawień (JSON, bez zgód na domeny, migawek i wartości ciasteczek). Bez nowych uprawnień; raporty nigdy nie zawierają wartości ciasteczek, a sekrety w adresach są maskowane.

![Raport „Dla klienta”: wykonawca, klient, komentarz, zalecenia wg priorytetu, „Nie sprawdzono”](docs/screenshots/report-client.png)

**Nowości w 1.4.3** (konfigurowalny Przegląd): główny widok panelu układasz po swojemu. **✎ Dostosuj** w Przeglądzie (albo Ustawienia → Przegląd) pozwala pokazać lub ukryć każdą sekcję — wynik audytu z pokryciem, indeksowalność i HTTP, meta, nagłówki, szybkie wskaźniki, dane strukturalne, CMS / framework, SSR vs CSR w skrócie, Core Web Vitals (nowe, domyślnie wyłączone), podgląd w Google, Do poprawy, Problemy, Raport — i ustawić ich kolejność przeciąganiem albo przyciskami ↑ ↓ dostępnymi z klawiatury (komunikaty dla czytnika ekranu). Zestawy: Minimalny, Audytor SEO, Developer, Content oraz Domyślny i „Przywróć domyślne”. Ukryte sekcje nie wykonują pracy (np. audyt nie jest liczony dla ukrytego wyniku), sekcje modułów wyłączonych w Ustawieniach → Moduły znikają same, a po ukryciu indeksowalności problem krytyczny (noindex, błąd HTTP, blokada w robots) i tak pokaże pasek ostrzeżenia. Dotychczasowi użytkownicy widzą ten sam Przegląd co wcześniej, dopóki czegoś nie zmienią; układ jest zapisany lokalnie (`chrome.storage.local`, same identyfikatory kart) i nie zmienia eksportu ani raportu. Bez nowych uprawnień.

**W 1.4.2** (branding): logo ion301 w nagłówku panelu, stopce, Ustawieniach („Polecane”), pełnej karcie i raporcie do druku; panel, nakładka na stronie, raport i kafelki Chrome Web Store w palecie marki ion301 (zieleń #237b23 / #08351A, kontrast WCAG AA w jasnym i ciemnym motywie sprawdzany testem). Logo jest w paczce — nic nie jest pobierane z sieci. Ikona na pasku Chrome bez zmian, więc Ion SEO łatwo odróżnić od IonScrape. Bez nowych uprawnień i bez zmian w przetwarzaniu danych.

**W 1.4.1** (poprawki po niezależnym przeglądzie): status HTTP strony jest odczytywany z danych nawigacji przeglądarki już przy pierwszej analizie, więc strona 404 nie jest „indeksowalna” przed kliknięciem „Sprawdź HTTP”; wynik audytu pokazuje pokrycie („sprawdzono 59 z 70 reguł”), a migawki porównują wynik tylko na regułach, które w obu miały dane; pasek informuje, że strona zmieniła się po analizie (np. title ustawiony przez JavaScript); brak poziomego przewijania w panelu 280–480 px; duplikaty linków z menu i stopki zwinięte do jednego zdania; Ctrl+K rozumie terminy SEO (canonical, LCP, nofollow, eksport…); lista botów AI i reguły wyników rozszerzonych Google przejrzane 2026-12-22 z odnośnikami do dokumentacji dostawców (wyniki FAQ oznaczone jako wycofane przez Google od 7 maja 2026).

### Wyróżnik: SSR vs CSR i mapa AJAX

- **SSR vs CSR dla każdego elementu.** Ion SEO porównuje surowy HTML (ponowne pobranie strony) z DOM po JavaScripcie i klasyfikuje każdy nagłówek, link, blok tekstu, meta tag i blok JSON-LD: z serwera, zmieniony przez JS, strumieniowany, tylko w danych JS (`__NEXT_DATA__`, RSC…), dodany przez JS albo usunięty. Do tego nakładka klas na stronie, raport „co widzi bot bez JS”, diff słowo po słowie, źródło vs DOM i podgląd „bez JS” w piaskownicy. Od 1.4.0 pobranie „jak bot” może użyć **User-Agent Googlebota, Bingbota albo GPTBota**.
- **Mapa AJAX — które żądanie wypełniło który element.** „Przeładuj z nagrywaniem” obserwuje `fetch`, XHR, WebSocket i EventSource od pierwszego bajtu i łączy odpowiedzi z mutacjami DOM (dopasowanie treści, synchroniczne handlery, czas, stos skryptu — każde przypisanie ma metodę i poziom pewności). Klik w żądanie podświetla to, co wypełniło; PPM na elemencie → „Skąd pochodzi ten element”.

### Funkcje

| Obszar | Co dostajesz |
|---|---|
| Przegląd i audyt | **konfigurowalny Przegląd** (pokaż / ukryj / zmień kolejność sekcji, zestawy, 1.4.3), title / description w znakach i pikselach, robots, canonical, hreflang, H1, status HTTP nawigacji, podgląd snippetu, CMS / framework, ponad 70 reguł audytu z profilami (sklep, blog, firma lokalna), wynik 0–100 z pokryciem, raport do druku / PDF **dla klienta albo developera** (1.5.0), migawki z porównaniem (wynik na wspólnych regułach), **porównanie przed / po i dwóch adresów z eksportem**, **pełny audyt jednym kliknięciem** |
| Treść | drzewo nagłówków, statystyki, treść ukryta, **n-gramy 1–4** z gęstością i obecnością w title / H1, **grupowanie odmian** (1.4.0), **indeks FOG-PL** (1.4.0), **encje** z treści, danych strukturalnych i linków do Wikipedii / Wikidata (1.4.0), **TF-IDF vs do 10 stron konkurencji** (1.4.0), kopiowanie jako Markdown |
| Linki i obrazy | wewnętrzne / zewnętrzne / niecrawlowalne, pseudo-linki, ogólnikowe anchory, zduplikowane cele linków, statusy linków, obrazy (alt, wymiary, waga, lazy-loading) |
| Dane strukturalne | JSON-LD, Microdata, RDFa; walidacja 20 typów wyników rozszerzonych ze słownikiem schema.org (reguły przejrzane 2026-12-22, w 1.6.0 zaktualizowane pola zalecane Product, Merchant listing, Event, VideoObject i Review; FAQ, HowTo, ClaimReview, SpecialAnnouncement oznaczone jako wycofane); karty, makiety Google, graf `@id`, zgodność z treścią |
| Indeksacja i HTTP | werdykt indeksowalności per bot, meta robots vs `X-Robots-Tag` vs surowy HTML, tester robots.txt (RFC 9309) z **jedną tabelą botów** w grupach: wyszukiwarki / wyszukiwanie AI / na żądanie / trenowanie (1.6.0), sitemapy, **hreflang** ze spójnością języka strony, `xhtml:link` z mapy witryny i macierzą zwrotności (1.6.0), **gotowość na AI**: trzy decyzje i sygnały cytowalności ze źródłem, bez oceny (1.6.0), `llms.txt` (tylko informacyjnie), łańcuch przekierowań (tryb zaawansowany), lista URL (do 500 adresów) |
| SERP (1.4.0) | numeracja wyników organicznych Google na stronie, eksport TOP N, „Wyślij do listy URL / TF-IDF”, podobne pytania (PAA), podobne wyszukiwania, domeny źródeł przeglądu od AI — tylko z otwartej karty, bez żądań i kliknięć |
| Wydajność i zasoby | LCP, CLS, INP, FCP, TTFB z atrybucją (web-vitals), **rozbicie LCP i wskazówki dla elementu LCP** (1.6.0), zasoby wg typu, 1st / 3rd party, budżety, wodospad, linki do PageSpeed Insights i CrUX Vis |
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
- **Linki zewnętrzne otwierają się tylko po kliknięciu** (PageSpeed Insights, CrUX Vis, Rich Results Test, dokumentacja — od 1.4.1 także strony dokumentacji crawlerów dostawców botów AI w widoku Indeksacja, od 1.6.0 linki do oficjalnej dokumentacji w raporcie dla developera i strona Google o kontrolkach treści w funkcjach AI w karcie gotowości na AI). Wtyczka sama tych stron nie pobiera.
- Eksporty zapisywane lokalnie; HAR domyślnie z redakcją; wartości ciasteczek nigdy w `storage.local`.
- Pełna polityka (PL/EN, oświadczenie Limited Use dla Chrome Web Store): [docs/PRIVACY.md](docs/PRIVACY.md).

### Moduł Prywatność / RODO — to nie jest porada prawna

Moduł Prywatność / RODO to **narzędzie do pomiaru technicznego**. Jego wyniki („Fakt”, „Ryzyko”, „Wskazówka”) opisują to, co przeglądarka zaobserwowała na stronie; **nie są poradą prawną** i nie rozstrzygają, czy serwis jest zgodny z RODO lub prawem telekomunikacyjnym. Reguły nie przeszły weryfikacji prawnej. Przed decyzjami prawnymi skonsultuj się z prawnikiem lub inspektorem ochrony danych.

### Poza zakresem

Scrapowanie i ekstrakcja danych, crawling / spider, link score, przepisy, harmonogramy i paginacja świadomie nie należą do Ion SEO — wtyczka analizuje **bieżącą stronę**. Uprawnienie `debugger` nie jest używane.

### Rozwój

```bash
npm ci                           # tylko jsdom (testy)
npm test                         # ponad 2400 testów jednostkowych i integracyjnych w jsdom
node scripts/build-locales.js    # po zmianie nazwy/opisu w shared/strings.js
./scripts/build-zip.sh           # dist/ion-seo-v<wersja>.zip (sprawdza _locales i zawartość paczki)
```

CI (GitHub Actions) uruchamia `npm test` na Node 22 i 24. Weryfikacja w prawdziwym Chromium (`scripts/verify-chromium.js`, Playwright) — lokalnie, instrukcja w nagłówku skryptu. Współpraca: [CONTRIBUTING.md](CONTRIBUTING.md) · bezpieczeństwo: [SECURITY.md](SECURITY.md) · roadmapa: [ROADMAP.md](ROADMAP.md) · decyzje: [docs/DECYZJE.md](docs/DECYZJE.md).

### Polecane: IonScrape

Potrzebujesz scrapowania lub ekstrakcji danych? Sprawdź **IonScrape** — osobną wtyczkę: [ion301.com](https://ion301.com/?utm_source=github&utm_medium=readme&utm_campaign=ion-seo).

### Licencja

[MIT](LICENSE) © 2026 Ion SEO contributors — **licencja MIT obejmuje wyłącznie kod**. **Nazwa i logo ion301** (`assets/brand/` oraz kopia logo w `shared/export/reportHtml.js`) i zdjęcie autora **nie są** na MIT: pozostają własnością właściciela (ion301.com), wszelkie prawa zastrzeżone — w forku lub redystrybucji usuń je albo zastąp własnymi (uwaga na końcu [LICENSE](LICENSE)). Komponenty zewnętrzne: [THIRD-PARTY.md](THIRD-PARTY.md) — dołączony **słownik schema.org ma osobną licencję CC BY-SA 3.0**.

---

<p align="center"><a href="https://buymeacoffee.com/m.slawinski">Buy me a coffee ☕</a></p>
