/* ============================================================
   Email Auth Checker — LIVE LOG + QUEUE + SECURITY
   - Sends an anonymous check report to config.logEndpoint
     (domain, score, issues, time — no personal data).
   - Queue: events are sent one-by-one with retry + backoff,
     so heavy traffic never crashes the page or the backend.
   - If no endpoint is set yet, events wait safely in the
     browser and flush automatically once it is configured.
   ============================================================ */
(function () {
  const cfg = () => window.APP_CONFIG || {};
  const KEY = "eac-log-queue";
  const MAX_QUEUE = 200;          // hard cap — memory-safe under traffic
  const MAX_PAYLOAD = 2048;       // bytes per event
  let sending = false;
  let failures = 0;

  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch (e) { return []; } };
  const save = (q) => { try { localStorage.setItem(KEY, JSON.stringify(q.slice(-MAX_QUEUE))); } catch (e) {} };

  /* Strict domain validation — blocks junk, scripts, oversized input */
  function validDomain(d) {
    return typeof d === "string" && d.length >= 4 && d.length <= 253 &&
      /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(d) &&
      /\.[a-z]{2,}$/.test(d);
  }

  function logCheck(domain, score, results) {
    if (localStorage.getItem("eac-optout") === "1") return;
    if (!validDomain(domain)) return;
    const event = {
      v: 1,
      ts: new Date().toISOString(),
      domain: domain.slice(0, 253),
      score: Math.max(0, Math.min(100, Number(score) || 0)),
      issues: results
        .filter((r) => r.status === "FAIL" || r.status === "WARN")
        .map((r) => `${r.label}:${r.status}`)
        .slice(0, 8),
      ref: (document.referrer || "").slice(0, 120),
    };
    if (JSON.stringify(event).length > MAX_PAYLOAD) return;
    const q = load(); q.push(event); save(q);
    flush();
  }

  async function flush() {
    const endpoint = cfg().logEndpoint;
    if (!endpoint || sending) return;
    sending = true;
    try {
      let q = load();
      while (q.length) {
        const event = q[0];
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 6000);
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(event),
          signal: ctrl.signal,
          keepalive: true,
        }).finally(() => clearTimeout(timer));
        if (!res.ok) throw new Error("log endpoint " + res.status);
        q = load(); q.shift(); save(q);
        failures = 0;
      }
    } catch (e) {
      failures += 1;
      /* Exponential backoff with jitter: 5s, 10s, 20s … max 5 min.
         Events stay queued — nothing is lost, nothing crashes. */
      const wait = Math.min(300000, 5000 * 2 ** Math.min(failures, 6)) + Math.random() * 2000;
      setTimeout(flush, wait);
    } finally {
      sending = false;
    }
  }

  /* Flush leftovers from previous visits + when tab regains focus */
  window.addEventListener("online", flush);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) flush(); });
  setTimeout(flush, 1500);

  window.EmailAuthLog = { logCheck, validDomain, pending: () => load().length };
})();
