# Ion SEO — zakładka „Privacy practices” (gotowe do wklejenia)

Formularz CWS jest po angielsku, więc teksty do wklejenia są po angielsku; pod każdym krótkie objaśnienie PL. Pola wg dokumentacji „Fill out the privacy fields” (sprawdzone 2026-12-20): single purpose, permission justification (osobno dla każdego uprawnienia z manifestu), remote code, data usage (typy danych + certyfikacje), privacy policy URL. Dokumentacja nie podaje limitów znaków — teksty są krótkie (≤ 1000 znaków każdy) [W: limit sprawdzić w formularzu].

## Single purpose

> Ion SEO is a technical SEO audit of the web page open in the current tab, shown in Chrome's side panel: on-page elements, indexability, structured data, server-side vs client-side rendering, which network requests filled page content, and the page's own resources, cache policy, cookies, HAR recordings and privacy signals (consent platform, trackers) as they affect SEO, performance and privacy.

PL: jeden cel = techniczny audyt SEO bieżącej strony w panelu bocznym; zasoby, cache i ciasteczka (v1.1.0) oraz HAR i Prywatność / RODO (v1.2.0–1.3.0) są częścią tego audytu (wydajność i prywatność strony), wszystkie funkcje (eksport, PPM, audyt) służą temu celowi. Ryzyko: recenzent może uznać zarządzanie ciasteczkami za osobny cel — patrz plan B (D-118).

## Permission justification

**storage**
> Stores the user's settings, the list of domains the user approved, custom audit rules and optional analysis snapshots and a local usage-day counter for the rating reminder locally (chrome.storage.local), and per-tab panel state and AJAX recordings for the browser session (chrome.storage.session). Nothing is synced or sent anywhere.

**activeTab**
> Gives one-time access to the current tab only after the user clicks the toolbar icon or a context menu item, so the page can be analysed without any persistent host access.

**scripting**
> Injects the extension's own bundled analysis, overlay and element-picker scripts into the tab the user is analysing (activeTab or a domain the user approved). For the optional AJAX map, it injects bundled scripts into the page's main world only while the user observes or records, to log requests the page itself makes; for “Reload with recording” it registers these scripts dynamically for the approved domain for a single reload and unregisters them immediately. No remote code is injected.

**downloads**
> Saves exports the user requests (CSV, JSON, XLSX, Markdown, HTML report, HAR file — redacted by default) to the Downloads folder.

**sidePanel**
> Displays the analysis results in Chrome's side panel next to the analysed page.

**contextMenus**
> Adds the “Ion SEO” right-click menu (analyse page, SSR vs CSR for this element, where this element comes from, check this link/image, n-grams from the selection) and, since v1.8.0, optional quick actions in the toolbar icon's right-click menu that the user can change in the settings (since v1.8.1 a few are on by default; no permission is requested until an item is used): a “Show on page” submenu that only reads the current tab's DOM and draws outlines on it, and reload without cache, clear this site's cache, cookies or storage, unregister its Service Workers, disable JS on this tab, open PageSpeed Insights or CrUX Vis for this page. Each acts only on the current tab's site; data-clearing actions ask for a second click by default.

**Host permissions — optional_host_permissions `http://*/*`, `https://*/*`**
> Optional and never granted at install. The user grants access to one specific domain in Chrome's native permission prompt (e.g. “Allow permanently” for the site being analysed, or a sitemap/canonical target on another domain). It lets the extension re-analyse that site after navigation and run user-initiated checks on it. The user can revoke each domain in the extension's settings or in chrome://extensions. The broad pattern exists only because the domain is not known in advance. Since v1.8.0 the “Turn on full capabilities” button in the side panel asks, in the same single Chrome prompt as webRequest, for the domain of the current tab only (http/https, with and without www) — never for all sites.

**webRequest (optional_permissions)**
> Optional, off by default, requested only when the user turns on “Advanced mode” in the settings or clicks “Turn on full capabilities” (a card shown once on first run in the side panel, with a “Skip for now” button, and the same button in the settings; v1.8.0). Used only to observe responses of navigations and user-triggered link traces on domains the user approved, to show the full redirect chain (status codes and Location of each hop), and — only for a tab the user arms by clicking “Reload with recording (HAR)” or “Read headers of all resources”, for that single reload — to read request and response headers of that tab's requests on approved domains for a HAR file and the cache-policy audit. No blocking, no modification, no extraHeaders (so no Cookie / Set-Cookie), no request or response bodies; values of sensitive headers (Authorization, tokens, keys) are replaced with “[redacted]” as soon as they are recorded, and the data stays in session storage until the panel collects it. Turning the mode off removes the permission.

