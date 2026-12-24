/*
 * Ion SEO — AEO / GEO: sygnały cytowalności i ekstrahowalności treści
 * (v1.6.0, F-06 pkt 3). Czysta logika, bez DOM i sieci — dane z PageScan
 * (`scan.aeo`, `scan.headings`, `scan.nosnippet`), analizy danych
 * strukturalnych (Schema.analyze) i dyrektyw robots (Indexability).
 *
 * To są WSKAZÓWKI, nie ocena: nie ma wyniku liczbowego, nic nie trafia do
 * wyniku audytu, a każdy sygnał ma źródło:
 *  - 'google'    — opisane w dokumentacji Google (kontrolki fragmentów
 *                  nosnippet / max-snippet / data-nosnippet obowiązują też
 *                  w funkcjach AI wyszukiwarki; stan na SOURCES_DATE);
 *  - 'heuristic' — praktyka redakcyjna (zwięzła odpowiedź pod H1, nagłówki-
 *                  pytania, listy i tabele, widoczna data i autor zgodne z
 *                  danymi strukturalnymi, sameAs organizacji) — BEZ
 *                  potwierdzenia dostawców, że wpływa na cytowanie przez AI.
 * Poziomy: 'ok' (sygnał obecny), 'hint' (wskazówka do rozważenia), 'info'.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const SOURCES_DATE = '2026-12-22';
  const GOOGLE_AI_DOC = 'https://developers.google.com/search/docs/fundamentals/gen-ai-controls';
  const GOOGLE_AI_GUIDE = 'https://developers.google.com/search/docs/fundamentals/ai-optimization-guide';
  const FIRST_PARA = [40, 80]; // słowa — zakres „zwięzłej odpowiedzi” (heurystyka redakcyjna)
  const MAX_NODES = 300;
  const QUESTION_START = /^(jak|co|czy|dlaczego|czemu|ile|kiedy|gdzie|kto|który|która|które|jaki|jaka|jakie|jakich|na czym|po co|how|what|why|when|where|which|who|whom|whose|can|does|is|are|should|will)(?=[\s?,:]|$)/i;

  // Węzły JSON-LD (z @graph i zagnieżdżeniami) + Microdata jako zwykłe obiekty.
  function nodesOf(schema) {
    const out = [];
    const walk = (v, depth) => {
      if (out.length >= MAX_NODES || depth > 8 || !v || typeof v !== 'object') return;
      if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1));
      if (v['@type'] || v.type) out.push(v);
      for (const [k, x] of Object.entries(v)) if (k !== '@context' && x && typeof x === 'object') walk(x, depth + 1);
    };
    for (const b of (schema && schema.jsonld) || []) if (b && b.data) walk(b.data, 0);
    for (const it of (schema && schema.microdata) || []) walk(IonSEO.Schema && IonSEO.Schema.itemToObject ? IonSEO.Schema.itemToObject(it) : it, 0);
    return out;
  }
  const typesOf = (n) => [].concat(n['@type'] || n.type || []).map((x) => String(x).replace(/^.*[/#:]/, ''));
  const first = (v) => (Array.isArray(v) ? v[0] : v);
  const nameOf = (v) => {
    const x = first(v);
    if (!x) return null;
    if (typeof x === 'string') return x.trim() || null;
    if (typeof x === 'object') return typeof first(x.name) === 'string' ? first(x.name).trim() : null;
    return null;
  };

  // Data ISO (YYYY-MM-DD…) → formy, w których bywa widoczna na stronie.
  const MONTHS = {
    pl: ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'],
    en: ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'],
  };
  function dateForms(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '').trim());
    if (!m) return [];
    const [, y, mo, d] = m;
    const di = String(Number(d));
    const mi = Number(mo) - 1;
    const forms = [`${y}-${mo}-${d}`, `${d}.${mo}.${y}`, `${di}.${Number(mo)}.${y}`, `${d}/${mo}/${y}`, `${mo}/${d}/${y}`];
    for (const list of Object.values(MONTHS)) {
      forms.push(`${di} ${list[mi]} ${y}`, `${list[mi]} ${di}, ${y}`, `${list[mi]} ${di} ${y}`);
    }
    return forms.map((f) => f.toLowerCase());
  }
  // v1.6.3 (WL-28): data ISO w UTC bywa dzień wcześniej / później niż widoczna lokalna — porównujemy z tolerancją ± 1 dzień.
  function shiftDay(iso, delta) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '').trim());
    if (!m) return null;
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + delta));
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  }
  function dateVisible(iso, facts) {
    const forms = dateForms(iso);
    if (!forms.length) return false;
    const days = [0, -1, 1].map((d) => shiftDay(iso, d)).filter(Boolean);
    if ((facts.times || []).some((t) => days.includes(String(t.dt || '').slice(0, 10)))) return true;
    const hay = `${(facts.times || []).map((t) => t.text).join(' ')} ${facts.sample || ''}`.toLowerCase();
    return days.some((day) => dateForms(day).some((f) => hay.includes(f)));
  }
  const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

  function item(id, level, msgKey, params, source) {
    return { id, level, msgKey, params: params || [], source: source || 'heuristic' };
  }

  /*
   * signals({ scan, schema, indexing }) → [{ id, level, msgKey, params, source }]
   */
  function signals({ scan, schema, indexing }) {
    const out = [];
    const facts = (scan && scan.aeo) || null;
    // 1. Kontrolki fragmentów (Google: dotyczą także AI Overviews / AI Mode).
    const g = indexing && indexing.bots ? indexing.bots.find((b) => b.bot && b.bot.id === 'googlebot') : null;
    const d = g ? g.directives : null;
    const nosnippetEls = (scan && scan.nosnippet) || 0;
    if (d && (d.nosnippet || d.maxSnippet === 0)) out.push(item('aeo-snippet-blocked', 'hint', 'aeoSnippetBlocked', [d.nosnippet ? 'nosnippet' : 'max-snippet:0'], 'google'));
    else if (d && d.maxSnippet !== null && d.maxSnippet !== undefined && d.maxSnippet > 0) out.push(item('aeo-snippet-limited', 'info', 'aeoSnippetLimited', [d.maxSnippet], 'google'));
    else out.push(item('aeo-snippet-ok', 'ok', 'aeoSnippetOk', [], 'google'));
    if (nosnippetEls) out.push(item('aeo-data-nosnippet', 'info', 'aeoDataNosnippet', [nosnippetEls], 'google'));
    if (!facts) return out;

    // 2. Zwięzła odpowiedź pod H1 (heurystyka redakcyjna).
    const fp = facts.firstPara;
    if (!fp) out.push(item('aeo-first-para-none', 'hint', 'aeoFirstParaNone'));
    else if (fp.words >= FIRST_PARA[0] && fp.words <= FIRST_PARA[1]) out.push(item('aeo-first-para-ok', 'ok', 'aeoFirstParaOk', [fp.words]));
    else out.push(item('aeo-first-para-len', 'hint', 'aeoFirstParaLen', [fp.words, FIRST_PARA[0], FIRST_PARA[1]]));

    // 3. Nagłówki w formie pytań.
    const heads = ((scan && scan.headings) || []).filter((h) => h.level >= 2 && h.level <= 3 && h.text);
    const questions = heads.filter((h) => /\?\s*$/.test(h.text) || QUESTION_START.test(h.text.trim()));
    if (questions.length) out.push(item('aeo-questions', 'ok', 'aeoQuestions', [questions.length, heads.length]));
    else if (heads.length) out.push(item('aeo-questions-none', 'info', 'aeoQuestionsNone', [heads.length]));

    // 4. Listy i tabele w treści głównej.
    const words = (scan && scan.words) || 0;
    if (facts.lists || facts.tables) out.push(item('aeo-structure', 'ok', 'aeoStructure', [facts.lists, facts.tables]));
    else if (words >= 300) out.push(item('aeo-structure-none', 'hint', 'aeoStructureNone', [words]));

    // 5–6. Data i autor: widoczne vs dane strukturalne.
    const nodes = nodesOf(schema);
    const withDate = nodes.find((n) => n.dateModified || n.datePublished);
    if (withDate) {
      const iso = String(first(withDate.dateModified || withDate.datePublished) || '');
      const key = withDate.dateModified ? 'dateModified' : 'datePublished';
      if (dateVisible(iso, facts)) out.push(item('aeo-date-ok', 'ok', 'aeoDateOk', [key, iso.slice(0, 10)]));
      else out.push(item('aeo-date-hidden', 'hint', 'aeoDateHidden', [key, iso.slice(0, 10)]));
    } else if ((facts.times || []).length) out.push(item('aeo-date-no-schema', 'info', 'aeoDateNoSchema', [facts.times.length]));

    const withAuthor = nodes.find((n) => n.author && nameOf(n.author));
    if (withAuthor) {
      const name = nameOf(withAuthor.author);
      const visible = norm(`${facts.author || ''} ${facts.sample || ''}`).includes(norm(name));
      out.push(visible ? item('aeo-author-ok', 'ok', 'aeoAuthorOk', [name]) : item('aeo-author-hidden', 'hint', 'aeoAuthorHidden', [name]));
    } else if (facts.author) out.push(item('aeo-author-no-schema', 'info', 'aeoAuthorNoSchema', [facts.author]));

    // 7. Organizacja / osoba z sameAs (powiązanie encji z profilami).
    // v1.6.3 (WL-28): najpierw encja z sameAs (Organization przed Person) — autor bez profili nie unieważnia organizacji z sameAs.
    const ORG_TYPES = ['Organization', 'LocalBusiness', 'Corporation', 'OnlineStore', 'NewsMediaOrganization'];
    const has = (n) => [].concat(n.sameAs || []).filter(Boolean).length > 0;
    const orgs = nodes.filter((n) => typesOf(n).some((t) => ORG_TYPES.includes(t)));
    const people = nodes.filter((n) => typesOf(n).includes('Person'));
    const org = orgs.find(has) || people.find(has) || orgs[0] || people[0];
    if (org) out.push(has(org) ? item('aeo-sameas-ok', 'ok', 'aeoSameAsOk', [typesOf(org)[0], [].concat(org.sameAs).filter(Boolean).length]) : item('aeo-sameas-none', 'hint', 'aeoSameAsNone', [typesOf(org)[0]]));
    return out;
  }

  IonSEO.Aeo = { SOURCES_DATE, GOOGLE_AI_DOC, GOOGLE_AI_GUIDE, FIRST_PARA, signals, nodesOf, dateForms, dateVisible };
})(typeof window !== 'undefined' ? window : self);
