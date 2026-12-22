# 01 — Przegląd funkcji: wtyczka Chrome „Ion SEO" (Manifest V3)

> Wersja dokumentu: 0.2 (2026-12-20) · Status: propozycja do akceptacji
> Powiązane: [../ROADMAP.md](../ROADMAP.md) (główna roadmapa), [02-ROADMAP.md](02-ROADMAP.md) (rozszerzenie), [03-PLAN-WDROZENIA.md](03-PLAN-WDROZENIA.md)
> Wzorzec techniczny i UX: wtyczka **IonScrape** tego samego autora (osobne repozytorium).

## 0. Cel, zasady i konwencje

**Cel produktu (single purpose dla Chrome Web Store):** analiza SEO bieżącej strony w panelu bocznym. Zakres: on-page, indeksowalność, nagłówki HTTP, treść (n-gramy), dane strukturalne i wydajność. Wyróżnik: **SSR vs CSR** per element oraz **mapa AJAX** (które żądanie wypełniło dany element).

**Zasady nadrzędne (jak w IonScrape):**
- **100% lokalnie.** Zero serwerów, kont i telemetrii.
- **Minimalne uprawnienia.** `permissions: [storage, activeTab, scripting, downloads, sidePanel, contextMenus]` + `optional_host_permissions: ["http://*/*", "https://*/*"]` z jawną zgodą per domena (`shared/permissions.js`). **Bez stałych `host_permissions`, bez statycznych `content_scripts`.**
- **`debugger` i `webRequest` nie występują w trybie podstawowym.** Mogą pojawić się wyłącznie jako `optional_permissions` w **trybie zaawansowanym**, który użytkownik świadomie włącza w Ustawieniach (rozdz. 6.10).
- **Wyjątki sieciowe tylko na kliknięcie** (wzór: przycisk „Otwórz w r.jina.ai" w IonScrape). Lista wyjątków jest w rozdz. 7.2. Każdy z nich jest opisany w README → Prywatność.

### Oznaczenia źródeł

| Znacznik | Znaczenie |
|---|---|
| **[P]** | Potwierdzone w źródle przeczytanym podczas tego badania (rozdz. 8) |
| **[P?]** | Źródła sprzeczne albo opis tylko marketingowy |
| **[W]** | Znane z dokumentacji i praktyki, ale **nie zweryfikowane w tej sesji** (strony chrispederick.com i screamingfrog.co.uk zwróciły 403). Do sprawdzenia w Sprincie 0 lub w spike'u modułu |
| **[Z]** | Moje założenie albo pomysł; funkcji nie ma w źródłach inspiracji |
| **[IS]** | Rozwiązanie już działające w IonScrape (do przeniesienia, ta sama licencja MIT i ten sam autor) |

Skróty narzędzi: **WD** = Web Developer, **LRT** = Link Redirect Trace, **SQ** = SEOquake, **SA** = SiteAnalyzer SEO Tools, **SF** = Screaming Frog SEO Spider.

**Skale.** Wartość 1–5 (5 = „używam przy każdym audycie"). Koszt dla jednej osoby z Claude Code, razem z testami jsdom: **S** ≤ 8 h · **M** 8–24 h · **L** 24–60 h · **XL** > 60 h.

**Kolumna „Dostęp".** **AT** = wystarczy gest `activeTab` (kliknięcie ikony lub pozycji PPM). **ZD** = wymaga zgody na domenę (optional host permission). **ZD+** = wymaga zgody na inne domeny (np. cele linków). **ADV** = tylko tryb zaawansowany (`webRequest`/`debugger`).

### Moduły (prefiksy ID wspólne dla 3 dokumentów i nazw plików)

| Prefiks | Moduł | Plik panelu (`popup/modules/`) | Content script |
|---|---|---|---|
| UI | Powłoka: panel boczny, ⤢, menu PPM, bramka prywatności | `core.js`, `menuActions.js` | — |
| PCK | Wskazywanie elementu i zaznaczenie tekstu | `pickStep.js`, `selectionStep.js` | `overlay.js`, `selectorEngine.js`, `selection.js` |
| OVR | Przegląd strony | `overview.js` | `pageScan.js` |
| HDR | Nagłówki | `headings.js` | `pageScan.js`, `highlighter.js` |
| LNK | Linki | `links.js` | `pageScan.js` |
| IMG | Obrazy | `images.js` | `pageScan.js` |
| SCH/SOC | Dane strukturalne / Social | `schema.js` | `pageScan.js` |
| HTTP | Nagłówki HTTP i przekierowania | `http.js` | `rawFetch.js` |
| IDX | Indeksowalność i dyrektywy | `indexing.js` | `rawFetch.js` |
| CNT | Treść (n-gramy, statystyki) | `content.js` | `pageScan.js` |
| **SSR** | **SSR vs CSR** | **`render.js`** | **`rawFetch.js`, `mutationLog.js`, `highlighter.js`** |
| **NET** | **Mapa AJAX** | **`network.js`** | **`main/netHook.js` (MAIN), `mutationLog.js`** |
| CWV | Wydajność | `perf.js` | `cwv.js` + `lib/web-vitals` |
| DEV | Narzędzia (inspiracja WD) | `tools.js` | `devTools.js` |
| SERP | Narzędzia SERP | `serp.js` | `serpScan.js` |
| CRL | Lista URL / mini-crawler | `batch.js` | — (fetch z panelu) |
| EXP | Eksport i raporty | `report.js` + `shared/export/*` | — |
| A11Y | Dostępność | `a11y.js` | — |
| CFG | Ustawienia | `options/` | — |

---

## Status wdrożenia (v1.6.0, stan 2026-12-22; v1.6.0 = AEO i hreflang F-IDX-07 i rozszerzenia F-IDX-02 / F-IDX-06 / F-CWV-01 / F-SCH-02 / F-EXP-03; v1.5.1 = podpowiedzi F-UI-07; v1.4.2 = branding, v1.4.3 = konfigurowalny Przegląd F-OVR-06, v1.5.0 = raport i porównanie F-OVR-07, F-EXP-06, F-EXP-07)

Legenda: ✅ wdrożone (wersja) · 🟡 częściowo (czego brak — w uwagach) · 📋 nie wdrożone, w „Pomysłach” ROADMAP · ⛔ poza zakresem (D-94). Razem 103 funkcje z tabeli głównej: **✅ 97 · 🟡 0 · 📋 0 · ⛔ 6** (stan v1.6.0 — doszła F-IDX-07 „sygnały cytowalności i ekstrahowalności”; v1.5.1 — F-UI-07 „podpowiedzi elementów klikalnych”; v1.5.0 — doszły F-OVR-07 „Pełny audyt”, F-EXP-06 szablony raportu „Dla klienta” / „Dla developera”, F-EXP-07 porównanie przed / po i dwóch adresów; v1.4.3 — F-OVR-06 „konfigurowalny Przegląd”; v1.4.0: 97 funkcji, ✅ 91; v1.0.0: ✅ 81 · 🟡 3 · 📋 9 · ⛔ 4 — v1.4.0 domknęła 3 × 🟡 i 7 × 📋, a 2 × 📋 z trybem `debugger` przeszły do ⛔, D-148) — plus grupy rozszerzeń: F-RES/F-CCH/F-CKI/F-HAR (docs/04, 22 funkcje — ✅ wszystkie od v1.2.0) i F-GDPR (docs/05, 10 funkcji — ✅ wszystkie: 6 w v1.2.0, 4 w v1.3.0). Nawigacja panelu od v1.2.0 wyłącznie przez menu narzędzi i podzakładki (tryb „Zakładki” usunięty, D-122). „Wdrożone” = kod + testy jsdom i Chromium; ścieżki wymagające prawdziwego Chrome (okno zgody, PPM, panel boczny) czekają na [ręczną listę kontrolną](RECZNA-LISTA-KONTROLNA.md).

| ID | Status | Wersja | Uwagi |
|---|---|---|---|
| F-UI-01 | ✅ | 0.1.0 |  |
| F-UI-02 | ✅ | 0.1.0 |  |
| F-UI-03 | ✅ | 0.1.0 |  |
| F-UI-04 | ✅ | 0.1.0 |  |
| F-UI-05 | ✅ | 0.1.0 |  |
| F-UI-06 | ✅ | 0.1.0 |  |
| F-UI-07 | ✅ | 1.5.1 | nowa: podpowiedzi (tooltipy) wszystkich elementów klikalnych panelu, pełnej karty, Ustawień i strony raportu — mysz i klawiatura, Esc, bez dotyku, PL / EN; test pokrycia (D-191…D-195) |
| F-PCK-01 | ✅ | 0.1.0 |  |
| F-PCK-02 | ✅ | 0.1.0 |  |
| F-PCK-03 | ✅ | 0.1.0 |  |
| F-PCK-04 | ✅ | 0.1.1 |  |
| F-PCK-05 | ✅ | 0.1.4 |  |
| F-PCK-06 | ✅ | 0.1.4 |  |
| F-OVR-01 | ✅ | 0.1.1 |  |
| F-OVR-02 | ✅ | 0.1.3 / 1.4.1 | pełny werdykt wymaga robots.txt i ponownego pobrania; od 1.4.1 status HTTP nawigacji (Navigation Timing) już w pierwszej analizie, „soft 404 przy statusie 200” tylko przy znanym 200 (D-153) |
| F-OVR-03 | ✅ | 0.1.1 |  |
| F-OVR-04 | ✅ | 0.1.1 |  |
| F-OVR-05 | ✅ | 0.5.0 / 1.4.1 / 1.5.0 | ~70 reguł + profile; od 1.4.1 pokrycie „sprawdzono N z M reguł”, domyślny filtr „Błędy i ostrzeżenia”, waga w podpowiedzi (D-154, D-156); od 1.5.0 nazwy reguł jako problemy, „dlaczego” i „co zrobić” dla każdej reguły (D-172), „Do poprawy” jedyną listą w Przeglądzie z filtrem (D-178) |
| F-OVR-07 | ✅ | 1.5.0 | nowa: „Pełny audyt” jednym kliknięciem — HTTP + robots.txt, SSR vs CSR, wydajność, zasoby; tylko domena karty, lista żądań przed kliknięciem, „Anuluj” (D-176, D-177) |
| F-OVR-06 | ✅ | 1.4.3 | nowa (zlecenie właściciela): konfigurowalny Przegląd — 13 elementów, pokaż / ukryj / kolejność (przeciąganie + ↑ ↓), zestawy, Ustawienia → Przegląd; ukryte nie liczą danych; pasek krytyczny przy ukrytej indeksowalności (D-166…D-170) |
| F-HDR-01 | ✅ | 0.1.1 |  |
| F-HDR-02 | ✅ | 0.1.1 |  |
| F-HDR-03 | ✅ | 0.1.1 |  |
| F-HDR-04 | ✅ | 0.2.0 |  |
| F-LNK-01 | ✅ | 0.1.2 |  |
| F-LNK-02 | ✅ | 0.4.0 |  |
| F-LNK-03 | ✅ | 0.1.2 |  |
| F-LNK-04 | ✅ | 0.1.2 |  |
| F-LNK-05 | ✅ | 0.1.2 |  |
| F-LNK-06 | ⛔ | — | poza zakresem (D-94, D-148): link score wymaga grafu linków całego serwisu, czyli crawlera — tego Ion SEO świadomie nie robi |
| F-LNK-07 | ✅ | 0.1.2 / 1.4.1 | od 1.4.1 domyślnie grupy z flagą, typowe powtórzenia menu / stopki jednym zdaniem (D-156) |
| F-IMG-01 | ✅ | 0.1.2 |  |
| F-IMG-02 | ✅ | 0.1.2 / 1.5.0 | od 1.5.0 tekst `alt` wypisany na każdym obrazie (F-12 przeglądu, D-181) |
| F-IMG-03 | ✅ | 0.1.2 |  |
| F-SCH-01 | ✅ | 0.1.2 |  |
| F-SCH-02 | ✅ | 0.5.0 / 0.6.0 / 1.4.1 / 1.6.0 | podstawa 0.5.0 (D-68), pełna 0.6.0 (D-88…D-92); reguły przejrzane 2026-12-22 wg dziennika zmian Search Central, FAQPage wycofany (2026-05), ostrzeżenie po 9 miesiącach (D-157); od 1.6.0 pola zalecane Product / Merchant listing / Event / VideoObject / Review wg stron typów, reguły v4 (D-203) |
| F-SCH-03 | ✅ | 0.2.0 / 0.3.0 | wskazanie żądania/skryptu od 0.3.0 |
| F-SCH-04 | ✅ | 1.0.1 | D-106. **Widok przyjazny („Karty”) obok drzewa i kodu:** każdy encja jako czytelna karta wg typu — Product (nazwa, zdjęcie, cena, waluta, dostępność, ocena i liczba opinii, GTIN/SKU), Article/NewsArticle/BlogPosting (tytuł, autor, daty, obraz, wydawca), FAQPage (akordeon pytanie → odpowiedź), HowTo (kroki), BreadcrumbList (ścieżka okruszków), Organization/LocalBusiness (logo, dane kontaktowe, adres, godziny, `sameAs` jako ikony/linki), Event, Recipe, JobPosting, VideoObject (miniatura, czas), Review/AggregateRating (gwiazdki), WebSite (SearchAction), Person; typy nieznane = generyczna tabela „właściwość: wartość” z nazwami po polsku; przełącznik widoku: **Karty · Drzewo · Kod** (stan zapamiętany), kopiuj jako JSON / JSON-LD (źródło/priorytet/koszt/uwagi: [Z]; 5; M; Rozszerza F-SCH-01; wartości wstawiane przez textContent; obrazy z danych strukturalnych pobierane dopiero po kliknięciu (jak og:image, D-…)) |
| F-SCH-05 | ✅ | 1.0.1 | D-106. **Podgląd „jak może wyglądać w Google” (przybliżenie):** makiety wyników rozszerzonych dla Product (cena/oceny/dostępność), FAQ, Recipe, Article, Event, Job, Breadcrumb w SERP, z wyraźnym zastrzeżeniem „orientacyjnie — Google nie gwarantuje wyświetlenia”; status kwalifikacji z walidatora (F-SCH-02): ✔ spełnia wymagane / ⚠ brakuje zalecanych / ✖ brakuje wymaganych (źródło/priorytet/koszt/uwagi: [Z]; Rich Results Test [W]; 4; M; Bazuje na walidatorze; makieta to nasza interpretacja, nie render Google (data reguł widoczna)) Od 1.4.1 bez makiety FAQ (Google wycofał wynik FAQ 2026-05-07, D-157). |
| F-SCH-06 | ✅ | 1.0.1 | D-106. **Graf encji (wizualny):** diagram powiązań `@id` (Organization → WebSite → WebPage → Article → Person…), kliknięcie węzła → karta; wykrywanie osieroconych encji, pętli i brakujących `@id`; „encja główna strony” (mainEntity/about) wskazana (źródło/priorytet/koszt/uwagi: [Z]; SQ Schema [P]; 3; M; Mały SVG własny, bez bibliotek; limit węzłów) |
| F-SCH-07 | ✅ | 1.0.1 | D-106. **Dane strukturalne vs treść strony — wyjaśnione po ludzku:** per encja lista „zgodne / niezgodne / nie widać na stronie” (np. cena w danych ≠ cena w DOM, FAQ bez widocznych pytań) z podświetleniem fragmentu na stronie i zaleceniem w prostym języku (bez żargonu), plus podsumowanie na górze zakładki: „Wykryto 4 encje, 2 kwalifikują się do wyników rozszerzonych, 1 błąd, 3 ostrzeżenia” (źródło/priorytet/koszt/uwagi: [Z]; 5; M; Rozszerza F-SCH-02 (zgodność z treścią już jest w S12) o prezentację) |
| F-SOC-01 | ✅ | 0.1.2 |  |
| F-HTTP-01 | ✅ | 0.1.3 |  |
| F-HTTP-02 | ✅ | 0.1.3 |  |
| F-HTTP-03 | ✅ | 0.6.0 | tylko w trybie ADV (`webRequest` opcjonalne); bez ADV — adres końcowy i liczba przekierowań |
| F-HTTP-04 | ✅ | 0.1.3 |  |
| F-HTTP-05 | ✅ | 0.4.0 |  |
| F-HTTP-06 | ✅ | 0.6.0 / 1.4.0 | ADV: badge przy nawigacji (D-81); bez ADV: „NI” / „CSR” po analizie, opcja w Ustawieniach, domyślnie wyłączona (D-145) |
| F-HTTP-07 | ✅ | 1.4.0 | „jak bot” z UA Googlebota (smartfon / komputer), Bingbota, GPTBota: sesyjna reguła DNR na czas jednego pobrania, opcjonalne `declarativeNetRequestWithHostAccess`; IP i TLS nadal użytkownika (D-143) |
| F-IDX-01 | ✅ | 0.1.3 |  |
| F-IDX-02 | ✅ | 0.5.0 / 1.6.0 | hreflang; od 1.6.0: spójność `<html lang>` / kod hreflang strony / `Content-Language` / `og:locale`, heurystyka języka treści, hreflang z mapy witryny (`xhtml:link`), macierz zwrotności N × N, lista żądań przed kliknięciem (D-202) |
| F-IDX-03 | ✅ | 0.1.3 |  |
| F-IDX-04 | ✅ | 0.1.3 |  |
| F-IDX-05 | ✅ | 0.1.3 |  |
| F-IDX-06 | ✅ | 0.1.3 / 0.2.0 / 1.4.1 / 1.6.0 | udział treści bez JS dokładnie od 0.2.0; od 1.4.1 lista 28 botów przejrzana 2026-12-22 z adresem dokumentacji przy każdym, zdanie podsumowania nad tabelą (D-157); od 1.6.0 trzy decyzje (wyszukiwanie AI / na żądanie / trenowanie), jedna tabela botów w karcie robots.txt, „Co widzi bot bez JS” i „Pobierz jak GPTBot” z karty, `llms.txt` tylko informacyjnie (D-198, D-201) |
| F-IDX-07 | ✅ | 1.6.0 | nowa: sygnały cytowalności i ekstrahowalności z DOM jako wskazówki ze źródłem (Google / heurystyka), bez oceny i bez wpływu na audyt (D-200) |
| F-CNT-01 | ✅ | 0.1.4 |  |
| F-CNT-02 | ✅ | 0.1.4 |  |
| F-CNT-03 | ✅ | 1.4.0 | przełącznik „grupuj odmiany” w n-gramach, lekki stemmer sufiksowy PL (zachowawczy), EN — liczba mnoga (D-139) |
| F-CNT-04 | ✅ | 1.4.0 | karta w Treści: do 10 adresów, 1 okno zgody, bez cookies, frazy 1–2 z odmianami, luki / słabiej; obliczenia w panelu, nie w Workerze (D-141) |
| F-CNT-05 | ✅ | 1.4.0 | indeks FOG-PL / Gunning FOG obok składowych, z etykietą „przybliżony” i poziomem (D-138, zmienia D-10) |
| F-CNT-06 | ✅ | 1.4.0 | nazwy własne + `name`/`sameAs` z danych strukturalnych + linki Wikipedia / Wikidata, wskazówki (D-140) |
| F-CNT-07 | ✅ | 0.1.4 |  |
| F-CNT-08 | ✅ | 0.1.4 |  |
| F-CNT-09 | ⛔ | — | usunięte przed 0.6.0 — poza zakresem (D-94, IonScrape) |
| F-SSR-01 | ✅ | 0.2.0 |  |
| F-SSR-02 | ✅ | 0.2.0 |  |
| F-SSR-03 | ✅ | 0.2.0 |  |
| F-SSR-04 | ✅ | 0.2.0 |  |
| F-SSR-05 | ✅ | 0.3.0 |  |
| F-SSR-06 | ✅ | 0.2.0 |  |
| F-SSR-07 | ✅ | 0.2.0 |  |
| F-SSR-08 | ✅ | 0.2.0 |  |
| F-SSR-09 | ✅ | 0.2.0 / 1.4.0 | użytkownik (cookies) vs bot bez cookies, od 1.4.0 także z UA Googlebota / Bingbota / GPTBota (D-143) |
| F-SSR-10 | ✅ | 0.2.0 |  |
| F-SSR-11 | ⛔ | — | poza zakresem v1.x (D-148): wymaga uprawnienia `debugger` (pasek „debugowanie” w Chrome, ryzyko recenzji CWS, sprzeczne z minimalnymi uprawnieniami); decyzja właściciela O-1 |
| F-NET-01 | ✅ | 0.3.0 | korelacja heurystyczna z poziomem pewności |
| F-NET-02 | ✅ | 0.3.0 / 1.4.0 | korelacja heurystyczna z poziomem pewności; T3 (kontekst asynchroniczny) od 1.4.0 jako eksperyment, domyślnie wyłączony (D-144) |
| F-NET-03 | ✅ | 0.3.0 | korelacja heurystyczna z poziomem pewności |
| F-NET-04 | ✅ | 0.3.0 | korelacja heurystyczna z poziomem pewności |
| F-NET-05 | ✅ | 0.3.0 | korelacja heurystyczna z poziomem pewności |
| F-NET-06 | ✅ | 0.3.0 | korelacja heurystyczna z poziomem pewności |
| F-NET-07 | ⛔ | — | poza zakresem v1.x (D-148): jak F-SSR-11 — `debugger` (O-1) |
| F-CWV-01 | ✅ | 0.4.0 / 1.6.0 | dane jednej sesji (nie CrUX); od 1.6.0 etykieta kontekstu, ocena „w tej sesji”, rozbicie LCP, wskazówki dla elementu LCP, INP z licznikiem interakcji (D-207) |
| F-CWV-02 | ✅ | 0.4.0 | dane jednej sesji (nie CrUX) |
| F-CWV-03 | ✅ | 0.4.0 | dane jednej sesji (nie CrUX) |
| F-CWV-04 | ✅ | 0.4.0 / 1.4.0 | PageSpeed Insights (adres strony) i CrUX Vis (origin) — linki na kliknięcie (D-146) |
| F-DEV-01 | ✅ | 0.5.0 |  |
| F-DEV-02 | ✅ | 0.5.0 |  |
| F-DEV-03 | ✅ | 0.5.0 |  |
| F-DEV-04 | ✅ | 0.2.0 | = F-SSR-06 (podgląd „bez JS”) |
| F-DEV-05 | ✅ | 0.5.0 |  |
| F-DEV-06 | ✅ | 1.1.0 | opcjonalne `declarativeNetRequestWithHostAccess`; reguła CSP per karta (D-114) |
| F-RES / F-CCH / F-CKI / F-HAR | ✅ | 1.1.0–1.2.0 | wszystkie funkcje z docs/04 wdrożone: v1.1.0 — F-RES-01…05, F-CCH-02…06, F-CKI-01…05, F-HAR-05; **v1.2.0** — F-HAR-01…04 (HAR 1.2, redakcja, import, porównanie, D-126), F-CCH-01 przez `webRequest` (D-127), F-RES-06 zasoby przed zgodą (D-121); statusy: [04-ROZSZERZENIE-COOKIES-CACHE-HAR-ZASOBY.md](04-ROZSZERZENIE-COOKIES-CACHE-HAR-ZASOBY.md) |
| F-GDPR-01, 05–09 | ✅ | 1.2.0 | moduł „Prywatność / RODO” część 1 — CMP / TCF / Consent Mode, trackery i piksele, transfery poza EOG, formularze, dokumenty, higiena; narzędzie techniczne, nie porada prawna, reguły do weryfikacji prawnej (D-128, O-4) — [05-AUDYT-GDPR-RODO.md](05-AUDYT-GDPR-RODO.md) |
| F-GDPR-02, 03, 04, 10 | ✅ | 1.3.0 | moduł „Prywatność / RODO” część 2 — ocena banera z pomiaru w przeglądarce (równorzędność przycisków, kontrast, zaznaczone kategorie, zgoda dorozumiana, „cookie wall”, zmiana decyzji; D-132), półautomatyczny test zgód „przed zgodą” (czysty stan) → „po odrzuceniu” / „po akceptacji” — użytkownik klika w banerze, wtyczka porównuje (D-133), raport RODO do druku / PDF z zaleceniami i migawki z porównaniem przed/po (D-134); bez nowych uprawnień — [05-AUDYT-GDPR-RODO.md](05-AUDYT-GDPR-RODO.md) |
| F-SERP-01 | ✅ | 1.4.0 | widok SERP: numeracja wyników organicznych (lista + nakładka), eksport TOP N, „Wyślij do listy URL / TF-IDF” bez żądań; heurystyka z fixture’ami (D-142) |
| F-SERP-02 | ✅ | 1.4.0 | PAA, podobne wyszukiwania, domeny źródeł przeglądu od AI — tylko widoczne, bez kliknięć (D-142) |
| F-CRL-01 | ✅ | 0.4.0 | tylko kontrola SEO (D-94); kody hopów w ADV od 0.6.0 |
| F-CRL-02 | ⛔ | — | mini-crawler poza zakresem (D-94, D-148): crawling / scrapowanie to IonScrape |
| F-CRL-03 | ⛔ | — | mini-crawler poza zakresem (D-94, D-148): crawling / scrapowanie to IonScrape |
| F-EXP-01 | ✅ | 0.1.2 |  |
| F-EXP-02 | ✅ | 0.1.2 |  |
| F-EXP-03 | ✅ | 0.5.0 / 1.4.1 / 1.5.0 / 1.6.0 | od 1.4.1 reguły bez danych jednym zdaniem, pokrycie obok wyniku (D-156); od 1.5.0 szablony — F-EXP-06; od 1.6.0 w raporcie dla developera linki do oficjalnej dokumentacji przy regułach, lista z datą (D-204) |
| F-EXP-04 | ✅ | 0.1.2 |  |
| F-EXP-05 | ✅ | 0.5.0 / 1.4.1 | od 1.4.1 migawka v2: zakres danych, pokrycie, wyniki reguł; porównanie wyniku na wspólnych regułach (D-154) |
| F-EXP-06 | ✅ | 1.5.0 | nowa: raport „Dla klienta” (≤ 2 strony A4, wykonawca i logo z Ustawień, klient, komentarz, zalecenia wg priorytetu, „Nie sprawdzono”) i „Dla developera”; druk / PDF, .html, .md (D-173, D-174) |
| F-EXP-07 | ✅ | 1.5.0 | nowa: porównanie dowolnych dwóch migawek / migawki z bieżącą analizą — przed / po (diff słów, reguły poprawione / pogorszone, wynik na wspólnych regułach) i dwa adresy obok siebie; eksport druk / .html / .md / .xlsx (D-175) |
| F-A11Y-01 | ✅ | 0.5.0 | heurystyki SEO-owe, bez axe-core (kontrast, fokus — nie) |
| F-CFG-01 | ✅ | 0.5.0 |  |
| F-CFG-02 | ✅ | 0.5.0 |  |

## 1. Powłoka i interakcja (UI, PCK)

| ID | Funkcja i opis | Źródło | Wart. | Koszt | Ryzyka / MV3 | Dostęp / API |
|---|---|---|---|---|---|---|
| F-UI-01 | **Panel boczny jako główny interfejs.** Klik w ikonę wywołuje własny handler `action.onClicked` → `sidePanel.open({windowId})`, z `setPanelBehavior({openPanelOnActionClick:false})`, żeby zachować grant `activeTab`. Panel podąża za aktywną kartą (`SET_TARGET_TAB` z `tabs.onActivated`/`onUpdated`). Stan i wyniki są zapisywane per karta | [IS] background.js | 5 | S | Chrome 114+ (`sidePanel`), 116+ (`sidePanel.open`) | AT · `sidePanel` |
| F-UI-02 | **Przycisk ⤢ „Otwórz w pełnej karcie"** (`IonLayout.init({fullscreenSearch})`, tryb `isTab` > 650 px, `?tabId=` przypina kartę docelową). Szerokie tabele (linki, SSR diff, sieć) są czytelne dopiero w karcie | [IS] shared/layout.js | 5 | S | Captury/overlay działają tylko na widocznej karcie docelowej | — |
| F-UI-03 | **Menu kontekstowe PPM „Ion SEO ▸"** (podmenu, konteksty `page, frame, selection, link, image, editable`, `documentUrlPatterns` http/https). Rejestracja idempotentna `removeAll → create` w `onInstalled`/`onStartup`, listener `onClicked` rejestrowany synchronicznie. `sidePanel.open` pada przed pierwszym `await`. Akcja z unikalnym id trafia do `storage.session` (`ionseo_menu_pending`) i jest rozgłaszana do otwartego panelu, który wykonuje ją dokładnie raz (TTL 60 s). Pozycje: patrz F-UI-04 | [IS] captureMenu.js | 5 | S | Element pod kursorem zna tylko content script obecny w chwili kliknięcia PPM (listener `contextmenu`). Na domenie bez zgody pierwsze PPM tylko otwiera panel z prośbą „kliknij jeszcze raz" ([IS] znane ograniczenie) | AT · `contextMenus` |
| F-UI-04 | **Pozycje menu PPM (id z prefiksem `ion-seo-`):** `ion-seo-analyze-page` „Analizuj stronę" · `ion-seo-ssr-element` „SSR vs CSR dla tego elementu" · `ion-seo-element-source` „Skąd pochodzi ten element (AJAX)" · `ion-seo-trace-link` „Śledź przekierowania linku" (kontekst `link`) · `ion-seo-check-link` „Sprawdź ten link" · `ion-seo-check-image` „Sprawdź ten obraz" (kontekst `image`) · `ion-seo-ngrams-selection` „N-gramy z zaznaczenia" · `ion-seo-analyze-selection` „Analizuj zaznaczony tekst" (kontekst `selection`) · `ion-seo-pick` „Wskaż element na stronie" | [Z] na wzór [IS] | 5 | S | `info.selectionText`, `info.linkUrl`, `info.srcUrl` przychodzą z menu **bez** content scriptu, więc akcje z zaznaczenia, linku i obrazu działają zawsze | AT |
| F-UI-05 | **Bramka prywatności przy pierwszym uruchomieniu** („Rozumiem i akceptuję") + **baner zgody na domenę** („Zezwól" → `chrome.permissions.request`) + **Whitelist Manager** w Ustawieniach | [IS] popup.js, options | 5 | S | Zgody dotyczą dokładnego hosta (`www` i bez `www` to dwie domeny). Prosimy od razu o oba warianty i http+https | `permissions` |
| F-UI-06 | **Proaktywne wstrzyknięcie** content scriptu na zatwierdzonych domenach po `tabs.onUpdated: complete`, tak żeby PPM „dla tego elementu" i badge działały od razu | [IS] injectIfApproved | 4 | S | Tylko ZD | ZD · `scripting` |
| F-UI-07 | **Podpowiedzi elementów klikalnych (v1.5.1):** po najechaniu myszą i po fokusie z klawiatury krótki opis „co się stanie” (prośba o zgodę Chrome, domena żądania, skrót klawiszowy przy symbolach); Esc chowa, dotyk nie pokazuje; jeden dymek + delegacja zdarzeń, `aria-describedby` bez podwójnego czytania; tylko strony wtyczki | Polecenie właściciela 2026-12-22 | 4 | S | Strona analizowana nie może wykryć wtyczki — nic w content scriptach | — |
| F-PCK-01 | **Picker elementów:** hover-highlight, klik wybiera element, Esc anuluje, strzałki ↑/↓ przechodzą do rodzica/dziecka; po wyborze karta elementu w panelu (F-PCK-04) | [IS] overlay.js | 5 | S | Strony przechwytujące klik (`capture` na `document`): picker słucha w fazie capture na `window` i używa `stopImmediatePropagation` | AT · `scripting` |
| F-PCK-02 | **Selektor CSS i XPath** wybranego elementu (stabilne `#id` → klasy → `nth-of-type`), przez otwarty Shadow DOM w zapisie `host >>> element` | [IS] selectorEngine.js | 4 | S | Zamknięte shadow rooty niedostępne; XPath nie przechodzi przez shadow | — |
| F-PCK-03 | **Ramki (`<iframe>`)**: wybór ramki w panelu; ramka z innej domeny wymaga zgody na TĘ domenę | [IS] shared/frames.js | 3 | S | Jak w IonScrape | ZD+ |
| F-PCK-04 | **Karta „SEO tego elementu":** tag, selektor, tekst, atrybuty SEO (href, rel, alt, src, title), widoczność, **klasa SSR/CSR** (F-SSR-02), **żądanie źródłowe** (F-NET-03), linki i obrazy wewnątrz, n-gramy fragmentu, „Kopiuj jako Markdown" | [Z] | 5 | M | Zależy od SSR/NET dla pełnej wersji; bez nich pokazuje dane statyczne | AT |
| F-PCK-05 | **Analiza zaznaczonego tekstu** (PPM lub przycisk w panelu): n-gramy 1–4, liczba słów i zdań, czytelność, encje heurystyczne, obecność fraz w title/H1/description strony | [Z]; n-gramy jak SQ [P] | 5 | S | `selectionText` z menu jest spłaszczony do jednej linii; dla pełnej struktury bierzemy `getSelection()` w content scripcie (ZD/AT) | AT |
| F-PCK-06 | **Ograniczenie analizy do elementu:** n-gramy, linki, nagłówki i SSR tylko dla wybranego kontenera (np. opis kategorii bez menu i stopki) | [Z]; IonScrape „scope element" [IS] | 4 | S | — | AT |

---

## 2. Katalog funkcji on-page

### 2.1 OVR — Przegląd strony

| ID | Funkcja i opis | Źródło | Wart. | Koszt | Ryzyka / MV3 | Dostęp |
|---|---|---|---|---|---|---|
| F-OVR-01 | **Karta podsumowania:** URL, title i description (znaki + px), meta robots, X-Robots-Tag (z F-HTTP-01), canonical (self/inny), `lang`, hreflang (liczba), słowa, H1, linki int/ext, obrazy bez alt, wynik SSR (% treści tylko-CSR). Każdy wiersz prowadzi do modułu | SQ Page Info [P], SA „first screen" [P] | 5 | M | Status HTTP dokumentu nawigacji jest niedostępny bez `webRequest`. Bierzemy status re-fetcha (F-HTTP-01) i `PerformanceNavigationTiming.responseStatus` (Chrome 109+) [W] | AT |
| F-OVR-02 | **Werdykt indeksowalności** z powodami: noindex (meta/nagłówek), canonical na inny URL, status ≠ 200, blokada w robots.txt, soft-404 heurystycznie | SF Indexability [W], SA [P] | 5 | S | robots.txt pobierany z content scriptu (same-origin, więc nie wymaga ZD) | AT |
| F-OVR-03 | **Podgląd snippetu SERP** desktop/mobile z obcięciem w px (`OffscreenCanvas.measureText`, Arial 20/14 px) | SF SERP Snippet [W] | 4 | S | Przybliżenie, oznaczone „szacunkowo" | — |
| F-OVR-04 | **Wykrycie CMS i frameworka renderowania** (meta generator, `__NEXT_DATA__`, `self.__next_f`, `__NUXT__`, `ng-version`, `data-reactroot`, Shopify, WooCommerce, PrestaShop) | SA CMS detection [P]; frameworki [Z] | 4 | S | Sygnatury w `shared/seo/signatures.js`, aktualizowane z wydaniem | AT |
| F-OVR-05 | **Audyt on-page (~40 reguł)** ze statusem OK/ostrzeżenie/błąd, wagą i skokiem do elementu; progi z Ustawień | SQ Audit [P], SA 40+ [P] | 5 | M | — | AT |
| F-OVR-06 | **Konfigurowalny Przegląd (v1.4.3, zlecenie właściciela):** każda sekcja (wynik audytu, indeksowalność i HTTP, meta, nagłówki, szybkie wskaźniki, dane strukturalne, CMS, SSR vs CSR, CWV, podgląd w Google, Do poprawy, Problemy, Raport) do włączenia / wyłączenia i przestawienia (przeciąganie i ↑ ↓ z klawiatury), zestawy Minimalny / Audytor SEO / Developer / Content, „Przywróć domyślne”, lustro w Ustawieniach | — | 4 | M | Układ w `storage.local`, domyślny = wygląd sprzed 1.4.3; ukryte sekcje bez obliczeń; karty wyłączonych modułów znikają; stan krytyczny przy ukrytej indeksowalności → pasek ostrzeżenia | AT |
| F-OVR-07 | **„Pełny audyt” jednym kliknięciem (v1.5.0):** HTTP + robots.txt, SSR vs CSR, wydajność i zasoby po kolei; tylko po kliknięciu, tylko domena karty, lista żądań przy przycisku, kroki z danymi pomijane, „Anuluj” i licznik | Przegląd funkcjonalności 2026-12 (F-02 c) | 4 | M | Nie może stać się automatem (D-32, D-44) | `activeTab` |

### 2.2 HDR — Nagłówki

| ID | Funkcja i opis | Źródło | Wart. | Koszt | Ryzyka | Dostęp |
|---|---|---|---|---|---|---|
| F-HDR-01 | **Drzewo H1–H6:** brak lub wiele H1, przeskok poziomu, puste, ukryte (computed style), nagłówek-obraz bez alt, długość | SA [P]; WD Outline [W] | 5 | S | Shadow DOM tylko otwarty | AT |
| F-HDR-02 | **Podświetlenie nagłówków** z etykietą `H2` i synchronizacją lista ↔ strona | SA [P]; WD [W] | 4 | S | Silnik `highlighter.js` (6.8) | AT |
| F-HDR-03 | **Kopiuj title/description/H1–H6** (Markdown/TSV) | SA [P] | 4 | S | Schowek z panelu (`navigator.clipboard`) | — |
| F-HDR-04 | **Znacznik pochodzenia SSR/CSR** przy nagłówku | [Z] | 5 | S | Wymaga F-SSR-01 | AT |

### 2.3 LNK — Linki

| ID | Funkcja i opis | Źródło | Wart. | Koszt | Ryzyka | Dostęp |
|---|---|---|---|---|---|---|
| F-LNK-01 | **Tabela linków:** href (absolutny), anchor, int/ext, `rel` (nofollow/sponsored/ugc), target, typ (tekst/obraz/pusty), sekcja (nav/header/main/aside/footer), duplikaty, filtry, pochodzenie SSR/CSR | SA [P], SQ [P] | 5 | M | > 5k linków: tabela stronicowana | AT |
| F-LNK-02 | **Statusy linków** (HEAD → GET, kolejka 2–4, odstęp) | SA [P] | 4 | M | Cross-origin wymaga ZD+ dla celów (jedno okno zgody na wszystkie domeny, wzór [IS] „Wiele URL-i"). Bez zgody sprawdzamy tylko linki wewnętrzne z content scriptu (same-origin). Łańcuch hopów tylko w ADV (6.10) | ZD+ |
| F-LNK-03 | **Podświetlenie linków:** nofollow, zewnętrzne, zepsute, bez anchora, tylko-CSR | SA [P]; WD [W] | 4 | S | — | AT |
| F-LNK-04 | **Analiza anchorów:** top anchory, puste, generyczne („kliknij tutaj"), obrazkowe z alt i bez | SA top-10 [P]; reszta [Z] | 4 | S | — | AT |
| F-LNK-05 | **Linki niecrawlowalne:** `<a>` bez `href`, `javascript:`, `#`, nawigacja przez `<button>`/`onclick`/`role=link`, linki dostępne tylko po JS | [Z]; wytyczne Google `<a href>` [W] | 5 | S | Listenery JS na elementach nie-`<a>` są niewidoczne bez CDP, więc heurystyka (`cursor:pointer`, `role`, `onclick` w atrybucie) | AT |
| F-LNK-06 | ~~**Link score / graf linkowania**~~ **Poza zakresem (crawler) — D-94.** w obrębie listy URL | SF Link Score [W]; SA PageRank [P] | 3 | L | Wymaga F-CRL-01 | ZD |
| F-LNK-07 | **Raport zduplikowanych targetów linków na podstronie:** grupowanie linków po znormalizowanym adresie docelowym (bez fragmentu #, ze/bez trailing slash, http/https, www, wielkość liter hosta, opcjonalnie bez parametrów UTM/śledzących), liczba wystąpień, lista anchorów per target, sekcja (nav/header/main/aside/footer), `rel`, int/ext; flagi: ten sam target z różnymi anchorami, ten sam target z sprzecznym `rel` (follow + nofollow), wiele linków do tej samej strony w treści głównej, różne adresy prowadzące do tego samego targetu (warianty); podświetlenie na stronie wszystkich wystąpień grupy, klik w wiersz → przewinięcie do wystąpienia; filtry, eksport CSV/XLSX/MD | Screaming Frog (Inlinks, unikalne vs. łączne linki) [W]; F-LNK-01 „duplikaty” [Z] | 4 | S | Rozszerza F-LNK-01 (ta sama baza danych linków z pageScan) | AT |

### 2.4 IMG — Obrazy

| ID | Funkcja i opis | Źródło | Wart. | Koszt | Ryzyka | Dostęp |
|---|---|---|---|---|---|---|
| F-IMG-01 | **Tabela obrazów:** src/currentSrc, alt, title, wymiary naturalne i renderowane, przeskalowanie, waga (`transferSize` z Resource Timing), format, `loading`, `srcset/sizes`, `fetchpriority`, brak `width/height` | SA [P]; WD Images [W] | 5 | M | `transferSize = 0` cross-origin bez `Timing-Allow-Origin`; wtedy „nieznana" albo HEAD (ZD+) | AT |
| F-IMG-02 | **Podświetlenie:** bez alt, zepsute, przeskalowane > 2×, > 200 KB | SA [P]; WD [W] | 4 | S | — | AT |
| F-IMG-03 | **Obrazy z CSS `background-image`** + `<picture>` | [Z] | 3 | S | Skan `getComputedStyle` tylko na żądanie | AT |

### 2.5 SCH / SOC — Dane strukturalne i social

| ID | Funkcja i opis | Źródło | Wart. | Koszt | Ryzyka | Dostęp |
|---|---|---|---|---|---|---|
| F-SCH-01 | **JSON-LD, Microdata, RDFa (uproszczone):** drzewo, surowy widok, graf `@id`, błędy parsowania JSON | SA [P]; SQ Schema [P] | 5 | M | — | AT |
| F-SCH-02 | **Walidacja lokalna:** słownik schema.org (plik w `shared/seo/schemaorg-*.json`, ładowany leniwie) + reguły wymaganych i zalecanych pól dla ~12 typów rich results, z datą i linkiem do dokumentacji Google | [Z] | 4 | L | Wymagania Google się zmieniają, więc reguły są wersjonowane. „Otwórz w Rich Results Test" to wyjątek sieciowy na kliknięcie (rozdz. 7.2) | — |
| F-SCH-03 | **Pochodzenie JSON-LD:** raw HTML czy wstrzyknięty przez JS (GTM); wskazanie żądania lub skryptu | [Z] | 5 | S | Wymaga F-SSR-01 / F-NET-07 | AT |
| F-SOC-01 | **Open Graph / Twitter Cards:** tabela, podgląd karty, `og:image` (wymiary po załadowaniu `Image()` w panelu), zgodność `og:url` z canonical | SA [P] | 4 | S | — | AT |

### 2.6 HTTP — Nagłówki i przekierowania (inspiracja: Link Redirect Trace)

Ograniczenie bazowe: bez `webRequest` wtyczka **nie widzi** nagłówków ani hopów nawigacji, którą wykonała przeglądarka. Zamiast tego robimy **re-fetch** z content scriptu (same-origin, AT) albo z panelu (ZD). Alternatywy dla pełnego łańcucha opisuje rozdz. 6.11.

| ID | Funkcja i opis | Źródło | Wart. | Koszt | Ryzyka / MV3 | Dostęp |
|---|---|---|---|---|---|---|
| F-HTTP-01 | **Nagłówki odpowiedzi dokumentu** (z re-fetcha GET) z wyróżnieniem: `X-Robots-Tag`, `Link` (canonical, hreflang), `Content-Type`, `Content-Language`, `Cache-Control`, `Vary`, `Last-Modified`/`ETag`, `Server`, nagłówki CDN | LRT pełne nagłówki, X-Robots-Tag, canonical w nagłówku [P] | 5 | S | `fetch` nie pokazuje `Set-Cookie` (forbidden). Re-fetch to nowe żądanie, więc odpowiedź może się różnić (A/B, CDN) | AT |
| F-HTTP-02 | **Przekierowania: tryb podstawowy.** URL żądany → finalny (`response.redirected`, `response.url`), liczba hopów same-origin (`PerformanceNavigationTiming.redirectCount`), wykrycie **meta refresh** (z interwałem) i **przekierowania JS** (heurystyka: `location.*=` w inline scriptach raw HTML + zmiana URL przed `load`) | LRT: meta refresh, JS redirect [P] | 4 | M | Bez listy pośrednich hopów i ich kodów (`redirect:'manual'` daje `opaqueredirect` bez `Location`, rozdz. 6.11) | AT |
| F-HTTP-03 | **Pełny łańcuch przekierowań** (każdy hop: kod 301/302/303/307/308, `Location`, nagłówki, czas), także dla PPM „Śledź przekierowania linku" i listy URL | LRT [P] (308 „wkrótce" [P?]) | 5 | M | **Tylko ADV:** `optional_permissions: ["webRequest"]` + ZD dla każdego hosta w łańcuchu (rozdz. 6.11) | ADV · ZD+ |
| F-HTTP-04 | **robots.txt** dla bieżącego originu i wybranych UA (Googlebot, Bingbot, GPTBot, ClaudeBot, PerplexityBot, Google-Extended), parser zgodny z RFC 9309, test bieżącego URL | LRT robots per hop [P] | 4 | M | Hopy z innych hostów wymagają ZD+ | AT / ZD+ |
| F-HTTP-05 | **Lista URL:** status, finalny URL, X-Robots-Tag, canonical, meta robots (z raw HTML). Pełne hopy tylko w ADV | [Z]; SF List mode [W]; [IS] „Wiele URL-i naraz" | 5 | M | Jedno okno zgody na wszystkie domeny listy; limit 500 URL; 2 równoległe | ZD+ |
| F-HTTP-06 | **Badge na ikonie** (np. „NI" = noindex, „CSR" = H1/treść po JS) po analizie | [W] LRT | 3 | S | Bez `webRequest` badge pojawia się dopiero po analizie (AT/ZD), nie przy każdej nawigacji | `action.setBadgeText` |
| F-HTTP-07 | **Pobierz „jak bot"**: re-fetch z panelu z `credentials:'omit'` (bez cookies, bez SW strony); opcjonalnie z UA Googlebota/GPTBota | [Z] | 4 | M | Bez cookies działa w podstawowym (ZD). **UA:** `fetch()` w Chrome nie nadpisuje `User-Agent` [W], więc trzeba `declarativeNetRequestWithHostAccess` (opcjonalne, ADV, do weryfikacji) | ZD / ADV |

### 2.7 IDX — Indeksowalność i dyrektywy

| ID | Funkcja i opis | Źródło | Wart. | Koszt | Ryzyka | Dostęp |
|---|---|---|---|---|---|---|
| F-IDX-01 | **Spójność canonical:** `<link>` vs nagłówek `Link` vs `og:url` vs hreflang-self; wielokrotny, względny, w `<body>`, **różny w raw i rendered**; cel → status, noindex | LRT [P]; SA [P] | 5 | M | Cel z innej domeny wymaga ZD+ | AT / ZD+ |
| F-IDX-02 | **Hreflang:** kody ISO, `x-default`, self-reference, linki zwrotne (raw HTML stron docelowych), źródło (HTML/nagłówek) | SA [P]; SF [W] | 4 | M | Pobranie N stron, więc kolejka i ZD+ | ZD+ |
| F-IDX-03 | **Meta robots per bot** + `max-snippet`, `max-image-preview`, `unavailable_after`, `data-nosnippet`; konflikty meta ↔ nagłówek ↔ raw ↔ rendered | SA per-bot [P] | 5 | S | — | AT |
| F-IDX-04 | **Sitemap:** wykrycie (`Sitemap:` w robots.txt, `/sitemap.xml`, `/sitemap_index.xml`), czy URL jest w sitemapie, `lastmod`, liczba URL | SA [P] | 4 | M | Duże/gzip sitemapy parsuje panel (`DecompressionStream`, `DOMParser`) | AT (same-origin) |
| F-IDX-05 | **Higiena URL:** parametry, wielkie litery, `//`, trailing slash vs canonical, polskie znaki | [Z] | 3 | S | — | — |
| F-IDX-06 | **Gotowość na boty AI (GEO):** GPTBot/ClaudeBot/PerplexityBot/Google-Extended w robots.txt, `/llms.txt`, **% treści i linków dostępnych bez JS** (F-SSR-07) | [Z]; Vercel: główne crawlery AI nie renderują JS [P] | 5 | S | Lista botów w `shared/seo/bots.js` | AT |
| F-IDX-07 | **Sygnały cytowalności i ekstrahowalności (v1.6.0):** kontrolki fragmentów (`nosnippet`, `max-snippet`, `data-nosnippet` — źródło: Google), zwięzły akapit pod H1, nagłówki-pytania, listy i tabele, data i autor widoczne vs dane strukturalne, `sameAs` (heurystyki) — wskazówki, bez wyniku liczbowego | Zlecenie v1.6.0; Google „gen-ai-controls” [P] | 4 | M | Brak opublikowanych czynników cytowania przez AI — dlatego źródło przy każdej wskazówce i brak oceny | AT |

### 2.8 CNT — Treść

| ID | Funkcja i opis | Źródło | Wart. | Koszt | Ryzyka | Dostęp |
|---|---|---|---|---|---|---|
| F-CNT-01 | **Statystyki:** słowa (main content vs cała strona), znaki, zdania, text/HTML ratio, udział boilerplate | SA [P] | 4 | S | — | AT |
| F-CNT-02 | **N-gramy 1–4:** liczba, density, obecność w title/description/H1/H2, stop-words PL/EN, filtr, podświetlenie frazy na stronie; zakres: strona / main content / element (F-PCK-06) / zaznaczenie (F-PCK-05) | SQ 1–4 [P]; SA bi/trigramy [P] | 5 | S | Density nie jest wskaźnikiem rankingowym (SQ [P]); w UI etykieta „kontrola przeoptymalizacji" | AT |
| F-CNT-03 | **Grupowanie odmian PL** (lekki stemmer sufiksowy, przełącznik „surowe/zgrupowane") | [Z] | 4 | L | Słownik morfologiczny PL jest za duży do paczki, więc heurystyka z testami na liście par | — |
| F-CNT-04 | **TF-IDF vs konkurencja** (do 10 URL-i wklejonych lub z F-SERP-01: raw HTML → main content → luki fraz) | SA TF-IDF nagłówków TOP [P]; rozszerzenie [Z] | 4 | L | ZD+ dla domen konkurencji; obliczenia w Web Workerze panelu | ZD+ |
| F-CNT-05 | **Czytelność PL:** średnia długość zdania, odsetek słów ≥ 4 sylab, indeks typu FOG-PL (wzór do zatwierdzenia), najdłuższe zdania | [Z] | 3 | M | Wzory przybliżone, więc pokazujemy składowe | — |
| F-CNT-06 | **Encje heurystycznie:** nazwy własne, `name`/`sameAs` ze schema, linki do Wikipedii/Wikidata | [Z] | 3 | M | Bez modeli ML (rozmiar, jakość PL) | AT |
| F-CNT-07 | **Main content i „Kopiuj jako Markdown"** (Readability + Turndown, `lib/`) | SA Page to Markdown [P]; [IS] htmlToMarkdown | 4 | S | Port z IonScrape | AT |
| F-CNT-08 | **Treść ukryta:** `display:none`, `hidden`, akordeony/taby, `aria-hidden` | [Z] | 3 | S | Skan na żądanie | AT |
| F-CNT-09 | ~~**Custom Search / Extraction:**~~ **Poza zakresem — użyj IonScrape** (D-94). CSS, XPath lub regex, presety; wynik osobno dla raw i rendered; użycie w liście URL | SF Custom Extraction [W]; [IS] selektory | 4 | M | Regex z timeoutem w Workerze (ReDoS) | AT |

---

## 3. Renderowanie, sieć, wydajność

### 3.1 SSR — SSR vs CSR (szczegóły: rozdz. 6)

| ID | Funkcja i opis | Źródło | Wart. | Koszt | Ryzyka / MV3 | Dostęp |
|---|---|---|---|---|---|---|
| F-SSR-01 | **Pozyskanie surowego HTML (tryb podstawowy):** (a) „jak użytkownik": `fetch(location.href)` z content scriptu, same-origin, cookies, UA; (b) „jak bot": `fetch` z panelu (extension origin), `credentials:'omit'`, po zgodzie na domenę. Etykieta źródła + ostrzeżenia o rozbieżności | SA „CSR vs SSR comparison" [P] (bez opisu metody); metoda [Z] | 5 | M | Re-fetch to **drugie żądanie** (A/B, nonce, WAF, SW strony). Bajty identyczne z nawigacją daje tylko ADV (F-SSR-11) | AT / ZD |
| F-SSR-02 | **Porównanie per element:** title, description, robots, canonical, hreflang, H1–H6, linki, obrazy, JSON-LD, bloki treści. Kolumny raw / rendered / **klasa** (SSR, SSR-zmieniony, SSR-strumieniowany, tylko-dane-JS, CSR-dodany, SSR-usunięty) | [Z] | 5 | L | Dopasowanie raw ↔ live (6.4) | AT |
| F-SSR-03 | **Podświetlenie klas na stronie** + legenda + tooltip („CSR · +1240 ms · GET /api/product/123") | [Z]; SA highlights [P] | 5 | M | Nakładka w closed Shadow DOM; bez zmian w layoutcie strony | AT |
| F-SSR-04 | **Diff treści** słowo po słowie + metryka „% słów tylko po JS" | [Z] | 5 | M | Diff Myersa w Web Workerze panelu; limit 50k tokenów | — |
| F-SSR-05 | **Oś czasu pojawiania się elementów** (ms od startu nawigacji) | [Z] | 4 | M | Pełna tylko po „Przeładuj z nagrywaniem" (6.5). Bez tego od chwili wstrzyknięcia | ZD |
| F-SSR-06 | **Widok „bez JS"** w pełnej karcie: raw HTML w `<iframe sandbox>` (bez `allow-scripts`, z `<base href>`), obok rendered | WD Disable JS [W]; SA [P]; metoda bez `contentSettings` [Z] | 5 | S | Zasoby (CSS, obrazy) ładują się z serwera strony. Do weryfikacji w Chrome: CSP stron rozszerzenia a `srcdoc` | — |
| F-SSR-07 | **Raport „Co widzi bot bez JS"**: title/H1/canonical/robots, linki wewnętrzne, % treści; ocena ryzyka dla crawlerów AI | [Z]; Vercel [P] | 5 | S | — | AT |
| F-SSR-08 | **Dane frameworka i hydratacja:** `__NEXT_DATA__`, `self.__next_f` (RSC), `__NUXT__`/`__NUXT_DATA__`, `__INITIAL_STATE__`, `<template>` strumieniowania React; „treść jest w HTML, ale jako dane JS" | [Z] | 4 | M | Formaty się zmieniają, więc `shared/seo/signatures.js` | AT |
| F-SSR-09 | **Porównanie wariantów raw:** użytkownik (cookies) vs bot (bez cookies) [vs Googlebot UA w ADV] | [Z] | 4 | S | Jak F-HTTP-07 | ZD / ADV |
| F-SSR-10 | **Źródło vs DOM obok siebie** (raw, serializowany rendered, diff z kolorowaniem, skok do elementu) | WD View Source / Generated Source [W]; SA source viewer [P] | 4 | M | Bez edytora z zależnościami: własny widok `<pre>` z numeracją i wirtualizacją | — |
| F-SSR-11 | **Raw HTML „bajt w bajt" (ADV):** CDP `Network.getResponseBody` dokumentu po przeładowaniu z dołączonym debuggerem | [Z]; zakres CDP [P] | 3 | L | Infobar debugowania, ostrzeżenie przy zgodzie, ryzyko przy recenzji CWS (6.10) | ADV · `debugger` |

### 3.2 NET — Mapa AJAX (szczegóły: rozdz. 6.6–6.7)

| ID | Funkcja i opis | Źródło | Wart. | Koszt | Ryzyka / MV3 | Dostęp |
|---|---|---|---|---|---|---|
| F-NET-01 | **Rejestr żądań strony:** `fetch`, XHR, WebSocket (wiadomości), EventSource, dynamiczne `<script>` (JSONP) z hooka MAIN world + `performance.getEntriesByType('resource')` (to, co poszło przed wstrzyknięciem) | [Z]; zakres jak IonScrape kolejka pkt 6 [IS] | 4 | M | Hook nie widzi Web Workerów ani SW strony; ciała cross-origin bez CORS nieczytelne; żądania sprzed wstrzyknięcia tylko jako metadane (albo po „Przeładuj z nagrywaniem") | AT / ZD |
| F-NET-02 | **Korelacja żądanie → mutacje DOM → element:** T1 dopasowanie treści, T2 synchroniczny handler, T3 kontekst asynchroniczny (eksperymentalny), T4 okno czasowe; pewność per element i atrybut | [Z] | 5 | XL | Frameworki batchują render (React scheduler, Vue `nextTick`), więc trzonem jest T1 | AT / ZD |
| F-NET-03 | **„Skąd pochodzi ten element"** (picker lub PPM): żądanie, metoda, status, URL, fragment odpowiedzi z dopasowaniem, pewność, czas | [Z] | 5 | M | Zależy od F-NET-02 | AT |
| F-NET-04 | **Klik na żądanie → podświetlenie wypełnionych elementów** | [Z] | 4 | S | — | AT |
| F-NET-05 | **Rekonstrukcja ciał żądań sprzed wstrzyknięcia:** ponowny `GET` (tylko GET, tylko same-origin lub ZD+, z potwierdzeniem) URL-i JSON z Resource Timing, żeby zasilić T1 bez przeładowania strony | [Z] | 4 | S | Odpowiedź może się różnić (czas, sesja); nigdy dla POST/PUT; oznaczenie „zrekonstruowane" | AT / ZD+ |
| F-NET-06 | **Wstrzykiwacze 3rd-party:** które skrypty (GTM, widgety opinii, A/B) dodały title/meta/JSON-LD/H1/linki (stack trace z hooka DOM API w MAIN, filtr tagów SEO) | [Z] | 4 | M | Tylko w trybie nagrywania; minimalny narzut dzięki filtrowi | ZD |
| F-NET-07 | **Tryb CDP (ADV):** pełne ciała (dokument, SW, workery), initiator stack, `DOMSnapshot` | [Z]; CDP [P] | 3 | L | Jak F-SSR-11 | ADV · `debugger` |

### 3.3 CWV — Wydajność

| ID | Funkcja i opis | Źródło | Wart. | Koszt | Ryzyka | Dostęp |
|---|---|---|---|---|---|---|
| F-CWV-01 | **LCP, CLS, INP, FCP, TTFB** (`web-vitals` w buildzie *attribution* IIFE, zwendorowany w `lib/`), progi good/NI/poor | SA CWV [P] (wymienia FID; FID zastąpiony przez INP [W]) | 4 | S | Dane z jednej sesji, nie CrUX. Wstrzyknięcie po załadowaniu działa dla LCP/CLS/FCP/TTFB dzięki `buffered: true` [W]; INP wymaga interakcji po wstrzyknięciu | AT |
| F-CWV-02 | **Podświetlenie elementu LCP i źródeł CLS** | [Z] | 4 | S | — | AT |
| F-CWV-03 | **Zasoby i waga:** liczba żądań, bajty per typ, `renderBlockingStatus`, 3rd-party per domena | [Z]; SA page speed [P] | 3 | S | `transferSize = 0` bez TAO | AT |
| F-CWV-04 | **Linki „Otwórz w PageSpeed Insights / CrUX Vis"** (wyjątek na kliknięcie: URL trafia do Google) | [Z] | 3 | S | Rozdz. 7.2 | — |

---

## 4. Narzędzia, SERP, lista URL, eksport

### 4.1 DEV — Narzędzia (inspiracja: Web Developer)

Kategorie WD pochodzą z briefu. Szczegóły funkcji są [W], bo help-page zwróciła 403. Potwierdzone: WD 3.0 to przepisanie pod MV3 (czerwiec 2024), licencja GPL-3.0 [P]. **Kodu WD nie kopiujemy** (GPL ≠ MIT).

| ID | Funkcja i opis | Źródło | Wart. | Koszt | Ryzyka | Dostęp |
|---|---|---|---|---|---|---|
| F-DEV-01 | **Wyłącz CSS** (arkusze + inline, z przywróceniem bez przeładowania): kolejność treści „jak dla bota" | WD CSS [W]; SA [P] | 3 | S | — | AT |
| F-DEV-02 | **Outline:** nagłówki, linki (nofollow/ext), obrazy bez alt, landmarki, tabele, ukryte | WD Outline [W] | 4 | S | Wspólny `highlighter.js` | AT |
| F-DEV-03 | **Informacje:** wszystkie `<meta>`, `<link>`, skrypty i style z hostem, cookies strony (`document.cookie`, bez HttpOnly) | WD Information [W] | 3 | S | — | AT |
| F-DEV-04 | **Podgląd „bez JS"** = F-SSR-06 (zamiast globalnego wyłączania JS przez `contentSettings`) | WD Disable [W] | 5 | — | — | — |
| F-DEV-05 | **Suwak powiększenia strony** (25–200%) | [IS] | 2 | S | — | `tabs.setZoom` (bez uprawnień) |
| F-DEV-06 | **Wyłącz JS na tej karcie** (v1.1.0): sesyjna reguła `declarativeNetRequest` z nagłówkiem CSP `script-src 'none'` dla jednej karty, wskaźnik, auto-cofnięcie | WD Disable [W] | 3 | M | — | opcjonalne `declarativeNetRequestWithHostAccess` |

### 4.2 SERP — Narzędzia SERP (Później)

| ID | Funkcja i opis | Źródło | Wart. | Koszt | Ryzyka | Dostęp |
|---|---|---|---|---|---|---|
| F-SERP-01 | **Numeracja wyników organicznych** na google.* i eksport TOP N; „wyślij do listy URL / TF-IDF" | SA [P]; SQ overlay [P?] (Semrush: brak w nowej wersji; Backlinko: dostępny) | 4 | M | Kruche selektory SERP, więc fixture'y SERP w testach; ZD dla `www.google.pl`; tylko na stronie otwartej przez użytkownika | ZD |
| F-SERP-02 | **Ekstrakcja PAA, related searches, domen z AI Overview** (tylko to, co już widoczne) | SA PAA [P] | 4 | M | Bez automatycznych kliknięć (CAPTCHA) | ZD |

### 4.3 CRL — Lista URL / mini-crawler

| ID | Funkcja i opis | Źródło | Wart. | Koszt | Ryzyka | Dostęp |
|---|---|---|---|---|---|---|
| F-CRL-01 | **Analiza listy URL (raw HTML)** w pełnej karcie (⤢): status, title, description, H1, canonical, robots, indeksowalność, słowa (bez ekstrakcji danych — D-94); pauza, wznowienie, ponów nieudane | SF List mode [W]; [IS] urlList.js + batch | 4 | L | Działa w karcie rozszerzenia (nie w SW: brak `alarms`/`offscreen`), więc karta musi być otwarta. Jedno okno zgody na domeny | ZD+ |
| F-CRL-02 | ~~**Duplikaty**~~ **Poza zakresem (mini-crawler) — D-94.** title/description/H1 + near-duplicate (SimHash) | SF [W] | 4 | M | — | — |
| F-CRL-03 | ~~**Spider po linkach wewnętrznych**~~ **Poza zakresem — scrapowanie/crawling to IonScrape (D-94).** z limitem głębokości/URL | SF [W] | 3 | L | Obciążenie serwera klienta, więc throttling i twarde limity | ZD |

### 4.4 EXP — Eksport i raporty

| ID | Funkcja i opis | Źródło | Wart. | Koszt | Ryzyka | Dostęp |
|---|---|---|---|---|---|---|
| F-EXP-01 | **CSV / JSON** z każdej tabeli (UTF-8 BOM, separator `;` opcjonalnie) | SQ [P]; SA [P]; [IS] shared/export | 5 | S | Port z IonScrape | `downloads` |
| F-EXP-02 | **XLSX wieloarkuszowy** „raport strony" | [Z]; [IS] lib/xlsx | 4 | S | SheetJS już zwendorowany w IonScrape (Apache-2.0) | `downloads` |
| F-EXP-03 | **Raport HTML do druku/PDF** (`window.print()` w karcie rozszerzenia) | SQ PDF [P]; SA PDF [P] | 3 | M | — | — |
| F-EXP-04 | **Kopiuj jako Markdown** (podsumowanie + problemy) do briefu, maila lub LLM | [Z] | 4 | S | — | — |
| F-EXP-06 | **Szablony raportu „Dla klienta” / „Dla developera”** (v1.5.0): nagłówek wykonawcy z logo, klient / projekt, komentarz, zalecenia pogrupowane wg priorytetu z „dlaczego” i „co zrobić”, sekcja „Nie sprawdzono” | Przegląd funkcjonalności 2026-12 (F-04) | 5 | L | Logo tylko lokalnie (PNG / JPEG / WebP ≤ 200 KB); raport dla klienta nie może brzmieć jak opinia prawna (zastrzeżenie przy ciasteczkach) | `downloads` |
| F-EXP-07 | **Porównanie przed / po i dwóch adresów** (v1.5.0): dwie migawki obok siebie, diff słów, wynik na wspólnych regułach, eksport | Przegląd funkcjonalności 2026-12 (F-02 b, F-07) | 4 | M | Porównuje zapisane skróty — bez żądań | `downloads` |
| F-EXP-05 | **Migawki strony w czasie i porównanie** (title, meta, H1, canonical, schema, % CSR) | [Z]; [IS] diff.js, history.js | 4 | M | Budżet `storage.local` ~10 MB bez `unlimitedStorage` [IS], więc retencja i przycinanie | — |

### 4.5 A11Y i CFG

| ID | Funkcja i opis | Źródło | Wart. | Koszt | Ryzyka | Dostęp |
|---|---|---|---|---|---|---|
| F-A11Y-01 | **Kontrole dostępności istotne dla SEO:** alt, `lang`, nazwy linków i przycisków, kolejność nagłówków, etykiety formularzy, landmarki (własne reguły, bez axe-core w MVP) | SF Accessibility [W] | 3 | M | axe-core (MPL-2.0, ~500 KB) rozważyć później | AT |
| F-CFG-01 | **Ustawienia:** progi (title 30–60 zn./≤ 580 px, description 70–155 zn./≤ 990 px…), język PL/EN, domyślny wariant raw („użytkownik"/„bot"), limity kolejek, retencja migawek, **przełącznik trybu zaawansowanego** | SA [P]; [IS] options | 4 | S | — | `storage` |
| F-CFG-02 | **Własne reguły audytu** (JSON: selektor + warunek + waga) i profile (e-commerce, blog, lokalny biznes) | [Z] | 3 | M | Walidacja schematu reguł jak `recipeSchema.js` [IS] | — |

---

## 5. Macierz priorytetyzacji (wartość × koszt)

| | **S** | **M** | **L** | **XL** |
|---|---|---|---|---|
| **5** | UI-01…05, PCK-01, PCK-05, OVR-02, HDR-01, HDR-04, LNK-05, SCH-03, HTTP-01, IDX-03, IDX-06, CNT-02, SSR-06, SSR-07, EXP-01 | OVR-01, OVR-05, PCK-04, LNK-01, IMG-01, SCH-01, HTTP-03, HTTP-05, IDX-01, SSR-01, SSR-03, SSR-04, NET-03 | SSR-02 | NET-02 |
| **4** | UI-06, PCK-02, PCK-06, OVR-03, OVR-04, HDR-02, HDR-03, LNK-03, LNK-04, IMG-02, SOC-01, CNT-01, CNT-07, CWV-01, CWV-02, NET-04, NET-05, SSR-09, DEV-02, EXP-02, EXP-04 | LNK-02, HTTP-02, HTTP-04, HTTP-07, IDX-02, IDX-04, CNT-09, SSR-05, SSR-08, SSR-10, NET-01, NET-06, SERP-01, SERP-02, CRL-02, EXP-05 | SCH-02, CNT-03, CNT-04, CRL-01 | — |
| **3** | PCK-03, IMG-03, IDX-05, CNT-08, CWV-03, CWV-04, DEV-01, DEV-03, HTTP-06 | CNT-05, CNT-06, A11Y-01, EXP-03, CFG-02 | LNK-06, CRL-03, SSR-11, NET-07 | — |
| **2** | DEV-05 | — | — | — |

- **Szybkie wygrane (5–4 / S)** → MVP (v0.1.x).
- **Strategiczne (5 / L–XL):** SSR-02 i NET-02, czyli wyróżnik produktu. SSR w v0.2, NET w v0.3.
- **ADV (SSR-11, NET-07, HTTP-03)** są świadomie na końcu, za oceną popytu i ryzyka CWS (6.10).
- Kolejność wydań: [../ROADMAP.md](../ROADMAP.md), szczegóły: [02-ROADMAP.md](02-ROADMAP.md).

---

## 6. SSR vs CSR + mapa AJAX: analiza techniczna

### 6.1 Po co

- **Googlebot renderuje JS**, ale z opóźnieniem i budżetem; linki i treść tylko po JS są odkrywane później lub wcale [W].
- **Główne crawlery AI (GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot) nie renderują JS.** Pobierają pliki JS, ale ich nie wykonują. Wyjątki: Gemini (infrastruktura Googlebota) i AppleBot (Vercel/MERJ, 12.2024) [P].
- Dla freelancera to dowód per element do raportu dla klienta lub developera: „H1 i 70% opisu kategorii dopisuje JS z `GET /api/category/12`, więc ChatGPT tego nie widzi".

### 6.2 Klasy pochodzenia

| Klasa | Definicja | Kolor |
|---|---|---|
| **SSR** | Element (lub semantyczny odpowiednik) jest w raw HTML z tą samą treścią i atrybutami SEO | zielony |
| **SSR-zmieniony** | Jest w raw, ale JS zmienił tekst lub atrybut SEO (title, href, src, alt, content, rel) | pomarańczowy |
| **SSR-strumieniowany** | Treść jest w odpowiedzi dokumentu, ale w `<template>`/ukrytym kontenerze i przeniesiona inline-JS (React 18 streaming) | żółto-zielony |
| **tylko-dane-JS** | Tekst jest w raw HTML wyłącznie w `<script>` (`__NEXT_DATA__`, `self.__next_f.push`, `__NUXT__`) | żółty |
| **CSR-dodany** | Brak w raw HTML w jakiejkolwiek formie | niebieski |
| **SSR-usunięty** | Był w raw, nie ma go w finalnym DOM (noscript, fallback, A/B) | lista, przekreślenie |

**Pochodzenie jest semantyczne, nie oparte na tożsamości węzła.** Hydratacja może usunąć i odtworzyć identyczny węzeł. MutationObserver widzi wtedy remove+add, a klasa nadal brzmi SSR.

### 6.3 Pozyskanie raw HTML: tryby i kompromisy

W Chrome MV3 `webRequest` nie udostępnia ciał odpowiedzi (`filterResponseData` istnieje tylko w Firefoksie) [W]. W trybie podstawowym jedyną drogą jest więc **ponowne pobranie**.

| Wariant | Mechanizm | Wierność | Uprawnienia | Uwagi |
|---|---|---|---|---|
| **A. „Jak użytkownik"** (domyślny) | `fetch(location.href, {credentials:'include', cache:'no-store'})` z content scriptu ISOLATED (same-origin względem strony) | Średnia | AT | Przechodzi przez **SW strony**; `Sec-Fetch-Dest: empty` zamiast `document`; A/B, nonce, personalizacja |
| **B. „Jak bot"** | `fetch` z panelu (extension origin) z `credentials:'omit'`, `redirect:'follow'` | Średnia; bliżej Googlebota (bez sesji, bez SW strony) | ZD | Nie omija zgody: panel sprawdza `Permissions.contains` przed żądaniem |
| **B+UA** | jak B + reguła sesyjna `declarativeNetRequest` `modifyHeaders: User-Agent` dla żądań rozszerzenia | jw. | ADV (`declarativeNetRequestWithHostAccess`) | **Do weryfikacji:** czy reguła łapie żądania z kontekstu rozszerzenia |
| **C. CDP** (ADV) | `debugger.attach` → `Network.enable` → `Page.reload` → `Network.getResponseBody` po `loadingFinished` | Wysoka (te same bajty) | ADV (`debugger`) | Infobar [P]; puste body dla odpowiedzi z memory cache/SW, więc `Network.setCacheDisabled` |
| D. Serwer zewnętrzny | — | — | — | **Odrzucone** (zasada „zero serwerów") |

**Wykrywanie rozbieżności (A/B):** różny status, `ETag`/`Last-Modified`/długość dwóch kolejnych re-fetchy, `navigator.serviceWorker.controller !== null` („strona ma SW, raw mógł pochodzić z jego cache"), strona-wyzwanie (`cf-mitigated`, „Just a moment…"), różne singletony, których JS zwykle nie rusza (`<meta charset>`, liczba arkuszy).

**Parsowanie:** `DOMParser` w content scripcie albo w panelu. Pułapki:
- Dokument z `DOMParser` ma **wyłączony scripting flag**, więc `<noscript>` parsuje się jako znaczniki, a w żywym dokumencie jako tekst. Treść `<noscript>` oznaczamy jako „tylko dla no-JS".
- `<template>` jest inertny, więc szukamy w nim treści strumieniowanej (`<template id="B:0">`, `<div hidden id="S:0">`).
- Deklaratywny Shadow DOM wymaga `Document.parseHTMLUnsafe` (Chrome 124+) [W].

### 6.4 Dopasowanie raw ↔ rendered

Normalizacja: Unicode NFC, białe znaki → spacja, trim, encje, URL-e absolutne (względem `<base>`), opcjonalne usuwanie parametrów cache-busting.

| Typ | Klucz | Algorytm | „Zmieniony", gdy… |
|---|---|---|---|
| title, meta description/robots, canonical, `html[lang]`, og:* | klucz singletonu | słownik; wielokrotności to błąd | wartość ≠ |
| hreflang | `(hreflang, href)` | multizbiór | — |
| H1–H6 | `(poziom, tekst)` | LCS na sekwencji + fuzzy (Jaccard tokenów ≥ 0,8) | tekst ≠ na tej samej pozycji |
| Linki | `(href, anchor)` + landmark | multizbiór z licznikiem, potem po samym `href` | anchor/rel ≠ |
| Obrazy | `src`/1. URL `srcset`/`data-src` (alias lazy) | multizbiór | alt ≠ (lazy `data-src → src` = SSR) |
| JSON-LD | hash kanoniczny węzła (sortowane klucze, spłaszczony `@graph`) | słownik po `@id`/`@type` | ten sam `@id`, inna treść |
| Bloki treści (p, li, td, h*, blockquote) | shingle 5-tokenowe | indeks shingli z raw DOM **oraz** z tekstu `<script>`/`<template>` | 30–80% pokrycia; ≥ 80% = SSR / strumieniowany / tylko-dane-JS zależnie od miejsca trafienia |
| Main content | tokeny | diff Myersa O((N+M)D) | metryka % słów tylko-CSR |

**Gdzie liczymy:** content script zbiera odchudzoną strukturę (teksty, atrybuty SEO, ścieżki, `elementId`) i wysyła ją do panelu. Panel (strona rozszerzenia) parsuje raw i liczy diff w **Web Workerze** (`new Worker('shared/workers/diffWorker.js')` jest dozwolony w stronach rozszerzenia [W]). Nie potrzebujemy `offscreen`, bo analiza zawsze startuje z otwartego panelu.

### 6.5 Tryb podstawowy: wstrzyknięcie na żądanie vs „Przeładuj z nagrywaniem"

**Ograniczenie:** `chrome.scripting.executeScript({world:'MAIN'})` wstrzyknięty **po** załadowaniu strony nie złapie żądań, które już poszły, ani mutacji, które już nastąpiły (to samo ograniczenie jest zapisane w ROADMAP IonScrape).

| Etap | Co działa | Uprawnienia |
|---|---|---|
| **1. Analiza po fakcie** (domyślna, AT) | Pełna klasyfikacja SSR/CSR (6.3 + 6.4) **bez osi czasu**. Lista żądań sprzed wstrzyknięcia z `performance.getEntriesByType('resource')` (`initiatorType: fetch / xmlhttprequest / script / other`): URL, czasy, rozmiar, bez ciał. Atrybucja T1 na podstawie **rekonstruowanych ciał** (F-NET-05: ponowny GET z potwierdzeniem) | AT |
| **2. Obserwacja na żywo** (AT) | Hook MAIN i MutationObserver od teraz. Łapie przyszłe żądania: lazy-load, infinite scroll, kliknięcia w taby/filtry | AT |
| **3. „Przeładuj z nagrywaniem"** (ZD) | Panel prosi o zgodę na domenę (jeśli brak) → `chrome.scripting.registerContentScripts([{id:'ion-seo-rec-main', world:'MAIN', runAt:'document_start', matches:[origin+'/*'], js:['content/main/netHook.js','content/main/domHook.js'], persistAcrossSessions:false}, {id:'ion-seo-rec-iso', world:'ISOLATED', runAt:'document_start', js:['content/mutationLog.js']}])` → `tabs.reload` → po stabilizacji `unregisterContentScripts`. Pełna oś czasu i atrybucja wszystkich żądań od pierwszego bajtu | ZD (`scripting` + host permission; bez nowych uprawnień w manifeście) |

**Stabilizacja:** brak mutacji przez 2 s albo limit 30 s, albo przycisk „Zakończ nagrywanie". Nagranie (zdarzenia + indeks) trafia do panelu i `storage.session` per karta (`ionseo_rec_<tabId>`), a nie do `storage.local`.

**MutationObserver (ISOLATED, document_start):** `childList, subtree, attributes` (filtr atrybutów SEO), `characterData` wyłączane przy > 100k węzłów. Rekordy MO **nie mają znacznika czasu**: `performance.now()` w callbacku to moment dostarczenia batcha. MO widzi też wstawienia parsera, więc klasę zawsze ustala porównanie z raw (6.4), a MO daje tylko **czas** i **kandydatów do atrybucji**. Pamięć: `WeakMap` węzeł → `{firstSeen, lastChanged, n}`, bez serializacji w gorącej ścieżce.

**Soft navigation (SPA):** `navigation` API / hook `history.pushState` oznacza, że raw jest nieaktualny. Panel pokazuje „URL zmienił się bez przeładowania" i proponuje ponowny re-fetch nowego URL.

### 6.6 Hook sieci (MAIN world: `content/main/netHook.js`)

| Kanał | Hook | Ciało | Limity |
|---|---|---|---|
| `fetch` | wrapper `window.fetch` (zachowany `name`, `length`, `toString` natywny) | `response.clone().text()` dla `json`, `text/*`, `x-component` (RSC), `graphql` | 2 MB/odp., 20 MB łącznie |
| XHR | `open`/`send` + `loadend` | `responseText` dla `responseType ∈ {'', 'text', 'json'}` | jw. |
| WebSocket | wrapper konstruktora + własny listener `message` | ostatnie 200 wiadomości tekstowych, ≤ 64 KB każda | binarne: hash + rozmiar |
| EventSource | wrapper konstruktora | jw. | — |
| JSONP / `<script>` | MO na `script[src]` + Resource Timing | brak | — |
| Workery, SW strony, iframe cross-origin | **niewidoczne** | — | Resource Timing (metadane) lub ADV |

**MAIN → ISOLATED:** `CustomEvent` na prywatnym kanale z jednorazowym tokenem przekazanym przy wstrzyknięciu. Strona może zdarzenia podsłuchać lub podrobić, więc **dane z MAIN są niezaufane**: walidacja kształtu, limity, brak `innerHTML` przy renderowaniu w panelu. Do MAIN nie przekazujemy niczego wrażliwego.

**Ryzyko psucia stron:** hooki działają **tylko** podczas obserwacji lub nagrywania. Wrappery są minimalne, a nie podmieniamy `Promise` (podklasa psuje `instanceof`, species i biblioteki). Przy konflikcie (zone.js, Sentry) jest przełącznik „bez hooków sieci" (atrybucja T1 tylko z rekonstrukcji ciał).

### 6.7 Korelacja żądanie → mutacja → element (F-NET-02)

Atrybucja jest **per element i per atrybut**. Każda ma `method` i `confidence`.

**T1: dopasowanie treści (trzon).** Indeks z ciał: liście JSON (stringi ≥ 4 znaki po normalizacji i odescapowaniu HTML-in-JSON), RSC i GraphQL jako tekst, fragmenty HTML jako tekst węzłów. Klucze: shingle 3-tokenowe → `requestId[]` + słownik wartości dokładnych (URL-e, ID, SKU). Dla elementu CSR-dodany/SSR-zmieniony: tekst i atrybuty → zapytanie. Wynik = pokrycie × **unikalność** (IDF w obrębie wszystkich odpowiedzi; „true", „PLN", „Dodaj do koszyka" ważą mało) × warunek czasowy (odpowiedź zakończona przed `firstSeen`). Pewność: wysoka ≥ 0,8 przy jednym dominującym żądaniu, średnia 0,5–0,8, niska < 0,5.

**T2: synchroniczny handler (pewne, ale wąskie).** Wrappery `onload`/`onreadystatechange`/`addEventListener('load')` XHR i `message` WS/ES: `mo.takeRecords()` przed callbackiem, callback, `takeRecords()` po nim. Mutacje z drugiego zrzutu wykonał handler żądania R. Działa dla vanilla JS, jQuery i wstawek GTM. **Nie działa** dla React/Vue/Svelte, bo render jest odroczony (scheduler `MessageChannel`, `nextTick`). Dla `fetch` nie ma T2 (świadomie nie podmieniamy `Promise`).

**T3: kontekst asynchroniczny (eksperyment, domyślnie wyłączony).** Propagacja `requestId` przez `setTimeout`, `queueMicrotask`, `requestAnimationFrame`, `MessageChannel`, `scheduler.postTask` (wzorzec Zone.js). Kontekst gubi się na natywnym `await`, a konflikty z zone.js są realne. T3 tylko **podnosi** pewność T1, nigdy sam nie daje „wysokiej". **Stan v1.4.0 (D-144):** wdrożone jako eksperyment w Ustawieniach (`netT3`, domyślnie wyłączone): setTimeout, queueMicrotask, requestAnimationFrame, scheduler.postTask i MessageChannel, kontekst z handlerów XHR / WebSocket / SSE, głębokość ≤ 4, ≤ 3 s; zgodne T1 → +1 poziom, sprzeczne → tylko dowód w `evidence`.

**T4: okno czasowe (najsłabsze).** Element pojawił się ≤ 300 ms po zakończeniu jedynego żądania JSON w tym oknie. Zawsze „niska", etykieta „zbieżność czasowa".

**Atrybucja do skryptu (F-NET-06):** `content/main/domHook.js` owija `append/appendChild/insertBefore/replaceChildren/setAttribute` i settery `innerHTML/textContent` **tylko dla elementów SEO** (`title`, `meta`, `link`, `script[type="application/ld+json"]`, `h1`–`h6`, `a`) i zapisuje `new Error().stack` → host skryptu.

### 6.8 Nakładka i podświetlenia (`content/highlighter.js`)

- Host `<ion-seo-overlay>` pod `document.documentElement`, **closed Shadow DOM**, `position:fixed; inset:0; pointer-events:none; z-index:2147483647`. Boksy są liczone z `getBoundingClientRect` w `requestAnimationFrame` po scroll/resize. Style elementów strony zostają nietknięte. Hover-picker korzysta z tego samego hosta (port `overlay.js` [IS]).
- Klik w boks wysyła `elementId` do panelu (`runtime.sendMessage`); panel przewija listę. Klik w wiersz panelu wywołuje `scrollIntoView` + pulsowanie boksu.
- Strona usunie hosta → MO odtwarza go (maks. 3 razy).

### 6.9 Przypadki brzegowe

| Przypadek | Skutek | Mitygacja |
|---|---|---|
| A/B, personalizacja | Fałszywe „SSR-zmieniony" | Wariant B (bez cookies) + 2 re-fetche → flaga „niestabilny" |
| Hydratacja z wymianą węzłów | Fałszywe remove+add | Klasyfikacja semantyczna |
| React streaming, RSC, Nuxt payload | Treść jest w HTML, ale nie w DOM | Klasy „strumieniowany" / „tylko-dane-JS" |
| SW strony | Re-fetch z cache SW | Detekcja `serviceWorker.controller` + wariant B |
| Shadow DOM | MO nie widzi wnętrza | W nagrywaniu hook `attachShadow` w MAIN (także closed); poza nagrywaniem tylko otwarte rooty |
| iframe cross-origin | Brak dostępu | Zgoda na domenę ramki (jak [IS]) |
| Wirtualizacja / infinite scroll | Elementy poza viewportem nie istnieją | Komunikat + „przewiń i zbierz" (silnik przewijania z [IS] screenshot.js) |
| CSP / Trusted Types | `scripting` w MAIN nie wymaga `eval` ani inline | W nakładce zero `innerHTML` |
| Bardzo duże SPA | Narzut MO i hooków | Budżety, stabilizacja, przełącznik „bez hooków" |

### 6.10 Tryb zaawansowany (`webRequest` / `debugger`): czy warto?

| Aspekt | `webRequest` (optional) | `debugger` (optional) |
|---|---|---|
| Daje | Pełny łańcuch hopów z kodami i nagłówkami (także nawigacji karty), nagłówki dokumentu bez re-fetcha, badge przy każdej nawigacji | Raw HTML bajt w bajt, ciała wszystkich żądań (także SW i workerów), initiator stack, `DOMSnapshot` (zamknięte shadow rooty, computed style) |
| Koszt UX | Prośba o uprawnienie w kontekście; zdarzenia tylko dla hostów ze zgodą (każdy host łańcucha osobno) | **Pasek „rozszerzenie debuguje przeglądarkę"** we wszystkich oknach na czas sesji; zamknięcie paska kończy sesję [P]. Kolizja z otwartymi DevTools; blokowalne polityką firmową [P] |
| CWS | Uzasadnienie w formularzu uprawnień; przy `optional_permissions` niskie ryzyko [W] | Wysokie ryzyko dłuższej recenzji i pytań [W]; trzeba udowodnić, że służy single purpose |
| Zgodność z zasadami IonScrape | Łamie „zakaz `webRequest`", ale tylko opt-in | Łamie „zakaz `debugger`", ale tylko opt-in |
| Kod | ~16 h | ~32 h + testy ręczne (CDP nie jest mockowalny w jsdom w sensowny sposób) |

**Rekomendacja:**
1. **MVP i v0.x: wyłącznie tryb podstawowy.** Pokrywa ~85% wartości: SSR/CSR per element, mapę AJAX z nagrywaniem, nagłówki z re-fetcha.
2. **`webRequest` jako pierwsze uprawnienie ADV (v0.6)**, wyłącznie dla F-HTTP-03 (łańcuch przekierowań) i badge. Najczęstsza potrzeba SEO (migracje, 301) bez akceptowalnej alternatywy lokalnej (6.11).
3. **`debugger` dopiero po v1.0**, jeśli pojawi się realny problem z wiernością re-fetcha (np. wielu klientów z SW/A/B). Do decyzji właściciela, patrz pytania w 02-ROADMAP.
4. ADV włącza się w Ustawieniach (przełącznik + opis konsekwencji + `permissions.request` w geście). Wyłączenie usuwa uprawnienie (`permissions.remove`).

### 6.11 Śledzenie przekierowań bez `webRequest`: analiza alternatyw

| Opcja | Co daje | Werdykt |
|---|---|---|
| `fetch(url, {redirect:'manual'})` | `opaqueredirect`: status 0, brak nagłówków i `Location` (specyfikacja Fetch) [W] | **Nie daje łańcucha** |
| `fetch(url, {redirect:'follow'})` | `response.redirected` + finalny `response.url` | Tylko „czy było przekierowanie" i cel końcowy (F-HTTP-02) |
| `PerformanceNavigationTiming.redirectCount`, `redirectStart/End` | Liczba i czas przekierowań **same-origin** nawigacji (cross-origin zeruje bez TAO) [W] | Uzupełnienie F-HTTP-02 |
| `declarativeNetRequest` + `onRuleMatchedDebug` (`declarativeNetRequestFeedback`) | Tylko dla rozszerzeń rozpakowanych; nie daje nagłówków odpowiedzi [W] | **Odrzucone** |
| Nawigacja ukrytej karty + `tabs.onUpdated` | Pośrednie URL-e nie są raportowane dla przekierowań HTTP | **Odrzucone** |
| Serwerowy trace (własny endpoint lub publiczne narzędzie) odpytywany na kliknięcie | Pełny łańcuch z perspektywy serwera | Łamie „zero serwerów". Dopuszczalny tylko jako **wyjątek na kliknięcie**: link „Otwórz w zewnętrznym sprawdzaczu przekierowań" (URL trafia do usługi trzeciej, jak r.jina.ai w IonScrape). Bez wysyłania danych w tle |
| **`webRequest` optional (ADV)** | Pełny łańcuch lokalnie | **Rekomendowane** jako opt-in (6.10) |

**Rekomendacja:** w trybie podstawowym F-HTTP-02 (finalny URL, meta refresh, JS, `redirectCount`) + wyjątek link-out na kliknięcie. Pełny łańcuch (F-HTTP-03) w v0.6 jako ADV przez `optional_permissions: ["webRequest"]`.

### 6.12 Diagram: analiza z nagrywaniem

```mermaid
sequenceDiagram
    participant U as Użytkownik
    participant P as Panel boczny
    participant SW as Service worker
    participant ISO as Content script (ISOLATED)
    participant MAIN as netHook/domHook (MAIN)
    participant W as Web Worker (diff)
    U->>P: „Przeładuj z nagrywaniem" (gest)
    P->>P: Permissions.request(origin) jeśli brak
    P->>SW: MSG.REC_START {tabId, origin}
    SW->>SW: scripting.registerContentScripts (MAIN + ISOLATED, document_start)
    SW->>ISO: tabs.reload(tabId)
    Note over MAIN,ISO: hooki fetch/XHR/WS + MutationObserver od pierwszego bajtu
    MAIN-->>ISO: CustomEvent: żądania + ciała (limity)
    ISO->>ISO: firstSeen, T2 (takeRecords), stabilizacja 2 s
    ISO->>ISO: fetch(location.href) → raw HTML (wariant A)
    ISO->>P: raw + struktura rendered + zdarzenia
    P->>W: dopasowanie 6.4 + indeks T1
    W-->>P: klasy + atrybucje
    P->>SW: MSG.REC_STOP → unregisterContentScripts
    P->>ISO: MSG.HIGHLIGHT (klasy)
    U->>ISO: PPM „Skąd pochodzi ten element"
    ISO->>P: elementId → „GET /api/… (pewność wysoka)"
```

---

## 7. Odrzucone funkcje i wyjątki sieciowe

### 7.1 Funkcje świadomie odrzucone

| Funkcja | Źródło | Powód |
|---|---|---|
| Metryki płatnych baz (Semrush, Ahrefs DR, Similarweb) | SQ [P]; SA [P] | Konta, API i koszty łamią „zero kont/serwerów"; ToS |
| WHOIS, wiek domeny, IP/kraj, strony na tym samym IP, DNS | SA [P] | Wymaga serwerów zewnętrznych; niska wartość |
| SERP overlay z metrykami każdego wyniku | SQ [P?] | Masowe zapytania zewnętrzne; ToS Google |
| Monitoring odpowiedzi asystentów AI | SA Query Fan-Out [P] | Poza single purpose; scrapowanie UI czatów. Ewentualnie osobna wtyczka |
| Integracje GSC / GA4 / URL Inspection (OAuth) | SA GSC [P]; SF [W] | Konto Google OAuth, weryfikacja scope'ów i komunikacja z API łamią zasady; autor ma osobny GSC Scraper (wzmianka w layout.js [IS]) |
| CrUX / PSI API z kluczem w tle | [Z] | Zastąpione linkiem na kliknięcie (F-CWV-04) |
| Yandex Webmaster / liczniki Yandex | SA [P] | Rynek PL |
| Rank tracking, wolumeny fraz, autocomplete z endpointu Google | [Z] | Automatyczne zapytania do Google, dane płatne |
| Pełny crawler z renderowaniem JS | SF [W] | Rozszerzenie nie jest crawlerem; jest SF. Mamy listę URL raw (F-CRL-01) |
| Globalne wyłączanie JS (`contentSettings`) | WD [W] | Nowe uprawnienie i ryzyko nieprzywrócenia ustawienia. Zastąpione F-SSR-06 (sandbox iframe) |
| Wyczyść cache/cookies domeny (`browsingData`) | WD [W] | Szerokie uprawnienie; DevTools to robią |
| Formularze, linijka, color picker, resize okna | WD [W] | Pokryte przez DevTools; zero wartości SEO |
| Walidacja HTML W3C (wysyłka strony) | WD [W] | Wysyłka treści klienta; zostaje link na kliknięcie |
| Sprawdzanie pisowni | SF [W] | Słownik PL kilka MB; niska wartość |
| Generowanie meta/treści LLM | [Z] | Poza single purpose; klucze i sieć. Zostaje „Kopiuj jako Markdown" (F-EXP-04) |
| NER/ML lokalnie (ONNX) | [Z] | Rozmiar > 50 MB, jakość PL |
| `offscreen`, `alarms`, `webNavigation`, `tabs` | — | Niepotrzebne: obliczenia w panelu, brak zadań w tle (lista URL działa w karcie ⤢) |

### 7.2 Wyjątki sieciowe na kliknięcie (wzór: „Otwórz w r.jina.ai")

Każdy wyjątek otwiera nową kartę z adresem usługi i URL-em strony. Żadnych danych w tle, bez dodatkowych uprawnień. Każdy jest opisany w README → Prywatność.

| Przycisk | Co trafia na zewnątrz |
|---|---|
| „Otwórz w Rich Results Test" / „Schema Markup Validator" | URL strony → Google / schema.org |
| „Otwórz w PageSpeed Insights" | URL strony → Google |
| „Otwórz w validator.w3.org" | URL strony → W3C |
| „Otwórz w zewnętrznym sprawdzaczu przekierowań" (konkretna usługa do wyboru, pytanie w 02) | URL → usługa trzecia |

---

## 8. Źródła

- Link Redirect Trace (opis twórcy): <https://addons.mozilla.org/firefox/addon/link-redirect-trace-addon/>, <https://chrome.google.com/webstore/detail/link-redirect-trace/nnpljppamoaalgkieeciijbcccohlpoh>
- SEOquake: <https://semrush.com/blog/seoquake-relaunch>, <https://backlinko.com/hub/seo/seoquake-usage>, <https://addons.mozilla.org/en-US/firefox/addon/3036>
- SiteAnalyzer SEO Tools (pełna lista funkcji): <https://site-analyzer.pro/soft/seo-extension>; listing: <https://chromewebstore.google.com/detail/lefbdkondfcnlfplglcnjjncgdficmhc>
- Web Developer: <https://github.com/chrispederick/web-developer> (GPL-3.0); historia (3.0 = MV3, 2024): <https://chrispederick.com/work/web-developer/history/chrome/>. Strona główna i help: 403
- Screaming Frog: <https://www.screamingfrog.co.uk/seo-spider/user-guide/tabs/> (403; funkcje oznaczone [W])
- Crawlery AI a JS: <https://vercel.com/blog/the-rise-of-the-ai-crawler>
- Chrome API: `scripting` (world MAIN/ISOLATED, `registerContentScripts`) <https://developer.chrome.com/docs/extensions/reference/api/scripting>; `debugger` (infobar, domeny CDP, polityki) <https://developer.chrome.com/docs/extensions/reference/api/debugger>; `declarativeNetRequest` <https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest>
- Wzorzec implementacyjny: IonScrape (`manifest.json`, `background/background.js`, `background/captureMenu.js`, `shared/layout.js`, `shared/messaging.js`, `shared/permissions.js`, `content/overlay.js`, `content/selectorEngine.js`, `ROADMAP.md`, `README.md`)
- Druga opinia o projekcie SSR/CSR: DeepSeek-reasoner (2026-12-20). Uwzględnione: brak znaczników czasu w MO, batching React/Vue a T2, RSC `text/x-component`, reset bazy przy soft navigation, ryzyko podklasy `Promise`, `DOMSnapshot` w CDP.
- Review algorytmu dopasowania S5 (DeepSeek-reasoner, 2026-12-20): „SSR” bloku tylko przy dokładnym tekście, parowanie nagłówków w lukach LCS tylko przy podobieństwie, korpus „danych JS” tylko ze znanych korzeni, krótkie teksty po granicach słów, limit D Myersa bez fałszywego „równe” — wdrożone (DECYZJE D-43).
