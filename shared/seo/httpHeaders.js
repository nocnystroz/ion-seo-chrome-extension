/*
 * Ion SEO — analiza nagłówków odpowiedzi dokumentu (F-HTTP-01): nagłówek
 * `Link` (canonical, hreflang), `X-Robots-Tag` (także z prefiksem bota),
 * `Refresh`, wykrycie CDN i lista nagłówków ważnych dla SEO. Czysta logika.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  // Nagłówki wyróżniane w tabeli (kolejność = kolejność w UI).
  const IMPORTANT = [
    'x-robots-tag', 'link', 'content-type', 'content-language', 'cache-control', 'vary',
    'last-modified', 'etag', 'expires', 'age', 'refresh', 'server', 'x-powered-by',
    'content-encoding', 'content-length', 'strict-transport-security',
  ];

  // Znane dyrektywy robots (te z wartością po „:” nie są prefiksem bota).
  const DIRECTIVES = [
    'all', 'index', 'follow', 'noindex', 'nofollow', 'none', 'noarchive', 'nocache', 'nosnippet', 'noimageindex',
    'notranslate', 'indexifembedded', 'max-snippet', 'max-image-preview', 'max-video-preview', 'unavailable_after',
  ];

  // Dzieli po przecinkach poza <…> i cudzysłowami.
  function splitTopLevel(value) {
    const out = [];
    let cur = '';
    let inAngle = false;
    let inQuote = false;
    for (const ch of String(value || '')) {
      if (ch === '"' && !inAngle) inQuote = !inQuote;
      else if (ch === '<' && !inQuote) inAngle = true;
      else if (ch === '>' && !inQuote) inAngle = false;
      if (ch === ',' && !inAngle && !inQuote) {
        out.push(cur);
        cur = '';
      } else cur += ch;
    }
    if (cur.trim()) out.push(cur);
    return out.map((s) => s.trim()).filter(Boolean);
  }

  // Link: <https://example.com/>; rel="canonical", <https://example.com/en>; rel="alternate"; hreflang="en"
  function parseLink(value, baseUrl) {
    const out = [];
    for (const part of splitTopLevel(value)) {
      const m = /^<([^>]*)>(.*)$/.exec(part);
      if (!m) continue;
      const params = {};
      for (const p of m[2].split(';')) {
        const kv = /^\s*([a-z*-]+)\s*=\s*"?([^"]*)"?\s*$/i.exec(p);
        if (kv) params[kv[1].toLowerCase()] = kv[2];
      }
      let abs = m[1];
      try {
        abs = new URL(m[1], baseUrl).href;
      } catch {
        /* zostaje surowy */
      }
      out.push({ href: m[1], abs, rel: String(params.rel || '').toLowerCase().split(/\s+/).filter(Boolean), hreflang: params.hreflang || null, type: params.type || null });
    }
    return out;
  }

  // X-Robots-Tag: „noindex, nofollow” albo „googlebot: noindex, otherbot: nofollow”.
  // Kolejne wartości nagłówka fetch łączy przecinkiem. Zwraca grupy {ua, directives}.
  // Data w unavailable_after (RFC 850) sama zawiera przecinek — część bez
  // znanej dyrektywy po unavailable_after doklejamy do poprzedniej.
  function parseXRobots(value) {
    const groups = [];
    let current = null;
    const nameOf = (part) => (/^([a-z0-9_.-]+)/.exec(part) || [])[1] || '';
    for (const raw of String(value || '').split(',')) {
      let part = raw.slice(0, 2000).trim().toLowerCase(); // WK-07: część przycięta przed dopasowaniem wyrażeń
      if (!part) continue;
      const m = /^([a-z0-9_.-]+)\s*:\s*(.*)$/.exec(part);
      if (m && !DIRECTIVES.includes(m[1])) {
        const last = current && current.directives[current.directives.length - 1];
        if (last && last.startsWith('unavailable_after:')) {
          current.directives[current.directives.length - 1] = `${last}, ${part}`;
          continue;
        }
        current = { ua: m[1], directives: [] };
        groups.push(current);
        part = m[2].trim();
        if (!part) continue;
      } else if (!DIRECTIVES.includes(nameOf(part)) && current) {
        const last = current.directives[current.directives.length - 1];
        if (last && last.startsWith('unavailable_after:')) {
          current.directives[current.directives.length - 1] = `${last}, ${part}`;
          continue;
        }
      }
      if (!current) {
        current = { ua: null, directives: [] };
        groups.push(current);
      }
      current.directives.push(part.replace(/\s*:\s*/, ':'));
    }
    return groups.filter((g) => g.directives.length);
  }

  // „5; url=https://example.com/” (nagłówek Refresh i <meta http-equiv="refresh">).
  function parseRefresh(content, baseUrl) {
    // Limit 2048 znaków: leniwa grupa + \s*$ jest kwadratowa na długich spacjach (dane strony).
    const m = /^\s*(\d+(?:\.\d+)?)?\s*(?:[;,]\s*(?:url\s*=\s*)?(['"]?)(.*?)\2\s*)?$/i.exec(String(content || '').slice(0, 2048));
    if (!m || (m[1] === undefined && !m[3])) return null;
    let url = m[3] ? m[3].trim() : '';
    if (url) {
      try {
        url = new URL(url, baseUrl).href;
      } catch {
        /* zostaje surowy */
      }
    }
    return { delay: m[1] === undefined ? 0 : parseFloat(m[1]), url: url || null };
  }

  // CDN / hosting po charakterystycznych nagłówkach (dowód w `evidence`).
  const CDN_RULES = [
    ['Cloudflare', (h) => (h['cf-ray'] ? 'cf-ray' : /cloudflare/i.test(h.server || '') ? 'server: cloudflare' : null)],
    ['Amazon CloudFront', (h) => (h['x-amz-cf-id'] ? 'x-amz-cf-id' : /cloudfront/i.test(h.via || '') ? 'via: cloudfront' : null)],
    ['Fastly', (h) => (h['x-fastly-request-id'] ? 'x-fastly-request-id' : /fastly/i.test(h['x-served-by'] || '') || /fastly/i.test(h.via || '') ? 'x-served-by / via' : null)],
    ['Akamai', (h) => (h['akamai-grn'] ? 'akamai-grn' : /akamai/i.test(h.server || '') ? 'server: akamai' : h['x-akamai-transformed'] ? 'x-akamai-transformed' : null)],
    ['Vercel', (h) => (h['x-vercel-id'] ? 'x-vercel-id' : /vercel/i.test(h.server || '') ? 'server: vercel' : null)],
    ['Netlify', (h) => (h['x-nf-request-id'] ? 'x-nf-request-id' : /netlify/i.test(h.server || '') ? 'server: netlify' : null)],
    ['Azure Front Door', (h) => (h['x-azure-ref'] ? 'x-azure-ref' : null)],
    ['Bunny CDN', (h) => (/bunnycdn/i.test(h.server || '') ? 'server: bunnycdn' : h['cdn-pullzone'] ? 'cdn-pullzone' : null)],
    ['Sucuri', (h) => (h['x-sucuri-id'] ? 'x-sucuri-id' : null)],
    ['Google (GFE)', (h) => (/^(gws|gse|esf|sffe)$/i.test(h.server || '') ? `server: ${h.server}` : null)],
  ];

  function detectCdn(headers) {
    const out = [];
    for (const [name, test] of CDN_RULES) {
      const evidence = test(headers || {});
      if (evidence) out.push({ name, evidence });
    }
    return out;
  }

  // Nagłówki dokumentu → struktura dla zakładki HTTP.
  function analyze(headers, baseUrl) {
    const h = headers || {};
    const links = h.link ? parseLink(h.link, baseUrl) : [];
    return {
      list: Object.keys(h)
        .sort((a, b) => {
          const ia = IMPORTANT.indexOf(a);
          const ib = IMPORTANT.indexOf(b);
          return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
        })
        .map((name) => ({ name, value: h[name], important: IMPORTANT.includes(name) })),
      xRobots: h['x-robots-tag'] ? parseXRobots(h['x-robots-tag']) : [],
      links,
      canonical: links.filter((l) => l.rel.includes('canonical')),
      hreflang: links.filter((l) => l.rel.includes('alternate') && l.hreflang),
      refresh: h.refresh ? parseRefresh(h.refresh, baseUrl) : null,
      cdn: detectCdn(h),
    };
  }

  IonSEO.HttpHeaders = { IMPORTANT, DIRECTIVES, splitTopLevel, parseLink, parseXRobots, parseRefresh, detectCdn, analyze };
})(typeof window !== 'undefined' ? window : self);
