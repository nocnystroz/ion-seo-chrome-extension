/*
 * Ion SEO — analiza linków z PageScan (F-LNK-01, F-LNK-04, F-LNK-05).
 * Czysta logika (bez DOM i chrome.*).
 *
 * Rodzaj linku (`kind`):
 *  internal / external — http(s); „wewnętrzny” = ten sam host z dokładnością
 *    do „www.” (D-22; bez listy sufiksów publicznych subdomeny są zewnętrzne),
 *  other — mailto:, tel:, inne schematy,
 *  no-href / javascript / hash — <a> bez href, href="javascript:…", href="#"
 *    lub pusty: Google nie podąży za takim linkiem (niecrawlowalne).
 * Duplikaty targetów (F-LNK-07): linki http(s) grupowane po
 * znormalizowanym adresie (normalizeTarget) — z flagami niespójności.
 * Pseudo-linki (scan.pseudoLinks): elementy inne niż <a>, które udają link
 * (role="link", onclick, data-href) — heurystyka, bo listenerów JS dodanych
 * przez addEventListener nie widać bez CDP.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const UNCRAWLABLE = ['no-href', 'javascript', 'hash'];
  // Anchory, które nic nie mówią o celu linku (PL + EN), po normalizacji.
  const GENERIC_ANCHORS = new Set([
    'kliknij', 'kliknij tutaj', 'kliknij tu', 'tutaj', 'tu', 'więcej', 'czytaj więcej', 'czytaj dalej', 'zobacz', 'zobacz więcej',
    'sprawdź', 'dowiedz się więcej', 'link', 'strona', 'dalej', 'przejdź', 'szczegóły',
    'click here', 'click', 'here', 'more', 'read more', 'learn more', 'see more', 'this', 'link here', 'details', 'continue',
  ]);

  // Parametry śledzące pomijane przy grupowaniu (opcja ignoreTracking).
  const TRACKING_PARAMS = /^(utm_[a-z0-9_]+|gclid|gbraid|wbraid|dclid|fbclid|msclkid|yclid|igshid|mc_cid|mc_eid|_ga|_gl|ref_src|srsltid)$/i;

  // Klucz grupy F-LNK-07: bez schematu (http = https), host małymi literami
  // bez „www.”, bez #fragmentu i końcowego „/”, parametry posortowane
  // (opcjonalnie bez śledzących). Ścieżka zachowuje wielkość liter.
  function normalizeTarget(abs, { ignoreTracking = true } = {}) {
    let u;
    try {
      u = new URL(abs);
    } catch {
      return null;
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const params = [...u.searchParams.entries()].filter(([k]) => !(ignoreTracking && TRACKING_PARAMS.test(k)));
    params.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
    const query = params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
    const port = u.port && !((u.protocol === 'http:' && u.port === '80') || (u.protocol === 'https:' && u.port === '443')) ? `:${u.port}` : '';
    const path = u.pathname.replace(/\/+$/, '');
    return `${hostKey(u.hostname)}${port}${path}${query ? `?${query}` : ''}`;
  }

  function hostKey(host) {
    return String(host || '').toLowerCase().replace(/^www\./, '');
  }

  function classify(link, pageHost) {
    const raw = link.href;
    if (raw === null || raw === undefined) return 'no-href';
    const trimmed = String(raw).trim();
    if (/^javascript:/i.test(trimmed)) return 'javascript';
    if (trimmed === '' || trimmed === '#') return 'hash';
    let u;
    try {
      u = new URL(link.abs);
    } catch {
      return 'other';
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'other';
    return hostKey(u.hostname) === pageHost ? 'internal' : 'external';
  }

  function anchorText(link) {
    return link.text || link.imgAlts || link.ariaLabel || link.title || '';
  }

  function withoutHash(abs) {
    const i = String(abs || '').indexOf('#');
    return i >= 0 ? abs.slice(0, i) : abs;
  }

  function finding(id, severity, msgKey, params, elementIds) {
    return { id, severity, msgKey, params: params || [], elementIds: elementIds || [] };
  }

  function countBy(list, fn) {
    const m = new Map();
    for (const x of list) {
      const k = fn(x);
      m.set(k, (m.get(k) || 0) + 1);
    }
    return m;
  }

  function duplicateGroup(key, list) {
    const anchors = countBy(list, (l) => l.anchor);
    const distinctAnchors = new Set(list.map((l) => l.anchor.toLowerCase()));
    const relOf = (l) => (l.rel.length ? l.rel.join(' ') : '');
    const follow = list.some((l) => !l.nofollow);
    const nofollow = list.some((l) => l.nofollow);
    const variants = [...new Set(list.map((l) => l.targetUrl))];
    const inMain = list.filter((l) => l.section === 'main').length;
    return {
      key,
      count: list.length,
      kind: list[0].kind,
      ids: list.map((l) => l.id),
      variants,
      anchors: [...anchors.entries()].map(([anchor, count]) => ({ anchor, count })).sort((a, b) => b.count - a.count),
      sections: Object.fromEntries(countBy(list, (l) => l.section)),
      rels: [...new Set(list.map(relOf))],
      inMain,
      flags: {
        diffAnchors: distinctAnchors.size > 1,
        mixedRel: follow && nofollow,
        multiMain: inMain > 1,
        variants: variants.length > 1,
      },
    };
  }

  // options.ignoreTracking (domyślnie true): pomijaj utm_*, gclid, fbclid…
  // przy grupowaniu duplikatów (F-LNK-07).
  function analyze(scan, options = {}) {
    let pageHost = '';
    try {
      pageHost = hostKey(new URL(scan.url).hostname);
    } catch {
      /* brak */
    }
    const links = (scan.links || []).map((l) => {
      const kind = classify(l, pageHost);
      const rel = l.rel || [];
      const anchor = anchorText(l);
      return Object.assign({}, l, {
        kind,
        // v1.6.2 (WL-17): kotwica bez href (name / id / aria-current) — `benign` ustawia skan — nie jest „linkiem niedostępnym”.
        crawlable: !UNCRAWLABLE.includes(kind) || !!l.benign,
        nofollow: rel.includes('nofollow'),
        sponsored: rel.includes('sponsored'),
        ugc: rel.includes('ugc'),
        anchor,
        anchorType: l.text ? 'text' : l.hasImg ? 'image' : 'empty',
        targetUrl: withoutHash(l.abs),
      });
    });

    // F-LNK-07: grupy po znormalizowanym targecie (tylko linki http(s)).
    const groupsByKey = new Map();
    for (const l of links) {
      l.targetKey = l.kind === 'internal' || l.kind === 'external' ? normalizeTarget(l.abs, options) : null;
      if (!l.targetKey) continue;
      if (!groupsByKey.has(l.targetKey)) groupsByKey.set(l.targetKey, []);
      groupsByKey.get(l.targetKey).push(l);
    }
    for (const l of links) l.dupCount = l.targetKey ? groupsByKey.get(l.targetKey).length : 0;
    const duplicateGroups = [...groupsByKey.entries()]
      .filter(([, list]) => list.length > 1)
      .map(([key, list]) => duplicateGroup(key, list))
      .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));

    const pseudo = (scan.pseudoLinks || []).map((p) => Object.assign({}, p, { kind: 'pseudo' }));
    const web = links.filter((l) => l.kind === 'internal' || l.kind === 'external');
    const uncrawlable = links.filter((l) => !l.crawlable);
    const emptyAnchor = web.filter((l) => !l.anchor);
    const imageNoAlt = web.filter((l) => l.anchorType === 'image' && !l.imgAlts && !l.ariaLabel && !l.title);
    const generic = web.filter((l) => l.anchor && GENERIC_ANCHORS.has(l.anchor.toLowerCase().replace(/[.!…:»›→]+$/u, '').trim()));

    // Najczęstsze anchory (F-LNK-04).
    const counts = new Map();
    for (const l of web) {
      if (!l.anchor) continue;
      const key = l.anchor.toLowerCase();
      const e = counts.get(key) || { anchor: l.anchor, count: 0, internal: 0, external: 0 };
      e.count++;
      e[l.kind]++;
      counts.set(key, e);
    }
    const topAnchors = [...counts.values()].sort((a, b) => b.count - a.count || a.anchor.localeCompare(b.anchor)).slice(0, 10);

    const summary = {
      total: links.length,
      internal: links.filter((l) => l.kind === 'internal').length,
      external: links.filter((l) => l.kind === 'external').length,
      other: links.filter((l) => l.kind === 'other').length,
      uncrawlable: uncrawlable.length + pseudo.length,
      nofollow: links.filter((l) => l.nofollow).length,
      sponsored: links.filter((l) => l.sponsored).length,
      ugc: links.filter((l) => l.ugc).length,
      emptyAnchor: emptyAnchor.length,
      imageLinks: web.filter((l) => l.anchorType === 'image').length,
      uniqueInternal: new Set(links.filter((l) => l.kind === 'internal').map((l) => l.targetKey)).size,
      duplicates: duplicateGroups.length,
    };

    const findings = [];
    const ids = (list) => list.map((l) => l.id);
    if (uncrawlable.length || pseudo.length) {
      findings.push(finding('links-uncrawlable', 'warning', 'findLinksUncrawlable', [uncrawlable.length + pseudo.length], ids(uncrawlable).concat(ids(pseudo))));
    }
    if (emptyAnchor.length) findings.push(finding('links-empty-anchor', 'warning', 'findLinksEmptyAnchor', [emptyAnchor.length], ids(emptyAnchor)));
    if (imageNoAlt.length) findings.push(finding('links-image-no-alt', 'warning', 'findLinksImageNoAlt', [imageNoAlt.length], ids(imageNoAlt)));
    if (generic.length) findings.push(finding('links-generic-anchor', 'info', 'findLinksGenericAnchor', [generic.length], ids(generic)));
    if (!summary.internal) findings.push(finding('links-no-internal', 'info', 'findLinksNoInternal'));
    const flagged = (flag) => duplicateGroups.filter((g) => g.flags[flag]);
    const mixed = flagged('mixedRel');
    if (mixed.length) findings.push(finding('links-dup-mixed-rel', 'warning', 'findLinksDupMixedRel', [mixed.length], mixed.flatMap((g) => g.ids)));
    const multiMain = flagged('multiMain');
    if (multiMain.length) findings.push(finding('links-dup-main', 'info', 'findLinksDupMain', [multiMain.length], multiMain.flatMap((g) => g.ids)));
    const variants = flagged('variants');
    if (variants.length) findings.push(finding('links-dup-variants', 'info', 'findLinksDupVariants', [variants.length], variants.flatMap((g) => g.ids)));

    return { links, pseudo, summary, topAnchors, duplicateGroups, genericIds: ids(generic), findings };
  }

  // v1.6.1 (WL-07): czy adresy różnią się WYŁĄCZNIE parametrami śledzącymi (adres z kampanii vs canonical bez nich)?
  // `?page=2` itp. to inny adres — wtedy false. Bez fragmentu (#…).
  function sameIgnoringTracking(a, b) {
    try {
      const norm = (v) => {
        const u = new URL(v);
        u.hash = '';
        for (const k of [...u.searchParams.keys()]) if (TRACKING_PARAMS.test(k)) u.searchParams.delete(k);
        u.searchParams.sort();
        return u.href;
      };
      return norm(a) === norm(b);
    } catch {
      return false;
    }
  }

  IonSEO.Links = { sameIgnoringTracking, UNCRAWLABLE, GENERIC_ANCHORS, TRACKING_PARAMS, normalizeTarget, classify, analyze };
})(typeof window !== 'undefined' ? window : self);
