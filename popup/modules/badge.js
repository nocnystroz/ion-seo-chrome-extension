/*
 * Ion SEO — wartości plakietki ikony liczone w panelu (v1.7.0, D-251…D-260).
 * Panel zbiera z istniejącego stanu analizy kilka liczb i znaczników (bez nowych
 * żądań i bez nowych uprawnień), składa je kodem shared/badge.js (fromAnalysis)
 * i wysyła do service workera (MSG.BADGE_VALUES) — SW zna ustawienia, wybiera
 * dwie wartości z Ustawień i jako jedyny rysuje plakietkę (background/badge.js).
 * Wysyłka jest odszumiana (kilka zdarzeń analizy w krótkim czasie = jedna wiadomość).
 * W wiadomości są tylko krótkie kody i poziomy — nigdy adresy, nagłówki ani ciasteczka.
 */
(function () {
  const P = window.IonPanel;
  const { state } = P;
  const DEBOUNCE_MS = 250;
  let timer = null;

  const safe = (fn) => {
    try {
      return fn();
    } catch {
      return null;
    }
  };

  // Liczby i znaczniki z bieżącego stanu panelu (null = brak danej).
  P.badgeContext = function badgeContext() {
    const a = state.analysis;
    if (!a || !state.scan) return null;
    const ctx = { limits: P.thresholds ? P.thresholds() : null };
    const http = safe(() => P.httpFor(a.scan));
    if (http && http.doc && http.doc.ok) {
      const nav = http.doc.nav || {};
      ctx.status = nav.responseStatus || http.doc.status;
      if (typeof nav.redirectCount === 'number') ctx.redirectCount = nav.redirectCount;
    }
    const bots = a.indexing && a.indexing.bots;
    if (bots) {
      const g = bots.find((b) => b.bot.id === 'googlebot');
      ctx.noindex = !!(g && g.reasons.some((r) => /^idx-noindex-(meta|header|js|raw)$/.test(r.code)));
    } else if (a.meta && typeof a.meta.noindex === 'boolean') ctx.noindex = a.meta.noindex;
    ctx.canonicalOther = !!(a.canonical && a.canonical.status === 'other');
    const audit = safe(() => P.auditFor());
    if (audit && audit.counts) {
      ctx.auditCounts = { fail: audit.counts.fail, warn: audit.counts.warn };
      if (typeof audit.score === 'number') ctx.auditScore = audit.score;
    }
    const perf = safe(() => P.perfFor && P.perfFor());
    const lcp = perf && perf.analysis && perf.analysis.metrics && perf.analysis.metrics.LCP;
    if (lcp && typeof lcp.value === 'number') {
      ctx.lcpMs = lcp.value;
      ctx.lcpRating = lcp.rating;
    }
    const ssr = safe(() => P.ssrFor && P.ssrFor());
    if (ssr && ssr.report && Array.isArray(ssr.report.reasons)) ctx.render = ssr.report.reasons.some((r) => r === 'botRiskH1' || r === 'botRiskWords') ? 'csr' : 'ssr';
    if (a.meta && a.meta.title) ctx.titleLen = a.meta.title.chars;
    if (a.meta && a.meta.description) ctx.descLen = a.meta.description.chars;
    if (a.headings && a.headings.counts) ctx.h1Count = a.headings.counts[1];
    return ctx;
  };

  P.badgeValues = function badgeValues() {
    const ctx = P.badgeContext();
    return ctx ? IonSEO.BadgeLib.fromAnalysis(ctx) : null;
  };

  function send() {
    timer = null;
    const st = state;
    if (!st.tab || !st.analysis || !(st.settings && st.settings.badgeOn)) return;
    const values = P.badgeValues();
    if (!values) return;
    try {
      chrome.runtime.sendMessage({ type: P.MSG.BADGE_VALUES, tabId: st.tab.id, url: st.scan ? st.scan.url : st.tab.url, values }, () => void chrome.runtime.lastError);
    } catch {
      /* SW niedostępny */
    }
  }

  // Wołane po analizie i po każdej zmianie danych, które plakietka może pokazywać (HTTP, wydajność, SSR vs CSR).
  P.sendBadgeValues = function sendBadgeValues() {
    if (!(state.settings && state.settings.badgeOn)) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(send, DEBOUNCE_MS);
  };
  P.sendBadgeValuesNow = function sendBadgeValuesNow() {
    if (timer) clearTimeout(timer);
    send();
  };
})();
