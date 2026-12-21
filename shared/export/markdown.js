/*
 * Ion SEO — Markdown: tabela GFM (escapowanie |, \ i nowych linii) i zapis
 * gotowego tekstu .md. Źródło: IonScrape (shared/export/markdown.js).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  const Export = (IonSEO.Export = IonSEO.Export || {});

  // Dane ze strony (nagłówki, anchory, adresy) nie mogą stać się w pliku .md
  // surowym HTML-em ani linkiem/obrazem Markdown (np. <img onerror>, [x](javascript:)),
  // które wykonałby podgląd Markdown z obsługą HTML: < > & jako encje, [ ] ` z ukośnikiem.
  function escapeMarkdownInline(value) {
    const s = value === null || value === undefined ? '' : String(value);
    return s
      .replace(/\\/g, '\\\\')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/([`[\]])/g, '\\$1')
      .replace(/\r\n|\r|\n/g, ' ');
  }

  function escapeMarkdownCell(value) {
    const s = value === null || value === undefined ? '' : String(value);
    return escapeMarkdownInline(s.replace(/\r\n|\r|\n/g, '\u0000')).replace(/\|/g, '\\|').replace(/\u0000/g, '<br>');
  }

  function rowsToMarkdown(rows, columns) {
    if (!columns.length) return '';
    const line = (cells) => `| ${cells.join(' | ')} |`;
    const lines = [line(columns.map((c) => escapeMarkdownCell(c.label))), line(columns.map(() => '---'))];
    for (const row of rows || []) lines.push(line(columns.map((c) => escapeMarkdownCell(row[c.key]))));
    return lines.join('\n') + '\n';
  }

  function downloadMarkdown(text, filename) {
    const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
    return Export.downloadBlob(blob, `${filename}.md`);
  }

  Export.escapeMarkdownCell = escapeMarkdownCell;
  Export.escapeMarkdownInline = escapeMarkdownInline;
  Export.rowsToMarkdown = rowsToMarkdown;
  Export.downloadMarkdown = downloadMarkdown;
})(typeof window !== 'undefined' ? window : self);
