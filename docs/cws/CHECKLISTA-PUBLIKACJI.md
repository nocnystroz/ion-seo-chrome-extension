# Ion SEO 1.7.2 — checklista publikacji w Chrome Web Store

Te kroki wykonuje **właściciel**: konto, płatność, weryfikacja i publikacja to działania nieodwracalne / na zewnętrznym koncie (Claude ich nie wykonuje — D-98).

**Data sprawdzenia wymagań CWS: 2026-12-20.** Źródła (dokumentacja Chrome for Developers): [Register](https://developer.chrome.com/docs/webstore/register), [Images](https://developer.chrome.com/docs/webstore/images), [Store listing](https://developer.chrome.com/docs/webstore/cws-dashboard-listing), [Privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy), [Distribution](https://developer.chrome.com/docs/webstore/cws-dashboard-distribution), [Review process](https://developer.chrome.com/docs/webstore/review-process), [Limited Use](https://developer.chrome.com/docs/webstore/program-policies/limited-use), [User Data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), [Permissions policy](https://developer.chrome.com/docs/webstore/program-policies/permissions), [manifest `name`](https://developer.chrome.com/docs/extensions/reference/manifest/name). Kwota opłaty (5 USD) — strona Register mówi tylko o „one-time registration fee”, kwotę potwierdzają źródła wtórne [W]; zobaczysz ją w panelu przed zapłatą.

## 1. Konto deweloperskie (decyzje właściciela)

- [ ] Decyzja: zakładam konto CWS (jednorazowa opłata rejestracyjna, ok. **5 USD**) — **TAK / NIE**: ______
- [ ] E-mail deweloperski (nie da się go zmienić po utworzeniu konta — wg strony Register; najlepiej osobny, często sprawdzany): ______
- [ ] Kraj/region rejestracji na liście obsługiwanych (strona Register)
- [ ] Akceptacja Developer Agreement i Program Policies
- [ ] Weryfikacja tożsamości / statusu (np. „trader” w UE) — jeśli panel o nią poprosi; oficjalna strona Register jej nie opisuje [W], wymagania zobaczysz w panelu: ______

## 2. Polityka prywatności pod publicznym adresem

- [ ] Opublikuj `docs/PRIVACY.md` (PL + EN, z oświadczeniem Limited Use — sekcja 6) jako zwykłą stronę WWW, np. podstrona ion301.com
- [ ] **Adres po publikacji:** ______________________ (nie wymyślamy go — wpisz faktyczny)
- [ ] Wklej adres w Dashboard → Privacy practices → Privacy policy oraz (opcjonalnie) w README

## 3. Paczka

- [ ] `./scripts/build-zip.sh` → **`dist/ion-seo-v1.7.2.zip`** (skrypt sprawdza, że `_locales` są aktualne i że w ZIP-ie nie ma tests/docs/scripts/node_modules/package*.json)
- [ ] `npm test` zielony i `scripts/verify-chromium.js` na rozpakowanym ZIP-ie (instrukcja w nagłówku skryptu)
- [ ] Ręczna lista kontrolna w Chrome stabilnym: [docs/RECZNA-LISTA-KONTROLNA.md](../RECZNA-LISTA-KONTROLNA.md) — co najmniej sekcje „blokujące wydanie”
- [ ] Upload ZIP-a w Dashboard → New item

## 4. Store listing

- [ ] Teksty z [LISTING.md](LISTING.md): opis PL (język domyślny) i EN, kategoria Developer Tools
- [ ] Nazwa i krótki opis pochodzą z manifestu (`_locales`): „Ion SEO” (7 zn.), opis 124 / 122 zn. (limit 132; `name` w manifeście ≤ 75 zn.)
- [ ] Ikona 128×128 (z paczki), zrzuty 1280×800: `docs/cws/assets/screenshots/pl/*.png` dla PL, `.../en/*.png` dla EN (min. 1, maks. 5 na język)
- [ ] Mały kafelek 440×280 `docs/cws/assets/promo-small-440x280.png` (bez niego pozycja w wynikach jest niżej); marquee 1400×560 `promo-marquee-1400x560.png` (opcjonalnie)
- [ ] Bez słów kluczowych na siłę, bez nazw konkurencyjnych wtyczek, bez obietnic niezweryfikowanych (polityka Keyword spam) — teksty w LISTING.md są pod to pisane
- [ ] Strona domowa / wsparcie (opcjonalnie): ______

## 5. Privacy practices

- [ ] Teksty z [PRIVACY-PRACTICES.md](PRIVACY-PRACTICES.md): single purpose, uzasadnienie **każdego** uprawnienia (`storage`, `activeTab`, `scripting`, `downloads`, `sidePanel`, `contextMenus`, hosty opcjonalne, `webRequest`, `cookies`, `browsingData`, `declarativeNetRequestWithHostAccess` opcjonalne), „No remote code”, typy danych (Website content, Web browsing activity, od v1.1.0 także Authentication information, od v1.2.0 zachowawczo także User activity — wszystko przetwarzane lokalnie, D-131), trzy certyfikacje, URL polityki

## 6. Dystrybucja i widoczność (decyzja właściciela)

- [ ] **Widoczność:** Public / **Unlisted (zalecane na start, D-04)** / Private (testerzy): ______
- [ ] Regiony: wszystkie / wybrane: ______
- [ ] Wszystkie trzy warianty widoczności przechodzą tę samą recenzję i mają te same wymagania (strona Distribution)

## 7. Pułapki recenzji i jak je uzasadnić

Recenzja „zwykle kilka dni, może potrwać kilka tygodni”; dłużej przy **szerokich uprawnieniach do hostów i uprawnieniach wrażliwych**, przy nowych kontach i nowych pozycjach (strona Review process). Ion SEO ma takie sygnały (od v1.1.0 — sześć):

| Sygnał | Dlaczego jest | Jak bronić (w uzasadnieniu i ewentualnej odpowiedzi recenzentowi) |
|---|---|---|
| `optional_host_permissions: http://*/*, https://*/*` | domena analizowanej strony nie jest znana z góry | **opcjonalne**, nic nie jest przyznane przy instalacji; zgoda per domena w natywnym oknie Chrome, w geście użytkownika; Whitelist Manager z cofaniem; bazowa analiza działa na samym `activeTab` (zgodne z zasadą „najwęższe uprawnienia”) |
| `webRequest` (opcjonalne) | pełny łańcuch przekierowań 3xx z kodami; od v1.2.0 nagłówki do pliku HAR i audytu cache | opt-in w Ustawieniach, domyślnie wyłączone, tylko obserwacja (bez `webRequestBlocking`, bez `extraHeaders`, cookies, ciał), tylko domeny ze zgodą; nagłówki żądań tylko dla jednej karty uzbrojonej kliknięciem na jedno przeładowanie, wartości wrażliwe redagowane przy zapisie; wyłączenie = `permissions.remove` |
| `cookies` (opcjonalne, v1.1.0) | audyt ciasteczek strony (Secure/HttpOnly/SameSite, rozmiar, klasyfikacja), test „jak nowy użytkownik” | opt-in w panelu, tylko domeny ze zgodą, wartości zamaskowane i nigdy nie zapisywane trwale ani wysyłane, operacje tylko po potwierdzeniu i z cofnięciem; **ryzyko:** „single purpose” (zarządzanie ciasteczkami jako osobny cel) |
| `browsingData` (opcjonalne, v1.1.0) | zimny start i czyszczenie danych bieżącej strony | `origins` = tylko origin karty, zawsze potwierdzenie; Chrome pokazuje ostrzeżenie o historii — **ryzyko pytań recenzenta** |
| `declarativeNetRequestWithHostAccess` (opcjonalne, v1.1.0; v1.4.0 + UA bota) | „Wyłącz JS na tej karcie”; „jak Googlebot” w SSR vs CSR | jedna sesyjna reguła nagłówka CSP dla jednej karty albo reguła User-Agent dla jednego żądania wtyczki, bez blokowania i bez odczytu treści, auto-usuwana |
| `scripting` + świat MAIN, `registerContentScripts` | mapa AJAX: zapis żądań, które strona sama wysyła | skrypty wyłącznie z paczki (brak zdalnego kodu, CSP `script-src 'self'`), tylko na domenach ze zgodą, tylko na czas obserwacji/jednego przeładowania, `persistAcrossSessions:false`, wyrejestrowanie zaraz po starcie |

- [ ] **v1.2.0–1.3.0 — moduł Prywatność / RODO:** przed publikacją weryfikacja prawna reguł i sformułowań (O-4; v1.3.0: także progi oceny banera, wpisy testu zgód i treść zaleceń — D-132…D-134); jeśli jej nie będzie — rozważyć wydanie z modułem domyślnie wyłączonym (Ustawienia → Moduły) albo opis w listingu „technical checks, not legal advice” (już jest w UI i eksportach). Moduł nie dodaje uprawnień.
- [ ] **v1.4.0:** w opisie listingu można dopisać SERP, TF-IDF vs konkurencja i „jak Googlebot” (opcjonalnie — single purpose bez zmian: analiza SEO bieżącej strony); uzasadnienie `declarativeNetRequestWithHostAccess` obejmuje UA bota ([PRIVACY-PRACTICES.md](PRIVACY-PRACTICES.md)); nowych typów danych brak (SERP i encje = treść strony, TF-IDF = adresy wklejone przez użytkownika); dane autora w produkcie — decyzja O-5
- [ ] **v1.4.1:** bez nowych uprawnień i typów danych; migawki zapisują dodatkowo zakres danych i stany reguł audytu (identyfikatory, lokalnie) — „Website content” / „User activity” bez zmian; zrzuty w `assets/screenshots/` odświeżone; zaktualizuj politykę pod publicznym adresem do wersji 1.4.1 ([docs/PRIVACY.md](../PRIVACY.md))
- [ ] **v1.4.2 (branding):** bez nowych uprawnień, typów danych i połączeń; logo ion301 jest plikiem w paczce (`assets/brand/`). Wgraj **nowe kafelki** (`assets/promo-small-440x280.png`, `assets/promo-marquee-1400x560.png` — zieleń marki, „by ion301”) i **nowe zrzuty** (`assets/screenshots/{pl,en}`, nagłówek z logo); ikona 128 px bez zmian. Logo i znaki ion301 to własność właściciela — publikacja z kontem właściciela (O-2) nie wymaga dodatkowej zgody; przy koncie innego wydawcy potrzebna pisemna zgoda (LICENSE). Zaktualizuj politykę pod publicznym adresem do 1.4.2 ([docs/PRIVACY.md](../PRIVACY.md))
- [ ] **v1.4.3 (konfigurowalny Przegląd):** bez nowych uprawnień, typów danych i połączeń; nowy klucz `chrome.storage.local` `ionseo_overview` (identyfikatory i kolejność kart, bez danych stron) — „Website content” / „User activity” bez zmian. Zrzut `assets/screenshots/{pl,en}/01-przeglad.png` odświeżony (przycisk „✎ Dostosuj”); opcjonalnie w opisie listingu: „customisable Overview”. Zaktualizuj politykę pod publicznym adresem do 1.4.3 ([docs/PRIVACY.md](../PRIVACY.md))
- [ ] **v1.6.0 (AEO i hreflang):** bez nowych uprawnień i typów danych; „Pobierz jak GPTBot” używa istniejącego opcjonalnego `declarativeNetRequestWithHostAccess` (uzasadnienie „jak bot” w [PRIVACY-PRACTICES.md](PRIVACY-PRACTICES.md) obejmuje GPTBota od v1.4.0); nowe linki zewnętrzne tylko do dokumentacji (developers.google.com, web.dev, developer.chrome.com, developer.mozilla.org, w3.org, ogp.me), otwierane kliknięciem, bez adresu analizowanej strony. Opcjonalnie w listingu: „hreflang checks and AI bot readiness (hints, not a score)” — **nie** pisać „AEO score” ani obietnic widoczności w AI. Zrzuty w `assets/screenshots/{pl,en}` odświeżone; zaktualizuj politykę pod publicznym adresem do wersji 1.6.0 ([docs/PRIVACY.md](../PRIVACY.md))
- [ ] **v1.7.0 (plakietka na ikonie):** bez nowych uprawnień, typów danych i połączeń — status i przekierowania każdej strony korzystają z już opisanego, opcjonalnego `webRequest` (tryb zaawansowany, domeny ze zgodą); w uzasadnieniu uprawnienia `webRequest` dopisz, że dane służą też plakietce na ikonie (lokalnie, `storage.session`, bez wysyłki). Zrzuty ekranu bez zmian (plakietki nie widać w panelu); opcjonalnie dodaj zrzut karty „Plakietka na ikonie” z Ustawień. Przed publikacją lista 6p (O-10).
- [ ] **v1.7.2 (poprawki bezpieczeństwa):** bez nowych uprawnień, typów danych i połączeń; zgody na domeny są węższe (≤ 10 domen na okno, adresy lokalne tylko po opt-inie, cofnięcie zgód z przebiegu) — w uzasadnieniu opcjonalnych zgód na hosty możesz dopisać, że są nadawane per domena na kliknięcie i cofane z poziomu panelu / Ustawień; CSP stron rozszerzenia dostało `form-action 'none'` (`base-uri 'none'` wycofane — D-268). Zaktualizuj politykę pod publicznym adresem do 1.7.2 ([docs/PRIVACY.md](../PRIVACY.md)). Przed publikacją lista 6q (O-11): import ciasteczek ze złośliwym plikiem i okno zgody z wieloma domenami w prawdziwym Chrome.
- [ ] **v1.6.4 (ikona):** bez nowych uprawnień, typów danych i połączeń. Ikona 128 px w paczce jest nowa (litera „o” z logo ion301) — wgraj ją i **nowe kafelki** (`assets/promo-small-440x280.png`, `assets/promo-marquee-1400x560.png`); zrzuty ekranu bez zmian (pokazują panel, nie ikonę paska). Przed publikacją właściciel akceptuje wygląd ikony (D-246, lista 6o).
- [ ] Kod nie jest zaciemniony (minifikowane są tylko biblioteki z `lib/` z banerami i licencjami — `THIRD-PARTY.md`); polityka zabrania obfuskacji, minifikacja jest dozwolona [W: przy pytaniu recenzenta wskazać źródła bibliotek]
- [ ] **Ocena ryzyka v1.1.0 (D-118):** trzy nowe opcjonalne uprawnienia zwiększają ryzyko dłuższej recenzji i pytań o „single purpose”/minimalne uprawnienia; najbardziej wrażliwe: `browsingData` (ostrzeżenie Chrome) i `cookies` (dane uwierzytelniające). Kod działa bez nich (przyciski opt-in zwracają „nie przyznano”).
- [ ] **Plan B v1.1.x (bez nowych uprawnień):** usunąć z `optional_permissions` `cookies`, `browsingData`, `declarativeNetRequestWithHostAccess`; usunąć z `shared/modules.js` ich wpisy `permissions`, ukryć przyciski „Włącz pełny dostęp”, „Włącz czyszczenie danych”, kartę „Wyłącz JS” i trzy przełączniki w Ustawieniach → Uprawnienia opcjonalne; zostaje: Zasoby w całości, HAR-lite, Cache (status, nagłówki, „Przeładuj bez cache”, czyszczenie magazynów przez skrypt strony, SW, zimny start z bypassCache), Ciasteczka w trybie `document.cookie` (tylko odczyt i audyt rozmiaru). Poprawić `manifest.test.js`, README, PRIVACY.md (sekcja 4), PRIVACY-PRACTICES.md; podbić wersję (np. 1.1.1) i wysłać ponownie.
- [ ] **Plan B przy odrzuceniu lub przedłużającej się recenzji (od v1.0):** wydanie **bez `webRequest`** — usunąć `optional_permissions` z manifestu, przełącznik trybu zaawansowanego ukryć (funkcje bez ADV działają: adres końcowy, liczba przekierowań w domenie, meta refresh), poprawić `manifest.test.js` i README; podbić wersję (np. 1.0.1) i wysłać ponownie. Kolejny krok awaryjny: wyjaśnienie zakresu hostów w odpowiedzi recenzentowi (opcjonalne, w geście).

## 8. Aktualizacje (po publikacji)

- [ ] Każda aktualizacja = wyższy `version` w `manifest.json` i `package.json` (test `manifest.test.js` pilnuje równości), nowy ZIP z `build-zip.sh`, upload w Dashboard → Package; CWS nie przyjmie paczki z wersją ≤ opublikowanej
- [ ] Nowe uprawnienie wymagane (nie opcjonalne) = Chrome wyłączy wtyczkę u użytkowników do czasu akceptacji — trzymać się zasady: nowe uprawnienia tylko jako `optional_*`
- [ ] Zmiana opisu, zrzutów lub polityki prywatności — także przez recenzję; politykę aktualizować przed wydaniem funkcji, która zmienia przetwarzanie danych
- [ ] Wersje: `1.0.x` poprawki, `1.y.0` funkcje (03-PLAN §8)

## 9. Wynik (do uzupełnienia)

| Krok | Data | Wynik / uwagi |
|---|---|---|
| Konto założone | | |
| Polityka opublikowana (URL) | | |
| Paczka wysłana (wersja) | | |
| Wynik recenzji | | |
| Widoczność ustawiona | | |

## 10. Plan B — wariant CWS bez `cookies`, `browsingData` i DNR (D-187, O-7; tylko opis, nie wdrożony)

Użyć **wyłącznie**, gdy recenzja CWS odrzuci obecny manifest za zakres opcjonalnych uprawnień. Główny `manifest.json` się nie zmienia.

1. Osobna paczka (np. `dist/ion-seo-v1.6.0-cws-lite.zip`) budowana z kopii katalogu: w `manifest.json` `optional_permissions` = `["webRequest"]` (bez `cookies`, `browsingData`, `declarativeNetRequestWithHostAccess`).
2. W tej kopii moduły, które ich wymagają, wyłączone na stałe w `shared/modules.js` (Ciasteczka; w Cache — czyszczenie danych witryny; w SSR vs CSR — UA bota; Narzędzia — „Wyłącz JS na tej karcie”); Ustawienia → Uprawnienia opcjonalne pokazują tylko `webRequest`.
3. `tests/manifest.test.js` uruchomiony na kopii z oczekiwaną listą uprawnień wariantu; `scripts/verify-chromium.js` (przebiegi A, B, UX, H–K) na rozpakowanej paczce wariantu.
4. Opis w listingu i w `docs/cws/PRIVACY-PRACTICES.md`: bez sekcji o ciasteczkach i DNR; polityka prywatności bez zmian (wariant robi mniej).
5. Preset „On-page” przy pierwszym uruchomieniu (U-17) — **nie** w tym planie; domyślny zestaw widoków zostaje jak w wydaniu głównym.
