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

  // [etykieta, wartość (węzeł), zakładka docelowa | null]
  function summaryRows(a) {
    const m = a.meta;
    const h = a.headings;
    const robots = m.robots.length ? m.robots.map((r) => `${r.name}: ${r.content}`).join(' · ') : t('robotsDefault');
    const firstH1 = h.headings.find((x) => x.level === 1);
    const fw = a.frameworks.length ? a.frameworks.map((f) => f.name).join(', ') : t('frameworksNone');
    const http = P.httpFor(a.scan);
    const google = a.indexing.bots.find((b) => b.bot.id === 'googlebot');
    const blocking = google.reasons.filter((r) => r.blocking).map((r) => t(r.msgKey, ...r.params));
    const xRobots = http && http.headers ? http.headers.xRobots.map((g) => (g.ua ? `${g.ua}: ` : '') + g.directives.join(', ')).join(' · ') : null;
    return [
      ['sumAudit', fieldValue(P.auditSummaryText()), 'audit'],
      ['sumIndexability', fieldValue(P.verdictLabel(google, a.indexing.partial), blocking.join(' · ') || null), 'indexing'],
      ['sumHttpStatus', fieldValue(http ? (http.doc.ok ? String(http.doc.status) : t('httpError')) : t('valueNotFetched')), 'http'],
      ['sumXRobots', fieldValue(http ? xRobots || t('valueMissing') : t('valueNotFetched')), 'indexing'],
      ['sumTitle', fieldValue(m.title.text || t('valueMissing'), lengthInfo(m.title)), null],
      ['sumDescription', fieldValue(m.description.text || t('valueMissing'), lengthInfo(m.description)), null],
      ['sumRobots', fieldValue(robots), null],
      ['sumCanonical', fieldValue(canonicalText(m.canonical)), null],
      ['sumLang', fieldValue(m.lang || t('valueMissing')), null],
      ['sumHreflang', fieldValue(String(m.hreflang.length)), null],
      ['sumH1', fieldValue(String(h.counts[1]), firstH1 ? firstH1.text || t('valueEmpty') : null), 'headings'],
      ['sumHeadings', fieldValue(String(h.total)), 'headings'],
      ['sumWords', fieldValue(String(a.scan.words)), null],
      ['sumLinks', fieldValue(t('sumLinksValue', a.links.summary.total, a.links.summary.internal, a.links.summary.external, a.links.summary.uncrawlable, a.links.summary.nofollow)), 'links'],
      ['sumImages', fieldValue(t('sumImagesValue', a.images.summary.total, a.images.summary.noAlt)), 'images'],
      ['sumSchema', fieldValue(a.schema.types.map((x) => x.type).join(', ') || t('valueMissing')), 'schema'],
      ['sumFrameworks', fieldValue(fw, a.frameworks.map((f) => f.evidence).join(' · ') || null), null],
      ['sumSsr', fieldValue(P.ssrSummaryText()), 'render'],
    ];
  }

  function renderSummary(a) {
    const dl = els.overviewSummary;
    dl.textContent = '';
    for (const [key, value, view] of summaryRows(a)) {
      const dt = P.el('dt', null, t(key));
      const dd = P.el('dd');
      dd.appendChild(value);
      if (view) {
        // dd = jeden przystanek klawiatury; dt klikalny tylko myszą (bez dublowania Tab)
        dt.classList.add('ion-clickable');
        dt.addEventListener('click', () => P.switchView(view));
        P.makeClickable(dd, () => P.switchView(view));
        for (const n of [dt, dd]) {
          n.dataset.goto = view;
          n.title = t('gotoModule');
        }
      }
      dl.append(dt, dd);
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

  P.views.overview = {
    render(a) {
      P.show(els.overviewResults, true);
      renderSummary(a);
      renderSerp(a);
      P.renderFindings(els.overviewFindings, P.allFindings(a));
    },
    clear() {
      P.show(els.overviewResults, false);
      els.overviewSummary.textContent = '';
      els.serpPreview.textContent = '';
      els.overviewFindings.textContent = '';
    },
  };

  P.bindOverviewEvents = function bindOverviewEvents() {
    P.bindBusy(els.btnAnalyze, () => P.analyze());
    P.bindBusy(els.btnOverviewHttp, () => P.runHttpCheck());
  };
})();
