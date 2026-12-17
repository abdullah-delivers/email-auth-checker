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
      .split("/")[0]
      .replace(/^www\./, "")
      .replace(/\.$/, "");
  }

  async function checkSPF(domain) {
    const records = (await dns(domain, "TXT")).filter((t) =>
      t.toLowerCase().startsWith("v=spf1")
    );
    if (!records.length)
      return { status: "FAIL", title: "No SPF record found",
        detail: "Receivers cannot verify who may send for this domain. Add one SPF TXT record listing your sending services." };
    if (records.length > 1)
      return { status: "FAIL", title: `${records.length} SPF records found`,
        detail: "Only ONE SPF record is allowed — receivers may fail all of them. Merge them into a single record.",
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
    const fail = lookups > 10 || rec.includes("+all");
    return { status: fail ? "FAIL" : "PASS",
      title: fail ? "SPF needs fixing" : "SPF looks healthy",
      detail: `Lookups: ${lookups}/10. ${notes.join(" ")}`, record: rec,
      meter: Math.min(lookups, 10) / 10 };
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
    for (const sel of tried) {
      const { records } = await dkimAt(domain, sel);
      if (!records.length) continue;
      const rec = records[0];
      const key = rec.includes("p=") ? rec.split("p=")[1].trim() : "";
      if (!key)
        return { status: "FAIL", title: "DKIM key is empty",
          detail: `Selector '${sel}' exists but the public key (p=) is empty — signing is revoked or broken.`, record: rec };
      const strong = key.length > 300;
      return { status: strong ? "PASS" : "WARN",
        title: strong ? "DKIM signing verified" : "DKIM works, but key is weak",
        detail: `Selector '${sel}' resolves, key looks ${strong ? "2048-bit or stronger" : "1024-bit — upgrade to 2048-bit for safety"}.`,
        record: rec.length > 180 ? rec.slice(0, 180) + "…" : rec };
    }
    return { status: "FAIL", title: "No DKIM key found",
      detail: auto
        ? `Tried common selectors (${tried.join(", ")}) — none resolved. Check your sending platform for its selector name, then test it directly.`
        : `No DKIM key at ${selector}._domainkey.${domain}. The selector name may be wrong — try Auto-detect.` };
  }

  async function checkDMARC(domain) {
    const records = (await dns(`_dmarc.${domain}`, "TXT")).filter((t) =>
      t.toLowerCase().startsWith("v=dmarc1")
    );
    if (!records.length)
      return { status: "FAIL", title: "No DMARC record",
        detail: "Gmail/Yahoo require DMARC for bulk senders, and spoofers love its absence. Start with p=none + reports, then tighten." };
    const rec = records[0];
    const m = rec.replace(/\s/g, "").match(/(?:^|;)p=([a-z]+)/i);
    const policy = m ? m[1].toLowerCase() : "?";
    const notes = {
      none: "p=none only monitors — like a smoke detector with no battery. Read the reports, then tighten.",
      quarantine: "p=quarantine sends failing mail to spam. Good middle step.",
      reject: "p=reject blocks failing mail outright. Strongest protection.",
    }[policy] || "";
    const noRua = !rec.includes("rua=");
    return { status: policy === "quarantine" || policy === "reject" ? "PASS" : "WARN",
      title: `DMARC policy: ${policy}`,
      detail: notes + (noRua ? " No rua= reporting address — you are flying blind." : " Reports are being collected (rua= present)."),
      record: rec };
  }

  async function checkMX(domain) {
    const records = await dns(domain, "MX");
    if (!records.length)
      return { status: "WARN", title: "No MX records",
        detail: "This domain cannot receive mail. Fine for send-only domains — a problem if people reply to it." };
    return { status: "PASS", title: "Domain can receive mail",
      detail: `${records.length} mail server(s) found.`, record: records.sort().slice(0, 4).join("\n") };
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

  window.EmailAuthChecker = { runAll, cleanDomain, checkSPF, checkDKIM, checkDMARC, checkMX };
})();
