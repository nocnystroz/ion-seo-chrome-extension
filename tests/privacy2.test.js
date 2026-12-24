/*
 * v1.3.0 — Prywatność / RODO, część 2:
 *  - shared/seo/banner.js (F-GDPR-04): kontrast WCAG, pierwsza warstwa,
 *    równorzędność przycisków, kategorie zaznaczone domyślnie, zgoda
 *    dorozumiana, „cookie wall”, sposób zmiany decyzji;
 *  - content/privacyScan.js w jsdom: pomiar banera (bez klikania), widżet /
 *    link „Ustawienia cookies”, nazwy kluczy Web Storage (bez wartości), timeOrigin;
 *  - shared/seo/consentTest.js (F-GDPR-02/03): stan „przed zgodą”, porównanie
 *    po odrzuceniu / akceptacji, Consent Mode (gcs, update), przeładowanie;
 *  - shared/seo/privacyReport.js (F-GDPR-10): obszary, zalecenia, migawki bez
 *    wartości, porównanie przed/po, przycinanie;
 *  - panel: test zgód z trybem czystym (potwierdzenie, opcjonalne `cookies`),
 *    „po odrzuceniu” bez klikania przez wtyczkę, eksporty, raport do druku,
 *    migawki z potwierdzeniem usunięcia, język bez orzekania.
 */
const fs = require('fs');
const path = require('path');
const { suite, assertEqual, assertTrue, assertDeepEqual, loadContentScripts, CONTENT_FILES } = require('./helpers');
const { createFakeBrowser, loadServiceWorker, waitFor, sleep } = require('./fakeBrowser');
const { bootPanel } = require('./popup.test.js');

const ROOT = path.join(__dirname, '..');
const PURE = ['shared/seo/thirdParty.js', 'shared/seo/cookiePatterns.js', 'shared/seo/cmp.js', 'shared/seo/trackers.js', 'shared/seo/banner.js', 'shared/seo/netRecords.js', 'shared/seo/privacy.js', 'shared/seo/consentTest.js', 'shared/seo/privacyReport.js'];
const CHROME = { runtime: { getManifest: () => ({ version: '1.3.0' }), sendMessage: () => {}, onMessage: { addListener: () => {} } } };
const FORBIDDEN = /narusza|naruszenie|niezgodn\w* z (rodo|prawem)|nielegaln|violat|illegal|non-?complian|breach/i;
const SECRET = 'GA1.2.SEKRET-777';

const BANNER = `<!doctype html><html lang="pl"><head><title>Sklep</title></head><body><main><h1>Sklep</h1></main>
<div id="cookie-banner" class="cookie-banner" role="dialog" aria-label="Zgoda na cookies" style="position:fixed;background-color:#ffffff">
  <p>Korzystając ze strony, zgadzasz się na użycie plików cookies. <a href="/polityka-cookies">Polityka cookies</a></p>
  <label><input type="checkbox" checked disabled> Niezbędne</label>
  <label><input type="checkbox" id="c-stat" checked> Statystyka</label>
  <label><input type="checkbox" id="c-mkt"> Marketing</label>
  <button id="b-acc" style="background-color:#1a73e8;color:#ffffff;font-size:18px">Akceptuj wszystkie</button>
  <a id="b-rej" href="#" style="color:#bbbbbb;font-size:12px">Odrzuć</a>
  <button id="b-x" aria-label="Zamknij">×</button>
</div>
<footer><a href="/polityka-prywatnosci">Polityka prywatności</a> · <a id="reopen" href="#">Ustawienia cookies</a></footer></body></html>`;

function rect(el, w, h, top = 600, left = 0) {
  el.getBoundingClientRect = () => ({ width: w, height: h, top, left, right: left + w, bottom: top + h, x: left, y: top });
}

function scanBanner(setup) {
  const { window: w } = loadContentScripts(BANNER, CONTENT_FILES, 'https://sklep.test/', CHROME);
  for (const f of PURE.concat(['content/privacyScan.js'])) w.eval(fs.readFileSync(path.join(ROOT, f), 'utf8'));
  rect(w.document.getElementById('cookie-banner'), 1280, 160);
  rect(w.document.getElementById('b-acc'), 220, 48);
  rect(w.document.getElementById('b-rej'), 60, 20);
  rect(w.document.getElementById('b-x'), 24, 24);
  w.localStorage.setItem('_hjSession_123', 'tajne-wartosc');
  if (setup) setup(w);
  return { w, IonSEO: w.IonSEO, scan: w.IonSEO.PrivacyScan.scan() };
}

