/*
 * Ion SEO — eksport wyników (F-EXP-01 CSV/JSON, F-EXP-02 XLSX wieloarkuszowy,
 * F-EXP-04 podsumowanie Markdown). Formatowanie: shared/export/*.
 * D-24: CSV/XLSX/Markdown mają nagłówki w języku interfejsu, JSON — surowe
 * rekordy ze stałymi kluczami. Nic nie opuszcza przeglądarki: plik trafia do
 * Pobranych przez chrome.downloads.
 */
(function () {
  const P = window.IonPanel;
  const { t, state } = P;
  const IonSEO = window.IonSEO;
  const Export = IonSEO.Export;

  const col = (key, labelKey) => ({ key, labelKey });
  const SEVERITY_KEYS = { error: 'sevError', warning: 'sevWarning', info: 'sevInfo' };

  function summaryRows(a) {
    const m = a.meta;
    const L = a.links.summary;
    const I = a.images.summary;
    const http = P.httpFor(a.scan);
    const google = a.indexing.bots.find((b) => b.bot.id === 'googlebot');
    const rows = [
      ['sumUrl', m.url],
      ['sumAudit', P.auditSummaryText()],
      ['sumIndexability', P.verdictLabel(google, a.indexing.partial)],
      ['sumHttpStatus', http && http.doc.ok ? http.doc.status : ''],
      ['sumXRobots', http && http.headers ? http.headers.xRobots.map((g) => (g.ua ? `${g.ua}: ` : '') + g.directives.join(', ')).join(' · ') : ''],
      ['sumTitle', m.title.text],
      ['sumTitleLength', t('lengthInfo', m.title.chars, m.title.px, m.title.maxPx)],
      ['sumDescription', m.description.text],
      ['sumDescriptionLength', t('lengthInfo', m.description.chars, m.description.px, m.description.maxPx)],
      ['sumRobots', m.robots.map((r) => `${r.name}: ${r.content}`).join(' · ')],
      ['sumCanonical', m.canonical.href || ''],
      ['sumLang', m.lang || ''],
      ['sumHreflang', m.hreflang.length],
      ['sumH1', a.headings.counts[1]],
      ['sumHeadings', a.headings.total],
      ['sumWords', a.scan.words],
      ['sumFrameworks', a.frameworks.map((f) => f.name).join(', ')],
      ['sumLinks', t('sumLinksValue', L.total, L.internal, L.external, L.uncrawlable, L.nofollow)],
      ['sumImages', t('sumImagesValue', I.total, I.noAlt)],
      ['sumSchema', P.schemaSummaryText ? P.schemaSummaryText(a.schema) : a.schema.types.map((x) => `${x.type} ×${x.count}`).join(', ')],
      ['sumSsr', P.ssrSummaryText()],
    ];
    return rows.map(([key, value]) => ({ field: t(key), value }));
  }

  function flagsText(g) {
    return Object.entries(g.flags).filter(([, on]) => on).map(([k]) => t({ diffAnchors: 'dupFlagDiffAnchors', mixedRel: 'dupFlagMixedRel', multiMain: 'dupFlagMultiMain', variants: 'dupFlagVariants' }[k])).join(', ');
  }

  const BATCH_COLUMNS = [col('n', 'colIndex'), col('url', 'colUrl'), col('status', 'colStatus'), col('verdict', 'colVerdict'), col('finalUrl', 'colFinalUrl'), col('title', 'colTitle'), col('titleChars', 'colTitleChars'), col('description', 'colDescription'), col('h1', 'colH1'), col('metaRobots', 'colMetaRobots'), col('xRobots', 'colXRobots'), col('canonical', 'colCanonical'), col('hreflang', 'colHreflang'), col('words', 'colWords'), col('contentType', 'colType'), col('ms', 'colDuration'), col('error', 'colError'), col('hops', 'colHops')];

  const HOP_COLUMNS = [col('n', 'colNumber'), col('url', 'colUrl'), col('status', 'colStatus'), col('location', 'colLocation'), col('kind', 'colKind'), col('ms', 'colDuration'), col('headers', 'colHeaders')];

  // id → { sheetKey, columns, rows(a) (płaskie, do CSV/XLSX/MD), json(a) }
  const TABLES = {
    summary: {
      sheetKey: 'sheetSummary',
      columns: [col('field', 'colField'), col('value', 'colValue')],
      rows: summaryRows,
      json: (a) => summaryRows(a),
    },
    findings: {
      sheetKey: 'sheetFindings',
      columns: [col('severity', 'colSeverity'), col('module', 'colModule'), col('message', 'colMessage'), col('elements', 'colCount')],
      rows: (a) => P.allFindings(a).map((f) => ({ severity: t(SEVERITY_KEYS[f.severity]), module: f.module, message: t(f.msgKey, ...f.params), elements: (f.elementIds || []).length })),
      json: (a) => P.allFindings(a),
    },
    headings: {
      sheetKey: 'sheetHeadings',
      columns: [col('level', 'colLevel'), col('text', 'colText'), col('issues', 'colIssues'), col('hidden', 'issueHidden')],
      rows: (a) => P.part(a, 'headings').headings.map((h) => ({ level: `H${h.level}`, text: h.text || (h.imgOnly ? `[img] ${h.imgAlt}` : ''), issues: h.issues.join(', '), hidden: h.hidden ? t('yes') : t('no') })),
      json: (a) => P.part(a, 'headings').headings,
    },
    links: {
      sheetKey: 'sheetLinks',
      columns: [col('anchor', 'colAnchor'), col('url', 'colUrl'), col('kind', 'colKind'), col('rel', 'colRel'), col('targetAttr', 'colTargetAttr'), col('section', 'colSection'), col('anchorType', 'colAnchorType'), col('dup', 'colDup')],
      rows: (a) =>
        P.part(a, 'links').links
          .map((l) => ({ anchor: l.anchor, url: l.abs || l.href || '', kind: l.kind, rel: l.rel.join(' '), targetAttr: l.target, section: l.section, anchorType: l.anchorType, dup: l.dupCount }))
          .concat(P.part(a, 'links').pseudo.map((p) => ({ anchor: p.text, url: p.value, kind: `pseudo:${p.reason}`, rel: '', targetAttr: '', section: p.section, anchorType: p.tag, dup: 0 }))),
      json: (a) => ({ links: P.part(a, 'links').links, pseudoLinks: P.part(a, 'links').pseudo, summary: P.part(a, 'links').summary, topAnchors: P.part(a, 'links').topAnchors }),
    },
    duplicates: {
      sheetKey: 'sheetDuplicates',
      columns: [col('key', 'colTarget'), col('count', 'colCount'), col('kind', 'colKind'), col('inMain', 'colInMain'), col('anchors', 'dupAnchors'), col('sections', 'dupSections'), col('rels', 'dupRels'), col('variants', 'dupVariants'), col('flags', 'colFlags')],
      rows: (a) =>
        P.part(a, 'links').duplicateGroups.map((g) => ({
          key: g.key,
          count: g.count,
          kind: g.kind,
          inMain: g.inMain,
          anchors: g.anchors.map((x) => `${x.anchor} ×${x.count}`).join(' | '),
          sections: Object.entries(g.sections).map(([k, n]) => `${k} ×${n}`).join(' | '),
          rels: g.rels.map((r) => r || 'follow').join(' | '),
          variants: g.variants.join(' | '),
          flags: flagsText(g),
        })),
      json: (a) => ({ ignoreTracking: state.ignoreTracking, groups: P.part(a, 'links').duplicateGroups }),
    },
    images: {
      sheetKey: 'sheetImages',
      columns: [col('url', 'colImage'), col('alt', 'colAlt'), col('format', 'colFormat'), col('natural', 'colNatural'), col('rendered', 'colRendered'), col('bytes', 'colBytes'), col('loading', 'colLoading'), col('dims', 'colDimsAttr'), col('issues', 'colIssues')],
      rows: (a) =>
        a.images.images.map((i) => ({
          url: i.currentSrc || i.abs || i.lazySrc,
          alt: i.alt === null ? '' : i.alt,
          format: i.format || '',
          natural: i.naturalW ? `${i.naturalW}×${i.naturalH}` : '',
          rendered: i.renderedW ? `${i.renderedW}×${i.renderedH}` : '',
          bytes: typeof i.bytes === 'number' ? i.bytes : '',
          loading: i.loading,
          dims: `${i.widthAttr || '—'}×${i.heightAttr || '—'}`,
          issues: i.issues.join(', '),
        })),
      json: (a) => ({ images: a.images.images, backgroundImages: a.images.background, summary: a.images.summary }),
    },
    schema: {
      sheetKey: 'sheetSchema',
      columns: [col('source', 'colSource'), col('index', 'colIndex'), col('types', 'colTypes'), col('error', 'badgeError')],
      rows: (a) =>
        a.schema.jsonld
          .map((b) => ({ source: 'JSON-LD', index: b.index, types: b.types.join(', '), error: b.error ? `${b.error.line}:${b.error.col} ${b.error.message}` : '' }))
          .concat(a.schema.microdata.map((it, i) => ({ source: 'Microdata', index: i + 1, types: it.type || '', error: '' })))
          .concat(a.schema.rdfa.map((it, i) => ({ source: 'RDFa', index: i + 1, types: it.type || '', error: '' }))),
      json: (a) => ({ jsonld: a.schema.jsonld.map((b) => ({ index: b.index, data: b.data, error: b.error, raw: b.error ? b.raw : undefined })), microdata: a.schema.microdata.map(IonSEO.Schema.itemToObject), rdfa: a.schema.rdfa.map(IonSEO.Schema.itemToObject), types: a.schema.types }),
    },
    headers: {
      sheetKey: 'sheetHeaders',
      columns: [col('name', 'colHeader'), col('value', 'colValue')],
      rows: (a) => {
        const http = P.httpFor(a.scan);
        return http && http.headers ? http.headers.list.map((h) => ({ name: h.name, value: h.value })) : [];
      },
      json: (a) => {
        const http = P.httpFor(a.scan);
        return http ? { url: http.url, doc: http.doc, headers: http.doc.headers || {}, cdn: http.headers ? http.headers.cdn : [], redirects: http.redirects } : null;
      },
    },
    indexing: {
      sheetKey: 'sheetIndexing',
      columns: [col('bot', 'colBot'), col('category', 'colCategory'), col('verdict', 'colVerdict'), col('reasons', 'colReasons'), col('robots', 'colResult'), col('rule', 'colRule')],
      rows: (a) => {
        const http = P.httpFor(a.scan);
        const verdicts = new Map(a.indexing.bots.map((b) => [b.bot.id, b]));
        return IonSEO.Bots.robotsMatrix(http ? http.robots : null, a.scan.url).map((m) => {
          const v = verdicts.get(m.bot.id);
          return {
            bot: m.bot.name,
            category: m.bot.category,
            verdict: v ? P.verdictLabel(v, a.indexing.partial) : '',
            reasons: v ? v.reasons.map((r) => t(r.msgKey, ...r.params)).join(' | ') : '',
            robots: m.allowed === null ? '' : m.allowed ? 'allow' : 'disallow',
            rule: m.rule ? `${m.rule.type}: ${m.rule.path} (#${m.rule.line})` : '',
          };
        });
      },
      json: (a) => ({ partial: a.indexing.partial, bots: a.indexing.bots.map((b) => ({ bot: b.bot.id, verdict: b.verdict, status: b.status, reasons: b.reasons, directives: b.directives, robots: b.robots })), sources: a.indexing.sources, canonical: a.canonical, url: a.url }),
    },
    ngrams: {
      sheetKey: 'sheetNgrams',
      columns: [col('n', 'colN'), col('phrase', 'colPhrase'), col('count', 'colCount'), col('density', 'colDensity'), col('title', 'colInTitle'), col('description', 'colInDescription'), col('h1', 'colInH1'), col('h2', 'colInH2'), col('variants', 'colVariants')],
      rows: () => P.contentNgramRows().map((g) => ({ n: g.n, phrase: g.phrase, count: g.count, density: g.density, title: g.title ? t('yes') : '', description: g.description ? t('yes') : '', h1: g.h1 ? t('yes') : '', h2: g.h2 ? t('yes') : '', variants: g.variants ? g.variants.map((v) => `${v.phrase} ×${v.count}`).join(', ') : '' })),
      json: () => P.contentNgramRows(),
    },
    // v1.4.0: encje (F-CNT-06) i TF-IDF vs konkurencja (F-CNT-04) — bez treści pobranych stron.
    entities: {
      sheetKey: 'sheetEntities',
      columns: [col('name', 'colEntity'), col('sources', 'colEntSources'), col('types', 'colEntType'), col('count', 'colCount'), col('sameAs', 'colSameAs'), col('wiki', 'colEntKb')],
      rows: () => P.entityRows(),
      json: () => P.entityJson(),
    },
    // v1.4.0: SERP (F-SERP-01/02) — tylko to, co było widoczne na stronie wyników.
    serp: {
      noAnalysis: true,
      fileKey: 'fileSerp',
      sheetKey: 'sheetSerp',
      columns: [col('pos', 'colPosition'), col('title', 'colTitle'), col('url', 'colUrl'), col('host', 'colHost'), col('snippet', 'colSnippet')],
      rows: () => P.serpRows(),
      json: () => P.serpJson(),
    },
    serpFeatures: {
      noAnalysis: true,
      fileKey: 'fileSerp',
      sheetKey: 'sheetSerpFeatures',
      columns: [col('kind', 'colKind'), col('value', 'colValue'), col('url', 'colUrl')],
      rows: () => P.serpFeatureRows(),
      json: () => P.serpJson(),
    },
    tfidf: {
      sheetKey: 'sheetTfidf',
      columns: [col('n', 'colN'), col('phrase', 'colPhrase'), col('forms', 'colVariants'), col('mine', 'colTfidfMine'), col('compDf', 'colTfidfComp'), col('compAvgCount', 'colTfidfAvg'), col('mineScore', 'colTfidfScoreMine'), col('compAvgScore', 'colTfidfScoreComp'), col('status', 'colTfidfStatus')],
      rows: () => P.tfidfRows(),
      json: () => P.tfidfJson(),
    },
    // v0.2.0: SSR vs CSR per element (F-SSR-02).
    ssr: {
      sheetKey: 'sheetSsr',
      columns: [col('origin', 'colOrigin'), col('kind', 'colKind'), col('value', 'colValue'), col('raw', 'colRaw'), col('confidence', 'colConfidence'), col('changed', 'colChanged'), col('notes', 'colNotes')],
      rows: () => P.ssrRows(),
      json: () => P.ssrJson(),
    },
    // v0.3.0: mapa AJAX — żądania (bez ciał, chyba że zaznaczono) i elementy.
    network: {
      sheetKey: 'sheetNetwork',
      columns: [col('kind', 'colKind'), col('method', 'colMethod'), col('status', 'colStatus'), col('url', 'colUrl'), col('contentType', 'colType'), col('start', 'colStart'), col('duration', 'colDuration'), col('size', 'colSize'), col('source', 'colSource'), col('elements', 'colElements'), col('graphql', 'colGraphql'), col('body', 'colBody')],
      rows: () => P.netRows(),
      json: () => P.netJson(),
    },
    netmap: {
      sheetKey: 'sheetNetMap',
      columns: [col('origin', 'colOrigin'), col('kind', 'colKind'), col('value', 'colValue'), col('request', 'colRequest'), col('method', 'colMethod'), col('confidence', 'colConfidence'), col('appeared', 'colAppeared'), col('script', 'colScript')],
      rows: () => P.netMapRows(),
      json: () => P.netJson(),
    },
    // v0.4.0: wydajność (F-CWV-01/03), statusy linków (F-LNK-02), lista URL (F-HTTP-05).
    perf: {
      sheetKey: 'sheetPerf',
      columns: [col('metric', 'colMetric'), col('value', 'colValue'), col('raw', 'colRawValue'), col('rating', 'colRating'), col('details', 'colDetails')],
      rows: () => P.perfRows(),
      json: () => P.perfJson(),
    },
    resources: {
      sheetKey: 'sheetResources',
      columns: [col('url', 'colUrl'), col('type', 'colType'), col('initiator', 'colInitiator'), col('transfer', 'colTransfer'), col('encoded', 'colEncoded'), col('duration', 'colDuration'), col('blocking', 'colBlocking'), col('size', 'colSizeSource')],
      rows: () => P.perfResourceRows(),
      json: () => P.perfJson(),
    },
    // v1.1.0 (F-HAR-05, HAR-lite): lista żądań z Resource Timing, raport zasobów, cache, ciasteczka (bez wartości).
    requests: {
      sheetKey: 'sheetRequests',
      columns: [col('n', 'colIndex'), col('url', 'colUrl'), col('type', 'colType'), col('host', 'colHost'), col('party', 'colParty'), col('start', 'colStart'), col('duration', 'colDuration'), col('wait', 'colWait'), col('download', 'colDownload'), col('transfer', 'colTransfer'), col('size', 'colDecoded'), col('source', 'colSizeSource'), col('cached', 'resCached'), col('blocking', 'colBlocking')],
      rows: () => P.resRequestRows(),
      json: () => P.resJson(),
    },
    resReport: {
      sheetKey: 'sheetResReport',
      columns: [],
      rows: () => [],
      markdown: () => P.resMarkdown(),
      json: () => P.resJson(),
    },
    cache: {
      sheetKey: 'sheetCache',
      columns: [col('url', 'colUrl'), col('type', 'colType'), col('from', 'colCacheFrom'), col('transfer', 'colTransfer'), col('status', 'colStatus'), col('cacheControl', 'colCacheControl'), col('maxAge', 'colMaxAge'), col('sMaxAge', 'colSMaxAge'), col('age', 'colAge'), col('etag', 'colValidator'), col('lastModified', 'colLastModified'), col('vary', 'colVary'), col('cdn', 'colCdn'), col('headersSource', 'colHeadersSource'), col('issues', 'colIssues')],
      rows: () => P.cacheRows(),
      json: () => P.cacheJson(),
    },
    cookies: {
      sheetKey: 'sheetCookies',
      columns: [col('name', 'colName'), col('domain', 'colDomain'), col('path', 'colPath'), col('expires', 'colExpires'), col('secure', 'colSecure'), col('httpOnly', 'colHttpOnly'), col('sameSite', 'colSameSite'), col('size', 'colSize'), col('party', 'colParty'), col('category', 'colCategory'), col('vendor', 'colOperator'), col('issues', 'colIssues')],
      rows: () => P.cookieRows(),
      json: () => P.cookieJson(),
    },
    // v1.2.0: HAR (lista wpisów aktywnego nagrania/importu, porównanie) i raport Prywatność / RODO.
    harEntries: {
      sheetKey: 'sheetHarEntries',
      noAnalysis: true,
      fileKey: 'fileHar',
      columns: [col('n', 'colIndex'), col('method', 'colMethod'), col('url', 'colUrl'), col('status', 'colStatus'), col('type', 'colType'), col('mime', 'colMime'), col('size', 'colDecoded'), col('transfer', 'colTransfer'), col('time', 'colDuration'), col('cacheControl', 'colCacheControl'), col('fromCache', 'resCached'), col('source', 'colSource')],
      rows: () => P.harEntryRows(),
      json: () => ({ format: 'ion-seo-har-entries', entries: P.harEntryRows() }),
    },
    harCompare: {
      sheetKey: 'sheetHarCompare',
      noAnalysis: true,
      fileKey: 'fileHarCompare',
      columns: [col('metric', 'colMetric'), col('a', 'cmpColA'), col('b', 'cmpColB'), col('diff', 'cwDiffCol'), col('pct', 'cmpColPct')],
      rows: () => P.harCompareRows(),
      markdown: () => P.harCompareMarkdown(),
      json: () => P.harCompareJson(),
    },
    privacy: {
      sheetKey: 'sheetPrivacy',
      columns: [col('area', 'colArea'), col('level', 'colLevel'), col('text', 'colDetails'), col('evidence', 'colEvidence'), col('refs', 'colRefs')],
      rows: () => P.privacyRows(),
      markdown: () => P.privacyMarkdown(),
      json: () => P.privacyJson(),
    },
    // v0.6.0 (ADV, F-HTTP-03): hopy nawigacji karty i ostatniego „Śledź przekierowania”.
    hops: {
      sheetKey: 'sheetHops',
      columns: HOP_COLUMNS,
      rows: (a) => P.hopRows(a.hops && a.hops.hops ? a.hops : null),
      json: (a) => (a.hops && a.hops.hops ? { url: IonSEO.NetRecords.redactUrl(a.scan.url), redirects: a.hops.redirects, finalStatus: a.hops.finalStatus, hops: IonSEO.RedirectChain.redactResult(a.hops).hops, findings: IonSEO.RedirectChain.redactResult(a.hops).findings } : null),
    },
    trace: {
      sheetKey: 'sheetTrace',
      noAnalysis: true,
      fileKey: 'fileTrace',
      columns: HOP_COLUMNS,
      rows: () => P.hopRows(state.urlCheck && state.urlCheck.trace ? state.urlCheck.trace.result : null),
      json: () => (state.urlCheck && state.urlCheck.trace ? { url: IonSEO.NetRecords.redactUrl(state.urlCheck.url), redirects: state.urlCheck.trace.result.redirects, hops: IonSEO.RedirectChain.redactResult({ hops: state.urlCheck.trace.hops }).hops, findings: IonSEO.RedirectChain.redactResult(state.urlCheck.trace.result).findings } : null),
    },
    linkStatus: {
      sheetKey: 'sheetLinkStatus',
      columns: [col('url', 'colUrl'), col('status', 'colStatus'), col('category', 'colCategory'), col('finalUrl', 'colFinalUrl'), col('count', 'colCount'), col('kind', 'colKind'), col('method', 'colMethod'), col('ms', 'colDuration'), col('error', 'colError')],
      rows: () => P.linkStatusRowsForExport(),
      json: () => P.linkStatusJson(),
    },
    // v0.5.0: audyt (F-OVR-05) i walidacja wyników rozszerzonych (F-SCH-02).
    audit: {
      sheetKey: 'sheetAudit',
      columns: [col('category', 'colCategory'), col('rule', 'rpColRule'), col('status', 'colStatus'), col('detail', 'colDetails'), col('weight', 'colWeight'), col('elements', 'colElements')],
      rows: () => P.auditRows(),
      json: () => P.auditJson(),
    },
    rich: {
      sheetKey: 'sheetRich',
      // v0.6.0 (S12): reguła (rodzina / Merchant listing), kod, wartość, stan reguł.
      columns: [col('type', 'colType'), col('family', 'colFamily'), col('rule', 'colRule'), col('source', 'colSource'), col('severity', 'colSeverity'), col('code', 'colCode'), col('issue', 'colIssues'), col('property', 'colProperty'), col('value', 'colValue'), col('rulesDate', 'colRulesDate')],
      rows: () => P.richRows(),
      json: (a) => P.richJson(a),
    },
    // Lista URL nie zależy od analizy karty (noAnalysis).
    batch: {
      sheetKey: 'sheetBatch',
      noAnalysis: true,
      fileKey: 'fileBatch',
      columns: BATCH_COLUMNS,
      rows: () => P.batchRows(),
      json: () => P.batchJson(),
    },
    social: {
      sheetKey: 'sheetSocial',
      columns: [col('key', 'colTag'), col('value', 'colValue')],
      rows: (a) => a.social.og.concat(a.social.twitter),
      json: (a) => ({ og: a.social.og, twitter: a.social.twitter, card: a.social.card }),
    },
  };
  // Raport XLSX: kolejność arkuszy.
  const REPORT = ['summary', 'audit', 'findings', 'indexing', 'headers', 'headings', 'links', 'linkStatus', 'duplicates', 'images', 'schema', 'rich', 'ssr', 'netmap', 'perf', 'resources', 'requests', 'cache', 'cookies', 'social'];

  function columnsOf(def) {
    return def.columns.map((c) => ({ key: c.key, label: t(c.labelKey) }));
  }

  function host(a) {
    try {
      return new URL(a.meta.url).hostname;
    } catch {
      return 'strona';
    }
  }

  // F-EXP-04: podsumowanie + problemy + nagłówki jako Markdown.
  P.summaryMarkdown = function summaryMarkdown(a) {
    const lines = [`# Ion SEO — ${a.meta.url}`, '', t('mdGenerated', new Date().toISOString().slice(0, 16).replace('T', ' ')), '', `## ${t('summaryTitle')}`, ''];
    lines.push(Export.rowsToMarkdown(summaryRows(a), columnsOf(TABLES.summary)));
    lines.push(`## ${t('findingsTitle')}`, '');
    const findings = P.allFindings(a);
    if (!findings.length) lines.push(t('findingsNone'));
    for (const f of findings) lines.push(`- **${t(SEVERITY_KEYS[f.severity])}** — ${t(f.msgKey, ...f.params)}`);
    lines.push('', `## ${t('headingsTitle')}`, '', IonSEO.Headings.toMarkdown(a.headings.headings).trimEnd());
    if (a.links.duplicateGroups.length) {
      lines.push('', `## ${t('dupTitle')}`, '', Export.rowsToMarkdown(TABLES.duplicates.rows(a), columnsOf(TABLES.duplicates)).trimEnd());
    }
    return lines.join('\n') + '\n';
  };

  P.exportTable = async function exportTable(id, format) {
    const a = state.analysis;
    const def0 = TABLES[id];
    if (!a && !(def0 && def0.noAnalysis)) return null;
    const base = Export.filenameBase(a && !(def0 && def0.noAnalysis) ? host(a) : t(def0.fileKey), id === 'report' ? t('fileReport') : t(TABLES[id].sheetKey));
    if (id === 'report') {
      if (format === 'md') return Export.downloadMarkdown(P.summaryMarkdown(a), base);
      return Export.exportXlsx(REPORT.map((k) => ({ name: t(TABLES[k].sheetKey), columns: columnsOf(TABLES[k]), rows: TABLES[k].rows(a) })), base);
    }
    const def = TABLES[id];
    if (format === 'json') return Export.exportJson(def.json(a), base);
    if (format === 'csv') return Export.exportCsv(def.rows(a), columnsOf(def), base, (await P.Storage.getSettings()).csvDelimiter);
    if (format === 'xlsx') return Export.exportXlsx([{ name: t(def.sheetKey), columns: columnsOf(def), rows: def.rows(a) }], base);
    if (format === 'md') return Export.downloadMarkdown(def.markdown ? def.markdown(a) : Export.rowsToMarkdown(def.rows(a), columnsOf(def)), base);
    return null;
  };

  const FORMAT_KEYS = { csv: 'fmtCsv', json: 'fmtJson', xlsx: 'fmtXlsx', md: 'fmtMd' };

  // <div data-export-bar="links" data-formats="csv,json,xlsx,md"> → przyciski.
  P.bindExportEvents = function bindExportEvents() {
    for (const bar of document.querySelectorAll('[data-export-bar]')) {
      bar.textContent = '';
      bar.appendChild(P.el('span', 'ion-muted', t('exportLabel')));
      for (const fmt of (bar.dataset.formats || 'csv,json,xlsx,md').split(',')) {
        const btn = P.el('button', 'ion-btn secondary ion-btn-small', t(FORMAT_KEYS[fmt]));
        btn.type = 'button';
        btn.dataset.export = bar.dataset.exportBar;
        btn.dataset.format = fmt;
        P.tip(btn, 'tipExportFormat', t(FORMAT_KEYS[fmt]));
        btn.addEventListener('click', () => P.exportTable(bar.dataset.exportBar, fmt));
        bar.appendChild(btn);
      }
    }
    P.els.btnCopySummaryMd.addEventListener('click', () => state.analysis && P.copyText(P.summaryMarkdown(state.analysis), P.els.exportStatus));
  };

  P.EXPORT_TABLES = TABLES;
})();
