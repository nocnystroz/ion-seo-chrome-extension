/*
 * Ion SEO — „jak Googlebot / Bingbot / GPTBot”: User-Agent bota dla
 * pobrania „jak bot” (F-HTTP-07, F-SSR-09; v1.4.0, D-143).
 *
 * Funkcja fetch w Chrome nie pozwala nadpisać nagłówka User-Agent, więc na czas
 * JEDNEGO pobrania dodajemy sesyjną regułę declarativeNetRequest:
 *   modifyHeaders: User-Agent = UA bota, usunięte Sec-CH-UA* (boty ich nie
 *   wysyłają), warunek: żądanie XHR/fetch zainicjowane przez TĘ wtyczkę
 *   (initiatorDomains = id rozszerzenia) do hosta pobieranej strony.
 * Reguła jest zdejmowana w `finally` zaraz po pobraniu; id z osobnego zakresu
 * (nie koliduje z „Wyłącz JS”, gdzie id = id karty). JSOFF_RESET przed
 * oddaniem uprawnienia usuwa WSZYSTKIE reguły sesyjne wtyczki (także te).
 *
 * Uprawnienie: opcjonalne `declarativeNetRequestWithHostAccess` (to samo co
 * „Wyłącz JS”), o które panel prosi w geście. Reguła działa tylko na hostach
 * ze zgodą — a „jak bot” i tak wymaga stałej zgody na domenę (D-45).
 * Ograniczenia (w UI): IP i odcisk TLS są Twoje, więc serwis weryfikujący
 * Googlebota (reverse DNS) może odpowiedzieć inaczej niż prawdziwemu botowi;
 * Chromium po przyznaniu w trakcie działania może wymagać restartu wtyczki
 * (jak D-114) — wtedy limit 3 s i komunikat.
 * Ciągi UA: dokumentacja Google / Microsoft / OpenAI [W — stan 2026-12].
 */
