/*
 * Ion SEO — karta „Wyniki rozszerzone (walidacja)” w zakładce Schema
 * (F-SCH-02: podstawa v0.5.0 — D-68, pełna walidacja v0.6.0 — S12). Reguły
 * 21 typów + Merchant listing (shared/seo/richResults.js) liczone lokalnie
 * przy każdej analizie z JSON-LD, Microdata i RDFa. Słownik schema.org
 * (shared/seo/schemaorgVocab.js, ~150 KB: typy, domeny, zakresy wartości,
 * enumeracje) wczytujemy LENIWIE dopiero po kliknięciu — plik z paczki, bez
 * sieci. Zgodność z widoczną treścią: blok tekstu z content scriptu
 * (SCAN_TEXT — tylko odczyt DOM, bez żądań) po kliknięciu albo gdy zakładka
 * Treść już go odczytała. „Pokaż na stronie”: element Microdata/RDFa albo
 * bloki, w których widać dane JSON-LD (P.highlight).
 * „Otwórz w Rich Results Test” to wyjątek na kliknięcie (adres → Google).
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state } = P;

  const RRT_URL = 'https://search.google.com/test/rich-results?url=';
  const VOCAB_SRC = '../shared/seo/schemaorgVocab.js';
  const CODE_KEYS = {
    required: 'rrRequired', 'one-of': 'rrOneOf', recommended: 'rrRecommended', 'min-items': 'rrMinItems', date: 'rrDate', duration: 'rrDuration', url: 'rrUrl', 'not-object': 'rrNotObject',
    'vocab-type': 'rrVocabType', 'vocab-prop': 'rrVocabProp', 'vocab-domain': 'rrVocabDomain',
    length: 'rrLength', number: 'rrNumber', integer: 'rrInteger', currency: 'rrCurrency', enum: 'rrEnum', boolean: 'rrBoolean', range: 'rrRange', 'text-for-object': 'rrTextForObject',
    'id-unresolved': 'rrIdUnresolved', 'not-visible': 'rrNotVisible', 'price-not-visible': 'rrPriceNotVisible', 'headline-h1': 'rrHeadlineH1',
    'deprecated-type': 'rrDeprecatedType', 'rating-range': 'rrRatingRange', 'rating-count': 'rrRatingCount', 'self-serving-review': 'rrSelfServing', 'videogame-only': 'rrVideoGameOnly',
  };
  const SEV_RANK = { error: 0, warning: 1, info: 2 };
  P.GROUP_VIEWS.rich = 'schema';

  P.richIssueText = (i) => t(CODE_KEYS[i.code], i.prop, ...i.params);

  // Jedyne dynamiczne <script> w panelu: słownik z paczki (CSP script-src 'self').
  P.loadVocab = function loadVocab() {
    if (IonSEO.SchemaVocab) return Promise.resolve(true);
    return new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = VOCAB_SRC;
      s.onload = () => resolve(!!IonSEO.SchemaVocab);
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
    });
  };

  // Widoczna treść dla zgodności (core.js → RichResults.validate): tylko gdy
  // bloki tekstu są już odczytane dla TEGO skanu (state.text zerowany po analizie).
  P.richVisible = function richVisible(scan) {
    if (!state.text || !Array.isArray(state.text.blocks) || !scan) return null;
    return { blocks: state.text.blocks, headings: scan.headings || [], links: scan.links || [] };
  };

  function nodeIds(n) {
    return n.el && n.source !== 'JSON-LD' ? [n.el] : n.visibleIds || [];
  }

  async function showNode(n) {
    const ids = nodeIds(n);
    if (!ids.length) {
      els.richStatus.textContent = t('richNothingToShow');
      return false;
    }
    const label = t('richHlLabel', n.types.join(', '));
    const res = await P.highlight('rich', ids.slice(0, 200).map((id) => ({ id, label, kind: n.issues.some((i) => i.severity === 'error') ? 'error' : 'info', title: label })));
    els.richStatus.textContent = res && res.ok ? t('richShown', res.shown) : t('highlightFailed');
    if (res && res.ok) await P.scrollToElement(ids[0]);
    return !!(res && res.ok);
  }
  P.richShowNode = showNode;

  function link(text, href) {
    const a = P.el('a', 'ion-muted', text);
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
  }

  P.renderRich = function renderRich(a) {
    const r = a.rich;
    const box = els.schemaRich;
    box.textContent = '';
    P.setToolLink(els.schemaRrt, RRT_URL, a.scan.url); // v1.7.2 (F-08): bez sekretów z zapytania
    els.richMeta.textContent = t('richMeta', IonSEO.RichResults.RULES_REVIEWED, r.rulesVersion, r.vocabVersion ? t('richVocabOn', r.vocabVersion) : t('richVocabOff'), r.visibleChecked ? t('richVisibleOn') : t('richVisibleOff'));
    // v1.4.1 (D-157): ostrzeżenie, gdy przegląd reguł jest starszy niż RULES_STALE_MONTHS.
    if (IonSEO.RichResults.isStale()) box.appendChild(P.el('p', 'ion-finding warning', t('richRulesStale', IonSEO.RichResults.RULES_STALE_MONTHS)));
    P.show(els.btnRichVocab, !r.vocabVersion);
    P.renderFindings(els.richFindings, r.findings);
    if (!r.nodes.length) {
      box.appendChild(P.el('p', 'ion-muted', t('richNone')));
      return;
    }
    const maxRank = SEV_RANK[(els.richFilter && els.richFilter.value) || 'all'] ?? 2;
    for (const n of r.nodes) {
      const card = P.el('div', 'ion-schema-block');
      const head = P.el('div', 'ion-dup-head');
      head.appendChild(P.el('strong', null, n.types.join(', ')));
      head.appendChild(P.el('span', 'ion-badge', `${n.source} #${n.block}`));
      if (n.family && n.family !== n.types[0]) head.appendChild(P.el('span', 'ion-badge', t('richFamily', n.family)));
      for (const pr of n.profiles || []) head.appendChild(P.el('span', 'ion-badge', t('richProfile', pr.rule)));
      const errs = n.issues.filter((i) => i.severity === 'error').length;
      if (n.deprecated) head.appendChild(P.el('span', 'ion-badge warn', t('richDeprecatedBadge')));
      else head.appendChild(P.el('span', `ion-badge ${errs ? 'err' : n.issues.length ? 'warn' : 'ok'}`, errs ? t('richErrors', errs) : n.issues.length ? t('richWarnings', n.issues.length) : t('richValid')));
      card.appendChild(head);
      if (n.deprecated) card.appendChild(P.el('p', 'ion-finding info', t(n.deprecated)));
      if (n.note) card.appendChild(P.el('p', 'ion-finding info', t(n.note)));
      const ul = P.el('ul', 'ion-findings');
      const shown = n.issues.filter((i) => SEV_RANK[i.severity] <= maxRank).sort((x, y) => SEV_RANK[x.severity] - SEV_RANK[y.severity]);
      for (const i of shown) {
        const li = P.el('li', `ion-finding ${i.severity}`);
        li.append(P.severityIcon(i.severity), ` ${P.richIssueText(i)}`);
        ul.appendChild(li);
      }
      card.appendChild(ul);
      const actions = P.el('div', 'ion-actions');
      if (nodeIds(n).length) {
        const btn = P.el('button', 'ion-btn secondary', t('btnRichShow'));
        P.tip(btn, 'tipRichShow');
        btn.type = 'button';
        btn.addEventListener('click', () => showNode(n));
        actions.appendChild(btn);
      }
      if (n.docUrl) actions.appendChild(link(t('richDocs', n.family), n.docUrl));
      for (const pr of n.profiles || []) actions.appendChild(link(t('richDocs', pr.rule), pr.docUrl));
      if (n.rulesDate) actions.appendChild(P.el('span', 'ion-muted', t('richRulesDate', n.rulesDate)));
      card.appendChild(actions);
      box.appendChild(card);
    }
  };

  function valueAt(data, prop) {
    let cur = data;
    for (const part of String(prop || '').split('.')) {
      if (!part || part === '@type') return part === '@type' ? data['@type'] : undefined;
      const m = /^([^[]+)(\[(\d+)\])?$/.exec(part);
      if (!m || !cur || typeof cur !== 'object') return undefined;
      cur = cur[m[1].split('|')[0]];
      if (Array.isArray(cur)) cur = cur[m[3] ? parseInt(m[3], 10) - 1 : 0];
    }
    return cur;
  }

  P.richRows = function richRows() {
    const a = state.analysis;
    if (!a) return [];
    return a.rich.nodes.flatMap((n) =>
      (n.issues.length ? n.issues : [{ severity: '', code: 'valid', prop: '', params: [] }]).map((i) => {
        const v = i.code === 'valid' ? undefined : valueAt(n.data, i.prop);
        return {
          type: n.types.join(', '),
          family: n.family || '',
          rule: i.rule || n.family || '',
          source: `${n.source} #${n.block}`,
          severity: i.severity,
          code: i.code,
          issue: i.code === 'valid' ? t('richValid') : P.richIssueText(i),
          property: i.prop,
          value: v === undefined ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v)).slice(0, 300),
          rulesDate: n.rulesDate || a.rich.rulesDate,
        };
      })
    );
  };

  P.richJson = function richJson(a) {
    const r = a.rich;
    return {
      rulesDate: r.rulesDate, rulesVersion: r.rulesVersion, vocabVersion: r.vocabVersion, visibleChecked: r.visibleChecked, counts: r.counts, idConflicts: r.idConflicts, findings: r.findings,
      nodes: r.nodes.map((n) => ({ types: n.types, family: n.family, profiles: n.profiles, source: n.source, block: n.block, docUrl: n.docUrl, rulesDate: n.rulesDate, deprecated: n.deprecated, issues: n.issues, data: n.data })),
    };
  };

  // Zgodność z widoczną treścią: odczyt bloków tekstu (DOM karty, bez sieci).
  P.richCheckVisible = async function richCheckVisible() {
    if (!state.analysis) return false;
    // v1.5.0 (D-180): jeden przycisk na górze Schema — status przy nim i w karcie wyników rozszerzonych.
    const say = (text) => {
      for (const el of [els.richStatus, els.schemaStatus]) if (el) el.textContent = text;
    };
    say(t('richVisibleRunning'));
    const tx = state.text || (P.scanText ? await P.scanText() : null);
    if (!tx) {
      say(t('richVisibleFailed'));
      return false;
    }
    P.rebuildAnalysis();
    say(t('richVisibleDone'));
    return true;
  };

  P.bindRichEvents = function bindRichEvents() {
    els.btnRichVocab.addEventListener('click', async () => {
      els.richStatus.textContent = t('richVocabLoading');
      const ok = await P.loadVocab();
      els.richStatus.textContent = ok ? t('richVocabLoaded', IonSEO.SchemaVocab.version, Object.keys(IonSEO.SchemaVocab.types).length) : t('richVocabFailed');
      if (ok) P.rebuildAnalysis();
    });
    P.bindBusy(els.btnRichVisible, () => P.richCheckVisible());
    els.richFilter.addEventListener('change', () => state.analysis && P.renderRich(state.analysis));
  };
})();
