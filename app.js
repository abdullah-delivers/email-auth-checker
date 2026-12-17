/* Email Auth Checker — UI wiring only. DNS logic: checker.js · Settings: config.js */
(function () {
  const cfg = window.APP_CONFIG;
  const $ = (id) => document.getElementById(id);
  let lastReport = "";

  /* Branding from config */
  document.title = cfg.appName;
  $("appName").textContent = cfg.appName;
  $("tagline").textContent = cfg.tagline;
  $("footerMsg").textContent = cfg.footerMessage;
  $("author").textContent = cfg.author;
  $("authorRole").textContent = cfg.authorRole;
  $("authorLink").href = cfg.authorLink;
  $("repoLink").href = cfg.repoLink;

  /* Selector dropdown: Auto + common selectors from config */
  const sel = $("selector");
  sel.innerHTML = `<option value="auto">DKIM: Auto-detect</option>` +
    cfg.commonSelectors.map((s) => `<option value="${s}">DKIM: ${s}</option>`).join("") +
    `<option value="custom">DKIM: custom…</option>`;
  sel.addEventListener("change", () => {
    $("customSel").style.display = sel.value === "custom" ? "block" : "none";
  });

  /* Recent domains (chips) */
  const recent = () => JSON.parse(localStorage.getItem("eac-recent") || "[]");
  function renderChips() {
    $("chips").innerHTML = recent()
      .map((d) => `<span class="chip" data-d="${d}">${d}</span>`).join("");
    document.querySelectorAll(".chip").forEach((c) =>
      c.addEventListener("click", () => { $("domain").value = c.dataset.d; run(); }));
  }
  renderChips();

  const ICONS = { spf: "🛡️", dkim: "✍️", dmarc: "🚦", mx: "📬" };
  const POINTS = { PASS: 25, WARN: 14, FAIL: 0, ERROR: 0 };

  function verdictFor(score) {
    if (score >= 90) return ["Excellent — this domain is locked down. 🔒",
      "Authentication is the floor, not the ceiling: warmup, volume and replies decide the inbox next."];
    if (score >= 65) return ["Good foundation, a few screws to tighten. 🔧",
      "Fix the WARN/FAIL cards below and this domain is in strong shape."];
    if (score >= 35) return ["Shaky — mail from here will struggle. ⚠️",
      "Receivers see missing or weak proof. Work through the cards below, top to bottom."];
    return ["Critical — this domain is unprotected. 🚨",
      "Anyone could spoof it and real mail likely lands in spam. Start with SPF, DKIM and DMARC today."];
  }

  async function run() {
    const raw = $("domain").value.trim();
    if (!raw) { $("domain").focus(); $("domain").style.borderColor = "#ef4444"; return; }
    const selector = sel.value === "custom" ? ($("customSel").value.trim() || "auto") : sel.value;
    const btn = $("go");
    btn.disabled = true; btn.textContent = "Checking… 🔍";
    $("grid").innerHTML = ""; $("scorebar").style.display = "none"; $("actions").style.display = "none";

    const { domain, results } = await window.EmailAuthChecker.runAll(raw, selector);
    $("domain").value = domain;

    /* Cards, staggered kinetic entry */
    $("grid").innerHTML = results.map((r, i) => `
      <article class="card ${r.status}" style="animation-delay:${i * 0.14}s">
        <div class="top"><span class="label">${ICONS[r.id]} ${r.label}</span>
        <span class="badge ${r.status}">${r.status}</span></div>
        <h3>${r.title}</h3><p>${r.detail}</p>
        ${r.meter !== undefined ? `<div class="meter"><i data-w="${r.meter * 100}"></i></div>` : ""}
        ${r.record ? `<div class="record">${r.record.replace(/</g, "&lt;")}</div>` : ""}
      </article>`).join("");
    requestAnimationFrame(() => {
      document.querySelectorAll(".card").forEach((c) => c.classList.add("show"));
      document.querySelectorAll(".meter i").forEach((m) => (m.style.width = m.dataset.w + "%"));
    });

    /* Score ring count-up */
    const score = results.reduce((n, r) => n + (POINTS[r.status] || 0), 0);
    const [head, sub] = verdictFor(score);
    $("verdictHead").textContent = `${domain} — ${head}`;
    $("verdictSub").textContent = sub;
    $("scorebar").style.display = "flex";
    const ring = $("ringVal"), num = $("scoreNum");
    ring.style.strokeDashoffset = 264 - (264 * score) / 100;
    let shown = 0;
    const tick = setInterval(() => {
      shown = Math.min(score, shown + 2);
      num.textContent = shown;
      if (shown >= score) clearInterval(tick);
    }, 22);

    lastReport = `Email authentication report for ${domain}\n` +
      results.map((r) => `[${r.status}] ${r.label} — ${r.title}\n${r.detail}` +
        (r.record ? `\n${r.record}` : "")).join("\n\n") +
      `\n\nScore: ${score}/100 · Checked with ${cfg.appName} by ${cfg.author}`;
    $("actions").style.display = "flex";

    const list = [domain, ...recent().filter((d) => d !== domain)].slice(0, 6);
    localStorage.setItem("eac-recent", JSON.stringify(list));
    renderChips();

    btn.disabled = false; btn.textContent = "Check Domain 🚀";
    $("scorebar").scrollIntoView({ behavior: "smooth", block: "center" });
  }

  $("go").addEventListener("click", run);
  $("domain").addEventListener("keydown", (e) => { if (e.key === "Enter") run(); });
  $("copyBtn").addEventListener("click", async (e) => {
    await navigator.clipboard.writeText(lastReport);
    e.target.textContent = "Copied ✅";
    setTimeout(() => (e.target.textContent = "📋 Copy report"), 1800);
  });
  $("againBtn").addEventListener("click", () => {
    $("domain").value = ""; $("domain").focus();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
})();
