# Email Auth Checker

## ▶️ Try it live — free, no install

**https://abdullah-delivers.github.io/email-auth-checker/**

Type any domain and get its SPF, DKIM, DMARC and MX score with
step-by-step fixes in seconds.

A small, dependency-free Python tool that checks the email authentication
setup of any domain: **SPF, DKIM, DMARC and MX**.

I built it because in support work I kept seeing the same story: someone's
cold emails land in spam, they rewrite the copy ten times, and the real
problem was a broken DNS record nobody had looked at. This tool looks.

## What it checks

- **SPF** — record exists, only one record (two records = broken), DNS
  lookup count against the hard limit of 10, and whether the policy is
  `+all` (a security hole), `~all` or `-all`.
- **DKIM** — the selector resolves, the public key is present, and whether
  the key looks 1024-bit (weak) or 2048-bit.
- **DMARC** — policy level (`none` / `quarantine` / `reject`) and whether
  aggregate reports (`rua=`) go anywhere. `p=none` with no reports is a
  smoke detector with no battery.
- **MX** — whether the domain can receive mail at all.

## Usage — Web UI (easiest)

Download this repo (green **Code** button → **Download ZIP**), extract it,
and double-click **`index.html`**. That's all — it runs in any browser on
Windows, Mac, Linux, or a phone, with no installs and no server. Type a
domain, hit **Check Domain**, and you get a score out of 100 with a
plain-words card for SPF, DKIM, DMARC and MX — each card includes
step-by-step **"How to improve"** suggestions with example records, plus a
prioritised improvement plan for the domain. Each visitor gets **10 free
tokens (checks) per day**; after that a friendly popup asks them to let
others try and come back tomorrow when tokens refill. DKIM selector auto-detects
common providers, and you can copy the full report in one click.

It can also be hosted free with GitHub Pages (Settings → Pages → deploy
from `main`), giving anyone a live link.

## Usage — Command line

```bash
python3 checker.py yourdomain.com
python3 checker.py yourdomain.com --dkim-selector selector1
```

## Project structure (easy to update)

| File | What it holds |
|---|---|
| `index.html` | Page structure |
| `styles.css` | All colours, layout and animations |
| `app.js` | UI behaviour (cards, score ring, copy report) |
| `checker.js` | DNS checking logic used by the UI |
| `config.js` | Branding, author, footer message, DKIM selector list |
| `checker.py` | The same checks as a Python CLI |
| `analytics.js` | Anonymous live check log + send queue with retry/backoff |
| `backend/` | Free Cloudflare Worker receiving the log (see its README) |

Want a new check? Add a function in `checker.js` (and `checker.py`).
New provider selector or wording change? Edit `config.js` only.
New look? Edit `styles.css` only. Each layer updates independently.

Traffic & security: checks run one at a time through a queue, results are
cached for 5 minutes, log events send sequentially with exponential-backoff
retry, and all rendered DNS data is HTML-escaped under a strict
Content-Security-Policy. The backend validates every payload, rate-limits
per IP, hashes IPs, auto-deletes logs after 90 days, and protects stats
with a secret key.

No installs needed — it uses DNS-over-HTTPS, so it runs anywhere Python 3
does. Common DKIM selectors: `google` (Google Workspace), `selector1` /
`selector2` (Microsoft 365), `default`, `k1`.

## Example

```
Email authentication report for github.com
----------------------------------------------------
[PASS ] SPF   v=spf1 ... ~all
       Lookups: 8/10. ~all (softfail) - fine while warming up...
[PASS ] DKIM  Selector 'selector1' resolves, key looks 1024-bit (weak...)
[PASS ] DMARC v=DMARC1; p=quarantine; ...
[PASS ] MX    0 github-com.mail.protection.outlook.com.
```

## Honest limits

Authentication is the floor, not the ceiling. Passing SPF/DKIM/DMARC does
not guarantee the inbox — warmup, volume per mailbox, list quality and
whether real people reply decide that part. This tool just makes sure the
foundation is not silently broken.

## About

Built by Muhammad Abdullah Khan — email deliverability specialist and
cold email campaign management. I fix SPF/DKIM/DMARC and set up Instantly/Smartlead
sending infrastructure. Find me on LinkedIn:
linkedin.com/in/muhammad-abdullah-khan-deliverability

MIT licensed. Issues and pull requests welcome.
