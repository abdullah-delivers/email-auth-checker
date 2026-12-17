# Phase 1 backend — live check log

Free Cloudflare Worker that receives anonymous check reports from the tool
(domain, score, issues, time — no personal data) so Muhammad can see live
which domains have which issues. Security: CORS locked to the tool's
origin, strict validation, per-IP rate limit, hashed IPs, 90-day
auto-delete, and a secret-key-protected stats endpoint.

## Deploy (one time, ~5 minutes, free)

1. Create a free account at https://dash.cloudflare.com (email + password).
2. Workers & Pages → Create → Worker → name it `email-auth-log` → Deploy.
3. Edit code → replace everything with the contents of `worker.js` → Deploy.
4. Storage & Databases → KV → Create namespace `email-auth-logs`.
5. Worker → Settings → Bindings → Add → KV namespace:
   variable name `LOGS`, namespace `email-auth-logs`.
6. Worker → Settings → Variables and Secrets → Add secret:
   name `STATS_KEY`, value = a long random password only you know.
7. Copy the Worker URL (looks like
   `https://email-auth-log.<your-name>.workers.dev`) and put it in
   `config.js` as:
   `logEndpoint: "https://email-auth-log.<your-name>.workers.dev/log"`
8. Push. Logging goes live for every visitor automatically; reports
   queued in visitors' browsers before this flush on their next visit.

## Reading the live stats

```
curl -H "x-stats-key: YOUR_SECRET" \
  "https://email-auth-log.<your-name>.workers.dev/stats?day=2026-12-18"
```

Returns: total checks, average score, top issues, low-score domains
(ready-made leads), and the 20 most recent checks.
