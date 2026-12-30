/*
 * Ion SEO — strona ustawień: Whitelist Manager (F-UI-05), język UI,
 * progi audytu, profil, kolejka żądań, retencja migawek (F-CFG-01, v0.5.0),
 * własne reguły audytu (F-CFG-02). Wzorzec: IonScrape (options/options.js).
 *
 * Stan zgód pokazujemy z chrome.permissions (prawda), a nie tylko z zapisu
 * w storage: cofnięcie dostępu w chrome://extensions widać od razu
 * (background.js deaktywuje wpis, a ta strona słucha storage.onChanged).
 */
(function (global) {
  const IonSEO = global.IonSEO;
  const { Storage, Permissions, t } = IonSEO;

  const O = (global.IonOptions = {});

  O.ready = new Promise((resolve) => {
    O.__resolveReady = resolve;
  });

  // Montuje layout + szablon w bieżącym języku (także po zmianie języka).
  function mount(lang) {
    IonSEO.setLang(lang);
    document.documentElement.lang = lang;
    document.title = t('optionsTitle');
    const mainSlot = IonLayout.init({ title: t('optionsTitle') });
    mainSlot.appendChild(document.getElementById('app-template').content.cloneNode(true));
    IonSEO.applyStrings(mainSlot);
    document.getElementById('btn-add-domain').addEventListener('click', onAddDomain);
    document.getElementById('new-domain-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') onAddDomain();
    });
    const langSelect = document.getElementById('lang-select');
    langSelect.value = lang;
    langSelect.addEventListener('change', onLangChange);
    const csv = document.getElementById('csv-delimiter');
    csv.value = csvDelimiter;
    csv.addEventListener('change', onCsvChange);
    const auto = document.getElementById('auto-fetch');
    auto.checked = autoFetch;
    auto.addEventListener('change', onAutoFetchChange);
    // v1.4.0 (F-HTTP-06, D-145): badge „NI” / „CSR” po analizie bez trybu zaawansowanego.
    const badge = document.getElementById('badge-analysis');
    badge.checked = settings.badgeAnalysis === true;
    badge.addEventListener('change', async (e) => {
      await Storage.updateSettings({ badgeAnalysis: e.target.checked });
      document.getElementById('auto-fetch-status').textContent = t('optSaved');
    });
    // v0.3.0: mapa AJAX — wyłącznik hooków i zapis ciał w storage.session.
    // v1.4.0: eksperyment T3 (kontekst asynchroniczny, D-144) — domyślnie wyłączony.
    for (const [id, key] of [['net-hooks', 'netHooks'], ['rec-bodies', 'recBodies'], ['net-t3', 'netT3']]) {
      const box = document.getElementById(id);
      box.checked = ajax[key];
      box.addEventListener('change', async (e) => {
        ajax[key] = (await Storage.updateSettings({ [key]: e.target.checked }))[key];
        document.getElementById('ajax-status').textContent = t('optSaved');
      });
    }
    mountBadge();
    mountQuickActions();
    mountNav();
    mountModules();
    mountOverview();
    mountAdvanced();
    mountBlock();
    mountOptionalPerms();
    mountThresholds();
    mountAnalysis();
    mountRules();
    mountReportBrand();
    mountSettingsIo();
    renderDataInfo();
  }

  /*
   * v1.5.0 (D-183): eksport / import ustawień — plik JSON `ion-seo-settings` v1.
   * W pliku: ustawienia (bez trybu zaawansowanego), układ Przeglądu, reguły audytu użytkownika,
   * wykonawca i logo raportu. NIE ma w nim: zgód na domeny (to uprawnienia Chrome — import ich
   * nie nada), migawek, nagrań, danych stron, wartości ciasteczek ani żadnych sekretów.
   * Import: plik ≤ 1 MB, każdy fragment walidowany tym samym kodem co przy zwykłym zapisie;
   * `adv` (webRequest) nigdy z pliku — wymaga świadomego włączenia i zgody Chrome.
   */
  const IO_FORMAT = 'ion-seo-settings';
  const IO_MAX = 1024 * 1024;
  const LOGO_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

  O.settingsExportData = async function settingsExportData() {
    const st = Object.assign({}, await Storage.getSettings());
    delete st.adv;
    delete st.settingsRev; // v1.8.0: znacznik migracji ustawień — nie przenosi się między profilami
    const brand = await loadBrand();
    return {
      format: IO_FORMAT,
      v: 1,
      exportedAt: new Date().toISOString(),
      version: chrome.runtime.getManifest().version,
      settings: st,
      overview: await IonSEO.OverviewLayout.load(),
      rules: await Storage.get(Storage.KEYS.RULES, []),
      reportBrand: brand.contractor || brand.logo ? brand : null,
    };
  };

  /*
   * v1.7.2 (F-05, D-265): import ustawień przez białą listę.
   *  - klucze tylko z Storage.DEFAULT_SETTINGS (nieznane, `adv` i próby zanieczyszczenia prototypu → odrzucone i wypisane),
   *    typ każdej wartości zgodny z wartością domyślną (inaczej odrzucona — NIE „po cichu domyślna”), enumy sprawdzone;
   *  - flagi zmieniające zachowanie sieciowe / prywatności (FLAG_KEYS) są zapisywane DOPIERO po potwierdzeniu użytkownika
   *    (opts.confirm dostaje listę zmian: klucz, było, będzie); bez potwierdzenia reszta ustawień się zapisuje, flagi zostają;
   *  - rozmiar pliku ≤ 1 MB sprawdzany także w logice, nie tylko w UI.
   */
  const FLAG_KEYS = ['autoFetch', 'recBodies', 'netHooks', 'netT3', 'badgeAnalysis', 'modules', 'block'];
  const ENUMS = { lang: ['pl', 'en', 'de', 'fr', 'es', 'pt', 'it'], csvDelimiter: [';', ','], theme: ['auto', 'light', 'dark'], auditProfile: ['general', 'ecommerce', 'blog', 'local'], rawVariant: ['user', 'bot'] };
  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  function validSetting(key, v) {
    const def = Storage.DEFAULT_SETTINGS[key];
    if (typeof def === 'boolean') return typeof v === 'boolean';
    if (typeof def === 'number') return typeof v === 'number' && Number.isFinite(v);
    if (typeof def === 'string') return typeof v === 'string' && v.length <= 64 && (!ENUMS[key] || ENUMS[key].includes(v));
    if (key === 'modules') return isPlain(v) && Object.values(v).every((x) => typeof x === 'boolean');
    if (key === 'quickActions') return Array.isArray(v) && v.length <= 32 && v.every((x) => typeof x === 'string' && x.length <= 32);
    if (key === 'block') return isPlain(v) && typeof v.mode === 'string' && IonSEO.BlockList.MODES.includes(v.mode) && Array.isArray(v.sites) && v.sites.length <= IonSEO.BlockList.MAX_SITES && v.sites.every((x) => typeof x === 'string' && x.length <= 253) && isPlain(v.cats);
    if (key === 'thresholds') return isPlain(v) && Object.values(v).every((x) => typeof x === 'number' && Number.isFinite(x));
    return false;
  }
  const flagValue = (key, v) => (key === 'block' ? JSON.stringify(IonSEO.BlockList.normalize(v)) : key === 'modules' ? JSON.stringify(Object.keys(v || {}).filter((k) => v[k] === false).sort()) : JSON.stringify(v));

  O.settingsPlan = async function settingsPlan(text) {
    if (typeof text !== 'string' || text.length > IO_MAX) return { ok: false, error: 'size' };
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return { ok: false, error: 'json' };
    }
    if (!data || data.format !== IO_FORMAT || data.v !== 1) return { ok: false, error: 'format' };
    const accepted = {};
    const rejected = [];
    const flags = [];
    if (isPlain(data.settings)) {
      const cur = await Storage.getSettings();
      for (const key of Object.keys(data.settings)) {
        if (key === 'adv' || key === 'settingsRev' || !Object.prototype.hasOwnProperty.call(Storage.DEFAULT_SETTINGS, key) || !validSetting(key, data.settings[key])) {
          rejected.push(key);
          continue;
        }
        accepted[key] = data.settings[key];
        if (FLAG_KEYS.includes(key) && flagValue(key, accepted[key]) !== flagValue(key, cur[key])) flags.push({ key, from: cur[key], to: accepted[key] });
      }
    }
    return { ok: true, data, accepted, rejected, flags, hasSettings: isPlain(data.settings) };
  };

  O.settingsImport = async function settingsImport(text, opts = {}) {
    const plan = await O.settingsPlan(text);
    if (!plan.ok) return plan;
    const data = plan.data;
    const done = [];
    let pendingFlags = [];
    if (plan.hasSettings) {
      const patch = Object.assign({}, plan.accepted);
      if (plan.flags.length) {
        const yes = opts && typeof opts.confirm === 'function' ? !!(await opts.confirm(plan.flags)) : false;
        if (!yes) {
          for (const f of plan.flags) delete patch[f.key];
          pendingFlags = plan.flags.map((f) => f.key);
        }
      }
      settings = await Storage.updateSettings(patch);
      done.push('settings');
    }
    if (data.overview && typeof data.overview === 'object') {
      await IonSEO.OverviewLayout.save(IonSEO.OverviewLayout.normalize(data.overview));
      done.push('overview');
    }
    if (Array.isArray(data.rules)) {
      const { rules } = IonSEO.CustomRules.validate(data.rules, document);
      await Storage.set(Storage.KEYS.RULES, rules);
      done.push('rules');
    }
    if (data.reportBrand && typeof data.reportBrand === 'object') {
      const logo = typeof data.reportBrand.logo === 'string' && data.reportBrand.logo.length <= 300000 && LOGO_RE.test(data.reportBrand.logo) ? data.reportBrand.logo : null;
      await saveBrand({ contractor: String(data.reportBrand.contractor || '').trim().slice(0, 120), logo });
      done.push('reportBrand');
    }
    return { ok: true, done, pendingFlags, rejected: plan.rejected };
  };

  function mountSettingsIo() {
    const status = document.getElementById('settings-io-status');
    document.getElementById('btn-settings-export').addEventListener('click', async () => {
      const data = await O.settingsExportData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      await IonSEO.Export.downloadBlob(blob, `${IonSEO.Export.filenameBase('ion-seo', t('fileSettings'))}.json`);
      status.textContent = t('optSettingsExported');
    });
    const file = document.getElementById('settings-import-file');
    file.addEventListener('change', async () => {
      const f = file.files && file.files[0];
      file.value = '';
      if (!f) return;
      if (f.size > IO_MAX) {
        status.textContent = t('optSettingsImportTooBig');
        return;
      }
      const text = await new Promise((resolve) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result || ''));
        r.onerror = () => resolve('');
        r.readAsText(f);
      });
      // v1.7.2 (F-05): flagi sieci / prywatności zmieniane przez plik — tylko po potwierdzeniu (okno natywne, lista zmian).
      const fmt = (key, v) => (key === 'modules' ? `{${Object.keys(v || {}).filter((k) => v[k] === false).sort().join(', ')}}` : String(v));
      const confirmFlags = (flags) => window.confirm(t('optSettingsImportFlags', flags.map((f) => t('optSettingsFlagLine', f.key, fmt(f.key, f.from), fmt(f.key, f.to))).join('\n')));
      const res = await O.settingsImport(text, { confirm: confirmFlags });
      if (!res.ok) {
        status.textContent = t(res.error === 'size' ? 'optSettingsImportTooBig' : 'optSettingsImportBad');
        return;
      }
      mount(settings.lang);
      await O.renderDomains();
      const kept = res.pendingFlags && res.pendingFlags.length ? t('optSettingsImportedKept', res.done.length, res.pendingFlags.join(', ')) : t('optSettingsImported', res.done.length);
      const rej = res.rejected && res.rejected.length ? ` ${t('optSettingsImportedRejected', res.rejected.slice(0, 10).join(', ') + (res.rejected.length > 10 ? ` (+${res.rejected.length - 10})` : ''))}` : '';
      document.getElementById('settings-io-status').textContent = kept + rej;
    });
  }

  // ---------- v1.5.0 (F-04, D-174): wykonawca i logo do raportu „Dla klienta” ----------
  // Logo: plik wczytany lokalnie (FileReader), tylko PNG / JPEG / WebP ≤ 200 KB, sprawdzony
  // po sygnaturze bajtów (nie po rozszerzeniu), zapis jako data URL w storage.local.
  // SVG odrzucone: może zawierać skrypty i odwołania do sieci.
  const BRAND_KEY = 'ionseo_report_brand';
  const LOGO_MAX = 200 * 1024;
  O.LOGO_MAX = LOGO_MAX;

  function sniffImage(bytes) {
    const b = (i) => bytes[i];
    if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return 'image/png';
    if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return 'image/jpeg';
    if (b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 && b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50) return 'image/webp';
    return null;
  }
  O.sniffImage = sniffImage;

  function toBase64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  async function loadBrand() {
    const raw = await Storage.get(BRAND_KEY, null);
    return raw && typeof raw === 'object' ? { contractor: String(raw.contractor || '').slice(0, 120), logo: typeof raw.logo === 'string' ? raw.logo : null } : { contractor: '', logo: null };
  }

  async function saveBrand(patch) {
    const next = Object.assign(await loadBrand(), patch);
    if (!next.contractor && !next.logo) await Storage.removeKeys([BRAND_KEY]);
    else await Storage.set(BRAND_KEY, next);
    return next;
  }

  function renderBrand(b) {
    const img = document.getElementById('report-logo-preview');
    const rm = document.getElementById('btn-report-logo-remove');
    if (b.logo) img.setAttribute('src', b.logo);
    else img.removeAttribute('src');
    img.alt = b.logo ? t('optReportLogoPreview') : '';
    img.classList.toggle('ion-hidden', !b.logo);
    rm.classList.toggle('ion-hidden', !b.logo);
  }

  O.onLogoFile = async function onLogoFile(file) {
    const status = document.getElementById('report-brand-status');
    if (!file) return null;
    if (file.size > LOGO_MAX) {
      status.textContent = t('optReportLogoTooBig', Math.round(LOGO_MAX / 1024));
      return null;
    }
    const buf = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.readAsArrayBuffer(file);
    }).catch(() => null);
    if (!buf) {
      status.textContent = t('optReportLogoBadType');
      return null;
    }
    const bytes = new Uint8Array(buf);
    const type = sniffImage(bytes);
    if (!type) {
      status.textContent = t('optReportLogoBadType');
      return null;
    }
    const b = await saveBrand({ logo: `data:${type};base64,${toBase64(bytes)}` });
    renderBrand(b);
    status.textContent = t('optSaved');
    return b;
  };

  function mountReportBrand() {
    const input = document.getElementById('report-contractor');
    const file = document.getElementById('report-logo-file');
    const status = document.getElementById('report-brand-status');
    loadBrand().then((b) => {
      input.value = b.contractor;
      renderBrand(b);
    });
    input.addEventListener('change', async () => {
      await saveBrand({ contractor: input.value.trim().slice(0, 120) });
      status.textContent = t('optSaved');
    });
    file.addEventListener('change', async () => {
      await O.onLogoFile(file.files && file.files[0]);
      file.value = '';
    });
    document.getElementById('btn-report-logo-remove').addEventListener('click', async () => {
      renderBrand(await saveBrand({ logo: null }));
      status.textContent = t('optReportLogoRemoved');
    });
  }

  // ---------- v1.0.1: nawigacja panelu i motyw ----------
  function mountNav() {
    // v1.2.0 (D-122): wybór nawigacji usunięty (zawsze menu narzędzi) — zostaje motyw.
    const theme = document.getElementById('theme-select');
    theme.value = settings.theme;
    const save = async (patch) => {
      settings = await Storage.updateSettings(patch);
      IonLayout.applyTheme(settings.theme);
      document.getElementById('nav-status').textContent = t('optNavSaved');
    };
    theme.addEventListener('change', () => save({ theme: theme.value }));
  }

  // ---------- v1.0.1 (UX-2b): moduły ----------
  // Dane modułów do ręcznego wyczyszczenia (zostają po wyłączeniu modułu).
  const MODULE_DATA = {
    audit: { local: [Storage.KEYS.SNAPSHOTS] },
    ajax: { sessionPrefix: 'ionseo_rec_' },
    indexing: { sessionPrefix: 'ionseo_hops_' },
    // v1.2.0: nagłówki nagrania HAR / odczytu cache z webRequest (background/harCapture.js).
    har: { sessionPrefix: 'ionseo_harw_' },
    // v1.1.0: kopie do cofnięcia / „trybu czystego” (z wartościami ciasteczek — tylko storage.session).
    cookies: { sessionKeys: ['ionseo_cookie_undo', 'ionseo_clean_backup'] },
    // v1.3.0: migawki RODO (F-GDPR-10, shared/seo/privacyReport.js — skrót bez wartości).
    privacy: { local: ['ionseo_privacy_snapshots'] },
  };

  function renderModules() {
    const M = IonSEO.Modules;
    const list = document.getElementById('modules-list');
    list.textContent = '';
    document.getElementById('modules-preset').value = M.presetOf(settings);
    for (const m of M.MODULES) {
      const li = document.createElement('li');
      li.className = 'ion-module';
      const label = document.createElement('label');
      label.className = 'ion-www-row';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.setAttribute('role', 'switch');
      box.id = `module-${m.id}`;
      box.dataset.module = m.id;
      box.checked = M.isOn(settings, m.id);
      box.disabled = !!m.locked;
      box.addEventListener('change', () => O.setModule(m.id, box.checked));
      const name = document.createElement('strong');
      name.textContent = t(m.labelKey);
      label.append(box, document.createTextNode(' '), name);
      if (m.locked) {
        const lock = document.createElement('span');
        lock.className = 'ion-muted';
        lock.textContent = ` — ${t('optModuleLocked')}`;
        label.appendChild(lock);
      }
      const desc = document.createElement('p');
      desc.className = 'ion-muted';
      desc.textContent = t(m.descKey);
      li.append(label, desc);
      if (MODULE_DATA[m.id]) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ion-btn secondary ion-btn-small';
        btn.dataset.clearModule = m.id;
        if (IonSEO.Tooltip) IonSEO.Tooltip.set(btn, 'tipOptModuleClear');
        btn.textContent = t('optModuleClear');
        btn.addEventListener('click', () => O.clearModuleData(m.id));
        li.appendChild(btn);
      }
      list.appendChild(li);
    }
    // v1.4.3: wyłączony moduł → jego karty Przeglądu z uwagą „moduł wyłączony”.
    if (ovEditor) ovEditor.render(ovLayout || IonSEO.OverviewLayout.defaults());
    // Szybkie akcje wyłączonego modułu: uwaga „ukryta w menu”.
    if (O.renderQuickActions) O.renderQuickActions();
  }

  /*
   * Szybkie akcje w menu PPM ikony (shared/quickActions.js): lista wyboru (settings.quickActions) i potwierdzenie
   * drugim kliknięciem (settings.quickConfirm). Zapis przez Storage.updateSettings — SW przerejestrowuje menu
   * (storage.onChanged). Komunikat „potrzebne uprawnienie” (storage.session ionseo_qa_notice) zostawia SW, gdy Chrome
   * odrzucił prośbę z service workera; przycisk prosi o uprawnienie w geście (bez await przed request).
   */
  const QA_NOTICE_KEY = 'ionseo_qa_notice';
  let qaNotice = null;
  function mountQuickActions() {
    const confirmBox = document.getElementById('qa-confirm');
    confirmBox.checked = settings.quickConfirm !== false;
    confirmBox.addEventListener('change', async () => {
      settings = await Storage.updateSettings({ quickConfirm: confirmBox.checked });
      document.getElementById('qa-status').textContent = t('optSaved');
    });
    document.getElementById('btn-qa-grant').addEventListener('click', () => O.grantQuickNotice());
    O.renderQuickActions();
    O.loadQuickNotice();
  }

  O.renderQuickActions = function renderQuickActions() {
    const Q = IonSEO.QuickActions;
    const list = document.getElementById('qa-list');
    if (!Q || !list) return null;
    list.textContent = '';
    const chosen = new Set(Q.normalize(settings.quickActions));
    let showHead = false;
    for (const a of Q.ACTIONS) {
      if (a.show && !showHead) {
        showHead = true;
        const h = document.createElement('li');
        h.className = 'ion-module';
        const s = document.createElement('strong');
        s.textContent = t('qaShowMenu');
        h.appendChild(s);
        list.appendChild(h);
      }
      const li = document.createElement('li');
      li.className = 'ion-module';
      const label = document.createElement('label');
      label.className = 'ion-www-row';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.id = `qa-${a.id}`;
      box.dataset.quickAction = a.id;
      box.checked = chosen.has(a.id);
      box.addEventListener('change', () => O.setQuickAction(a.id, box.checked));
      const name = document.createElement('strong');
      name.textContent = t(a.titleKey);
      label.append(box, document.createTextNode(' '), name);
      const tag = (text, cls) => {
        const s = document.createElement('span');
        s.className = `ion-qa-tag${cls ? ` ${cls}` : ''}`;
        s.textContent = text;
        label.appendChild(s);
      };
      if (a.destructive) tag(t('optQaDestructive'), 'danger');
      tag(a.perm || t('optQaNoPerm'));
      const desc = document.createElement('p');
      desc.className = 'ion-muted';
      const off = a.module && !IonSEO.Modules.isOn(settings, a.module);
      desc.textContent = t(a.descKey) + (off ? ` ${t('optQaModuleOff')}` : '');
      li.append(label, desc);
      list.appendChild(li);
    }
    return [...chosen];
  };

  O.setQuickAction = async function setQuickAction(id, on) {
    const cur = new Set(IonSEO.QuickActions.normalize(settings.quickActions));
    if (on) cur.add(id);
    else cur.delete(id);
    settings = await Storage.updateSettings({ quickActions: [...cur] });
    document.getElementById('qa-status').textContent = t('optSaved');
    return settings.quickActions;
  };

  // Komunikat od SW: która akcja, jakie uprawnienie, dla jakiej domeny (zgoda na hosta tylko dla cookies / DNR).
  O.loadQuickNotice = async function loadQuickNotice() {
    const box = document.getElementById('qa-notice');
    if (!box) return null;
    const n = chrome.storage.session ? await Storage.get(QA_NOTICE_KEY, null, 'session') : null;
    const a = n && IonSEO.QuickActions.byId(n.action);
    qaNotice = a && a.perm === n.perm ? { action: a, host: a.hostAccess ? Permissions.cleanHostname(n.host || '') : '' } : null;
    box.classList.toggle('ion-hidden', !qaNotice);
    if (!qaNotice) return null;
    const host = qaNotice.host ? t('optQaNoticeHost', qaNotice.host) : '';
    document.getElementById('qa-notice-text').textContent = t('optQaNotice', t(a.titleKey), a.perm, host);
    const card = document.getElementById('quick-actions');
    if (card && card.scrollIntoView) card.scrollIntoView({ block: 'start' });
    return qaNotice;
  };

  O.grantQuickNotice = function grantQuickNotice() {
    if (!qaNotice) return Promise.resolve(false);
    const a = qaNotice.action;
    const req = { permissions: [a.perm] };
    if (qaNotice.host) req.origins = Permissions.originsForHostname(qaNotice.host, { includeWww: true });
    // Bez await przed request — gest.
    return new Promise((resolve) => {
      try {
        chrome.permissions.request(req, (ok) => {
          void chrome.runtime.lastError;
          resolve(!!ok);
        });
      } catch {
        resolve(false);
      }
    }).then(async (ok) => {
      document.getElementById('qa-status').textContent = t(ok ? 'permGranted' : 'permDenied', a.perm);
      if (ok) {
        await Storage.removeKeys([QA_NOTICE_KEY], 'session');
        await O.loadQuickNotice();
      }
      renderOptionalPerms();
      return ok;
    });
  };

  // ---------- v1.4.3 (D-166): zawartość Przeglądu — lustro trybu „Dostosuj” ----------
  // Ten sam komponent (shared/overviewEditor.js) i ten sam zapis
  // (storage.local ionseo_overview) co w panelu; panel odświeża się przez storage.onChanged.
  let ovLayout = null;
  let ovEditor = null;
  function mountOverview() {
    const L = IonSEO.OverviewLayout;
    ovEditor = IonSEO.OverviewEditor.create({
      idPrefix: 'opt-ov',
      getSettings: () => settings,
      onChange: async (layout, opts) => {
        ovLayout = layout;
        if (opts && opts.reset) await L.reset();
        else await L.save(layout);
      },
    });
    document.getElementById('opt-overview-editor').appendChild(ovEditor.root);
    ovEditor.render(ovLayout || L.defaults());
  }
  O.reloadOverview = async function reloadOverview() {
    const next = await IonSEO.OverviewLayout.load();
    if (JSON.stringify(next) === JSON.stringify(ovLayout)) return false;
    ovLayout = next;
    if (ovEditor) ovEditor.render(next);
    return true;
  };
  O.overviewEditor = () => ovEditor;

  function mountModules() {
    renderModules();
    const preset = document.getElementById('modules-preset');
    preset.addEventListener('change', () => O.applyModules(IonSEO.Modules.fromPreset(preset.value)));
  }

  // Zapis + oddanie opcjonalnych uprawnień, których żaden włączony moduł nie
  // używa (najpierw adv:false — SW zdejmuje listenery, potem permissions.remove, D-78).
  O.applyModules = async function applyModules(modules) {
    const M = IonSEO.Modules;
    const next = M.normalize(modules);
    const patch = { modules: next };
    const unused = M.unusedPermissions({ modules: next });
    if (unused.includes('webRequest') && settings.adv) patch.adv = false;
    settings = await Storage.updateSettings(patch);
    // v1.10.0: włączona blokada trzyma uprawnienie DNR niezależnie od modułów.
    if (settings.block.mode !== 'off') {
      const i = unused.indexOf('declarativeNetRequestWithHostAccess');
      if (i >= 0) unused.splice(i, 1);
    }
    if (unused.includes('declarativeNetRequestWithHostAccess')) await O.resetJsOff();
    const msgs = [t('optSaved')];
    for (const perm of unused) {
      const has = chrome.permissions && (await new Promise((r) => chrome.permissions.contains({ permissions: [perm] }, (ok) => r(!!ok))));
      if (!has) continue;
      const removed = await new Promise((r) => chrome.permissions.remove({ permissions: [perm] }, (ok) => r(!!ok)));
      if (removed) msgs.push(t('optModulePermRemoved', perm));
    }
    renderModules();
    renderOptionalPerms();
    if (patch.adv === false) renderAdvState();
    document.getElementById('modules-status').textContent = msgs.join(' ');
    return settings.modules;
  };

  O.setModule = function setModule(id, on) {
    const mods = Object.assign({}, settings.modules);
    if (on) delete mods[id];
    else mods[id] = false;
    return O.applyModules(mods);
  };

  O.clearModuleData = async function clearModuleData(id) {
    const d = MODULE_DATA[id];
    if (!d) return false;
    if (d.local) await Storage.removeKeys(d.local);
    if (d.sessionKeys && chrome.storage.session) await Storage.removeKeys(d.sessionKeys, 'session');
    if (d.sessionPrefix && chrome.storage.session) {
      const all = await new Promise((r) => chrome.storage.session.get(null, (x) => r(x || {})));
      const keys = Object.keys(all).filter((k) => k.startsWith(d.sessionPrefix));
      if (keys.length) await Storage.removeKeys(keys, 'session');
    }
    const m = IonSEO.Modules.byId(id);
    document.getElementById('modules-status').textContent = t('optModuleCleared', t(m.labelKey));
    if (id === 'audit') renderDataInfo();
    return true;
  };

  /*
   * v1.7.0 (D-251…D-260): plakietka na ikonie. Ustawienia zapisują cztery klucze (badgeOn / badgeMain /
   * badgeSecond / badgePair) przez Storage.updateSettings (walidacja i eksport / import jak reszta ustawień);
   * podgląd na żywo składa plakietkę TYM SAMYM kodem co service worker (shared/badge.js, compose) z wartości
   * przykładowych — trzy stany (w porządku / uwagi / błędy). Status HTTP i przekierowania każdej strony wymagają
   * trybu zaawansowanego (webRequest) — tu tylko pokazujemy, skąd płyną dane; uprawnienia prosi sekcja trybu
   * zaawansowanego (w geście), nie ta.
   */
  function mountBadge() {
    const B = IonSEO.BadgeLib;
    const on = document.getElementById('badge-on');
    const main = document.getElementById('badge-main');
    const second = document.getElementById('badge-second');
    const pair = document.getElementById('badge-pair');
    for (const item of B.ITEMS) {
      main.appendChild(new Option(t(item.labelKey), item.id));
      second.appendChild(new Option(t(item.labelKey), item.id));
    }
    second.insertBefore(new Option(t('optBadgeNone'), ''), second.firstChild);
    const cfg = B.config(settings);
    on.checked = cfg.on;
    main.value = cfg.main;
    second.value = cfg.second;
    pair.checked = cfg.pair;
    const draft = () => ({ badgeOn: on.checked, badgeMain: main.value, badgeSecond: second.value, badgePair: pair.checked });
    O.renderBadgePreview = function renderBadgePreview() {
      const box = document.getElementById('badge-preview');
      box.textContent = '';
      const d = Object.assign({}, settings, draft());
      for (const [level, key] of [['ok', 'optBadgePreviewOk'], ['warn', 'optBadgePreviewWarn'], ['err', 'optBadgePreviewErr']]) {
        const c = B.compose(Object.assign({}, d, { badgeOn: true }), B.sample(level), t);
        const fig = document.createElement('figure');
        fig.className = 'ion-badge-fig';
        const icon = document.createElement('span');
        icon.className = 'ion-badge-icon';
        const img = document.createElement('img');
        img.src = '../icons/icon32.png';
        img.alt = '';
        img.width = 32;
        img.height = 32;
        icon.appendChild(img);
        const chip = document.createElement('span');
        chip.className = 'ion-badge-chip';
        chip.dataset.level = c ? c.level : '';
        chip.textContent = c ? c.text : '';
        if (c) chip.style.background = c.color;
        icon.appendChild(chip);
        fig.appendChild(icon);
        const cap = document.createElement('figcaption');
        cap.textContent = t(key);
        const tip = document.createElement('div');
        tip.className = 'ion-badge-tip ion-muted';
        tip.textContent = c ? c.title : '';
        tip.style.whiteSpace = 'pre-line';
        fig.append(cap, tip);
        box.appendChild(fig);
      }
      box.classList.toggle('ion-badge-off', !on.checked);
    };
    O.renderBadgeSource = function renderBadgeSource(advOn) {
      const el = document.getElementById('badge-source');
      if (el) el.textContent = t('optBadgeSource', advOn ? t('optBadgeSourceAdv') : t('optBadgeSourcePanel'));
    };
    const save = async () => {
      // Druga wartość nie może być tą samą co główna (normalizacja w Storage wyzeruje drugą).
      if (second.value === main.value) second.value = '';
      settings = await Storage.updateSettings(draft());
      O.renderBadgePreview();
      document.getElementById('badge-status').textContent = t('optSaved');
    };
    for (const el of [on, main, second, pair]) el.addEventListener('change', save);
    O.renderBadgePreview();
    O.renderBadgeSource(false);
  }

  // ---------- v0.6.0: tryb zaawansowany — webRequest (D-02, D-78, D-79) ----------
  // Stan pokazujemy z chrome.permissions (prawda) + ustawienia `adv`.
  // Włączenie: permissions.request w GEŚCIE (pierwsze wywołanie w obsłudze
  // kliknięcia), potem adv:true. Wyłączenie: najpierw adv:false (SW zdejmuje
  // listenery i kasuje hopy), potem permissions.remove.
  async function renderAdvState() {
    const st = await IonSEO.AdvMode.status();
    const { on, restart } = st;
    const box = document.getElementById('adv-toggle');
    if (box) box.checked = on;
    const txt = restart ? t('optAdvStateRestart') : on ? t('optAdvStateOn') : t('optAdvStateOff');
    const stEl = document.getElementById('adv-state');
    if (stEl) stEl.textContent = txt;
    const btn = document.getElementById('btn-adv-restart');
    if (btn) btn.classList.toggle('ion-hidden', !restart);
    // v1.8.0 (D-273): karta „Włącz pełne możliwości” — ten sam stan, jeden przycisk.
    const full = document.getElementById('btn-full-enable');
    if (full) {
      full.classList.toggle('ion-hidden', on);
      const fs = document.getElementById('full-state');
      if (fs) fs.textContent = on ? txt : '';
      const fr = document.getElementById('btn-full-restart');
      if (fr) fr.classList.toggle('ion-hidden', !restart);
    }
    if (O.renderBadgeSource) O.renderBadgeSource(on);
    return st;
  }
  O.renderAdvState = renderAdvState;

  // ---------- v1.10.0: blokowanie kodów śledzących ----------
  const CAT_KEYS = { analytics: 'blockCatAnalytics', tagmanager: 'blockCatTagManager', ads: 'blockCatAds', recording: 'blockCatRecording' };

  const askBlock = (mode, sites) =>
    new Promise((resolve) => {
      if (mode === 'off' || (mode === 'list' && !sites.length)) return resolve(true);
      try {
        chrome.permissions.request({ permissions: ['declarativeNetRequestWithHostAccess'], origins: IonSEO.BlockList.origins(mode, sites) }, (ok) => resolve((void chrome.runtime.lastError, !!ok)));
      } catch {
        resolve(false);
      }
    });

  const syncBlock = () => new Promise((resolve) => chrome.runtime.sendMessage({ type: IonSEO.MSG.BLOCK_SYNC }, (r) => resolve((void chrome.runtime.lastError, r || null))));

  async function renderBlock(message) {
    const mode = document.getElementById('block-mode');
    if (!mode) return;
    settings = await Storage.getSettings();
    const block = settings.block;
    mode.value = block.mode;
    for (const cat of IonSEO.BlockList.CATS) document.getElementById(`block-cat-${cat}`).checked = block.cats[cat];
    const list = document.getElementById('block-sites');
    list.textContent = '';
    for (const site of block.sites) {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = site + ' ';
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'ion-btn secondary ion-btn-small';
      del.textContent = t('btnBlockRemove');
      del.setAttribute('aria-label', `${t('btnBlockRemove')}: ${site}`);
      del.addEventListener('click', () => O.setBlock({ sites: settings.block.sites.filter((s) => s !== site) }));
      li.append(name, del);
      list.appendChild(li);
    }
    const st = await Storage.get('ionseo_block_status', null, 'session');
    const err = block.mode !== 'off' && st && !st.ok ? st.error : null;
    document.getElementById('block-status').textContent = message || (err ? t(err === 'restart' ? 'blockErrRestart' : 'blockErrPermission') : '');
    document.getElementById('btn-block-options-restart').classList.toggle('ion-hidden', err !== 'restart');
  }

  // Zmiana blokady z Ustawień. permissions.request pada w geście (przed pierwszym await); odmowa = bez zmian.
  O.setBlock = function setBlock(patch) {
    const next = IonSEO.BlockList.normalize(Object.assign({}, settings.block, patch));
    const widens = next.mode !== settings.block.mode || next.sites.some((s) => !settings.block.sites.includes(s));
    return (widens ? askBlock(next.mode, next.sites) : Promise.resolve(true)).then(async (ok) => {
      if (!ok) return renderBlock(t('blockDenied')).then(() => false);
      settings = await Storage.updateSettings({ block: next });
      await syncBlock();
      await renderBlock();
      return true;
    });
  };

  function mountBlock() {
    const mode = document.getElementById('block-mode');
    if (!mode) return;
    const cats = document.getElementById('block-cats');
    cats.textContent = '';
    for (const cat of IonSEO.BlockList.CATS) {
      const label = document.createElement('label');
      label.className = 'ion-check';
      label.style.display = 'block';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.id = `block-cat-${cat}`;
      box.addEventListener('change', () => O.setBlock({ cats: Object.assign({}, settings.block.cats, { [cat]: box.checked }) }));
      label.append(box, document.createTextNode(' ' + t(CAT_KEYS[cat])));
      cats.appendChild(label);
    }
    mode.addEventListener('change', () => O.setBlock({ mode: mode.value }));
    const input = document.getElementById('block-site-input');
    const add = () => {
      const host = IonSEO.BlockList.normalizeHost(input.value);
      if (!host) return renderBlock(t('blockBadSite'));
      input.value = '';
      return O.setBlock({ mode: settings.block.mode === 'off' ? 'list' : settings.block.mode, sites: settings.block.sites.concat(host) });
    };
    document.getElementById('btn-block-add').addEventListener('click', add);
    input.addEventListener('keydown', (e) => e.key === 'Enter' && add());
    document.getElementById('btn-block-options-restart').addEventListener('click', () => chrome.runtime.reload());
    if (chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if ((area === 'local' && changes[Storage.KEYS.SETTINGS]) || (area === 'session' && changes.ionseo_block_status)) renderBlock();
      });
    }
    renderBlock();
  }

  // Oddawane uprawnienie DNR: najpierw blokada „wyłączone” i zdjęte reguły (po permissions.remove API znika, reguły zostają).
  O.stopBlocking = async function stopBlocking() {
    settings = await Storage.updateSettings({ block: Object.assign({}, (await Storage.getSettings()).block, { mode: 'off' }) });
    await syncBlock();
  };

  function mountAdvanced() {
    const box = document.getElementById('adv-toggle');
    box.addEventListener('change', (e) => (e.target.checked ? O.enableAdvanced() : O.disableAdvanced()));
    // Ponowne uruchomienie wtyczki (zamyka Ustawienia i panel) — tylko na kliknięcie.
    document.getElementById('btn-adv-restart').addEventListener('click', () => IonSEO.AdvMode.restartExtension());
    const full = document.getElementById('btn-full-enable');
    if (full) full.addEventListener('click', () => O.enableAdvanced('full-state'));
    const fr = document.getElementById('btn-full-restart');
    if (fr) fr.addEventListener('click', () => IonSEO.AdvMode.restartExtension());
    renderAdvState();
  }

  // stateId — gdzie pokazać odmowę („adv-state” przy przełączniku, „full-state” przy przycisku „Włącz pełne możliwości”).
  O.enableAdvanced = function enableAdvanced(stateId) {
    // Bez await przed request — inaczej Chrome uzna, że gest wygasł (AdvMode.enable woła permissions.request synchronicznie).
    // W Ustawieniach nie ma bieżącej karty: tylko webRequest; dostęp do domen daje lista zgód (wyżej) albo karta w panelu.
    return IonSEO.AdvMode.enable({ settleMs: O.advSettleMs }).then(async (res) => {
      const st = await renderAdvState();
      if (!res.granted) {
        const el = document.getElementById(typeof stateId === 'string' ? stateId : 'adv-state');
        if (el) el.textContent = t('optAdvDenied');
      } else if (IonSEO.TechDb) {
        // v1.9.0: „pełne możliwości” pobierają też bazę technologii; błąd nie cofa trybu zaawansowanego.
        const el = document.getElementById(typeof stateId === 'string' ? stateId : 'adv-state');
        const before = el ? el.textContent : '';
        const say = (text) => el && (el.textContent = [before, text].filter(Boolean).join(' '));
        say(t('techDbLoading', 0, IonSEO.TechDb.FILES.length + 1));
        const db = await IonSEO.TechDb.download({ fetch: O.techFetch });
        say(db.ok ? t('techDbDone', db.count) : t('techDbFailed', db.error));
      }
      return st;
    });
  };

  O.disableAdvanced = async function disableAdvanced() {
    await IonSEO.AdvMode.disable();
    const st = await renderAdvState();
    document.getElementById('adv-state').textContent = st.perm ? t('optAdvRemoveFailed') : t('optAdvRemoved');
    return st;
  };

  // ---------- v1.1.0: opcjonalne uprawnienia danych strony ----------
  // Stan z chrome.permissions (prawda). Włączenie = permissions.request w geście
  // (pierwsze wywołanie w obsłudze kliknięcia); wyłączenie = permissions.remove
  // (dla declarativeNetRequest najpierw SW zdejmuje reguły „bez JS” — po
  // oddaniu uprawnienia API znika, a reguła działałaby dalej).
  const OPT_PERMS = [
    { perm: 'cookies', module: 'cookies', labelKey: 'optPermCookies', descKey: 'optPermCookiesDesc' },
    { perm: 'browsingData', module: 'cache', labelKey: 'optPermBrowsingData', descKey: 'optPermBrowsingDataDesc' },
    // v1.4.0: to samo uprawnienie daje „jak Googlebot” w SSR vs CSR (F-HTTP-07) — aktywne, gdy włączony któryś z modułów.
    { perm: 'declarativeNetRequestWithHostAccess', module: ['devtools', 'ssr'], labelKey: 'optPermDnr', descKey: 'optPermDnrDesc' },
  ];

  O.resetJsOff = () => new Promise((resolve) => chrome.runtime.sendMessage({ type: IonSEO.MSG.JSOFF_RESET }, (r) => resolve((void chrome.runtime.lastError, r || null))));

  async function renderOptionalPerms() {
    const list = document.getElementById('opt-perms-list');
    if (!list) return null;
    list.textContent = '';
    const out = {};
    for (const p of OPT_PERMS) {
      const has = await Permissions.containsApi(p.perm);
      out[p.perm] = has;
      const row = document.createElement('div');
      row.className = 'ion-opt-perm';
      const label = document.createElement('label');
      label.className = 'ion-www-row';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.setAttribute('role', 'switch');
      box.id = `opt-perm-${p.perm}`;
      box.dataset.perm = p.perm;
      box.checked = has;
      box.disabled = ![].concat(p.module).some((m) => IonSEO.Modules.isOn(settings, m));
      box.addEventListener('change', () => (box.checked ? O.grantOptional(p.perm) : O.revokeOptional(p.perm)));
      const name = document.createElement('strong');
      name.textContent = t(p.labelKey);
      label.append(box, document.createTextNode(' '), name);
      const desc = document.createElement('p');
      desc.className = 'ion-muted';
      desc.textContent = t(p.descKey) + (box.disabled ? ` ${t('optPermModuleOff')}` : '');
      row.append(label, desc);
      list.appendChild(row);
    }
    return out;
  }
  O.renderOptionalPerms = renderOptionalPerms;

  function mountOptionalPerms() {
    renderOptionalPerms();
  }

  O.grantOptional = function grantOptional(perm) {
    // Bez await przed request — gest.
    return Permissions.requestApi(perm).then(async (ok) => {
      document.getElementById('opt-perms-status').textContent = t(ok ? 'permGranted' : 'permDenied', perm);
      return renderOptionalPerms();
    });
  };

  O.revokeOptional = async function revokeOptional(perm) {
    if (perm === 'declarativeNetRequestWithHostAccess') {
      await O.stopBlocking();
      await O.resetJsOff();
    }
    const removed = await Permissions.removeApi(perm);
    document.getElementById('opt-perms-status').textContent = t(removed ? 'optPermRemoved' : 'optAdvRemoveFailed', perm);
    return renderOptionalPerms();
  };

  // ---------- v0.5.0: progi (F-CFG-01) ----------
  // v1.1.0: + budżety zasobów (F-RES-03).
  const TH_KEYS = { titleMin: 'thTitleMin', titleMax: 'thTitleMax', titleMaxPx: 'thTitleMaxPx', descMin: 'thDescMin', descMax: 'thDescMax', descMaxPx: 'thDescMaxPx', minWords: 'thMinWords', maxImageKb: 'thMaxImageKb', resMaxRequests: 'thResMaxRequests', resMaxKb: 'thResMaxKb', resMaxJsKb: 'thResMaxJsKb', resMaxImgKb: 'thResMaxImgKb', resMaxThirdDomains: 'thResMaxThirdDomains' };

  function mountThresholds() {
    const box = document.getElementById('thresholds');
    box.textContent = '';
    for (const [k, key] of Object.entries(TH_KEYS)) {
      const [min, max] = Storage.THRESHOLD_LIMITS[k];
      const label = document.createElement('label');
      label.htmlFor = `th-${k}`;
      label.textContent = t(key);
      const input = document.createElement('input');
      input.type = 'number';
      input.id = `th-${k}`;
      input.min = String(min);
      input.max = String(max);
      input.value = String(settings.thresholds[k]);
      box.append(label, input);
    }
    document.getElementById('btn-thresholds-save').addEventListener('click', O.saveThresholds);
    document.getElementById('btn-thresholds-reset').addEventListener('click', async () => {
      settings = await Storage.updateSettings({ thresholds: Storage.DEFAULT_THRESHOLDS });
      mountThresholdsValues();
      document.getElementById('thresholds-status').textContent = t('optSaved');
    });
  }

  function mountThresholdsValues() {
    for (const k of Object.keys(TH_KEYS)) document.getElementById(`th-${k}`).value = String(settings.thresholds[k]);
  }

  O.saveThresholds = async function saveThresholds() {
    const th = {};
    for (const k of Object.keys(TH_KEYS)) th[k] = document.getElementById(`th-${k}`).value;
    settings = await Storage.updateSettings({ thresholds: th });
    mountThresholdsValues(); // wartości po przycięciu do zakresów
    document.getElementById('thresholds-status').textContent = t('optSaved');
    return settings.thresholds;
  };

  // ---------- v0.5.0: profil, wariant raw, kolejka, retencja migawek ----------
  function mountAnalysis() {
    const fields = [['audit-profile', 'auditProfile', (v) => v], ['raw-variant', 'rawVariant', (v) => v], ['queue-concurrency', 'queueConcurrency', Number], ['queue-delay', 'queueDelayMs', Number], ['snapshots-max', 'snapshotsMax', Number]];
    for (const [id, key, conv] of fields) {
      const el = document.getElementById(id);
      el.value = String(settings[key]);
      el.addEventListener('change', async () => {
        settings = await Storage.updateSettings({ [key]: conv(el.value) });
        el.value = String(settings[key]);
        document.getElementById('analysis-status').textContent = t('optSaved');
      });
    }
  }

  // ---------- v0.5.0: reguły użytkownika (F-CFG-02) ----------
  const RULE_ERR_KEYS = { json: 'ruleErrJson', 'not-array': 'ruleErrNotArray', 'too-big': 'ruleErrTooBig', 'too-many': 'ruleErrTooMany', 'not-object': 'ruleErrNotObject', id: 'ruleErrId', duplicate: 'ruleErrDuplicate', selector: 'ruleErrSelector', check: 'ruleErrCheck', number: 'ruleErrNumber', text: 'ruleErrText', attr: 'ruleErrAttr', profiles: 'ruleErrProfiles' };

  async function mountRules() {
    const rules = await Storage.get(Storage.KEYS.RULES, []);
    document.getElementById('rules-input').value = rules.length ? JSON.stringify(rules, null, 2) : '';
    document.getElementById('btn-rules-save').addEventListener('click', O.saveRules);
    document.getElementById('btn-rules-example').addEventListener('click', () => {
      document.getElementById('rules-input').value = JSON.stringify(IonSEO.CustomRules.EXAMPLE, null, 2);
    });
  }

  // Zapis tylko poprawnego zestawu — przy błędach nic się nie zmienia.
  O.saveRules = async function saveRules() {
    const text = document.getElementById('rules-input').value;
    const { rules, errors } = IonSEO.CustomRules.validate(text, document);
    const list = document.getElementById('rules-errors');
    list.textContent = '';
    for (const e of errors.slice(0, 20)) {
      const li = document.createElement('li');
      li.textContent = (e.index >= 0 ? t('ruleErrAt', e.index + 1, e.field || '—') + ' ' : '') + t(RULE_ERR_KEYS[e.code]);
      list.appendChild(li);
    }
    const status = document.getElementById('rules-status');
    if (errors.length) {
      status.textContent = t('optRulesNotSaved', errors.length);
      return { saved: false, errors };
    }
    await Storage.set(Storage.KEYS.RULES, rules);
    status.textContent = t('optRulesSaved', rules.length);
    return { saved: true, rules };
  };

  // ---------- v0.5.0: dane lokalne (migawki) ----------
  async function renderDataInfo() {
    const s = await IonSEO.History.stats();
    document.getElementById('data-info').textContent = t('optDataInfo', s.count, s.urls, Math.round(s.bytes / 1024), Math.round(IonSEO.History.BUDGET_BYTES / 1024 / 1024));
    const btn = document.getElementById('btn-snapshots-clear');
    if (!btn.dataset.bound) {
      btn.dataset.bound = '1';
      btn.addEventListener('click', async () => {
        await IonSEO.History.clear();
        document.getElementById('data-status').textContent = t('optSnapshotsCleared');
        await renderDataInfo();
      });
    }
  }

  let csvDelimiter = ';';
  let autoFetch = false;
  let settings = Storage.DEFAULT_SETTINGS;
  const ajax = { netHooks: true, recBodies: true, netT3: false };

  // D-32: automatyczne pobieranie (dokument, robots.txt, llms.txt) z tej
  // samej domeny po każdej analizie. Domyślnie wyłączone.
  async function onAutoFetchChange(e) {
    autoFetch = (await Storage.updateSettings({ autoFetch: e.target.checked })).autoFetch;
    document.getElementById('auto-fetch-status').textContent = t('optSaved');
  }

  async function onCsvChange(e) {
    csvDelimiter = (await Storage.updateSettings({ csvDelimiter: e.target.value })).csvDelimiter;
    document.getElementById('csv-status').textContent = t('optSaved');
  }
  O.onCsvChange = onCsvChange;

  document.addEventListener('DOMContentLoaded', async () => {
    settings = await Storage.getSettings();
    csvDelimiter = settings.csvDelimiter;
    autoFetch = settings.autoFetch;
    ajax.netHooks = settings.netHooks;
    ajax.recBodies = settings.recBodies;
    ajax.netT3 = settings.netT3;
    IonLayout.applyTheme(settings.theme);
    ovLayout = await IonSEO.OverviewLayout.load();
    mount(settings.lang);
    if (chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        // SW ustawia/kasuje flagę „wymaga ponownego uruchomienia” (D-93).
        if (areaName === 'session' && changes.ionseo_adv_restart) renderAdvState();
        // Szybka akcja z menu ikony potrzebuje uprawnienia, którego Chrome nie dał nadać z service workera.
        if (areaName === 'session' && changes[QA_NOTICE_KEY]) O.loadQuickNotice();
        if (areaName === 'local' && changes[Storage.KEYS.DOMAINS]) O.renderDomains();
        // v1.4.3: układ Przeglądu zmieniony w panelu („Dostosuj”) → lustro tutaj.
        if (areaName === 'local' && changes[IonSEO.OverviewLayout.KEY]) O.reloadOverview();
      });
    }
    // ADV cofnięte spoza Ustawień (chrome://extensions) → przełącznik wyłączony.
    if (chrome.permissions && chrome.permissions.onRemoved) {
      chrome.permissions.onRemoved.addListener((p) => {
        if (p && (p.permissions || []).includes('webRequest')) renderAdvState();
        renderOptionalPerms();
      });
    }
    await O.renderDomains();
    O.__resolveReady(true);
  });

  // Renderowanie bywa wołane równolegle (storage.onChanged przy każdym
  // zapisie + akcje użytkownika). Budujemy listę „na boku” i podmieniamy ją
  // atomowo; wynik starszego wywołania, które skończyło się później, odrzucamy.
  let renderSeq = 0;
  O.renderDomains = async function renderDomains() {
    const seq = ++renderSeq;
    const domains = await Storage.getDomains();
    const entries = Object.entries(domains).sort(([a], [b]) => a.localeCompare(b));
    const frag = document.createDocumentFragment();
    if (!entries.length) {
      const empty = document.createElement('div');
      empty.className = 'ion-empty-state';
      empty.textContent = t('optDomainsEmpty');
      frag.appendChild(empty);
    }
    for (const [hostname, info] of entries) {
      const live = (await Permissions.contains([`https://${hostname}/*`])) || (await Permissions.contains([`http://${hostname}/*`]));
      const active = !!info.active && live;
      const row = document.createElement('div');
      row.className = 'ion-domain-row';
      row.dataset.hostname = hostname;
      const name = document.createElement('span');
      name.textContent = hostname;
      const badge = document.createElement('span');
      badge.className = `ion-badge ${active ? 'active' : 'inactive'}`;
      badge.textContent = active ? t('optDomainActive') : t('optDomainInactive');
      name.appendChild(badge);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ion-btn danger btn-remove-domain';
      btn.textContent = t('optRemoveDomain');
      btn.setAttribute('aria-label', `${t('optRemoveDomain')}: ${hostname}`);
      if (IonSEO.Tooltip) IonSEO.Tooltip.set(btn, 'tipOptRemoveDomain', hostname);
      btn.addEventListener('click', () => onRemoveDomain(hostname));
      row.append(name, btn);
      frag.appendChild(row);
    }
    if (seq !== renderSeq) return;
    const container = document.getElementById('domains-list');
    if (container) container.replaceChildren(frag);
  };

  async function onAddDomain() {
    const input = document.getElementById('new-domain-input');
    const errorEl = document.getElementById('add-domain-error');
    errorEl.textContent = '';
    const raw = input.value.trim();
    if (!raw) return;
    const includeWww = document.getElementById('include-www').checked;
    const origins = Permissions.originsForHostname(raw, { includeWww });
    if (!origins.length) {
      errorEl.textContent = t('optInvalidDomain');
      return;
    }
    // W handlerze kliknięcia — zachowuje gest wymagany przez permissions.request.
    if (!(await Permissions.request(origins))) return;
    for (let i = 0; i < origins.length; i += 2) {
      await Storage.addDomain(Permissions.hostnameFromOrigin(origins[i]), origins[i]);
    }
    input.value = '';
    await O.renderDomains();
  }
  O.onAddDomain = onAddDomain;

  async function onRemoveDomain(hostname) {
    // Najpierw wpis, potem uprawnienie: permissions.onRemoved w SW
    // (deaktywacja) nie może „wskrzesić” już usuniętego wpisu.
    await Storage.removeDomainRecord(hostname);
    await Permissions.remove([`https://${hostname}/*`, `http://${hostname}/*`]);
    await O.renderDomains();
  }
  O.onRemoveDomain = onRemoveDomain;

  async function onLangChange(e) {
    const lang = e.target.value;
    await Storage.updateSettings({ lang });
    mount(lang);
    document.getElementById('lang-status').textContent = t('optSaved');
    await O.renderDomains();
  }
  O.onLangChange = onLangChange;
})(window);
