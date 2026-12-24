/*
 * Ion SEO — lokalna, wersjonowana baza wzorców nazw ciasteczek (F-CKI-02).
 * Klasyfikacja: necessary (niezbędne) · functional (funkcjonalne) ·
 * analytics (analityka) · marketing · unknown. To WZORCE NAZW, nie
 * informacja od właściciela strony — UI pokazuje wersję i datę listy oraz
 * zastrzeżenie, że kategoria jest szacunkiem (ta sama nazwa bywa używana
 * w różnych celach). Kolejność ma znaczenie: pierwszy pasujący wzorzec wygrywa.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const VERSION = 1;
  const DATE = '2026-12-20';
  const CATEGORIES = ['necessary', 'functional', 'analytics', 'marketing', 'unknown'];

  // [wyrażenie (pełna nazwa), kategoria, dostawca]
  const PATTERNS = [
    // Zgody (CMP) — przechowują decyzję użytkownika, niezbędne.
    [/^CookieConsent$|^CookieConsentBulkSetting/, 'necessary', 'Cookiebot'],
    [/^OptanonConsent$|^OptanonAlertBoxClosed$|^eupubconsent/, 'necessary', 'OneTrust'],
    [/^uc_|^usercentrics/i, 'necessary', 'Usercentrics'],
    [/^cookieyes-consent$|^cky-consent/, 'necessary', 'CookieYes'],
    [/^cmplz_/, 'necessary', 'Complianz'],
    [/^_iub_cs-|^euconsent(-v2)?$/, 'necessary', 'iubenda / IAB TCF'],
    [/^didomi_token$|^euconsent-v2$/, 'necessary', 'Didomi'],
    [/^klaro$/, 'necessary', 'Klaro'],
    [/^cookie_?(consent|notice|law|accepted|policy)/i, 'necessary', ''],
    // v1.6.2 (WL-10): wzorce z ograniczeniem domeny dostawcy PRZED ogólnymi (SID / __Secure-3PSID na google.com to ciasteczka Google, nie sesja strony).
    [/^(IDE|DSID|test_cookie|id|FLC|RUL|AID|TAID|NID|1P_JAR|ANID|APISID|SAPISID|HSID|SSID|SIDCC|SID|__Secure-3P\w+|__Secure-1P\w+)$/, 'marketing', 'Google', /(^|\.)(google\.[a-z.]+|doubleclick\.net|youtube\.com)$/],
    // Sesje i bezpieczeństwo.
    [/^(PHPSESSID|JSESSIONID|ASP\.NET_SessionId|ASPSESSIONID\w*|CFID|CFTOKEN|connect\.sid|sessionid|SESS[a-f0-9]+|SSESS[a-f0-9]+)$/i, 'necessary', ''],
    // Zbyt ogólne nazwy (session, sid) — „niezbędne” tylko na domenie strony; na obcej domenie to nieznane (v1.6.2, WL-10).
    [/^(session|sid)$/i, 'necessary', '', null, true],
    [/^(csrftoken|XSRF-TOKEN|_csrf|csrf_token|__RequestVerificationToken\w*|form_key)$/i, 'necessary', ''],
    [/^(__cf_bm|cf_clearance|__cflb|_cfuvid|cf_chl_\w+)$/, 'necessary', 'Cloudflare'],
    [/^(AWSALB|AWSALBCORS|AWSELB|AWSALBTG\w*)$/, 'necessary', 'Amazon'],
    [/^(incap_ses_\w+|visid_incap_\w+|nlbi_\w+)$/, 'necessary', 'Imperva'],
    // v1.6.2 (WL-10): prefiks __Host- / __Secure- to cecha bezpieczeństwa ciasteczka, nie jego cel — bez automatycznego „niezbędne”.
    [/^wordpress_(logged_in_|sec_)?[a-f0-9]+$|^wp-settings/, 'necessary', 'WordPress'],
    [/^woocommerce_(cart_hash|items_in_cart)$|^wp_woocommerce_session_/, 'necessary', 'WooCommerce'],
    [/^(cart|basket|checkout)(_id|_token)?$/i, 'necessary', ''],
    [/^__stripe_(mid|sid)$/, 'necessary', 'Stripe'],
    [/^(_GRECAPTCHA|rc::\w)$/, 'necessary', 'Google reCAPTCHA'],
    // Funkcjonalne (preferencje).
    [/^(lang|language|locale|i18n|currency|country|region|timezone|theme|dark_?mode)$/i, 'functional', ''],
    [/^(pll_language|wp-wpml_current_language|_icl_current_language|qtrans_front_language)$/, 'functional', 'WordPress'],
    [/^(intercom-(id|session|device-id)-\w+)$/, 'functional', 'Intercom'],
    [/^(__tawkuuid|TawkConnectionTime|twk_\w+)$/, 'functional', 'tawk.to'],
    [/^(__lc_cid|__lc_cst|lc_\w+)$/, 'functional', 'LiveChat'],
    [/^(ssupp\.\w+)$/, 'functional', 'Smartsupp'],
    [/^(yt-remote-\w+|YSC)$/, 'functional', 'YouTube'],
    // Analityka.
    [/^(_ga|_ga_[A-Z0-9]+|_gid|_gat(_\w+)?|__utm[a-z]|_gac_\w+|AMP_TOKEN|FPID|FPLC)$/, 'analytics', 'Google Analytics'],
    [/^(_hj\w+)$/, 'analytics', 'Hotjar'],
    [/^(_clck|_clsk|CLID|ANONCHK|SM|MR)$/, 'analytics', 'Microsoft Clarity'],
    [/^(_pk_(id|ses|ref|cvar|hsr)[.\w]*|MATOMO_SESSID|mtm_\w+)$/, 'analytics', 'Matomo'],
    [/^(mp_[a-f0-9]+_mixpanel|mp_\w+)$/, 'analytics', 'Mixpanel'],
    [/^(amp_[a-f0-9]+|AMP_[A-F0-9]+)$/, 'analytics', 'Amplitude'],
    [/^(ajs_(anonymous_id|user_id|group_id))$/, 'analytics', 'Segment'],
    [/^(__hstc|hubspotutk|__hssc|__hssrc|__hs_\w+)$/, 'analytics', 'HubSpot'],
    [/^(Gdyn|Gtest|__gfp_\w+|GCMID)$/, 'analytics', 'Gemius'],
    [/^(mf_[a-f0-9-]+|mf_user)$/, 'analytics', 'Mouseflow'],
    [/^(SL_C_\w+|SL_L_\w+)$/, 'analytics', 'Smartlook'],
    [/^(_vwo_\w+|_vis_opt_\w+)$/, 'analytics', 'VWO'],
    [/^(_dc_gtm_\w+)$/, 'analytics', 'Google Tag Manager'],
    // Marketing / reklamy.
    [/^(_gcl_(au|aw|dc|gb|gf|ha)\w*|_gac_gb_\w+)$/, 'marketing', 'Google Ads'],
    [/^(__gads|__gpi|__eoi)$/, 'marketing', 'Google'],
    [/^(_fbp|_fbc)$/, 'marketing', 'Meta'],
    [/^(fr|datr|sb|xs|c_user)$/, 'marketing', 'Meta', /(^|\.)facebook\.com$/],
    [/^(_ttp|_tt_enable_cookie|tt_\w+|ttwid)$/, 'marketing', 'TikTok'],
    [/^(li_sugr|bcookie|lidc|UserMatchHistory|AnalyticsSyncHistory|li_gc|bscookie|lms_\w+)$/, 'marketing', 'LinkedIn'],
    [/^(_uetsid|_uetvid|MUID|MUIDB|_uetmsclkid)$/, 'marketing', 'Microsoft Ads'],
    [/^(_pin_unauth|_pinterest_\w+|_pinterest_ct_ua|_routing_id)$/, 'marketing', 'Pinterest'],
    [/^(personalization_id|guest_id(_ads|_marketing)?|muc_ads)$/, 'marketing', 'X'],
    [/^(cto_bundle|cto_\w+|criteo_\w+)$/, 'marketing', 'Criteo'],
    [/^uid$/, 'marketing', 'Criteo', /(^|\.)criteo\.com$/],
    [/^(__rtbh\.\w+|__rtbhouse\w*)$/, 'marketing', 'RTB House'],
    [/^(t_gid|taboola_\w+)$/, 'marketing', 'Taboola'],
    [/^(obuid|outbrain_\w+)$/, 'marketing', 'Outbrain'],
    [/^(anj|uuid2|icu|sess)$/, 'marketing', 'Xandr', /(^|\.)adnxs\.com$/],
    [/^(_scid|_sctr|sc_at)$/, 'marketing', 'Snapchat'],
    [/^(VISITOR_INFO1_LIVE|VISITOR_PRIVACY_METADATA)$/, 'marketing', 'YouTube'],
    [/^(LOGIN_INFO|PREF)$/, 'marketing', 'YouTube', /(^|\.)youtube\.com$/],
  ].map(([re, category, vendor, domain, firstPartyOnly]) => ({ re, category, vendor, domain: domain || null, firstPartyOnly: !!firstPartyOnly }));

  // Ogólne nazwy (id, uid, sess, PREF…) klasyfikujemy tylko na domenie dostawcy.
  // pageHost (v1.6.2): host strony — wzorce `firstPartyOnly` (session, sid) działają tylko, gdy ciasteczko jest z tej samej witryny.
  const site = (h) => String(h || '').toLowerCase().replace(/^\./, '').replace(/^www\./, '').split('.').slice(-2).join('.');
  function classify(name, domain, pageHost) {
    const n = String(name || '');
    const d = String(domain || '').toLowerCase().replace(/^\./, '');
    for (const p of PATTERNS) {
      if (!p.re.test(n) || (p.domain && !p.domain.test(d))) continue;
      if (p.firstPartyOnly && !(pageHost && d && site(d) === site(pageHost))) continue;
      return { category: p.category, vendor: p.vendor, known: true };
    }
    return { category: 'unknown', vendor: '', known: false };
  }

  IonSEO.CookiePatterns = { VERSION, DATE, CATEGORIES, PATTERNS, classify };
})(typeof window !== 'undefined' ? window : self);
