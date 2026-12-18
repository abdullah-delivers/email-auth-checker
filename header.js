/* Email Auth Checker — header analyzer. Pure parsing, runs locally. */
(function () {
  function unfold(raw) {
    return String(raw || "").replace(/\r?\n[ \t]+/g, " ");
  }
  function header(text, name) {
    const m = text.match(new RegExp("^" + name + ":\\s*(.+)$", "im"));
    return m ? m[1].trim() : "";
  }
  function domainOf(addr) {
    const m = String(addr || "").match(/@([a-z0-9.-]+\.[a-z]{2,})/i);
    return m ? m[1].toLowerCase().replace(/[>\s].*$/, "") : "";
  }
  function aligned(a, b) {
    if (!a || !b) return false;
    return a === b || a.endsWith("." + b) || b.endsWith("." + a);
  }
  function analyze(raw) {
    const text = unfold(raw);
    const auth = (text.match(/^Authentication-Results:.*$/gim) || []).join(" ; ");
    const from = domainOf(header(text, "From"));
    const returnPath = domainOf(header(text, "Return-Path"));
    const dkimSig = header(text, "DKIM-Signature");
    const dkimDomain = (dkimSig.match(/(?:^|;)\s*d=([a-z0-9.-]+)/i) || [])[1] || "";
    const dkimSelector = (dkimSig.match(/(?:^|;)\s*s=([a-z0-9._-]+)/i) || [])[1] || "";
    const grab = (key) => {
      const m = auth.match(new RegExp(key + "=([a-z]+)", "i"));
      return m ? m[1].toLowerCase() : "";
    };
    const spf = grab("spf"), dkim = grab("dkim"), dmarc = grab("dmarc");
    const rows = [];
    const verdict = (v) => v === "pass" ? ["ok", "PASS ✅"] :
      v ? ["bad", v.toUpperCase() + " ❌"] : ["warn", "NOT FOUND ⚠️"];
    let [cls, label] = verdict(spf);
    rows.push({ name: "SPF", cls, label,
      detail: returnPath ? `Checked against Return-Path domain ${returnPath}` +
        (from ? (aligned(returnPath, from) ? ` — aligned with From (${from}) ✅`
          : ` — NOT aligned with From (${from}) ❌ DMARC cannot use this SPF pass`) : "")
        : "No Return-Path header found." });
    [cls, label] = verdict(dkim);
    rows.push({ name: "DKIM", cls, label,
      detail: dkimDomain ? `Signed by d=${dkimDomain}` +
        (dkimSelector ? ` (selector ${dkimSelector})` : "") +
        (from ? (aligned(dkimDomain, from) ? ` — aligned with From (${from}) ✅`
          : ` — NOT aligned with From (${from}) ❌`) : "")
        : "No DKIM-Signature header — this email was not DKIM-signed." });
    [cls, label] = verdict(dmarc);
    rows.push({ name: "DMARC", cls, label,
      detail: dmarc === "pass"
        ? "DMARC passed — at least one of SPF/DKIM both passed AND aligned with the From domain."
        : dmarc ? "DMARC failed — neither aligned SPF nor aligned DKIM. This is what lands mail in spam."
        : "No DMARC result in Authentication-Results — the receiving server may not have checked, or headers were trimmed." });
    rows.push({ name: "From", cls: from ? "ok" : "warn", label: from || "unknown",
      detail: "The domain DMARC protects. Alignment is judged against this." });
    const score = [spf, dkim, dmarc].filter((v) => v === "pass").length;
    return { rows, score, from };
  }
  window.EmailHeaderAnalyzer = { analyze };
})();
