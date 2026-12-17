# Email Auth Checker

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

## Usage

```bash
python3 checker.py yourdomain.com
python3 checker.py yourdomain.com --dkim-selector selector1
```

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

Built by Muhammad Abdullah Khan — email deliverability engineer and cyber
security graduate. I fix SPF/DKIM/DMARC and set up Instantly/Smartlead
sending infrastructure. Find me on LinkedIn:
linkedin.com/in/muhammad-abdullah-khan-deliverability

MIT licensed. Issues and pull requests welcome.
