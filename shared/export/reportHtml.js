/*
 * Ion SEO — raport HTML do druku / PDF (F-EXP-03). Jeden generator dla
 * strony popup/report.html (podgląd + window.print()) i pliku .html do
 * pobrania (bez skryptów, CSS w <style>). Treść z danych strony trafia
 * WYŁĄCZNIE przez textContent — serializacja DOM sama escapuje znaki.
 *
 * Druk A4 (kryterium 02-ROADMAP: tabele bez ucinania): @page A4, tabele
 * table-layout:fixed + łamanie długich adresów (overflow-wrap:anywhere),
 * wiersze nie dzielą się między strony, nagłówek tabeli powtarza się.
 *
 * data (popup/modules/report.js): { meta:{version, generatedAt, url, title,
 *   lang, fileLabel?}, labels:{…przetłumaczone…}, notice?, score, profileLabel,
 *   categories, rules, summary, findings, sections:[{title, columns, rows, note}] }
 * v1.3.0: ten sam generator dla raportu RODO (popup/modules/privacyTest.js) —
 * bez wyniku audytu, z `notice` (zastrzeżenie „nie porada prawna”).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  const Export = (IonSEO.Export = IonSEO.Export || {});

  const CSS = `
    :root { --ok:#1e8449; --warn:#b9770e; --err:#c0392b; --na:#7f8c8d; --pri:#4338ca; }
    * { box-sizing: border-box; }
    body { font: 12.5px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color:#1d2523; margin:0; background:#fff; }
    .ion-report { max-width: 1000px; margin: 0 auto; padding: 18px 22px 30px; }
    .ion-report h1 { font-size: 20px; margin: 0 0 4px; color: var(--pri); }
    .ion-report h2 { font-size: 15px; margin: 22px 0 6px; border-bottom: 2px solid #e3ebe9; padding-bottom: 3px; break-after: avoid; }
    .ion-report .meta { color:#55605d; margin: 0 0 2px; overflow-wrap:anywhere; }
    .ion-report .score { display:flex; align-items:center; gap:14px; margin: 14px 0; padding: 10px 14px; border:1px solid #d5e2df; border-radius: 8px; break-inside: avoid; }
    .ion-report .score b { font-size: 34px; color: var(--pri); }
    .ion-report table { width:100%; border-collapse: collapse; table-layout: fixed; margin: 4px 0 8px; }
    .ion-report th, .ion-report td { border:1px solid #d9e1df; padding: 3px 6px; text-align:left; vertical-align: top; overflow-wrap:anywhere; word-break: break-word; }
    .ion-report th { background:#f1f5f4; }
    .ion-report thead { display: table-header-group; }
    .ion-report tr { break-inside: avoid; }
    .ion-report .st { font-weight:700; white-space:nowrap; }
    .ion-report .st-pass { color: var(--ok); } .ion-report .st-warn { color: var(--warn); } .ion-report .st-fail { color: var(--err); } .ion-report .st-na { color: var(--na); }
    .ion-report .sev-error { color: var(--err); font-weight:700; } .ion-report .sev-warning { color: var(--warn); font-weight:700; } .ion-report .sev-info { color:#1f618d; }
    .ion-report ul { margin: 4px 0; padding-left: 18px; }
    .ion-report li { break-inside: avoid; overflow-wrap:anywhere; }
    .ion-report .note { color:#55605d; font-size: 11.5px; }
    .ion-report .notice { margin: 10px 0; padding: 7px 11px; border: 1px solid #b9770e; background: #fff8e6; border-radius: 6px; break-inside: avoid; }
    .ion-report footer { margin-top: 26px; color:#55605d; font-size: 11px; border-top:1px solid #e3ebe9; padding-top: 6px; }
    @page { size: A4; margin: 14mm 12mm; }
    @media print { .ion-report { max-width: none; padding: 0; } .ion-no-print { display: none !important; } a { color: inherit; text-decoration: none; } }`;

  function el(doc, tag, cls, text) {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  // Szerokości kolumn: pierwsza i ostatnia węższe, gdy kolumn jest dużo.
  function table(doc, columns, rows, widths) {
    const t = el(doc, 'table');
    if (widths) {
      const cg = el(doc, 'colgroup');
      for (const w of widths) {
        const c = el(doc, 'col');
        c.setAttribute('style', `width:${w}`);
        cg.appendChild(c);
      }
      t.appendChild(cg);
    }
    const thead = el(doc, 'thead');
    const tr = el(doc, 'tr');
    for (const c of columns) tr.appendChild(el(doc, 'th', null, c));
    thead.appendChild(tr);
    t.appendChild(thead);
    const tb = el(doc, 'tbody');
    for (const r of rows) {
      const row = el(doc, 'tr');
      for (const cell of r) {
        if (cell && typeof cell === 'object') {
          const td = el(doc, 'td', cell.cls || null, cell.text);
          row.appendChild(td);
        } else row.appendChild(el(doc, 'td', null, cell === null || cell === undefined ? '' : cell));
      }
      tb.appendChild(row);
    }
    t.appendChild(tb);
    return t;
  }

  function render(doc, data) {
    const L = data.labels;
    const root = el(doc, 'article', 'ion-report');
    root.appendChild(el(doc, 'h1', null, L.heading));
    root.appendChild(el(doc, 'p', 'meta', `${L.url}: ${data.meta.url}`));
    root.appendChild(el(doc, 'p', 'meta', `${L.pageTitle}: ${data.meta.title || '—'}`));
    root.appendChild(el(doc, 'p', 'meta', `${L.generated}: ${data.meta.generatedLocal} · Ion SEO v${data.meta.version}`));
    // v1.3.0: zastrzeżenie (raport RODO — „nie porada prawna”) pod nagłówkiem.
    if (data.notice) root.appendChild(el(doc, 'p', 'notice', data.notice));
    if (data.score !== undefined) {
      const sc = el(doc, 'div', 'score');
      sc.appendChild(el(doc, 'b', null, data.score === null ? '—' : `${data.score}/100`));
      const txt = el(doc, 'div');
      txt.appendChild(el(doc, 'div', null, `${L.score} · ${L.profile}: ${data.profileLabel}`));
      txt.appendChild(el(doc, 'div', 'note', L.scoreNote));
      sc.appendChild(txt);
      root.appendChild(sc);
    }
    if (data.categories && data.categories.length) {
      root.appendChild(el(doc, 'h2', null, L.categories));
      root.appendChild(table(doc, [L.colCategory, L.colScore, L.colPass, L.colWarn, L.colFail, L.colNa], data.categories.map((c) => [c.label, c.score === null ? '—' : c.score, c.counts.pass, c.counts.warn, c.counts.fail, c.counts.na]), ['40%', '12%', '12%', '12%', '12%', '12%']));
    }
    if (data.rules && data.rules.length) {
      root.appendChild(el(doc, 'h2', null, L.rules));
      root.appendChild(table(doc, [L.colStatus, L.colCategory, L.colRule, L.colDetail], data.rules.map((r) => [{ text: r.statusLabel, cls: `st st-${r.status}` }, r.catLabel, r.title, r.detail]), ['14%', '16%', '35%', '35%']));
    }
    if (data.summary && data.summary.length) {
      root.appendChild(el(doc, 'h2', null, L.summary));
      root.appendChild(table(doc, [L.colField, L.colValue], data.summary.map((r) => [r.field, r.value]), ['30%', '70%']));
    }
    if (data.findings) {
      root.appendChild(el(doc, 'h2', null, L.findings));
      if (!data.findings.length) root.appendChild(el(doc, 'p', 'note', L.findingsNone));
      const ul = el(doc, 'ul');
      for (const f of data.findings) {
        const li = el(doc, 'li');
        li.appendChild(el(doc, 'span', `sev-${f.severity}`, `${f.severityLabel}: `));
        li.appendChild(doc.createTextNode(f.message));
        ul.appendChild(li);
      }
      root.appendChild(ul);
    }
    for (const s of data.sections || []) {
      root.appendChild(el(doc, 'h2', null, s.title));
      if (s.rows.length) root.appendChild(table(doc, s.columns, s.rows, s.widths));
      else root.appendChild(el(doc, 'p', 'note', L.none));
      if (s.note) root.appendChild(el(doc, 'p', 'note', s.note));
    }
    root.appendChild(el(doc, 'footer', null, L.footer));
    return root;
  }

  // Samodzielny plik .html (bez skryptów): <style> + raport.
  function standalone(data, doc) {
    const d = (doc || global.document).implementation.createHTMLDocument(data.labels.heading);
    d.documentElement.setAttribute('lang', data.meta.lang || 'pl');
    const meta = d.createElement('meta');
    meta.setAttribute('charset', 'utf-8');
    d.head.insertBefore(meta, d.head.firstChild);
    const style = d.createElement('style');
    style.textContent = CSS;
    d.head.appendChild(style);
    d.body.appendChild(render(d, data));
    return '<!doctype html>\n' + d.documentElement.outerHTML;
  }

  function downloadHtml(data, filename) {
    const blob = new Blob([standalone(data)], { type: 'text/html;charset=utf-8' });
    return Export.downloadBlob(blob, `${filename}.html`);
  }

  // Markdown z tych samych danych (F-EXP-04 rozszerzone o audyt).
  function markdown(data) {
    const L = data.labels;
    const esc = Export.escapeMarkdownInline;
    const lines = [`# ${L.heading}`, '', `${L.url}: ${esc(data.meta.url)}  `, `${L.generated}: ${data.meta.generatedLocal} · Ion SEO v${data.meta.version}`, ''];
    if (data.notice) lines.push(`> ${esc(data.notice)}`, '');
    if (data.score !== undefined) lines.push(`**${L.score}: ${data.score === null ? '—' : `${data.score}/100`}** (${L.profile}: ${data.profileLabel})`, '');
    const md = (cols, rows) => Export.rowsToMarkdown(rows.map((r) => Object.fromEntries(r.map((v, i) => [i, v && typeof v === 'object' ? v.text : v]))), cols.map((c, i) => ({ key: i, label: c })));
    if (data.categories && data.categories.length) lines.push(`## ${L.categories}`, '', md([L.colCategory, L.colScore, L.colPass, L.colWarn, L.colFail, L.colNa], data.categories.map((c) => [c.label, c.score === null ? '—' : c.score, c.counts.pass, c.counts.warn, c.counts.fail, c.counts.na])));
    if (data.rules && data.rules.length) lines.push(`## ${L.rules}`, '', md([L.colStatus, L.colCategory, L.colRule, L.colDetail], data.rules.map((r) => [r.statusLabel, r.catLabel, r.title, r.detail])));
    if (data.summary && data.summary.length) lines.push(`## ${L.summary}`, '', md([L.colField, L.colValue], data.summary.map((r) => [r.field, r.value])));
    if (data.findings) {
      lines.push(`## ${L.findings}`, '');
      if (!data.findings.length) lines.push(L.findingsNone);
      for (const f of data.findings) lines.push(`- **${f.severityLabel}** — ${esc(f.message)}`);
      lines.push('');
    }
    for (const s of data.sections || []) {
      lines.push(`## ${esc(s.title)}`, '');
      lines.push(s.rows.length ? md(s.columns, s.rows) : L.none);
      if (s.note) lines.push('', `_${esc(s.note)}_`);
      lines.push('');
    }
    lines.push('---', L.footer);
    return lines.join('\n') + '\n';
  }

  IonSEO.ReportHtml = { CSS, render, standalone, downloadHtml, markdown };
})(typeof window !== 'undefined' ? window : self);
