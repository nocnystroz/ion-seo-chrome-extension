/*
 * Ion SEO — analiza obrazów z PageScan (F-IMG-01, F-IMG-02, F-IMG-03).
 * Czysta logika. Waga obrazu pochodzi z Resource Timing (encodedBodySize);
 * dla zasobów z innej domeny bez Timing-Allow-Origin i dla data:/blob:
 * przeglądarka jej nie podaje — wtedy `bytes` = null („nieznana”), a nie 0.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const HEAVY_BYTES = 200 * 1024;
  const OVERSIZE_RATIO = 2;

  function finding(id, severity, msgKey, params, elementIds) {
    return { id, severity, msgKey, params: params || [], elementIds: elementIds || [] };
  }

  function formatOf(url) {
    const s = String(url || '');
    const data = /^data:image\/([a-z0-9.+-]+)/i.exec(s);
    if (data) return data[1].toLowerCase().replace('svg+xml', 'svg').replace('jpeg', 'jpg');
    const m = /\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(s.split('?')[0]);
    if (!m) return null;
    const ext = m[1].toLowerCase();
    return ext === 'jpeg' ? 'jpg' : ext;
  }

  function issuesOf(img) {
    const out = [];
    // v1.6.2 (WL-19): piksel śledzący (≤ 1×1) i obraz dekoracyjny (aria-hidden / role=presentation) nie są „brakiem alt”.
    const decorative = !!img.ariaHidden || (img.naturalW > 0 && img.naturalW <= 1 && img.naturalH <= 1);
    if ((img.alt === null || img.alt === undefined) && !decorative) out.push('no-alt');
    if (img.broken) out.push('broken');
    // SVG to wektor (naturalWidth z viewBox / 300 domyślnie), a obraz dokładnie 2× to poprawna praktyka HiDPI — „za duży” dopiero powyżej 2×.
    const vector = formatOf(img.currentSrc || img.abs || img.src || '') === 'svg';
    if (!vector && img.renderedW > 0 && img.naturalW > 0 && (img.naturalW > img.renderedW * OVERSIZE_RATIO || img.naturalH > img.renderedH * OVERSIZE_RATIO) && img.renderedH > 0) {
      out.push('oversized');
    }
    if (img.bytes !== null && img.bytes !== undefined && img.bytes > HEAVY_BYTES) out.push('heavy');
    if (!img.widthAttr || !img.heightAttr) out.push('no-dims');
    if (!img.src && img.lazySrc) out.push('lazy-js');
    return out;
  }

  function analyze(scan) {
    const images = (scan.images || []).map((img) => Object.assign({}, img, { format: formatOf(img.currentSrc || img.abs || img.lazySrc), issues: issuesOf(img) }));
    const has = (issue) => images.filter((i) => i.issues.includes(issue));
    const ids = (list) => list.map((i) => i.id);
    const findings = [];
    const rules = [
      ['no-alt', 'images-no-alt', 'warning', 'findImagesNoAlt'],
      ['broken', 'images-broken', 'error', 'findImagesBroken'],
      ['oversized', 'images-oversized', 'warning', 'findImagesOversized'],
      ['heavy', 'images-heavy', 'warning', 'findImagesHeavy'],
      ['no-dims', 'images-no-dims', 'info', 'findImagesNoDims'],
      ['lazy-js', 'images-lazy-js', 'info', 'findImagesLazyJs'],
    ];
    for (const [issue, id, severity, key] of rules) {
      const list = has(issue);
      if (list.length) findings.push(finding(id, severity, key, [list.length], ids(list)));
    }
    const known = images.filter((i) => typeof i.bytes === 'number');
    return {
      images,
      background: scan.backgroundImages || null,
      summary: {
        total: images.length,
        noAlt: has('no-alt').length,
        emptyAlt: images.filter((i) => i.alt === '').length,
        broken: has('broken').length,
        oversized: has('oversized').length,
        heavy: has('heavy').length,
        noDims: has('no-dims').length,
        lazy: images.filter((i) => i.loading === 'lazy').length,
        bytesKnown: known.length,
        bytesTotal: known.reduce((s, i) => s + i.bytes, 0),
      },
      findings,
    };
  }

  IonSEO.Images = { HEAVY_BYTES, OVERSIZE_RATIO, formatOf, issuesOf, analyze };
})(typeof window !== 'undefined' ? window : self);
