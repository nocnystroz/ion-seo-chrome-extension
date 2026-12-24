/*
 * Ion SEO — zakładka „Przegląd” (F-OVR-01…04): werdykt indeksowalności
 * (F-OVR-02, pełny po „Sprawdź HTTP i robots.txt”), karta podsumowania,
 * podgląd snippetu w Google (szacunkowo, desktop) i lista problemów ze
 * wszystkich modułów. Każdy wiersz z modułem prowadzi do jego
 * zakładki. Dane strony renderowane wyłącznie przez textContent.
 */
(function () {
  const P = window.IonPanel;
  const { els, t } = P;

  function fieldValue(main, sub) {
    const wrap = P.el('span');
    wrap.appendChild(P.el('span', null, main));
    if (sub) wrap.appendChild(P.el('span', 'ion-muted ion-block', sub));
    return wrap;
  }

  function lengthInfo(f) {
    if (!f.count) return null;
    return t('lengthInfo', f.chars, f.px, f.maxPx) + (f.tooLongPx ? ` · ${t('truncatedInSerp')}` : '');
  }

  function canonicalText(c) {
    if (c.status === 'missing') return t('canonicalMissing');
    const label = { self: t('canonicalSelf'), other: t('canonicalOther'), multiple: t('canonicalMultiple', c.list.length) }[c.status];
    return `${label}: ${c.href}`;
  }

  // v1.4.1 (F-15): typy najwyższego poziomu ze schema.org; reszta jako liczba.
  function schemaSummary(s) {
    const main = s.mainTypes || s.types.map((x) => x.type);
    const other = s.types.length - main.length;
    if (!s.types.length) return t('valueMissing');
    return [main.join(', '), other > 0 ? t('schOtherTypes', other) : ''].filter(Boolean).join(' · ');
  }
  P.schemaSummaryText = schemaSummary;

  /*
   * v1.4.3 (D-166): wiersze „Podsumowania” pogrupowane w elementy układu
   * (shared/overviewLayout.js). Każda grupa liczy swoje dane dopiero, gdy jest
   * widoczna — ukryty element nie wykonuje pracy (np. wynik audytu, D-167).
   * [etykieta, wartość (węzeł), zakładka docelowa | null]
   */
  const RATING_KEYS = { good: 'cwvGood', 'needs-improvement': 'cwvNi', poor: 'cwvPoor' };
  const ROWS = {
    audit: () => [['sumAudit', fieldValue(P.auditSummaryText()), 'audit']],
    indexability(a) {
      const http = P.httpFor(a.scan);
      const google = a.indexing.bots.find((b) => b.bot.id === 'googlebot');
      const blocking = google.reasons.filter((r) => r.blocking).map((r) => t(r.msgKey, ...r.params));
      const xRobots = http && http.headers ? http.headers.xRobots.map((g) => (g.ua ? `${g.ua}: ` : '') + g.directives.join(', ')).join(' · ') : null;
      return [
        ['sumIndexability', fieldValue(P.verdictLabel(google, a.indexing.partial), blocking.join(' · ') || null), 'indexing'],
        ['sumHttpStatus', fieldValue(http ? (http.doc.ok ? String(http.doc.status) : t('httpError')) : a.scan.nav && a.scan.nav.responseStatus ? t('sumHttpStatusNav', a.scan.nav.responseStatus) : t('valueNotFetched')), 'http'],
        ['sumXRobots', fieldValue(http ? xRobots || t('valueMissing') : t('valueNotFetched')), 'indexing'],
      ];
    },
    meta(a) {
      const m = a.meta;
      const robots = m.robots.length ? m.robots.map((r) => `${r.name}: ${r.content}`).join(' · ') : t('robotsDefault');
      return [
        ['sumTitle', fieldValue(m.title.text || t('valueMissing'), lengthInfo(m.title)), null],
        ['sumDescription', fieldValue(m.description.text || t('valueMissing'), lengthInfo(m.description)), null],
        ['sumRobots', fieldValue(robots), null],
        ['sumCanonical', fieldValue(canonicalText(m.canonical)), null],
        ['sumLang', fieldValue(m.lang || t('valueMissing')), null],
        ['sumHreflang', fieldValue(String(m.hreflang.length)), null],
      ];
    },
    headings(a) {
      const h = a.headings;
      const firstH1 = h.headings.find((x) => x.level === 1);
      return [
        ['sumH1', fieldValue(String(h.counts[1]), firstH1 ? firstH1.text || t('valueEmpty') : null), 'headings'],
        ['sumHeadings', fieldValue(String(h.total)), 'headings'],
      ];
    },
    quick: (a) => [
      ['sumWords', fieldValue(String(a.scan.words)), null],
      ['sumLinks', fieldValue(t('sumLinksValue', a.links.summary.total, a.links.summary.internal, a.links.summary.external, a.links.summary.uncrawlable, a.links.summary.nofollow)), 'links'],
      ['sumImages', fieldValue(t('sumImagesValue', a.images.summary.total, a.images.summary.noAlt)), 'images'],
    ],
    schema: (a) => [['sumSchema', fieldValue(schemaSummary(a.schema)), 'schema']],
    tech(a) {
      const fw = a.frameworks.length ? a.frameworks.map((f) => f.name).join(', ') : t('frameworksNone');
      return [['sumFrameworks', fieldValue(fw, a.frameworks.map((f) => f.evidence).join(' · ') || null), null]];
    },
    ssr: () => [['sumSsr', fieldValue(P.ssrSummaryText()), 'render']],
    // Nowy w v1.4.3: wynik pomiaru z zakładki Wydajność (bez własnego pomiaru —
    // klik prowadzi do zakładki, która mierzy lokalnie Performance API, D-64).
    cwv() {
      const p = P.perfFor && P.perfFor();
      if (!p) return [['sumCwv', fieldValue(t('sumCwvNone')), 'perf']];
      const m = p.analysis.metrics;
      const text = ['LCP', 'CLS', 'INP'].map((n) => `${n} ${m[n] ? IonSEO.Perf.format(n, m[n].value) + (m[n].rating ? ` (${t(RATING_KEYS[m[n].rating])})` : '') : '—'}`).join(' · ');
      return [['sumCwv', fieldValue(text, t('sumCwvSession')), 'perf']];
    },
  };

  function fillSummary(dl, a, ids) {
    dl.textContent = '';
    for (const id of ids) {
      for (const [key, value, view] of ROWS[id](a)) {
        const dt = P.el('dt', null, t(key));
        const dd = P.el('dd');
        dd.appendChild(value);
        dt.dataset.ovRow = id;
        if (view) {
          // dd = jeden przystanek klawiatury; dt klikalny tylko myszą (bez dublowania Tab)
          dt.classList.add('ion-clickable');
          P.tip(dt, 'tipRowGoto');
          P.tip(dd, 'tipRowGoto');
          dt.addEventListener('click', () => P.switchView(view));
          P.makeClickable(dd, () => P.switchView(view));
          // v1.5.1: nazwa dostępna „Etykieta: wartość” (sama liczba, np. „4”, nic nie mówi czytnikowi).
          dd.setAttribute('aria-label', `${t(key)}: ${dd.textContent.trim()}`);
          for (const n of [dt, dd]) {
            n.dataset.goto = view;
            n.title = t('gotoModule');
          }
        }
        dl.append(dt, dd);
      }
    }
  }

  // Ścieżka jak w wynikach Google: host › segment › segment.
  function serpUrl(url) {
    try {
      const u = new URL(url);
      const parts = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      return [u.hostname].concat(parts).join(' › ');
    } catch {
      return url;
    }
  }

  function renderSerp(a) {
    const box = els.serpPreview;
    box.textContent = '';
    box.appendChild(P.el('div', 'ion-serp-url', serpUrl(a.meta.url)));
    box.appendChild(P.el('div', 'ion-serp-title', a.meta.title.preview || t('valueMissing')));
    box.appendChild(P.el('div', 'ion-serp-desc', a.meta.description.preview || t('serpNoDescription')));
  }

  // ---------- v1.4.3: układ Przeglądu (D-166…D-170) ----------
  const OL = () => IonSEO.OverviewLayout;
  const settingsNow = () => P.state.settings || P.Storage.DEFAULT_SETTINGS;
  P.overviewLayout = () => P.state.ovLayout || OL().defaults();
  P.overviewShows = (id) => OL().isVisible(P.overviewLayout(), settingsNow(), id);

  // Karty „Podsumowania”: pierwsza jest w HTML (#overview-summary, klucz zwijania
  // „summaryTitle” jak dotąd), kolejne powstają, gdy karta rozdzieli wiersze.
  function summaryCard(i) {
    const res = els.overviewResults;
    const cards = [...res.querySelectorAll(':scope > [data-ov-seg="rows"]')];
    if (cards[i]) return cards[i];
    const card = P.el('div', 'ion-card');
    card.dataset.ovSeg = 'rows';
    card.id = `overview-summary-card-${i + 1}`;
    const title = P.el('div', 'ion-card-title', t('summaryTitleCont'));
    title.dataset.str = 'summaryTitleCont';
    const dl = P.el('dl', 'ion-dl ion-wrap-anywhere');
    dl.id = `overview-summary-${i + 1}`;
    card.append(title, dl);
    res.appendChild(card);
    return card;
  }

  // Kolejność i widoczność kart w DOM wg układu i modułów. Zwraca segmenty.
  function applyLayout() {
    const res = els.overviewResults;
    if (!res) return [];
    const vis = OL().visible(P.overviewLayout(), settingsNow());
    const segs = OL().segments(vis);
    const ordered = [];
    let rowsIdx = 0;
    for (const seg of segs) {
      if (seg.kind === 'rows') {
        const card = summaryCard(rowsIdx++);
        card.dataset.ovRows = seg.ids.join(',');
        ordered.push(card);
      } else ordered.push(res.querySelector(`:scope > [data-ov="${seg.id}"]`));
    }
    const rowCards = [...res.querySelectorAll(':scope > [data-ov-seg="rows"]')];
    rowCards.forEach((c, i) => {
      if (i < rowsIdx) return;
      if (i === 0) {
        c.dataset.ovRows = '';
        c.querySelector('dl').textContent = '';
      } else c.remove();
    });
    const all = [...res.querySelectorAll(':scope > [data-ov-seg="rows"], :scope > [data-ov]')];
    for (const c of all) {
      const on = ordered.includes(c);
      if (c.dataset.ov === 'todo') P.show(c, on && !!P.state.analysis);
      else P.show(c, on);
      if (on) delete c.dataset.ovOff;
      else c.dataset.ovOff = '1';
    }
    // Przestawienie tylko przy zmianie kolejności (mniej mutacji DOM).
    const cur = [...res.children].filter((c) => ordered.includes(c));
    if (cur.some((c, i) => c !== ordered[i])) for (const c of ordered) res.appendChild(c);
    P.show(els.overviewEmpty, !vis.length);
    return segs;
  }
  P.applyOverviewLayout = applyLayout;

  function renderRows(a) {
    for (const card of els.overviewResults.querySelectorAll(':scope > [data-ov-seg="rows"]')) {
      const ids = (card.dataset.ovRows || '').split(',').filter(Boolean);
      fillSummary(card.querySelector('dl'), a, ids);
    }
  }

  // D-168: ukryta karta z informacją krytyczną → pasek ostrzeżenia nad kartami.
  function renderCritical(a) {
    const bar = els.overviewCritical;
    if (!bar) return;
    const google = a && a.indexing && a.indexing.bots.find((b) => b.bot.id === 'googlebot');
    const hidden = !P.overviewShows('indexability');
    const critical = !!google && google.verdict !== 'indexable';
    if (hidden && critical) {
      const reasons = google.reasons.filter((r) => r.blocking).map((r) => t(r.msgKey, ...r.params)).join(' · ');
      els.overviewCriticalText.textContent = t('ovCritical', P.verdictLabel(google, a.indexing.partial), reasons, t(OL().byId('indexability').labelKey)).replace(/\s{2,}/g, ' ');
    }
    P.show(bar, hidden && critical);
  }

  P.views.overview = {
    render(a) {
      P.show(els.overviewResults, true);
      applyLayout();
      renderRows(a);
      if (P.overviewShows('serp')) renderSerp(a);
      else els.serpPreview.textContent = '';
      if (P.overviewShows('findings')) P.renderFindings(els.overviewFindings, P.allFindings(a));
      else els.overviewFindings.textContent = '';
      renderCritical(a);
    },
    clear() {
      P.show(els.overviewResults, false);
      for (const dl of els.overviewResults.querySelectorAll(':scope > [data-ov-seg="rows"] dl')) dl.textContent = '';
      els.serpPreview.textContent = '';
      els.overviewFindings.textContent = '';
      if (els.overviewCritical) P.show(els.overviewCritical, false);
    },
  };

  // Odświeżenie po zmianie układu / modułów / danych jednego elementu.
  P.refreshOverview = function refreshOverview() {
    const a = P.state.analysis;
    if (a) P.views.overview.render(a);
    else applyLayout();
    if (P.renderTodo) P.renderTodo(a || null);
    if (editor && !els.overviewCustomize.classList.contains('ion-hidden')) editor.render(P.overviewLayout());
  };
  P.refreshOverviewItem = function refreshOverviewItem(id) {
    if (!P.state.analysis || !P.overviewShows(id)) return false;
    if (OL().byId(id).kind === 'row') renderRows(P.state.analysis);
    return true;
  };

  // ---------- tryb „Dostosuj” ----------
  let editor = null;
  async function setLayout(layout, opts) {
    P.state.ovLayout = OL().normalize(layout);
    lastSaved = JSON.stringify(P.state.ovLayout);
    if (opts && opts.reset) await OL().reset();
    else await OL().save(P.state.ovLayout);
    P.refreshOverview();
  }
  let lastSaved = null;
  P.setOverviewLayout = setLayout;

  P.toggleOverviewCustomize = function toggleOverviewCustomize(open) {
    const card = els.overviewCustomize;
    const want = open === undefined ? card.classList.contains('ion-hidden') : !!open;
    if (want && !editor) {
      editor = IonSEO.OverviewEditor.create({ idPrefix: 'ovp', getSettings: settingsNow, onChange: (l, o) => setLayout(l, o) });
      els.overviewEditor.appendChild(editor.root);
    }
    P.show(card, want);
    els.btnOverviewCustomize.setAttribute('aria-expanded', want ? 'true' : 'false');
    if (want) {
      editor.render(P.overviewLayout());
      const first = editor.root.querySelector('select');
      if (first) first.focus();
    } else els.btnOverviewCustomize.focus();
    return want;
  };
  P.overviewEditor = () => editor;

  async function loadLayout() {
    P.state.ovLayout = await OL().load();
    lastSaved = JSON.stringify(P.state.ovLayout);
  }
  // Zmiana z innej strony rozszerzenia (Ustawienia, druga karta panelu).
  P.onOverviewStorage = async function onOverviewStorage() {
    const next = await OL().load();
    if (JSON.stringify(next) === lastSaved) return false;
    P.state.ovLayout = next;
    lastSaved = JSON.stringify(next);
    P.refreshOverview();
    return true;
  };

  /*
   * v1.4.1 (F-03, D-155): content script zgłasza zmiany title / meta /
   * canonical / H1 / JSON-LD po skanie. Pasek z listą pól i „Analizuj
   * ponownie”; bez automatycznego ponawiania.
   */
  const FIELD_KEYS = { title: 'chgTitle', description: 'chgDescription', canonical: 'chgCanonical', robots: 'chgRobots', h1: 'chgH1', jsonld: 'chgJsonld', hreflang: 'chgHreflang', headings: 'chgHeadings', links: 'chgLinks' };
  P.onPageChanged = function onPageChanged(msg) {
    const st = P.state;
    if (!st.scan || !msg || msg.scannedAt !== st.scan.scannedAt) return false;
    const fields = Array.isArray(msg.fields) ? msg.fields.filter((f) => FIELD_KEYS[f]) : [];
    st.scan.changedAfterScan = fields.length ? fields : null;
    P.showChangedBar(fields);
    return true;
  };
  P.showChangedBar = function showChangedBar(fields) {
    if (!els.changedBar) return;
    const list = fields || [];
    if (list.length) els.changedText.textContent = t('changedAfterScan', list.map((f) => t(FIELD_KEYS[f])).join(', '));
    P.show(els.changedBar, list.length > 0);
  };

  P.bindOverviewEvents = async function bindOverviewEvents() {
    P.bindBusy(els.btnAnalyze, () => P.analyze());
    if (els.btnChangedReanalyze) P.bindBusy(els.btnChangedReanalyze, () => P.analyze());
    P.bindBusy(els.btnOverviewHttp, () => P.runHttpCheck());
    await loadLayout();
    applyLayout();
    els.btnOverviewCustomize.addEventListener('click', () => P.toggleOverviewCustomize());
    els.btnOverviewCustomizeDone.addEventListener('click', () => P.toggleOverviewCustomize(false));
    els.overviewCustomize.addEventListener('keydown', (e) => {
      // Otwarta lista <select> sama konsumuje Escape (zdarzenie nie dociera do strony).
      if (e.key !== 'Escape') return;
      e.preventDefault();
      P.toggleOverviewCustomize(false);
    });
    els.btnOverviewCriticalShow.addEventListener('click', async () => {
      await setLayout(OL().setOn(P.overviewLayout(), 'indexability', true));
      const dd = els.overviewResults.querySelector('dd[data-goto="indexing"]');
      if (dd) dd.focus();
    });
    if (chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes[OL().KEY]) P.onOverviewStorage();
      });
    }
  };
})();
