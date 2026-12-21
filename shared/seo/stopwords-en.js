/*
 * Ion SEO — angielskie słowa funkcyjne (stop-words) dla n-gramów (F-CNT-02).
 * Własna lista: rodzajniki, przyimki, spójniki, zaimki, czasowniki pomocnicze
 * i formy skrócone. Małe litery (apostrof prosty i typograficzny).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  IonSEO.Stopwords = IonSEO.Stopwords || {};
  const words = (
    'a about above after again against all am an and any are as at be because been before being below between both but by can could did do does ' +
    'doing down during each few for from further had has have having he her here hers herself him himself his how i if in into is it its itself ' +
    'just me more most my myself no nor not now of off on once only or other our ours ourselves out over own same she should so some such than that ' +
    'the their theirs them themselves then there these they this those through to too under until up very was we were what when where which while ' +
    'who whom why will with would you your yours yourself yourselves also may might must shall via per etc ' +
    "aren't can't couldn't didn't doesn't don't hadn't hasn't haven't he's i'd i'll i'm i've isn't it's let's shouldn't that's there's they're " +
    "wasn't we're weren't what's won't wouldn't you'd you'll you're you've"
  ).split(/\s+/);
  IonSEO.Stopwords.en = new Set(words.concat(words.filter((w) => w.includes("'")).map((w) => w.replace(/'/g, '’'))));
})(typeof window !== 'undefined' ? window : self);
