/*
 * Ion SEO — wspólne komponenty UX panelu (v1.0.1, audyt docs/UX-AUDYT.md):
 *  - P.busy(button, fn)        — MS-03: przycisk zablokowany + spinner + czas w trakcie pobierania,
 *                                drugi klik nie startuje drugiego żądania;
 *  - P.bindBusy(button, fn)    — to samo jako obsługa kliknięcia;
 *  - P.emptyState(el, view)    — ON-02: pusty stan zakładki (tytuł, 1 zdanie wartości, 1 akcja);
 *  - P.confidenceBadge(level, reason) — MS-02: jeden znacznik pewności (ikona + słowo + „dlaczego”);
 *  - P.term(key)               — MS-02/CP-01: termin ze słownika (przycisk „?” z objaśnieniem);
 *  - P.taskMarkdown(f) / P.copyAsTask — IS-02: „Kopiuj jako zadanie” (problem + URL + selektor + zalecenie);
 *  - P.applyTheme(theme)       — A11-02: tryb ciemny (IonLayout.applyTheme).
 * Wszystkie napisy z shared/strings.js, dane strony tylko przez textContent.
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { t } = P;

  // ---------- MS-03: blokada przycisku w trakcie operacji ----------
  const BUSY_TIME_AFTER_MS = 2000;
  P.busy = async function busy(button, fn) {
    if (!button) return fn();
    if (button.dataset.busy === '1') return null; // drugi klik w trakcie = nic (bez drugiego żądania)
    button.dataset.busy = '1';
    const wasDisabled = button.disabled;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.classList.add('ion-busy');
    const started = Date.now();
    const time = P.el('span', 'ion-busy-time');
    const timer = setInterval(() => {
      const s = Math.round((Date.now() - started) / 1000);
      if (Date.now() - started < BUSY_TIME_AFTER_MS) return;
      time.textContent = ` · ${t('busySeconds', s)}`;
      if (!time.isConnected) button.appendChild(time);
    }, 500);
    try {
      return await fn();
    } finally {
      clearInterval(timer);
      time.remove();
      button.classList.remove('ion-busy');
      button.removeAttribute('aria-busy');
      button.disabled = wasDisabled;
      delete button.dataset.busy;
    }
  };

  P.bindBusy = function bindBusy(button, fn) {
    if (!button) return;
    button.addEventListener('click', (e) => P.busy(button, () => fn(e)));
  };

  // ---------- ON-02: puste stany zakładek ----------
  // view → [tytuł, zdanie wartości]; akcja główna: analiza strony (lokalna, bez sieci).
  const EMPTY = {
    audit: ['emptyAuditTitle', 'emptyAuditText'],
    report: ['emptyReportTitle', 'emptyReportText'],
    headings: ['emptyHeadingsTitle', 'emptyHeadingsText'],
    links: ['emptyLinksTitle', 'emptyLinksText'],
    images: ['emptyImagesTitle', 'emptyImagesText'],
    schema: ['emptySchemaTitle', 'emptySchemaText'],
    indexing: ['emptyIndexingTitle', 'emptyIndexingText'],
    content: ['emptyContentTitle', 'emptyContentText'],
    render: ['emptyRenderTitle', 'emptyRenderText'],
    network: ['emptyNetworkTitle', 'emptyNetworkText'],
    perf: ['emptyPerfTitle', 'emptyPerfText'],
    tools: ['emptyToolsTitle', 'emptyToolsText'],
    resources: ['emptyResourcesTitle', 'emptyResourcesText'],
    cache: ['emptyCacheTitle', 'emptyCacheText'],
    cookies: ['emptyCookiesTitle', 'emptyCookiesText'],
    privacy: ['emptyPrivacyTitle', 'emptyPrivacyText'],
  };

  P.emptyState = function emptyState(el, view) {
    const keys = EMPTY[view];
    if (!el || !keys) return null;
    el.textContent = '';
    el.classList.remove('ion-muted');
    el.classList.add('ion-empty');
    if (IonSEO.Icons) el.appendChild(IonSEO.Icons.svg(view, 28));
    el.appendChild(P.el('strong', 'ion-empty-title', t(keys[0])));
    el.appendChild(P.el('span', 'ion-empty-text', t(keys[1])));
    const btn = P.tip(P.el('button', 'ion-btn', t('emptyAnalyze')), 'tipEmptyAnalyze');
    btn.type = 'button';
    btn.dataset.emptyAction = view;
    P.bindBusy(btn, () => P.analyze());
    el.appendChild(btn);
    return el;
  };

  // Przycisk pustego stanu ma sens tylko z dostępem (bez dostępu jest zaślepka ON-01).
  P.refreshEmptyStates = function refreshEmptyStates() {
    for (const btn of document.querySelectorAll('[data-empty-action]')) btn.disabled = !P.hasAccess();
  };

  // ---------- MS-02: znacznik pewności ----------
  const CONF = { high: ['●', 'confHigh', 'confHighWhy'], medium: ['◐', 'confMedium', 'confMediumWhy'], low: ['○', 'confLow', 'confLowWhy'] };
  P.confidenceBadge = function confidenceBadge(level, reason) {
    const [icon, key, whyKey] = CONF[level] || CONF.low;
    const b = P.el('span', `ion-conf ion-conf-${level in CONF ? level : 'low'}`);
    const i = P.el('span', null, icon);
    i.setAttribute('aria-hidden', 'true');
    b.append(i, P.el('span', null, ` ${t(key)}`));
    const why = reason ? `${t('confWhy')}: ${reason}` : t(whyKey);
    b.title = why;
    b.setAttribute('aria-label', `${t('colConfidence')}: ${t(key)}. ${why}`);
    return b;
  };

  // ---------- MS-02 / CP-01: słownik terminów ----------
  // termin → [nazwa, definicja] (klucze strings.js; „re-fetch” → „ponowne pobranie” itd., CP-01)
  const GLOSSARY = {
    refetch: ['glRefetch', 'glRefetchDef'], ssr: ['glSsr', 'glSsrDef'], csr: ['glCsr', 'glCsrDef'], hydration: ['glHydration', 'glHydrationDef'],
    canonical: ['glCanonical', 'glCanonicalDef'], noindex: ['glNoindex', 'glNoindexDef'], hreflang: ['glHreflang', 'glHreflangDef'], cwv: ['glCwv', 'glCwvDef'],
    adv: ['glAdv', 'glAdvDef'], waf: ['glWaf', 'glWafDef'], jsonld: ['glJsonld', 'glJsonldDef'], confidence: ['glConfidence', 'glConfidenceDef'],
  };
  P.GLOSSARY = GLOSSARY;
  P.term = function term(key) {
    if (!Object.prototype.hasOwnProperty.call(GLOSSARY, key)) return null;
    const name = t(GLOSSARY[key][0]);
    const defText = t(GLOSSARY[key][1]);
    const btn = P.el('button', 'ion-term', '?');
    btn.type = 'button';
    btn.title = `${name}: ${defText}`;
    btn.setAttribute('aria-label', t('glossaryWhat', name));
    btn.setAttribute('aria-expanded', 'false');
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = btn.nextElementSibling && btn.nextElementSibling.classList.contains('ion-term-def');
      if (open) {
        btn.nextElementSibling.remove();
        btn.setAttribute('aria-expanded', 'false');
        return;
      }
      const def = P.el('span', 'ion-term-def', `${name}: ${defText}`);
      def.setAttribute('role', 'note');
      btn.after(def);
      btn.setAttribute('aria-expanded', 'true');
    });
    return btn;
  };
  // Atrybut data-gloss="klucz" w HTML → przycisk „?” obok tytułu karty.
  P.applyGlossary = function applyGlossary(root) {
    for (const el of (root || document).querySelectorAll('[data-gloss]')) {
      if (el.querySelector(':scope > .ion-term')) continue;
      const b = P.term(el.dataset.gloss);
      if (b) el.appendChild(b);
    }
  };

  // ---------- IS-02: „Kopiuj jako zadanie” ----------
  P.taskMarkdown = function taskMarkdown({ title, detail, url, selector, advice }) {
    const lines = [`- [ ] **${title}**`];
    if (detail) lines.push(`  - ${t('taskDetail')}: ${detail}`);
    if (url) lines.push(`  - ${t('taskUrl')}: ${url}`);
    if (selector) lines.push(`  - ${t('taskSelector')}: \`${String(selector).replace(/`/g, "'")}\``);
    if (advice) lines.push(`  - ${t('taskAdvice')}: ${advice}`);
    lines.push(`  - ${t('taskSource', new Date().toISOString().slice(0, 10))}`);
    return lines.join('\n') + '\n';
  };

  // Selektor pierwszego elementu (content script → SELECTOR_FOR) — tylko jeśli
  // finding wskazuje elementy; brak odpowiedzi = zadanie bez selektora.
  P.copyAsTask = async function copyAsTask(task, statusEl) {
    let selector = task.selector || null;
    if (!selector && task.elementId) {
      const res = await P.sendToTab({ type: P.MSG.DESCRIBE_ELEMENT, id: task.elementId }, 0);
      selector = res && res.ok && res.selector ? res.selector : null;
    }
    return P.copyText(P.taskMarkdown(Object.assign({ url: P.state.tab && P.state.tab.url }, task, { selector })), statusEl);
  };

  P.taskButton = function taskButton(getTask, statusEl) {
    const b = P.tip(P.el('button', 'ion-task-btn', t('btnCopyTask')), 'tipCopyTask');
    b.type = 'button';
    b.title = t('btnCopyTaskTitle');
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      P.copyAsTask(getTask(), statusEl);
    });
    b.addEventListener('keydown', (e) => e.stopPropagation());
    return b;
  };

  // ---------- DN-04: chipy-liczniki jako filtry; zera zwinięte w „+N puste” ----------
  // chips: [{text, count, filter}] — filter = wartość opcji w `select` (albo null = tylko licznik).
  P.filterChips = function filterChips(container, chips, select) {
    container.textContent = '';
    const zeros = [];
    for (const c of chips) {
      const chip = P.el(c.filter && select ? 'button' : 'span', `ion-chip${c.count ? '' : ' zero ion-chip-collapsed'}`, c.text);
      if (chip.tagName === 'BUTTON') {
        chip.type = 'button';
        chip.title = t('chipFilterTitle', c.text);
        chip.setAttribute('aria-pressed', select.value === c.filter ? 'true' : 'false');
        chip.addEventListener('click', () => {
          select.value = select.value === c.filter && c.filter !== 'all' ? 'all' : c.filter;
          select.dispatchEvent(new Event('change'));
          for (const b of container.querySelectorAll('button.ion-chip')) b.setAttribute('aria-pressed', b === chip && select.value === c.filter ? 'true' : 'false');
        });
      }
      if (!c.count) zeros.push(chip);
      container.appendChild(chip);
    }
    // v1.4.1 (4.2, D-156): chipy z zerem ukryte całkowicie (bez przełącznika „+N puste”) —
    // filtr nadal jest w liście rozwijanej obok.
    for (const z of zeros) z.classList.add('ion-hidden');
  };

  // ---------- DN-05: opcje podświetleń z licznikami, puste wyłączone ----------
  // counts: { [value]: n }. Gdy wybrana opcja jest pusta — pierwsza niepusta.
  P.updateHlSelect = function updateHlSelect(select, counts, button) {
    if (!select) return;
    for (const o of select.options) {
      if (!o.dataset.base) o.dataset.base = o.textContent;
      const n = counts[o.value] || 0;
      o.textContent = `${o.dataset.base} (${n})`;
      o.disabled = !n;
    }
    const cur = select.options[select.selectedIndex];
    if (cur && cur.disabled) {
      const first = [...select.options].find((o) => !o.disabled);
      if (first) select.value = first.value;
    }
    // Nic do podświetlenia — przycisk nieaktywny (chyba że nakładka jest włączona: wtedy wyłącza).
    if (button && button.getAttribute('aria-pressed') !== 'true') button.disabled = ![...select.options].some((o) => !o.disabled);
  };

  // ---------- A11-02: tryb ciemny (wspólne z Ustawieniami: shared/layout.js) ----------
  P.applyTheme = (theme) => window.IonLayout.applyTheme(theme);

  /*
   * ---------- IA-04 (v1.2.0, D-123): zwijane karty i „skoki” do sekcji ----------
   * Każda karta najwyższego poziomu z tytułem (.ion-card-title) dostaje przycisk
   * ▾/▸ (aria-expanded, nazwa z tytułu); zwinięta karta pokazuje tylko tytuł /
   * nagłówek. Stan zwinięcia pamiętany per widok w storage.local
   * (`ionseo_cards`: {widok: [klucze kart]}) — same identyfikatory kart, bez
   * danych stron. Domyślnie wszystko rozwinięte (zachowawczo: nic nie znika
   * bez decyzji użytkownika). Widok z ≥ 4 widocznymi kartami ma pasek „skoków”
   * (przyciski z tytułami: przewinięcie + rozwinięcie) i „Zwiń / Rozwiń wszystkie”.
   * Ulepszanie jest idempotentne i wołane po zmianach DOM bieżącego widoku
   * (MutationObserver z opóźnieniem), więc obejmuje także karty dodawane później.
   */
  const CARD_KEY = 'ionseo_cards';
  const JUMPS_MIN = 4;
  const JUMPS_INLINE_MAX = 6; // v1.6.0 (U-11): więcej sekcji → jeden wiersz z rozwijaną listą
  let cardState = {};
  const titleOf = (card) => card.querySelector(':scope > .ion-card-title, :scope > .ion-card-head > .ion-card-title');
  const titleText = (title) => String(title.textContent || '').replace(/\s+/g, ' ').trim();
  function keyOf(card, title, i) {
    if (card.id) return card.id;
    if (card.dataset.prvArea) return `prv-${card.dataset.prvArea}`;
    if (title.dataset.str) return title.dataset.str;
    return `i${i}`;
  }
  const isCollapsed = (view, key) => (cardState[view] || []).includes(key);
  async function saveCollapsed(view, key, on) {
    const cur = new Set(cardState[view] || []);
    if (on) cur.add(key);
    else cur.delete(key);
    cardState = Object.assign({}, cardState, { [view]: [...cur].slice(0, 60) });
    if (!cardState[view].length) delete cardState[view];
    await P.Storage.set(CARD_KEY, cardState);
  }
  P.loadCardState = async function loadCardState() {
    const v = await P.Storage.get(CARD_KEY, {});
    cardState = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    return cardState;
  };
  function topCards(sec) {
    return [...sec.querySelectorAll('.ion-card')].filter((c) => !(c.parentElement && c.parentElement.closest('.ion-card')) && titleOf(c));
  }
  function setCollapsed(card, btn, on, label) {
    card.classList.toggle('ion-collapsed', on);
    btn.setAttribute('aria-expanded', on ? 'false' : 'true');
    btn.setAttribute('aria-label', t(on ? 'cardExpand' : 'cardCollapse', label));
    btn.title = btn.getAttribute('aria-label');
  }
  P.toggleCard = async function toggleCard(card, on) {
    const view = (card.closest('.ion-view') || { id: '' }).id.replace(/^view-/, '');
    const btn = card.querySelector('.ion-card-toggle');
    if (!btn || !view) return false;
    const want = on === undefined ? !card.classList.contains('ion-collapsed') : !!on;
    setCollapsed(card, btn, want, btn.dataset.label || '');
    await saveCollapsed(view, card.dataset.cardKey, want);
    return want;
  };
  P.enhanceCards = function enhanceCards(view) {
    const sec = document.getElementById(`view-${view}`);
    if (!sec) return [];
    const cards = topCards(sec);
    const out = [];
    cards.forEach((card, i) => {
      const title = titleOf(card);
      let btn = title.querySelector(':scope > .ion-card-toggle');
      const label = titleText(title);
      if (!card.dataset.cardKey) card.dataset.cardKey = keyOf(card, title, i);
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ion-card-toggle';
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          P.toggleCard(card);
        });
        title.insertBefore(btn, title.firstChild);
      }
      // Klik w sam śródtytuł działa jak „ptaszek” (klawiatura: przycisk). Raz na tytuł; elementy interaktywne w tytule zostają swoje.
      if (!title.dataset.toggleBound) {
        title.dataset.toggleBound = '1';
        title.classList.add('ion-card-title-toggle');
        title.addEventListener('click', (e) => {
          // Bez zwijania przy klikach w kontrolki, w rozwiniętą definicję ze słowniczka („?”) i przy zaznaczaniu tekstu tytułu.
          if (e.target.closest('button, a, input, select, label, .ion-term-def')) return;
          const sel = window.getSelection ? window.getSelection() : null;
          if (sel && !sel.isCollapsed && sel.anchorNode && title.contains(sel.anchorNode)) return;
          P.toggleCard(card);
        });
      }
      if (btn.dataset.label !== label) btn.dataset.label = label;
      const want = isCollapsed(view, card.dataset.cardKey);
      if (card.classList.contains('ion-collapsed') !== want || btn.getAttribute('aria-expanded') !== (want ? 'false' : 'true') || !btn.hasAttribute('aria-label')) setCollapsed(card, btn, want, label);
      out.push({ card, key: card.dataset.cardKey, label });
    });
    renderJumps(sec, view, out.filter((x) => !x.card.closest('.ion-hidden') && x.label));
    return out;
  };
  function renderJumps(sec, view, list) {
    let bar = sec.querySelector(':scope > .ion-card-jumps');
    const sig = list.map((x) => `${x.key}:${x.label}`).join('|');
    if (list.length < JUMPS_MIN) {
      if (bar) bar.remove();
      return;
    }
    if (bar && bar.dataset.sig === sig) return;
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'ion-card-jumps';
      bar.setAttribute('role', 'navigation');
      sec.insertBefore(bar, sec.firstChild);
    }
    bar.dataset.sig = sig;
    bar.setAttribute('aria-label', t('cardJumpsLabel'));
    bar.textContent = '';
    // v1.6.0 (U-11, D-206): powyżej JUMPS_INLINE_MAX sekcji chipy zwinięte do jednego wiersza „Sekcje (N) ▾”.
    let host = bar;
    let menu = null;
    if (list.length > JUMPS_INLINE_MAX) {
      menu = P.el('details', 'ion-card-jumps-menu');
      const sum = P.el('summary', null, t('cardJumpsMenu', list.length));
      menu.appendChild(sum);
      host = P.el('div', 'ion-card-jumps-list');
      menu.appendChild(host);
      bar.appendChild(menu);
    }
    for (const x of list) {
      const b = P.el('button', 'ion-chip ion-card-jump', x.label);
      b.type = 'button';
      b.dataset.jump = x.key;
      P.tip(b, 'tipCardJump', x.label);
      b.addEventListener('click', async () => {
        if (x.card.classList.contains('ion-collapsed')) await P.toggleCard(x.card, false);
        if (x.card.scrollIntoView) x.card.scrollIntoView({ block: 'start' });
        const tg = x.card.querySelector('.ion-card-toggle');
        if (menu) menu.open = false;
        if (tg) tg.focus();
      });
      host.appendChild(b);
    }
    const all = P.el('button', 'ion-btn secondary ion-btn-small ion-card-all', t('cardCollapseAll'));
    all.type = 'button';
    P.tip(all, 'tipCardAll');
    all.addEventListener('click', async () => {
      const cards = topCards(sec).filter((c) => !c.closest('.ion-hidden'));
      const collapse = cards.some((c) => !c.classList.contains('ion-collapsed'));
      for (const c of cards) await P.toggleCard(c, collapse);
      all.textContent = t(collapse ? 'cardExpandAll' : 'cardCollapseAll');
    });
    bar.appendChild(all);
  }
  let enhanceTimer = null;
  P.scheduleEnhanceCards = function scheduleEnhanceCards() {
    if (enhanceTimer) return;
    enhanceTimer = setTimeout(() => {
      enhanceTimer = null;
      if (P.state.view) P.enhanceCards(P.state.view);
    }, 30);
  };
  P.bindCardEvents = async function bindCardEvents() {
    await P.loadCardState();
    const body = document.getElementById('app-body');
    if (body && typeof MutationObserver === 'function') {
      new MutationObserver((muts) => {
        // Zmiany zrobione przez samo ulepszanie (przyciski, pasek skoków) nie wywołują kolejnego przebiegu.
        if (muts.every((m) => m.target.closest && m.target.closest('.ion-card-jumps, .ion-card-toggle'))) return;
        P.scheduleEnhanceCards();
      }).observe(body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    }
    if (P.state.view) P.enhanceCards(P.state.view);
  };
})();
