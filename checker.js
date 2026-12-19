/* ============================================================
   Email Auth Checker — DNS LOGIC
   Pure checking functions, no UI code. Update checks here and
   both the web UI and future tools benefit. Mirrors checker.py.
   ============================================================ */
(function () {
  const cfg = () => window.APP_CONFIG || {};
  const DOH = () => cfg().dohEndpoint || "https://cloudflare-dns.com/dns-query";

  async function dns(name, type) {
    const url = `${DOH()}?name=${encodeURIComponent(name)}&type=${type}`;
    const res = await fetch(url, { headers: { accept: "application/dns-json" } });
    if (!res.ok) throw new Error(`DNS query failed (${res.status})`);
    const data = await res.json();
    return (data.Answer || []).map((a) =>
      String(a.data).replace(/^"|"$/g, "").replace(/" "/g, "")
    );
  }

  function cleanDomain(input) {
    return String(input || "")
      .trim().toLowerCase()
      .replace(/^https?:\/\//, "")
      .split("@").pop()
      .split("/")[0]
      .split(":")[0]
      .replace(/^www\./, "")
      .replace(/\.$/, "");
  }

  async function checkSPF(domain) {
    const records = (await dns(domain, "TXT")).filter((t) =>
      t.toLowerCase().startsWith("v=spf1")
    );
    if (!records.length)
      return { status: "FAIL", points: 0, title: "No SPF record found",
        detail: "Receivers cannot verify who may send for this domain.",
        fixes: [
          "In your DNS host (Cloudflare, GoDaddy, Namecheap…), add a TXT record on the root domain (@).",
          "Google Workspace example: v=spf1 include:_spf.google.com ~all",
          "Microsoft 365 example: v=spf1 include:spf.protection.outlook.com ~all",
          "Sending from more than one service? Combine them in the SAME record, one include: per service.",
          "Wait 15–60 minutes for DNS to spread, then re-check here.",
        ] };
    if (records.length > 1)
      return { status: "FAIL", points: 5, title: `${records.length} SPF records found`,
        detail: "Only ONE SPF record is allowed — receivers may fail all of them.",
        fixes: [
          "Open your DNS TXT records and find every record starting with v=spf1.",
          "Merge all include: parts into ONE record, e.g. v=spf1 include:_spf.google.com include:sendgrid.net ~all",
          "Delete the extra SPF records — keep exactly one.",
          "Re-check here after 15–60 minutes.",
        ],
        record: records.join("\n") };
    const rec = records[0];
    let lookups = ["include:", "a:", "mx:", "ptr:", "exists:", "redirect="]
      .reduce((n, k) => n + rec.split(k).length - 1, 0);
    lookups += rec.split(/\s+/).filter((w) => w === "a" || w === "mx").length;
    const notes = [];
    if (lookups > 10) notes.push(`${lookups} DNS lookups — over the hard limit of 10, SPF will permerror. Remove unused includes.`);
    if (rec.trim().endsWith("+all")) notes.push("+all means ANY server may send as you. This is a security hole — change it.");
    else if (rec.includes("~all")) notes.push("~all (softfail) — fine while warming up, tighten to -all when stable.");
    else if (rec.includes("-all")) notes.push("-all (hardfail) — strict and correct for a settled setup.");
    const fixes = [];
    if (lookups > 10) fixes.push(
      "Remove include: entries for services you no longer send from — old CRMs and tools are the usual culprits.",
      "Replace nested includes with the provider's flattened record if they offer one.",
      "Aim for 8/10 or lower so future tools have room.");
    if (rec.includes("+all")) fixes.push(
      "Change +all to ~all today — +all lets anyone on the internet send as you.",
      "Once your sending is stable for a few weeks, tighten ~all to -all.");
    else if (rec.includes("~all")) fixes.push(
      "When warmup is done and volume is stable, tighten ~all to -all for full protection.");
    if (!fixes.length) fixes.push("Nothing to fix. Re-check after adding any new sending tool.");
    const fail = lookups > 10 || rec.includes("+all");
    let spfPoints = rec.includes("-all") ? 25 : rec.includes("~all") ? 22 :
      rec.includes("?all") ? 15 : rec.includes("+all") ? 5 : 18;
    if (lookups > 10) spfPoints = 8;
    else if (lookups > 8) spfPoints -= 2;
    else if (lookups > 5) spfPoints -= 1;
    return { status: fail ? "FAIL" : "PASS", points: spfPoints,
      title: fail ? "SPF needs fixing" : "SPF looks healthy",
      detail: `Lookups: ${lookups}/10 · Mechanisms: ${rec.split(/\s+/).length - 1}. ${notes.join(" ")}`, record: rec,
      meter: Math.min(lookups, 10) / 10, fixes };
  }

  async function dkimAt(domain, selector) {
    const name = `${selector}._domainkey.${domain}`;
    const records = (await dns(name, "TXT")).filter(
      (t) => t.includes("v=DKIM1") || t.includes("k=rsa") || t.includes("p=")
    );
    return { name, records };
  }

  async function checkDKIM(domain, selector) {
    const auto = !selector || selector === "auto";
    const tried = auto ? (cfg().commonSelectors || ["google"]) : [selector];
    const found = await Promise.all(tried.map(async (sel) => {
      try { const { records } = await dkimAt(domain, sel); return { sel, records }; }
      catch (e) { return { sel, records: [] }; }
    }));
    for (const { sel, records } of found) {
      if (!records.length) continue;
      const rec = records[0];
      const key = rec.includes("p=") ? rec.split("p=")[1].trim() : "";
      if (!key)
        return { status: "FAIL", points: 3, title: "DKIM key is empty",
          detail: `Selector '${sel}' exists but the public key (p=) is empty — signing is revoked or broken.`,
          fixes: [
            "In your sending platform (Google Admin, Microsoft 365, Instantly, Smartlead…), regenerate the DKIM key.",
            `Publish the new TXT record at ${sel}._domainkey with the full p= value the platform gives you.`,
            "Turn DKIM signing ON in the platform after the record is live.",
            "Re-check here after 15–60 minutes.",
          ], record: rec };
      const strong = key.length > 300;
      return { status: strong ? "PASS" : "WARN", points: strong ? 25 : 17,
        title: strong ? "DKIM signing verified" : "DKIM works, but key is weak",
        detail: `Selector '${sel}' resolves, key looks ${strong ? "2048-bit or stronger" : "1024-bit — upgrade to 2048-bit for safety"}.`,
        fixes: strong
          ? ["Nothing to fix. Rotate the key every 6–12 months for good hygiene."]
          : ["In your sending platform, generate a new 2048-bit DKIM key (Google Admin: Apps → Gmail → Authenticate email).",
             "Publish the new key under a new selector, switch signing to it, then remove the old 1024-bit record.",
             "Re-check here — the key should then read 2048-bit."],
        record: rec.length > 180 ? rec.slice(0, 180) + "…" : rec };
    }
    return { status: "FAIL", points: 0, title: "DKIM selector needed",
      detail: auto
        ? `Tried common selectors (${tried.join(", ")}) — none resolved. Check your sending platform for its selector name, then test it directly.`
        : `No DKIM key at ${selector}._domainkey.${domain}. The selector name may be wrong — try Auto-detect.`,
      fixes: [
        "Open your sending platform's DKIM settings and copy the exact selector + TXT value it shows.",
        "Google Workspace: Admin console → Apps → Google Workspace → Gmail → Authenticate email → generate key (selector: google).",
        "Microsoft 365: Defender portal → Email authentication → DKIM → enable, then add the two CNAME records it gives you.",
        "Instantly/Smartlead: add the domain there and publish the DKIM records they generate, exactly as shown.",
        "Add the record in your DNS host, wait 15–60 minutes, then re-check here.",
      ] };
  }

  async function checkDMARC(domain) {
    const records = (await dns(`_dmarc.${domain}`, "TXT")).filter((t) =>
      t.toLowerCase().startsWith("v=dmarc1")
    );
    if (!records.length)
      return { status: "FAIL", points: 0, title: "No DMARC record",
        detail: "Gmail/Yahoo require DMARC for bulk senders, and spoofers love its absence.",
        fixes: [
          "Add a TXT record at _dmarc in your DNS host.",
          `Start safe: v=DMARC1; p=none; rua=mailto:dmarc@${domain}`,
          "Read the aggregate reports for 1–2 weeks to see every service sending as you.",
          "Fix anything failing SPF/DKIM alignment, then move p=none → p=quarantine → p=reject, a few weeks apart.",
        ] };
    const rec = records[0];
    const m = rec.replace(/\s/g, "").match(/(?:^|;)p=([a-z]+)/i);
    const policy = m ? m[1].toLowerCase() : "?";
    const notes = {
      none: "p=none only monitors — like a smoke detector with no battery. Read the reports, then tighten.",
      quarantine: "p=quarantine sends failing mail to spam. Good middle step.",
      reject: "p=reject blocks failing mail outright. Strongest protection.",
    }[policy] || "";
    const noRua = !rec.includes("rua=");
    const fixes = [];
    if (policy === "none") fixes.push(
      "Check your rua reports: if all your real mail passes SPF/DKIM alignment, move to p=quarantine.",
      "After 2–4 clean weeks on quarantine, move to p=reject for full anti-spoofing protection.");
    else if (policy === "quarantine") fixes.push(
      "If reports show no legitimate mail failing, upgrade to p=reject — the strongest setting.");
    if (noRua) fixes.push(
      `Add a reporting address so you can see who sends as you: rua=mailto:dmarc@${domain}`);
    if (!fixes.length) fixes.push("Nothing to fix — this is the strongest DMARC setup. Keep an eye on reports monthly.");
    const pctM = rec.replace(/\s/g, "").match(/(?:^|;)pct=(\d+)/i);
    const pct = pctM ? Math.min(100, Number(pctM[1])) : 100;
    let dmarcPoints = policy === "reject" ? 24 : policy === "quarantine" ? 21 :
      policy === "none" ? 12 : 8;
    if (!noRua) dmarcPoints += 1;
    if (pct < 100) dmarcPoints = Math.max(4, Math.round(dmarcPoints * (0.5 + pct / 200)));
    return { status: policy === "quarantine" || policy === "reject" ? "PASS" : "WARN",
      points: Math.min(25, dmarcPoints), fixes,
      title: `DMARC policy: ${policy}`,
      detail: notes + (noRua ? " No rua= reporting address — you are flying blind." : " Reports are being collected (rua= present)."),
      record: rec };
  }

  async function checkMX(domain) {
    const records = await dns(domain, "MX");
    if (!records.length)
      return { status: "WARN", points: 10, title: "No MX records",
        detail: "This domain cannot receive mail. Fine for send-only domains — a problem if people reply to it.",
        fixes: [
          "If people should reply to this domain, add MX records from your mailbox provider.",
          "Google Workspace: MX 1 smtp.google.com",
          "Microsoft 365: use the MX value shown in the Microsoft 365 admin center for your domain.",
          "Pure send-only domain? Leave it — but make sure reply-to addresses point to a domain that can receive.",
        ] };
    const nullMx = records.every((r) => /^0\s+\.?$/.test(r.trim()));
    return { status: nullMx ? "WARN" : "PASS", points: nullMx ? 10 : records.length >= 2 ? 25 : 22,
      title: nullMx ? "Null MX — domain accepts no mail" : "Domain can receive mail",
      detail: `${records.length} mail server(s) found.`,
      fixes: ["Nothing to fix. If you change mailbox providers, update MX first and old records must be removed."],
      record: records.sort().slice(0, 4).join("\n") };
  }

  /* Run all checks. Returns [{id,label,status,title,detail,record}] */
  async function runAll(rawDomain, selector, onProgress) {
    const domain = cleanDomain(rawDomain);
    const jobs = [
      ["spf", "SPF", () => checkSPF(domain)],
      ["dkim", "DKIM", () => checkDKIM(domain, selector)],
      ["dmarc", "DMARC", () => checkDMARC(domain)],
      ["mx", "MX", () => checkMX(domain)],
    ];
    const results = [];
    for (const [id, label, fn] of jobs) {
      if (onProgress) onProgress(id);
      try {
        results.push({ id, label, ...(await fn()) });
      } catch (e) {
        results.push({ id, label, status: "ERROR", title: "Check could not run",
          detail: `${e.message}. Check your internet connection and try again.` });
      }
    }
    return { domain, results };
  }

  /* Domain blacklists (DNSBL) — queried live via DNS-over-HTTPS */
  const BLACKLISTS = [
    { name: "Spamhaus DBL", zone: "dbl.spamhaus.org",
      codes: { "127.0.1.2": "spam domain", "127.0.1.4": "phishing domain",
        "127.0.1.5": "malware domain", "127.0.1.6": "botnet C&C domain",
        "127.0.1.102": "abused legit domain", "127.0.1.103": "abused spammed redirector",
        "127.0.1.104": "abused phishing", "127.0.1.105": "abused malware",
        "127.0.1.106": "abused botnet C&C" } },
    { name: "SURBL", zone: "multi.surbl.org",
      codes: { "127.0.0.8": "phishing", "127.0.0.16": "malware",
        "127.0.0.64": "abuse / spam source", "127.0.0.128": "cracked / hijacked" } },
    { name: "URIBL Black", zone: "black.uribl.com",
      codes: { "127.0.0.2": "listed (spam URI)" } },
  ];
  async function checkBlacklists(domain) {
    return Promise.all(BLACKLISTS.map(async (bl) => {
      try {
        // Google DoH: Spamhaus/SURBL refuse Cloudflare's public resolver
        const r = await fetch(`https://dns.google/resolve?name=${domain}.${bl.zone}&type=A`,
          { headers: { accept: "application/dns-json" } });
        const data = await r.json();
        const answers = (data.Answer || []).map((a) => String(a.data));
        const hits = answers.filter((a) => a.startsWith("127."));
        const blocked = hits.some((a) => a.startsWith("127.255.255.") || a === "127.0.0.1");
        if (blocked) return { name: bl.name, status: "UNKNOWN",
          detail: "Lookup refused (public resolver limit) — check manually on the provider site." };
        if (!hits.length) return { name: bl.name, status: "CLEAN",
          detail: "Not listed. ✅" };
        const reasons = hits.map((h) => bl.codes[h] || `code ${h}`).join(", ");
        return { name: bl.name, status: "LISTED",
          detail: `Listed: ${reasons}. This hurts inbox placement badly — request delisting after fixing the cause.` };
      } catch (e) {
        return { name: bl.name, status: "UNKNOWN", detail: "Lookup failed — try again." };
      }
    }));
  }

  const DNS_HOSTS = [
    [/cloudflare\.com$/, "Cloudflare"], [/ionos\./, "IONOS"],
    [/porkbun\.com$/, "Porkbun"], [/domaincontrol\.com$/, "GoDaddy"],
    [/registrar-servers\.com$/, "Namecheap"], [/googledomains\.com$/, "Google Domains / Squarespace"],
    [/awsdns-/, "Amazon Route 53"], [/azure-dns\./, "Azure DNS"],
    [/nsone\.net$/, "NS1"], [/dnsimple\.com$/, "DNSimple"],
    [/hostinger\./, "Hostinger"], [/name\.com$/, "Name.com"],
    [/dynect\.net$/, "Oracle Dyn"], [/ultradns\./, "UltraDNS"],
    [/dnsmadeeasy\.com$/, "DNS Made Easy"], [/gandi\.net$/, "Gandi"],
    [/ovh\.net$/, "OVH"], [/hetzner\./, "Hetzner"],
    [/digitalocean\.com$/, "DigitalOcean"], [/linode\.com$/, "Linode / Akamai"],
    [/vultr\.com$/, "Vultr"], [/squarespacedns\.com$/, "Squarespace"],
    [/wixdns\.net$/, "Wix"], [/shopify\.com$/, "Shopify"],
  ];
  async function domainInfo(domain) {
    const info = { nameservers: [], dnsHost: "Unknown / custom", registrar: "",
      owner: "", registered: "", expires: "" };
    try {
      info.nameservers = (await dns(domain, "NS")).map((n) => n.replace(/\.$/, ""));
      for (const [re, name] of DNS_HOSTS)
        if (info.nameservers.some((n) => re.test(n))) { info.dnsHost = name; break; }
    } catch (e) {}
    try {
      const tld = domain.split(".").pop();
      const rdapUrl = (tld === "com" || tld === "net")
        ? `https://rdap.verisign.com/${tld}/v1/domain/${domain}`
        : `https://rdap.org/domain/${domain}`;
      const r = await fetch(rdapUrl, { headers: { accept: "application/rdap+json" } });
      if (r.ok) {
        const d = await r.json();
        for (const e of d.entities || []) {
          const fn = ((e.vcardArray || [])[1] || [])
            .filter((x) => x[0] === "fn").map((x) => x[3])[0] || "";
          const org = ((e.vcardArray || [])[1] || [])
            .filter((x) => x[0] === "org").map((x) => x[3])[0] || "";
          if ((e.roles || []).includes("registrar")) info.registrar = fn;
          if ((e.roles || []).includes("registrant")) info.owner = org || fn;
        }
        for (const ev of d.events || []) {
          if (ev.eventAction === "registration") info.registered = ev.eventDate.slice(0, 10);
          if (ev.eventAction === "expiration") info.expires = ev.eventDate.slice(0, 10);
        }
      }
    } catch (e) {}
    return info;
  }

  window.EmailAuthChecker = { runAll, cleanDomain, checkSPF, checkDKIM, checkDMARC, checkMX, checkBlacklists, domainInfo };
})();

/* Advanced records: BIMI, MTA-STS, TLS-RPT (not part of /100 score) */
window.EmailAuthChecker.advancedChecks = async function (domain) {
  const txt = async (name) => {
    try {
      const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=TXT`,
        { headers: { accept: "application/dns-json" } });
      const d = await r.json();
      return (d.Answer || []).map((a) => String(a.data).replace(/"/g, ""));
    } catch (e) { return []; }
  };
  const [bimi, mta, tls] = await Promise.all([
    txt(`default._bimi.${domain}`), txt(`_mta-sts.${domain}`), txt(`_smtp._tls.${domain}`),
  ]);
  const b = bimi.find((r) => r.toLowerCase().startsWith("v=bimi1"));
  const m = mta.find((r) => r.toLowerCase().startsWith("v=stsv1"));
  const t = tls.find((r) => r.toLowerCase().startsWith("v=tlsrptv1"));
  return [
    { name: "BIMI", found: !!b, record: b || "",
      note: b ? "Logo record found — brand logo can show in supporting inboxes (needs DMARC quarantine/reject + VMC for Gmail)."
              : "No BIMI record. Add default._bimi TXT once DMARC is at quarantine/reject to show your logo in inboxes." },
    { name: "MTA-STS", found: !!m, record: m || "",
      note: m ? "MTA-STS record found — sending servers are told to use TLS for your domain."
              : "No MTA-STS record. Add _mta-sts TXT + policy file to force encrypted delivery." },
    { name: "TLS-RPT", found: !!t, record: t || "",
      note: t ? "TLS reporting is on — you receive reports when encrypted delivery fails."
              : "No TLS-RPT record. Add _smtp._tls TXT to get TLS failure reports." },
  ];
};
