# Audyt GDPR/RODO i prywatności strony (propozycja v1.2–v1.3)

Status: **wszystkie funkcje ✅** — część 1 w v1.2.0 (2026-12-20): F-GDPR-01, 05, 06, 07, 08, 09 + F-RES-06 „zasoby przed zgodą” (D-121, D-128); **część 2 w v1.3.0 (2026-12-21): F-GDPR-02, 03, 04, 10** (D-132…D-134). Moduł „Prywatność / RODO" (grupa wyłączalna w Ustawieniach → Moduły, bez uprawnień). **Reguły czekają na weryfikację prawną właściciela (O-4)** — w kodzie `legalReview: 'pending'`.

**Zastrzeżenie (musi być w UI i raporcie):** narzędzie wykonuje techniczne kontrole zgodności strony i wskazuje ryzyka; to nie jest porada prawna ani gwarancja zgodności. Reguły oznaczamy poziomem: **Fakt techniczny** (np. cookie ustawione przed zgodą) / **Ryzyko** (zwykle naruszenie wg praktyki organów, np. brak przycisku „Odrzuć") / **Wskazówka**. Podstawy prawne i orzecznictwo (RODO, dyrektywa ePrivacy, polskie prawo komunikacji elektronicznej, wytyczne EDPB/UODO/CNIL) podajemy jako linki z datą sprawdzenia i wymagają weryfikacji prawnej przed wdrożeniem reguł.

## 1. Funkcje
| ID | Funkcja | Jak (lokalnie) | Zależności | Koszt |
|---|---|---|---|---|
| F-GDPR-01 ✅ v1.2.0 | **Wykrywanie CMP/banera zgód:** Cookiebot, OneTrust, Usercentrics, CookieYes, Complianz, Iubenda, Didomi, Klaro, własne; IAB TCF (`__tcfapi`), Google Consent Mode v2 (parametry `gcs`/`gcd`, `dataLayer` `consent`) | sygnatury DOM/JS + dataLayer + nagrane żądania | recorder (v0.3) | M |
| F-GDPR-02 ✅ v1.3.0 (D-133) | **Test „przed zgodą":** po wejściu jak nowy użytkownik (czysty stan) — lista ciasteczek, wpisów storage i żądań do domen trackerów ustawionych/wykonanych PRZED interakcją z banerem | „tryb czysty" (F-CKI-05) + F-RES-06 + klasyfikacja F-CKI-02/F-RES-02 | v1.1 moduły Cookies/Zasoby | L |
| F-GDPR-03 ✅ v1.3.0 (D-133) | **Test „po odrzuceniu" i „po akceptacji":** kroki półautomatyczne (użytkownik klika w banerze, wtyczka porównuje stan przed/po): czy po „Odrzuć" trackery nadal działają; czy Consent Mode faktycznie zmienia parametry | porównanie nagrań | F-GDPR-02, F-HAR-04 | M |
| F-GDPR-04 ✅ v1.3.0 (D-132) | **Kontrola banera (UI/dark patterns):** obecność przycisku „Odrzuć wszystkie" na pierwszej warstwie, równorzędność przycisków (rozmiar/kontrast/kolor), zaznaczone domyślnie kategorie, „akceptując/korzystając ze strony", link do polityki i do zmiany zgody (reopen), brak „cookie wall" | analiza DOM/CSS banera (heurystyka, poziom pewności) | F-GDPR-01 | M |
| F-GDPR-05 ✅ v1.2.0 | **Trackery i piksele:** GA/GA4, GTM, Meta Pixel, TikTok, LinkedIn Insight, Hotjar/Clarity, reklamy, czcionki/CDN zewn. (Google Fonts, jsDelivr…), embedy (YouTube bez `-nocookie`, mapy), widgety; tabela: domena, cel, kraj/jurysdykcja operatora z lokalnej listy, wymaga zgody?, czy załadowany przed zgodą | lokalna wersjonowana baza domen + nagrania | F-RES-02 | M |
| F-GDPR-06 ✅ v1.2.0 | **Transfery poza EOG (heurystyka):** domeny z lokalnej listy operatorów spoza EOG/USA; wskazanie do weryfikacji (DPF, SCC) — bez zapytań sieciowych | lokalna lista | F-GDPR-05 | S |
| F-GDPR-07 ✅ v1.2.0 | **Formularze:** pola danych osobowych, zgody (checkbox niezaznaczony domyślnie, osobne zgody marketingowe, link do polityki przy formularzu), formularz po HTTP, `autocomplete`, informacje o administratorze/celu, newsletter double opt-in (wskazówka), ReCAPTCHA jako 3rd party | DOM | — | M |
| F-GDPR-08 ✅ v1.2.0 | **Dokumenty i dane administratora:** obecność i dostępność z każdej podstrony linków: polityka prywatności, polityka cookies, regulamin, dane firmy/kontakt (imprint), IOD/kontakt w sprawach danych; język zgodny ze stroną; data aktualizacji | linki + (opcjonalnie, na kliknięcie) pobranie dokumentu same-origin i szukanie sekcji: administrator, cele, podstawy, odbiorcy, okresy, prawa, skarga do organu (UODO), transfery | rawFetch | M |
| F-GDPR-09 ✅ v1.2.0 | **Higiena techniczna prywatności:** HTTPS/HSTS, mixed content, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-*`, ciasteczka `Secure/HttpOnly/SameSite`, wycieki danych osobowych w URL (e-mail, ID), fingerprinting (Canvas/AudioContext/`navigator` API wywoływane przez skrypty 3rd party — z hooków) | nagłówki (F-HTTP-*), cookies, hooki domHook/netHook | F-HTTP, F-CKI-03 | M |
| F-GDPR-10 ✅ v1.3.0 (D-134) | **Raport RODO/prywatności:** wynik per obszar (CMP, przed zgodą, trackery, formularze, dokumenty, technika) z poziomami Fakt/Ryzyko/Wskazówka, dowodami (zrzut listy, żądania, ciasteczka), zaleceniami naprawy dla developera/marketera, eksport PDF/Markdown/CSV; porównanie przed/po poprawkach (migawki) | port raportu z S10 | F-GDPR-01…09 | M |

## 2. Wydania i zależności
| Wydanie | Zakres | Uwagi |
|---|---|---|
| v1.2.0 ✅ | F-GDPR-01, 05, 06, 07, 08, 09 (bez pełnego trybu „przed zgodą") + F-RES-06 | tylko obserwacja bieżącej strony; „zasoby przed zgodą” = żądania sprzed pierwszej interakcji z kartą (Event Timing), pewne po trybie czystym (D-121) |
| v1.3.0 ✅ | F-GDPR-02, 03, 04, 10 | „przed zgodą" w czystym stanie = tryb czysty z opcjonalnym `cookies` (+ `browsingData` dla HTTP cache), potwierdzenie w karcie „Test zgód”; bez uprawnień: nowe okno incognito (użytkownik włącza „Zezwól w trybie incognito") i „bieżący stan” z oceną pewności — opisane w UI i README (D-133). Kroki „po odrzuceniu” / „po akceptacji”: użytkownik klika w banerze na stronie, panel zapisuje stan i porównuje. Ocena banera z pomiaru w przeglądarce (D-132). Raport do druku / PDF, zalecenia per adresat, migawki RODO w `storage.local` bez wartości (D-134) |

## 3. Prywatność i uprawnienia
- Zero wysyłania danych na zewnątrz; listy trackerów/operatorów/CMP są lokalne, wersjonowane z datą, aktualizowane z wydaniem wtyczki.
- Brak nowych uprawnień ponad `docs/04` (cookies, browsingData, webRequest — wszystkie opt-in).
- Dokument polityki pobierany tylko po kliknięciu i tylko z tej samej domeny.
- Test „przed zgodą" nie klika w baner sam (zgoda to czynność użytkownika) — wtyczka tylko obserwuje i porównuje.

## 3a. Jak działa część 2 (v1.3.0)
- **Ocena banera (F-GDPR-04, `shared/seo/banner.js`):** pomiar w przeglądarce bez klikania — tekst przycisków (PL/EN/DE), wymiary, czcionka, kolory i kontrast WCAG, tło przycisku vs link, przełączniki kategorii, „korzystając ze strony…”, link do polityki, ×, nakładka / pokrycie ekranu / blokada przewijania, widżet lub link „Ustawienia cookies”. Progi zachowawcze: powierzchnia ≥ 1,5×, kontrast „Odrzuć” < 3:1 przy „Akceptuj” ≥ 4,5:1, czcionka ≥ 1,2× (tylko wskazówka).
- **Test zgód (F-GDPR-02/03, `shared/seo/consentTest.js`):** 1) „Przed zgodą” — czysty stan (tryb czysty) albo bieżący stan; 2) użytkownik klika „Odrzuć” na stronie → „Zapisz stan po odrzuceniu”; 3) (po ponownym czystym stanie) „Akceptuj” → „Zapisz stan po akceptacji”. Porównanie: usługi zwykle wymagające zgody wywołane po decyzji, ciasteczka analityczne / marketingowe (nazwy), Web Storage (nazwy kluczy), Consent Mode (`gcs`, `consent update`), ciasteczko decyzji CMP, przeładowanie strony (`timeOrigin`). Google z samym sygnałem odmowy (G100) = wskazówka, nie ryzyko.
- **Raport (F-GDPR-10, `shared/seo/privacyReport.js`):** stan obszarów (wymaga uwagi / do sprawdzenia / bez uwag technicznych), zalecenia dla developera / marketingu / ochrony danych, raport do druku / PDF i .html z zastrzeżeniem, eksport MD / JSON / CSV, migawki RODO (≤ 30, bez wartości, adres bez zapytania) z porównaniem przed/po poprawkach.

## 4. Ograniczenia i ryzyka
- Heurystyki banerów dają fałszywe alarmy/braki (niestandardowe CMP, banery w Shadow DOM/iframe, baner ładowany z opóźnieniem) → poziom pewności i możliwość ręcznego oznaczenia.
- Klasyfikacja „wymaga zgody?" zależy od interpretacji (np. analityka bez cookie, serwerowy GTM, first-party analytics) — raportujemy fakty, nie wyroki.
- Lokalna baza trackerów wymaga utrzymania; po dacie ważności UI ostrzega o nieaktualności.
- Ruch serwerowy (server-side tagging, przetwarzanie po stronie serwera) jest niewidoczny dla wtyczki — wprost w raporcie.
- Ryzyko wizerunkowe/prawne: raport nie może używać języka „strona narusza RODO"; używa „wykryto zachowanie, które zwykle wymaga zgody".
- Wymaga konsultacji prawnej reguł przed publikacją modułu (decyzja użytkownika; możliwy partner/konsultant) — O-4, także progi banera i treść zaleceń z v1.3.0.
- v1.3.0: test zgód widzi ciasteczka serwisu strony (bez ciasteczek innych domen, np. `IDE` doubleclick) i żądania z Resource Timing tej karty (bez ramek innych domen, workerów, serwera); ocena banera to wygląd w chwili odczytu (animacje, warianty A/B i tryb ciemny mogą dać inny wynik); wywołania Canvas/Audio API przez skrypty (fingerprinting poza znanymi bibliotekami) nie są śledzone.
