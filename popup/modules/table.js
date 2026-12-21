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

  P.createTable = function createTable({ container, columns, rowId, onRowClick, pageSize = 100, rowClass }) {
    let rows = [];
    let page = 0;
    container.textContent = '';
    const wrap = P.el('div', 'ion-table-wrap');
    const listy = columns.some((c) => c.role);
    const table = P.el('table', `ion-table${listy ? ' ion-table-list' : ''}`);
    const thead = P.el('thead');
    const htr = P.el('tr');
    const cellCls = (c) => [c.cls, c.role ? `ion-r-${c.role}` : listy ? 'ion-r-detail' : null].filter(Boolean).join(' ') || null;
    for (const c of columns) htr.appendChild(P.el('th', cellCls(c), t(c.labelKey)));
    thead.appendChild(htr);
    const tbody = P.el('tbody');
    table.append(thead, tbody);
    wrap.appendChild(table);
    const pager = P.el('div', 'ion-pager');
    const prev = P.el('button', 'ion-btn secondary', t('pagerPrev'));
    const info = P.el('span', 'ion-muted');
    const next = P.el('button', 'ion-btn secondary', t('pagerNext'));
    prev.type = next.type = 'button';
    pager.append(prev, info, next);
    const empty = P.el('p', 'ion-muted ion-hidden', t('tableEmpty'));
    container.append(empty, wrap, pager);

    function render() {
      const pages = Math.max(1, Math.ceil(rows.length / pageSize));
      page = Math.min(page, pages - 1);
      tbody.textContent = '';
      const start = page * pageSize;
      for (const row of rows.slice(start, start + pageSize)) {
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
          P.makeClickable(tr, toggle);
        }
        if (listy) tr.setAttribute('aria-expanded', 'false');
        tbody.appendChild(tr);
      }
      P.show(empty, !rows.length);
      P.show(wrap, !!rows.length);
      P.show(pager, rows.length > pageSize);
      info.textContent = t('pagerInfo', rows.length ? start + 1 : 0, Math.min(start + pageSize, rows.length), rows.length);
      prev.disabled = page === 0;
      next.disabled = page >= pages - 1;
    }

    prev.addEventListener('click', () => {
      page--;
      render();
    });
    next.addEventListener('click', () => {
      page++;
      render();
    });

    return {
      setRows(list) {
        rows = list || [];
        page = 0;
        render();
      },
      // Przejście na stronę z wierszem o danym id (klik w etykietę na stronie).
      reveal(id) {
        const i = rows.findIndex((r) => rowId && rowId(r) === id);
        if (i < 0) return false;
        page = Math.floor(i / pageSize);
        render();
        return true;
      },
    };
  };
})();
