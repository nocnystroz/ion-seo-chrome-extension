/*
 * Ion SEO — sygnatury platform zgód (CMP), IAB TCF i Google Consent Mode
 * (v1.2.0, F-GDPR-01). Jedno źródło sygnatur dla:
 *  - content/resScan.js (baner w „trybie czystym”, F-CKI-05),
 *  - content/privacyScan.js (moduł Prywatność / RODO),
 *  - panelu (sonda w świecie MAIN: globalne obiekty CMP, __tcfapi, dataLayer).
 *
 * Wykrywanie jest HEURYSTYKĄ z poziomem pewności: niestandardowe banery,
 * banery w zamkniętym Shadow DOM, w ramkach innych domen albo ładowane z
 * opóźnieniem mogą zostać pominięte (docs/05 §4). Nic nie jest wysyłane w
 * sieć; sonda MAIN niczego nie wywołuje (nie woła __tcfapi ani gtag) — tylko
 * sprawdza istnienie obiektów i czyta polecenia „consent” z tablicy dataLayer.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const VERSION = 1;
  const DATE = '2026-12-20';

  // Sygnatury dostawców: elementy DOM, adresy skryptów, globalne obiekty, nazwy ciasteczek.
  const VENDORS = [
    { id: 'cookiebot', name: 'Cookiebot', dom: ['#CybotCookiebotDialog', '#CookiebotWidget', '#CybotCookiebotDialogBodyUnderlay'], scripts: [/consent\.cookiebot\.(com|eu)\//i, /cookiebot\.com\/uc\.js/i], globals: ['Cookiebot', 'CookieConsent'], cookies: [/^CookieConsent$/, /^CookieConsentBulkSetting/] },
    { id: 'onetrust', name: 'OneTrust', dom: ['#onetrust-banner-sdk', '#onetrust-consent-sdk', '#onetrust-pc-sdk'], scripts: [/cdn\.cookielaw\.org\//i, /otSDKStub\.js/i, /optanon\.blob\.core/i, /\.onetrust\.com\//i], globals: ['OneTrust', 'OptanonWrapper', 'Optanon'], cookies: [/^OptanonConsent$/, /^OptanonAlertBoxClosed$/] },
    { id: 'usercentrics', name: 'Usercentrics', dom: ['#usercentrics-root', '#usercentrics-cmp-ui', '#uc-center-container', '#usercentrics-button'], scripts: [/usercentrics\.eu\//i], globals: ['UC_UI', 'usercentrics', '__ucCmp'], cookies: [/^uc_settings$/, /^uc_user_interaction$/, /^uc_gcm$/] },
    { id: 'cookieyes', name: 'CookieYes', dom: ['.cky-consent-container', '.cky-consent-bar', '#cookie-law-info-bar'], scripts: [/cdn-cookieyes\.com\//i, /cookieyes\.com\//i, /cookie-law-info/i], globals: ['getCkyConsent', 'cookieyes'], cookies: [/^cookieyes-consent$/, /^cookielawinfo-checkbox/] },
    { id: 'complianz', name: 'Complianz', dom: ['.cmplz-cookiebanner', '#cmplz-cookiebanner-container', '#cmplz-manage-consent'], scripts: [/\/complianz-gdpr(-premium)?\//i], globals: ['complianz', 'cmplz_set_cookie'], cookies: [/^cmplz_/] },
    { id: 'iubenda', name: 'iubenda', dom: ['#iubenda-cs-banner', '.iubenda-cs-container'], scripts: [/cdn\.iubenda\.com\//i, /\.iubenda\.com\/cs\//i], globals: ['_iub'], cookies: [/^_iub_cs-/] },
    { id: 'didomi', name: 'Didomi', dom: ['#didomi-host', '#didomi-notice', '.didomi-popup-container'], scripts: [/sdk\.privacy-center\.org\//i, /\.didomi\.io\//i], globals: ['Didomi', 'didomiOnReady', 'didomiConfig'], cookies: [/^didomi_token$/] },
    { id: 'klaro', name: 'Klaro', dom: ['.klaro .cookie-notice', '.klaro .cookie-modal', '#klaro .cookie-notice'], scripts: [/\/klaro(-no-css)?(\.min)?\.js/i], globals: ['klaro', 'klaroConfig'], cookies: [/^klaro$/] },
    { id: 'borlabs', name: 'Borlabs Cookie', dom: ['#BorlabsCookieBox', '#BorlabsCookieWidget'], scripts: [/borlabs-cookie/i], globals: ['BorlabsCookie'], cookies: [/^borlabs-cookie$/] },
    { id: 'consentmanager', name: 'consentmanager', dom: ['#cmpbox', '.cmpbox', '#cmpwrapper'], scripts: [/consentmanager\.net\//i, /delivery\.consentmanager/i], globals: ['__cmp'], cookies: [/^__cmpcc/, /^__cmpconsent/] },
    { id: 'quantcast', name: 'Quantcast Choice', dom: ['.qc-cmp2-container', '#qc-cmp2-ui'], scripts: [/quantcast\.mgr\.consensu\.org/i, /cmp\.quantcast\.com/i], globals: ['__qc'], cookies: [] },
  ];

  // Baner „własny” (bez znanego dostawcy): kontenery z „cookie/consent/zgod” w id, klasie lub etykiecie.
  const GENERIC = '[id*="cookie" i][class*="banner" i], [class*="cookie-banner" i], [id*="cookie-banner" i], [class*="cookie-consent" i], [id*="cookie-consent" i], [class*="cookie-notice" i], [id*="cookie-notice" i], [id*="cookies-info" i], [class*="cookies-info" i], [id*="cookie-bar" i], [class*="cookie-bar" i], [class*="consent-banner" i], [id*="consent-banner" i], [aria-label*="cookie" i][role="dialog"], [aria-label*="ciasteczk" i], [aria-label*="zgod" i][role="dialog"]';
  // „ciastecz” obejmuje „ciasteczek” (dopełniacz l.mn. — wcześniej „ciasteczk” go pomijało, wykryte w Chromium, D-130).
  const BANNER_TEXT = /cookie|ciastecz|pliki cookies|zgod[aęy]|consent|datenschutz|privacy|prywatno/i;
  // Tekst przycisków pierwszej warstwy (PL/EN/DE). Tylko jako fakt „jakie przyciski są”.
  // v1.6.1 (WL-03): listy etykiet zamiast kilku zakotwiczonych wyrażeń; `reject` sprawdzany przed `accept`
  // („Akceptuj tylko niezbędne” to odmowa). Etykieta spoza list nie jest zgadywana — patrz `unclassified` w banerze.
  const RE_ESC = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const labels = (list) => list.map(RE_ESC).join('|');
  const TAIL = '(?:\\s+(?:cookies?|plik(?:i|ów)\\s+cookies?|ciasteczka))?[\\s!.]*';
  const REJECT_LABELS = ['odrzuć', 'odrzucam', 'odrzuć wszystkie', 'odrzuć wszystko', 'odrzuć opcjonalne', 'odrzuć niewymagane', 'odrzuć nieistotne', 'odrzuć niepotrzebne', 'odmowa', 'odmów', 'odmów wszystkich', 'odmawiam', 'nie wyrażam zgody', 'nie zgadzam się', 'nie, dziękuję', 'nie dziękuję', 'kontynuuj bez akceptacji', 'kontynuuj bez akceptowania', 'kontynuuj bez zgody', 'przejdź dalej bez zgody', 'akceptuj tylko niezbędne', 'zaakceptuj tylko niezbędne', 'akceptuję tylko niezbędne', 'zezwól tylko na niezbędne', 'zezwalaj tylko na niezbędne', 'tylko wymagane', 'tylko konieczne', 'tylko podstawowe', 'reject all', 'reject non-essential', 'reject optional', 'reject unnecessary', 'decline all', 'deny all', 'refuse all', 'accept only necessary', 'accept only essential', 'accept necessary only', 'allow only necessary', 'only essential', 'continue without accepting', 'continue without consent', 'no thanks', 'no, thanks', 'no thank you', 'nein danke', 'ohne zustimmung fortfahren', 'weiter ohne zustimmung', 'nicht zustimmen', 'nur erforderliche', 'nur essenzielle', 'nur notwendige'];
  const ACCEPT_LABELS = ['rozumiem', 'zgoda', 'zgadzam się na wszystkie', 'zaakceptuj wszystkie', 'zaakceptuj wszystkie pliki cookie', 'akceptuję wszystkie', 'akceptuj wszystkie', 'zezwól na wszystkie', 'zezwalaj na wszystkie', 'tak, zgadzam się', 'i accept', 'accept all cookies', 'accept cookies', 'allow all cookies', 'yes, i agree', 'yes i agree', 'agree and continue', 'accept & continue', 'accept and continue', 'einverstanden', 'alle zulassen', 'alle cookies akzeptieren', 'ich stimme zu'];
  const SETTINGS_LABELS = ['zezwól na wybór', 'zezwól na zaznaczone', 'zapisz wybór', 'zapisz ustawienia', 'zapisz preferencje', 'allow selection', 'save selection', 'save preferences', 'save settings', 'auswahl erlauben', 'auswahl speichern'];
  const BTN = {
    accept: new RegExp(`^(?:akceptuj|zaakceptuj|akceptuję|zgadzam si[eę]|zezwól|zezwalam|przejdź do serwisu|accept|agree|allow|i agree|ok|got it|alle akzeptieren|akzeptieren|zustimmen)(?:\\s+(?:(?:na\\s+)?wszystk\\w*|all|all cookies|cookies|wszystkie pliki cookies|i zamknij|& close|and close))?[!.]?$|^(?:${labels(ACCEPT_LABELS)})${TAIL}$`, 'i'),
    reject: new RegExp(`^(?:odrzuć|odrzucam|odmawiam|nie zgadzam si[eę]|tylko niezbędne|wyłącznie niezbędne|reject|decline|deny|refuse|only necessary|necessary only|essential only|ablehnen|alle ablehnen|nur notwendige)(?:\\s+(?:wszystk\\w*|all|cookies))?[!.]?$|^(?:${labels(REJECT_LABELS)})${TAIL}$`, 'i'),
    settings: new RegExp(`(ustawienia|dostosuj|preferencje|zarządzaj|więcej opcji|szczegóły|settings|customi[sz]e|preferences|manage|options|einstellungen|anpassen)|^(?:${labels(SETTINGS_LABELS)})${TAIL}$`, 'i'),
  };

  // v1.6.1 (WL-04): nazwy kluczy Web Storage, w których CMP zapisuje decyzję użytkownika (tylko nazwy, bez wartości).
  const DECISION_STORAGE = /^(?:uc_user_interaction|uc_settings|ucData|didomi_token|euconsent-v2|cookie_notice_accepted|cmplz_banner-status|cookieyes-consent|CookieConsent|OptanonAlertBoxClosed|klaro|tarteaucitron|axeptio_cookies|cc_cookie|moove_gdpr_popup)$/;

  // Nazwy globalnych obiektów sprawdzane sondą MAIN (bez wywoływania).
  const GLOBALS = [...new Set(VENDORS.flatMap((v) => v.globals))];

  // Parametry Consent Mode (gtag('consent', …)).
  const CONSENT_KEYS = ['ad_storage', 'analytics_storage', 'ad_user_data', 'ad_personalization', 'functionality_storage', 'personalization_storage', 'security_storage', 'wait_for_update'];

  /*
   * Sonda w świecie MAIN strony (chrome.scripting.executeScript({world:'MAIN',
   * func, args})). Funkcja musi być samodzielna (serializowana do strony).
   * Niczego nie wywołuje: typeof / obecność obiektów, polecenia „consent” z
   * dataLayer (gtag wkłada tam obiekt arguments), ≤ 1000 wpisów, ≤ 20 poleceń.
   */
  function mainProbe(names, keys) {
    const out = { globals: [], tcf: false, tcfLocator: false, gpp: false, usp: false, gtag: false, dataLayer: null };
    try {
      out.tcf = typeof window.__tcfapi === 'function';
      out.gpp = typeof window.__gpp === 'function';
      out.usp = typeof window.__uspapi === 'function';
      out.gtag = typeof window.gtag === 'function';
      out.tcfLocator = !!(window.frames && document.querySelector('iframe[name="__tcfapiLocator"]'));
    } catch (e) {
      /* strona zablokowała odczyt */
    }
    for (const n of names || []) {
      try {
        if (Object.prototype.hasOwnProperty.call(window, n) && window[n] !== undefined && window[n] !== null) out.globals.push(String(n));
      } catch (e) {
        /* getter strony rzucił — pomijamy */
      }
    }
    try {
      const dl = window.dataLayer;
      if (Array.isArray(dl)) {
        const consent = [];
        for (let i = 0; i < dl.length && i < 1000 && consent.length < 20; i++) {
          const it = dl[i];
          if (!it || typeof it !== 'object' || typeof it.length !== 'number') continue;
          if (it[0] !== 'consent' || (it[1] !== 'default' && it[1] !== 'update')) continue;
          const src = it[2];
          if (!src || typeof src !== 'object') continue;
          const params = {};
          for (const k of keys || []) {
            const v = src[k];
            if (typeof v === 'string' || typeof v === 'number') params[k] = String(v).slice(0, 40);
          }
          consent.push({ type: it[1], params });
        }
        out.dataLayer = { length: dl.length, consent };
      }
    } catch (e) {
      /* brak dostępu */
    }
    return out;
  }

  // ---------- wspólne dla content scriptów (wymaga DOM) ----------

  function visibleEl(el) {
    try {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
    } catch {
      return false;
    }
  }

  // v1.6.1 (WL-04): host z shadow rootem jest widoczny dopiero, gdy widoczny jest jakiś jego potomek w shadowRoot
  // (pusty host — np. Usercentrics po zapisaniu decyzji — nie jest widocznym banerem).
  function hostVisible(el) {
    if (!el) return false;
    if (!el.shadowRoot) return visibleEl(el);
    try {
      return [...el.shadowRoot.querySelectorAll('*')].slice(0, 300).some((n) => visibleEl(n));
    } catch {
      return false;
    }
  }

  // Elementy DOM znanych CMP i baner „własny” (z tekstem o ciasteczkach/zgodzie).
  function domSignals(doc) {
    doc = doc || document;
    const out = [];
    for (const v of VENDORS) {
      for (const sel of v.dom) {
        let els = [];
        try {
          els = doc.querySelectorAll(sel);
        } catch {
          continue;
        }
        if (!els.length) continue;
        const el = [...els].find((e) => hostVisible(e)) || els[0];
        out.push({ vendor: v.id, selector: sel, visible: hostVisible(el), shadow: !!el.shadowRoot, el });
        break;
      }
    }
    let generic = null;
    try {
      for (const el of doc.querySelectorAll(GENERIC)) {
        if (!BANNER_TEXT.test((el.textContent || '').slice(0, 3000)) && !el.shadowRoot) continue;
        generic = { vendor: '', selector: 'generic', visible: hostVisible(el), shadow: !!el.shadowRoot, el };
        if (generic.visible) break;
      }
    } catch {
      /* stara przeglądarka bez flagi i w selektorach */
    }
    if (generic) out.push(generic);
    return out;
  }

  // Przyciski w kontenerze banera (także otwarty shadow root) — tekst, bez klikania.
  function buttonsIn(root) {
    const out = { accept: 0, reject: 0, settings: 0, labels: [] };
    if (!root) return out;
    const scopes = [root];
    if (root.shadowRoot) scopes.push(root.shadowRoot);
    for (const scope of scopes) {
      let list = [];
      try {
        list = scope.querySelectorAll('button, a[role="button"], [role="button"], input[type="button"], input[type="submit"], a[href="#"]');
      } catch {
        continue;
      }
      for (const b of [...list].slice(0, 40)) {
        const text = String(b.value || b.textContent || b.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 60);
        if (!text) continue;
        let kind = null;
        if (BTN.reject.test(text)) kind = 'reject';
        else if (BTN.accept.test(text)) kind = 'accept';
        else if (BTN.settings.test(text)) kind = 'settings';
        if (!kind) continue;
        out[kind]++;
        if (out.labels.length < 8) out.labels.push({ kind, text });
      }
    }
    return out;
  }

  // ---------- czysta logika (panel) ----------

  /*
   * detect({dom, scripts, iframes, cookies, probe}) → {
   *   vendors:[{id, name, evidence:[{kind, value}], confidence}],
   *   custom:{visible, shadow}|null, banner:{visible, buttons}|null,
   *   tcf, gpp, usp, consentMode:{commands, defaults, updates} }
   * Pewność: wysoka = ≥ 2 rodzaje sygnałów; średnia = 1 sygnał DOM/skrypt/obiekt; niska = samo ciasteczko.
   */
  function detect(input) {
    input = input || {};
    const probe = input.probe || {};
    const ev = new Map();
    const add = (id, kind, value) => {
      if (!ev.has(id)) ev.set(id, []);
      const list = ev.get(id);
      if (!list.some((e) => e.kind === kind && e.value === value) && list.length < 10) list.push({ kind, value: String(value).slice(0, 200) });
    };
    for (const d of input.dom || []) if (d.vendor) add(d.vendor, 'dom', d.selector);
    for (const v of VENDORS) {
      for (const u of (input.scripts || []).concat(input.iframes || [])) if (v.scripts.some((re) => re.test(u))) add(v.id, 'script', u);
      for (const g of probe.globals || []) if (v.globals.includes(g)) add(v.id, 'global', g);
      for (const c of input.cookies || []) if (v.cookies.some((re) => re.test(c))) add(v.id, 'cookie', c);
    }
    const vendors = [];
    for (const v of VENDORS) {
      const e = ev.get(v.id);
      if (!e) continue;
      const kinds = new Set(e.map((x) => x.kind));
      const confidence = kinds.size >= 2 ? 'high' : kinds.has('cookie') ? 'low' : 'medium';
      vendors.push({ id: v.id, name: v.name, evidence: e, confidence });
    }
    const generic = (input.dom || []).find((d) => !d.vendor) || null;
    const known = (input.dom || []).find((d) => d.vendor && d.visible) || (input.dom || []).find((d) => d.vendor) || null;
    const bannerSrc = known || generic;
    const banner = bannerSrc ? { visible: !!bannerSrc.visible, shadow: !!bannerSrc.shadow, buttons: input.buttons || { accept: 0, reject: 0, settings: 0, labels: [] } } : null;
    const commands = (probe.dataLayer && probe.dataLayer.consent) || [];
    const consentMode = {
      commands: commands.length,
      defaults: commands.filter((c) => c.type === 'default').map((c) => c.params),
      updates: commands.filter((c) => c.type === 'update').map((c) => c.params),
    };
    return {
      vendors,
      custom: !vendors.length && generic ? { visible: generic.visible, shadow: generic.shadow } : null,
      banner,
      tcf: !!(probe.tcf || probe.tcfLocator || (input.cookies || []).some((c) => /^euconsent(-v2)?$/.test(c))),
      gpp: !!probe.gpp,
      usp: !!probe.usp,
      gtag: !!probe.gtag,
      probed: !!input.probe,
      consentMode,
    };
  }

  /*
   * Consent Mode w adresach żądań Google (gcs = wersja 1: G1<ad_storage><analytics_storage>,
   * 1 = zgoda, 0 = odmowa; gcd = wersja 2 — obecność parametru). Zwraca listę
   * {host, gcs, ad, analytics, gcd} bez wartości innych parametrów.
   */
  function consentSignals(urls) {
    const out = [];
    for (const u of urls || []) {
      let x;
      try {
        x = new URL(u);
      } catch {
        continue;
      }
      if (!/(^|\.)(google-analytics\.com|analytics\.google\.com|googletagmanager\.com|doubleclick\.net|googleadservices\.com|googlesyndication\.com|google\.[a-z.]+)$/i.test(x.hostname)) continue;
      const gcs = x.searchParams.get('gcs');
      const gcd = x.searchParams.get('gcd');
      if (!gcs && !gcd) continue;
      const m = gcs ? /^G1([01-])([01-])$/.exec(gcs) : null;
      out.push({ host: x.hostname, path: x.pathname.slice(0, 60), gcs: gcs ? gcs.slice(0, 10) : null, ad: m ? (m[1] === '1' ? 'granted' : m[1] === '0' ? 'denied' : null) : null, analytics: m ? (m[2] === '1' ? 'granted' : m[2] === '0' ? 'denied' : null) : null, gcd: gcd ? gcd.slice(0, 40) : null });
      if (out.length >= 50) break;
    }
    return out;
  }

  IonSEO.Cmp = { VERSION, DATE, VENDORS, GENERIC, BANNER_TEXT, BTN, DECISION_STORAGE, GLOBALS, CONSENT_KEYS, mainProbe, domSignals, buttonsIn, visibleEl, detect, consentSignals, nameOf: (id) => (VENDORS.find((v) => v.id === id) || { name: id }).name };
})(typeof window !== 'undefined' ? window : self);
