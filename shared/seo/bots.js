/*
 * Ion SEO — boty wyszukiwarek i AI (F-HTTP-04, F-IDX-03, F-IDX-06).
 * `tokens` = tokeny produktu w robots.txt w kolejności dopasowania
 * (pierwszy z grupą wygrywa, potem „*”); `meta` = nazwy <meta name> i
 * prefiksy X-Robots-Tag, które bot czyta oprócz ogólnego „robots”.
 *
 * Lista według dokumentacji dostawców znanej na 2025 r. [W] — boty AI
 * zmieniają się często, dlatego UI pokazuje datę listy (UPDATED).
 * Kategorie: search (wyszukiwarka), ai-search (wyszukiwanie/odpowiedzi AI),
 * ai-user (pobranie na żądanie użytkownika), ai-training (zbieranie danych do
 * trenowania), ai-control (token kontrolny bez osobnego crawlera).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const UPDATED = '2025';

  const BOTS = [
    { id: 'googlebot', name: 'Googlebot', vendor: 'Google', category: 'search', tokens: ['googlebot'], meta: ['googlebot'], indexing: true },
    { id: 'googlebot-image', name: 'Googlebot-Image', vendor: 'Google', category: 'search', tokens: ['googlebot-image', 'googlebot'], meta: ['googlebot'] },
    { id: 'bingbot', name: 'Bingbot', vendor: 'Microsoft', category: 'search', tokens: ['bingbot'], meta: ['bingbot'], indexing: true },
    { id: 'google-extended', name: 'Google-Extended', vendor: 'Google', category: 'ai-control', tokens: ['google-extended'], meta: [] },
    { id: 'applebot-extended', name: 'Applebot-Extended', vendor: 'Apple', category: 'ai-control', tokens: ['applebot-extended'], meta: [] },
    { id: 'gptbot', name: 'GPTBot', vendor: 'OpenAI', category: 'ai-training', tokens: ['gptbot'], meta: [] },
    { id: 'oai-searchbot', name: 'OAI-SearchBot', vendor: 'OpenAI', category: 'ai-search', tokens: ['oai-searchbot'], meta: [] },
    { id: 'chatgpt-user', name: 'ChatGPT-User', vendor: 'OpenAI', category: 'ai-user', tokens: ['chatgpt-user'], meta: [] },
    { id: 'claudebot', name: 'ClaudeBot', vendor: 'Anthropic', category: 'ai-training', tokens: ['claudebot'], meta: [] },
    { id: 'claude-searchbot', name: 'Claude-SearchBot', vendor: 'Anthropic', category: 'ai-search', tokens: ['claude-searchbot'], meta: [] },
    { id: 'claude-user', name: 'Claude-User', vendor: 'Anthropic', category: 'ai-user', tokens: ['claude-user'], meta: [] },
    { id: 'perplexitybot', name: 'PerplexityBot', vendor: 'Perplexity', category: 'ai-search', tokens: ['perplexitybot'], meta: [] },
    { id: 'perplexity-user', name: 'Perplexity-User', vendor: 'Perplexity', category: 'ai-user', tokens: ['perplexity-user'], meta: [] },
    { id: 'ccbot', name: 'CCBot', vendor: 'Common Crawl', category: 'ai-training', tokens: ['ccbot'], meta: [] },
    { id: 'bytespider', name: 'Bytespider', vendor: 'ByteDance', category: 'ai-training', tokens: ['bytespider'], meta: [] },
    { id: 'meta-externalagent', name: 'meta-externalagent', vendor: 'Meta', category: 'ai-training', tokens: ['meta-externalagent'], meta: [] },
  ];

  const byId = (id) => BOTS.find((b) => b.id === id) || null;
  const searchBots = () => BOTS.filter((b) => b.indexing);
  const aiBots = () => BOTS.filter((b) => b.category.startsWith('ai-'));

  // robots.txt dla wszystkich botów z listy (wynik RobotsTxt.evaluate per bot).
  function robotsMatrix(robots, url) {
    return BOTS.map((bot) => Object.assign({ bot }, IonSEO.RobotsTxt.evaluate(robots, url, bot.tokens)));
  }

  // Czy bot ma w robots.txt WŁASNĄ grupę (a nie tylko „*”)?
  function hasOwnGroup(robots, bot) {
    if (!robots || !robots.parsed) return false;
    return robots.parsed.groups.some((g) => g.agents.some((a) => bot.tokens.includes(a.token)));
  }

  /*
   * F-IDX-06: gotowość na boty AI. `raw` = RawDoc z re-fetcha, `scan` =
   * wyrenderowany DOM. Bez analizy SSR vs CSR udział słów/linków dostępnych
   * bez JS to PRZYBLIŻENIE na liczbach (noJs.exact = false). Z wynikiem
   * SsrClassify (`ssr` = summary) — dopasowanie per element (exact = true):
   * słowa i linki wewnętrzne w klasach SSR i SSR-zmieniony.
   */
  function aiReadiness({ robots, url, llms, raw, scan, ssr }) {
    const bots = aiBots().map((bot) => Object.assign({ bot, ownGroup: hasOwnGroup(robots, bot) }, IonSEO.RobotsTxt.evaluate(robots, url, bot.tokens)));
    const pct = (a, b) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : null);
    return {
      bots,
      blocked: bots.filter((b) => b.allowed === false).length,
      llms: llms || null,
      noJs: ssr
        ? { exact: true, rawWords: ssr.words.ssr + ssr.words['ssr-modified'], words: ssr.totalWords, wordsPct: ssr.noJsPct === null ? null : Math.round(ssr.noJsPct), rawLinks: ssr.internalLinks.noJs, links: ssr.internalLinks.rendered, linksPct: pct(ssr.internalLinks.noJs, ssr.internalLinks.rendered) }
        : raw && scan ? { exact: false, rawWords: raw.words, words: scan.words, wordsPct: pct(raw.words, scan.words), rawLinks: raw.links, links: (scan.links || []).filter((l) => l.href !== null).length, linksPct: pct(raw.links, (scan.links || []).filter((l) => l.href !== null).length) } : null,
    };
  }

  IonSEO.Bots = { UPDATED, BOTS, byId, searchBots, aiBots, robotsMatrix, hasOwnGroup, aiReadiness };
})(typeof window !== 'undefined' ? window : self);