**cookies (optional_permissions, v1.1.0)**
> Optional, off by default, requested only when the user clicks “Enable full cookie access” in the Cookies tab (or in the settings). Lists the cookies of the site open in the current tab (only domains the user approved) with their attributes (Secure, HttpOnly, SameSite, expiry, size) to audit cookie security and size and to classify them locally (necessary / analytics / marketing). On the user's explicit, confirmed command it deletes, edits or restores cookies of that site only (e.g. to test the page as a first-time visitor); an undo copy is kept only in session storage. Cookie values are masked in the UI, never logged, never stored persistently and never transmitted. Turning it off removes the permission.

**browsingData (optional_permissions, v1.1.0)**
> Optional, off by default, requested only when the user clicks “Enable data clearing” in the Cache tab (or in the settings). Clears the HTTP cache and site storage only for the origin of the current tab (browsingData.remove with `origins` set to that single origin), always after an explicit confirmation, to measure a cold start and test the page as a new visitor. It never clears history or data of other sites. Turning it off removes the permission.

**declarativeNetRequestWithHostAccess (optional_permissions, v1.1.0)**
> Optional, off by default, requested only when the user clicks “Disable JS on this tab” in the Tools tab. Adds one session-scoped rule for that single tab that appends a `Content-Security-Policy: script-src 'none'` response header on a domain the user approved, so the user can see how the page works without JavaScript (an SEO check). This feature blocks and redirects nothing and reads no content. The rule is removed when the user turns it off, closes the tab or restarts the browser; turning the permission off removes all rules first. Since v1.4.0 the same optional permission is also requested when the user picks a bot User-Agent (Googlebot / Bingbot / GPTBot) for the “as a bot” download in the SSR vs CSR tab: one session rule sets the `User-Agent` header (and removes `Sec-CH-UA*`) only for that single request initiated by the extension itself (`initiatorDomains` = the extension id) to the approved host, and is removed immediately after the download. Page requests and other tabs are not affected.

Since v1.10.0 the same optional permission powers the opt-in “tracker blocking” feature (off by default): dynamic `block` rules for a fixed list of analytics, tag manager, ad pixel and session-recording domains shipped in the package, limited to the sites the user lists (or all sites if the user chooses that mode). Host access is requested in a user gesture for the listed sites plus the tracker domains, or for all sites in the “everywhere” mode. No request is read, redirected or modified; no remote rules.

PL: `webRequest`, `cookies`, `browsingData`, `declarativeNetRequestWithHostAccess` i hosty są opcjonalne — CWS i tak pyta o uzasadnienie, bo są w manifeście. v1.8.0: szybkie akcje używają tych samych opcjonalnych uprawnień (o brakujące prosi strona Ustawień w geście kliknięcia, nie service worker); karta „Włącz pełne możliwości” prosi o `webRequest` i domenę bieżącej karty w jednym oknie Chrome — bez nowych wpisów w manifeście.

## Remote code

Wybór: **No, I am not using remote code.**

> All JavaScript is bundled in the package (CSP script-src 'self'). The extension does not load or evaluate code from any server; libraries (SheetJS, Readability, Turndown, web-vitals) and the schema.org vocabulary are vendored in the package. When the user asks for it, the extension downloads a technology fingerprint database (JSON data only, enthec/webappanalyzer, pinned commit) from raw.githubusercontent.com; it is used as match patterns and never evaluated as code.

## Data usage

Typy danych do zaznaczenia: **Website content** i **Web browsing activity**. Ion SEO niczego nie wysyła, ale FAQ polityki danych CWS (sprawdzone 2026-12-20) wymaga ujawnienia także danych **przetwarzanych lub przechowywanych lokalnie** („Extensions are required to disclose how they handle user data, even when data is processed or stored locally”); treść analizowanej strony i adresy (URL karty, żądania strony w mapie AJAX, migawki) są takimi danymi (D-98, wariant zachowawczy).

