/*
 * v1.2.0 — Prywatność / RODO, część 1 (F-GDPR-01, 05–09):
 *  - shared/seo/cmp.js: 9 fixture'ów CMP (Cookiebot, OneTrust, Usercentrics w
 *    Shadow DOM, CookieYes, Complianz, iubenda, Didomi, Klaro, własny) + strona
 *    bez banera; DOM, skrypty, nazwy ciasteczek, sonda MAIN (globalne obiekty,
 *    __tcfapi, dataLayer „consent”), Consent Mode z parametrów gcs/gcd;
 *  - shared/seo/trackers.js: lokalna baza z datą ważności, jurysdykcja,
 *    oczekiwanie zgody, piksele;
 *  - shared/seo/privacy.js: poziomy Fakt / Ryzyko / Wskazówka, język bez
 *    orzekania, formularze, dokumenty, higiena, PII w adresach, analiza polityki;
 *  - content/privacyScan.js w jsdom (bez czytania wartości pól i ciasteczek);
 *  - panel: widok, zastrzeżenie „nie porada prawna” w UI i raporcie, zero
 *    żądań bez kliknięcia, polityka pobierana tylko z tej samej domeny,
 *    wyłączenie modułu w Ustawieniach.
 */
const fs = require('fs');
const path = require('path');
const { suite, assertEqual, assertTrue, assertDeepEqual, loadContentScripts, CONTENT_FILES } = require('./helpers');
const { createFakeBrowser, waitFor, sleep } = require('./fakeBrowser');
const { bootPanel } = require('./popup.test.js');

