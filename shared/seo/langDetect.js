/*
 * Ion SEO — heurystyka języka treści (v1.6.0, F-09 b): porównanie częstości
 * najczęstszych słów funkcyjnych (spójniki, przyimki, rodzajniki) 7 języków.
 * Bez słowników, modeli i sieci — tylko próbka tekstu treści głównej z
 * content/pageScan.js (≤ 4000 znaków). Wynik to WSKAZÓWKA: „strona deklaruje
 * `en`, treść wygląda na polską”, nigdy błąd — krótkie teksty, strony
 * mieszane i języki spoza listy dają `null` (brak wniosku).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const WORDS = {
    pl: 'i w na z się nie do to że jest jak co po ale od są dla tak czy przez oraz może jego jej tym który która które być już tylko także bardzo przy ich gdy jako więc też można będzie był była tego ze we lub',
    en: 'the and of to in is that for it with as on are this be by at or from an have not was you your we can will all more which has but their they our these about what',
    de: 'der die und das ist nicht zu den mit von sich des auf für im dem ein eine auch es an als wird bei sind oder aus nach werden wie einer um über noch wir sie kann nur dass durch',
    fr: 'le la les de des et est un une du en que qui dans pour pas sur au avec ce sont par plus ou ne nous vous aux mais cette son ses été être leur',
    es: 'el la los las de del que y en es un una por con para no se su al lo como más pero sus este esta son también ya entre cuando muy sin sobre ser hay',
    it: 'il la di che e è un una per non in del della con sono si gli le dei delle al alla come più anche questo questa nel nella ma da ha ci se sul essere tra',
    nl: 'de het een en van in is op dat te voor met zijn niet aan er ook als bij door om maar wordt naar dan of uit worden deze wij kan heeft nog over meer',
  };
  const SETS = Object.fromEntries(Object.entries(WORDS).map(([k, v]) => [k, new Set(v.split(' '))]));
  const LANGS = Object.keys(SETS);
  const MIN_WORDS = 50; // krótszy tekst — bez wniosku
  const MIN_HITS = 8; // najlepszy język: co najmniej tyle słów funkcyjnych
  const MIN_RATIO = 0.06; // …i co najmniej taki udział w tekście
  const MARGIN = 2.5; // …i tyle razy więcej trafień niż drugi język (tekst mieszany → brak wniosku)

  function tokens(text) {
    return String(text || '').toLowerCase().match(/\p{L}+/gu) || [];
  }

  /*
   * detect(text) → null | { lang, words, hits, ratio, second, scores:{pl:…} }
   */
  function detect(text) {
    const list = tokens(text);
    if (list.length < MIN_WORDS) return null;
    const scores = Object.fromEntries(LANGS.map((l) => [l, 0]));
    for (const w of list) for (const l of LANGS) if (SETS[l].has(w)) scores[l]++;
    const ranked = LANGS.slice().sort((a, b) => scores[b] - scores[a]);
    const [best, second] = ranked;
    const hits = scores[best];
    if (hits < MIN_HITS || hits / list.length < MIN_RATIO) return null;
    if (scores[second] && hits < scores[second] * MARGIN) return null;
    return { lang: best, words: list.length, hits, ratio: Math.round((hits / list.length) * 1000) / 1000, second: scores[second] ? second : null, scores };
  }

  // Główny podtag kodu języka: „en-GB” → „en”, „pl_PL” → „pl”.
  const primary = (code) => {
    const m = /^([a-z]{2,3})(?:[-_]|$)/i.exec(String(code || '').trim());
    return m ? m[1].toLowerCase() : null;
  };

  IonSEO.LangDetect = { LANGS, MIN_WORDS, detect, primary, tokens };
})(typeof window !== 'undefined' ? window : self);
