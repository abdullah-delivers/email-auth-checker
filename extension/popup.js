const TOOL = "https://abdullah-delivers.github.io/email-auth-checker/";
const input = document.getElementById("domain");
const result = document.getElementById("result");

chrome.tabs?.query({ active: true, currentWindow: true }, (tabs) => {
  try {
    const host = new URL(tabs[0].url).hostname.replace(/^www\./, "");
    if (host && host.includes(".")) { input.value = host; run(); }
  } catch (e) {}
});

function clean(v) {
  return v.trim().toLowerCase().replace(/^https?:\/\//, "")
    .split("@").pop().split("/")[0].split(":")[0].replace(/^www\./, "");
}
async function dns(name, type) {
  const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`,
    { headers: { accept: "application/dns-json" } });
  const d = await r.json();
  return (d.Answer || []).map((a) => String(a.data).replace(/"/g, ""));
}
async function run() {
  const domain = clean(input.value);
  if (!domain.includes(".")) return;
  result.innerHTML = "<p style='text-align:center'>Checking " + domain + "…</p>";
  try {
    const [spf, dmarc, mx] = await Promise.all([
      dns(domain, "TXT"), dns(`_dmarc.${domain}`, "TXT"), dns(domain, "MX"),
    ]);
    const selectors = ["google", "selector1", "selector2", "default", "k1", "s1", "mail", "dkim"];
    const dkimHits = await Promise.all(selectors.map((s) =>
      dns(`${s}._domainkey.${domain}`, "TXT").catch(() => [])));
    const spfRec = spf.find((r) => r.toLowerCase().startsWith("v=spf1"));
    const dmarcRec = dmarc.find((r) => r.toLowerCase().startsWith("v=dmarc1"));
    const dkimRec = dkimHits.flat().find((r) => r.includes("p=") && r.length > 40);
    const rows = [
      ["SPF", spfRec ? (spfRec.includes("-all") ? ["PASS", 25] : ["WARN", 22]) : ["FAIL", 0]],
      ["DKIM", dkimRec ? ["PASS", 25] : ["FAIL", 0]],
      ["DMARC", dmarcRec ? (dmarcRec.includes("p=reject") ? ["PASS", 24]
        : dmarcRec.includes("p=quarantine") ? ["PASS", 21] : ["WARN", 13]) : ["FAIL", 0]],
      ["MX", mx.length ? ["PASS", mx.length > 1 ? 25 : 22] : ["WARN", 10]],
    ];
    const score = rows.reduce((n, r) => n + r[1][1], 0);
    const grade = score >= 90 ? "A" : score >= 80 ? "B" : score >= 65 ? "C" : score >= 50 ? "D" : "F";
    result.innerHTML =
      `<div class="score">${score}<small>/100 · Grade ${grade}</small></div>` +
      rows.map(([name, [st, pts]]) =>
        `<div class="row2"><span>${name}</span><span class="${st.toLowerCase()}">${st} · ${pts}/25</span></div>`).join("") +
      `<a class="full" href="${TOOL}?d=${encodeURIComponent(domain)}" target="_blank">Full report + fixes →</a>`;
  } catch (e) {
    result.innerHTML = "<p style='text-align:center'>Check failed — try the full tool.</p>";
  }
}
document.getElementById("go").addEventListener("click", run);
input.addEventListener("keydown", (e) => { if (e.key === "Enter") run(); });
