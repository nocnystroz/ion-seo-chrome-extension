/*
 * Ion SEO — odczyt strony wyników Google (F-SERP-01, F-SERP-02; v1.4.0,
 * D-142). Wstrzykiwany NA ŻĄDANIE (po CONTENT_FILES — korzysta z rejestru
 * elementów IonSEO.PageScan do numeracji na stronie), świat ISOLATED.
 *
 * Czyta wyłącznie to, co już jest w DOM strony otwartej przez użytkownika:
 * ZERO żądań, ZERO kliknięć (nie rozwija „Podobnych pytań”, nie przewija,
 * nie przechodzi do kolejnych stron — CAPTCHA i warunki Google). Selektory
 * Google zmieniają się często, dlatego wszystko jest heurystyką z
 * fixture'ami w testach (tests/fixtures/serp/) i jawnym „wynik może być
 * niepełny” w panelu:
 *  - wyniki organiczne: <a href> z <h3> w #rso (zapas: #search), bez reklam
 *    (#tads, #bottomads, [data-text-ad]), karuzel i linków do Google;
 *  - „Podobne pytania” (PAA): [data-q] albo przyciski pod nagłówkiem
 *    „Podobne pytania” / „People also ask”;
 *  - podobne wyszukiwania: linki /search?q= pod nagłówkiem sekcji lub w #bres;
 *  - przegląd od AI: domeny linków w bloku z nagłówkiem „Przegląd od AI” /
 *    „AI Overview” (tylko widoczne źródła).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});
  if (IonSEO.SerpScan) return;

  const LIM = { organic: 100, paa: 30, related: 30, aio: 40, text: 300, url: 2000 };
  const AD_SEL = '#tads, #tadsb, #bottomads, [data-text-ad], [aria-label="Reklamy"], [aria-label="Ads"], [aria-label="Sponsorowane"], [aria-label="Sponsored"]';
  const CAROUSEL_SEL = 'g-scrolling-carousel, g-inner-card, [role="listitem"] g-inner-card';
  const PAA_RE = /^(podobne pytania|ludzie pytają też|inni pytają też|people also ask|andere fragen auch|autres questions posées)/i;
  const RELATED_RE = /^(podobne wyszukiwania|ludzie szukają też|inne wyszukiwania|related searches|people also search for|ähnliche suchanfragen|recherches associées)/i;
  const AIO_RE = /^(przegląd od ai|omówienie od ai|ai overview|übersicht mit ki|aperçu ia|aperçu généré par l.ia)/i;

  const str = (v, n) => String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
  const textOf = (el) => str(el && (el.innerText !== undefined && el.innerText !== '' ? el.innerText : el.textContent), LIM.text);

  function hostOf(u) {
    try {
      return new URL(u).hostname.toLowerCase();
    } catch {
      return '';
    }
  }

  function isSerp(loc) {
    // Tylko domeny Google (google.com, google.pl, google.co.uk, google.com.br…), nie „google.evil.co”.
    return /^(www\.)?google\.(com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/i.test(loc.hostname) && /^\/search\b/.test(loc.pathname);
  }

  // Adres docelowy wyniku: zwykły href albo /url?q=… (wyniki bez JS).
  function targetOf(a) {
    let href = a.href || '';
    try {
      const u = new URL(href, location.href);
      if (/(^|\.)google\./i.test(u.hostname) && u.pathname === '/url') href = u.searchParams.get('q') || u.searchParams.get('url') || '';
    } catch {
      return '';
    }
    return /^https?:\/\//i.test(href) ? href.slice(0, LIM.url) : '';
  }

  function visible(el) {
    if (!el || !el.isConnected) return false;
    const st = getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden';
  }

  function organic(root) {
    const out = [];
    const seen = new Set();
    for (const h3 of root.querySelectorAll('a h3, a[href] > div > h3')) {
      const a = h3.closest('a[href]');
      if (!a || a.closest(AD_SEL) || a.closest(CAROUSEL_SEL)) continue;
      const url = targetOf(a);
      const host = hostOf(url);
      if (!url || !host || /(^|\.)google\./i.test(host)) continue;
      const key = url.replace(/#.*$/, '');
      if (seen.has(key)) continue;
      seen.add(key);
      const box = a.closest('[data-hveid], [data-ved], div.g, .MjjYud') || a.parentElement;
      const snipEl = box ? box.querySelector('[data-sncf], .VwiC3b, [style*="line-clamp"]') : null;
      const cite = box ? box.querySelector('cite') : null;
      out.push({
        pos: out.length + 1,
        id: IonSEO.PageScan.ref(a),
        title: textOf(h3),
        url: key,
        host,
        display: cite ? textOf(cite) : '',
        snippet: snipEl ? textOf(snipEl) : '',
        visible: visible(a),
      });
      if (out.length >= LIM.organic) break;
    }
    return out;
  }

  // Najbliższy przodek nagłówka, w którym jest co najmniej `min` elementów `sel`.
  function sectionOf(heading, sel, min) {
    let n = heading;
    for (let i = 0; i < 8 && n && n !== document.body; i++) {
      n = n.parentElement;
      if (n && n.querySelectorAll(sel).length >= min) return n;
    }
    return null;
  }

  function headings(re) {
    const out = [];
    for (const el of document.querySelectorAll('[role="heading"], h2, h3, div[aria-level], span')) {
      if (out.length >= 5) break;
      if (el.children.length > 3 || (el.textContent || '').length > 80) continue;
      const tx = textOf(el);
      if (tx.length < 60 && re.test(tx)) out.push(el);
    }
    return out;
  }

  function paa() {
    const out = [];
    const seen = new Set();
    const push = (q, el) => {
      const s = str(q, LIM.text);
      if (!s || seen.has(s.toLowerCase()) || out.length >= LIM.paa) return;
      seen.add(s.toLowerCase());
      out.push({ question: s, id: el ? IonSEO.PageScan.ref(el) : null });
    };
    for (const el of document.querySelectorAll('[data-q]')) push(el.getAttribute('data-q'), el);
    if (!out.length) {
      for (const h of headings(PAA_RE)) {
        const sec = sectionOf(h, '[role="button"], [aria-expanded]', 2);
        if (!sec) continue;
        for (const b of sec.querySelectorAll('[role="button"], [aria-expanded]')) {
          const q = textOf(b);
          if (q.length > 8 && /\?\s*$/.test(q)) push(q, b);
        }
      }
    }
    return out;
  }

  function related() {
    const out = [];
    const seen = new Set();
    const take = (a) => {
      let q = '';
      try {
        q = new URL(a.href, location.href).searchParams.get('q') || '';
      } catch {
        return;
      }
      q = str(q || textOf(a), LIM.text);
      if (!q || seen.has(q.toLowerCase()) || out.length >= LIM.related) return;
      seen.add(q.toLowerCase());
      out.push({ query: q, text: textOf(a) || q });
    };
    for (const h of headings(RELATED_RE)) {
      const sec = sectionOf(h, 'a[href*="/search?"]', 2);
      if (sec) for (const a of sec.querySelectorAll('a[href*="/search?"]')) take(a);
    }
    if (!out.length) for (const a of document.querySelectorAll('#bres a[href*="/search?"], #botstuff a[href*="/search?"]')) take(a);
    return out;
  }

  function aiOverview() {
    const hs = headings(AIO_RE);
    if (!hs.length) return { present: false, sources: [] };
    const sources = [];
    const seen = new Set();
    for (const h of hs) {
      const sec = sectionOf(h, 'a[href^="http"]', 1);
      if (!sec) continue;
      for (const a of sec.querySelectorAll('a[href^="http"]')) {
        const url = targetOf(a);
        const host = hostOf(url);
        if (!host || /(^|\.)google\./i.test(host) || seen.has(url)) continue;
        seen.add(url);
        sources.push({ url, host, title: textOf(a), id: IonSEO.PageScan.ref(a) });
        if (sources.length >= LIM.aio) break;
      }
    }
    const domains = [...new Set(sources.map((s) => s.host.replace(/^www\./, '')))];
    return { present: true, sources, domains };
  }

  function scan() {
    if (!isSerp(location)) return { ok: true, isSerp: false, url: location.href.slice(0, LIM.url) };
    const root = document.querySelector('#rso') || document.querySelector('#search') || document.body;
    const params = new URLSearchParams(location.search);
    return {
      ok: true,
      isSerp: true,
      engine: 'google',
      host: location.hostname,
      url: location.href.slice(0, LIM.url),
      query: str(params.get('q'), 500),
      start: Number(params.get('start')) || 0,
      root: root && root.id ? root.id : 'body',
      organic: organic(root),
      ads: document.querySelectorAll('[data-text-ad]').length,
      paa: paa(),
      related: related(),
      aio: aiOverview(),
      at: Date.now(),
    };
  }

  IonSEO.SerpScan = { scan, isSerp, targetOf };

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const M = IonSEO.MSG;
    if (!message || !M || message.type !== M.SERP_SCAN) return false;
    try {
      sendResponse(scan());
    } catch (e) {
      sendResponse({ ok: false, error: String((e && e.message) || e).slice(0, 200) });
    }
    return false;
  });
})(typeof window !== 'undefined' ? window : self);
