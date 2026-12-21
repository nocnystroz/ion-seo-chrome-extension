/*
 * Ion SEO — Open Graph i Twitter Cards (F-SOC-01). Czysta logika na
 * scan.metas + canonical. Wymiary og:image panel mierzy dopiero po
 * kliknięciu (D-23: pobranie obrazu to żądanie do jego serwera).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  function finding(id, severity, msgKey, params) {
    return { id, severity, msgKey, params: params || [] };
  }

  function tagKey(m) {
    return String(m.property || m.name || '').trim().toLowerCase();
  }

  function analyze(scan, meta) {
    const og = [];
    const twitter = [];
    for (const m of scan.metas || []) {
      const key = tagKey(m);
      if (key.startsWith('og:')) og.push({ key, value: m.content || '' });
      else if (key.startsWith('twitter:')) twitter.push({ key, value: m.content || '' });
    }
    const first = (list, key) => {
      const e = list.find((x) => x.key === key);
      return e ? e.value : null;
    };
    const ogv = (k) => first(og, `og:${k}`);
    const tw = (k) => first(twitter, `twitter:${k}`);

    const findings = [];
    if (!og.length) findings.push(finding('og-missing', 'warning', 'findOgMissing'));
    else {
      for (const [k, sev] of [['title', 'warning'], ['image', 'warning'], ['description', 'info'], ['url', 'info'], ['type', 'info']]) {
        if (!ogv(k)) findings.push(finding(`og-no-${k}`, sev, 'findOgFieldMissing', [`og:${k}`]));
      }
    }
    const image = ogv('image') || tw('image');
    if (image && !/^https?:\/\//i.test(image.trim())) findings.push(finding('og-image-relative', 'warning', 'findOgImageRelative', [image]));
    const ogUrl = ogv('url');
    const canonical = meta && meta.canonical && meta.canonical.href;
    if (ogUrl && canonical && !IonSEO.Meta.sameUrl(ogUrl, canonical)) findings.push(finding('og-url-canonical', 'warning', 'findOgUrlCanonical', [ogUrl, canonical]));
    if (!tw('card')) findings.push(finding('twitter-no-card', 'info', 'findTwitterNoCard'));

    let domain = '';
    try {
      domain = new URL(ogUrl || scan.url).hostname;
    } catch {
      /* brak */
    }
    let imageAbs = null;
    if (image) {
      try {
        imageAbs = new URL(image.trim(), scan.baseUrl || scan.url).href;
      } catch {
        imageAbs = null;
      }
    }
    return {
      og,
      twitter,
      card: {
        title: ogv('title') || tw('title') || (meta && meta.title.text) || '',
        description: ogv('description') || tw('description') || (meta && meta.description.text) || '',
        image: imageAbs,
        domain,
        twitterCard: tw('card'),
        declaredWidth: ogv('image:width'),
        declaredHeight: ogv('image:height'),
      },
      findings,
    };
  }

  IonSEO.Social = { analyze };
})(typeof window !== 'undefined' ? window : self);
