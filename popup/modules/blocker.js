/*
 * Ion SEO — blokada kodów śledzących w panelu (v1.10.0): karta w widoku Prywatność (dodaj / usuń bieżącą stronę)
 * i pasek nad widokami, gdy blokada działa na tej stronie (audyty mogą wtedy nie widzieć zablokowanych skryptów).
 * chrome.permissions.request pada synchronicznie w geście — dlatego ustawienia trzymamy w pamięci.
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { state, t, Storage } = P;
  const $ = (id) => document.getElementById(id);
  const B = () => IonSEO.BlockList;
  const STATUS_KEY = 'ionseo_block_status';

  let block = null;
  let status = null;
  let changed = false;

  const url = () => (state.tab && state.tab.url) || (state.hostname ? `https://${state.hostname}/` : '');
  const host = () => {
    try {
      const u = new URL(url());
      return /^https?:$/.test(u.protocol) ? B().normalizeHost(u.hostname) : null;
    } catch {
      return null;
    }
  };

  P.blockActive = () => !!(block && (!status || status.ok) && B().activeFor(block, url()));

  function render() {
    const card = $('block-card');
    if (!card || !block) return;
    const h = host();
    const active = P.blockActive();
    const inList = !!(h && block.mode === 'list' && B().listed(block, h));
    const btn = $('btn-block-site');
    btn.textContent = inList ? t('btnUnblockSite') : t('btnBlockSite');
    btn.disabled = !h || block.mode === 'all';
    const err = block.mode !== 'off' && status && !status.ok ? status.error : null;
    $('block-state').textContent = err
      ? t(err === 'restart' ? 'blockErrRestart' : 'blockErrPermission')
      : !h
        ? t('blockNoPage')
        : block.mode === 'all'
          ? t('blockStateAll')
          : inList
            ? t('blockStateSite', h)
            : t('blockStateOff', h);
    P.show($('btn-block-restart'), err === 'restart');
    P.show($('btn-block-grant'), err === 'no-permission' || err === 'no-host');
    P.show($('block-bar'), active || changed);
    $('block-bar-text').textContent = active ? t('blockBar') : t('blockBarChanged');
    P.show($('btn-block-reload'), changed);
  }

  async function load() {
    block = (await Storage.getSettings()).block;
    status = await Storage.get(STATUS_KEY, null, 'session');
    render();
  }
  P.renderBlock = () => render();

  const request = (mode, sites) =>
    new Promise((resolve) => {
      try {
        chrome.permissions.request({ permissions: ['declarativeNetRequestWithHostAccess'], origins: B().origins(mode, sites) }, (ok) => resolve((void chrome.runtime.lastError, !!ok)));
      } catch {
        resolve(false);
      }
    });

  const sync = () => new Promise((resolve) => chrome.runtime.sendMessage({ type: IonSEO.MSG.BLOCK_SYNC }, (r) => resolve((void chrome.runtime.lastError, r || null))));

  function toggle() {
    const next = B().toggleSite(block, host());
    if (!next.changed) return Promise.resolve(null);
    const asked = next.added ? request('list', next.block.sites) : Promise.resolve(true);
    return asked.then(async (ok) => {
      if (!ok) {
        $('block-state').textContent = t('blockDenied');
        return { ok: false };
      }
      changed = true;
      block = (await Storage.updateSettings({ block: next.block })).block;
      await sync();
      await load();
      return { ok: true, added: next.added };
    });
  }
  P.blockToggle = toggle;

  P.mountBlocker = async function mountBlocker() {
    if (!$('block-card')) return;
    $('btn-block-site').addEventListener('click', toggle);
    $('btn-block-grant').addEventListener('click', () => request(block.mode, block.sites).then((ok) => ok && sync().then(load)));
    $('btn-block-restart').addEventListener('click', () => chrome.runtime.reload());
    $('btn-block-settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
    $('btn-block-reload').addEventListener('click', async () => {
      if (!state.tab) return;
      changed = false;
      await chrome.tabs.reload(state.tab.id, { bypassCache: true });
      render();
    });
    if (chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if ((area === 'local' && changes[Storage.KEYS.SETTINGS]) || (area === 'session' && changes[STATUS_KEY])) load();
      });
    }
    await load();
  };
})();
