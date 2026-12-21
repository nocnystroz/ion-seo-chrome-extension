# Fixture'y SSR vs CSR (S5/S6)

Każdy plik `<nazwa>.html` to **odpowiedź serwera** (surowy HTML). Skrypty inline
renderują stronę po stronie klienta (jak React/Vue/Next), więc:

- `tests/ssr.test.js` ładuje plik do jsdom z `runScripts: 'dangerously'`, czeka
  na `window.__ionFixtureDone`, skanuje DOM prawdziwymi content scriptami i
  porównuje z surowym plikiem → `<nazwa>.expected.json`;
- `scripts/verify-chromium.js` serwuje te same pliki pod `/ssr/<nazwa>` —
  w Chromium skrypty wykonuje prawdziwa przeglądarka.

`ab-random.html`: serwer w Chromium zwraca na przemian wariant A i B
(„Wariant A:” → „Wariant B:”), test jednostkowy podstawia wariant B jako
drugie pobranie.

Format `expected.json`: posortowana lista `"rodzaj|klucz|wartość|klasa"`
(dla `ssr-removed` wartość = surowa) — porównanie 100%, bez tolerancji.
