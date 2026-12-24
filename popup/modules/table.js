/*
 * Ion SEO — prosta tabela ze stronicowaniem dla zakładek Linki i Obrazy
 * (F-LNK-01: > 5k linków → strony po 100 wierszy). Wartości komórek zawsze
 * przez textContent. Wiersz ma data-el-id (synchronizacja z nakładką), a klik
 * wywołuje onRowClick (zwykle przewinięcie strony do elementu).
 *
 * v1.0.1 (DN-01): kolumna może mieć `role`: 'primary' (linia 1, pogrubiona),
 * 'secondary' (linia 2, skrócona z elipsą, pełna wartość w title), 'badge'
 * (odznaka obok linii 1). Tabela z rolami dostaje klasę `ion-table-list`:
 * w wąskim panelu (< 560 px, CSS) wiersz to 2 linie, pozostałe kolumny są
 * szczegółami po rozwinięciu (klik wiersza / Enter → .ion-row-open, etykieta
 * z data-label). W pełnej karcie ⤢ — zwykła tabela. DOM bez zmian (te same
 * <tr>/<td>), więc eksport, nakładka i testy działają tak samo.
 */
(function () {
  const P = window.IonPanel;
  const { t } = P;

  /*
   * v1.6.0 (U-03, D-199): mała tabela bez stronicowania z rolami DN-01 —
   * w panelu < 560 px wiersz dwuliniowy (linia 1: `primary` pogrubiona +
   * `badge`, linia 2: `secondary` z elipsą), pozostałe kolumny to szczegóły po
   * rozwinięciu wiersza; w pełnej karcie ⤢ zwykła tabela. Słowa nie są łamane
   * w środku (CSS DN-01: nowrap + elipsa; pełny tekst po rozwinięciu).
   * columns: [{ labelKey | label, role?: 'primary'|'secondary'|'badge', cls?, listOnly? }]
   *   listOnly — kolumna tylko w widoku dwuliniowym (zwykle `secondary` sklejone z kilku pól);
   * rows: [{ cells: [tekst | węzeł], cls?, elId?, onClick?, tipKey? }]
   */
  P.listTable = function listTable(columns, rows, opts = {}) {
    const wrap = P.el('div', 'ion-table-wrap');
    const table = P.el('table', `ion-table ion-table-list${opts.cls ? ` ${opts.cls}` : ''}`);
    const cellCls = (c) => [c.cls, c.role ? `ion-r-${c.role}` : 'ion-r-detail', c.listOnly ? 'ion-list-only' : null].filter(Boolean).join(' ');
    const label = (c) => (c.label !== undefined ? c.label : t(c.labelKey));
    const thead = P.el('thead');
    const htr = P.el('tr');
    for (const c of columns) htr.appendChild(P.el('th', cellCls(c), label(c)));
    thead.appendChild(htr);
    const tbody = P.el('tbody');
    for (const r of rows) {
      const tr = P.el('tr', r.cls || null);
      if (r.elId) tr.dataset.elId = r.elId;
      columns.forEach((c, i) => {
        const v = r.cells[i];
        const td = P.el('td', cellCls(c));
        if (v && typeof v === 'object' && v.nodeType) td.appendChild(v);
        else td.textContent = v === null || v === undefined ? '' : String(v);
        td.dataset.label = label(c);
        if (c.role === 'secondary' && td.textContent) td.title = td.textContent;
        tr.appendChild(td);
      });
      const toggle = () => {
        const open = !tr.classList.contains('ion-row-open');
        tr.classList.toggle('ion-row-open', open);
        tr.setAttribute('aria-expanded', open ? 'true' : 'false');
      };
      // Wiersz z linkiem w środku (np. dokumentacja bota) nie jest klikalny jako całość — rozwija go przycisk ▸ po lewej.
      const hasLink = r.cells.some((v) => v && v.nodeType && v.querySelector && v.querySelector('a[href]'));
      if (r.onClick) {
        P.makeClickable(tr, (e) => {
          if (e && e.target && e.target.closest && e.target.closest('a[href]')) return;
          toggle();
          r.onClick(r, e);
        }, r.tipKey || 'tipRowScroll');
        tr.setAttribute('aria-expanded', 'false');
      } else if (!hasLink) {
        P.makeClickable(tr, toggle, 'tipRowExpand');
        tr.setAttribute('aria-expanded', 'false');
      } else {
        const first = tr.querySelector('td.ion-r-primary') || tr.firstChild;
        const btn = P.el('button', 'ion-row-expand', '');
        btn.type = 'button';
        btn.setAttribute('aria-expanded', 'false');
        btn.setAttribute('aria-label', t('rowExpandLabel'));
        P.tip(btn, 'tipRowExpand');
        btn.addEventListener('click', () => {
          toggle();
          btn.setAttribute('aria-expanded', tr.classList.contains('ion-row-open') ? 'true' : 'false');
        });
        first.insertBefore(btn, first.firstChild);
      }
      tbody.appendChild(tr);
    }
    table.append(thead, tbody);
    wrap.appendChild(table);
    return wrap;
  };

  P.createTable = function createTable({ container, columns, rowId, onRowClick, pageSize = 100, rowClass }) {
    let rows = [];
    let page = 0;
    container.textContent = '';
    const wrap = P.el('div', 'ion-table-wrap');
    const listy = columns.some((c) => c.role);
    const table = P.el('table', `ion-table${listy ? ' ion-table-list' : ''}`);
    const thead = P.el('thead');
    const htr = P.el('tr');
    const cellCls = (c) => [c.cls, c.role ? `ion-r-${c.role}` : listy ? 'ion-r-detail' : null, c.listOnly ? 'ion-list-only' : null].filter(Boolean).join(' ') || null;
    for (const c of columns) htr.appendChild(P.el('th', cellCls(c), t(c.labelKey)));
    thead.appendChild(htr);
    const tbody = P.el('tbody');
    table.append(thead, tbody);
    wrap.appendChild(table);
    const pager = P.el('div', 'ion-pager');
    const prev = P.el('button', 'ion-btn secondary', t('pagerPrev'));
    P.tip(prev, 'tipPagerPrev');
    const info = P.el('span', 'ion-muted');
    const next = P.el('button', 'ion-btn secondary', t('pagerNext'));
    P.tip(next, 'tipPagerNext');
    prev.type = next.type = 'button';
    pager.append(prev, info, next);
    const empty = P.el('p', 'ion-muted ion-hidden', t('tableEmpty'));
    // v1.6.3 (WU-16, WU-08): w trybie listy (panel < 560 px) strona tabeli startuje od 30 wierszy i „Pokaż więcej” dokłada kolejne
    // 30 — długie zadania renderowania nie zamrażają panelu, a przewijanie jest krótsze (Linki: 10 870 px przy 400 px).
    const more = P.el('button', 'ion-btn secondary ion-show-more ion-hidden');
    more.type = 'button';
    P.tip(more, 'tipTableShowMore');
    container.append(empty, wrap, more, pager);
    const LIST_STEP = 30;
    let shown = LIST_STEP;
    const listMode = () => listy && typeof window !== 'undefined' && window.innerWidth < 560;

    function render() {
      const pages = Math.max(1, Math.ceil(rows.length / pageSize));
      page = Math.min(page, pages - 1);
      tbody.textContent = '';
      const start = page * pageSize;
      const pageRows = rows.slice(start, start + pageSize);
      const limit = listMode() ? Math.min(Math.max(shown, LIST_STEP), pageRows.length) : pageRows.length;
      for (const row of pageRows.slice(0, limit)) {
        const tr = P.el('tr');
        const id = rowId ? rowId(row) : null;
        if (id) tr.dataset.elId = id;
        if (rowClass) {
          const cls = rowClass(row);
          if (cls) tr.className = cls;
        }
        for (const c of columns) {
          const v = c.value(row);
          const td = P.el('td', cellCls(c), v === null || v === undefined ? '' : v);
          if (listy) {
            td.dataset.label = t(c.labelKey);
            if (c.role === 'secondary' && td.textContent) td.title = td.textContent;
          }
          tr.appendChild(td);
        }
        const toggle = () => {
          if (!listy) return;
          const open = !tr.classList.contains('ion-row-open');
          tr.classList.toggle('ion-row-open', open);
          tr.setAttribute('aria-expanded', open ? 'true' : 'false');
        };
        if (onRowClick) {
          tr.title = t('rowScrollToElement');
          P.makeClickable(tr, () => {
            toggle();
            onRowClick(row);
          });
        } else if (listy) {
          P.makeClickable(tr, toggle, 'tipRowExpand');
        }
        if (listy) tr.setAttribute('aria-expanded', 'false');
        tbody.appendChild(tr);
      }
      P.show(empty, !rows.length);
      P.show(wrap, !!rows.length);
      P.show(pager, rows.length > pageSize);
      P.show(more, limit < pageRows.length);
      if (limit < pageRows.length) more.textContent = t('tableShowMore', pageRows.length - limit);
      info.textContent = t('pagerInfo', rows.length ? start + 1 : 0, Math.min(start + limit, rows.length), rows.length);
      prev.disabled = page === 0;
      next.disabled = page >= pages - 1;
    }

    prev.addEventListener('click', () => {
      page--;
      shown = LIST_STEP;
      render();
    });
    next.addEventListener('click', () => {
      page++;
      shown = LIST_STEP;
      render();
    });
    more.addEventListener('click', () => {
      shown += LIST_STEP;
      render();
    });

    return {
      setRows(list) {
        rows = list || [];
        page = 0;
        shown = LIST_STEP;
        render();
      },
      // Przejście na stronę z wierszem o danym id (klik w etykietę na stronie).
      reveal(id) {
        const i = rows.findIndex((r) => rowId && rowId(r) === id);
        if (i < 0) return false;
        page = Math.floor(i / pageSize);
        shown = Math.max(LIST_STEP, Math.ceil(((i % pageSize) + 1) / LIST_STEP) * LIST_STEP);
        render();
        return true;
      },
    };
  };
})();