Opis do pola (jeśli formularz o niego prosi):

> Website content and web browsing activity (URL of the analysed tab, page HTML/DOM, the page's own network requests when the user records the AJAX map) are processed locally in the browser only to show the SEO analysis. Settings and optional snapshots are kept in chrome.storage on the device; per-tab data is in session storage and is cleared when the tab is closed. Nothing is transmitted to the developer or any third party.

**v1.1.0 — dodatkowo zaznaczyć „Authentication information”** (wariant zachowawczy, D-118): z opcjonalnym `cookies` wtyczka odczytuje lokalnie ciasteczka strony, a te mogą być identyfikatorami sesji. Opis: „Cookies of the analysed site (which may include session identifiers) are read locally only when the user enables the optional cookies permission, shown masked, and never transmitted or stored persistently.”

**v1.2.0 — bez nowych uprawnień i typów danych poza jednym zachowawczym dopiskiem (D-131):** HAR (nagłówki i adresy żądań strony, lokalnie, plik zapisywany z redakcją), moduł Prywatność / RODO (DOM, Resource Timing, nazwy ciasteczek bez wartości, formularze bez wartości pól, jedno pobranie polityki prywatności tej samej domeny na kliknięcie) mieszczą się w „Website content” i „Web browsing activity”. **Zaznaczyć dodatkowo „User activity”** (wariant zachowawczy): „Zasoby przed zgodą” odczytują z Performance API czas i typ pierwszej interakcji z kartą (wpis Event Timing `first-input`, np. „pointerdown” po 1,2 s — bez współrzędnych, celu i klawiszy), a mapa AJAX / HAR obserwują żądania sieciowe strony (definicja CWS wymienia „network monitoring”). Opis: „The timestamp and type of the first interaction with the analysed page (from the browser's Performance API, no coordinates, targets or keys) and the page's own network requests during a user-started recording are processed locally to show the analysis and are never transmitted.” Decyzja ostateczna — właściciel przy wypełnianiu formularza.

**v1.3.0 — bez nowych uprawnień i bez nowych typów danych (D-136):** ocena banera mierzy wygląd przycisków banera (wymiary, kolory — treść strony), test zgód porównuje w pamięci panelu hosty i czasy żądań strony, **nazwy** ciasteczek i kluczy Web Storage oraz sygnały Consent Mode (wszystko w „Website content” / „Web browsing activity”; ciasteczka przez już opisane opcjonalne `cookies`), decyzję w banerze podejmuje użytkownik. Migawki RODO w `chrome.storage.local` (≤ 30) to skrót bez wartości ciasteczek, pól formularzy i pełnych adresów żądań. Nic nie jest wysyłane. „User activity” z v1.2.0 nadal do potwierdzenia przez właściciela.

**v1.8.0 — bez nowych uprawnień i typów danych (D-276):** plakietka na ikonie domyślnie włączona (krótkie kody liczone lokalnie, `storage.session`, wyłączana w Ustawieniach); karta „Włącz pełne możliwości” (decyzja „pomiń” zapisana jako flaga w `storage.local`); szybkie akcje w menu ikony (lista wybranych w ustawieniach; „Otwórz PageSpeed Insights / CrUX Vis” wysyła adres lub origin karty do Google dopiero po kliknięciu — jak dotychczasowe linki w panelu).

Nie zaznaczać: dane osobowe identyfikujące, zdrowotne, finansowe, komunikacja, lokalizacja — wtyczka ich nie zbiera (kliknięć, ruchów myszy i naciśnięć klawiszy nie rejestruje; zob. dopisek v1.2.0 o „User activity”). Ciała odpowiedzi w nagraniu mapy AJAX mogą zawierać dowolne dane strony; mieszczą się w „Website content” (lokalnie, sesja, opcjonalnie wyłączane).

Certyfikacje (zaznaczyć wszystkie trzy):
- [x] I do not sell or transfer user data to third parties, outside of the approved use cases.
- [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes.

## Privacy policy URL

Adres publicznej wersji `docs/PRIVACY.md` — **do uzupełnienia po publikacji przez właściciela** (np. podstrona ion301.com). Polityka zawiera wymagane oświadczenie o zgodności z Limited Use (sekcja 6 / 6).
