/*
 * Ion SEO — spójność canonical (F-IDX-01): <link rel=canonical> w
 * wyrenderowanym DOM vs w surowym HTML (re-fetch) vs nagłówek `Link` vs
 * og:url vs hreflang wskazujący stronę; stan celu canonical (status,
 * przekierowanie, noindex) z osobnego pobrania. Czysta logika.
 *
 * Wielokrotny / względny / w <body> canonical zgłasza już shared/seo/meta.js
 * (dla DOM) — tu tylko rozbieżności między źródłami i problemy celu.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  function finding(id, severity, msgKey, params) {
    return { id, severity, msgKey, params: params || [] };
  }

  function noHash(url) {
    try {
      const u = new URL(url);
      u.hash = '';
      return u.href;
    } catch {
      return String(url || '');
    }
  }

  const same = (a, b) => !!a && !!b && noHash(a) === noHash(b);

  /*
   * analyze({ url, scan, raw, headers, target }) → {
   *   sources:[{source:'dom'|'raw'|'header'|'og', value}], effective, status:'self'|'other'|'none',
   *   target, findings }
   * `raw` = RawDoc albo null (bez re-fetcha), `headers` = HttpHeaders.analyze albo null,
   * `target` = wynik sprawdzenia celu albo null.
   */
  function analyze({ url, scan, raw, headers, target }) {
    const findings = [];
    const pageUrl = noHash(url || scan.url);
    const dom = (scan.canonical || []).map((c) => c.abs);
    const rawList = raw ? raw.canonical.map((c) => c.abs) : null;
    const header = headers ? headers.canonical.map((c) => c.abs) : null;
    const og = (scan.metas || []).filter((m) => (m.property || '').toLowerCase() === 'og:url').map((m) => m.content);
    const sources = [];
    for (const v of dom) sources.push({ source: 'dom', value: v });
    for (const v of rawList || []) sources.push({ source: 'raw', value: v });
    for (const v of header || []) sources.push({ source: 'header', value: v });
    for (const v of og) sources.push({ source: 'og', value: v });

    if (rawList) {
      if (!rawList.length && dom.length) findings.push(finding('canonical-js-added', 'warning', 'findCanonicalJsAdded', [dom[0]]));
      else if (rawList.length && !dom.length) findings.push(finding('canonical-js-removed', 'warning', 'findCanonicalJsRemoved', [rawList[0]]));
      else if (rawList.length && dom.length && !same(rawList[0], dom[0])) findings.push(finding('canonical-js-changed', 'error', 'findCanonicalJsChanged', [rawList[0], dom[0]]));
    }
    if (header && header.length) {
      if (header.length > 1) findings.push(finding('canonical-header-multiple', 'error', 'findCanonicalHeaderMultiple', [header.length]));
      const html = dom[0] || (rawList && rawList[0]);
      if (html && !same(header[0], html)) findings.push(finding('canonical-header-mismatch', 'error', 'findCanonicalHeaderMismatch', [header[0], html]));
    }
    // Wyrenderowany DOM pierwszy (to widzi Google po renderowaniu), potem
    // nagłówek, potem surowy HTML.
    const effective = dom[0] || (header && header[0]) || (rawList && rawList[0]) || null;
    const trackingOnly = !!effective && !same(effective, pageUrl) && !!IonSEO.Links && IonSEO.Links.sameIgnoringTracking(effective, pageUrl); // WL-07
    const status = !effective ? 'none' : same(effective, pageUrl) || trackingOnly ? 'self' : 'other';

    const hreflang = scan.hreflang || [];
    if (hreflang.length && !hreflang.some((h) => same(h.abs, pageUrl) || (effective && same(h.abs, effective)))) {
      findings.push(finding('hreflang-no-self', 'info', 'findHreflangNoSelf', [hreflang.length]));
    }

    if (target && status === 'other') {
      if (target.error === 'needs-permission') findings.push(finding('canonical-target-permission', 'info', 'findCanonicalTargetPermission', [target.origin || '']));
      else if (target.error) findings.push(finding('canonical-target-error', 'warning', 'findCanonicalTargetError', [target.url]));
      else {
        if (target.status >= 300) findings.push(finding('canonical-target-status', 'error', 'findCanonicalTargetStatus', [target.status, target.url]));
        if (target.redirected) findings.push(finding('canonical-target-redirect', 'warning', 'findCanonicalTargetRedirect', [target.url, target.finalUrl]));
        if (target.noindex) findings.push(finding('canonical-target-noindex', 'error', 'findCanonicalTargetNoindex', [target.url]));
        if (target.canonical && !same(target.canonical, target.finalUrl || target.url)) findings.push(finding('canonical-target-chain', 'warning', 'findCanonicalTargetChain', [target.canonical]));
      }
    }
    return { sources, dom, raw: rawList, header, og, effective, status, target: target || null, findings };
  }

  // Wynik pobrania celu canonical (HttpRead) → podsumowanie dla analyze().
  function summarizeTarget(res, url) {
    if (!res) return null;
    if (!res.ok) return { url, error: res.error || 'network', origin: res.origin || null };
    const parsed = IonSEO.RawDoc.parse(res.text, res.finalUrl || url);
    const headers = IonSEO.HttpHeaders.analyze(res.headers, res.finalUrl || url);
    const directives = parsed.robots
      .filter((r) => r.name === 'robots' || r.name === 'googlebot')
      .flatMap((r) => r.directives)
      .concat(headers.xRobots.filter((g) => !g.ua || g.ua === 'googlebot').flatMap((g) => g.directives));
    return {
      url,
      status: res.status,
      finalUrl: res.finalUrl,
      redirected: !!res.redirected,
      noindex: directives.includes('noindex') || directives.includes('none'),
      canonical: (parsed.canonical[0] && parsed.canonical[0].abs) || (headers.canonical[0] && headers.canonical[0].abs) || null,
    };
  }

  IonSEO.Canonical = { analyze, summarizeTarget, noHash, same };
})(typeof window !== 'undefined' ? window : self);
