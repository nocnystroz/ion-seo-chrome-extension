/*
 * Ion SEO — zakładka „Nagłówki” (F-HDR-01…03): liczniki H1–H6, problemy,
 * drzewo nagłówków, podświetlenie na stronie z synchronizacją lista ↔ strona
 * (klik w wiersz → przewinięcie strony; klik w etykietę na stronie →
 * przewinięcie listy) i kopiowanie title/description/H1–H6 (Markdown, TSV).
 */
(function () {
  const P = window.IonPanel;
  const { els, t } = P;
  const IonSEO = window.IonSEO;

  P.GROUP_VIEWS.headings = 'headings';

  const ISSUE_KEYS = {
    skip: 'issueSkip',
    empty: 'issueEmpty',
    hidden: 'issueHidden',
    'img-no-alt': 'issueImgNoAlt',
    long: 'issueLong',
  };

  function headingText(h) {
    if (h.text) return h.text;
    if (h.imgOnly) return `🖼 ${h.imgAlt || t('valueNoAlt')}`;
    return t('valueEmpty');
  }

  // DN-03 (v1.0.1): na dużej stronie (> 150 nagłówków) poddrzewa od H2 w dół
  // zwinięte — przycisk „+N” rozwija; klik w etykietę na stronie rozwija przodków.
  const COLLAPSE_ABOVE = 150;
  let collapse = false;
  const countAll = (node) => node.children.reduce((n, c) => n + 1 + countAll(c), 0);

  function renderNode(node, byId) {
    const h = byId.get(node.id);
    const li = P.el('li', `ion-hrow lvl${h.level}`);
    li.dataset.elId = h.id;
    const row = P.el('div', 'ion-hline');
    row.title = t('rowScrollToElement');
    row.appendChild(P.el('span', `ion-htag h${h.level}`, `H${h.level}`));
    row.appendChild(P.el('span', h.text ? 'ion-htext' : 'ion-htext ion-muted', headingText(h)));
    for (const issue of h.issues) row.appendChild(P.el('span', 'ion-badge warn', t(ISSUE_KEYS[issue])));
    if (h.inShadow) row.appendChild(P.el('span', 'ion-badge', 'shadow'));
    const origin = P.ssrBadge(h.id); // F-HDR-04: pochodzenie SSR/CSR (po analizie SSR vs CSR)
    if (origin) row.appendChild(origin);
    P.makeClickable(row, () => P.scrollToElement(h.id), 'tipRowScroll');
    li.appendChild(row);
    if (node.children.length) {
      const ul = P.el('ul');
      for (const c of node.children) ul.appendChild(renderNode(c, byId));
      if (collapse && h.level >= 2) {
        const n = countAll(node);
        const btn = P.el('button', 'ion-htoggle', `+${n}`);
        btn.type = 'button';
        btn.setAttribute('aria-expanded', 'false');
        btn.setAttribute('aria-label', t('headingsToggle', n));
        P.tip(btn, 'tipHeadingsToggle');
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const open = btn.getAttribute('aria-expanded') !== 'true';
          P.show(ul, open);
          btn.setAttribute('aria-expanded', open ? 'true' : 'false');
          btn.textContent = open ? '−' : `+${n}`;
        });
        btn.addEventListener('keydown', (e) => e.stopPropagation());
        row.insertBefore(btn, row.firstChild);
        P.show(ul, false);
      }
      li.appendChild(ul);
    }
    return li;
  }

  function highlightItems(a) {
    return P.part(a, 'headings').headings.map((h) => ({ id: h.id, label: `H${h.level}`, kind: `h${h.level}`, title: `H${h.level}: ${headingText(h)}` }));
  }

  function setToggle(on) {
    els.btnHeadingsHighlight.textContent = on ? t('btnHighlightOff') : t('btnHighlightOn');
    els.btnHeadingsHighlight.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  async function toggleHighlight() {
    const a = P.state.analysis;
    if (!a) return;
    if (P.state.highlighted === 'headings') {
      await P.clearHighlight();
      return;
    }
    const res = await P.highlight('headings', highlightItems(a));
    els.headingsStatus.textContent = res && res.ok ? t('highlightShown', res.shown) : t('highlightFailed');
  }

  P.views.headings = {
    render(a) {
      const H = P.part(a, 'headings');
      P.show(els.headingsResults, true);
      P.show(els.headingsPlaceholder, false);
      els.headingsCounts.textContent = '';
      for (let lvl = 1; lvl <= 6; lvl++) {
        els.headingsCounts.appendChild(P.el('span', `ion-chip h${lvl}${H.counts[lvl] ? '' : ' zero'}`, `H${lvl}: ${H.counts[lvl]}`));
      }
      P.renderFindings(els.headingsFindings, H.findings);
      els.headingsTree.textContent = '';
      const byId = new Map(H.headings.map((h) => [h.id, h]));
      collapse = H.total > COLLAPSE_ABOVE;
      for (const node of H.tree) els.headingsTree.appendChild(renderNode(node, byId));
      P.show(els.headingsEmpty, !H.total);
      els.headingsTruncated.textContent = a.scan.truncated.headings ? t('truncatedList', H.total) : '';
      els.headingsStatus.textContent = '';
    },
    clear() {
      P.show(els.headingsResults, false);
      P.show(els.headingsPlaceholder, true);
      els.headingsTree.textContent = '';
      els.headingsFindings.textContent = '';
    },
    onHighlight: (group) => setToggle(group === 'headings'),
    // Klik w etykietę H na stronie → rozwiń zwinięte poddrzewa nad wierszem.
    reveal(id) {
      const li = [...els.headingsTree.querySelectorAll('li[data-el-id]')].find((n) => n.dataset.elId === id);
      for (let ul = li && li.parentElement; ul && ul !== els.headingsTree; ul = ul.parentElement) {
        if (ul.tagName === 'UL' && ul.classList.contains('ion-hidden')) {
          P.show(ul, true);
          const btn = ul.parentElement.querySelector(':scope > .ion-hline > .ion-htoggle');
          if (btn) {
            btn.setAttribute('aria-expanded', 'true');
            btn.textContent = '−';
          }
        }
      }
      return !!li;
    },
  };

  function copy(format) {
    const a = P.state.analysis;
    if (!a) return;
    const opts = { title: a.meta.title.text, description: a.meta.description.text };
    const text = format === 'md' ? IonSEO.Headings.toMarkdown(P.part(a, 'headings').headings, opts) : IonSEO.Headings.toTsv(P.part(a, 'headings').headings, opts);
    return P.copyText(text, els.headingsStatus);
  }

  P.bindHeadingsEvents = function bindHeadingsEvents() {
    els.btnHeadingsHighlight.addEventListener('click', toggleHighlight);
    els.btnHeadingsCopyMd.addEventListener('click', () => copy('md'));
    els.btnHeadingsCopyTsv.addEventListener('click', () => copy('tsv'));
  };
})();
