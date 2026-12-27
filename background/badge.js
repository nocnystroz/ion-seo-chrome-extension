/*
 * Ion SEO — JEDEN właściciel plakietki ikony (v1.7.0, D-251…D-260).
 *
 * Do 1.6.4 plakietkę ustawiały trzy moduły niezależnie (background.js: „NI” /
 * „CSR”, jsOff.js: „NOJS”, advanced.js: „R<n>” / kod błędu), a o wyniku
 * decydowała kolejność wywołań. Teraz moduły tylko ZGŁASZAJĄ propozycje
 * (`offer`), a ten plik wybiera zwycięzcę wg kolejki priorytetów
 * (shared/badge.js, PRIORITY) i jako jedyny woła chrome.action.*.
 *
 * Stan (propozycje, wartości z panelu i z webRequest, to co widać) leży w
 * chrome.storage.session `ionseo_badge_<tabId>` — service worker MV3 może się
 * restartować w dowolnej chwili, a plakietka ma po nim wrócić. Wszystkie
 * zapisy idą jedną kolejką (bez wyścigów odczyt → zapis); rysowanie jest
 * odszumiane (pierwsze wywołanie od razu, kolejne w oknie DEBOUNCE_MS
 * zlewane w jedno). Czyszczenie: zamknięcie karty (forget), nawigacja
 * (onNavigation — dane z panelu i „po analizie” znikają), wyłączenie plakietki.
 *
 * Bez nowych uprawnień: status i przekierowania z webRequest pochodzą wyłącznie
 * z trybu zaawansowanego (advanced.js, domeny ze zgodą); bez niego plakietka
 * pokazuje dane z analizy w panelu. Nic nie opuszcza przeglądarki.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  const L = () => IonSEO.BadgeLib;

  const PREFIX = 'ionseo_badge_';
  const DEBOUNCE_MS = 80;
  const MAX_OFFER_TEXT = 12; // NOJS, LOOP, 404, R12 — krótkie kody
  IonSEO.badgeSessionKey = (tabId) => PREFIX + tabId;

  const noHash = (u) => String(u || '').replace(/#.*$/, '');
  const validTab = (tabId) => typeof tabId === 'number' && Number.isInteger(tabId) && tabId >= 0;

  let chain = Promise.resolve(); // jedna kolejka wszystkich zapisów i rysowań
  const slots = new Map(); // tabId → {timer, dirty, force, waiters} (tylko odszumianie, bez danych)
  const stats = { renders: 0, applied: 0 }; // diagnostyka (testy)

  const run = (fn) => {
    const p = chain.then(fn);
    chain = p.catch(() => {});
    return p;
  };

  const emptyState = () => ({ offers: {}, vals: {}, shown: '' });
  async function load(tabId) {
    const raw = await IonSEO.Storage.get(PREFIX + tabId, null, 'session');
    return raw && typeof raw === 'object' ? Object.assign(emptyState(), raw) : emptyState();
  }
  const isEmpty = (st) => !Object.keys(st.offers).length && !Object.keys(st.vals).length && !st.shown;
  async function save(tabId, st) {
    if (isEmpty(st)) await IonSEO.Storage.removeKeys([PREFIX + tabId], 'session');
    else await IonSEO.Storage.set(PREFIX + tabId, st, 'session');
  }

  const sanitizeOffer = (e) => {
    if (!e || typeof e.text !== 'string' || !e.text) return null;
    const out = { text: e.text.slice(0, MAX_OFFER_TEXT), color: typeof e.color === 'string' ? e.color.slice(0, 9) : '', title: String(e.title || '').slice(0, 400) };
    if (e.critical) out.critical = true;
    if (e.low) out.low = true;
    if (e.url) out.url = noHash(e.url).slice(0, 2000);
    if (typeof e.until === 'number' && Number.isFinite(e.until)) out.until = e.until; // szybkie akcje: komunikat na kilka sekund
    return out;
  };

  // Zgłoszenie dla karty, której już nie ma (np. łańcuch zamknięty przez sweep po zamknięciu karty), nie może
  // odtworzyć klucza w storage.session — onRemoved już przeszło i nikt by go nie posprzątał.
  async function tabExists(tabId) {
    try {
      return !!(await chrome.tabs.get(tabId));
    } catch {
      return false;
    }
  }

  // ---------- rysowanie ----------

  async function render(tabId, force) {
    stats.renders++;
    const st = await load(tabId);
    const settings = await IonSEO.Storage.getSettings();
    if (IonSEO.setLang) IonSEO.setLang(settings.lang);
    // Szybkie akcje (background/quickActions.js): komunikat ważny do `until` — po restarcie workera nieaktualny nie wraca.
    const quick = st.offers.quick && !(st.offers.quick.until < Date.now()) ? st.offers.quick : null;
    const cands = [{ source: 'quick', entry: quick }].concat(['nojs', 'adv', 'block', 'analysis'].map((source) => ({ source, entry: source === 'analysis' && !settings.badgeAnalysis ? null : st.offers[source] || null })));
    if (settings.badgeOn) {
      // Wartości z webRequest (nawigacja) mają pierwszeństwo przed liczonymi z analizy w panelu.
      const values = Object.assign({}, (st.vals.panel && st.vals.panel.v) || {}, (st.vals.nav && st.vals.nav.v) || {});
      const m = L().compose(settings, values, IonSEO.t);
      if (m) cands.push({ source: 'metric', entry: { text: m.text, color: m.color, title: m.title } });
    }
    const win = L().pick(cands);
    const sig = win ? `${win.rank}|${win.entry.text}|${win.entry.color}|${win.entry.title}` : '';
    if (sig === st.shown && !(force && sig)) return win ? win.source : null;
    if (!sig && !st.shown) return null; // nic nie było i nic nie ma — nie ruszamy chrome.action
    const action = global.chrome && chrome.action;
    if (action) {
      const call = async (fn, arg) => {
        try {
          await action[fn](arg);
        } catch {
          /* karta zamknięta */
        }
      };
      stats.applied++;
      await call('setBadgeText', { tabId, text: win ? win.entry.text : '' });
      if (win && win.entry.color) await call('setBadgeBackgroundColor', { tabId, color: win.entry.color });
      await call('setTitle', { tabId, title: win && win.entry.title ? win.entry.title : IonSEO.t('extActionTitle') });
    }
    st.shown = sig;
    await save(tabId, st);
    return win ? win.source : null;
  }

  /*
   * Odszumianie: pierwsze wywołanie rysuje od razu, kolejne w oknie DEBOUNCE_MS
   * zlewają się w jedno rysowanie na końcu okna. Zwraca obietnicę rysowania,
   * które obejmuje zmianę wołającego.
   */
  function schedule(tabId, force) {
    let s = slots.get(tabId);
    if (!s) {
      s = { timer: null, dirty: false, force: false, waiters: [] };
      slots.set(tabId, s);
    }
    if (force) s.force = true;
    return new Promise((resolve) => {
      if (!s.timer) {
        s.timer = setTimeout(() => cooldown(tabId), DEBOUNCE_MS);
        const f = s.force;
        s.force = false;
        run(() => render(tabId, f)).then(resolve, () => resolve(null));
      } else {
        s.dirty = true;
        s.waiters.push(resolve);
      }
    });
  }

  function cooldown(tabId) {
    const s = slots.get(tabId);
    if (!s) return;
    s.timer = null;
    if (!s.dirty) {
      slots.delete(tabId);
      return;
    }
    s.dirty = false;
    const waiters = s.waiters.splice(0);
    const f = s.force;
    s.force = false;
    s.timer = setTimeout(() => cooldown(tabId), DEBOUNCE_MS);
    run(() => render(tabId, f)).then(
      (r) => waiters.forEach((w) => w(r)),
      () => waiters.forEach((w) => w(null))
    );
  }

  // ---------- API dla modułów ----------

  // Propozycja źródła: quick | nojs | adv | block | analysis; entry = {text, color, title, critical?, url?} albo null (cofnij).
  function offer(tabId, source, entry) {
    if (!validTab(tabId) || !['quick', 'nojs', 'adv', 'block', 'analysis'].includes(source)) return Promise.resolve(null);
    const clean = entry ? sanitizeOffer(entry) : null;
    return run(async () => {
      if (clean && !(await tabExists(tabId))) return;
      const st = await load(tabId);
      if (clean) st.offers[source] = clean;
      else delete st.offers[source];
      await save(tabId, st);
    })
      .catch(() => {})
      .then(() => schedule(tabId));
  }

  // Wartości do plakietki skonfigurowanej w Ustawieniach: kind 'nav' (webRequest) albo 'panel' (analiza).
  function setValues(tabId, kind, values, url) {
    if (!validTab(tabId) || !['nav', 'panel'].includes(kind)) return Promise.resolve(null);
    const clean = values ? L().normalizeValues(values) : null;
    return run(async () => {
      if (clean && Object.keys(clean).length && !(await tabExists(tabId))) return;
      const st = await load(tabId);
      if (clean && Object.keys(clean).length) st.vals[kind] = { v: clean, url: url ? noHash(url).slice(0, 2000) : '', at: Date.now() };
      else delete st.vals[kind];
      await save(tabId, st);
    })
      .catch(() => {})
      .then(() => schedule(tabId));
  }

  // Wiadomość z panelu (MSG.BADGE_VALUES): wartości po analizie, odrzucone, gdy karta jest już pod innym adresem.
  async function panelValues({ tabId, url, values }) {
    if (!validTab(tabId) || tabId < 1) return { ok: false, error: 'bad-tab' };
    const settings = await IonSEO.Storage.getSettings();
    if (!settings.badgeOn) {
      await setValues(tabId, 'panel', null);
      return { ok: false, error: 'off' };
    }
    let tab;
    try {
      tab = await chrome.tabs.get(tabId);
    } catch {
      return { ok: false, error: 'no-tab' };
    }
    if (!tab || (tab.url && url && noHash(tab.url) !== noHash(url))) return { ok: false, error: 'navigated' };
    await setValues(tabId, 'panel', values, url);
    return { ok: true };
  }

  // Wymuszone ponowne narysowanie (Chrome kasuje plakietkę karty przy zatwierdzeniu nawigacji).
  const reapply = (tabId) => (validTab(tabId) ? schedule(tabId, true) : Promise.resolve(null));

  /*
   * Nawigacja karty: dane z panelu i „po analizie” dotyczą starego dokumentu.
   * status 'loading' → znikają zawsze (reload też); zmiana adresu bez ładowania
   * (SPA, pushState) → znikają, jeśli adres się różni od adresu analizy.
   */
  function onNavigation(tabId, changeInfo) {
    if (!validTab(tabId) || !changeInfo) return Promise.resolve();
    const loading = changeInfo.status === 'loading';
    if (!loading && !changeInfo.url) return Promise.resolve();
    return run(async () => {
      const st = await load(tabId);
      let changed = false;
      const stale = (url) => loading || !url || (changeInfo.url && noHash(changeInfo.url) !== noHash(url));
      if (st.vals.panel && stale(st.vals.panel.url)) {
        delete st.vals.panel;
        changed = true;
      }
      if (st.offers.analysis && stale(st.offers.analysis.url)) {
        delete st.offers.analysis;
        changed = true;
      }
      if (changed) await save(tabId, st);
    })
      .catch(() => {})
      .then(() => schedule(tabId));
  }

  // Zamknięcie karty: stan, odszumianie i oczekujące obietnice.
  function forget(tabId) {
    const s = slots.get(tabId);
    if (s) {
      clearTimeout(s.timer);
      s.waiters.forEach((w) => w(null));
      slots.delete(tabId);
    }
    return run(() => IonSEO.Storage.removeKeys([PREFIX + tabId], 'session')).catch(() => {});
  }

  // Zmiana ustawień (włączenie / wyłączenie / zmiana wartości): przerysuj wszystkie karty ze stanem.
  async function refreshAll() {
    const all = await new Promise((resolve) => {
      try {
        chrome.storage.session.get(null, (r) => resolve(r || {}));
      } catch {
        resolve({});
      }
    });
    const ids = Object.keys(all)
      .filter((k) => k.startsWith(PREFIX))
      .map((k) => Number(k.slice(PREFIX.length)))
      .filter(validTab);
    await Promise.all(ids.map((id) => schedule(id)));
    return ids.length;
  }

  // Wyłączenie plakietki: wartości metryczne znikają, pozostali właściciele zostają.
  async function onSettingsChanged(before, after) {
    const keys = ['badgeOn', 'badgeMain', 'badgeSecond', 'badgePair', 'badgeAnalysis', 'lang'];
    if (!keys.some((k) => (before || {})[k] !== (after || {})[k])) return 0;
    if ((before || {}).badgeOn === true && (after || {}).badgeOn !== true) {
      const all = await new Promise((resolve) => chrome.storage.session.get(null, (r) => resolve(r || {})));
      for (const k of Object.keys(all).filter((x) => x.startsWith(PREFIX))) {
        const tabId = Number(k.slice(PREFIX.length));
        await run(async () => {
          const st = await load(tabId);
          delete st.vals.panel;
          delete st.vals.nav;
          await save(tabId, st);
        }).catch(() => {});
      }
    }
    return refreshAll();
  }

  // Start workera: odtwórz plakietki ze stanu (po restarcie SW).
  const init = () => refreshAll().catch(() => 0);

  IonSEO.Badge = { PREFIX, DEBOUNCE_MS, stats, offer, setValues, panelValues, reapply, onNavigation, forget, refreshAll, onSettingsChanged, init, flush: () => chain.then(() => undefined) };
})(typeof window !== 'undefined' ? window : self);