(function () {
  const P = window.IonPanel;
  const PERM = 'declarativeNetRequestWithHostAccess';
  const RULE_BASE = 2000000000;
  const TIMEOUT_MS = 3000;

  const chromeMajor = () => {
    const m = String((typeof navigator !== 'undefined' && navigator.userAgent) || '').match(/Chrome\/(\d+)/);
    return m ? m[1] : '131';
  };
  // Klucz → ciąg User-Agent (W.X.Y.Z Googlebota = aktualna wersja Chrome, jak u Google).
  const AGENTS = {
    googlebot: () => `Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeMajor()}.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)`,
    'googlebot-desktop': () => `Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Googlebot/2.1; +http://www.google.com/bot.html) Chrome/${chromeMajor()}.0.0.0 Safari/537.36`,
    bingbot: () => `Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/${chromeMajor()}.0.0.0 Safari/537.36`,
    gptbot: () => 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2; +https://openai.com/gptbot',
  };
  const LABELS = { googlebot: 'ssrUaGooglebot', 'googlebot-desktop': 'ssrUaGooglebotDesktop', bingbot: 'ssrUaBingbot', gptbot: 'ssrUaGptbot' };

  let queue = Promise.resolve();
  const ACTIVE_KEY = 'ionseo_botua_rules'; // storage.session: {id reguły: czas dodania}
  async function setActive(id, on) {
    const act = await P.Storage.get(ACTIVE_KEY, {}, 'session');
    if (on) act[id] = Date.now();
    else delete act[id];
    await P.Storage.set(ACTIVE_KEY, act, 'session');
  }
  const race = (p) =>
    Promise.race([
      p.then(() => 'ok', (e) => 'error:' + String((e && e.message) || e).slice(0, 120)),
      new Promise((r) => setTimeout(() => r('timeout'), TIMEOUT_MS)),
    ]);
  const dnr = () => (typeof chrome !== 'undefined' && chrome.declarativeNetRequest) || null;

  function update(opts) {
    const d = dnr();
    if (!d) return Promise.resolve('no-api');
    return Promise.race([
      Promise.resolve()
        .then(() => d.updateSessionRules(opts))
        .then(() => 'ok', (e) => 'error:' + String((e && e.message) || e).slice(0, 120)),
      new Promise((r) => setTimeout(() => r('timeout'), TIMEOUT_MS)),
    ]);
  }

  function rule(id, host, ua) {
    return {
      id,
      priority: 1,
      action: {
        type: 'modifyHeaders',
        requestHeaders: [
          { header: 'User-Agent', operation: 'set', value: ua },
          { header: 'Sec-CH-UA', operation: 'remove' },
          { header: 'Sec-CH-UA-Mobile', operation: 'remove' },
          { header: 'Sec-CH-UA-Platform', operation: 'remove' },
        ],
      },
      condition: { requestDomains: [host], initiatorDomains: [chrome.runtime.id], resourceTypes: ['xmlhttprequest', 'other'] },
    };
  }

  P.botUa = {
    PERM,
    RULE_BASE,
    AGENTS,
    keys: Object.keys(AGENTS),
    label: (key) => (LABELS[key] ? P.t(LABELS[key]) : key),
    string: (key) => (AGENTS[key] ? AGENTS[key]() : null),
    has: () => P.Permissions.containsApi(PERM),
    // W geście kliknięcia (bez await przed wywołaniem).
    request: () => P.optPerm.request(PERM),
    /*
     * with(url, key, fn) → wynik fn() z aktywną regułą UA albo
     * { error: 'no-permission' | 'restart' | 'bad-url' | 'rule:…' }.
     */
    async with(url, key, fn) {
      const ua = this.string(key);
      let host;
      try {
        host = new URL(url).hostname;
      } catch {
        return { ok: false, error: 'bad-url' };
      }
      if (!ua) return { ok: false, error: 'bad-ua' };
      if (!(await this.has()) || !dnr()) return { ok: false, error: 'needs-dnr' };
      // Pobrania „jak bot” jedno po drugim (jedna reguła naraz w tym panelu).
      const prev = queue;
      let release;
      queue = new Promise((r) => (release = r));
      await prev;
      // Losowe id: panel boczny i pełna karta nie nadpisują sobie reguł (review v1.4.0).
      const id = RULE_BASE + 1 + Math.floor(Math.random() * 999);
      const d = dnr();
      const adding = Promise.resolve().then(() => d.updateSessionRules({ removeRuleIds: [id], addRules: [rule(id, host, ua)] }));
      const added = await race(adding);
      try {
        if (added === 'timeout') {
          // Chromium może dokończyć dodawanie później — wtedy reguła od razu zostaje zdjęta.
          adding.then(() => d.updateSessionRules({ removeRuleIds: [id] })).catch(() => {});
          return { ok: false, error: 'restart' };
        }
        if (added !== 'ok') return { ok: false, error: 'rule', message: added };
        await setActive(id, true);
        try {
          return await fn(ua);
        } finally {
          const removed = await update({ removeRuleIds: [id] });
          if (removed === 'ok') await setActive(id, false);
          else this.cleanup(0);
        }
      } finally {
        release();
      }
    },
    /*
     * Sprzątanie reguł z zakresu UA: bez wpisu „aktywna” w storage.session albo
     * starszych niż `maxAgeMs` (przerwane pobranie, zamknięty panel). Reguła
     * trwającego pobrania w innym panelu ma świeży wpis i zostaje.
     */
    async cleanup(maxAgeMs = 60000) {
      const d = dnr();
      if (!d || !(await this.has())) return 0;
      let rules = [];
      try {
        rules = await Promise.race([d.getSessionRules(), new Promise((r) => setTimeout(() => r([]), TIMEOUT_MS))]);
      } catch {
        rules = [];
      }
      const act = await P.Storage.get(ACTIVE_KEY, {}, 'session');
      const now = Date.now();
      const ids = rules.map((r) => r.id).filter((id) => id >= RULE_BASE && id < RULE_BASE + 1000 && !(act[id] && now - act[id] < maxAgeMs));
      if (ids.length) await update({ removeRuleIds: ids });
      for (const id of ids) delete act[id];
      await P.Storage.set(ACTIVE_KEY, act, 'session');
      return ids.length;
    },
  };
})();
