/*
 * Ion SEO — szybkie akcje w menu PPM ikony wtyczki: rejestracja pozycji (kontekst `action`) i wykonanie
 * w service workerze. Definicje, walidacja ustawień i układ menu: shared/quickActions.js.
 *
 * Gest i uprawnienia: kliknięcie w pozycję menu to gest użytkownika (grant activeTab dla karty).
 * Opcjonalne uprawnienie akcji (cookies / browsingData / declarativeNetRequestWithHostAccess) jest
 * prosione SYNCHRONICZNIE w obsłudze kliknięcia, przed pierwszym await — gdy już jest, Chrome odpowiada
 * od razu bez okna. Jeśli Chrome odrzuci prośbę z service workera (brak gestu), użytkownik trafia do
 * Ustawień z komunikatem i przyciskiem „Nadaj uprawnienie” (storage.session `ionseo_qa_notice`).
 *
 * Bezpieczeństwo: zakres zawsze = bieżąca karta (origin albo serwis — domena rejestrowa); strony inne
 * niż http(s) są pomijane. Akcje usuwające dane wymagają (domyślnie, settings.quickConfirm) DRUGIEGO
 * kliknięcia tej samej pozycji w ciągu 5 s na tej samej karcie i originie — bez okien confirm/alert
 * (service worker ich nie ma). Ciasteczka: przed usunięciem kopia do cofnięcia w storage.session
 * `ionseo_cookie_undo` — ten sam format co zakładka Ciasteczka (popup/modules/siteData.js), więc
 * „Cofnij” w panelu przywraca je 1:1; bez zapisanej kopii nic nie jest usuwane. Wartości ciasteczek
 * nigdy nie trafiają do logów ani storage.local.
 *
 * Informacja zwrotna: krótka plakietka na ikonie karty (źródło `quick` u jedynego właściciela plakietki,
 * background/badge.js, na kilka sekund): „?” — kliknij ponownie, „OK” — zrobione, „–” — anulowano /
 * niedostępne, „!” — błąd; szczegóły w podpowiedzi ikony (title).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  const Q = () => IonSEO.QuickActions;
  const t = (k, ...a) => (IonSEO.t ? IonSEO.t(k, ...a) : k);

  const UNDO_KEY = 'ionseo_cookie_undo'; // = P.UNDO_KEY (popup/modules/siteData.js)
  const NOTICE_KEY = 'ionseo_qa_notice';
  const ARM_KEY = 'ionseo_qa_arm';
  const SHOW_KEY = 'ionseo_qa_show'; // storage.session: {tabId: id akcji „Pokaż na stronie”, która jest włączona}
  const FEEDBACK_MS = 8000;
  const FEEDBACK = {
    ok: { text: 'OK', color: '#067647' },
    confirm: { text: '?', color: '#b54708' },
    info: { text: '–', color: '#475467' },
    err: { text: '!', color: '#b42318' },
  };
  const STORAGE_TYPES = { localStorage: true, indexedDB: true, cacheStorage: true, serviceWorkers: true };
  const timers = new Map();
  const stats = { runs: [] }; // diagnostyka (testy): {id, status}

  const lastErr = () => {
    const e = global.chrome && chrome.runtime && chrome.runtime.lastError;
    return e ? String(e.message || e) : '';
  };

  // ---------- menu ----------

  // Woła ContextMenu.registerMenus po removeAll(): pozycje w menu ikony (bez documentUrlPatterns — kontekst action).
  function register(api, settings) {
    const items = Q() ? Q().menuItems(settings) : [];
    for (const item of items) {
      const props = { id: item.id, title: t(item.titleKey), contexts: item.contexts };
      if (item.parentId) props.parentId = item.parentId;
      if (item.type) props.type = item.type;
      api.create(props, () => void lastErr());
    }
    return items.length;
  }

  const owns = (menuItemId) => !!(Q() && (Q().actionOf(menuItemId) || menuItemId === Q().MORE_ID || menuItemId === Q().SHOW_ID));

  // ---------- stan pozycji menu (ptaszki, „kliknij ponownie”) ----------

  // Menu jest jedno dla wszystkich kart i Chrome nie zgłasza jego otwarcia, więc ptaszki
  // ustawiamy z góry pod aktywną kartę: po zmianie karty / okna / ustawień i po kliknięciu.
  let syncChain = Promise.resolve();

  async function applyState() {
    const api = global.chrome && chrome.contextMenus;
    if (!api || !api.update || !Q()) return;
    const settings = await IonSEO.Storage.getSettings();
    const ids = Q().enabled(settings).filter((id) => Q().isToggle(Q().byId(id)) || Q().byId(id).destructive);
    if (!ids.length) return;
    if (IonSEO.setLang) IonSEO.setLang(settings.lang);
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const jsOff = await IonSEO.Storage.get(IonSEO.JSOFF_KEYS.state, {}, 'session');
    const shown = await IonSEO.Storage.get(SHOW_KEY, {}, 'session');
    const arm = await IonSEO.Storage.get(ARM_KEY, null, 'session');
    const armed = arm && tab && arm.tabId === tab.id && Date.now() <= arm.until && (Q().target(tab.url) || {}).origin === arm.origin ? arm.id : null;
    for (const id of ids) {
      const a = Q().byId(id);
      if (a.destructive) {
        const title = armed === id ? t('qaMenuConfirm', t(a.titleKey)) : t(a.titleKey);
        api.update(Q().PREFIX + id, { title }, () => void lastErr());
        continue;
      }
      const props = { checked: false };
      if (id === 'js-off') props.checked = !!(tab && jsOff[tab.id]);
      else if (id === 'block-site') {
        // Bez dostępu do strony Chrome ukrywa adres — wtedy blokada i tak jej nie obejmuje.
        props.checked = !!(tab && tab.url && IonSEO.BlockList.activeFor(settings.block, tab.url));
        props.enabled = IonSEO.BlockList.normalize(settings.block).mode !== 'all'; // „wszędzie” zmienia się w Ustawieniach
      } else props.checked = !!(tab && shown[tab.id] === id);
      api.update(Q().PREFIX + id, props, () => void lastErr());
    }
  }

  function sync() {
    syncChain = syncChain.then(applyState).catch((err) => console.debug('Ion SEO: menu:', err && err.message));
    return syncChain;
  }

  async function setShown(tabId, id) {
    const map = await IonSEO.Storage.get(SHOW_KEY, {}, 'session');
    if ((map[tabId] || null) === id) return;
    if (id) map[tabId] = id;
    else delete map[tabId];
    await IonSEO.Storage.set(SHOW_KEY, map, 'session');
  }

  // Nawigacja, zamknięcie karty, ✕ / Esc na stronie — „Pokaż na stronie” już nie działa.
  async function forgetShown(tabId) {
    await setShown(tabId, null);
    await sync();
  }

  // ---------- informacja zwrotna (plakietka) ----------

  function feedback(tabId, kind, title, ms = FEEDBACK_MS) {
    if (!IonSEO.Badge || typeof tabId !== 'number') return Promise.resolve(null);
    const f = FEEDBACK[kind] || FEEDBACK.info;
    clearTimeout(timers.get(tabId));
    const p = IonSEO.Badge.offer(tabId, 'quick', { text: f.text, color: f.color, title: `Ion SEO: ${title}`, until: Date.now() + ms });
    timers.set(
      tabId,
      setTimeout(() => {
        timers.delete(tabId);
        IonSEO.Badge.offer(tabId, 'quick', null);
      }, ms)
    );
    return p;
  }

  // ---------- uprawnienia (w geście) ----------

  function permRequest(a, tg) {
    const req = { permissions: [a.perm] };
    if (a.hostAccess) req.origins = tg ? IonSEO.Permissions.originsForHostname(tg.host, { includeWww: true }) : [];
    if (a.id === 'block-site' && tg) req.origins = IonSEO.BlockList.origins('list', [tg.host]);
    return req;
  }

  // SYNCHRONICZNIE w obsłudze kliknięcia: chrome.permissions.request przed jakimkolwiek await.
  function requestNow(a, tg) {
    if (!a.perm) return Promise.resolve({ ok: true });
    const req = permRequest(a, tg);
    if (a.hostAccess && !req.origins.length) return Promise.resolve({ ok: false, error: 'page' });
    return new Promise((resolve) => {
      try {
        chrome.permissions.request(req, (granted) => {
          const err = lastErr();
          resolve(err ? { ok: false, error: 'gesture', message: err.slice(0, 200), req } : { ok: !!granted, error: granted ? null : 'denied', req });
        });
      } catch (e) {
        resolve({ ok: false, error: 'gesture', message: String((e && e.message) || e).slice(0, 200), req });
      }
    });
  }

  const contains = (req) =>
    new Promise((resolve) => {
      try {
        chrome.permissions.contains(req, (ok) => resolve((void lastErr(), !!ok)));
      } catch {
        resolve(false);
      }
    });

  // Chrome odrzucił prośbę z service workera — Ustawienia z komunikatem i przyciskiem nadania uprawnienia.
  async function sendToSettings(a, tg, tabId) {
    await IonSEO.Storage.set(NOTICE_KEY, { action: a.id, perm: a.perm, host: a.hostAccess && tg ? tg.host : '', at: Date.now() }, 'session');
    await feedback(tabId, 'err', t('qaNeedSettings', t(a.titleKey), a.perm));
    try {
      await chrome.runtime.openOptionsPage();
    } catch {
      /* brak strony ustawień */
    }
  }

  // ---------- potwierdzenie drugim kliknięciem ----------

  async function confirmed(a, tabId, tg, scope) {
    const now = Date.now();
    const arm = await IonSEO.Storage.get(ARM_KEY, null, 'session');
    if (arm && arm.id === a.id && arm.tabId === tabId && arm.origin === tg.origin && now <= arm.until) {
      await IonSEO.Storage.removeKeys([ARM_KEY], 'session');
      return true;
    }
    await IonSEO.Storage.set(ARM_KEY, { id: a.id, tabId, origin: tg.origin, until: now + Q().CONFIRM_MS }, 'session');
    setTimeout(sync, Q().CONFIRM_MS + 50); // po czasie na potwierdzenie pozycja wraca do zwykłej nazwy
    await feedback(tabId, 'confirm', t('qaConfirmAgain', t(a.titleKey), scope, Math.round(Q().CONFIRM_MS / 1000)), Q().CONFIRM_MS);
    return false;
  }

  // ---------- akcje ----------

  const siteOf = (host) => (IonSEO.ThirdParty ? IonSEO.ThirdParty.site(host) : String(host || '').replace(/^www\./, ''));
  const keyOf = (c) => `${c.domain}|${c.path}|${c.name}|${c.partitionKey ? JSON.stringify(c.partitionKey) : ''}|${c.storeId || ''}`;

  // Ciasteczka serwisu karty — ten sam zakres co P.cookiesRead w panelu (domena rejestrowa + partycja CHIPS tej strony).
  async function readCookies(tg) {
    const site = siteOf(tg.host);
    const out = new Map();
    const add = (list) => {
      for (const c of list || []) out.set(keyOf(c), c);
    };
    for (const filter of [{ domain: site }, { url: tg.url }, { partitionKey: { topLevelSite: `${new URL(tg.url).protocol}//${site}` } }]) {
      try {
        add(await chrome.cookies.getAll(filter));
      } catch {
        /* brak dostępu / przeglądarka bez CHIPS w API */
      }
    }
    return [...out.values()].filter((c) => IonSEO.Cookies.inScope(c, tg.url) || c.partitionKey);
  }

  async function clearCookies(tabId, tg) {
    if (!chrome.cookies || !IonSEO.Cookies) return { status: 'no-api' };
    const site = siteOf(tg.host);
    const list = await readCookies(tg);
    if (!list.length) {
      await feedback(tabId, 'info', t('qaDoneCookiesNone', site));
      return { status: 'empty', removed: 0 };
    }
    const url = IonSEO.NetRecords ? IonSEO.NetRecords.redactUrl(tg.url) : tg.origin;
    // Kopia PRZED usunięciem (WK-03): bez zapisanej kopii operacja się nie zaczyna.
    const saved = await IonSEO.Storage.set(UNDO_KEY, { at: Date.now(), url, site, labelKey: 'undoLabelClear', cookies: list.map((c) => Object.assign({}, c)) }, 'session');
    if (!saved) {
      await feedback(tabId, 'err', t('qaBackupFailed'));
      return { status: 'backup-failed' };
    }
    let n = 0;
    for (const c of list) {
      try {
        const d = IonSEO.Cookies.toRemoveDetails(c);
        if (d && (await chrome.cookies.remove(d))) n++;
      } catch {
        /* pojedyncze niepowodzenie nie przerywa */
      }
    }
    await feedback(tabId, 'ok', t('qaDoneCookies', n, site));
    return { status: 'ok', removed: n };
  }

  async function browsingData(tabId, tg, types, doneKey) {
    if (!chrome.browsingData) return { status: 'no-api' };
    await chrome.browsingData.remove({ origins: [tg.origin] }, types);
    await feedback(tabId, 'ok', t(doneKey, tg.origin));
    return { status: 'ok' };
  }

  // Wstrzykiwane w kartę (świat ISOLATED, grant activeTab): Service Workery TEGO originu.
  function swUnregister() {
    const sw = typeof navigator !== 'undefined' && navigator.serviceWorker;
    if (!sw || typeof sw.getRegistrations !== 'function') return -1;
    return sw
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister().catch(() => false))))
      .then((res) => res.filter(Boolean).length, () => -1);
  }

  async function unregisterSw(tabId, tg) {
    let n;
    try {
      const res = await chrome.scripting.executeScript({ target: { tabId }, func: swUnregister });
      n = await (res && res[0] ? res[0].result : -1);
    } catch {
      await feedback(tabId, 'err', t('qaNoAccess'));
      return { status: 'no-access' };
    }
    if (typeof n !== 'number' || n < 0) {
      await feedback(tabId, 'err', t('qaFailed'));
      return { status: 'failed' };
    }
    await feedback(tabId, n ? 'ok' : 'info', t('qaDoneSw', n, tg.origin));
    return { status: 'ok', unregistered: n };
  }

  async function toggleJs(tabId, granted) {
    const st = await IonSEO.Storage.get(IonSEO.JSOFF_KEYS.state, {}, 'session');
    const isOff = !!(st && st[tabId]);
    if (!isOff && !granted) return null; // włączenie wymaga uprawnienia; wyłączenie — nigdy
    const r = await IonSEO.JsOff.set(tabId, !isOff);
    if (!r || !r.ok) {
      await feedback(tabId, 'err', t(r && r.error === 'restart' ? 'qaJsOffRestart' : 'qaFailed'));
      return { status: (r && r.error) || 'failed' };
    }
    await chrome.tabs.reload(tabId, { bypassCache: true });
    // „NOJS” pokazuje JsOff (najwyższy priorytet po komunikacie); po włączeniu JS — krótkie „OK”.
    if (isOff) await feedback(tabId, 'ok', t('qaDoneJsOn'));
    return { status: 'ok', jsOff: !isOff };
  }

  // Dodaj / usuń bieżącą stronę z listy blokady (w trybie „wszędzie” nic nie zmienia). Usunięcie nie wymaga zgody.
  async function toggleBlock(tabId, tg, settings, p) {
    const next = IonSEO.BlockList.toggleSite(settings.block, tg.host);
    if (!next.changed) {
      await feedback(tabId, 'info', t(next.block.mode === 'all' ? 'blockStateAll' : 'qaUnsupportedPage'));
      return { status: next.block.mode === 'all' ? 'all' : 'unsupported' };
    }
    if (next.added && !p.ok) return null;
    await IonSEO.Storage.updateSettings({ block: next.block });
    const st = await IonSEO.Blocker.sync();
    if (!st.ok) {
      await feedback(tabId, 'err', t(st.error === 'restart' ? 'blockErrRestart' : 'blockErrPermission'));
      return { status: st.error };
    }
    await feedback(tabId, 'ok', t(next.added ? 'qaDoneBlocked' : 'qaDoneUnblocked', next.host));
    return { status: 'ok', blocked: next.added };
  }

  async function openTool(tab, tg, url) {
    if (IonSEO.Permissions.isLocalHost(tg.host)) {
      await feedback(tab.id, 'info', t('qaLocalUrl'));
      return { status: 'local' };
    }
    const props = { url, active: true, openerTabId: tab.id };
    if (typeof tab.index === 'number') props.index = tab.index + 1;
    await chrome.tabs.create(props);
    return { status: 'ok', url };
  }

  // ---------- „Pokaż na stronie” (content/quickShow.js) ----------

  const ping = (tabId) =>
    new Promise((resolve) => {
      IonSEO.sendToTab(tabId, { type: IonSEO.MSG.PING }, (r) => resolve((void lastErr(), r)), 0);
    });

  function legendStrings(a) {
    return {
      name: t(a.titleKey), title: t('overlayLegendTitle', t(a.titleKey)), close: t('overlayOff'),
      alt: t('imgAltLabel', '§'), altMissing: t('imgAltLabelMissing'), altEmpty: t('imgAltLabelEmpty'), altWith: t('qaLegendAltText'),
      internal: t('hlInternal'), external: t('hlExternal'), noAnchor: t('hlNoAnchor'), uncrawlable: t('hlUncrawlable'), jsonld: t('qaLegendJsonLd', '§'),
    };
  }

  async function showOnPage(a, tabId) {
    const kind = a.id.replace(/^show-/, '');
    let out;
    try {
      // Content script już jest (panel / stała zgoda)? Nie wstrzykujemy drugi raz (zatrzymałoby picker).
      const alive = await ping(tabId);
      if (!(alive && alive.ok && alive.version === chrome.runtime.getManifest().version)) {
        await chrome.scripting.insertCSS({ target: { tabId }, files: ['content/contentStyles.css'] });
        await chrome.scripting.executeScript({ target: { tabId }, files: IonSEO.CONTENT_FILES });
      }
      const files = ['shared/seo/links.js', 'content/quickShow.js'];
      if (kind === 'lcp' || kind === 'cls') files.unshift('lib/web-vitals.attribution.iife.js', 'content/cwv.js');
      await chrome.scripting.executeScript({ target: { tabId }, files });
      const res = await chrome.scripting.executeScript({ target: { tabId }, func: (k, l) => self.IonSEO.QuickShow.run(k, l), args: [kind, legendStrings(a)] });
      out = await (res && res[0] ? res[0].result : null);
    } catch {
      await feedback(tabId, 'err', t('qaNoAccess'));
      return { status: 'no-access' };
    }
    if (!out || !out.ok) {
      await feedback(tabId, 'err', t('qaFailed'));
      return { status: 'failed' };
    }
    await setShown(tabId, out.off ? null : a.id);
    if (out.off) await feedback(tabId, 'info', t('qaShowOff', t(a.titleKey)), 3000);
    else if (kind === 'css-off') await feedback(tabId, 'ok', t('qaShowCssOff'));
    else await feedback(tabId, out.total || out.jsonld ? 'ok' : 'info', t('qaShown', t(a.titleKey), out.total));
    return { status: 'ok', off: out.off, shown: out.shown, total: out.total };
  }

  // ---------- kliknięcie ----------

  function done(id, res) {
    const out = Object.assign({ id }, res);
    stats.runs.push({ id, status: out.status });
    if (stats.runs.length > 50) stats.runs.shift();
    return out;
  }

  // Kliknięcie w pozycję menu ikony. Wszystko, co wymaga gestu, pada przed pierwszym await.
  function handleClick(info, tab) {
    // Chrome sam przestawia ptaszek przy kliknięciu — po akcji (także odmowie) wraca stan faktyczny.
    return perform(info, tab).then(async (res) => {
      await sync();
      return res;
    });
  }

  function perform(info, tab) {
    const id = Q() ? Q().actionOf(info && info.menuItemId) : null;
    if (!id || !tab || typeof tab.id !== 'number') return Promise.resolve(null);
    const a = Q().byId(id);
    const tg = Q().target(tab.url || tab.pendingUrl || (info && info.pageUrl));
    const perm = a.perm && tg ? requestNow(a, tg) : Promise.resolve({ ok: !a.perm });
    const tabId = tab.id;
    // „Wskaż element” = istniejąca akcja PPM / skrót: otwiera panel (tam pokazuje się wynik) — w geście, przed await.
    const picked = id === 'pick' && tg && IonSEO.ContextMenu ? IonSEO.ContextMenu.handleCommand('pick-element', tab) : null;
    const tech = id === 'tech-detect' && tg && IonSEO.ContextMenu ? IonSEO.ContextMenu.openTech(tab) : null;
    return (async () => {
      const settings = await IonSEO.Storage.getSettings();
      if (IonSEO.setLang) IonSEO.setLang(settings.lang);
      // Akcja wyłączona albo moduł wyłączony, zanim menu zdążyło się przerejestrować.
      if (!Q().enabled(settings).includes(id)) return done(id, { status: 'disabled' });
      if (id === 'hard-reload') {
        await chrome.tabs.reload(tabId, { bypassCache: true });
        return done(id, { status: 'ok' });
      }
      if (!tg) {
        await feedback(tabId, 'info', t('qaUnsupportedPage'));
        return done(id, { status: 'unsupported' });
      }
      if (id === 'pick') {
        await picked;
        return done(id, { status: 'ok' });
      }
      if (id === 'tech-detect') {
        await tech;
        return done(id, { status: 'ok' });
      }
      if (a.show) return done(id, await showOnPage(a, tabId));
      let p = await perm;
      if (!p.ok && p.error === 'gesture' && (await contains(p.req))) p = { ok: true };
      if (id === 'block-site') {
        const r = await toggleBlock(tabId, tg, settings, p);
        if (r) return done(id, r);
        if (p.error === 'gesture') {
          await sendToSettings(a, tg, tabId);
          return done(id, { status: 'need-settings' });
        }
        await feedback(tabId, 'info', t('blockDenied'));
        return done(id, { status: 'denied' });
      }
      if (!p.ok && id !== 'js-off') {
        if (p.error === 'gesture') {
          await sendToSettings(a, tg, tabId);
          return done(id, { status: 'need-settings' });
        }
        await feedback(tabId, 'info', t(p.error === 'page' ? 'qaUnsupportedPage' : 'qaDenied', a.perm));
        return done(id, { status: p.error === 'page' ? 'unsupported' : 'denied' });
      }
      const site = siteOf(tg.host);
      if (a.destructive && settings.quickConfirm !== false && !(await confirmed(a, tabId, tg, id === 'clear-cookies' ? site : tg.origin))) return done(id, { status: 'armed' });
      let res;
      if (id === 'clear-cookies') res = await clearCookies(tabId, tg);
      else if (id === 'clear-cache') res = await browsingData(tabId, tg, { cache: true }, 'qaDoneCache');
      else if (id === 'clear-storage') res = await browsingData(tabId, tg, STORAGE_TYPES, 'qaDoneStorage');
      else if (id === 'unregister-sw') res = await unregisterSw(tabId, tg);
      else if (id === 'js-off') {
        res = await toggleJs(tabId, p.ok);
        if (!res) {
          if (p.error === 'gesture') {
            await sendToSettings(a, tg, tabId);
            return done(id, { status: 'need-settings' });
          }
          await feedback(tabId, 'info', t('qaDenied', a.perm));
          return done(id, { status: 'denied' });
        }
      } else if (id === 'open-psi') res = await openTool(tab, tg, Q().psiUrl(tg.url));
      else if (id === 'open-crux') res = await openTool(tab, tg, Q().cruxUrl(tg.url));
      if (res && res.status === 'no-api') await feedback(tabId, 'err', t('qaFailed'));
      return done(id, res || { status: 'failed' });
    })().catch(async (err) => {
      await feedback(tabId, 'err', t('qaFailed'));
      return done(id, { status: 'error', message: String((err && err.message) || err).slice(0, 200) });
    });
  }

  IonSEO.QuickMenu = { UNDO_KEY, NOTICE_KEY, ARM_KEY, FEEDBACK_MS, stats, register, owns, handleClick, feedback, sync, forgetShown };
})(typeof window !== 'undefined' ? window : self);
