/*
 * Ion SEO — „Przeładuj z nagrywaniem” (01 §6.5 etap 3, F-NET-01, F-SSR-05).
 *
 * REC_START {tabId, noHooks}: sprawdza STAŁĄ zgodę na domenę karty
 * (Permissions.contains — nigdy bez niej) → scripting.registerContentScripts:
 *   ion-seo-rec-iso  (ISOLATED, document_start): messaging + mutationLog + recBoot
 *   ion-seo-rec-main (MAIN, document_start): netHook + domHook  (pomijany przy
 *                    „bez hooków sieci”)
 * z persistAcrossSessions:false i matches = origin karty → stan „armed” w
 * storage.session → tabs.reload. Spike S7 (D-53): w Chromium skrypty
 * startują przed pierwszym skryptem strony; ISOLATED przed MAIN.
 *
 * Rejestracja dotyczy KAŻDEJ karty tej domeny, więc trzymamy ją możliwie
 * krótko: content script nagrywanej karty pyta REC_HELLO, my odpowiadamy
 * {record:true} tylko dla tej karty (inne karty się wyłączają) i od razu
 * wyrejestrowujemy skrypty. Zabezpieczenia: TTL 60 s (setTimeout, a po
 * uśpieniu SW — sprzątanie przy starcie), REC_STOP z panelu.
 * Stan i nagranie wyłącznie w storage.session (ionseo_rec_<tabId>).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const PREFIX = 'ion-seo-rec-';
  const IDS = [PREFIX + 'iso', PREFIX + 'main'];
  const ARM_TTL_MS = 60000;
  const ISO_FILES = ['shared/messaging.js', 'content/mutationLog.js', 'content/recBoot.js'];
  const MAIN_FILES = ['content/main/netHook.js', 'content/main/domHook.js'];

  const key = (tabId) => IonSEO.recSessionKey(tabId);
  const getRec = (tabId) => IonSEO.Storage.get(key(tabId), null, 'session');
  const setRec = (tabId, v) => IonSEO.Storage.set(key(tabId), v, 'session');

  async function registeredIds() {
    try {
      return (await chrome.scripting.getRegisteredContentScripts()).map((s) => s.id).filter((id) => id.startsWith(PREFIX));
    } catch {
      return [];
    }
  }

  async function unregister() {
    const ids = await registeredIds();
    if (ids.length) {
      try {
        await chrome.scripting.unregisterContentScripts({ ids });
      } catch {
        /* już usunięte */
      }
    }
    return (await registeredIds()).length === 0;
  }

  async function start({ tabId, noHooks } = {}) {
    // v1.0.1 (UX-2b): wyłączony moduł „Mapa AJAX” — nic nie rejestrujemy.
    if (IonSEO.Modules && IonSEO.Storage && !IonSEO.Modules.isOn(await IonSEO.Storage.getSettings(), 'ajax')) return { ok: false, error: 'module-off' };
    let tab;
    try {
      tab = await chrome.tabs.get(tabId);
    } catch {
      return { ok: false, error: 'no-tab' };
    }
    const origin = IonSEO.Permissions.originFromUrl(tab.url || '');
    if (!origin) return { ok: false, error: 'unsupported' };
    if (!(await IonSEO.Permissions.contains([origin]))) return { ok: false, error: 'needs-permission', origin };
    const u = new URL(tab.url);
    const matches = [`${u.protocol}//${u.host}/*`];
    await unregister(); // poprzednia, niedokończona rejestracja
    const scripts = [{ id: IDS[0], world: 'ISOLATED', runAt: 'document_start', matches, js: ISO_FILES, allFrames: false, persistAcrossSessions: false }];
    if (!noHooks) scripts.push({ id: IDS[1], world: 'MAIN', runAt: 'document_start', matches, js: MAIN_FILES, allFrames: false, persistAcrossSessions: false });
    try {
      await chrome.scripting.registerContentScripts(scripts);
    } catch (err) {
      return { ok: false, error: 'register-failed', message: String((err && err.message) || err).slice(0, 200) };
    }
    const armedAt = Date.now();
    await setRec(tabId, { state: 'armed', tabId, origin: matches[0], url: tab.url, noHooks: !!noHooks, armedAt });
    setTimeout(() => expire(tabId, armedAt), ARM_TTL_MS);
    try {
      await chrome.tabs.reload(tabId);
    } catch (err) {
      await unregister();
      await setRec(tabId, { state: 'failed', tabId, error: 'reload-failed', at: Date.now() });
      return { ok: false, error: 'reload-failed' };
    }
    return { ok: true, state: 'armed', matches, hooks: !noHooks };
  }

  async function expire(tabId, armedAt) {
    const rec = await getRec(tabId);
    if (rec && rec.state === 'armed' && rec.armedAt === armedAt) {
      await unregister();
      await setRec(tabId, Object.assign({}, rec, { state: 'failed', error: 'timeout', at: Date.now() }));
    }
  }

  // Content script z document_start pyta, czy ta karta jest nagrywana.
  async function hello(sender) {
    const tabId = sender && sender.tab && sender.tab.id;
    if (typeof tabId !== 'number' || (sender.frameId || 0) !== 0) return { record: false };
    const rec = await getRec(tabId);
    if (!rec || rec.state !== 'armed' || Date.now() - rec.armedAt > ARM_TTL_MS) return { record: false };
    await setRec(tabId, Object.assign({}, rec, { state: 'recording', startedAt: Date.now() }));
    await unregister(); // dokument już ma skrypty — rejestracja niepotrzebna
    // v1.4.0: eksperyment T3 (D-144) — ustawienie czytane tutaj, bo nagranie startuje przed panelem.
    const settings = IonSEO.Storage ? await IonSEO.Storage.getSettings() : {};
    return { record: true, noHooks: rec.noHooks, t3: !rec.noHooks && settings.netT3 === true };
  }

  async function stop({ tabId } = {}) {
    const clean = await unregister();
    const rec = typeof tabId === 'number' ? await getRec(tabId) : null;
    if (rec && (rec.state === 'armed' || rec.state === 'recording')) await setRec(tabId, Object.assign({}, rec, { state: 'stopped', at: Date.now() }));
    return { ok: true, unregistered: clean };
  }

  // Start SW (także po uśpieniu): osierocone rejestracje nagrywania usuwamy.
  // Wyjątek: świeże „armed” (SW mógł zasnąć między REC_START a REC_HELLO).
  async function cleanupOrphans() {
    const ids = await registeredIds();
    if (!ids.length) return 0;
    const all = await new Promise((resolve) => chrome.storage.session.get(null, (r) => resolve(r || {})));
    const fresh = Object.entries(all).some(([k, v]) => k.startsWith('ionseo_rec_') && v && v.state === 'armed' && Date.now() - v.armedAt < ARM_TTL_MS);
    if (fresh) return 0;
    await unregister();
    return ids.length;
  }

  // Nawigacja karty na inny origin: nagranie (adresy, opcjonalnie ciała odpowiedzi)
  // nie powinno czekać w storage.session do zamknięcia karty. „armed” zostaje —
  // to przeładowanie z nagrywaniem tej samej strony. Brak tab.url = inny origin
  // (do nagrywanego mamy zgodę, więc Chrome pokazałby adres).
  async function forgetOnNavigation(tabId, url) {
    const rec = await getRec(tabId);
    if (!rec || rec.state === 'armed') return false;
    const originOf = (u) => {
      try {
        return new URL(u).origin;
      } catch {
        return null;
      }
    };
    const recOrigin = originOf(rec.url || '');
    if (recOrigin && url && recOrigin === originOf(url)) return false;
    await IonSEO.Storage.removeKeys([key(tabId)], 'session');
    return true;
  }

  IonSEO.Recorder = { PREFIX, IDS, ISO_FILES, MAIN_FILES, ARM_TTL_MS, start, stop, hello, unregister, cleanupOrphans, registeredIds, forgetOnNavigation };
})(typeof window !== 'undefined' ? window : self);
