# Contributing / Współpraca

**EN.** Thanks for your interest! Ground rules of the project:

- **100% local** — no servers, telemetry, analytics or remote code. Network requests only after an explicit user click (or an opt-in setting) and only to the analysed site / URLs the user checks.
- **Minimal permissions** — new permissions may only be *optional* (`optional_permissions`), requested in a user gesture. `tests/manifest.test.js` enforces this.
- **Destructive actions require confirmation** (clearing data, deleting cookies, removing snapshots).
- Page data is rendered as text (`textContent`), never as HTML.
- **Brand assets** — the ion301 name and logo (`assets/brand/`, `BRAND_LOGO` in `shared/export/reportHtml.js`) are not MIT-licensed (see [LICENSE](LICENSE)); do not modify them, and never load images, fonts or styles from the network. Brand colours must not replace state colours (OK / warning / error) — `tests/brand.test.js` checks WCAG AA contrast in both themes.
- Plain JavaScript (classic scripts on `window.IonSEO` / `window.IonPanel`), no bundler. UI strings live only in `shared/strings.js` (PL + EN, same keys).

Workflow: `npm ci` → change → `npm test` (all green) → if you changed the extension name or description: `node scripts/build-locales.js`. For changes touching real browser behaviour, run `scripts/verify-chromium.js` (instructions in its header). Describe the change and the reasoning in the pull request; larger design choices are recorded in `docs/DECYZJE.md`.

**PL.** Dziękujemy za zainteresowanie! Zasady projektu: 100% lokalnie (bez serwerów, telemetrii i zdalnego kodu; żądania tylko po kliknięciu użytkownika), minimalne uprawnienia (nowe wyłącznie jako opcjonalne, prośba w geście — pilnuje `tests/manifest.test.js`), operacje destrukcyjne zawsze z potwierdzeniem, dane strony wyświetlane wyłącznie jako tekst, czysty JavaScript bez bundlera, napisy tylko w `shared/strings.js` (PL i EN). Przed pull requestem: `npm test` na zielono; przy zmianach zachowania w przeglądarce — `scripts/verify-chromium.js`. Większe decyzje projektowe dopisz do `docs/DECYZJE.md`.

Scope note / zakres: scraping, crawling and data extraction are out of scope (see README) — PRs adding them will not be merged. / Scrapowanie, crawling i ekstrakcja danych są poza zakresem.
