/*
 * Ion SEO — lokalna lista domen zewnętrznych (F-RES-02): klasyfikacja zasobów
 * stron trzecich bez żadnego zapytania sieciowego. Lista jest WERSJONOWANA
 * z datą (VERSION, DATE) — UI pokazuje datę i ostrzega, że to wzorce, nie
 * wyrok. Dopasowanie po sufiksie hosta (najdłuższy wzorzec wygrywa), więc
 * „region1.google-analytics.com” → analityka.
 *
 * Kategorie: analytics · ads · tagmanager · cdn · fonts · social · video ·
 * maps · chat · consent · payments · fingerprint · other (nieznana domena).
 * Operator podany tylko dla rozpoznanych domen (bez zgadywania).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const VERSION = 2; // v2 (v1.2.0): fingerprinting, session replay, Yandex, Quantcast, Comscore, Amazon Ads, hCaptcha
  const DATE = '2026-12-20';
  const CATEGORIES = ['analytics', 'ads', 'tagmanager', 'cdn', 'fonts', 'social', 'video', 'maps', 'chat', 'consent', 'payments', 'fingerprint', 'other'];

  // [sufiks hosta, kategoria, operator]
  const LIST = [
    ['google-analytics.com', 'analytics', 'Google'],
    ['analytics.google.com', 'analytics', 'Google'],
    ['googletagmanager.com', 'tagmanager', 'Google'],
    ['tagmanager.google.com', 'tagmanager', 'Google'],
    ['doubleclick.net', 'ads', 'Google'],
    ['googleadservices.com', 'ads', 'Google'],
    ['googlesyndication.com', 'ads', 'Google'],
    ['adservice.google.com', 'ads', 'Google'],
    ['pagead2.googlesyndication.com', 'ads', 'Google'],
    ['google.com/recaptcha', 'other', 'Google'],
    ['gstatic.com', 'cdn', 'Google'],
    ['googleapis.com', 'cdn', 'Google'],
    ['fonts.googleapis.com', 'fonts', 'Google'],
    ['fonts.gstatic.com', 'fonts', 'Google'],
    ['maps.googleapis.com', 'maps', 'Google'],
    ['maps.gstatic.com', 'maps', 'Google'],
    ['youtube.com', 'video', 'Google'],
    ['youtube-nocookie.com', 'video', 'Google'],
    ['ytimg.com', 'video', 'Google'],
    ['googlevideo.com', 'video', 'Google'],
    ['facebook.net', 'ads', 'Meta'],
    ['facebook.com', 'social', 'Meta'],
    ['fbcdn.net', 'social', 'Meta'],
    ['instagram.com', 'social', 'Meta'],
    ['cdninstagram.com', 'social', 'Meta'],
    ['connect.facebook.net', 'ads', 'Meta'],
    ['analytics.tiktok.com', 'ads', 'TikTok'],
    ['tiktok.com', 'social', 'TikTok'],
    ['snap.licdn.com', 'ads', 'LinkedIn'],
    ['px.ads.linkedin.com', 'ads', 'LinkedIn'],
    ['linkedin.com', 'social', 'LinkedIn'],
    ['licdn.com', 'social', 'LinkedIn'],
    ['ads-twitter.com', 'ads', 'X'],
    ['twitter.com', 'social', 'X'],
    ['x.com', 'social', 'X'],
    ['twimg.com', 'social', 'X'],
    ['pinterest.com', 'social', 'Pinterest'],
    ['pinimg.com', 'social', 'Pinterest'],
    ['bat.bing.com', 'ads', 'Microsoft'],
    ['clarity.ms', 'analytics', 'Microsoft'],
    ['hotjar.com', 'analytics', 'Hotjar'],
    ['hotjar.io', 'analytics', 'Hotjar'],
    ['mouseflow.com', 'analytics', 'Mouseflow'],
    ['smartlook.com', 'analytics', 'Smartlook'],
    ['matomo.cloud', 'analytics', 'Matomo'],
    ['plausible.io', 'analytics', 'Plausible'],
    ['segment.com', 'analytics', 'Segment'],
    ['segment.io', 'analytics', 'Segment'],
    ['mixpanel.com', 'analytics', 'Mixpanel'],
    ['amplitude.com', 'analytics', 'Amplitude'],
    ['heapanalytics.com', 'analytics', 'Heap'],
    ['newrelic.com', 'analytics', 'New Relic'],
    ['nr-data.net', 'analytics', 'New Relic'],
    ['sentry.io', 'analytics', 'Sentry'],
    ['sentry-cdn.com', 'analytics', 'Sentry'],
    ['criteo.com', 'ads', 'Criteo'],
    ['criteo.net', 'ads', 'Criteo'],
    ['taboola.com', 'ads', 'Taboola'],
    ['outbrain.com', 'ads', 'Outbrain'],
    ['adnxs.com', 'ads', 'Xandr'],
    ['rtbhouse.com', 'ads', 'RTB House'],
    ['creativecdn.com', 'ads', 'RTB House'],
    ['gemius.pl', 'analytics', 'Gemius'],
    ['hit.gemius.pl', 'analytics', 'Gemius'],
    ['cloudflare.com', 'cdn', 'Cloudflare'],
    ['cdnjs.cloudflare.com', 'cdn', 'Cloudflare'],
    ['cloudflareinsights.com', 'analytics', 'Cloudflare'],
    ['jsdelivr.net', 'cdn', 'jsDelivr'],
    ['unpkg.com', 'cdn', 'unpkg'],
    ['cloudfront.net', 'cdn', 'Amazon'],
    ['akamaihd.net', 'cdn', 'Akamai'],
    ['akamaized.net', 'cdn', 'Akamai'],
    ['fastly.net', 'cdn', 'Fastly'],
    ['bootstrapcdn.com', 'cdn', 'jsDelivr'],
    ['code.jquery.com', 'cdn', 'jQuery'],
    ['use.typekit.net', 'fonts', 'Adobe'],
    ['typekit.net', 'fonts', 'Adobe'],
    ['use.fontawesome.com', 'fonts', 'Font Awesome'],
    ['kit.fontawesome.com', 'fonts', 'Font Awesome'],
    ['fonts.bunny.net', 'fonts', 'Bunny'],
    ['vimeo.com', 'video', 'Vimeo'],
    ['vimeocdn.com', 'video', 'Vimeo'],
    ['wistia.com', 'video', 'Wistia'],
    ['openstreetmap.org', 'maps', 'OpenStreetMap'],
    ['intercom.io', 'chat', 'Intercom'],
    ['intercomcdn.com', 'chat', 'Intercom'],
    ['tawk.to', 'chat', 'tawk.to'],
    ['livechatinc.com', 'chat', 'LiveChat'],
    ['smartsupp.com', 'chat', 'Smartsupp'],
    ['crisp.chat', 'chat', 'Crisp'],
    ['zdassets.com', 'chat', 'Zendesk'],
    ['hubspot.com', 'analytics', 'HubSpot'],
    ['hs-scripts.com', 'analytics', 'HubSpot'],
    ['hs-analytics.net', 'analytics', 'HubSpot'],
    ['cookiebot.com', 'consent', 'Cookiebot'],
    ['cookielaw.org', 'consent', 'OneTrust'],
    ['onetrust.com', 'consent', 'OneTrust'],
    ['usercentrics.eu', 'consent', 'Usercentrics'],
    ['cookieyes.com', 'consent', 'CookieYes'],
    ['iubenda.com', 'consent', 'iubenda'],
    ['privacy-center.org', 'consent', 'Didomi'],
    ['consentmanager.net', 'consent', 'consentmanager'],
    ['stripe.com', 'payments', 'Stripe'],
    ['stripe.network', 'payments', 'Stripe'],
    ['paypal.com', 'payments', 'PayPal'],
    ['paypalobjects.com', 'payments', 'PayPal'],
    ['przelewy24.pl', 'payments', 'Przelewy24'],
    ['payu.com', 'payments', 'PayU'],
    // v2 (v1.2.0, moduł Prywatność / RODO)
    ['fpjs.io', 'fingerprint', 'FingerprintJS'],
    ['fpcdn.io', 'fingerprint', 'FingerprintJS'],
    ['openfpcdn.io', 'fingerprint', 'FingerprintJS'],
    ['fullstory.com', 'analytics', 'FullStory'],
    ['crazyegg.com', 'analytics', 'Crazy Egg'],
    ['luckyorange.com', 'analytics', 'Lucky Orange'],
    ['mc.yandex.ru', 'analytics', 'Yandex'],
    ['mc.yandex.com', 'analytics', 'Yandex'],
    ['quantserve.com', 'ads', 'Quantcast'],
    ['quantcount.com', 'ads', 'Quantcast'],
    ['scorecardresearch.com', 'analytics', 'Comscore'],
    ['amazon-adsystem.com', 'ads', 'Amazon'],
    ['hcaptcha.com', 'other', 'hCaptcha'],
    ['cdn-cookieyes.com', 'consent', 'CookieYes'],
  ].map(([suffix, category, operator]) => ({ suffix, category, operator }));

  const bare = (h) => String(h || '').toLowerCase().replace(/^www\./, '');

  // Dopasowanie po sufiksie hosta (granica kropki); wzorce ze ścieżką
  // („google.com/recaptcha”) tylko dla pełnego adresu.
  function classify(url) {
    let host = '';
    let path = '';
    try {
      const u = new URL(url);
      host = u.hostname.toLowerCase();
      path = u.pathname;
    } catch {
      host = bare(url);
    }
    let best = null;
    for (const e of LIST) {
      const [sh, sp] = e.suffix.split(/\/(.*)/);
      if (!(host === sh || host.endsWith('.' + sh))) continue;
      if (sp && !path.startsWith('/' + sp)) continue;
      if (!best || e.suffix.length > best.suffix.length) best = e;
    }
    return best ? { category: best.category, operator: best.operator, known: true } : { category: 'other', operator: '', known: false };
  }

  // Ten sam serwis z dokładnością do www i subdomen strony (sklep.pl ↔ cdn.sklep.pl).
  // Bez listy sufiksów publicznych (D-22) — dwie ostatnie etykiety, a dla
  // znanych sufiksów dwuczłonowych (co.uk, com.pl…) trzy.
  const TWO_LEVEL = new Set(['co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.pl', 'net.pl', 'org.pl', 'edu.pl', 'gov.pl', 'waw.pl', 'com.au', 'co.jp', 'com.br', 'co.nz', 'co.za', 'com.tr', 'com.ua']);
  function site(host) {
    const h = bare(host);
    if (!h || /^[\d.]+$/.test(h) || h.includes(':') || !h.includes('.')) return h;
    // v1.7.2 (F-01): napis, który nie jest nazwą hosta („bank.pl/.example.com”, „a?b.c.pl”), nie jest tnięty do dwóch etykiet.
    if (/[\s/\\?#@%]/.test(h)) return h;
    const parts = h.split('.');
    const two = parts.slice(-2).join('.');
    return TWO_LEVEL.has(two) && parts.length >= 3 ? parts.slice(-3).join('.') : two;
  }

  const isFirstParty = (host, pageHost) => !!host && site(host) === site(pageHost);

  IonSEO.ThirdParty = { VERSION, DATE, CATEGORIES, LIST, classify, site, isFirstParty };
})(typeof window !== 'undefined' ? window : self);
