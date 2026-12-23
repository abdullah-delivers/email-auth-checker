/* Email Auth Checker — UI wiring only. DNS logic: checker.js · Settings: config.js */
(function () {
  const cfg = window.APP_CONFIG;
  const $ = (id) => document.getElementById(id);
  let lastReport = "";

  /* Branding from config */
  document.title = cfg.appName;
  $("appName").textContent = cfg.appName;
  $("tagline").textContent = cfg.tagline;
  const fm=$("footerMsg"); if(fm) fm.textContent = cfg.footerMessage;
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



  /* ---- Tunes: tiny synth sounds, no audio files ---- */
  let audioCtx = null;
  let soundOn = localStorage.getItem("eac-sound") !== "off";
  function renderSoundBtn() { $("soundBtn").textContent = soundOn ? "🔊" : "🔇"; }
  renderSoundBtn();
  $("soundBtn").addEventListener("click", () => {
    soundOn = !soundOn;
    localStorage.setItem("eac-sound", soundOn ? "on" : "off");
    renderSoundBtn();
    if (soundOn) tune([660, 880], 0.09);
  });
  function tone(freq, at, dur, type, vol) {
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type || "sine"; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol || 0.12, at + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(audioCtx.destination);
    o.start(at); o.stop(at + dur + 0.05);
  }
  function tune(notes, step, type, vol) {
    if (!soundOn) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === "suspended") audioCtx.resume();
      const t0 = audioCtx.currentTime + 0.02;
      notes.forEach((f, i) => tone(f, t0 + i * (step || 0.11), 0.22, type, vol));
    } catch (e) {}
  }
  const SFX = {
    click: () => tune([520], 0.05, "triangle", 0.06),
    start: () => tune([392, 523, 659], 0.09, "triangle", 0.1),
    pass: () => tune([784, 1047], 0.1, "sine", 0.1),
    warn: () => tune([587, 494], 0.13, "triangle", 0.1),
    fail: () => tune([233, 175], 0.16, "sawtooth", 0.05),
    fanfare: (score) => tune(score >= 90 ? [523, 659, 784, 1047, 1319] :
      score >= 65 ? [523, 659, 784] : score >= 35 ? [440, 523] : [330, 262], 0.12, "triangle", 0.12),
    popup: () => tune([880, 880, 1175], 0.11, "sine", 0.09),
    copy: () => tune([988, 1319], 0.08, "sine", 0.09),
    queued: () => tune([440, 440], 0.12, "triangle", 0.07),
  };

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
    SFX.popup();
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
  const optOut = $("optOut");
  if (optOut) {
    optOut.checked = localStorage.getItem("eac-optout") === "1";
    optOut.addEventListener("change", () =>
      localStorage.setItem("eac-optout", optOut.checked ? "1" : "0"));
  }

  /* Server-side tokens: counted by the backend per visitor, so
     clearing browser cache cannot refill them. Falls back to the
     local count only if the backend is unreachable. */
  const backendBase = () => (cfg.logEndpoint || "").replace(/\/log$/, "");
  /* Owner mode: visit once with ?owner=YOUR_KEY and this browser
     is remembered as the owner — unlimited checks. */
  const ownerParam = new URLSearchParams(location.search).get("owner");
  if (ownerParam) {
    localStorage.setItem("eac-owner", ownerParam);
    history.replaceState(null, "", location.pathname);
  }
  const ownerHeaders = () => {
    const k = localStorage.getItem("eac-owner");
    return k ? { "x-owner-key": k } : {};
  };
  async function serverClaim() {
    if (!backendBase()) return null;
    try {
      const r = await fetch(backendBase() + "/claim", { method: "POST", headers: ownerHeaders() });
      if (!r.ok) return null;
      return await r.json();
    } catch (e) { return null; }
  }
  async function syncServerTokens() {
    if (!backendBase()) return;
    try {
      const r = await fetch(backendBase() + "/tokens", { headers: ownerHeaders() });
      if (!r.ok) return;
      const d = await r.json();
      if (d.owner) { $("tokens").textContent = "👑 Owner mode — unlimited checks"; $("tokens").classList.remove("low"); }
      else if (typeof d.left === "number") saveTokens({ day: todayKey(), left: d.left });
    } catch (e) {}
  }
  syncServerTokens();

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
        runQueue.push($("domain").value); SFX.queued();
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
    SFX.start();
    const claim = await serverClaim();
    if (claim) {
      if (claim.owner) { $("tokens").textContent = "👑 Owner mode — unlimited checks"; }
      else saveTokens({ day: todayKey(), left: claim.left });
      if (!claim.allowed) { showTokenPopup(); return; }
    } else {
      const st = tokenState();
      if (st.left <= 0) { showTokenPopup(); return; }
      st.left -= 1; saveTokens(st);
    }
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
        <span class="badge ${r.status}">${r.status} · ${r.points ?? ""}/25</span></div>
        <h3>${esc(r.title)}</h3><p>${esc(r.detail)}</p>
        ${r.meter !== undefined ? `<div class="meter"><i data-w="${r.meter * 100}"></i></div>` : ""}
        ${r.record ? `<div class="record">${esc(r.record)}</div>` : ""}
        ${r.fixes && r.fixes.length ? `<div class="fixes"><h4>${r.status === "PASS" ? "💡 Keep it strong" : "🔧 How to improve"}</h4><ol>${r.fixes.map((f) => `<li>${esc(f)}</li>`).join("")}</ol></div>` : ""}
      </article>`).join("");
    results.forEach((r, i) => setTimeout(() =>
      (r.status === "PASS" ? SFX.pass : r.status === "WARN" ? SFX.warn : SFX.fail)(), i * 140 + 120));
    requestAnimationFrame(() => {
      document.querySelectorAll(".card").forEach((c) => c.classList.add("show"));
      document.querySelectorAll(".meter i").forEach((m) => (m.style.width = m.dataset.w + "%"));
    });

    /* Score ring count-up */
    const score = Math.min(100, results.reduce((n, r) => n + (r.points ?? POINTS[r.status] ?? 0), 0));
    const [head, sub] = verdictFor(score);
    const grade = score >= 90 ? "A" : score >= 80 ? "B" : score >= 65 ? "C" : score >= 50 ? "D" : "F";
    $("verdictHead").textContent = `${domain} — Grade ${grade} · ${head}`;
    $("verdictSub").textContent = sub;
    $("scorebar").style.display = "flex";
    const ring = $("ringVal"), num = $("scoreNum");
    ring.style.strokeDashoffset = 264 - (264 * score) / 100;
    let shown = 0;
    const tick = setInterval(() => {
      shown = Math.min(score, shown + 2);
      num.textContent = shown;
      if (shown >= score) { clearInterval(tick); SFX.fanfare(score); }
    }, 22);

    const todo = results.filter((r) => r.status === "FAIL" || r.status === "WARN");
    const polish = results.filter((r) => r.status === "PASS" && (r.points ?? 25) < 25 &&
      r.fixes && r.fixes[0] && !r.fixes[0].startsWith("Nothing to fix"));
    $("plan").innerHTML = todo.length
      ? `<h2>🎯 Your improvement plan for ${esc(domain)}</h2><p>Do these in order — biggest impact first:</p><ol>` +
        todo.map((r) => `<li><b>${esc(r.label)}</b> — ${esc(r.title)}. ${r.fixes && r.fixes[0] ? esc(r.fixes[0]) : ""}</li>`).join("") +
        `</ol><p class="plan-note">Full step-by-step fixes are inside each card above. After changing DNS, wait 15–60 minutes and re-check.</p>`
      : polish.length
      ? `<h2>✨ Almost perfect — polish to reach 100</h2><p>${esc(domain)} passes every check at ${score}/100. The last points are here:</p><ol>` +
        polish.map((r) => `<li><b>${esc(r.label)}</b> (${r.points}/25) — ${esc(r.fixes[0])}</li>`).join("") +
        `</ol>`
      : `<h2>🎉 Nothing to improve</h2><p>${esc(domain)} scores a perfect 100. Re-check after adding any new sending tool, and rotate DKIM keys every 6–12 months.</p>`;
    $("plan").style.display = "block";

    lastDomain = domain;
    window.EmailAuthLog.logCheck(domain, score, results);
    window.EmailAuthChecker.checkBlacklists(domain).then((lists) => {
      const listed = lists.filter((l) => l.status === "LISTED");
      $("blacklist").innerHTML = `<h2>🚫 Blacklist check for ${esc(domain)}</h2>` +
        (listed.length
          ? `<p><b>Listed on ${listed.length} blacklist(s)</b> — receivers may reject or spam-folder this domain's mail.</p>`
          : `<p>Clean on the major domain blacklists. ✅</p>`) +
        lists.map((l) => `<div class="hrow"><b>${esc(l.name)}</b><span>` +
          `<span class="${l.status === "CLEAN" ? "ok" : l.status === "LISTED" ? "bad" : "warn"}">` +
          `${l.status === "CLEAN" ? "CLEAN ✅" : l.status === "LISTED" ? "LISTED ❌" : "UNKNOWN ⚠️"}</span>` +
          `<br>${esc(l.detail)}</span></div>`).join("");
      $("blacklist").style.display = "block";
      if (listed.length) SFX.fail();
    }).catch(() => {});
    window.EmailAuthChecker.advancedChecks(domain).then((adv) => {
      const el = document.createElement("section");
      el.className = "plan";
      el.innerHTML = "<h2>🔐 Advanced records</h2>" + adv.map((a) =>
        `<p><b>${a.found ? "✅" : "⚪"} ${esc(a.name)}</b> — ${esc(a.note)}</p>` +
        (a.record ? `<div class="record">${esc(a.record)}</div>` : "")).join("");
      $("grid").after(el);
    }).catch(() => {});
    window.EmailAuthChecker.domainInfo(domain).then((info) => {
      const age = info.registered
        ? Math.max(0, Math.round((Date.now() - new Date(info.registered)) / 86400000)) : null;
      const row = (k, v) => v ? `<div class="hrow"><b>${k}</b><span>${esc(v)}</span></div>` : "";
      $("domaininfo").innerHTML = `<h2>🌐 Domain info for ${esc(domain)}</h2>` +
        row("DNS host", info.dnsHost) +
        row("Nameservers", info.nameservers.join(", ")) +
        row("Registrar", info.registrar) +
        row("Owner", info.owner || "Privacy-protected (registrar hides owner details)") +
        row("Registered", info.registered + (age !== null ? ` (${age} days old)` : "")) +
        row("Expires", info.expires);
      $("domaininfo").style.display = "block";
    }).catch(() => {});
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
    await navigator.clipboard.writeText(lastReport); SFX.copy();
    e.target.textContent = "Copied ✅";
    setTimeout(() => (e.target.textContent = "📋 Copy report"), 1800);
  });
  $("askBtn").addEventListener("click", async (e) => {
    try { await navigator.clipboard.writeText(lastReport); } catch (err) {} SFX.copy();
    e.target.textContent = "Report copied — paste it to Muhammad 💬";
    window.open(cfg.askLinkedIn, "_blank", "noopener");
    setTimeout(() => (e.target.textContent = "💬 Ask Muhammad to fix this"), 3500);
  });
  let lastDomain = "";
  $("shareReportBtn").addEventListener("click", async (e) => {
    const link = location.origin + location.pathname + "?d=" + encodeURIComponent(lastDomain);
    try { await navigator.clipboard.writeText(link); } catch (err) {}
    SFX.copy();
    e.target.textContent = "Report link copied 🔗";
    setTimeout(() => (e.target.textContent = "🔗 Share report link"), 2000);
  });
  $("printBtn").addEventListener("click", () => { SFX.click(); window.print(); });



  /* ---- Appearance: design, light/dark, brightness ---- */
  const savedDesign = localStorage.getItem("eac-design") || "navy";
  const savedLight = localStorage.getItem("eac-light") === "1";
  const savedBright = localStorage.getItem("eac-bright") || "100";
  function applyAppearance() {
    document.body.dataset.design = localStorage.getItem("eac-design") || "navy";
    document.body.classList.toggle("light", localStorage.getItem("eac-light") === "1");
    const b = localStorage.getItem("eac-bright") || "100";
    document.body.style.setProperty("--bright", b / 100);
    $("themeToggle").textContent = document.body.classList.contains("light") ? "☀️" : "🌙";
    $("brightness").value = b;
    $("brightnessVal").textContent = b + "%";
    document.querySelectorAll(".design").forEach((d) =>
      d.classList.toggle("active", d.dataset.design === document.body.dataset.design));
  }
  $("themeToggle").addEventListener("click", () => {
    localStorage.setItem("eac-light", document.body.classList.contains("light") ? "0" : "1");
    applyAppearance(); SFX.click();
  });
  $("settingsBtn").addEventListener("click", () => {
    const p = $("settingsPanel");
    p.style.display = p.style.display === "none" ? "block" : "none";
    SFX.click();
  });
  document.querySelectorAll(".design").forEach((d) =>
    d.addEventListener("click", () => {
      localStorage.setItem("eac-design", d.dataset.design);
      applyAppearance(); SFX.copy();
    }));
  $("brightness").addEventListener("input", (e) => {
    localStorage.setItem("eac-bright", e.target.value);
    applyAppearance();
  });
  applyAppearance();

  /* ---- Bulk check: max 10 domains, 1 token each ---- */
  function setMode(bulk) {
    $("modeSingle").classList.toggle("active", !bulk);
    $("modeBulk").classList.toggle("active", bulk);
    $("singleRow").style.display = bulk ? "none" : "flex";
    $("bulkBox").style.display = bulk ? "block" : "none";
    SFX.click();
  }
  $("modeSingle").addEventListener("click", () => setMode(false));
  $("modeBulk").addEventListener("click", () => setMode(true));
  $("bulkFile").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    $("bulkInput").value = await f.text();
    SFX.copy();
  });
  function parseDomains(text) {
    const seen = new Set(), out = [];
    for (const tok of String(text).split(/[\s,;]+/)) {
      const d = window.EmailAuthChecker.cleanDomain(tok.replace(/^"|"$/g, ""));
      if (d && window.EmailAuthLog.validDomain(d) && !seen.has(d)) {
        seen.add(d); out.push(d);
      }
    }
    return out;
  }
  $("bulkGo").addEventListener("click", async () => {
    const domains = parseDomains($("bulkInput").value);
    const box = $("bulkResults");
    if (!domains.length) { box.innerHTML = "<p class='hint'>Paste at least one valid domain first.</p>"; return; }
    const isOwner = !!localStorage.getItem("eac-owner");
    const capped = isOwner ? domains : domains.slice(0, 10);
    const over = domains.length - capped.length;
    SFX.start();
    $("bulkGo").disabled = true;
    box.innerHTML = `<p class="hint">Checking ${capped.length} domain(s)…</p>`;
    const rows = [];
    for (const d of capped) {
      const claim = await serverClaim();
      if (claim && !claim.allowed) {
        saveTokens({ day: todayKey(), left: 0 });
        rows.push({ d, blocked: true });
        break;
      }
      if (claim && !claim.owner) saveTokens({ day: todayKey(), left: claim.left });
      if (!claim) {
        const st = tokenState();
        if (st.left <= 0) { rows.push({ d, blocked: true }); break; }
        st.left -= 1; saveTokens(st);
      }
      try {
        const { results } = await window.EmailAuthChecker.runAll(d, "auto");
        const score = Math.min(100, results.reduce((n, r) =>
          n + (r.points ?? POINTS[r.status] ?? 0), 0));
        const issues = results.filter((r) => r.status !== "PASS")
          .map((r) => `${r.label} ${r.status}`).join(", ") || "All pass";
        const lists = await window.EmailAuthChecker.checkBlacklists(d);
        const [info, adv] = await Promise.all([
          window.EmailAuthChecker.domainInfo(d).catch(()=>({})),
          window.EmailAuthChecker.advancedChecks(d).catch(()=>[]),
        ]);
        const listed = lists.filter((l) => l.status === "LISTED").map((l) => l.name);
        window.EmailAuthLog.logCheck(d, score, results);
        rows.push({ d, score, issues, listed, results, info, adv });
      } catch (e) { rows.push({ d, error: true }); }
      box.innerHTML = `<p class="hint">Checked ${rows.length} / ${capped.length}…</p>`;
    }
    $("bulkGo").disabled = false;
    const done = rows.filter((r) => r.score !== undefined);
    const avg = done.length ? Math.round(done.reduce((n, r) => n + r.score, 0) / done.length) : 0;
    box.innerHTML =
      (over > 0 ? `<p class="hint">⚠️ ${over} extra domain(s) skipped — bulk limit is 10 per run (owner mode: unlimited).</p>` : "") +
      `<div style="overflow-x:auto"><table class="bulk-table"><tr><th>Domain</th><th>Score</th><th>Grade</th><th>SPF</th><th>DKIM</th><th>DMARC</th><th>MX</th><th>Registrar</th><th>Owner</th><th>DNS host</th><th>Registered</th><th>Domain age</th><th>Expires</th><th>Nameservers</th><th>BIMI</th><th>MTA-STS</th><th>TLS-RPT</th><th>Issues</th><th>Blacklist</th></tr>` +
      rows.map((r) => {
        if (r.blocked) return `<tr><td>${esc(r.d)}</td><td colspan="18">🎟️ Out of tokens — come back tomorrow</td></tr>`;
        if (r.error) return `<tr><td>${esc(r.d)}</td><td colspan="18">Check failed — try again</td></tr>`;
        const cell = (id) => { const x = (r.results||[]).find((y)=>y.id===id); return x ? `${x.status} (${x.points ?? POINTS[x.status] ?? 0}/25)` : "—"; };
        const grade = r.score>=90?"A":r.score>=80?"B":r.score>=65?"C":r.score>=50?"D":"F";
        return `<tr><td><a href="?d=${encodeURIComponent(r.d)}">${esc(r.d)}</a></td>` +
          `<td><b>${r.score}/100</b></td><td><b>${grade}</b></td>` +
          `<td>${esc(cell("spf"))}</td><td>${esc(cell("dkim"))}</td><td>${esc(cell("dmarc"))}</td><td>${esc(cell("mx"))}</td>` +
          `<td>${esc((r.info||{}).registrar||"—")}</td><td>${esc((r.info||{}).owner||"Privacy-protected")}</td><td>${esc((r.info||{}).dnsHost||"—")}</td>` +
          `<td>${esc((r.info||{}).registered||"—")}</td><td>${(r.info||{}).registered ? Math.max(0, Math.round((Date.now() - new Date(r.info.registered)) / 86400000)) + " days" : "—"}</td><td>${esc((r.info||{}).expires||"—")}</td>` +
          `<td>${esc(((r.info||{}).nameservers||[]).join(", ")||"—")}</td>` +
          `<td>${(r.adv||[]).find(a=>a.name==="BIMI")?.found?"✅":"⚪"}</td><td>${(r.adv||[]).find(a=>a.name==="MTA-STS")?.found?"✅":"⚪"}</td><td>${(r.adv||[]).find(a=>a.name==="TLS-RPT")?.found?"✅":"⚪"}</td>` +
          `<td>${esc(r.issues)}</td>` +
          `<td>${r.listed.length ? "🚫 " + esc(r.listed.join(", ")) : "Clean ✅"}</td></tr>`;
      }).join("") +
      `</table></div>` +
      (done.length ? `<p><button class="go" id="bulkCsv">⬇ Export full CSV (all settings)</button></p>` : "") +
      (done.length ? `<p class="hint">Average score: <b>${avg}/100</b> across ${done.length} domain(s). Click a domain for its full report.</p>` : "") +
      `<div class="bulk-cta"><b>Need the full audit?</b><br>` +
      `Muhammad Abdullah Khan can audit and fix your complete domain list — SPF, DKIM, DMARC, blacklists and warmup.` +
      `<br><a href="${cfg.askFiverr}" target="_blank" rel="noopener">Hire on Fiverr</a>` +
      `<a href="${cfg.askLinkedIn}" target="_blank" rel="noopener">Contact on LinkedIn</a></div>`;
    const csvBtn = $("bulkCsv");
    if (csvBtn) csvBtn.addEventListener("click", () => {
      const head = ["domain","score","grade","spf_status","spf_points","spf_record","dkim_status","dkim_points","dkim_record","dmarc_status","dmarc_points","dmarc_record","mx_status","mx_points","mx_record","registrar","owner","dns_host","registered","domain_age_days","expires","nameservers","bimi","bimi_record","mta_sts","mta_sts_record","tls_rpt","tls_rpt_record","issues","blacklist"];
      const q = (v) => '"' + String(v ?? "").replace(/"/g,'""') + '"';
      const lines = [head.join(",")].concat(done.map((r)=>{
        const g=(id)=> (r.results||[]).find((y)=>y.id===id)||{};
        const grade=r.score>=90?"A":r.score>=80?"B":r.score>=65?"C":r.score>=50?"D":"F";
        return [r.d,r.score,grade,g("spf").status,g("spf").points,g("spf").record,g("dkim").status,g("dkim").points,g("dkim").record,g("dmarc").status,g("dmarc").points,g("dmarc").record,g("mx").status,g("mx").points,g("mx").record,(r.info||{}).registrar,(r.info||{}).owner||"Privacy-protected",(r.info||{}).dnsHost,(r.info||{}).registered,(r.info||{}).registered?Math.max(0,Math.round((Date.now()-new Date(r.info.registered))/86400000)):"",(r.info||{}).expires,((r.info||{}).nameservers||[]).join("; "),(r.adv||[]).find(a=>a.name==="BIMI")?.found?"yes":"no",(r.adv||[]).find(a=>a.name==="BIMI")?.record||"",(r.adv||[]).find(a=>a.name==="MTA-STS")?.found?"yes":"no",(r.adv||[]).find(a=>a.name==="MTA-STS")?.record||"",(r.adv||[]).find(a=>a.name==="TLS-RPT")?.found?"yes":"no",(r.adv||[]).find(a=>a.name==="TLS-RPT")?.record||"",r.issues,r.listed.length?r.listed.join("; "):"Clean"].map(q).join(",");
      }));
      const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([lines.join("\n")],{type:"text/csv"}));a.download="email-auth-bulk-report.csv";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);SFX.copy();
    });
    SFX.fanfare(avg);
  });


  /* ---- DMARC XML report reader (local only) ---- */
  async function readDmarcText() {
    const f = $("dmarcFile").files[0];
    if (f) {
      if (f.name.endsWith(".gz") && window.DecompressionStream) {
        const stream = f.stream().pipeThrough(new DecompressionStream("gzip"));
        return await new Response(stream).text();
      }
      return await f.text();
    }
    return $("dmarcXml").value;
  }
  $("dmarcGo").addEventListener("click", async () => {
    const out = $("dmarcOut");
    try {
      const text = await readDmarcText();
      const doc = new DOMParser().parseFromString(text, "text/xml");
      if (doc.querySelector("parsererror")) throw new Error("bad xml");
      const get = (el, tag) => el.querySelector(tag)?.textContent?.trim() || "";
      const org = get(doc, "org_name"), dom = get(doc, "policy_published > domain");
      const pol = get(doc, "policy_published > p");
      const rows = [...doc.querySelectorAll("record")].map((r) => ({
        ip: get(r, "source_ip"), count: Number(get(r, "count")) || 0,
        disp: get(r, "disposition"), dkim: get(r, "policy_evaluated > dkim"),
        spf: get(r, "policy_evaluated > spf"), from: get(r, "header_from"),
      })).sort((a, b) => b.count - a.count);
      if (!rows.length) throw new Error("no records");
      const total = rows.reduce((n, r) => n + r.count, 0);
      const pass = rows.filter((r) => r.dkim === "pass" || r.spf === "pass")
        .reduce((n, r) => n + r.count, 0);
      out.innerHTML =
        `<p class="hint">Report from <b>${esc(org)}</b> for <b>${esc(dom)}</b> (policy p=${esc(pol)}): ` +
        `<b>${total}</b> messages, <b>${total ? Math.round(pass / total * 100) : 0}%</b> passed DMARC alignment.</p>` +
        `<table class="bulk-table"><tr><th>Source IP</th><th>Messages</th><th>DKIM</th><th>SPF</th><th>Disposition</th></tr>` +
        rows.map((r) => `<tr><td>${esc(r.ip)}</td><td>${r.count}</td>` +
          `<td>${r.dkim === "pass" ? "✅ pass" : "❌ " + esc(r.dkim)}</td>` +
          `<td>${r.spf === "pass" ? "✅ pass" : "❌ " + esc(r.spf)}</td>` +
          `<td>${esc(r.disp)}</td></tr>`).join("") + "</table>" +
        `<p class="hint">Failing sources you don't recognise may be spoofing your domain. Failing sources you DO recognise need SPF/DKIM alignment fixed before moving to p=reject.</p>`;
      SFX.fanfare(total ? Math.round(pass / total * 100) : 50);
    } catch (e) {
      out.innerHTML = "<p class='hint'>Couldn't read that — paste a valid DMARC aggregate XML report (or upload the .xml / .xml.gz file from your rua inbox).</p>";
    }
  });

  /* Header analyzer */
  $("headerBtn").addEventListener("click", () => {
    const raw = $("headerInput").value.trim();
    if (!raw) { $("headerInput").focus(); return; }
    SFX.start();
    const { rows, score } = window.EmailHeaderAnalyzer.analyze(raw);
    $("headerResults").innerHTML =
      `<div class="hrow"><b>Verdict</b><span class="${score === 3 ? "ok" : score ? "warn" : "bad"}">` +
      `${score}/3 authentication checks passed</span></div>` +
      rows.map((r) => `<div class="hrow"><b>${esc(r.name)}</b><span>` +
        `<span class="${r.cls}">${esc(r.label)}</span><br>${esc(r.detail)}</span></div>`).join("");
    (score === 3 ? SFX.fanfare : SFX.warn)(score * 33);
  });

  /* Shared report link: ?d=domain auto-runs the check */
  const sharedDomain = new URLSearchParams(location.search).get("d");
  if (sharedDomain && window.EmailAuthLog.validDomain(
      window.EmailAuthChecker.cleanDomain(sharedDomain))) {
    $("domain").value = sharedDomain;
    setTimeout(run, 400);
  }

  $("againBtn").addEventListener("click", () => {
    $("domain").value = ""; $("domain").focus();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
})();
