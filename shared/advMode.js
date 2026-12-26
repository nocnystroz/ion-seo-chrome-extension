/*
 * Ion SEO — „Włącz pełne możliwości” (v1.8.0, D-273): wspólna logika włączania trybu zaawansowanego dla
 * Ustawień (options/options.js — przełącznik i przycisk) i karty pierwszego uruchomienia w panelu (popup/modules/fullMode.js).
 *
 *  - jedno okno zgody Chrome: opcjonalne `webRequest` + (w panelu) dostęp do domeny bieżącej karty (http/https, z wariantem www);
 *    `chrome.permissions.request` pada SYNCHRONICZNIE w obsłudze kliknięcia (pierwsze wywołanie, bez await przed nim);
 *  - po zgodzie: `adv: true` w ustawieniach i domena na liście zgód (jak „Zezwól” w panelu);
 *  - bez nowych WYMAGANYCH uprawnień: oba wpisy są w optional_permissions / optional_host_permissions od v0.6.0;
 *  - uczciwie o ponownym uruchomieniu (D-93): Chrome dostarcza zdarzenia webRequest przyznanego w trakcie działania dopiero
 *    po przeładowaniu wtyczki — SW zapisuje wtedy `ionseo_adv_restart` w storage.session, a UI pokazuje przycisk
 *    „Uruchom ponownie wtyczkę” (chrome.runtime.reload() tylko na kliknięcie; zamyka panel i Ustawienia).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  const RESTART_KEY = 'ionseo_adv_restart';

  function contains(perms) {
    return new Promise((resolve) => {
      try {
        chrome.permissions.contains(perms, (r) => {
          void chrome.runtime.lastError;
          resolve(!!r);
        });
      } catch {
        resolve(false);
      }
    });
  }

  // Stan z chrome.permissions (prawda) + ustawienia `adv` + flaga restartu z SW.
  async function status() {
    const perm = await contains({ permissions: ['webRequest'] });
    const s = await IonSEO.Storage.getSettings();
    const on = perm && s.adv === true;
    const restart = on && (await IonSEO.Storage.get(RESTART_KEY, false, 'session')) === true;
    return { perm, adv: s.adv === true, on, restart };
  }

  // Flaga restartu pojawia się asynchronicznie (SW: permissions.onAdded) — chwilę na nią czekamy, żeby nie powiedzieć „działa”, kiedy nie działa.
  async function settle(ms = 1500) {
    const step = 150;
    let st = await status();
    for (let waited = 0; st.on && !st.restart && waited < ms; waited += step) {
      await new Promise((r) => setTimeout(r, step));
      st = await status();
    }
    return st;
  }

  /*
   * enable({ origins }) → Promise<{ granted, restart, on, perm, origins }>
   * WOŁAĆ JAKO PIERWSZE w obsłudze kliknięcia. origins — wzorce z Permissions.originsForHostname (pary https/http).
   */
  function enable(opts) {
    const origins = ((opts && opts.origins) || []).filter((o) => /^https?:\/\/[^*/]+\/\*$/.test(o));
    const req = origins.length ? { permissions: ['webRequest'], origins } : { permissions: ['webRequest'] };
    return new Promise((resolve) => {
      try {
        chrome.permissions.request(req, (granted) => {
          void chrome.runtime.lastError;
          resolve(!!granted);
        });
      } catch {
        resolve(false);
      }
    }).then(async (granted) => {
      if (!granted) return Object.assign(await status(), { granted: false, origins: [] });
      await IonSEO.Storage.updateSettings({ adv: true });
      for (const o of origins) {
        if (!o.startsWith('https://')) continue;
        await IonSEO.Storage.addDomain(IonSEO.Permissions.hostnameFromOrigin(o), o);
      }
      return Object.assign(await settle(opts && opts.settleMs), { granted: true, origins });
    });
  }

  // Wyłączenie: najpierw adv:false (SW zdejmuje listenery i kasuje hopy), potem permissions.remove (D-78).
  async function disable() {
    await IonSEO.Storage.updateSettings({ adv: false });
    await new Promise((resolve) => {
      try {
        chrome.permissions.remove({ permissions: ['webRequest'] }, () => {
          void chrome.runtime.lastError;
          resolve();
        });
      } catch {
        resolve();
      }
    });
    return status();
  }

  const restartExtension = () => chrome.runtime.reload();

  IonSEO.AdvMode = { RESTART_KEY, status, settle, enable, disable, restartExtension };
})(typeof window !== 'undefined' ? window : self);
