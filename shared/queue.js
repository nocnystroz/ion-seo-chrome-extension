/*
 * Ion SEO — kolejka żądań dla statusów linków (F-LNK-02), listy URL
 * (F-HTTP-05) i linków zwrotnych hreflang (F-IDX-02). Czysta logika bez
 * sieci: wywołujący podaje `worker(item)`, który sam wykonuje żądanie przez
 * popup/modules/fetcher.js (zgody i limity są tam).
 *
 * Grzeczność wobec serwera klienta: najwyżej `concurrency` (1–4) zadań
 * naraz i co najmniej `delayMs` między STARTAMI zadań dla tego samego hosta
 * (więc przy 2 równoległych zadaniach do jednego serwera i tak idą po kolei
 * z odstępem). Pauza, wznowienie i zatrzymanie przez obiekt sterujący.
 */
(function (global) {
  const IonSEO = (global.IonSEO = global.IonSEO || {});

  const LIMITS = { concurrency: [1, 4, 2], delayMs: [0, 60000, 500] };

  function clampInt(v, min, max, def) {
    const n = parseInt(v, 10);
    return Number.isNaN(n) ? def : Math.min(max, Math.max(min, n));
  }

  function normalize(opts) {
    const o = opts || {};
    return {
      concurrency: clampInt(o.concurrency, ...LIMITS.concurrency),
      delayMs: clampInt(o.delayMs, ...LIMITS.delayMs),
    };
  }

  function hostOf(item, keyFn) {
    const url = keyFn ? keyFn(item) : item && item.url ? item.url : item;
    try {
      return new URL(String(url)).host;
    } catch {
      return '';
    }
  }

  /*
   * create(items, worker, {concurrency, delayMs, key, onResult, sleep, now})
   * → { run(): Promise<{done, cancelled}>, pause(), resume(), cancel(), state() }
   * onResult(item, result, index) po każdym zadaniu (także błędzie — worker
   * nie powinien rzucać; wyjątek zamieniamy na {ok:false, error:'exception'}).
   */
  function create(items, worker, opts = {}) {
    const { concurrency, delayMs } = normalize(opts);
    const sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    const now = opts.now || (() => Date.now());
    const list = [...(items || [])];
    const lastStart = new Map(); // host → czas ostatniego startu
    let next = 0;
    let done = 0;
    let running = 0;
    let paused = false;
    let cancelled = false;
    let resumeWaiters = [];
    let wakeCancel;
    const cancelledP = new Promise((r) => (wakeCancel = r));

    async function waitWhilePaused() {
      while (paused && !cancelled) await new Promise((r) => resumeWaiters.push(r));
    }

    // Rezerwuje slot czasowy dla hosta i zwraca, ile trzeba odczekać.
    function reserve(host) {
      const t = now();
      const prev = lastStart.get(host);
      const at = prev === undefined ? t : Math.max(t, prev + delayMs);
      lastStart.set(host, at);
      return at - t;
    }

    async function lane() {
      for (;;) {
        await waitWhilePaused();
        if (cancelled || next >= list.length) return;
        const index = next++;
        const item = list[index];
        const wait = reserve(hostOf(item, opts.key));
        if (wait > 0) await sleep(wait);
        await waitWhilePaused();
        if (cancelled) return;
        running++;
        let result;
        try {
          result = await worker(item, index);
        } catch (err) {
          result = { ok: false, error: 'exception', message: String((err && err.message) || err).slice(0, 200) };
        }
        running--;
        // v1.6.1 (WK-02): wynik zadania, które wisiało w chwili „Anuluj”, jest pomijany (run() już się zakończył).
        if (cancelled && !opts.keepLateResults) continue;
        done++;
        if (opts.onResult) opts.onResult(item, result, index);
      }
    }

    const api = {
      async run() {
        const lanes = [];
        for (let i = 0; i < Math.min(concurrency, list.length); i++) lanes.push(lane());
        // „Anuluj” kończy run() od razu — nie czeka na zadanie, które wisi (WK-02).
        await Promise.race([Promise.all(lanes), cancelledP]);
        return { done, total: list.length, cancelled };
      },
      pause() {
        paused = true;
      },
      resume() {
        paused = false;
        const w = resumeWaiters;
        resumeWaiters = [];
        for (const r of w) r();
      },
      cancel() {
        cancelled = true;
        wakeCancel();
        api.resume();
      },
      state() {
        return { total: list.length, done, running, paused, cancelled, concurrency, delayMs };
      },
    };
    return api;
  }

  IonSEO.Queue = { LIMITS, normalize, create };
})(typeof window !== 'undefined' ? window : self);
