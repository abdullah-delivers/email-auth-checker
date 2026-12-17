#!/usr/bin/env python3
"""Email authentication checker: SPF, DKIM, DMARC, MX for any domain.

Usage:
    python3 checker.py example.com [--dkim-selector google]

No third-party dependencies. Uses DNS-over-HTTPS (Cloudflare) so it works
anywhere, even where local DNS tools are missing.
"""
import argparse, json, sys, urllib.parse, urllib.request

DOH = "https://cloudflare-dns.com/dns-query"

def dns(name, rtype):
    url = f"{DOH}?name={urllib.parse.quote(name)}&type={rtype}"
    req = urllib.request.Request(url, headers={"accept": "application/dns-json"})
    with urllib.request.urlopen(req, timeout=10) as r:
        data = json.load(r)
    return [a["data"].strip('"').replace('" "', "") for a in data.get("Answer", [])]

def check_spf(domain):
    records = [t for t in dns(domain, "TXT") if t.lower().startswith("v=spf1")]
    if not records:
        return ("FAIL", "No SPF record found. Receivers cannot verify who may send for this domain.")
    if len(records) > 1:
        return ("FAIL", f"{len(records)} SPF records found. Only ONE is allowed - receivers may fail all of them.")
    rec = records[0]
    lookups = sum(rec.count(k) for k in ("include:", "a:", "mx:", "ptr:", "exists:", "redirect="))
    lookups += rec.split().count("a") + rec.split().count("mx")
    notes = []
    if lookups > 10:
        notes.append(f"{lookups} DNS lookups - over the hard limit of 10, SPF will permerror.")
    if rec.rstrip().endswith("+all"):
        notes.append("+all means ANY server may send as you. This is a security hole.")
    elif "~all" in rec:
        notes.append("~all (softfail) - fine while warming up, tighten to -all when stable.")
    elif "-all" in rec:
        notes.append("-all (hardfail) - strict and correct for a settled setup.")
    status = "FAIL" if lookups > 10 or "+all" in rec else "PASS"
    return (status, f"{rec}\n       Lookups: {lookups}/10. " + " ".join(notes))

def check_dkim(domain, selector):
    name = f"{selector}._domainkey.{domain}"
    records = [t for t in dns(name, "TXT") if "v=DKIM1" in t or "k=rsa" in t or "p=" in t]
    if not records:
        return ("FAIL", f"No DKIM key at {name}. Try another selector (google, selector1, default, k1...).")
    rec = records[0]
    key = rec.split("p=", 1)[-1].strip() if "p=" in rec else ""
    if not key:
        return ("FAIL", "DKIM record exists but the public key (p=) is empty - signing is revoked/broken.")
    bits = "2048-bit or stronger" if len(key) > 300 else "1024-bit (weak - upgrade to 2048)"
    return ("PASS", f"Selector '{selector}' resolves, key looks {bits}.")

def check_dmarc(domain):
    records = [t for t in dns(f"_dmarc.{domain}", "TXT") if t.lower().startswith("v=dmarc1")]
    if not records:
        return ("FAIL", "No DMARC record. Gmail/Yahoo require it for bulk senders, and spoofers love its absence.")
    rec = records[0]
    policy = next((p.split("=")[1] for p in rec.replace(" ", "").split(";") if p.startswith("p=")), "?")
    notes = {"none": "p=none only monitors - like a smoke detector with no battery. Read the reports, then tighten.",
             "quarantine": "p=quarantine sends failing mail to spam. Good middle step.",
             "reject": "p=reject blocks failing mail outright. Strongest protection."}.get(policy, "")
    if "rua=" not in rec:
        notes += " No rua= reporting address - you are flying blind."
    return ("PASS" if policy in ("quarantine", "reject") else "WARN", f"{rec}\n       {notes}")

def check_mx(domain):
    records = dns(domain, "MX")
    if not records:
        return ("WARN", "No MX records - this domain cannot receive mail (fine for send-only domains).")
    return ("PASS", "; ".join(sorted(records)[:4]))

def main():
    ap = argparse.ArgumentParser(description="Check SPF, DKIM, DMARC and MX for a domain.")
    ap.add_argument("domain")
    ap.add_argument("--dkim-selector", default="google", help="DKIM selector to test (default: google)")
    args = ap.parse_args()
    domain = args.domain.strip().lower().removeprefix("https://").removeprefix("http://").split("/")[0]
    print(f"\nEmail authentication report for {domain}\n" + "-" * 52)
    for label, fn in [("SPF  ", lambda: check_spf(domain)),
                      ("DKIM ", lambda: check_dkim(domain, args.dkim_selector)),
                      ("DMARC", lambda: check_dmarc(domain)),
                      ("MX   ", lambda: check_mx(domain))]:
        try:
            status, detail = fn()
        except Exception as e:
            status, detail = "ERROR", str(e)
        print(f"[{status:5}] {label} {detail}")
    print("\nTip: authentication is the floor, not the ceiling. Warmup, volume")
    print("per mailbox, list quality and replies decide the inbox after that.")

if __name__ == "__main__":
    main()
