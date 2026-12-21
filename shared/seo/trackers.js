/*
 * Ion SEO — lokalna, WERSJONOWANA baza prywatności dla trackerów i pikseli
 * (v1.2.0, F-GDPR-05, F-GDPR-06). Domeny i kategorie pochodzą z jednej listy
 * shared/seo/thirdParty.js (bez drugiej kopii domen); tutaj dokładamy warstwę
 * prywatności:
 *  - OPERATORS: kraj siedziby grupy operatora (ISO 3166-1) — heurystyka
 *    jurysdykcji, NIE miejsce przetwarzania (operator może mieć spółkę i
 *    serwery w EOG; umowa, DPF i SCC decydują — do weryfikacji);
 *  - zgoda „zwykle wymagana / zależy od konfiguracji / zwykle nie” per
 *    kategoria z wyjątkami per domena (np. analityka bez ciasteczek);
 *  - PIXELS: znane punkty końcowe pikseli i zdarzeń (ścieżki).
 *
 * Baza ma datę ważności (VALID_UNTIL): po niej UI ostrzega, że dane mogą być
 * nieaktualne. Kraje z decyzją stwierdzającą odpowiedni stopień ochrony (KE)
 * i lista EOG — stan wiedzy na DATE, WYMAGA weryfikacji prawnej. Raport używa
 * języka faktów („wykryto zachowanie, które zwykle wymaga zgody”), nie orzeka.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const VERSION = 1;
  const DATE = '2026-12-20';
  const VALID_UNTIL = '2027-06-30';

  // EOG = UE-27 + Islandia, Liechtenstein, Norwegia.
  const EEA = new Set(['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO']);
  // Decyzje KE o odpowiednim stopniu ochrony (art. 45 RODO) — stan na DATE, do weryfikacji.
  // US: tylko podmioty certyfikowane w EU-US Data Privacy Framework (decyzja z 10.07.2023).
  const ADEQUACY = new Set(['AD', 'AR', 'CA', 'FO', 'GG', 'IL', 'IM', 'JP', 'JE', 'NZ', 'KR', 'CH', 'GB', 'UY']);
  const DPF = new Set(['US']);

  // Operator (nazwa z thirdParty.js) → kraj siedziby grupy.
  const OPERATORS = {
    Google: 'US', Meta: 'US', TikTok: 'CN', LinkedIn: 'US', X: 'US', Pinterest: 'US', Microsoft: 'US',
    Hotjar: 'MT', Mouseflow: 'DK', Smartlook: 'CZ', Matomo: 'NZ', Plausible: 'EE', Segment: 'US', Mixpanel: 'US',
    Amplitude: 'US', Heap: 'US', 'New Relic': 'US', Sentry: 'US', Criteo: 'FR', Taboola: 'US', Outbrain: 'US',
    Xandr: 'US', 'RTB House': 'PL', Gemius: 'PL', Cloudflare: 'US', jsDelivr: 'PL', unpkg: 'US', Amazon: 'US',
    Akamai: 'US', Fastly: 'US', jQuery: 'US', Adobe: 'US', 'Font Awesome': 'US', Bunny: 'SI', Vimeo: 'US',
    Wistia: 'US', OpenStreetMap: 'GB', Intercom: 'US', 'tawk.to': 'US', LiveChat: 'PL', Smartsupp: 'CZ',
    Crisp: 'FR', Zendesk: 'US', HubSpot: 'US', Cookiebot: 'DK', OneTrust: 'US', Usercentrics: 'DE',
    CookieYes: 'GB', iubenda: 'IT', Didomi: 'FR', consentmanager: 'DE', Stripe: 'US', PayPal: 'US',
    Przelewy24: 'PL', PayU: 'PL', FingerprintJS: 'US', FullStory: 'US', 'Crazy Egg': 'US', 'Lucky Orange': 'US',
    Yandex: 'RU', Quantcast: 'US', Comscore: 'US', hCaptcha: 'US',
  };

  // Kategoria → oczekiwanie zgody (praktyka, nie wyrok): usually | depends | no | unknown.
  const CATEGORY_CONSENT = { analytics: 'usually', ads: 'usually', social: 'usually', video: 'usually', fingerprint: 'usually', tagmanager: 'depends', maps: 'depends', fonts: 'depends', cdn: 'depends', chat: 'depends', consent: 'no', payments: 'no', other: 'unknown' };
  // Wyjątki per domena (sufiks hosta).
  const CONSENT_OVERRIDES = [
    ['plausible.io', 'depends'], // analityka bez ciasteczek — zależy od konfiguracji i interpretacji
    ['matomo.cloud', 'depends'],
    ['youtube-nocookie.com', 'depends'],
    ['cloudflareinsights.com', 'depends'],
    ['sentry.io', 'depends'],
    ['sentry-cdn.com', 'depends'],
    ['nr-data.net', 'depends'],
    ['newrelic.com', 'depends'],
  ];
  // Kategorie, które raport nazywa „trackerami” (pozostałe to usługi zewnętrzne).
  const TRACKING = new Set(['analytics', 'ads', 'social', 'fingerprint']);

  // Piksele / punkty zdarzeń: [sufiks hosta, prefiks ścieżki, nazwa].
  const PIXELS = [
    ['facebook.com', '/tr', 'Meta Pixel'],
    ['connect.facebook.net', '/', 'Meta Pixel (skrypt)'],
    ['google-analytics.com', '/g/collect', 'GA4'],
    ['google-analytics.com', '/collect', 'Universal Analytics'],
    ['analytics.google.com', '/g/collect', 'GA4'],
    ['googletagmanager.com', '/gtag/js', 'Google tag (gtag.js)'],
    ['googletagmanager.com', '/gtm.js', 'Google Tag Manager'],
    ['doubleclick.net', '/', 'Google Ads / DoubleClick'],
    ['googleadservices.com', '/pagead/conversion', 'Google Ads — konwersja'],
    ['analytics.tiktok.com', '/', 'TikTok Pixel'],
    ['px.ads.linkedin.com', '/', 'LinkedIn Insight Tag'],
    ['snap.licdn.com', '/', 'LinkedIn Insight Tag (skrypt)'],
    ['bat.bing.com', '/', 'Microsoft Ads UET'],
    ['clarity.ms', '/', 'Microsoft Clarity'],
    ['hotjar.com', '/', 'Hotjar'],
    ['ct.pinterest.com', '/', 'Pinterest Tag'],
    ['ads-twitter.com', '/', 'X (Twitter) Pixel'],
    ['analytics.twitter.com', '/', 'X (Twitter) Pixel'],
    ['mc.yandex.ru', '/', 'Yandex Metrica'],
  ];

  const hostOf = (u) => {
    try {
      return new URL(u).hostname.toLowerCase();
    } catch {
      return '';
    }
  };
  const pathOf = (u) => {
    try {
      return new URL(u).pathname;
    } catch {
      return '';
    }
  };
  const endsWith = (host, suf) => host === suf || host.endsWith('.' + suf);

  function consentFor(host, category) {
    for (const [suf, v] of CONSENT_OVERRIDES) if (endsWith(host, suf)) return v;
    return CATEGORY_CONSENT[category] || 'unknown';
  }

  // Jurysdykcja: eea | adequacy | dpf (USA — tylko certyfikowani) | third (bez decyzji) | unknown.
  function jurisdiction(country) {
    if (!country) return 'unknown';
    if (EEA.has(country)) return 'eea';
    if (ADEQUACY.has(country)) return 'adequacy';
    if (DPF.has(country)) return 'dpf';
    return 'third';
  }

  function pixelOf(url) {
    const h = hostOf(url);
    const p = pathOf(url);
    let best = null;
    for (const [suf, prefix, name] of PIXELS) if (endsWith(h, suf) && p.startsWith(prefix) && (!best || prefix.length > best[1].length)) best = [suf, prefix, name];
    return best ? best[2] : null;
  }

  function expired(now) {
    return (now || Date.now()) > Date.parse(VALID_UNTIL + 'T23:59:59Z');
  }

  /*
   * analyze({pageUrl, requests:[{url, start?, type?}], scripts:[url], iframes:[url], styles:[url], pixels:[url]}) → {
   *   rows:[{host, site, category, operator, country, jurisdiction, consent, tracking,
   *          pixels:[name], count, first (ms), types:[…], sources:[…]}],
   *   counts:{hosts, tracking, usually, outsideEea, third}, version, date, validUntil, expired }
   * Tylko hosty INNYCH domen rejestrowych niż strona (1st party pomijamy).
   */
  function analyze(input, now) {
    input = input || {};
    const TP = IonSEO.ThirdParty;
    const pageHost = hostOf(input.pageUrl || '');
    const rows = new Map();
    const add = (url, source, start, type) => {
      const host = hostOf(url);
      if (!host || !/^https?:/i.test(url)) return;
      if (TP ? TP.isFirstParty(host, pageHost) : host === pageHost) return;
      let r = rows.get(host);
      if (!r) {
        const cls = TP ? TP.classify(url) : { category: 'other', operator: '', known: false };
        const country = cls.operator ? OPERATORS[cls.operator] || '' : '';
        r = { host, site: TP ? TP.site(host) : host, category: cls.category, operator: cls.operator || '', known: !!cls.known, country, jurisdiction: jurisdiction(country), consent: consentFor(host, cls.category), tracking: TRACKING.has(cls.category), pixels: [], count: 0, first: null, types: [], sources: [] };
        rows.set(host, r);
      }
      r.count++;
      if (typeof start === 'number' && (r.first === null || start < r.first)) r.first = Math.round(start);
      if (type && !r.types.includes(type) && r.types.length < 6) r.types.push(type);
      if (!r.sources.includes(source)) r.sources.push(source);
      const px = pixelOf(url);
      if (px && !r.pixels.includes(px)) {
        r.pixels.push(px);
        if (!r.tracking && /Pixel|Tag|Ads|Analytics|GA4|Clarity|Hotjar|Metrica|UET/.test(px)) r.tracking = true;
      }
    };
    for (const q of input.requests || []) if (q && q.url) add(q.url, 'request', q.start, q.type);
    for (const u of input.scripts || []) add(u, 'script');
    for (const u of input.iframes || []) add(u, 'iframe');
    for (const u of input.styles || []) add(u, 'style');
    for (const u of input.pixels || []) add(u, 'pixel');
    const list = [...rows.values()].sort((a, b) => Number(b.tracking) - Number(a.tracking) || (a.first === null) - (b.first === null) || (a.first || 0) - (b.first || 0) || a.host.localeCompare(b.host));
    const counts = { hosts: list.length, tracking: list.filter((r) => r.tracking).length, usually: list.filter((r) => r.consent === 'usually').length, outsideEea: list.filter((r) => r.jurisdiction !== 'eea' && r.jurisdiction !== 'unknown').length, third: list.filter((r) => r.jurisdiction === 'third').length, unknown: list.filter((r) => !r.known).length };
    return { rows: list, counts, version: VERSION, date: DATE, validUntil: VALID_UNTIL, expired: expired(now), listVersion: TP ? TP.VERSION : 0 };
  }

  IonSEO.Trackers = { VERSION, DATE, VALID_UNTIL, EEA, ADEQUACY, OPERATORS, CATEGORY_CONSENT, PIXELS, consentFor, jurisdiction, pixelOf, expired, analyze };
})(typeof window !== 'undefined' ? window : self);
