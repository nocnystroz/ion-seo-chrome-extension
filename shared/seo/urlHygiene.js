/*
 * Ion SEO — higiena adresu URL (F-IDX-05): wielkie litery, „//” w ścieżce,
 * znaki spoza ASCII (np. polskie), spacje, podkreślniki, identyfikatory
 * sesji, hashbang, liczba parametrów, końcowy „/” różny od canonical.
 * Czysta logika; wszystkie wyniki to wskazówki (info/ostrzeżenia), nie błędy.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const SESSION_RE = /(^|[;&?])(sid|sessionid|session_id|phpsessid|jsessionid|aspsessionid\w*|cfid|cftoken)=/i;

  function finding(id, severity, msgKey, params) {
    return { id, severity, msgKey, params: params || [] };
  }

  function analyze(url, canonical) {
    const findings = [];
    let u;
    try {
      u = new URL(url);
    } catch {
      return { findings, params: [] };
    }
    const path = u.pathname;
    let decoded = path;
    try {
      decoded = decodeURIComponent(path);
    } catch {
      /* niepoprawne %xx — zostaje surowa ścieżka */
    }
    // v1.6.2 (WL-20): sprawdzamy ścieżkę po dekodowaniu — „%C4%99” (ę) nie jest wielką literą.
    if (/[A-Z]/.test(decoded)) findings.push(finding('url-uppercase', 'info', 'findUrlUppercase'));
    if (/\/\//.test(path)) findings.push(finding('url-double-slash', 'warning', 'findUrlDoubleSlash'));
    if (/[^\x00-\x7f]/.test(decoded)) findings.push(finding('url-non-ascii', 'info', 'findUrlNonAscii', [decoded]));
    if (/ |%20|\+/.test(path)) findings.push(finding('url-space', 'info', 'findUrlSpace'));
    if (/_/.test(path)) findings.push(finding('url-underscore', 'info', 'findUrlUnderscore'));
    if (SESSION_RE.test(u.search) || /;jsessionid=/i.test(path)) findings.push(finding('url-session', 'warning', 'findUrlSession'));
    if (u.hash.startsWith('#!')) findings.push(finding('url-hashbang', 'warning', 'findUrlHashbang'));
    const params = [...u.searchParams.keys()];
    if (params.length > 3) findings.push(finding('url-many-params', 'info', 'findUrlManyParams', [params.length]));
    if (canonical) {
      try {
        const c = new URL(canonical);
        const strip = (p) => p.replace(/\/+$/, '');
        if (c.origin === u.origin && c.search === u.search && c.pathname !== u.pathname && strip(c.pathname) === strip(u.pathname)) {
          findings.push(finding('url-trailing-slash', 'warning', 'findUrlTrailingSlash', [c.href]));
        }
      } catch {
        /* nieprawidłowy canonical zgłasza meta.js */
      }
    }
    return { findings, params };
  }

  IonSEO.UrlHygiene = { analyze };
})(typeof window !== 'undefined' ? window : self);
