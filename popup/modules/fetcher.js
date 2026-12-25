/*
 * Ion SEO — pobieranie zasobów na potrzeby zakładek HTTP i Indeksacja.
 *
 * Adres z tej samej domeny co karta → content script (content/rawFetch.js,
 * origin strony, bez zgody na domenę — wystarcza grant activeTab).
 * Adres z INNEJ domeny (cel canonical, sitemapa na CDN) → fetch z panelu,
 * ale wyłącznie gdy Chrome potwierdzi zgodę na tę domenę
 * (Permissions.contains). Bez zgody zwracamy {error:'needs-permission'},
 * a panel zbiera brakujące domeny i prosi o nie JEDNYM oknem zgody
 * (P.requestOrigins, 03-PLAN §4 p.3). Zawsze bez cookies (credentials:'omit').
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { MSG, state, Permissions } = P;

  const LIMITS = { page: 2 * 1024 * 1024, sitemap: 10 * 1024 * 1024, robots: 512 * 1024, llms: 64 * 1024, net: 2 * 1024 * 1024 };
  const doFetch = (url, init) => fetch(url, init);

  function originOf(url) {
    try {
      return new URL(url).origin;
    } catch {
      return null;
    }
  }

  P.tabOrigin = function tabOrigin() {
    return state.tab && state.tab.url ? originOf(state.tab.url) : null;
  };

  P.fetchUrl = async function fetchUrl(url, kind) {
    if (!/^https?:\/\//i.test(String(url || '')) || !originOf(url)) return { ok: false, error: 'bad-url', url };
    // Bez dostępu do karty (np. lista URL przy karcie bez zgody) ta sama
    // domena idzie jak każda inna: z panelu, tylko po zgodzie.
    if (originOf(url) === P.tabOrigin() && P.hasAccess()) {
      if (!state.contentReady) state.contentReady = await P.injectContent(state.tab.id, 0);
      return (await P.sendToTab({ type: MSG.FETCH_SAME_ORIGIN, url, kind }, 0)) || { ok: false, error: 'no-content', url };
    }
    const pattern = Permissions.originFromUrl(url);
    if (!(await Permissions.contains([pattern]))) return { ok: false, error: 'needs-permission', origin: pattern, url };
    return IonSEO.HttpRead.fetchResource(doFetch, url, { credentials: 'omit', maxBytes: LIMITS[kind] || LIMITS.page, gunzip: kind === 'sitemap', html: kind === 'page', timeoutMs: IonSEO.HttpRead.TIMEOUT_MS.default });
  };

  /*
   * F-SSR-01 (b) / F-HTTP-07: dokument „jak bot” — fetch z panelu (origin
   * rozszerzenia), bez cookies i z pominięciem Service Workera strony. Także
   * dla domeny karty wymaga STAŁEJ zgody na domenę (sam grant activeTab nie
   * pozwala stronie rozszerzenia czytać odpowiedzi innego originu).
   * User-Agent pozostaje przeglądarkowy (fetch go nie zmienia, 01 §6.3 B).
   */
  // v1.4.0 (F-HTTP-07, D-143): opcjonalnie z User-Agent bota (P.botUa — reguła DNR na czas pobrania).
  P.fetchAsBot = async function fetchAsBot(url, opts = {}) {
    if (!/^https?:\/\//i.test(String(url || '')) || !originOf(url)) return { ok: false, error: 'bad-url', url };
    const pattern = Permissions.originFromUrl(url);
    if (!(await Permissions.contains([pattern]))) return { ok: false, error: 'needs-permission', origin: pattern, url };
    const get = () => IonSEO.HttpRead.fetchResource(doFetch, url, { credentials: 'omit', maxBytes: 5 * 1024 * 1024, html: true });
    const ua = opts.ua && opts.ua !== 'browser' ? opts.ua : null;
    const res = ua ? await P.botUa.with(url, ua, get) : await get();
    if (!res.ok) return Object.assign({ url }, res);
    // Przekierowanie na inny host wychodzi poza regułę UA (requestDomains) — dokument końcowy mógł przyjść z UA przeglądarki.
    const hostOf = (u) => {
      try {
        return new URL(u).hostname;
      } catch {
        return '';
      }
    };
    const uaLost = !!ua && !!res.finalUrl && hostOf(res.finalUrl) !== hostOf(url) && !hostOf(res.finalUrl).endsWith('.' + hostOf(url));
    return Object.assign(res, { variant: 'bot', ua: ua || 'browser', uaLost, locationHref: url, swControlled: false });
  };

  /*
   * v0.4.0 — status adresu (F-LNK-02, F-HTTP-05, PPM „Sprawdź ten link /
   * obraz”): HEAD, a przy błędzie lub statusie ≥ 400 GET z krótkim limitem
   * (IonSEO.UrlStatus.needsGetFallback). Ta sama domena co karta → content
   * script (wystarcza grant activeTab); inna → panel wyłącznie po zgodzie.
   * Zawsze bez cookies. Przekierowania: tylko „czy było” i adres końcowy.
   */
  async function statusRequest(url, method) {
    if (originOf(url) === P.tabOrigin() && P.hasAccess()) {
      if (!state.contentReady) state.contentReady = await P.injectContent(state.tab.id, 0);
      const res = await P.sendToTab({ type: MSG.FETCH_SAME_ORIGIN, url, kind: 'status', method }, 0);
      return res || { ok: false, error: 'no-content', url };
    }
    const pattern = Permissions.originFromUrl(url);
    if (!(await Permissions.contains([pattern]))) return { ok: false, error: 'needs-permission', origin: pattern, url };
    return IonSEO.HttpRead.fetchResource(doFetch, url, { credentials: 'omit', maxBytes: 64 * 1024, method, timeoutMs: IonSEO.HttpRead.TIMEOUT_MS.status });
  }

  P.checkStatus = async function checkStatus(url) {
    if (!/^https?:\/\//i.test(String(url || '')) || !originOf(url)) return { ok: false, error: 'bad-url', url };
    const head = await statusRequest(url, 'HEAD');
    // Host, który nie odpowiada w 10 s, nie odpowie też na GET — drugi limit czasu tylko wydłużyłby czekanie (WK-02: ≤ 11 s na adres).
    if (head && head.error === 'timeout') return head;
    if (!IonSEO.UrlStatus.needsGetFallback(head)) return head;
    const get = await statusRequest(url, 'GET');
    // GET rozstrzyga; gdy sam GET padł, a HEAD dał odpowiedź — zostaje HEAD.
    return get.ok === false && head.ok !== false ? head : get;
  };

  /*
   * v0.6.0 (ADV, F-HTTP-03): żądanie „Śledź przekierowania linku” — zawsze
   * z panelu (webRequest widzi je jako tabId -1 z originu rozszerzenia, więc
   * SW przypisze hopy do śledzenia), GET bez cookies, ≤ 512 KB (meta refresh
   * i przekierowanie JS w odpowiedzi HTML), wyłącznie po zgodzie na domenę.
   */
  P.fetchForTrace = async function fetchForTrace(url, maxBytes = 512 * 1024) {
    if (!/^https?:\/\//i.test(String(url || '')) || !originOf(url)) return { ok: false, error: 'bad-url', url };
    const pattern = Permissions.originFromUrl(url);
    if (!(await Permissions.contains([pattern]))) return { ok: false, error: 'needs-permission', origin: pattern, url };
    return IonSEO.HttpRead.fetchResource(doFetch, url, { credentials: 'omit', maxBytes, html: true });
  };

  // Zapamiętuje domenę czekającą na zgodę (pokazywana w zakładce Indeksacja).
  P.addPendingOrigin = function addPendingOrigin(pattern) {
    if (pattern && !state.pendingOrigins.includes(pattern)) state.pendingOrigins.push(pattern);
  };

  // Jedno natywne okno zgody na brakujące domeny (≤ CONSENT_LIMIT, bez adresów lokalnych / IP — F-02). Wywoływać
  // bezpośrednio w obsłudze kliknięcia (gest) — przed jakimkolwiek await.
  P.requestPendingOrigins = function requestPendingOrigins() {
    const list = [...new Set(state.pendingOrigins)];
    if (!list.length) return Promise.resolve(true);
    const plan = P.consentPlan(list, null);
    if (!plan.selected.length) return Promise.resolve(false);
    return Permissions.request(plan.selected).then((granted) => {
      if (granted) state.pendingOrigins = list.filter((o) => !plan.selected.includes(o));
      return granted;
    });
  };

  /*
   * v1.7.2 (F-02, D-262…D-264): okno zgody na wiele originów — jeden wspólny mechanizm dla statusów linków, listy URL,
   * linków zwrotnych hreflang i konkurencji (TF-IDF).
   *  - consentPlan: ≤ 10 domen na okno, domyślnie bez IP / localhost / *.local / zakresów prywatnych (opt-in z ostrzeżeniem);
   *    host bieżącej karty jest zawsze dozwolony (strona developerska na localhost);
   *  - consentRender: zwijana pełna lista PRZED zgodą, opt-in dla adresów lokalnych, etykieta „(10 z 25)” na przycisku;
   *  - consentRequest: wołać synchronicznie w geście kliknięcia; zapamiętuje, co nadano w tym przebiegu;
   *  - consentGrantedRender: „Cofnij zgody z tego przebiegu” (permissions.remove) + wskazówka o Ustawieniach.
   */
  P.consentState = () => ({ includeLocal: false, granted: [], listOpen: false });

  P.consentPlan = function consentPlan(origins, st) {
    const tab = P.tabOrigin();
    const own = tab ? Permissions.originFromUrl(tab) : null;
    return Permissions.planOrigins(origins, { limit: Permissions.CONSENT_LIMIT, includeLocal: !!(st && st.includeLocal), exempt: own ? [own] : [] });
  };

  P.consentRequest = function consentRequest(origins, st) {
    const plan = P.consentPlan(origins, st);
    if (!plan.selected.length) return Promise.resolve({ granted: false, plan });
    return Permissions.request(plan.selected).then((granted) => {
      if (granted && st) st.granted = [...new Set([...(st.granted || []), ...plan.selected])];
      return { granted, plan };
    });
  };

  P.consentRender = function consentRender({ extra, btn, origins, st, rerender }) {
    if (!extra || !btn) return null;
    extra.textContent = '';
    const plan = P.consentPlan(origins || [], st);
    const t = P.t;
    const cls = new Set(plan.local);
    if (plan.all.length) {
      const det = P.el('details', 'ion-raw');
      det.open = !!st.listOpen;
      det.addEventListener('toggle', () => {
        st.listOpen = det.open;
      });
      det.appendChild(P.el('summary', null, t('consentListSummary', plan.all.length)));
      const ul = P.el('ul', 'ion-plain-list ion-wrap-anywhere');
      for (const o of plan.all) ul.appendChild(P.el('li', null, Permissions.hostnameFromOrigin(o) + (cls.has(o) ? ` ${t('consentHostLocal')}` : '')));
      det.appendChild(ul);
      extra.appendChild(det);
    }
    const pool = plan.selected.length + plan.rest.length;
    if (plan.rest.length) extra.appendChild(P.el('p', 'ion-muted', t('consentWindowInfo', plan.selected.length, pool)));
    if (plan.local.length) {
      const label = P.el('label', 'ion-inline');
      const cb = P.el('input');
      cb.type = 'checkbox';
      cb.checked = !!st.includeLocal;
      cb.dataset.consent = 'local';
      cb.addEventListener('change', () => {
        st.includeLocal = cb.checked;
        if (rerender) rerender();
      });
      label.append(cb, P.el('span', null, ` ${t('consentLocalOptIn')} (${plan.local.length})`));
      extra.appendChild(label);
      if (st.includeLocal) {
        const w = P.el('p', 'ion-finding warning', t('consentLocalWarning'));
        w.dataset.consent = 'warning';
        extra.appendChild(w);
      } else extra.appendChild(P.el('p', 'ion-muted', t('consentLocalSkipped', plan.skippedLocal.length)));
    }
    btn.disabled = !plan.selected.length;
    btn.textContent = plan.rest.length ? t('btnAllowDomainsN', plan.selected.length, pool) : t(btn.dataset.str || 'btnAllowDomains');
    return plan;
  };

  P.consentGrantedRender = function consentGrantedRender(container, st, onRevoked) {
    if (!container) return;
    container.textContent = '';
    const n = st && st.granted ? st.granted.length : 0;
    P.show(container, n > 0);
    if (!n) return;
    const box = P.el('div', 'ion-banner-text');
    box.appendChild(P.el('span', null, P.t('consentGrantedInfo', n)));
    const btn = P.el('button', 'ion-btn secondary', P.t('btnConsentRevoke'));
    btn.type = 'button';
    btn.dataset.consent = 'revoke';
    btn.addEventListener('click', () => {
      const list = [...st.granted];
      Permissions.remove(list).then(() => {
        st.granted = [];
        // Zamiast przycisku — krótkie potwierdzenie (czytnik ekranu: role=status).
        container.textContent = '';
        container.appendChild(P.el('span', 'ion-banner-text', P.t('consentRevoked', list.length)));
        if (onRevoked) onRevoked(list.length);
      });
    });
    container.append(box, P.el('div', 'ion-banner-actions'));
    container.lastChild.appendChild(btn);
  };
})();
