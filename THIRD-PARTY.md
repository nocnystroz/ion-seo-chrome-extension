# Komponenty zewnętrzne / Third-party components

> **Uwaga licencyjna / License note:** słownik schema.org (`shared/seo/schemaorgVocab.js`) jest utworem zależnym od danych schema.org i ma **osobną licencję CC BY-SA 3.0** (nie MIT). Reszta kodu Ion SEO jest na MIT ([LICENSE](LICENSE)).
> The schema.org vocabulary file (`shared/seo/schemaorgVocab.js`) is a derivative of schema.org data and is licensed **separately under CC BY-SA 3.0** (not MIT). The rest of Ion SEO is MIT ([LICENSE](LICENSE)).

> **Logo i znaki ion301 / ion301 brand assets (v1.4.2):** nazwa i logo ion301 (`assets/brand/ion301-logo.svg`, `assets/brand/ion301-logo-plate.svg` oraz kopia ścieżek logo w `shared/export/reportHtml.js` — `BRAND_LOGO`) **nie są objęte licencją MIT**. Pozostają własnością właściciela (ion301.com), wszelkie prawa zastrzeżone; to samo dotyczy zdjęcia autora `assets/michael_small.webp`. W forku lub redystrybucji usuń je albo zastąp własnymi. Źródło logo: plik `https://ion301.com/ion301-brand/logo-ciemne-tlo.svg` (pobrany 2026-12-22, SHA-256 `97fd0ce0…3794d`), oczyszczony białą listą (tylko `svg` / `path`, atrybuty `viewBox`, `fill`, `d`; bez skryptów, styli, odnośników i zasobów zewnętrznych); wariant „tabliczka” = te same ścieżki na prostokącie w kolorze marki #08351A (bez zmiany kształtu ani barw znaku).
> The ion301 name and logo (`assets/brand/*`, and the logo paths copied into `shared/export/reportHtml.js` as `BRAND_LOGO`) are **not covered by the MIT License**; they remain the property of their owner (ion301.com), all rights reserved — as does the author's photo `assets/michael_small.webp`. Remove or replace them in forks and redistributions.

Ion SEO (licencja MIT, plik [LICENSE](LICENSE)) zawiera poniższe komponenty innych autorów. Wszystkie są dołączone lokalnie w paczce: wtyczka sama niczego nie pobiera w trakcie działania (jedyny wyjątek — opcjonalna baza technologii pobierana na Twoje kliknięcie, opisana niżej). Pełne teksty licencji leżą obok plików w `lib/`.

Ion SEO (MIT, see [LICENSE](LICENSE)) bundles the third-party components below. All of them ship inside the package; nothing is downloaded at runtime, except the optional technology database you request (below). Full license texts sit next to the files in `lib/`.

| Komponent | Wersja | Plik w paczce | Licencja | Tekst licencji | Prawa autorskie | Źródło | Użycie w Ion SEO |
|---|---|---|---|---|---|---|---|
| SheetJS Community Edition | 0.20.3 | `lib/xlsx.full.min.js` | Apache-2.0 | `lib/XLSX-LICENSE` | (C) 2013-present SheetJS LLC | https://sheetjs.com, https://git.sheetjs.com/sheetjs/sheetjs | eksport XLSX (panel) |
| @mozilla/readability | 0.6.0 | `lib/readability.min.js` | Apache-2.0 | `lib/READABILITY-LICENSE` | Copyright (c) 2010 Arc90 Inc, Mozilla | https://github.com/mozilla/readability | „Kopiuj jako Markdown”: wybór treści głównej |
| Turndown | 7.2.5 | `lib/turndown.min.js` | MIT | `lib/TURNDOWN-LICENSE` | Copyright (c) 2017 Dom Christie | https://github.com/mixmark-io/turndown | HTML → Markdown |
| turndown-plugin-gfm | 1.0.2 | `lib/turndown-plugin-gfm.min.js` | MIT | `lib/TURNDOWN-PLUGIN-GFM-LICENSE` | Copyright (c) 2017 Dom Christie | https://github.com/mixmark-io/turndown-plugin-gfm | tabele GFM w Markdown |
| web-vitals (build attribution, IIFE) | 6.2.3 | `lib/web-vitals.attribution.iife.js` | Apache-2.0 | `lib/WEB-VITALS-LICENSE` | Copyright Google LLC | https://github.com/GoogleChrome/web-vitals | zakładka Wydajność (wstrzykiwany do karty dopiero po jej otwarciu) |
| Słownik schema.org (dane) | 30.1 | `shared/seo/schemaorgVocab.js` | CC BY-SA 3.0 | https://creativecommons.org/licenses/by-sa/3.0/ | schema.org (sponsorzy: Google, Microsoft, Yahoo, Yandex) | https://schema.org/docs/developers.html | walidacja danych strukturalnych (typy, właściwości, zakresy, enumeracje) |

