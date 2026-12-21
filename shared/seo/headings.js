/*
 * Ion SEO — analiza nagłówków H1–H6 (F-HDR-01, F-HDR-03). Czysta logika.
 * Wejście: scan.headings = [{id, level, text, hidden, imgOnly, imgAltMissing, inShadow}]
 * w kolejności dokumentu.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const H1_MAX_CHARS = 70;

  function finding(id, severity, msgKey, params, elementIds) {
    return { id, severity, msgKey, params: params || [], elementIds: elementIds || [] };
  }

  function analyze(list) {
    const headings = (list || []).map((h) => Object.assign({}, h, { issues: [] }));
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
    let prev = 0;
    for (const h of headings) {
      counts[h.level] = (counts[h.level] || 0) + 1;
      if (prev && h.level > prev + 1) h.issues.push('skip');
      prev = h.level;
      if (!h.text && !(h.imgOnly && !h.imgAltMissing)) h.issues.push('empty');
      if (h.hidden) h.issues.push('hidden');
      if (h.imgOnly && h.imgAltMissing) h.issues.push('img-no-alt');
      if (h.level === 1 && h.text.length > H1_MAX_CHARS) h.issues.push('long');
    }

    const findings = [];
    const ids = (issue) => headings.filter((h) => h.issues.includes(issue)).map((h) => h.id);
    const h1 = headings.filter((h) => h.level === 1);
    if (!h1.length) findings.push(finding('h1-missing', 'error', 'findH1Missing'));
    if (h1.length > 1) findings.push(finding('h1-multiple', 'warning', 'findH1Multiple', [h1.length], h1.map((h) => h.id)));
    const visibleH1 = h1.filter((h) => !h.hidden);
    if (h1.length && !visibleH1.length) findings.push(finding('h1-hidden', 'warning', 'findH1Hidden', [], h1.map((h) => h.id)));
    const rules = [
      ['skip', 'heading-skip', 'warning', 'findHeadingSkip'],
      ['empty', 'heading-empty', 'warning', 'findHeadingEmpty'],
      ['hidden', 'heading-hidden', 'info', 'findHeadingHidden'],
      ['img-no-alt', 'heading-img-no-alt', 'warning', 'findHeadingImgNoAlt'],
      ['long', 'h1-long', 'info', 'findH1Long'],
    ];
    for (const [issue, id, severity, key] of rules) {
      const list2 = ids(issue);
      if (list2.length) findings.push(finding(id, severity, key, [list2.length], list2));
    }
    return { headings, counts, total: headings.length, findings, tree: buildTree(headings) };
  }

  // Drzewo wg poziomów: każdy nagłówek jest dzieckiem najbliższego
  // wcześniejszego nagłówka o niższym poziomie.
  function buildTree(headings) {
    const root = { level: 0, children: [] };
    const stack = [root];
    for (const h of headings) {
      while (stack.length > 1 && stack[stack.length - 1].level >= h.level) stack.pop();
      const node = { level: h.level, id: h.id, children: [] };
      stack[stack.length - 1].children.push(node);
      stack.push(node);
    }
    return root.children;
  }

  function headingLabel(h) {
    if (h.text) return h.text;
    return h.imgOnly ? `[img] ${h.imgAlt || ''}`.trim() : '';
  }

  // F-HDR-03: title + description + H1–H6 jako Markdown (wcięcia wg poziomu).
  function toMarkdown(headings, { title, description } = {}) {
    const lines = [];
    if (title) lines.push(`Title: ${title}`);
    if (description) lines.push(`Description: ${description}`);
    if (lines.length) lines.push('');
    for (const h of headings) lines.push(`${'  '.repeat(h.level - 1)}- H${h.level}: ${headingLabel(h)}`);
    return lines.join('\n') + '\n';
  }

  function toTsv(headings, { title, description } = {}) {
    const clean = (s) => String(s || '').replace(/[\t\r\n]+/g, ' ');
    const lines = ['level\ttext'];
    if (title) lines.push(`title\t${clean(title)}`);
    if (description) lines.push(`description\t${clean(description)}`);
    for (const h of headings) lines.push(`H${h.level}\t${clean(headingLabel(h))}`);
    return lines.join('\n') + '\n';
  }

  IonSEO.Headings = { H1_MAX_CHARS, analyze, buildTree, toMarkdown, toTsv };
})(typeof window !== 'undefined' ? window : self);