const ROOT = path.join(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures', 'privacy');
const fixture = (n) => fs.readFileSync(path.join(FIX, `${n}.html`), 'utf8');
const EXPECTED = JSON.parse(fs.readFileSync(path.join(FIX, 'expected.json'), 'utf8'));
const PURE = ['shared/seo/thirdParty.js', 'shared/seo/cmp.js', 'shared/seo/trackers.js', 'shared/seo/netRecords.js', 'shared/seo/privacy.js'];
const CHROME = { runtime: { getManifest: () => ({ version: '1.2.0' }), sendMessage: () => {}, onMessage: { addListener: () => {} } } };
const LEVELS = ['fact', 'risk', 'hint'];
const FORBIDDEN = /narusza|naruszenie|niezgodn\w* z (rodo|prawem)|nielegaln|violat|illegal|non-?complian|breach/i;

// Content script w kontekście okna jsdom (performance, getComputedStyle strony — jak w Chrome).
function scanFixture(name, url, setup) {
  const { window: w } = loadContentScripts(fixture(name), CONTENT_FILES, url || 'https://sklep.test/', CHROME);
  for (const f of PURE.concat(['content/privacyScan.js'])) w.eval(fs.readFileSync(path.join(ROOT, f), 'utf8'));
  if (setup) setup(w);
  return { w, IonSEO: w.IonSEO, scan: w.IonSEO.PrivacyScan.scan() };
}

module.exports = async function run() {
  suite('v1.2.0 — CMP: 9 fixture\'ów dostawców + strona bez banera (F-GDPR-01)');
  for (const [name, exp] of Object.entries(EXPECTED)) {
    const { w, IonSEO, scan } = scanFixture(name, 'https://sklep.test/', (win) => {
      for (const c of exp.cookies || []) win.document.cookie = `${c}=1; path=/`;
      if (exp.shadow) {
        const root = win.document.getElementById('usercentrics-root').attachShadow({ mode: 'open' });
        root.innerHTML = '<div role="dialog"><p>Wir verwenden Cookies.</p><button>Deny</button><button>Accept All</button></div>';
      }
    });
    const again = exp.cookies || exp.shadow ? IonSEO.PrivacyScan.scan() : scan;
    const cmp = IonSEO.Cmp.detect({ dom: again.cmp.dom, scripts: again.cmp.scripts, iframes: again.cmp.iframes, cookies: again.cmp.cookies, buttons: again.cmp.buttons });
    if (exp.vendor) {
      const v = cmp.vendors.find((x) => x.id === exp.vendor);
      assertTrue(v && cmp.vendors.length === 1, `${name}: wykryty dokładnie jeden dostawca (${exp.vendor})`, JSON.stringify(cmp.vendors.map((x) => x.id)));
      assertTrue(v && v.confidence === exp.minConfidence, `${name}: pewność „${exp.minConfidence}” (DOM + skrypt${exp.cookies ? ' + ciasteczko' : ''})`, v && v.confidence);
      const kinds = Object.keys(again.cmp.buttons || {}).filter((k) => k !== 'labels' && again.cmp.buttons[k] > 0);
      assertDeepEqual(kinds.sort(), exp.buttons.slice().sort(), `${name}: przyciski pierwszej warstwy (tekst, bez klikania)`);
    } else {
      assertEqual(cmp.vendors.length, 0, `${name}: bez znanego dostawcy`);
      assertEqual(!!cmp.custom, !!exp.custom, `${name}: baner własny ${exp.custom ? 'wykryty' : 'nie'}`);
    }
    void w;
  }

  suite('v1.2.0 — baner własny: tekst „ciasteczek” (dopełniacz) — regresja z Chromium (D-130)');
  {
    const { window: w, IonSEO } = loadContentScripts('<div id="cookie-banner" class="cookie-banner">Ta strona używa ciasteczek. <button>Akceptuj</button></div>', PURE, 'https://sklep.test/', CHROME);
    const sig = IonSEO.Cmp.domSignals(w.document);
    assertTrue(sig.length === 1 && sig[0].selector === 'generic', 'baner z tekstem „…używa ciasteczek” wykryty jako baner własny', JSON.stringify(sig.map((x) => x.selector)));
    assertTrue(IonSEO.Cmp.BANNER_TEXT.test('Polityka ciasteczek') && IonSEO.Cmp.BANNER_TEXT.test('ciasteczka'), 'BANNER_TEXT: „ciasteczek” i „ciasteczka”');
  }

  suite('v1.2.0 — CMP: sonda MAIN (obiekty, TCF, dataLayer) i Consent Mode z żądań');
  {
    const { window: w, IonSEO } = loadContentScripts(fixture('onetrust'), PURE, 'https://sklep.test/', CHROME);
    w.OneTrust = {};
    w.__tcfapi = function () {};
    w.dataLayer = [['consent', 'default', { ad_storage: 'denied', analytics_storage: 'denied', ad_user_data: 'denied', wait_for_update: 500 }], { event: 'gtm.js' }, ['consent', 'update', { analytics_storage: 'granted' }], { length: 3, 0: 'consent', 1: 'update', 2: { ad_storage: 'granted' } }];
    let called = 0;
    w.gtag = () => called++;
    const probe = w.eval(`(${IonSEO.Cmp.mainProbe.toString()})(${JSON.stringify(IonSEO.Cmp.GLOBALS)}, ${JSON.stringify(IonSEO.Cmp.CONSENT_KEYS)})`);
    assertTrue(probe.globals.includes('OneTrust') && probe.tcf && probe.gtag && called === 0, 'sonda: obiekt CMP, __tcfapi, gtag wykryte — bez wywoływania funkcji strony');
    assertTrue(probe.dataLayer.consent.length === 3 && probe.dataLayer.consent[0].params.ad_storage === 'denied' && probe.dataLayer.consent[2].params.ad_storage === 'granted', 'polecenia consent default/update z dataLayer (także obiekt arguments)');
    const d = IonSEO.Cmp.detect({ dom: [], scripts: [], probe });
    assertTrue(d.tcf && d.consentMode.defaults.length === 1 && d.consentMode.updates.length === 2 && d.vendors.some((v) => v.id === 'onetrust' && v.confidence === 'medium'), 'detect: TCF, Consent Mode, dostawca z samego obiektu = pewność średnia');
    const g = IonSEO.Cmp.consentSignals(['https://region1.google-analytics.com/g/collect?v=2&gcs=G100&gcd=13l3l3l3l1', 'https://www.googletagmanager.com/gtag/js?id=G-1', 'https://inna.test/?gcs=G111']);
    assertTrue(g.length === 1 && g[0].ad === 'denied' && g[0].analytics === 'denied' && g[0].gcd, 'gcs=G100 → ad_storage i analytics_storage odmowa, gcd = v2; inne domeny pomijane');
    const bad = w.eval(`(${IonSEO.Cmp.mainProbe.toString()})(['zly'], [])`);
    assertTrue(Array.isArray(bad.globals) && !bad.globals.length, 'sonda odporna na brak obiektów');
    Object.defineProperty(w, 'Didomi', { get() { throw new Error('pułapka strony'); }, configurable: true });
    const trap = w.eval(`(${IonSEO.Cmp.mainProbe.toString()})(['Didomi','OneTrust'], [])`);
    assertTrue(trap.globals.includes('OneTrust') && !trap.globals.includes('Didomi'), 'getter strony rzucający wyjątek nie psuje sondy');
  }

  suite('v1.2.0 — Trackery i transfery: lokalna baza z datą ważności (F-GDPR-05/06)');
  {
    const { IonSEO } = loadContentScripts('<p>x</p>', PURE);
    const T = IonSEO.Trackers;
    assertTrue(/^\d{4}-\d{2}-\d{2}$/.test(T.DATE) && /^\d{4}-\d{2}-\d{2}$/.test(T.VALID_UNTIL) && T.VERSION >= 1, 'baza wersjonowana z datą i datą ważności');
    assertTrue(!T.expired(Date.parse('2026-12-21')) && T.expired(Date.parse(T.VALID_UNTIL) + 3 * 86400000), 'po dacie ważności → expired');
    const r = T.analyze({ pageUrl: 'https://sklep.test/', requests: [{ url: 'https://www.google-analytics.com/g/collect?v=2', start: 120 }, { url: 'https://cdn.sklep.test/a.js', start: 10 }, { url: 'https://mc.yandex.ru/watch/1', start: 300 }, { url: 'https://plausible.io/api/event', start: 50 }, { url: 'https://js.stripe.com/v3/', start: 60 }], pixels: ['https://www.facebook.com/tr?id=1&ev=PageView'] });
    const by = Object.fromEntries(r.rows.map((x) => [x.host, x]));
    assertTrue(!by['cdn.sklep.test'], 'subdomena serwisu = 1st party (pominięta)');
    assertTrue(by['www.google-analytics.com'].consent === 'usually' && by['www.google-analytics.com'].jurisdiction === 'dpf' && by['www.google-analytics.com'].pixels.includes('GA4'), 'GA4: zwykle wymaga zgody, USA (DPF), piksel GA4');
    assertTrue(by['mc.yandex.ru'].jurisdiction === 'third' && by['mc.yandex.ru'].country === 'RU', 'Yandex: państwo trzecie bez decyzji');
    assertTrue(by['plausible.io'].consent === 'depends' && by['plausible.io'].jurisdiction === 'eea', 'Plausible: zależy od konfiguracji, EOG');
    assertTrue(by['js.stripe.com'].consent === 'no' && !by['js.stripe.com'].tracking, 'płatności: zwykle bez zgody, nie tracker');
    assertTrue(by['www.facebook.com'].tracking && by['www.facebook.com'].pixels.includes('Meta Pixel'), 'Meta Pixel z <noscript> = tracker');
    assertEqual(r.counts.third, 1, 'licznik transferów do państw bez decyzji');
  }

  suite('v1.2.0 — Raport: formularze, dokumenty, higiena, poziomy, język (F-GDPR-07/08/09)');
  {
    const { IonSEO, scan } = scanFixture('shop', 'https://sklep.test/kontakt?email=jan%40example.com', (w) => {
      w.performance.getEntriesByType = (t) => (t === 'resource' ? [
        { name: 'https://www.google-analytics.com/g/collect?v=2&gcs=G111', startTime: 200, initiatorType: 'beacon' },
        { name: 'https://www.facebook.com/tr?id=1&ev=Lead&em=jan%40example.com', startTime: 300, initiatorType: 'img' },
        { name: 'https://fpjs.io/v3/agent.js', startTime: 50, initiatorType: 'script' },
      ] : []);
    });
    const scan2 = IonSEO.PrivacyScan.scan();
    assertTrue(scan.forms.length === 3 && scan.forms.every((f) => f.fields.every((x) => !('value' in x))), 'formularze: 3, bez wartości pól');
    assertTrue(!JSON.stringify(scan).includes('Jan Kowalski'), 'skan nie czyta wartości');
    const rep = IonSEO.Privacy.analyze({ scan: scan2, probe: { globals: [], tcf: false, dataLayer: { length: 0, consent: [] } }, headers: { 'strict-transport-security': 'max-age=1' } });
    const ids = rep.items.map((x) => x.id);
    for (const id of ['frm-prechecked', 'frm-http', 'frm-bundled', 'frm-captcha', 'frm-double-optin', 'frm-national-id', 'frm-get', 'frm-no-admin', 'frm-autocomplete']) assertTrue(ids.includes(id), `formularze: ${id}`);
    assertTrue(rep.items.find((x) => x.id === 'frm-prechecked').level === 'risk' && rep.items.find((x) => x.id === 'frm-prechecked').refs.includes('planet49'), 'zgoda zaznaczona domyślnie = Ryzyko z odwołaniem (Planet49)');
    assertTrue(!rep.items.some((x) => x.id === 'frm-no-policy' && x.params[0] === 2), 'formularz z linkiem do polityki — bez wskazówki o braku polityki');
    for (const id of ['doc-privacy', 'doc-cookies', 'doc-terms', 'doc-company', 'doc-dpo']) assertTrue(ids.includes(id), `dokumenty: ${id}`);
    assertTrue(rep.items.find((x) => x.id === 'doc-company').params[0].split(', ').includes('nip') && rep.items.find((x) => x.id === 'doc-dpo').level === 'fact', 'dane firmy (NIP, KRS…) i IOD jako fakty');
    for (const id of ['hyg-mixed', 'hyg-referrer-unsafe', 'hyg-pii-page', 'hyg-pii-third', 'hyg-hsts', 'hyg-permissions-policy']) assertTrue(ids.includes(id), `higiena: ${id}`);
    assertTrue(rep.items.find((x) => x.id === 'hyg-pii-third').params[0] === 'www.facebook.com' && !JSON.stringify(rep.items.find((x) => x.id === 'hyg-pii-third')).includes('jan'), 'PII w żądaniu do strony trzeciej: host i nazwa parametru, bez wartości');
    for (const id of ['trk-found', 'trk-fingerprint', 'trk-youtube', 'trk-fonts', 'trf-third', 'trf-dpf', 'cmp-none', 'trk-no-cmp', 'cmp-gcs']) assertTrue(ids.includes(id), `trackery/transfery/CMP: ${id}`);
    assertEqual(rep.items.find((x) => x.id === 'cmp-none').level, 'risk', 'brak banera przy usługach wymagających zgody = Ryzyko');
    assertTrue(rep.items.every((x) => LEVELS.includes(x.level) && IonSEO.Privacy.AREAS.includes(x.area)), 'każdy wpis ma poziom (Fakt / Ryzyko / Wskazówka) i obszar');
    assertTrue(rep.legalReview === 'pending' && /^\d{4}-\d{2}-\d{2}$/.test(rep.rulesDate), 'reguły oznaczone „do weryfikacji prawnej”, z datą');
    const sb = {};
    new Function('self', fs.readFileSync(path.join(ROOT, 'shared/strings.js'), 'utf8'))(sb);
    for (const lang of ['pl', 'en']) {
      const S = sb.IonSEO.STR[lang];
      const bad = Object.entries(S).filter(([k, v]) => /^prv/.test(k) && FORBIDDEN.test(v)).map(([k]) => k);
      assertDeepEqual(bad, [], `${lang}: język raportu bez orzekania o naruszeniu („narusza”, „niezgodne z RODO”, „violates”…)`);
    }
    assertTrue(/zwykle wymaga zgody/.test(sb.IonSEO.STR.pl.prvTrackersNoCmp) && /usually requires consent/.test(sb.IonSEO.STR.en.prvTrackersNoCmp), 'sformułowanie „wykryto zachowanie, które zwykle wymaga zgody”');
    const custom = scanFixture('custom').scan;
    const rc = IonSEO.Privacy.analyze({ scan: Object.assign(custom, { requests: [{ url: 'https://www.google-analytics.com/g/collect?v=2', start: 1 }] }), probe: null });
    assertTrue(rc.items.some((x) => x.id === 'cmp-custom') && rc.items.some((x) => x.id === 'trk-timing' && x.level === 'hint') && rc.items.some((x) => x.id === 'cmp-probe'), 'baner własny: trackery → wskazówka „sprawdź, czy dopiero po zgodzie”; brak sondy MAIN zgłoszony');
  }

  suite('v1.2.0 — Zasoby przed zgodą: pierwsza interakcja z kartą (F-RES-06, D-121)');
  {
    const RES = [
      { name: 'https://consent.cookiebot.com/uc.js', startTime: 20, initiatorType: 'script' },
      { name: 'https://www.googletagmanager.com/gtag/js?id=G-1', startTime: 80, initiatorType: 'script' },
      { name: 'https://www.google-analytics.com/g/collect?v=2', startTime: 400, initiatorType: 'beacon' },
      { name: 'https://connect.facebook.net/en_US/fbevents.js', startTime: 2500, initiatorType: 'script' },
      { name: 'https://sklep.test/app.js', startTime: 30, initiatorType: 'script' },
    ];
    const withPerf = (firstInput, extra) => (w) => {
      // v1.6.1 (WL-04 c): jsdom nie ma układu strony — baner Cookiebot oznaczamy jako widoczny (inaczej status = „stored”).
      const dlg = w.document.getElementById('CybotCookiebotDialog');
      if (dlg) dlg.getBoundingClientRect = () => ({ width: 600, height: 200, top: 400, left: 0, right: 600, bottom: 600, x: 0, y: 400 });
      w.PerformanceObserver = { supportedEntryTypes: ['resource', 'navigation', 'first-input'] };
      w.performance.getEntriesByType = (t) => (t === 'resource' ? RES.concat(extra || []) : t === 'first-input' ? (firstInput ? [{ name: 'pointerdown', startTime: firstInput }] : []) : t === 'navigation' ? [{ type: 'reload' }] : []);
    };
    const probe = { globals: ['Cookiebot'], tcf: false, dataLayer: { length: 0, consent: [] } };
    // 1) baner widoczny, brak interakcji → wszystkie żądania do chwili odczytu, pewność wysoka
    const a = scanFixture('cookiebot', 'https://sklep.test/', withPerf(null));
    const s1 = a.IonSEO.PrivacyScan.scan();
    assertTrue(s1.interaction && s1.interaction.supported && s1.interaction.firstInput === null && s1.interaction.navType === 'reload', 'skan: Event Timing „first-input” obsługiwany, brak interakcji, typ nawigacji');
    const r1 = a.IonSEO.Privacy.analyze({ scan: s1, probe });
    const b1 = r1.beforeConsent;
    assertTrue(b1.status === 'no-interaction' && b1.cutoff === null, 'bez interakcji → status „no-interaction”, granica = chwila odczytu', JSON.stringify([b1.status, b1.cutoff]));
    assertTrue(b1.needConsent.some((r) => r.host === 'www.google-analytics.com') && b1.needConsent.some((r) => r.host === 'connect.facebook.net'), 'usługi wymagające zgody przed zgodą (GA, Meta)');
    assertTrue(!b1.rows.some((r) => r.host === 'sklep.test') && b1.requests.total === 4, 'zasoby własne pominięte; liczone tylko żądania do domen zewnętrznych', JSON.stringify(b1.requests));
    const it1 = r1.items.find((x) => x.id === 'trk-before-consent');
    assertTrue(it1 && it1.level === 'risk' && it1.msgKey === 'prvBeforeConsentRiskNow' && !r1.items.some((x) => x.id === 'trk-timing'), 'wpis „Ryzyko” zamiast ogólnej wskazówki „sprawdź, czy po zgodzie”');
    assertTrue(it1.evidence.some((e) => /google-analytics\.com: 400 ms/.test(e)), 'dowód: host i czas pierwszego żądania');
    // 2) interakcja po 1000 ms → tylko wcześniejsze żądania (Meta 2500 ms poza listą)
    const b = scanFixture('cookiebot', 'https://sklep.test/', withPerf(1000));
    const r2 = b.IonSEO.Privacy.analyze({ scan: b.IonSEO.PrivacyScan.scan(), probe });
    assertTrue(r2.beforeConsent.status === 'interaction' && r2.beforeConsent.cutoff === 1000 && r2.beforeConsent.inputType === 'pointerdown', 'interakcja: granica = startTime wpisu first-input');
    assertTrue(r2.beforeConsent.needConsent.some((r) => r.host === 'www.google-analytics.com') && !r2.beforeConsent.rows.some((r) => r.host === 'connect.facebook.net'), 'żądania po pierwszej interakcji nie są liczone (zachowawczo)');
    assertEqual(r2.beforeConsent.confidence, 'medium', 'bez trybu czystego, po interakcji — pewność średnia');
    // 3) interakcja przed wszystkimi trackerami → fakt „nie wykryto”
    const c = scanFixture('cookiebot', 'https://sklep.test/', withPerf(10));
    const r3 = c.IonSEO.Privacy.analyze({ scan: c.IonSEO.PrivacyScan.scan(), probe });
    assertTrue(r3.items.some((x) => x.id === 'trk-before-consent-none' && x.level === 'fact') && !r3.items.some((x) => x.id === 'trk-before-consent'), 'brak żądań przed interakcją → Fakt, bez ryzyka');
    // 4) decyzja zapisana wcześniej (ciasteczko CMP) bez trybu czystego → bez ryzyka, wskazówka z nazwą ciasteczka
    const d = scanFixture('cookiebot', 'https://sklep.test/', (w) => {
      withPerf(null)(w);
      w.document.cookie = 'CookieConsent=1; path=/';
    });
    const r4 = d.IonSEO.Privacy.analyze({ scan: d.IonSEO.PrivacyScan.scan(), probe });
    assertTrue(r4.beforeConsent.status === 'stored' && r4.beforeConsent.decisionCookies.includes('CookieConsent') && r4.beforeConsent.confidence === 'low', 'ciasteczko decyzji CMP → status „stored”, pewność niska');
    assertTrue(!r4.items.some((x) => x.id === 'trk-before-consent') && r4.items.some((x) => x.id === 'trk-timing-stored' && x.level === 'hint'), 'zgoda mogła być z wcześniejszej wizyty → wskazówka „uruchom tryb czysty”, nie ryzyko');
    assertTrue(!JSON.stringify(r4.beforeConsent).includes('=1'), 'tylko nazwy ciasteczek, bez wartości');
    // 5) to samo po trybie czystym (fresh) → pewność wysoka mimo ciasteczka decyzji
    const r5 = d.IonSEO.Privacy.analyze({ scan: d.IonSEO.PrivacyScan.scan(), probe, fresh: true });
    assertTrue(r5.beforeConsent.status === 'fresh' && r5.beforeConsent.confidence === 'high' && r5.items.some((x) => x.id === 'trk-before-consent'), 'świeże wejście po trybie czystym → pewność wysoka');
    // 6) przeglądarka bez Event Timing → „unsupported”, stara wskazówka
    const e = scanFixture('cookiebot', 'https://sklep.test/', (w) => {
      w.PerformanceObserver = { supportedEntryTypes: ['resource'] };
      w.performance.getEntriesByType = (t) => (t === 'resource' ? RES : []);
    });
    const r6 = e.IonSEO.Privacy.analyze({ scan: e.IonSEO.PrivacyScan.scan(), probe });
    assertTrue(r6.beforeConsent.status === 'unsupported' && r6.items.some((x) => x.id === 'trk-timing') && !r6.items.some((x) => /^trk-before/.test(x.id)), 'bez first-input → brak oceny „przed zgodą”, tylko wskazówka');
    // 7) bez CMP → „no-cmp” (ryzyko już w trk-no-cmp, bez dublowania)
    const f = scanFixture('none', 'https://sklep.test/', withPerf(null));
    const r7 = f.IonSEO.Privacy.analyze({ scan: f.IonSEO.PrivacyScan.scan(), probe: null });
    assertTrue(r7.beforeConsent.status === 'no-cmp' && r7.items.some((x) => x.id === 'trk-no-cmp') && !r7.items.some((x) => x.id === 'trk-before-consent'), 'brak CMP → bez podwójnego ryzyka');
    // 8) pełny bufor Resource Timing → wskazówka o niepełnej liście
    const many = Array.from({ length: 250 }, (_, i) => ({ name: `https://sklep.test/i${i}.png`, startTime: 5, initiatorType: 'img' }));
    const g = scanFixture('cookiebot', 'https://sklep.test/', withPerf(null, many));
    const r8 = g.IonSEO.Privacy.analyze({ scan: g.IonSEO.PrivacyScan.scan(), probe });
    assertTrue(r8.beforeConsent.bufferFull && r8.items.some((x) => x.id === 'trk-buffer'), 'bufor ≥ 250 wpisów → „lista może być niepełna”');
    // 9) czysta funkcja: brak skanu interakcji
    assertEqual(a.IonSEO.Privacy.beforeConsent({ scan: {} }).status, 'unsupported', 'beforeConsent bez danych → unsupported');
  }

  suite('v1.2.0 — Polityka prywatności: sekcje, data, język (F-GDPR-08, heurystyka)');
  {
    const { IonSEO } = loadContentScripts('<p>x</p>', PURE);
    const html = fixture('policy');
    const text = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ');
    const r = IonSEO.Privacy.analyzePolicy({ text, lang: 'pl', pageLang: 'pl' });
    const found = r.sections.filter((s) => s.found).map((s) => s.id);
    assertDeepEqual(found, ['admin', 'purposes', 'basis', 'recipients', 'retention', 'rights', 'complaint', 'cookies'], 'znalezione sekcje: administrator, cele, podstawy, odbiorcy, okresy, prawa, skarga, cookies');
    assertTrue(r.date === '01.10.2026' && r.langMatch === true, 'data aktualizacji i zgodność języka');
    const r2 = IonSEO.Privacy.analyzePolicy({ text: 'Privacy. We use cookies.', lang: 'en', pageLang: 'pl' });
    assertTrue(r2.items.some((x) => x.id === 'pol-lang') && r2.items.some((x) => x.id === 'pol-short') && r2.items.filter((x) => x.id === 'pol-missing').length >= 5 && r2.items.every((x) => x.level !== 'risk'), 'polityka w innym języku i krótka → wskazówki (nie ryzyka)');
  }

  suite('v1.2.0 — panel: Prywatność / RODO — zastrzeżenie, zero sieci bez kliknięcia, polityka z tej samej domeny, eksport');
  {
    const url = 'https://sklep.test/kontakt';
    const pages = {
      [url]: { html: fixture('shop'), setup: (w) => { w.dataLayer = [['consent', 'default', { ad_storage: 'granted', analytics_storage: 'granted' }]]; w.__tcfapi = function () {}; } },
      'https://sklep.test/polityka-prywatnosci': fixture('policy'),
    };
    const browser = createFakeBrowser({ pages, granted: ['https://sklep.test/*'] });
    await browser.openTab(url);
    const { doc, P, blobs, readBlob } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    const f0 = browser.fetchLog.length;
    P.switchView('privacy');
    assertTrue(await waitFor(() => P.privacyFor()), 'otwarcie widoku → odczyt (content/privacyScan.js na żądanie)');
    assertEqual(browser.fetchLog.length, f0, 'zero żądań sieciowych bez kliknięcia');
    assertTrue(browser.stats.mainWorld.length >= 1, 'sonda w świecie MAIN wykonana');
    const R = P.privacyFor().report;
    assertTrue(R.cmp.tcf && R.items.some((x) => x.id === 'cmp-default-granted' && x.level === 'risk'), 'sonda w panelu: TCF i Consent Mode z domyślnym „granted” = Ryzyko');
    const view = doc.getElementById('view-privacy').textContent;
    assertTrue(view.includes('To nie jest porada prawna') && view.includes('weryfikacji prawnej'), 'zastrzeżenie „nie porada prawna” i status reguł widoczne w UI');
    assertTrue(doc.querySelectorAll('#prv-areas [data-prv-area]').length === 7 && doc.getElementById('prv-chips').textContent.includes('Ryzyko'), '7 obszarów z poziomami (v1.3.0: + baner zgód)');
    assertTrue(doc.getElementById('prv-trackers').textContent.includes('mc.yandex.ru'), 'tabela usług zewnętrznych');
    assertTrue(doc.getElementById('prv-db').textContent.includes('ważna do'), 'data ważności bazy w UI');
    assertTrue(doc.getElementById('prv-bc-card').textContent.includes('Zasoby przed zgodą') && doc.getElementById('prv-bc').textContent.trim().length > 0, 'karta „Zasoby przed zgodą” (F-RES-06) ze statusem');
    assertTrue([...doc.querySelectorAll('#prv-refs a')].every((a) => a.target === '_blank' && a.rel === 'noopener noreferrer' && a.href.startsWith('https://eur-lex.europa.eu/')), 'odwołania: tylko EUR-Lex, nowa karta, noreferrer');
    doc.getElementById('btn-prv-policy').click();
    assertTrue(await waitFor(() => P.privacyFor().policy), '„Sprawdź treść polityki” → analiza');
    const pf = browser.fetchLog.slice(f0);
    assertTrue(pf.length === 1 && pf[0].url === 'https://sklep.test/polityka-prywatnosci' && pf[0].from !== 'panel', 'jedno żądanie, ta sama domena, z content scriptu', JSON.stringify(pf.map((x) => [x.from, x.url])));
    assertTrue(doc.getElementById('prv-policy').textContent.includes('skarga'), 'sekcje polityki w UI');
    doc.querySelector('[data-export-bar="privacy"] [data-format="md"]').click();
    assertTrue(await waitFor(() => blobs.length === 1), 'eksport Markdown');
    const md = await readBlob(blobs[0]);
    assertTrue(md.includes('To nie jest porada prawna') && md.includes('Ryzyko') && md.includes('Fakt techniczny') && md.includes('do weryfikacji prawnej'), 'raport Markdown: zastrzeżenie, poziomy, status prawny');
    assertTrue(!md.includes('jan@example.com') && !FORBIDDEN.test(md), 'raport: bez wartości danych osobowych i bez języka orzekającego');
    assertTrue(md.includes('## Zasoby przed zgodą'), 'raport Markdown: sekcja „Zasoby przed zgodą”');
    doc.querySelector('[data-export-bar="privacy"] [data-format="json"]').click();
    assertTrue(await waitFor(() => blobs.length === 2), 'eksport JSON');
    const j = JSON.parse(await readBlob(blobs[1]));
    assertTrue(j.format === 'ion-seo-privacy' && j.disclaimer.includes('porada prawna') && j.rules.legalReview === 'pending' && j.trackerDb.validUntil, 'JSON: zastrzeżenie, status reguł, ważność bazy');
    assertTrue(j.beforeConsent && typeof j.beforeConsent.status === 'string' && Array.isArray(j.beforeConsent.services), 'JSON: beforeConsent (status, usługi)');
    assertTrue(!/mc\.yandex|prvCmp|Polityka: /.test(JSON.stringify(browser.local.data) + JSON.stringify(browser.session.data)), 'wynik tylko w pamięci panelu (nic w storage.local ani storage.session)');
  }

  suite('v1.2.0 — panel: polityka w innej domenie nie jest pobierana; moduł wyłączalny');
  {
    const url = 'https://sklep.test/';
    const html = fixture('cookiebot').replace('href="/polityka-prywatnosci"', 'href="https://prawo.inna.test/polityka"');
    const browser = createFakeBrowser({ pages: { [url]: html }, granted: ['https://sklep.test/*', 'https://prawo.inna.test/*'] });
    await browser.openTab(url);
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('privacy');
    assertTrue(await waitFor(() => P.privacyFor()), 'odczyt');
    const f0 = browser.fetchLog.length;
    assertTrue(doc.getElementById('btn-prv-policy').disabled && doc.getElementById('prv-policy-status').textContent.includes('innej domenie'), 'polityka w innej domenie: przycisk nieaktywny + komunikat');
    await P.privacyPolicy();
    assertEqual(browser.fetchLog.length, f0, 'nawet wywołanie wprost nie pobiera z innej domeny');
    const M = P.IonSEO ? P.IonSEO.Modules : doc.defaultView.IonSEO.Modules;
    assertTrue(M.byId('privacy') && !M.byId('privacy').locked && !M.viewOn({ modules: { privacy: false } }, 'privacy') && (M.byId('privacy').permissions || []).length === 0, 'moduł Prywatność wyłączalny w Ustawieniach → Moduły, bez uprawnień');
  }
};
