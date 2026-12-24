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
    :root { --ok:#1e8449; --warn:#b9770e; --err:#c0392b; --na:#7f8c8d; --pri:#237b23; } /* --pri: marka ion301 (D-160); stany bez zmian */
    * { box-sizing: border-box; }
    body { font: 12.5px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color:#1d2523; margin:0; background:#fff; }
    .ion-report { max-width: 1000px; margin: 0 auto; padding: 18px 22px 30px; }
    .ion-report .brand { display: block; height: 26px; width: auto; margin: 0 0 10px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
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
    .ion-report .index-block { margin: 10px 0; padding: 7px 11px; border: 2px solid #c0392b; background: #fdecea; color: #7a1f14; font-weight: 600; border-radius: 6px; break-inside: avoid; }
    .ion-report .notice { margin: 10px 0; padding: 7px 11px; border: 1px solid #b9770e; background: #fff8e6; border-radius: 6px; break-inside: avoid; }
    .ion-report .hdr { display:flex; align-items:center; gap:12px; margin: 0 0 8px; break-inside: avoid; }
    .ion-report .hdr img { max-height: 48px; max-width: 180px; width: auto; height: auto; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .ion-report .comment { margin: 10px 0; padding: 7px 11px; border-left: 3px solid var(--pri); background: #f4f8f5; white-space: pre-wrap; overflow-wrap:anywhere; break-inside: avoid; }
    .ion-report h3 { font-size: 13.5px; margin: 14px 0 4px; break-after: avoid; }
    .ion-report ol.rec { margin: 4px 0; padding-left: 20px; }
    .ion-report ol.rec li { margin: 0 0 7px; }
    .ion-report ol.rec .why, .ion-report ol.rec .fix, .ion-report ol.rec .found, .ion-report ol.rec .docs { display:block; }
    .ion-report ol.rec .docs { font-size: 11px; overflow-wrap: anywhere; }
    .ion-report ol.rec .found { color:#55605d; font-size: 11.5px; }
    .ion-report .rec-st { font-weight:700; } .ion-report .rec-st-fail { color:#a93226; } .ion-report .rec-st-warn { color:#8a5a0b; } /* ≥ 4,5:1 na białym (D-173) */
    .ion-report footer { margin-top: 26px; color:#55605d; font-size: 11px; border-top:1px solid #e3ebe9; padding-top: 6px; }
    @page { size: A4; margin: 14mm 12mm; }
    @media print { .ion-report { max-width: none; padding: 0; } .ion-no-print { display: none !important; } a { color: inherit; text-decoration: none; } }`;

  // v1.4.2 (D-161): logo ion301 na ciemnej „tabliczce” — kopia ścieżek z assets/brand/ion301-logo-plate.svg
  // (tests/brand.test.js pilnuje zgodności). Inline, bo pobrany plik .html nie ma dostępu do paczki; bez adresów zdalnych.
  // Logo i znaki ion301 nie są objęte licencją MIT (LICENSE, THIRD-PARTY.md).
  const BRAND_LOGO = {
    viewBox: '-17.7 -97.2 402.843 119.7793',
    plate: { rx: 16, fill: '#08351A' },
    paths: [
      ['#FFFFFF','M6.1 -57.7 15 -55.9 23.9 -57.7V0H6.1Z'],
      ['#3CB538','M15 -63.2Q10.3 -63.2 7.3 -65.65Q4.3 -68.1 4.3 -72.2Q4.3 -76.3 7.3 -78.75Q10.3 -81.2 15 -81.2Q19.9 -81.2 22.8 -78.75Q25.7 -76.3 25.7 -72.2Q25.7 -68.1 22.8 -65.65Q19.9 -63.2 15 -63.2Z'],
      ['#FFFFFF','M68.7 1.6Q58 1.6 49.9 -2.2Q41.8 -6 37.3 -12.8Q32.8 -19.6 32.8 -28.5Q32.8 -37.5 37.3 -44.25Q41.8 -51 49.9 -54.75Q58 -58.5 68.7 -58.5Q79.4 -58.5 87.5 -54.75Q95.6 -51 100.1 -44.25Q104.6 -37.5 104.6 -28.5Q104.6 -19.5 100.1 -12.75Q95.6 -6 87.5 -2.2Q79.4 1.6 68.7 1.6ZM68.7 -11.9Q74.3 -11.9 78.25 -13.9Q82.2 -15.9 84.35 -19.6Q86.5 -23.3 86.5 -28.5Q86.5 -33.6 84.35 -37.3Q82.2 -41 78.25 -43.05Q74.3 -45.1 68.7 -45.1Q63.2 -45.1 59.2 -43.05Q55.2 -41 53.05 -37.3Q50.9 -33.6 50.9 -28.5Q50.9 -23.3 53.05 -19.6Q55.2 -15.9 59.2 -13.9Q63.2 -11.9 68.7 -11.9Z'],
      ['#FFFFFF','M110.6 -57H128.4L130.49 -44.57Q130.83 -45.2 131.2 -45.8Q135 -52 140.8 -55.25Q146.6 -58.5 153.5 -58.5Q161.7 -58.5 167.4 -55.25Q173.1 -52 176.15 -46Q179.2 -40 179.2 -31.7V0H161.3V-29Q161.3 -36.3 157.75 -40.1Q154.2 -43.9 147.5 -43.9Q142.8 -43.9 139.3 -41.9Q135.8 -39.9 133.95 -36.2Q132.1 -32.5 132.1 -27.5V0H114.2V-37.6Z'],
      ['#FFFFFF','M189.38 -38.26Q189.69 -43.78 193.22 -48.38Q196.76 -52.98 203.52 -55.74Q210.29 -58.5 219.97 -58.5Q228.19 -58.5 234.3 -56.47Q240.41 -54.44 243.79 -50.8Q247.18 -47.15 247.18 -42.25Q247.18 -38.42 244.83 -35.2Q242.49 -31.98 237.34 -30.1Q236.23 -29.7 234.98 -29.38Q236.06 -29.19 237.07 -28.95Q242.56 -27.61 245.49 -24.54Q248.41 -21.47 248.41 -16.49Q248.41 -11.28 244.95 -7.18Q241.49 -3.08 234.84 -0.74Q228.19 1.6 218.74 1.6Q209.52 1.6 202.64 -0.89Q195.76 -3.38 191.96 -8.02Q188.15 -12.66 187.84 -18.94H206.06Q206.52 -15.65 209.56 -13.92Q212.59 -12.2 218.74 -12.2Q224.04 -12.2 226.96 -13.69Q229.88 -15.19 229.88 -17.95Q229.88 -19.48 228.96 -20.55Q228.04 -21.63 225.7 -22.16Q223.35 -22.7 219.05 -22.7H209.36V-34.66H219.05Q224.73 -34.66 226.81 -36Q228.88 -37.34 228.88 -39.57Q228.88 -42.1 226.35 -43.4Q223.81 -44.7 218.97 -44.7Q213.59 -44.7 210.82 -43.02Q208.06 -41.33 207.52 -38.26Z'],
      ['#FFFFFF','M317.93 -41.34 302.36 -28.27Q302.36 -28.36 302.36 -28.45Q302.36 -35.81 298.44 -39.8Q294.52 -43.78 287.45 -43.78Q280.38 -43.78 276.46 -39.8Q272.54 -35.81 272.54 -28.45Q272.54 -21.17 276.46 -17.14Q279.52 -13.99 284.52 -13.31L270.75 -1.76Q270.37 -1.93 270 -2.12Q262.55 -5.84 258.44 -12.62Q254.32 -19.4 254.32 -28.45Q254.32 -37.5 258.44 -44.28Q262.55 -51.06 270 -54.78Q277.46 -58.5 287.45 -58.5Q297.44 -58.5 304.86 -54.78Q312.27 -51.06 316.38 -44.28Q317.24 -42.86 317.93 -41.34Z'],
      ['#3CB538','M291.63 6.58Q282.13 6.58 274.93 3.22L288.7 -8.33Q290.09 -8.14 291.63 -8.14Q298.7 -8.14 302.62 -12.16Q306.49 -16.14 306.53 -23.29L322.1 -36.36Q324.67 -30.62 324.67 -23.47Q324.67 -14.43 320.56 -7.64Q316.45 -0.86 309.03 2.86Q301.62 6.58 291.63 6.58Z'],
      ['#FFFFFF','M363.14 -57.2V0.3H345.16V-41.68L328.17 -38.72V-52.67L349.77 -57.2Z'],
    ],
  };

  function brandSvg(doc) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(NS, 'svg');
    const [x, y, w, h] = BRAND_LOGO.viewBox.split(' ');
    svg.setAttribute('viewBox', BRAND_LOGO.viewBox);
    svg.setAttribute('class', 'brand');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'ion301');
    const rect = doc.createElementNS(NS, 'rect');
    for (const [k, v] of Object.entries({ x, y, width: w, height: h, rx: BRAND_LOGO.plate.rx, fill: BRAND_LOGO.plate.fill })) rect.setAttribute(k, String(v));
    svg.appendChild(rect);
    for (const [fill, d] of BRAND_LOGO.paths) {
      const path = doc.createElementNS(NS, 'path');
      path.setAttribute('fill', fill);
      path.setAttribute('d', d);
      svg.appendChild(path);
    }
    return svg;
  }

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

  // v1.5.0 (F-04): logo wykonawcy — wyłącznie data URL obrazu rastrowego (PNG / JPEG / WebP).
  const LOGO_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
  const logoOk = (v) => typeof v === 'string' && v.length <= 300000 && LOGO_RE.test(v);

  function renderHeader(doc, root, data) {
    const h = data.header;
    if (!h) return;
    const L = data.labels;
    if (h.logo || h.contractor || h.client) {
      const box = el(doc, 'div', 'hdr');
      if (logoOk(h.logo)) {
        const img = doc.createElement('img');
        img.setAttribute('src', h.logo);
        img.setAttribute('alt', h.contractor ? h.contractor : L.logoAlt);
        box.appendChild(img);
      }
      const txt = el(doc, 'div');
      if (h.contractor) txt.appendChild(el(doc, 'div', 'meta', `${L.preparedBy}: ${h.contractor}`));
      if (h.client) txt.appendChild(el(doc, 'div', 'meta', `${L.preparedFor}: ${h.client}`));
      box.appendChild(txt);
      root.appendChild(box);
    }
    if (h.comment) {
      const c = el(doc, 'div', 'comment');
      c.appendChild(el(doc, 'strong', null, `${L.comment}: `));
      c.appendChild(doc.createTextNode(h.comment));
      root.appendChild(c);
    }
  }

  function renderRecommendations(doc, root, data) {
    const L = data.labels;
    root.appendChild(el(doc, 'h2', null, L.recommendations));
    if (!data.recommendations.length) root.appendChild(el(doc, 'p', 'note', L.recNone));
    for (const g of data.recommendations) {
      const h3 = el(doc, 'h3', `prio prio-${g.key}`, `${g.label} (${g.items.length})`);
      root.appendChild(h3);
      const ol = el(doc, 'ol', 'rec');
      for (const r of g.items) {
        const li = el(doc, 'li');
        li.dataset.rule = r.id;
        li.appendChild(el(doc, 'span', `rec-st rec-st-${r.status}`, `${r.statusLabel}: `));
        li.appendChild(el(doc, 'strong', 'rec-title', r.title));
        li.appendChild(doc.createTextNode(` · ${r.catLabel}`));
        if (r.detail) li.appendChild(el(doc, 'span', 'found', `${L.found}: ${r.detail}`));
        if (r.why) li.appendChild(el(doc, 'span', 'why', `${L.why}: ${r.why}`));
        if (r.fix) li.appendChild(el(doc, 'span', 'fix', `${L.fix}: ${r.fix}`));
        // v1.6.0 (D-204): dokumentacja reguły — zwykłe linki (otwierane po kliknięciu, bez skryptów i żądań raportu).
        const docs = (r.docs || []).filter((d) => d && /^https:\/\//.test(String(d.url || '')));
        if (docs.length) {
          const span = el(doc, 'span', 'docs', `${L.docs}: `);
          docs.forEach((d, i) => {
            if (i) span.appendChild(doc.createTextNode(' · '));
            const a = el(doc, 'a', null, d.label || d.url);
            a.setAttribute('href', d.url);
            a.setAttribute('target', '_blank');
            a.setAttribute('rel', 'noopener noreferrer');
            span.appendChild(a);
          });
          li.appendChild(span);
        }
        ol.appendChild(li);
      }
      root.appendChild(ol);
    }
    if (data.recommendationsMore) root.appendChild(el(doc, 'p', 'note', data.recommendationsMore));
    if (data.docsNote) root.appendChild(el(doc, 'p', 'note', data.docsNote));
  }

  function render(doc, data) {
    const L = data.labels;
    const root = el(doc, 'article', 'ion-report');
    root.appendChild(brandSvg(doc));
    root.appendChild(el(doc, 'h1', null, L.heading));
    root.appendChild(el(doc, 'p', 'meta', `${L.url}: ${data.meta.url}`));
    root.appendChild(el(doc, 'p', 'meta', `${L.pageTitle}: ${data.meta.title || '—'}`));
    root.appendChild(el(doc, 'p', 'meta', `${L.generated}: ${data.meta.generatedLocal} · Ion SEO v${data.meta.version}`));
    renderHeader(doc, root, data);
    // v1.3.0: zastrzeżenie (raport RODO — „nie porada prawna”) pod nagłówkiem.
    if (data.indexBlock) root.appendChild(el(doc, 'p', 'index-block', data.indexBlock)); // v1.6.1 (WU-01)
    if (data.notice) root.appendChild(el(doc, 'p', 'notice', data.notice));
    if (data.score !== undefined) {
      const sc = el(doc, 'div', 'score');
      sc.appendChild(el(doc, 'b', null, data.score === null ? '—' : `${data.score}/100`));
      const txt = el(doc, 'div');
      txt.appendChild(el(doc, 'div', null, `${L.score} · ${L.profile}: ${data.profileLabel}${data.coverage ? ` · ${data.coverage}` : ''}`));
      txt.appendChild(el(doc, 'div', 'note', L.scoreNote));
      sc.appendChild(txt);
      root.appendChild(sc);
    }
    if (data.categories && data.categories.length) {
      root.appendChild(el(doc, 'h2', null, L.categories));
      // v1.5.0: raport dla klienta — tylko kategoria i wynik (liczniki reguł to szczegół techniczny).
      if (data.template === 'client') root.appendChild(table(doc, [L.colCategory, L.colScore], data.categories.map((c) => [c.label, c.score === null ? '—' : c.score]), ['70%', '30%']));
      else root.appendChild(table(doc, [L.colCategory, L.colScore, L.colPass, L.colWarn, L.colFail, L.colNa], data.categories.map((c) => [c.label, c.score === null ? '—' : c.score, c.counts.pass, c.counts.warn, c.counts.fail, c.counts.na]), ['40%', '12%', '12%', '12%', '12%', '12%']));
    }
    if (data.recommendations) renderRecommendations(doc, root, data);
    else if (data.rules && data.rules.length) {
      root.appendChild(el(doc, 'h2', null, L.rules));
      root.appendChild(table(doc, [L.colStatus, L.colCategory, L.colRule, L.colDetail], data.rules.map((r) => [{ text: r.statusLabel, cls: `st st-${r.status}` }, r.catLabel, r.title, r.detail]), ['14%', '16%', '35%', '35%']));
    }
    if (data.notCheckedItems && data.notCheckedItems.length) {
      root.appendChild(el(doc, 'h2', null, L.notCheckedTitle));
      const ul = el(doc, 'ul', 'not-checked');
      for (const x of data.notCheckedItems) ul.appendChild(el(doc, 'li', null, x));
      root.appendChild(ul);
      if (data.notCheckedNote) root.appendChild(el(doc, 'p', 'note', data.notCheckedNote));
    } else if (data.notChecked) root.appendChild(el(doc, 'p', 'note', data.notChecked));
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
    const h = data.header;
    if (h && h.contractor) lines.push(`${L.preparedBy}: ${esc(h.contractor)}  `);
    if (h && h.client) lines.push(`${L.preparedFor}: ${esc(h.client)}  `);
    if (h && (h.contractor || h.client)) lines.push('');
    if (data.indexBlock) lines.push(`> **${esc(data.indexBlock)}**`, '');
    if (data.notice) lines.push(`> ${esc(data.notice)}`, '');
    if (h && h.comment) lines.push(`**${L.comment}:** ${esc(h.comment).replace(/\n/g, '  \n')}`, '');
    if (data.score !== undefined) lines.push(`**${L.score}: ${data.score === null ? '—' : `${data.score}/100`}** (${L.profile}: ${data.profileLabel}${data.coverage ? ` · ${data.coverage}` : ''})`, '');
    const md = (cols, rows) => Export.rowsToMarkdown(rows.map((r) => Object.fromEntries(r.map((v, i) => [i, v && typeof v === 'object' ? v.text : v]))), cols.map((c, i) => ({ key: i, label: c })));
    if (data.categories && data.categories.length && data.template === 'client') lines.push(`## ${L.categories}`, '', md([L.colCategory, L.colScore], data.categories.map((c) => [c.label, c.score === null ? '—' : c.score])));
    else if (data.categories && data.categories.length) lines.push(`## ${L.categories}`, '', md([L.colCategory, L.colScore, L.colPass, L.colWarn, L.colFail, L.colNa], data.categories.map((c) => [c.label, c.score === null ? '—' : c.score, c.counts.pass, c.counts.warn, c.counts.fail, c.counts.na])));
    if (data.recommendations) {
      lines.push(`## ${L.recommendations}`, '');
      if (!data.recommendations.length) lines.push(L.recNone, '');
      for (const g of data.recommendations) {
        lines.push(`### ${g.label} (${g.items.length})`, '');
        g.items.forEach((r, i) => {
          lines.push(`${i + 1}. ${esc(r.statusLabel)}: **${esc(r.title)}** · ${esc(r.catLabel)}`);
          if (r.detail) lines.push(`   ${L.found}: ${esc(r.detail)}  `);
          if (r.why) lines.push(`   ${L.why}: ${esc(r.why)}  `);
          if (r.fix) lines.push(`   ${L.fix}: ${esc(r.fix)}  `);
          const docs = (r.docs || []).filter((d) => d && /^https:\/\//.test(String(d.url || '')));
          if (docs.length) lines.push(`   ${L.docs}: ${docs.map((d) => `<${d.url}>`).join(' · ')}`);
        });
        lines.push('');
      }
      if (data.recommendationsMore) lines.push(`_${esc(data.recommendationsMore)}_`, '');
      if (data.docsNote) lines.push(`_${esc(data.docsNote)}_`, '');
    } else if (data.rules && data.rules.length) lines.push(`## ${L.rules}`, '', md([L.colStatus, L.colCategory, L.colRule, L.colDetail], data.rules.map((r) => [r.statusLabel, r.catLabel, r.title, r.detail])));
    if (data.notCheckedItems && data.notCheckedItems.length) {
      lines.push(`## ${L.notCheckedTitle}`, '');
      for (const x of data.notCheckedItems) lines.push(`- ${esc(x)}`);
      lines.push('');
      if (data.notCheckedNote) lines.push(`_${esc(data.notCheckedNote)}_`, '');
    } else if (data.notChecked) lines.push(esc(data.notChecked), '');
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

  IonSEO.ReportHtml = { CSS, render, standalone, downloadHtml, markdown, BRAND_LOGO, logoOk };
})(typeof window !== 'undefined' ? window : self);