module.exports = async function run() {
  suite('v1.3.0 — shared/seo/banner.js: kontrast WCAG i ocena przycisków (F-GDPR-04)');
  {
    const { IonSEO } = loadContentScripts('<p>x</p>', PURE);
    const B = IonSEO.Banner;
    assertEqual(B.contrast('rgb(0, 0, 0)', 'rgb(255, 255, 255)'), 21, 'czarny na białym = 21:1');
    assertEqual(B.contrast('#777777', '#ffffff'), 4.5, '#777 na białym ≈ 4,5:1');
    assertEqual(B.contrast('rgba(0, 0, 0, 0)', 'rgb(255, 255, 255)'), 1, 'przezroczysty tekst = 1:1');
    assertEqual(B.contrast('bogus', '#fff'), null, 'nieczytelny kolor → null (bez zgadywania)');
    const btn = (kind, text, w, h, extra) => Object.assign({ kind, text, w, h, fontSize: 14, color: 'rgb(255, 255, 255)', bg: 'rgb(26, 115, 232)', filled: true, border: false, visible: true }, extra || {});
    const eq = B.assess({ banner: { found: true, visible: true, buttons: [btn('accept', 'Akceptuj', 120, 40), btn('reject', 'Odrzuć', 118, 40)], toggles: [{ label: 'Marketing', checked: false, necessary: false }], policyLink: true, close: false, implied: false, coverage: 0.2, overlay: false, scrollLock: false }, reopen: { found: true, how: 'widget', text: 'Cookiebot' }, hasCmp: true });
    assertTrue(eq.items.some((x) => x.id === 'bnr-equal' && x.level === 'fact') && eq.items.some((x) => x.id === 'bnr-reject') && !eq.items.some((x) => x.level === 'risk'), 'równorzędne przyciski + odrzucenie + link + widżet → same fakty', JSON.stringify(eq.items.map((x) => x.id)));
    assertTrue(eq.items.some((x) => x.id === 'bnr-toggles-ok') && eq.items.some((x) => x.id === 'bnr-reopen'), 'kategorie niezaznaczone, sposób zmiany decyzji');
    const noRej = B.assess({ banner: { found: true, visible: true, buttons: [btn('accept', 'Akceptuj', 120, 40), btn('settings', 'Ustawienia', 120, 40)], toggles: [], policyLink: false, coverage: 1, overlay: true, scrollLock: true }, reopen: { found: false }, hasCmp: true });
    const ids = noRej.items.map((x) => `${x.id}:${x.level}`);
    assertTrue(ids.includes('bnr-no-reject:risk') && ids.includes('bnr-wall:risk') && ids.includes('bnr-no-policy:hint') && ids.includes('bnr-no-reopen:hint'), 'tylko „Akceptuj” + „Ustawienia”, nakładka na cały ekran → brak odrzucenia, „cookie wall”, brak polityki i widżetu', JSON.stringify(ids));
    const unequal = B.assess({ banner: { found: true, visible: true, buttons: [btn('accept', 'Akceptuj', 240, 50, { fontSize: 18 }), btn('reject', 'Odrzuć', 60, 20, { fontSize: 12, color: 'rgb(187, 187, 187)', bg: 'rgb(255, 255, 255)', filled: false })], toggles: [{ label: 'Statystyka', checked: true, necessary: false }, { label: 'Niezbędne', checked: true, necessary: true }], implied: true, policyLink: true }, hasCmp: true });
    const u = Object.fromEntries(unequal.items.map((x) => [x.id, x]));
    assertTrue(u['bnr-size'] && u['bnr-size'].level === 'risk' && u['bnr-size'].params[1] === 10, 'rozmiar: Akceptuj 10× większy (powierzchnia) → Ryzyko', JSON.stringify(u['bnr-size'] && u['bnr-size'].params));
    assertTrue(u['bnr-contrast'] && u['bnr-contrast'].params[1] < 3 && u['bnr-style'] && u['bnr-style'].level === 'risk', 'kontrast Odrzuć < 3:1 i styl „link vs przycisk” → Ryzyko');
    assertTrue(u['bnr-prechecked'] && /Statystyka/.test(u['bnr-prechecked'].params[0]) && !/Niezbędne/.test(u['bnr-prechecked'].params[0]), 'zaznaczona domyślnie kategoria inna niż niezbędne (niezbędne pominięte)');
    assertTrue(u['bnr-implied'] && u['bnr-implied'].level === 'risk' && !u['bnr-equal'], 'zgoda dorozumiana → Ryzyko; brak „równorzędne”');
    assertTrue(unequal.measured && unequal.measured.area === 10 && unequal.measured.reject.contrast < 3, 'pomiar zwrócony do raportu (JSON)');
    const hidden = B.assess({ banner: { found: true, visible: false }, reopen: { found: false }, hasCmp: true });
    assertTrue(hidden.status === 'hidden' && hidden.items[0].id === 'bnr-hidden' && !hidden.items.some((x) => x.level === 'risk'), 'baner ukryty (decyzja zapisana) → fakt, bez ocen wyglądu');
    assertTrue(B.assess({ banner: null, hasCmp: true }).items.some((x) => x.id === 'bnr-none' && x.level === 'hint') && !B.assess({ banner: null, hasCmp: false, needConsent: 0 }).items.length, 'brak banera: wskazówka tylko gdy jest CMP lub trackery');
    assertTrue(Object.values(B.REFS).flat().every((r) => IonSEO.Privacy.REFS[r]), 'odwołania banera istnieją w Privacy.REFS (EDPB banery, zwodnicze wzorce)');
  }

  suite('v1.3.0 — content/privacyScan.js: pomiar banera bez klikania, widżet zmiany decyzji, Web Storage bez wartości');
  {
    let clicks = 0;
    const { IonSEO, scan, w } = scanBanner((win) => win.document.addEventListener('click', () => clicks++, true));
    const b = scan.banner;
    assertTrue(b.found && b.visible && !b.vendor, 'baner własny wykryty i widoczny');
    const acc = b.buttons.find((x) => x.kind === 'accept');
    const rej = b.buttons.find((x) => x.kind === 'reject');
    assertTrue(acc && acc.w === 220 && acc.fontSize === 18 && acc.filled && /rgb\(26, 115, 232\)/.test(w.getComputedStyle(w.document.getElementById('b-acc')).backgroundColor), 'Akceptuj: wymiary, czcionka, wypełnienie z getComputedStyle');
    assertTrue(rej && rej.tag === 'a' && !rej.filled && rej.w === 60, 'Odrzuć jako link bez tła');
    assertTrue(b.close && b.implied && b.policyLink, 'przycisk ×, „korzystając ze strony… zgadzasz się”, link do polityki w banerze');
    assertDeepEqual(b.toggles.map((x) => [x.checked, x.necessary]), [[true, true], [true, false], [false, false]], 'przełączniki: niezbędne (wyłączone), statystyka zaznaczona, marketing nie');
    assertTrue(scan.reopen.found && scan.reopen.how === 'link' && /Ustawienia cookies/.test(scan.reopen.text), 'link „Ustawienia cookies” w stopce = sposób zmiany decyzji');
    assertTrue(scan.storage && scan.storage.names.includes('_hjSession_123') && !JSON.stringify(scan).includes('tajne-wartosc'), 'Web Storage: tylko nazwy kluczy, bez wartości');
    assertTrue(typeof scan.interaction.timeOrigin === 'number', 'timeOrigin wczytania (wykrycie przeładowania po decyzji)');
    assertEqual(clicks, 0, 'odczyt niczego nie klika na stronie');
    const rep = IonSEO.Privacy.analyze({ scan, probe: null });
    const bn = rep.byArea.banner.map((x) => `${x.id}:${x.level}`);
    assertTrue(rep.byArea.banner.length > 0 && bn.includes('bnr-size:risk') && bn.includes('bnr-style:risk') && bn.includes('bnr-prechecked:risk') && bn.includes('bnr-implied:risk') && bn.includes('bnr-reopen:fact'), 'Privacy.analyze: obszar „banner” z oceną (rozmiar, styl, zaznaczone, dorozumiana, ponowne otwarcie)', JSON.stringify(bn));
    assertTrue(rep.rulesVersion === 2 && rep.legalReview === 'pending' && IonSEO.Privacy.AREAS.includes('banner'), 'reguły v2, nadal „do weryfikacji prawnej”');
  }

  suite('v1.3.0 — shared/seo/consentTest.js: przed zgodą, po odrzuceniu, po akceptacji (F-GDPR-02/03)');
  {
    const { IonSEO } = loadContentScripts('<p>x</p>', PURE);
    const CT = IonSEO.ConsentTest;
    const tracker = (host, first, consent = 'usually') => ({ host, operator: 'X', category: 'analytics', consent, first });
    const mk = (o) => ({
      scan: { url: 'https://sklep.test/', interaction: { supported: true, firstInput: null, now: o.now, timeOrigin: o.origin || 1000, bufferFull: false }, requests: o.requests, cmp: { cookies: o.docCookies || [] }, storage: { local: (o.keys || []).length, session: 0, names: o.keys || [] } },
      report: { trackers: { rows: o.trackers || [] }, cmp: { vendors: [{ id: 'cookiebot' }], custom: null, banner: { visible: o.banner !== false }, consentMode: { defaults: [{ ad_storage: 'denied', analytics_storage: 'denied' }], updates: o.updates || [] } }, beforeConsent: { decisionCookies: o.decision || [] } },
    });
    const cap = (step, o, extra) => {
      const x = mk(o);
      return CT.capture(Object.assign({ step, scan: x.scan, report: x.report, cookies: o.cookies || [], site: 'sklep.test', now: 1 }, extra || {}));
    };
    const before = cap('before', { now: 2000, requests: [{ url: 'https://www.google-analytics.com/g/collect?v=2&gcs=G100', start: 300 }, { url: 'https://sklep.test/app.js', start: 10 }], trackers: [tracker('www.google-analytics.com', 300)], cookies: [{ name: '_ga', domain: '.sklep.test', value: SECRET }, { name: 'PHPSESSID', domain: 'sklep.test', value: SECRET }], keys: ['koszyk'] }, { fresh: true });
    assertTrue(!JSON.stringify(before).includes(SECRET) && before.cookies.every((c) => !('value' in c)), 'stan kroku: bez wartości ciasteczek');
    assertTrue(before.requests.length === 1 && before.requests[0].host === 'www.google-analytics.com' && !JSON.stringify(before.requests).includes('collect'), 'żądania: tylko hosty zewnętrzne i czasy, bez pełnych adresów');
    assertTrue(before.gcs.length === 1 && before.gcs[0].ad === 'denied' && before.cookies.find((c) => c.name === '_ga').category === 'analytics', 'Consent Mode gcs=G100 (odmowa) i kategoria _ga');
    const a1 = CT.assessBefore(before);
    const ab = Object.fromEntries(a1.items.map((x) => [x.id, x]));
    assertTrue(a1.clean && a1.confidence === 'high' && ab['tst-before-trackers'].level === 'risk' && ab['tst-before-cookies'].level === 'risk', 'czysty stan: usługi i ciasteczka analityczne przed zgodą → Ryzyko (pewność wysoka)');
    const stored = CT.assessBefore(cap('before', { now: 2000, requests: [], trackers: [tracker('www.google-analytics.com', 300)], cookies: [{ name: '_ga', domain: '.sklep.test' }], decision: ['CookieConsent'] }));
    assertTrue(!stored.clean && stored.items.some((x) => x.id === 'tst-before-stored') && !stored.items.some((x) => x.level === 'risk'), 'decyzja już zapisana bez trybu czystego → wskazówki zamiast ryzyka');
    // Po odrzuceniu (to samo wczytanie): nowe żądanie do Meta po zapisie „przed”, GA tylko z sygnałem odmowy.
    const rej = cap('reject', { now: 9000, requests: [{ url: 'https://www.google-analytics.com/g/collect?gcs=G100', start: 300 }, { url: 'https://www.google-analytics.com/g/collect?gcs=G100', start: 5000 }, { url: 'https://connect.facebook.net/fbevents.js', start: 5200 }], trackers: [tracker('www.google-analytics.com', 300), tracker('connect.facebook.net', 5200)], cookies: [{ name: '_ga', domain: '.sklep.test' }, { name: '_fbp', domain: '.sklep.test' }], decision: ['CookieConsent'], banner: false, updates: [{ ad_storage: 'denied', analytics_storage: 'denied' }], keys: ['koszyk', '_hjid'] });
    const c1 = CT.compare(before, rej);
    const r = Object.fromEntries(c1.items.map((x) => [x.id, x]));
    assertTrue(!c1.reloaded && c1.decided && r['tst-decision'], 'to samo wczytanie; decyzja wykryta (ciasteczko CMP, update, baner zniknął)');
    assertTrue(r['tst-reject-trackers'] && r['tst-reject-trackers'].level === 'risk' && /connect\.facebook\.net/.test(r['tst-reject-trackers'].params[1]) && !/google-analytics/.test(r['tst-reject-trackers'].params[1]), 'po odrzuceniu: Meta → Ryzyko; GA z odmową nie jest w ryzyku');
    assertTrue(r['tst-reject-pings'] && r['tst-reject-pings'].level === 'hint', 'GA z gcs=G100 po odrzuceniu → wskazówka (tryb zaawansowany Consent Mode)');
    assertTrue(r['tst-reject-cookies'] && /_fbp/.test(r['tst-reject-cookies'].params[1]) && r['tst-reject-cookies-kept'] && /_ga/.test(r['tst-reject-cookies-kept'].params[0]), 'nowe ciasteczko marketingowe po odrzuceniu (_fbp) → Ryzyko; _ga sprzed decyzji nadal jest → wskazówka');
    assertTrue(r['tst-reject-cm'] && r['tst-reject-cm'].level === 'fact' && !r['tst-reject-cm-granted'] && r['tst-storage-new'], 'Consent Mode update „denied” → fakt; nowy klucz Web Storage');
    // Odrzucenie z sygnałem zgody (zła konfiguracja) i przeładowaniem strony.
    const bad = cap('reject', { now: 800, origin: 99999, requests: [{ url: 'https://www.google-analytics.com/g/collect?gcs=G111', start: 100 }], trackers: [tracker('www.google-analytics.com', 100)], cookies: [], decision: ['CookieConsent'], updates: [{ ad_storage: 'granted', analytics_storage: 'granted' }] });
    const c2 = CT.compare(before, bad);
    const ids2 = c2.items.map((x) => `${x.id}:${x.level}`);
    assertTrue(c2.reloaded && ids2.includes('tst-reloaded:fact') && ids2.includes('tst-reject-gcs:risk') && ids2.includes('tst-reject-cm-granted:risk') && ids2.includes('tst-reject-trackers:risk'), 'przeładowanie po decyzji (inne timeOrigin): całe wczytanie liczone; gcs=G111 i update „granted” po odrzuceniu → Ryzyko', JSON.stringify(ids2));
    // Akceptacja.
    const acc = cap('accept', { now: 9000, requests: [{ url: 'https://connect.facebook.net/fbevents.js', start: 5200 }], trackers: [tracker('www.google-analytics.com', 300), tracker('connect.facebook.net', 5200)], cookies: [{ name: '_ga', domain: '.sklep.test' }, { name: '_fbp', domain: '.sklep.test' }], decision: ['CookieConsent'], updates: [{ ad_storage: 'granted', analytics_storage: 'granted' }] });
    const c3 = CT.compare(before, acc);
    const ids3 = c3.items.map((x) => `${x.id}:${x.level}`);
    assertTrue(ids3.includes('tst-accept-cm:fact') && ids3.includes('tst-accept-trackers:fact') && ids3.includes('tst-accept-cookies:fact') && !ids3.some((x) => x.endsWith(':risk')), 'po akceptacji: update „granted”, nowe usługi i ciasteczka = fakty (zachowanie oczekiwane), bez ryzyk', JSON.stringify(ids3));
    const noDec = CT.compare(before, cap('reject', { now: 3000, requests: [], trackers: [], cookies: [] }));
    assertTrue(noDec.items.some((x) => x.id === 'tst-no-decision' && x.level === 'hint') && noDec.items.some((x) => x.id === 'tst-banner-still'), 'bez śladu decyzji → wskazówka „czy kliknięto w baner?”');
    const tbl = CT.table({ before, reject: rej, accept: acc });
    assertTrue(tbl.length === 9 && tbl.find((x) => x.key === 'tstRowTrackingCookies').values.join() === '1,2,2' && tbl.find((x) => x.key === 'tstRowNeed').values[1] === 2, 'tabela 9 metryk × 3 kroki (po odrzuceniu: GA z odmową + Meta)', JSON.stringify(tbl.map((x) => x.values)));
  }

  suite('v1.3.0 — shared/seo/privacyReport.js: obszary, zalecenia, migawki, porównanie (F-GDPR-10)');
  {
    const local = { data: {}, get(keys, cb) { const o = {}; for (const k of [].concat(keys)) if (k in this.data) o[k] = this.data[k]; cb(o); }, set(o, cb) { Object.assign(this.data, JSON.parse(JSON.stringify(o))); if (cb) cb(); }, remove(keys, cb) { for (const k of [].concat(keys)) delete this.data[k]; if (cb) cb(); } };
    const { IonSEO } = loadContentScripts('<p>x</p>', PURE.concat(['shared/storage.js']), 'https://sklep.test/', { storage: { local }, runtime: {} });
    const PR = IonSEO.PrivacyReport;
    const it = (id, area, level, params) => ({ id, area, level, msgKey: 'x', params: params || [] });
    const items = [it('bnr-no-reject', 'banner', 'risk', ['Akceptuj']), it('bnr-size', 'banner', 'risk', ['A', 2, 'B']), it('bnr-contrast', 'banner', 'risk', ['B', 2.1, 'A', 7]), it('trf-third', 'transfers', 'risk', ['mc.yandex.ru', 'Yandex', 'RU']), it('doc-cookies-missing', 'documents', 'hint'), it('hyg-https', 'hygiene', 'fact')];
    const sum = Object.fromEntries(PR.summary(items).map((a) => [a.area, a.status]));
    assertTrue(sum.banner === 'attention' && sum.documents === 'check' && sum.hygiene === 'ok' && sum.forms === 'na', 'stan obszaru: wymaga uwagi / do sprawdzenia / bez uwag / brak danych');
    const recs = PR.recommendations(items);
    assertTrue(recs.filter((r) => r.key === 'recEqualButtons').length === 1 && recs.find((r) => r.key === 'recEqualButtons').rules.length === 2 && recs[0].who === 'dev', 'zalecenia bez powtórzeń (rozmiar + kontrast = jedno), posortowane wg adresata');
    const rep = { url: 'https://sklep.test/kontakt?email=jan@example.com#x', items, rulesVersion: 2, rulesDate: '2026-12-21', trackers: { rows: [{ host: 'mc.yandex.ru', category: 'analytics', consent: 'usually' }] }, beforeConsent: { status: 'fresh', needConsent: [{ host: 'mc.yandex.ru' }] } };
    const s1 = PR.build({ url: rep.url, report: rep, test: { before: { at: 1, fresh: true, cookies: [{ name: '_ga', category: 'analytics' }], trackers: [{ host: 'mc.yandex.ru', consent: 'usually' }] } }, now: 1000, version: '1.3.0' });
    assertTrue(s1.url === 'https://sklep.test/kontakt' && s1.site === 'sklep.test' && !JSON.stringify(s1).includes('jan@example.com'), 'migawka: adres bez zapytania i fragmentu (bez danych osobowych)');
    assertTrue(s1.counts.risk === 4 && s1.test.before.trackingCookies === 1 && s1.beforeConsent.hosts[0] === 'mc.yandex.ru', 'migawka: liczniki, skrót testu zgód, usługi przed zgodą');
    const rep2 = Object.assign({}, rep, { items: [it('bnr-reject', 'banner', 'fact', ['Odrzuć']), it('trf-third', 'transfers', 'risk', ['mc.yandex.ru', 'Yandex', 'RU']), it('frm-http', 'forms', 'risk', [1])], trackers: { rows: [{ host: 'www.googletagmanager.com', category: 'tags', consent: 'depends' }] }, beforeConsent: { status: 'fresh', needConsent: [] } });
    const s2 = PR.build({ url: rep.url, report: rep2, now: 2000 });
    const d = PR.compare(s1, s2);
    assertTrue(d.riskGone.map((x) => x.id).sort().join() === 'bnr-contrast,bnr-no-reject,bnr-size' && d.riskNew.map((x) => x.id).join() === 'frm-http', 'porównanie: ryzyka ustąpiły / nowe (trf-third bez zmian)', JSON.stringify([d.riskGone.map((x) => x.id), d.riskNew.map((x) => x.id)]));
    assertTrue(d.trackersGone.includes('mc.yandex.ru') && d.trackersNew.includes('www.googletagmanager.com') && d.beforeGone.includes('mc.yandex.ru') && d.sameRules, 'porównanie: usługi i „przed zgodą”');
    assertTrue(d.areas.find((a) => a.area === 'banner').after.status === 'ok', 'obszar „banner”: po poprawkach bez uwag');
    for (let i = 0; i < 35; i++) await PR.add(PR.build({ url: rep.url, report: rep, now: 10000 + i }));
    const all = await PR.list();
    assertTrue(all.length === PR.MAX && all[0].at === 10034 && all.every((s) => s.at >= 10005), `przycinanie: najwyżej ${PR.MAX} migawek, najstarsze usunięte`);
    assertEqual((await PR.forSite('sklep.test')).length, PR.MAX, 'migawki serwisu');
    await PR.remove(all[0].id);
    assertEqual((await PR.list()).length, PR.MAX - 1, 'usunięcie jednej migawki');
    await PR.clear();
    assertEqual((await PR.list()).length, 0, 'usunięcie wszystkich');
  }

  suite('v1.3.0 — napisy: język bez orzekania, PL/EN');
  {
    const sb = { self: {} };
    new Function('self', fs.readFileSync(path.join(ROOT, 'shared/strings.js'), 'utf8'))(sb.self);
    for (const lang of ['pl', 'en']) {
      const S = sb.self.IonSEO.STR[lang];
      const bad = Object.entries(S).filter(([k, v]) => /^(prv|tst|bnr|rec)/.test(k) && FORBIDDEN.test(v)).map(([k]) => k);
      assertDeepEqual(bad, [], `${lang}: wpisy baneru, testu, raportu i zaleceń bez „narusza / niezgodne z RODO / violates”`);
    }
    assertTrue(/zwykle/.test(sb.self.IonSEO.STR.pl.bnrNoReject) && /usually/.test(sb.self.IonSEO.STR.en.bnrNoReject), '„zwykle oceniają” zamiast orzekania');
    assertTrue(/nie porada prawna/.test(sb.self.IonSEO.STR.pl.prvRpFooter) && /not legal advice/.test(sb.self.IonSEO.STR.en.prvRpFooter), 'stopka raportu RODO: „nie porada prawna”');
  }

  suite('v1.3.0 — panel: test zgód (czysty stan → po odrzuceniu), raport do druku, migawki RODO');
  {
    const URL0 = 'https://sklep.pl/';
    const E = { resource: [] };
    const page = BANNER.replace('<title>Sklep</title>', '<title>Sklep</title><script async src="https://www.googletagmanager.com/gtag/js?id=G-1"></script>');
    const setup = (win) => {
      E.resource = [
        { name: 'https://www.googletagmanager.com/gtag/js?id=G-1', initiatorType: 'script', startTime: 50 },
        { name: 'https://www.google-analytics.com/g/collect?v=2&gcs=G100', initiatorType: 'beacon', startTime: 120 },
        { name: 'https://sklep.pl/app.js', initiatorType: 'script', startTime: 20 },
      ];
      win.PerformanceObserver = { supportedEntryTypes: ['resource', 'navigation', 'first-input'] };
      win.performance.getEntriesByType = (t) => (t === 'resource' ? E.resource : t === 'navigation' ? [{ type: 'navigate' }] : []);
      win.dataLayer = [['consent', 'default', { ad_storage: 'denied', analytics_storage: 'denied' }]];
      for (const [id, wd, h] of [['cookie-banner', 1280, 160], ['b-acc', 220, 48], ['b-rej', 60, 20]]) rect(win.document.getElementById(id), wd, h);
    };
    const COOKIES = [
      { name: '_ga', value: SECRET, domain: '.sklep.pl', hostOnly: false, path: '/', secure: false, httpOnly: false, sameSite: 'unspecified', session: false, expirationDate: Date.now() / 1000 + 86400 * 400 },
      { name: 'PHPSESSID', value: SECRET, domain: 'sklep.pl', hostOnly: true, path: '/', secure: true, httpOnly: true, sameSite: 'lax', session: true },
    ];
    const browser = createFakeBrowser({ pages: { [URL0]: { html: page, setup } }, granted: ['https://sklep.pl/*'], cookies: COOKIES, grantedApis: ['cookies'] });
    const tabId = await browser.openTab(URL0);
    const sw = loadServiceWorker(browser);
    const { doc, P, blobs, readBlob } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('privacy');
    assertTrue(await waitFor(() => P.privacyFor()), 'odczyt Prywatność');
    assertTrue(doc.querySelectorAll('#prv-areas [data-prv-area="banner"] li').length >= 3 && doc.getElementById('prv-summary').querySelectorAll('tr[data-area]').length >= 3, 'UI: obszar „Baner zgód” i tabela obszarów raportu');
    assertTrue(doc.getElementById('prv-recs').textContent.includes('ten sam rozmiar'), 'UI: zalecenia (równorzędne przyciski)');
    assertTrue(doc.getElementById('btn-tst-reject').disabled && doc.getElementById('btn-tst-accept').disabled, 'kroki 2/3 nieaktywne bez stanu „przed zgodą”');
    await waitFor(() => !doc.getElementById('btn-tst-clean').disabled);
    assertTrue(!doc.getElementById('btn-tst-clean').disabled, 'czysty stan dostępny (uprawnienie „cookies” przyznane)');
    const f0 = browser.fetchLog.length;
    let clicks = 0;
    browser.tabWindow(tabId).document.addEventListener('click', () => clicks++, true);
    const run = P.consentTestClean();
    assertTrue(await waitFor(() => doc.querySelector('#tst-confirm [data-confirm="yes"]')), 'czysty stan: potwierdzenie w widoku Prywatność (przed czymkolwiek)');
    assertTrue([...browser.cookieJar.values()].some((c) => c.name === '_ga'), 'przed „Tak” nic nie wyczyszczono');
    doc.querySelector('#tst-confirm [data-confirm="yes"]').click();
    const before = await run;
    assertTrue(before && before.fresh && P.consentTestFor().before === before, 'stan „przed zgodą” zapisany po trybie czystym (fresh)');
    assertTrue(![...browser.cookieJar.values()].some((c) => c.domain.includes('sklep.pl')) && JSON.stringify(browser.session.data.ionseo_clean_backup || {}).includes(SECRET), 'ciasteczka serwisu wyczyszczone; kopia z wartościami tylko w storage.session');
    const bItems = P.consentTestItems();
    assertTrue(bItems.some((x) => x.id === 'tst-before-trackers' && x.level === 'risk' && x.step === 'before'), 'przed zgodą: GA (gcs=G100) przed interakcją → Ryzyko, pewność wysoka');
    assertTrue(!doc.getElementById('btn-tst-reject').disabled && doc.getElementById('tst-table').querySelectorAll('tr').length === 10, 'po kroku 1: kroki 2/3 aktywne, tabela metryk');
    // Użytkownik klika „Odrzuć” w banerze NA STRONIE (symulacja skutków: CMP zapisuje decyzję, Meta mimo to się ładuje).
    const tw = browser.tabWindow(tabId);
    const t0 = tw.performance.now();
    tw.document.cookie = 'CookieConsent=necessary; path=/';
    tw.dataLayer.push(['consent', 'update', { ad_storage: 'denied', analytics_storage: 'denied' }]);
    E.resource.push({ name: 'https://connect.facebook.net/en_US/fbevents.js', initiatorType: 'script', startTime: t0 + 50 });
    await browser.api.cookies.set({ url: 'https://sklep.pl/', name: '_fbp', value: SECRET, domain: '.sklep.pl' });
    const after = await P.consentTestAfter('reject');
    assertTrue(after && P.consentTestFor().reject === after, 'stan „po odrzuceniu” zapisany');
    const rItems = P.consentTestItems().filter((x) => x.step === 'reject');
    const rid = rItems.map((x) => `${x.id}:${x.level}`);
    assertTrue(rid.includes('tst-decision:fact') && rid.includes('tst-reject-trackers:risk') && rid.includes('tst-reject-cookies:risk') && rid.includes('tst-reject-cm:fact'), 'po odrzuceniu: decyzja zapisana, Meta i _fbp → Ryzyko, Consent Mode „denied” → fakt', JSON.stringify(rid));
    assertEqual(clicks, 0, 'wtyczka nie kliknęła niczego na stronie');
    assertTrue(browser.fetchLog.slice(f0).every((x) => /sklep\.pl/.test(x.url)), 'test zgód bez żądań do domen zewnętrznych');
    assertTrue(doc.getElementById('tst-items').textContent.includes('Po odrzuceniu') && doc.getElementById('prv-summary').querySelector('tr[data-area="test"]'), 'UI: wpisy kroku „Po odrzuceniu” i obszar „Test zgód” w raporcie');
    // Eksporty: Markdown + JSON z testem, bez wartości ciasteczek.
    doc.querySelector('[data-export-bar="privacy"] [data-format="md"]').click();
    assertTrue(await waitFor(() => blobs.length === 1), 'eksport Markdown');
    const md = await readBlob(blobs[0]);
    assertTrue(md.includes('## Test zgód') && md.includes('## Raport RODO: obszary i zalecenia') && md.includes('## Zalecenia') && md.includes('## Baner zgód'), 'Markdown: obszary, zalecenia, baner, tabela testu');
    assertTrue(!md.includes(SECRET) && !FORBIDDEN.test(md) && md.includes('To nie jest porada prawna'), 'Markdown: bez wartości ciasteczek, bez orzekania, z zastrzeżeniem');
    doc.querySelector('[data-export-bar="privacy"] [data-format="json"]').click();
    assertTrue(await waitFor(() => blobs.length === 2), 'eksport JSON');
    const j = JSON.parse(await readBlob(blobs[1]));
    assertTrue(j.consentTest && j.consentTest.before && j.consentTest.reject && j.consentTest.reject.cookies.some((c) => c.name === '_fbp') && !JSON.stringify(j).includes(SECRET), 'JSON: test zgód (nazwy ciasteczek, bez wartości)');
    assertTrue(j.banner && j.banner.measured && j.summary.some((a) => a.area === 'banner') && j.recommendations.length > 0, 'JSON: pomiar banera, obszary, zalecenia');
    // Raport do druku / PDF (karta rozszerzenia, dane w storage.session).
    const nTabs = browser.stats.created.length;
    await P.privacyReportOpen();
    const rd = browser.session.data.ionseo_report;
    assertTrue(rd && /porada prawna/.test(rd.notice) && rd.score === undefined && rd.sections.some((s) => s.title === 'Test zgód: przed zgodą → po odrzuceniu / po akceptacji') && browser.stats.created.length === nTabs + 1, 'raport RODO: zastrzeżenie, sekcje, nowa karta report.html', JSON.stringify(browser.stats.created.slice(-1)));
    assertTrue(!JSON.stringify(rd).includes(SECRET), 'raport bez wartości ciasteczek');
    const html = doc.defaultView.IonSEO.ReportHtml.standalone(rd, doc);
    assertTrue(html.includes('class="notice"') && !/<script/i.test(html) && html.includes('Baner zgód'), 'plik .html: zastrzeżenie, bez skryptów');
    // Migawki RODO.
    await P.privacySnapSave();
    const stored = browser.local.data.ionseo_privacy_snapshots;
    assertTrue(Array.isArray(stored) && stored.length === 1 && !JSON.stringify(stored).includes(SECRET) && stored[0].url === 'https://sklep.pl/', 'migawka w storage.local: skrót bez wartości ciasteczek');
    assertTrue(doc.querySelectorAll('#prv-snap-list [data-prv-snap-compare]').length === 1, 'lista migawek serwisu');
    doc.querySelector('#prv-snap-list [data-prv-snap-compare]').click();
    assertTrue(await waitFor(() => P.state.prvSnapDiff && doc.getElementById('prv-snap-diff').textContent.includes('Porównanie')), 'porównanie z migawką');
    const del = P.privacySnapDelete(stored[0].id);
    assertTrue(await waitFor(() => doc.querySelector('#prv-snap-confirm [data-confirm="no"]')), 'usunięcie migawki: potwierdzenie');
    doc.querySelector('#prv-snap-confirm [data-confirm="no"]').click();
    await del;
    assertEqual(browser.local.data.ionseo_privacy_snapshots.length, 1, '„Anuluj” = migawka zostaje');
    const del2 = P.privacySnapDelete(stored[0].id);
    await waitFor(() => doc.querySelector('#prv-snap-confirm [data-confirm="yes"]'));
    doc.querySelector('#prv-snap-confirm [data-confirm="yes"]').click();
    await del2;
    assertEqual(browser.local.data.ionseo_privacy_snapshots.length, 0, 'po „Tak” migawka usunięta');
    P.consentTestReset();
    assertTrue(!P.consentTestFor() && doc.getElementById('btn-tst-reject').disabled, 'wyczyszczenie wyników testu');
    sw.cleanup();
  }

  suite('v1.3.0 — panel: bez uprawnienia „cookies” czysty stan niedostępny (wskazówka incognito), bieżący stan działa');
  {
    const URL0 = 'https://sklep.pl/';
    const browser = createFakeBrowser({ pages: { [URL0]: BANNER }, granted: ['https://sklep.pl/*'] });
    await browser.openTab(URL0);
    const { doc, P } = await bootPanel(browser);
    assertTrue(await waitFor(() => P.state.analysis), 'analiza');
    P.switchView('privacy');
    assertTrue(await waitFor(() => P.privacyFor()), 'odczyt');
    await sleep(30);
    assertTrue(doc.getElementById('btn-tst-clean').disabled && !doc.getElementById('tst-need-cookies').classList.contains('ion-hidden') && /incognito/.test(doc.getElementById('tst-need-cookies').textContent), 'bez „cookies”: czysty stan wyłączony + wskazówka o oknie incognito');
    assertEqual(await P.consentTestClean(), null, 'wywołanie wprost nic nie czyści');
    assertTrue(browser.stats.apiRequests === undefined || !browser.stats.apiRequests.length, 'brak prośby o uprawnienie poza gestem');
    const b = await P.consentTestBefore();
    assertTrue(b && b.cookieSource === 'document' && !b.fresh, 'bieżący stan: nazwy z document.cookie (bez HttpOnly), bez trybu czystego');
    const M = doc.defaultView.IonSEO.Modules;
    assertTrue((M.byId('privacy').permissions || []).length === 0, 'moduł Prywatność nadal bez własnych uprawnień');
  }
};