## Modyfikacje / Modifications

- Każdy plik w `lib/` ma na początku dodany jednowierszowy baner (`/*! nazwa wersja | licencja | … */`) ze wskazaniem pliku licencji. Kod bibliotek nie był zmieniany.
- `readability.min.js`, `turndown*.min.js` — zminifikowane buildy przeniesione z IonScrape (`IonScrape/lib`) bez zmiany wersji (DECYZJE D-33).
- `web-vitals.attribution.iife.js` — oficjalny build z pakietu npm, usunięty wyłącznie komentarz `sourceMappingURL` (D-64).
- `xlsx.full.min.js` — oficjalny build 0.20.3 z cdn.sheetjs.com (v1.6.2, WK-14; wcześniej 0.18.5 z IonScrape — wersje przed 0.19.3 / 0.20.2 mają publiczne CVE-2023-30533 i CVE-2024-22363, dotyczące parsowania plików; Ion SEO plików XLSX nie odczytuje, wyłącznie zapisuje, a test statyczny pilnuje braku `XLSX.read` / `readFile`). Pełny skrót SHA-256 pliku przed dodaniem banera: `cc015130aa8521e7f088f88898eba949ccdcbfb38df0bd129b44b7273c3a6f41`.
- `shared/seo/schemaorgVocab.js` — **utwór zależny** od słownika schema.org: wyciąg typów, nadtypów, `domainIncludes`, `rangeIncludes` i enumeracji, wygenerowany skryptem `scripts/build-schemaorg-vocab.js` z oficjalnego pliku JSON-LD. Zgodnie z CC BY-SA 3.0 ten plik (dane) jest udostępniany na tej samej licencji; reszta Ion SEO pozostaje na MIT.

## Dane pobierane na życzenie / Data downloaded on request

**enthec/webappanalyzer** — baza wzorców technologii, licencja **GPL-3.0**, https://github.com/enthec/webappanalyzer, przypięty commit `1cef33b393b9f120abc7a6fa15c71c74a3b9ff49`. **Nie ma jej w repozytorium ani w paczce Ion SEO i nie jest jej częścią.** Po kliknięciu pobiera ją przeglądarka użytkownika prosto z raw.githubusercontent.com i zapisuje w `chrome.storage.local` (bez ikon; tylko pola używane do dopasowania); można ją usunąć. Własne reguły (`shared/seo/techRules.js`, MIT) i silnik dopasowań powstały niezależnie.

**enthec/webappanalyzer** — technology fingerprint database, **GPL-3.0**, pinned commit above. **Not included in this repository or package.** Downloaded by the user's browser from GitHub only on request, stored locally, removable.

## Czego nie ma w paczce

- Kodu rozszerzenia Web Developer (GPL) ani innych wtyczek SEO — funkcje napisano od zera (03-PLAN, ryzyko R12).
- Zależności npm runtime: `node_modules/` (tylko `jsdom` do testów) nie trafia do paczki.
- Pliku NOTICE: w chwili wendorowania żadna z bibliotek Apache-2.0 nie dołączała pliku NOTICE do dystrybuowanych buildów [W — do ponownego sprawdzenia przy aktualizacji wersji].

## Kod przeniesiony z IonScrape

Moduły oznaczone w nagłówku „Źródło: IonScrape” (m.in. `content/overlay.js`, `content/selectorEngine.js`, `shared/layout.js`, `shared/export/*`, `scripts/build-zip.sh`) pochodzą z projektu IonScrape tego samego autora i są objęte tą samą licencją MIT.
