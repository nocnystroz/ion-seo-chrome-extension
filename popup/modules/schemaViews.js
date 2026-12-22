/*
 * Ion SEO — dane strukturalne „po ludzku” w zakładce Schema (v1.0.1):
 *  F-SCH-04 przełącznik Karty · Drzewo · Kod (stan w storage.local
 *    `ionseo_schema_view`) i czytelne karty encji wg typu;
 *  F-SCH-05 makieta „jak może wyglądać w Google” + status z walidatora;
 *  F-SCH-06 graf powiązań @id jako mały własny SVG;
 *  F-SCH-07 zgodność z widoczną treścią prostym językiem + podsumowanie.
 * Model: shared/seo/schemaView.js. Dane strony WYŁĄCZNIE przez textContent;
 * obrazy z danych strukturalnych dopiero po kliknięciu (P.loadImageOnClick, D-23).
 */
(function () {
  const P = window.IonPanel;
  const IonSEO = window.IonSEO;
  const { els, t, state } = P;

  const VIEW_KEY = 'ionseo_schema_view';
  const VIEWS = ['cards', 'tree', 'code'];
  const SVG = 'http://www.w3.org/2000/svg';
  const STATUS = {
    ok: ['✔', 'schStatusOk', 'ok'],
    warn: ['⚠', 'schStatusWarn', 'warn'],
    error: ['✖', 'schStatusError', 'err'],
    deprecated: ['ⓘ', 'schStatusDeprecated', 'warn'],
    none: ['·', 'schStatusNone', ''],
  };
  const LIST_TITLES = { faq: 'schListFaq', steps: 'schListSteps', crumbs: 'schListCrumbs', ingredients: 'schListIngredients', hours: 'schListHours' };
  const CMP_CLS = { ok: 'info', dom: 'info', unchecked: 'info', mismatch: 'warning', missing: 'warning' };
  const CMP_ICON = { ok: ['✔', 'schCmpStateOk'], dom: ['✔', 'schCmpStateOk'], unchecked: ['…', 'schCmpStateUnchecked'], mismatch: ['⚠', 'schCmpStateMismatch'], missing: ['⚠', 'schCmpStateMissing'] };

  let view = 'cards';
  let entities = [];
  const SV = () => IonSEO.SchemaView;

  const valueText = (v) => (v && typeof v === 'object' ? t(v.key, ...(v.params || [])) : String(v || ''));

  function setView(next, save) {
    view = VIEWS.includes(next) ? next : 'cards';
    for (const b of document.querySelectorAll('#schema-view-switch [data-schema-view]')) b.setAttribute('aria-pressed', b.dataset.schemaView === view ? 'true' : 'false');
    for (const pane of document.querySelectorAll('#view-schema .ion-sch-pane')) P.show(pane, pane.dataset.pane === view);
    if (save && chrome.storage && chrome.storage.local) chrome.storage.local.set({ [VIEW_KEY]: view });
  }

  function statusBadge(st) {
    const [icon, key, cls] = STATUS[st] || STATUS.none;
    const b = P.statusIcon(icon, t(key), `ion-badge ${cls}`);
    b.appendChild(P.el('span', null, ` ${t(key)}`));
    return b;
  }

  // ---------- podsumowanie (F-SCH-07) ----------
  function renderSummary(a) {
    const s = SV().summary(entities, a.rich);
    els.schemaSummary.textContent = '';
    if (!entities.length) {
      els.schemaSummary.appendChild(P.el('p', 'ion-muted', t('schSummaryNone')));
      return;
    }
    els.schemaSummary.appendChild(P.el('p', s.errors ? 'ion-finding error' : s.warnings ? 'ion-finding warning' : 'ion-finding info', t('schSummary', s.entities, s.eligible, s.errors, s.warnings)));
  }

  // ---------- makieta wyniku w Google (F-SCH-05) ----------
  // Gwiazdki zaokrąglone do całych (połówki nie mają pewnego glifu we wszystkich fontach).
  function stars(n) {
    const full = Math.max(0, Math.min(5, Math.round(n)));
    return '★'.repeat(full) + '☆'.repeat(5 - full);
  }

  function serpPath(url) {
    try {
      const u = new URL(url);
      return [u.hostname].concat(u.pathname.split('/').filter(Boolean).map((x) => decodeURIComponent(x))).join(' › ');
    } catch {
      return url || (state.scan ? state.scan.url : '');
    }
  }

  function mock(c, e, a) {
    const m = c.mock;
    if (!m) return null;
    const box = P.el('div', 'ion-sch-mock');
    box.appendChild(P.el('div', 'ion-sch-mock-label', t('schMockTitle')));
    const serp = P.el('div', 'ion-serp ion-sch-serp');
    const url = m.url || (a.scan && a.scan.url) || '';
    serp.appendChild(P.el('div', 'ion-serp-url', m.kind === 'breadcrumb' && m.crumbs.length ? [serpPath(url).split(' › ')[0]].concat(m.crumbs).join(' › ') : serpPath(url)));
    serp.appendChild(P.el('div', 'ion-serp-title', m.title || (a.meta && a.meta.title.text) || t('valueMissing')));
    const line = (text) => text && serp.appendChild(P.el('div', 'ion-sch-serp-rich', text));
    if (m.kind === 'product' || m.kind === 'recipe') {
      const parts = [];
      if (m.rating) parts.push(`${stars(m.rating.stars)} ${t('schRatingValue', m.rating.value, m.rating.best)}${m.rating.count ? ` · ${t('schRatingCount', m.rating.count)}` : ''}`);
      if (m.price) parts.push(m.price);
      if (m.availKey) parts.push(t(m.availKey));
      if (m.time) parts.push(valueText(m.time));
      line(parts.join(' · '));
    } else if (m.kind === 'article') line([m.date, m.author].filter(Boolean).join(' — '));
    else if (m.kind === 'event') line([m.date, m.place].filter(Boolean).join(' · '));
    else if (m.kind === 'job') line([m.org, m.place].filter(Boolean).join(' · '));
    else if (m.kind === 'faq') for (const q of m.faq) serp.appendChild(P.el('div', 'ion-sch-serp-faq', `${q} ⌄`));
    box.appendChild(serp);
    const note = P.el('p', 'ion-muted');
    note.textContent = t('schMockDisclaimer', (e.rich && e.rich.rulesDate) || a.rich.rulesDate);
    box.appendChild(note);
    return box;
  }

  // ---------- zgodność z treścią (F-SCH-07) ----------
  async function showOnPage(ids, label, statusEl) {
    if (!ids.length) {
      statusEl.textContent = t('richNothingToShow');
      return false;
    }
    const res = await P.highlight('rich', ids.slice(0, 200).map((id) => ({ id, label, kind: 'info', title: label })));
    statusEl.textContent = res && res.ok ? t('richShown', res.shown) : t('highlightFailed');
    if (res && res.ok) await P.scrollToElement(ids[0]);
    return !!(res && res.ok);
  }

  function compliance(e, a, card) {
    const wrap = P.el('div', 'ion-sch-cmp');
    wrap.appendChild(P.el('div', 'ion-sch-sub', t('schCmpTitle')));
    const ul = P.el('ul', 'ion-findings');
    const status = P.el('p', 'ion-muted');
    status.setAttribute('role', 'status');
    for (const c of SV().compliance(e, a.rich)) {
      const li = P.el('li', `ion-finding ${CMP_CLS[c.status]}`);
      const [icon, key] = CMP_ICON[c.status];
      li.append(P.statusIcon(icon, t(key)), ` ${t(c.msgKey, ...c.params)}`);
      if (c.elementIds.length) {
        const btn = P.el('button', 'ion-btn secondary ion-btn-small', t('btnRichShow'));
        P.tip(btn, 'tipRichShow');
        btn.type = 'button';
        btn.addEventListener('click', () => showOnPage(c.elementIds, t('richHlLabel', e.types.join(', ')), status));
        li.append(' ', btn);
      }
      // v1.5.0 (D-180): bez przycisku w każdej karcie — jeden „Sprawdź zgodność z treścią” na górze widoku.
      ul.appendChild(li);
    }
    wrap.append(ul, status);
    card.appendChild(wrap);
  }

  // ---------- karta encji (F-SCH-04) ----------
  function field(dl, label, value) {
    dl.append(P.el('dt', null, label), P.el('dd', 'ion-wrap-anywhere', value));
  }

  function entityCard(e, a, index) {
    const c = SV().card(e, index);
    const st = SV().status(e.rich);
    const card = P.el('div', 'ion-card ion-sch-card');
    card.dataset.entity = e.key;
    const head = P.el('div', 'ion-dup-head');
    head.appendChild(P.el('strong', null, e.types.join(', ') || '—'));
    head.appendChild(P.el('span', 'ion-badge', `${e.source} #${e.block}`));
    head.appendChild(statusBadge(st));
    card.appendChild(head);
    if (c.title) card.appendChild(P.el('div', 'ion-sch-title', c.title));
    if (c.subtitle) card.appendChild(P.el('div', 'ion-muted', c.subtitle));
    if (c.rating) {
      const r = P.el('div', 'ion-sch-rating');
      const s = P.el('span', 'ion-sch-stars', stars(c.rating.stars));
      s.setAttribute('aria-hidden', 'true');
      r.append(s, ` ${t('schRatingValue', c.rating.value, c.rating.best)}${c.rating.count ? ` · ${t('schRatingCount', c.rating.count)}` : ''}`);
      card.appendChild(r);
    }
    if (c.image) {
      const box = P.el('div', 'ion-sch-img');
      const info = P.el('span', 'ion-muted ion-wrap-anywhere', t('schImageNotLoaded', c.image));
      const btn = P.el('button', 'ion-btn secondary ion-btn-small', t('schLoadImage'));
      P.tip(btn, 'tipLoadImage');
      btn.type = 'button';
      btn.addEventListener('click', () => {
        btn.disabled = true;
        P.loadImageOnClick(c.image, (img) => {
          box.textContent = '';
          box.appendChild(img);
        }, () => {
          info.textContent = t('ogImageError');
          btn.disabled = false;
        });
      });
      box.append(info, btn);
      card.appendChild(box);
    }
    if (c.fields.length) {
      const dl = P.el('dl', 'ion-dl');
      for (const f of c.fields) field(dl, f.labelKey ? t(f.labelKey) : f.label, f.valueKey ? t(f.valueKey) : valueText(f.value));
      card.appendChild(dl);
    }
    if (c.target) card.appendChild(P.el('p', 'ion-muted ion-wrap-anywhere', t('schSearchTarget', c.target)));
    if (c.list && c.list.items.length) {
      card.appendChild(P.el('div', 'ion-sch-sub', t(LIST_TITLES[c.list.kind])));
      if (c.list.kind === 'faq') {
        for (const it of c.list.items) {
          const d = P.el('details', 'ion-sch-faq');
          d.append(P.el('summary', null, it.title || t('valueEmpty')), P.el('p', null, it.text || t('valueEmpty')));
          card.appendChild(d);
        }
      } else if (c.list.kind === 'crumbs') {
        card.appendChild(P.el('p', 'ion-sch-crumbs', c.list.items.map((x) => x.title || '—').join(' › ')));
      } else {
        const ol = P.el(c.list.kind === 'steps' ? 'ol' : 'ul', 'ion-plain-list ion-sch-list');
        for (const it of c.list.items) {
          const li = P.el('li', null, it.title || '—');
          if (it.text) li.appendChild(P.el('span', 'ion-muted ion-block', it.text));
          ol.appendChild(li);
        }
        card.appendChild(ol);
      }
    }
    if (c.sameAs.length) {
      const p = P.el('p', 'ion-sch-sameas');
      p.appendChild(P.el('span', 'ion-muted', `${t('schFSameAs')}: `));
      for (const s of c.sameAs) {
        const link = P.el('a', 'ion-chip', s.host);
        link.href = s.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.title = s.url;
        p.appendChild(link);
      }
      card.appendChild(p);
    }
    const m = mock(c, e, a);
    if (m) card.appendChild(m);
    compliance(e, a, card);
    const actions = P.el('div', 'ion-actions');
    const copy = P.el('button', 'ion-btn secondary ion-btn-small', t('schCopyJsonld'));
    P.tip(copy, 'tipCopyJsonld');
    copy.type = 'button';
    copy.addEventListener('click', () => P.copyText(JSON.stringify(Object.assign({ '@context': 'https://schema.org' }, e.data), null, 2), els.schemaStatus));
    actions.appendChild(copy);
    if (e.rich && e.rich.docUrl) {
      const doc = P.el('a', 'ion-muted', t('richDocs', e.rich.family));
      doc.href = e.rich.docUrl;
      doc.target = '_blank';
      doc.rel = 'noopener noreferrer';
      actions.appendChild(doc);
    }
    card.appendChild(actions);
    return card;
  }

  function renderCards(a) {
    const box = els.schemaCards;
    box.textContent = '';
    if (!entities.length) {
      box.appendChild(P.el('p', 'ion-muted ion-card', t('findSchemaNone')));
      return;
    }
    const index = SV().buildIndex(a.schema);
    for (const e of entities) box.appendChild(entityCard(e, a, index));
  }

  // Encja z grafu → jej karta (po @id albo typie i nazwie).
  function cardFor(node) {
    const e = entities.find((x) => (typeof x.data['@id'] === 'string' && x.data['@id'] === node.id)) || entities.find((x) => x.types.join(',') === node.types.join(',') && (!node.label || SV().card(x, null).title === node.label));
    return e ? [...els.schemaCards.querySelectorAll('[data-entity]')].find((n) => n.dataset.entity === e.key) || null : null;
  }

  function revealCard(node) {
    const c = cardFor(node);
    if (!c) return false;
    if (c.scrollIntoView) c.scrollIntoView({ block: 'start' });
    c.classList.remove('ion-flash');
    void c.offsetWidth;
    c.classList.add('ion-flash');
    return true;
  }
  P.schemaRevealNode = revealCard;

  // ---------- graf encji (F-SCH-06) ----------
  function svgEl(name, attrs) {
    const n = document.createElementNS(SVG, name);
    for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, String(v));
    return n;
  }

  function clipText(s, n) {
    s = String(s || '');
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
  }

  function renderGraph(a) {
    const g = SV().graph(a.schema);
    els.schemaGraph.textContent = '';
    els.schemaGraphNotes.textContent = '';
    if (!g.nodes.length) {
      els.schemaGraph.appendChild(P.el('p', 'ion-muted', t('schGraphNone')));
      return g;
    }
    const W = 150;
    const H = 46;
    const GX = 20;
    const GY = 40;
    const levels = new Map();
    for (const n of g.nodes) levels.set(n.level, (levels.get(n.level) || []).concat(n));
    const order = [...levels.keys()].sort((x, y) => x - y);
    const cols = Math.max(...[...levels.values()].map((l) => l.length));
    const width = cols * (W + GX) + GX;
    const height = order.length * (H + GY) + GY - 10;
    const pos = new Map();
    order.forEach((lv, row) => {
      const list = levels.get(lv);
      const off = (width - list.length * (W + GX) + GX) / 2;
      list.forEach((n, i) => pos.set(n.id, { x: off + i * (W + GX), y: GY / 2 + row * (H + GY) }));
    });
    // v1.4.1 (U-01): szerokość = szerokość karty, najmniej 70% naturalnej (czytelny tekst),
    // najwięcej 100%; węższa karta → przewijanie w .ion-sch-graph, nie całego panelu.
    const svg = svgEl('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', class: 'ion-sch-svg' });
    svg.style.width = '100%';
    svg.style.minWidth = `${Math.round(width * 0.7)}px`;
    svg.style.maxWidth = `${width}px`;
    svg.appendChild(svgEl('title')).textContent = t('schGraphAria', g.nodes.length, g.edges.length);
    const defs = svgEl('defs');
    const marker = svgEl('marker', { id: 'ion-sch-arrow', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse' });
    marker.appendChild(svgEl('path', { d: 'M0,0 L10,5 L0,10 z', class: 'ion-sch-arrowhead' }));
    defs.appendChild(marker);
    svg.appendChild(defs);
    for (const e of g.edges) {
      const p1 = pos.get(e.from);
      const p2 = pos.get(e.to);
      if (!p1 || !p2) continue;
      const down = p2.y >= p1.y;
      const x1 = p1.x + W / 2;
      const y1 = down ? p1.y + H : p1.y;
      const x2 = p2.x + W / 2;
      const y2 = down ? p2.y : p2.y + H;
      svg.appendChild(svgEl('line', { x1, y1, x2, y2, class: 'ion-sch-edge', 'marker-end': 'url(#ion-sch-arrow)' }));
      const lbl = svgEl('text', { x: (x1 + x2) / 2 + 3, y: (y1 + y2) / 2, class: 'ion-sch-edge-label' });
      lbl.textContent = clipText(e.prop, 18);
      svg.appendChild(lbl);
    }
    for (const n of g.nodes) {
      const p = pos.get(n.id);
      const grp = svgEl('g', { class: `ion-sch-node${n.main ? ' main' : ''}${n.orphan ? ' orphan' : ''}`, tabindex: 0, role: 'button', 'data-node-id': n.id });
      grp.setAttribute('aria-label', t('schGraphNodeAria', n.types.join(', ') || '—', n.label || n.id));
      grp.appendChild(svgEl('rect', { x: p.x, y: p.y, width: W, height: H, rx: 6 }));
      const t1 = svgEl('text', { x: p.x + 8, y: p.y + 18, class: 'ion-sch-node-type' });
      t1.textContent = clipText((n.main ? '★ ' : '') + (n.types.join(', ') || '—'), 22);
      const t2 = svgEl('text', { x: p.x + 8, y: p.y + 35, class: 'ion-sch-node-label' });
      t2.textContent = clipText(n.label || (n.noId ? t('schGraphNoId') : n.id), 24);
      grp.append(t1, t2);
      // v1.5.1 (D-191): zamiast <title> (natywna podpowiedź SVG) — podpowiedź wtyczki.
      P.tip(grp, 'tipSchNode', `${n.types.join(', ') || '—'} — ${n.noId ? t('schGraphNoId') : n.id}`);
      const go = (ev) => {
        if (ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
        if (ev.type === 'keydown') ev.preventDefault();
        revealCard(n);
      };
      grp.addEventListener('click', go);
      grp.addEventListener('keydown', go);
      svg.appendChild(grp);
    }
    els.schemaGraph.appendChild(svg);
    const notes = [];
    if (g.main) notes.push(['info', t('schGraphMain', (g.nodes.find((n) => n.main) || {}).types.join(', '))]);
    for (const n of g.nodes.filter((x) => x.orphan)) notes.push(['warning', t('schGraphOrphan', n.types.join(', ') || '—', n.label || n.id)]);
    for (const c of g.cycles) notes.push(['warning', t('schGraphCycle', c.join(' → '))]);
    for (const u of g.unresolved.slice(0, 20)) notes.push(['warning', t('schGraphUnresolved', u.id, u.prop)]);
    if (g.noIdCount) notes.push(['info', t('schGraphNoIdCount', g.noIdCount)]);
    if (g.truncated) notes.push(['info', t('schGraphTruncated', SV().MAX_GRAPH)]);
    const ul = P.el('ul', 'ion-findings');
    for (const [sev, text] of notes) {
      const li = P.el('li', `ion-finding ${sev}`);
      li.append(P.severityIcon(sev), ` ${text}`);
      ul.appendChild(li);
    }
    els.schemaGraphNotes.appendChild(ul);
    return g;
  }

  // ---------- widok Kod ----------
  function renderCode(a) {
    const box = els.schemaCode;
    box.textContent = '';
    const blocks = [];
    for (const b of a.schema.jsonld) blocks.push([`JSON-LD #${b.index}`, b.raw]);
    a.schema.microdata.forEach((it, i) => blocks.push([`Microdata #${i + 1}`, JSON.stringify(IonSEO.Schema.itemToObject(it), null, 2)]));
    a.schema.rdfa.forEach((it, i) => blocks.push([`RDFa #${i + 1}`, JSON.stringify(IonSEO.Schema.itemToObject(it), null, 2)]));
    if (!blocks.length) {
      box.appendChild(P.el('p', 'ion-muted', t('findSchemaNone')));
      return;
    }
    for (const [title, code] of blocks) {
      box.appendChild(P.el('div', 'ion-sch-sub', title));
      box.appendChild(P.el('pre', 'ion-sch-code', code));
      const copy = P.el('button', 'ion-btn secondary ion-btn-small', t('btnCopy'));
      P.tip(copy, 'tipCopyBlock');
      copy.type = 'button';
      copy.addEventListener('click', () => P.copyText(code, els.schemaStatus));
      box.appendChild(copy);
    }
  }

  P.renderSchemaViews = function renderSchemaViews(a) {
    Object.assign(els, {
      schemaSummary: P.qs('#schema-summary'),
      schemaCards: P.qs('#schema-cards'),
      schemaGraph: P.qs('#schema-graph'),
      schemaGraphNotes: P.qs('#schema-graph-notes'),
      schemaCode: P.qs('#schema-code'),
    });
    if (!els.schemaCards) return null;
    entities = SV().entities(a.schema, a.rich);
    renderSummary(a);
    renderCards(a);
    const g = renderGraph(a);
    renderCode(a);
    setView(view, false);
    return { entities, graph: g };
  };

  P.bindSchemaViewEvents = async function bindSchemaViewEvents() {
    for (const b of document.querySelectorAll('#schema-view-switch [data-schema-view]')) b.addEventListener('click', () => setView(b.dataset.schemaView, true));
    const saved = await P.Storage.get(VIEW_KEY, 'cards');
    setView(saved, false);
  };
})();
