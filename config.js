/* ============================================================
   Email Auth Checker — CONFIG
   Edit this file to update branding, selectors, or messages.
   No other file needs to change for these updates.
   ============================================================ */
window.APP_CONFIG = {
  appName: "Email Auth Checker",
  tagline: "SPF · DKIM · DMARC · MX — checked in seconds, explained in plain words.",
  author: "Muhammad Abdullah Khan",
  authorRole: "Email Deliverability Engineer & Cyber Security Graduate",
  authorLink: "https://www.linkedin.com/in/muhammad-abdullah-khan-deliverability",
  repoLink: "https://github.com/abdullah-delivers/email-auth-checker",
  footerMessage:
    "Built to help people fix the invisible problems that silence their emails. " +
    "If this tool saved your inbox today, pass it on — knowledge grows when it is shared.",
  /* Selectors tried automatically when "Auto-detect" is chosen.
     Add new providers here anytime. */
  commonSelectors: ["google", "20230601", "20221208", "selector1", "selector2",
    "default", "k1", "k2", "k3", "s1", "s2", "mail", "dkim", "dkim1", "dkim2",
    "s1024", "s2048", "em", "fm1", "fm2", "fm3", "protonmail", "protonmail2",
    "protonmail3", "zmail", "zoho", "mandrill", "mte1", "mte2", "hs1", "hs2",
    "key1", "smtp", "sig1", "everlytickey1", "everlytickey2"],
  /* Token system: free checks per user per day. Edit numbers/text here. */
  dailyTokens: 10,
  tokenPopupTitle: "You've used your 10 free tokens 🎟️",
  tokenPopupMessage:
    "Please let others try too — come back tomorrow and your tokens will be refilled. " +
    "Sharing keeps this tool free for everyone.",
  /* Live check log endpoint (Phase 1). Paste the deployed backend URL
     here — see backend/README.md. Empty = logging safely paused. */
  logEndpoint: "https://email-auth-log.abdullah-iyrixtech.workers.dev/log",
  /* "Ask Muhammad" button destinations */
  askLinkedIn: "https://www.linkedin.com/in/muhammad-abdullah-khan-deliverability",
  askFiverr: "https://www.fiverr.com/abdullah_inbox/fix-spf-dkim-dmarc-and-set-up-instantly-or-smartlead-deliverability",
  /* DNS-over-HTTPS endpoint. Swap provider here if ever needed. */
  dohEndpoint: "https://cloudflare-dns.com/dns-query",
};
