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


  /* ---- Token system: N free checks per user per day (config.js) ---- */
  const todayKey = () => new Date().toISOString().slice(0, 10);
  function tokenState() {
    let st = {};
    try { st = JSON.parse(localStorage.getItem("eac-tokens") || "{}"); } catch (e) {}
    if (st.day !== todayKey()) st = { day: todayKey(), left: cfg.dailyTokens };
    return st;
  }
  function saveTokens(st) { localStorage.setItem("eac-tokens", JSON.stringify(st)); renderTokens(); }
  function renderTokens() {
    const left = tokenState().left;
    const el = $("tokens");
    el.textContent = `🎟️ ${left} / ${cfg.dailyTokens} free tokens left today`;
    el.classList.toggle("low", left <= 2);
  }
  function showTokenPopup() {
    $("tokenTitle").textContent = cfg.tokenPopupTitle;
    $("tokenMsg").textContent = cfg.tokenPopupMessage;
    const reset = new Date(); reset.setHours(24, 0, 0, 0);
    const hrs = Math.max(1, Math.round((reset - Date.now()) / 3600000));
    $("tokenReset").textContent = `Your ${cfg.dailyTokens} tokens refill in about ${hrs} hour${hrs === 1 ? "" : "s"} (midnight).`;
    $("tokenModal").style.display = "flex";
  }
  $("closeModal").addEventListener("click", () => ($("tokenModal").style.display = "none"));
  $("tokenModal").addEventListener("click", (e) => {
    if (e.target === $("tokenModal")) $("tokenModal").style.display = "none";
  });
  $("shareBtn").addEventListener("click", async (e) => {
    const text = `Check your domain's SPF, DKIM, DMARC & MX free: ${location.href}`;
    if (navigator.share) { try { await navigator.share({ title: cfg.appName, text, url: location.href }); } catch (err) {} }
    else { await navigator.clipboard.writeText(text); e.target.textContent = "Link copied ✅"; }
  });
  renderTokens();

  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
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

  let running = false;
  const runQueue = [];
  const resultCache = new Map(); // domain+selector -> {at, data} 5-min cache
  async function run() {
    if (running) {
      if (runQueue.length < 3) {
        runQueue.push($("domain").value);
        $("go").textContent = `Queued (${runQueue.length}) ⏳`;
      }
      return;
    }
    running = true;
    try { await runOnce(); }
    finally {
      running = false;
      if (runQueue.length) { $("domain").value = runQueue.shift(); run(); }
    }
  }
  async function runOnce() {
    const raw = $("domain").value.trim();
    if (!raw) { $("domain").focus(); $("domain").style.borderColor = "#ef4444"; return; }
    const clean = window.EmailAuthChecker.cleanDomain(raw);
    if (!window.EmailAuthLog.validDomain(clean)) {
      $("domain").style.borderColor = "#ef4444";
      $("domain").focus();
      return;
    }
    const st = tokenState();
    if (st.left <= 0) { showTokenPopup(); return; }
    st.left -= 1; saveTokens(st);
    const selector = sel.value === "custom" ? ($("customSel").value.trim() || "auto") : sel.value;
    const btn = $("go");
    btn.disabled = true; btn.textContent = "Checking… 🔍";
    $("grid").innerHTML = ""; $("scorebar").style.display = "none"; $("actions").style.display = "none"; $("plan").style.display = "none";

    const cacheKey = clean + "|" + selector;
    const hit = resultCache.get(cacheKey);
    let domain, results;
    if (hit && Date.now() - hit.at < 5 * 60 * 1000) {
      ({ domain, results } = hit.data);
    } else {
      ({ domain, results } = await window.EmailAuthChecker.runAll(raw, selector));
      resultCache.set(cacheKey, { at: Date.now(), data: { domain, results } });
      if (resultCache.size > 50) resultCache.delete(resultCache.keys().next().value);
    }
    $("domain").value = domain;

    /* Cards, staggered kinetic entry */
    $("grid").innerHTML = results.map((r, i) => `
      <article class="card ${r.status}" style="animation-delay:${i * 0.14}s">
        <div class="top"><span class="label">${ICONS[r.id]} ${r.label}</span>
        <span class="badge ${r.status}">${r.status}</span></div>
        <h3>${esc(r.title)}</h3><p>${esc(r.detail)}</p>
        ${r.meter !== undefined ? `<div class="meter"><i data-w="${r.meter * 100}"></i></div>` : ""}
        ${r.record ? `<div class="record">${esc(r.record)}</div>` : ""}
        ${r.fixes && r.fixes.length ? `<div class="fixes"><h4>${r.status === "PASS" ? "💡 Keep it strong" : "🔧 How to improve"}</h4><ol>${r.fixes.map((f) => `<li>${esc(f)}</li>`).join("")}</ol></div>` : ""}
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

    const todo = results.filter((r) => r.status === "FAIL" || r.status === "WARN");
    $("plan").innerHTML = todo.length
      ? `<h2>🎯 Your improvement plan for ${esc(domain)}</h2><p>Do these in order — biggest impact first:</p><ol>` +
        todo.map((r) => `<li><b>${esc(r.label)}</b> — ${esc(r.title)}. ${r.fixes && r.fixes[0] ? esc(r.fixes[0]) : ""}</li>`).join("") +
        `</ol><p class="plan-note">Full step-by-step fixes are inside each card above. After changing DNS, wait 15–60 minutes and re-check.</p>`
      : `<h2>🎉 Nothing to improve</h2><p>${esc(domain)} passes every check. Re-check after adding any new sending tool, and rotate DKIM keys every 6–12 months.</p>`;
    $("plan").style.display = "block";

    window.EmailAuthLog.logCheck(domain, score, results);
    lastReport = `Email authentication report for ${domain}\n` +
      results.map((r) => `[${r.status}] ${r.label} — ${r.title}\n${r.detail}` +
        (r.record ? `\n${r.record}` : "") +
        (r.fixes && r.fixes.length ? `\nHow to improve:\n` + r.fixes.map((f, i) => `${i + 1}. ${f}`).join("\n") : "")).join("\n\n") +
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
  $("askBtn").addEventListener("click", async (e) => {
    try { await navigator.clipboard.writeText(lastReport); } catch (err) {}
    e.target.textContent = "Report copied — paste it to Muhammad 💬";
    window.open(cfg.askLinkedIn, "_blank", "noopener");
    setTimeout(() => (e.target.textContent = "💬 Ask Muhammad to fix this"), 3500);
  });
  $("againBtn").addEventListener("click", () => {
    $("domain").value = ""; $("domain").focus();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
})();
