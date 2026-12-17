/* ============================================================
   Email Auth Checker — Phase 1 backend (Cloudflare Worker)
   Receives anonymous check reports, stores them in KV,
   and serves a private stats summary for Muhammad/Abdullah.

   Security built in:
   - CORS locked to the tool's own origin
   - Strict payload validation + size cap
   - Per-IP rate limit (30 reports/hour)
   - Stats endpoint requires a secret key header
   - No personal data stored; IPs are hashed, never saved raw
   ============================================================ */

const ALLOWED_ORIGINS = [
  "https://abdullah-delivers.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
];
const MAX_BODY = 2048;
const RATE_LIMIT = 30; // reports per IP per hour

function cors(origin) {
  return {
    "access-control-allow-origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "access-control-allow-methods": "POST, GET, OPTIONS",
    "access-control-allow-headers": "content-type, x-stats-key, x-owner-key",
    "content-type": "application/json",
  };
}
const json = (obj, status, origin) =>
  new Response(JSON.stringify(obj), { status, headers: cors(origin) });

function validDomain(d) {
  return typeof d === "string" && d.length >= 4 && d.length <= 253 &&
    /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(d) &&
    /\.[a-z]{2,}$/.test(d);
}

async function hashIp(ip) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip + "|eac"));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get("origin") || "";
    const url = new URL(req.url);

    if (req.method === "OPTIONS") return new Response(null, { headers: cors(origin) });

    /* ---- Private stats: GET /stats with x-stats-key header ---- */
    if (req.method === "GET" && url.pathname === "/stats") {
      if (!env.STATS_KEY || req.headers.get("x-stats-key") !== env.STATS_KEY)
        return json({ error: "unauthorized" }, 401, origin);
      const day = url.searchParams.get("day") || new Date().toISOString().slice(0, 10);
      const list = await env.LOGS.list({ prefix: `log:${day}:`, limit: 1000 });
      const events = [];
      for (const k of list.keys) {
        const v = await env.LOGS.get(k.name);
        if (v) events.push(JSON.parse(v));
      }
      const issueCount = {};
      let scoreSum = 0;
      for (const e of events) {
        scoreSum += e.score;
        for (const i of e.issues || []) issueCount[i] = (issueCount[i] || 0) + 1;
      }
      return json({
        day,
        totalChecks: events.length,
        avgScore: events.length ? Math.round(scoreSum / events.length) : null,
        topIssues: Object.entries(issueCount).sort((a, b) => b[1] - a[1]),
        lowScoreLeads: events.filter((e) => e.score < 50)
          .map((e) => ({ domain: e.domain, score: e.score, issues: e.issues, ts: e.ts })),
        recent: events.slice(-20).reverse(),
      }, 200, origin);
    }

    /* ---- Server-side daily tokens: POST /claim, GET /tokens ----
       Counted per hashed IP in KV, so clearing browser cache
       cannot refill tokens. Resets at midnight Pakistan time. */
    if (url.pathname === "/claim" || url.pathname === "/tokens") {
      if (!ALLOWED_ORIGINS.includes(origin))
        return json({ error: "origin not allowed" }, 403, origin);
      const LIMIT = 10;
      if (env.OWNER_KEY && req.headers.get("x-owner-key") === env.OWNER_KEY)
        return json({ allowed: true, left: 999, limit: LIMIT, owner: true }, 200, origin);
      const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());
      const ipHash = await hashIp(req.headers.get("cf-connecting-ip") || "unknown");
      const key = `tok:${day}:${ipHash}`;
      let used = Number((await env.LOGS.get(key)) || 0);
      if (url.pathname === "/claim" && req.method === "POST") {
        if (used >= LIMIT) return json({ allowed: false, left: 0, limit: LIMIT }, 200, origin);
        used += 1;
        await env.LOGS.put(key, String(used), { expirationTtl: 60 * 60 * 48 });
      }
      return json({ allowed: used < LIMIT || url.pathname === "/tokens",
        left: Math.max(0, LIMIT - used), limit: LIMIT }, 200, origin);
    }

    /* ---- Report intake: POST /log ---- */
    if (req.method !== "POST" || url.pathname !== "/log")
      return json({ error: "not found" }, 404, origin);
    if (!ALLOWED_ORIGINS.includes(origin))
      return json({ error: "origin not allowed" }, 403, origin);

    const body = await req.text();
    if (body.length > MAX_BODY) return json({ error: "too large" }, 413, origin);
    let e;
    try { e = JSON.parse(body); } catch { return json({ error: "bad json" }, 400, origin); }

    if (!validDomain(e.domain)) return json({ error: "bad domain" }, 400, origin);
    const score = Number(e.score);
    if (!Number.isFinite(score) || score < 0 || score > 100)
      return json({ error: "bad score" }, 400, origin);
    const issues = Array.isArray(e.issues)
      ? e.issues.filter((i) => /^(SPF|DKIM|DMARC|MX):(FAIL|WARN)$/.test(i)).slice(0, 8)
      : [];

    /* Rate limit per hashed IP */
    const ipHash = await hashIp(req.headers.get("cf-connecting-ip") || "unknown");
    const hour = new Date().toISOString().slice(0, 13);
    const rlKey = `rl:${ipHash}:${hour}`;
    const count = Number((await env.LOGS.get(rlKey)) || 0);
    if (count >= RATE_LIMIT) return json({ error: "rate limited" }, 429, origin);
    await env.LOGS.put(rlKey, String(count + 1), { expirationTtl: 3700 });

    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    const id = `${day}:${now.getTime()}:${Math.random().toString(36).slice(2, 8)}`;
    await env.LOGS.put(`log:${id}`, JSON.stringify({
      ts: now.toISOString(), domain: e.domain, score: Math.round(score), issues,
    }), { expirationTtl: 60 * 60 * 24 * 90 }); // auto-delete after 90 days

    return json({ ok: true }, 200, origin);
  },
};
