/*
 * Ion SEO — boty wyszukiwarek i AI (F-HTTP-04, F-IDX-03, F-IDX-06).
 * `tokens` = tokeny produktu w robots.txt w kolejności dopasowania
 * (pierwszy z grupą wygrywa, potem „*”); `meta` = nazwy <meta name> i
 * prefiksy X-Robots-Tag, które bot czyta oprócz ogólnego „robots”.
 *
 * v1.4.1 (D-157): lista sprawdzona 2026-12-22 na stronach dostawców (adres
 * w `doc` przy każdym bocie). `verified: false` = nie znaleziono oficjalnej
 * strony dostawcy (Bingbot — strona ładowana skryptem, Bytespider — brak);
 * `ignoresRobots` = dostawca sam pisze, że robots.txt może nie być stosowany
 * (pobrania na żądanie użytkownika). UI pokazuje datę listy (UPDATED) i po
 * STALE_MONTHS ostrzega, że lista może być nieaktualna.
 * Kategorie: search (wyszukiwarka), ai-search (wyszukiwanie/odpowiedzi AI),
 * ai-user (pobranie na żądanie użytkownika), ai-training (zbieranie danych do
 * trenowania), ai-control (token kontrolny bez osobnego crawlera).
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const UPDATED = '2026-12-22';
  const STALE_MONTHS = 9;

  const G_COMMON = 'https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers';
  const G_USER = 'https://developers.google.com/crawling/docs/crawlers-fetchers/google-user-triggered-fetchers';
  const OPENAI = 'https://developers.openai.com/api/docs/bots';
  const ANTHROPIC = 'https://support.claude.com/en/articles/8896518';
  const PPLX = 'https://docs.perplexity.ai/guides/bots';
  const APPLE = 'https://support.apple.com/en-us/119829';
  const AMAZON = 'https://developer.amazon.com/amazonbot';
  const META = 'https://developers.facebook.com/docs/sharing/webmasters/web-crawlers';
  const MISTRAL = 'https://docs.mistral.ai/robots';

  const BOTS = [
    { id: 'googlebot', name: 'Googlebot', vendor: 'Google', category: 'search', tokens: ['googlebot'], meta: ['googlebot'], indexing: true, doc: G_COMMON },
    { id: 'googlebot-image', name: 'Googlebot-Image', vendor: 'Google', category: 'search', tokens: ['googlebot-image', 'googlebot'], meta: ['googlebot'], doc: G_COMMON },
    { id: 'bingbot', name: 'Bingbot', vendor: 'Microsoft', category: 'search', tokens: ['bingbot'], meta: ['bingbot'], indexing: true, doc: 'https://www.bing.com/webmasters/help/which-crawlers-does-bing-use-8c184ec0', verified: false },
    { id: 'applebot', name: 'Applebot', vendor: 'Apple', category: 'search', tokens: ['applebot'], meta: [], doc: APPLE },
    { id: 'google-extended', name: 'Google-Extended', vendor: 'Google', category: 'ai-control', tokens: ['google-extended'], meta: [], doc: G_COMMON },
    { id: 'applebot-extended', name: 'Applebot-Extended', vendor: 'Apple', category: 'ai-control', tokens: ['applebot-extended'], meta: [], doc: APPLE },
    { id: 'gptbot', name: 'GPTBot', vendor: 'OpenAI', category: 'ai-training', tokens: ['gptbot'], meta: [], doc: OPENAI },
    { id: 'oai-searchbot', name: 'OAI-SearchBot', vendor: 'OpenAI', category: 'ai-search', tokens: ['oai-searchbot'], meta: [], doc: OPENAI },
    { id: 'chatgpt-user', name: 'ChatGPT-User', vendor: 'OpenAI', category: 'ai-user', tokens: ['chatgpt-user'], meta: [], doc: OPENAI, ignoresRobots: true },
    { id: 'claudebot', name: 'ClaudeBot', vendor: 'Anthropic', category: 'ai-training', tokens: ['claudebot'], meta: [], doc: ANTHROPIC },
    { id: 'claude-searchbot', name: 'Claude-SearchBot', vendor: 'Anthropic', category: 'ai-search', tokens: ['claude-searchbot'], meta: [], doc: ANTHROPIC },
    { id: 'claude-user', name: 'Claude-User', vendor: 'Anthropic', category: 'ai-user', tokens: ['claude-user'], meta: [], doc: ANTHROPIC },
    { id: 'perplexitybot', name: 'PerplexityBot', vendor: 'Perplexity', category: 'ai-search', tokens: ['perplexitybot'], meta: [], doc: PPLX },
    { id: 'perplexity-user', name: 'Perplexity-User', vendor: 'Perplexity', category: 'ai-user', tokens: ['perplexity-user'], meta: [], doc: PPLX, ignoresRobots: true },
    { id: 'google-agent', name: 'Google-Agent', vendor: 'Google', category: 'ai-user', tokens: ['google-agent'], meta: [], doc: G_USER, ignoresRobots: true },
    { id: 'google-cloudvertexbot', name: 'Google-CloudVertexBot', vendor: 'Google', category: 'ai-training', tokens: ['google-cloudvertexbot'], meta: [], doc: G_COMMON },
    { id: 'amazonbot', name: 'Amazonbot', vendor: 'Amazon', category: 'ai-training', tokens: ['amazonbot'], meta: [], doc: AMAZON },
    { id: 'amzn-searchbot', name: 'Amzn-SearchBot', vendor: 'Amazon', category: 'ai-search', tokens: ['amzn-searchbot'], meta: [], doc: AMAZON },
    { id: 'amzn-user', name: 'Amzn-User', vendor: 'Amazon', category: 'ai-user', tokens: ['amzn-user'], meta: [], doc: AMAZON, ignoresRobots: true },
    { id: 'duckassistbot', name: 'DuckAssistBot', vendor: 'DuckDuckGo', category: 'ai-search', tokens: ['duckassistbot'], meta: [], doc: 'https://duckduckgo.com/duckduckgo-help-pages/results/duckassistbot' },
    { id: 'mistralai-index', name: 'MistralAI-Index', vendor: 'Mistral AI', category: 'ai-search', tokens: ['mistralai-index'], meta: [], doc: MISTRAL },
    { id: 'mistralai-user', name: 'MistralAI-User', vendor: 'Mistral AI', category: 'ai-user', tokens: ['mistralai-user'], meta: [], doc: MISTRAL },
    { id: 'mistralai-training', name: 'MistralAI-Training', vendor: 'Mistral AI', category: 'ai-training', tokens: ['mistralai-training'], meta: [], doc: MISTRAL },
    { id: 'ccbot', name: 'CCBot', vendor: 'Common Crawl', category: 'ai-training', tokens: ['ccbot'], meta: [], doc: 'https://commoncrawl.org/ccbot' },
    { id: 'bytespider', name: 'Bytespider', vendor: 'ByteDance', category: 'ai-training', tokens: ['bytespider'], meta: [], doc: null, verified: false },
    { id: 'meta-externalagent', name: 'meta-externalagent', vendor: 'Meta', category: 'ai-training', tokens: ['meta-externalagent'], meta: [], doc: META },
    { id: 'meta-webindexer', name: 'Meta-WebIndexer', vendor: 'Meta', category: 'ai-search', tokens: ['meta-webindexer'], meta: [], doc: META },
    { id: 'meta-externalfetcher', name: 'Meta-ExternalFetcher', vendor: 'Meta', category: 'ai-user', tokens: ['meta-externalfetcher'], meta: [], doc: META, ignoresRobots: true },
  ];

  // Czy przegląd listy jest starszy niż STALE_MONTHS (ostrzeżenie w UI)?
  function isStale(now) {
    const d = new Date(`${UPDATED}T00:00:00Z`);
    const n = new Date(now || Date.now());
    return (n.getUTCFullYear() - d.getUTCFullYear()) * 12 + (n.getUTCMonth() - d.getUTCMonth()) >= STALE_MONTHS;
  }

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

  IonSEO.Bots = { UPDATED, STALE_MONTHS, isStale, BOTS, byId, searchBots, aiBots, robotsMatrix, hasOwnGroup, aiReadiness };
})(typeof window !== 'undefined' ? window : self);
