/*
 * Ion SEO — analiza danych <head> z PageScan (F-OVR-01): title, description,
 * meta robots, canonical, lang, hreflang, viewport, charset. Czysta logika
 * (bez DOM i chrome.*), działa w panelu i w testach.
 *
 * Wynik zawiera `findings`: [{id, severity, msgKey, params}] — tekst
 * komunikatu tłumaczy panel (shared/strings.js, klucz msgKey).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const ROBOTS_NAMES = ['robots', 'googlebot', 'googlebot-news', 'bingbot'];

  function finding(id, severity, msgKey, params) {
    return { id, severity, msgKey, params: params || [] };
  }

  function metaByName(scan, name) {
    return (scan.metas || []).filter((m) => (m.name || '').toLowerCase() === name);
  }

  // „noindex, nofollow, max-snippet:50” → ['noindex','nofollow','max-snippet:50']
  function parseRobots(content) {
    return String(content || '')
      .split(',')
      .map((d) => d.trim().toLowerCase().replace(/\s*:\s*/, ':'))
      .filter(Boolean);
  }

  // Porównanie adresów bez fragmentu (#…) i z normalizacją hosta/portu.
  function sameUrl(a, b) {
    try {
      const x = new URL(a);
      const y = new URL(b);
      x.hash = '';
      y.hash = '';
      return x.href === y.href;
    } catch {
      return false;
    }
  }

  // opts.limits (v0.5.0, F-CFG-01): progi z Ustawień — {title:{minChars,
  // maxChars, maxPx}, description:{…}}; bez nich domyślne z serpWidth.js.
  function analyze(scan, opts = {}) {
    const SW = IonSEO.SerpWidth;
    const limits = opts.limits || {};
    const findings = [];

    // ---- title ----
    const titles = scan.titles || [];
    const titleText = titles.length ? titles[0] : '';
    const title = Object.assign({ text: titleText, count: titles.length }, SW.evaluate('title', titleText, limits.title));
    if (!titles.length || !titleText) findings.push(finding('title-missing', 'error', 'findTitleMissing'));
    else {
      if (titles.length > 1) findings.push(finding('title-multiple', 'warning', 'findTitleMultiple', [titles.length]));
      if (title.tooShortChars) findings.push(finding('title-short', 'warning', 'findTitleShort', [title.chars]));
      if (title.tooLongPx) findings.push(finding('title-long-px', 'warning', 'findTitleLongPx', [title.px, title.maxPx]));
      else if (title.tooLongChars) findings.push(finding('title-long-chars', 'info', 'findTitleLongChars', [title.chars]));
    }

    // ---- description ----
    const descs = metaByName(scan, 'description');
    const descText = descs.length ? String(descs[0].content || '').trim() : '';
    const description = Object.assign({ text: descText, count: descs.length }, SW.evaluate('description', descText, limits.description));
    if (!descs.length || !descText) findings.push(finding('description-missing', 'warning', 'findDescriptionMissing'));
    else {
      if (descs.length > 1) findings.push(finding('description-multiple', 'warning', 'findDescriptionMultiple', [descs.length]));
      if (description.tooShortChars) findings.push(finding('description-short', 'info', 'findDescriptionShort', [description.chars]));
      if (description.tooLongPx) findings.push(finding('description-long-px', 'warning', 'findDescriptionLongPx', [description.px, description.maxPx]));
    }

    // ---- meta robots (wszystkie boty; szczegóły per bot: v0.1.3) ----
    const robots = [];
    for (const name of ROBOTS_NAMES) {
      for (const m of metaByName(scan, name)) robots.push({ name, content: m.content || '', directives: parseRobots(m.content) });
    }
    const general = robots.filter((r) => r.name === 'robots' || r.name === 'googlebot');
    const noindex = general.some((r) => r.directives.includes('noindex') || r.directives.includes('none'));
    const nofollow = general.some((r) => r.directives.includes('nofollow') || r.directives.includes('none'));
    if (noindex) findings.push(finding('robots-noindex', 'error', 'findRobotsNoindex'));
    if (nofollow) findings.push(finding('robots-nofollow', 'warning', 'findRobotsNofollow'));

    // ---- canonical ----
    const canonicals = scan.canonical || [];
    let canonicalStatus = 'missing';
    if (!canonicals.length) findings.push(finding('canonical-missing', 'info', 'findCanonicalMissing'));
    else {
      const c = canonicals[0];
      canonicalStatus = sameUrl(c.abs, scan.url) ? 'self' : 'other';
      if (canonicals.length > 1) {
        canonicalStatus = 'multiple';
        findings.push(finding('canonical-multiple', 'error', 'findCanonicalMultiple', [canonicals.length]));
      }
      if (!/^https?:\/\//i.test(String(c.href || '').trim())) findings.push(finding('canonical-relative', 'warning', 'findCanonicalRelative', [c.href]));
      if (canonicals.some((x) => x.inBody)) findings.push(finding('canonical-in-body', 'error', 'findCanonicalInBody'));
      if (canonicalStatus === 'other') findings.push(finding('canonical-other', 'warning', 'findCanonicalOther', [c.abs]));
    }

    // ---- lang, hreflang, viewport, charset ----
    if (!scan.lang) findings.push(finding('lang-missing', 'warning', 'findLangMissing'));
    const viewport = metaByName(scan, 'viewport')[0];
    if (!viewport) findings.push(finding('viewport-missing', 'warning', 'findViewportMissing'));
    const charset = (scan.metas || []).find((m) => m.charset || (m.httpEquiv || '').toLowerCase() === 'content-type');
    if (!charset) findings.push(finding('charset-missing', 'info', 'findCharsetMissing'));

    return {
      url: scan.url,
      title,
      description,
      robots,
      noindex,
      nofollow,
      canonical: { list: canonicals, status: canonicalStatus, href: canonicals.length ? canonicals[0].abs : null },
      lang: scan.lang || null,
      hreflang: scan.hreflang || [],
      viewport: viewport ? viewport.content : null,
      charset: charset ? charset.charset || charset.content : null,
      findings,
    };
  }

  IonSEO.Meta = { ROBOTS_NAMES, parseRobots, sameUrl, analyze };
})(typeof window !== 'undefined' ? window : self);
