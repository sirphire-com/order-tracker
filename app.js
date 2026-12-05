/* Sirphire Order Tracker - basic version */
(function () {
  "use strict";
  const CFG = window.APP_CONFIG || {};
  const $app = document.getElementById("app");
  const $nav = document.getElementById("nav");
  const $toast = document.getElementById("toast");
  const $modal = document.getElementById("modal");
  const $print = document.getElementById("print-area");

  // ---------- helpers ----------
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} },
  };
  function fmtTime(t) {
    if (!t) return "";
    const d = new Date(t);
    return d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  }
  function ago(t) {
    if (!t) return "";
    const m = Math.floor((Date.now() - new Date(t).getTime()) / 60000);
    if (m < 1) return "abhi";
    if (m < 60) return m + " min";
    const h = Math.floor(m / 60);
    if (h < 24) return h + " ghante";
    return Math.floor(h / 24) + " din " + (h % 24) + " ghante";
  }
  let toastTimer;
  function toast(msg) {
    $toast.textContent = msg; $toast.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => ($toast.hidden = true), 2600);
  }
  let audioCtx;
  function beep(kind) {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const tones = kind === "ok" ? [[880, 0.12]] : kind === "warn" ? [[520, 0.12], [520, 0.12]] : [[200, 0.35]];
      let t = audioCtx.currentTime;
      tones.forEach(([f, d]) => {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.frequency.value = f; o.connect(g); g.connect(audioCtx.destination);
        g.gain.setValueAtTime(0.25, t); o.start(t); o.stop(t + d); t += d + 0.08;
      });
      if (navigator.vibrate) navigator.vibrate(kind === "ok" ? 80 : kind === "warn" ? [80, 60, 80] : 300);
    } catch (e) {}
  }

  async function rpc(fn, args) {
    if (!CFG.SUPABASE_URL || CFG.SUPABASE_URL.includes("YOUR-PROJECT")) {
      throw new Error("config.js me Supabase URL aur key daalo");
    }
    const headers = { "Content-Type": "application/json", apikey: CFG.SUPABASE_ANON_KEY };
    if (/^eyJ/.test(CFG.SUPABASE_ANON_KEY)) headers.Authorization = "Bearer " + CFG.SUPABASE_ANON_KEY;
    let res;
    try {
      res = await fetch(CFG.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1/rpc/" + fn, {
        method: "POST", headers, body: JSON.stringify(args || {}),
      });
    } catch (e) { throw new Error("Internet nahi hai ya server tak nahi pahunch paaye"); }
    const txt = await res.text();
    let data = null;
    try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = txt; }
    if (!res.ok) {
      const msg = (data && data.message) || "Kuch gadbad hui (" + res.status + ")";
      if (msg.indexOf("LOGIN_REQUIRED") >= 0) { doLogout(true); throw new Error("Dobara login karo"); }
      throw new Error(msg);
    }
    return data;
  }

  // ---------- session ----------
  let session = store.get("session"); // {token, user}
  const T = () => session && session.token;
  function setSession(s) { session = s; store.set("session", s); }
  function doLogout(silent) {
    if (session && !silent) rpc("logout", { p_token: T() }).catch(() => {});
    session = null; store.del("session"); stopCam();
    lastResult = null; batchList = []; store.del("batchList"); batchSession = null; batchData = null; store.del("batchSession"); mode = "single";
    location.hash = "#login"; render();
  }

  // ---------- nav ----------
  const ICONS = {
    scan: '<path d="M3 7V4h3M21 7V4h-3M3 17v3h3M21 17v3h-3M7 12h10"/>',
    dash: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4-4"/>',
    admin: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  };
  function tabsFor(u) {
    const t = [["scan", "Scan"]];
    if (u.role === "admin" || u.role === "supervisor") t.push(["dash", "Dashboard"]);
    t.push(["search", "Search"]);
    if (u.role === "admin") t.push(["admin", "Admin"]);
    return t;
  }
  function renderNav(view) {
    if (!session) { $nav.hidden = true; return; }
    $nav.hidden = false;
    $nav.innerHTML = tabsFor(session.user).map(([k, l]) =>
      `<a href="#${k}" class="${k === view ? "on" : ""}"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${ICONS[k]}</svg>${l}</a>`
    ).join("");
  }

  // ---------- router ----------
  let refreshTimer;
  async function render() {
    clearInterval(refreshTimer);
    let view = (location.hash || "#scan").slice(1);
    if (!session) {
      stopCam(); renderNav(null);
      let needs = false;
      try { needs = await rpc("needs_setup"); } catch (e) { return showError(e); }
      return needs ? viewSetup() : viewLogin();
    }
    const allowed = tabsFor(session.user).map((t) => t[0]);
    if (!allowed.includes(view)) view = "scan";
    if (view !== "scan") stopCam();
    renderNav(view);
    if (view === "scan") return viewScan();
    if (view === "dash") return viewDash();
    if (view === "search") return viewSearch();
    if (view === "admin") return viewAdmin();
  }
  window.addEventListener("hashchange", render);
  function showError(e) {
    $app.innerHTML = `<div class="card" style="margin-top:20px"><b>Error</b><p class="muted">${esc(e.message)}</p>
      <button onclick="location.reload()">Dobara try karo</button></div>`;
  }

  // ---------- setup / login ----------
  function viewSetup() {
    $app.innerHTML = `
      <h1 style="margin-top:20px">Pehli baar setup</h1>
      <p class="muted">Master admin (aap) ka account banao. Ye sirf ek baar hoga.</p>
      <form id="f" class="card">
        <label for="n">Naam</label><input id="n" required>
        <label for="p">Mobile number</label><input id="p" inputmode="numeric" required>
        <label for="pin">PIN (4-6 digit)</label><input id="pin" type="password" inputmode="numeric" required>
        <div style="height:14px"></div><button class="primary big">Admin account banao</button>
      </form>`;
    document.getElementById("f").onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        const r = await rpc("setup_admin", { p_name: val("n"), p_phone: val("p"), p_pin: val("pin") });
        setSession(r); location.hash = "#admin"; render();
      } catch (e) { toast(e.message); }
    };
  }
  function viewLogin() {
    $app.innerHTML = `
      <div style="text-align:center;margin:40px 0 20px"><img src="icon.svg" width="64" height="64" alt="">
      <h1 style="margin-top:10px">Sirphire Order Tracker</h1></div>
      <form id="f" class="card">
        <label for="p">Mobile number</label><input id="p" inputmode="numeric" autocomplete="username" required>
        <label for="pin">PIN</label><input id="pin" type="password" inputmode="numeric" autocomplete="current-password" required>
        <div style="height:14px"></div><button class="primary big">Login</button>
      </form>`;
    document.getElementById("f").onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        const r = await rpc("login", { p_phone: val("p"), p_pin: val("pin") });
        setSession(r); location.hash = "#scan"; render();
      } catch (e) { toast(e.message); }
    };
  }
  const val = (id) => document.getElementById(id).value.trim();

  // ---------- scan ----------
  let qr = null, busy = false, lastCode = "", lastAt = 0;
  let mode = "single";            // single | batch
  let batchList = store.get("batchList") || [];
  let lastResult = null;
  let batchSession = store.get("batchSession") || null; // jo batch abhi receive ho raha hai
  let batchData = null;

  async function viewScan() {
    stopCam();
    try { session.user = await rpc("me", { p_token: T() }); setSession(session); } catch (e) { return showError(e); }
    const u = session.user;
    $app.innerHTML = `
      <div class="row between">
        <div><div class="muted">Namaste,</div><h1>${esc(u.name)}</h1></div>
        <div style="text-align:right">
          ${u.stage_name ? `<span class="chip">Stage ${esc(u.stage_position)} · ${esc(u.stage_name)}</span>` : `<span class="chip gray">Koi stage nahi</span>`}
          <div><button class="link" id="logout">Logout</button></div>
        </div>
      </div>
      ${u.stage_id ? "" : `<div class="alert amber">Aapko koi stage assign nahi hai, isliye scan nahi hoga. ${u.role === "admin" ? "Admin > Users me apna stage set karo." : "Admin se bolo."}</div>`}
      <div class="seg" style="margin-top:14px">
        <button id="m1" class="${mode === "single" ? "on" : ""}">Ek-ek order</button>
        <button id="m2" class="${mode === "batch" ? "on" : ""}">Batch banao</button>
      </div>
      <p class="muted" style="margin:8px 2px">${mode === "single"
        ? (batchSession ? "Batch " + esc(batchSession) + " khula hai: is batch ke labels scan karo." : "Order ka barcode ya batch slip scan karo. Order aapke naam ho jayega.")
        : "Tray ke saare orders scan karo, phir 'Batch banao' dabao aur slip print karke tray pe lagao."}</p>
      <div id="reader"><div class="cam-off"><button class="primary" id="camBtn">Camera chalu karo</button></div></div>
      <form id="mf" class="row" style="margin-top:10px">
        <label for="mcode" style="position:absolute;left:-9999px">Order ID ya AWB</label>
        <input id="mcode" placeholder="Ya order ID / AWB type karo" autocomplete="off" class="grow">
        <button class="primary">${mode === "single" ? "Le liya" : "Add"}</button>
      </form>
      <div id="prio"></div>
      <div id="res"></div>
      <div id="batchBox"></div>
      <div id="sum"></div>`;
    document.getElementById("logout").onclick = () => doLogout();
    document.getElementById("m1").onclick = () => { mode = "single"; viewScan(); };
    document.getElementById("m2").onclick = () => { mode = "batch"; viewScan(); };
    document.getElementById("camBtn").onclick = startCam;
    document.getElementById("mf").onsubmit = (ev) => {
      ev.preventDefault();
      const c = val("mcode"); if (!c) return;
      document.getElementById("mcode").value = "";
      handleCode(c, true);
    };
    if (store.get("camOn")) startCam();
    renderLastResult(); renderBatchBox(); loadSummary();
    if (mode === "single" && batchSession) refreshBatch();
  }

  async function startCam() {
    if (!window.Html5Qrcode) return toast("Scanner load nahi hua, internet check karo");
    if (qr) return;
    const el = document.getElementById("reader"); if (!el) return;
    el.innerHTML = "";
    const F = window.Html5QrcodeSupportedFormats;
    try {
      qr = new Html5Qrcode("reader", {
        verbose: false,
        formatsToSupport: [F.CODE_128, F.CODE_39, F.CODE_93, F.EAN_13, F.EAN_8, F.UPC_A, F.ITF, F.CODABAR, F.QR_CODE],
        experimentalFeatures: { useBarCodeDetectorIfSupported: true },
      });
      await qr.start({ facingMode: "environment" },
        { fps: 15, qrbox: (w, h) => ({ width: Math.floor(w * 0.9), height: Math.floor(Math.min(h * 0.6, 160)) }) },
        (text) => handleCode(text, false), () => {});
      store.set("camOn", true);
    } catch (e) {
      qr = null; store.set("camOn", false);
      el.innerHTML = `<div class="cam-off" style="flex-direction:column;gap:8px;color:#fff;padding:16px;text-align:center">
        Camera nahi khula. Browser me camera permission do (HTTPS link pe hi chalega).
        <button class="primary" id="camBtn">Dobara try karo</button></div>`;
      document.getElementById("camBtn").onclick = startCam;
    }
  }
  function stopCam() {
    if (!qr) return;
    const q = qr; qr = null;
    q.stop().then(() => q.clear()).catch(() => {});
  }

  async function handleCode(raw, manual) {
    const code = String(raw).trim().toUpperCase();
    if (!code) return;
    const now = Date.now();
    if (!manual && code === lastCode && now - lastAt < 3000) return; // same barcode baar baar na pade
    lastCode = code; lastAt = now;
    if (busy) return;

    // --- Batch banao mode: label list me jodo (pehle check karo ki is stage pe pehle scan to nahi hua) ---
    if (mode === "batch") {
      if (code.startsWith("B-")) {
        // Batch slip scan hui: receive mode me chale jao
        mode = "single"; batchSession = code; store.set("batchSession", code); batchData = null;
        lastResult = null; beep("ok"); viewScan(); return;
      }
      if (batchList.includes(code)) { beep("err"); toast(code + " is list me pehle se hai, dobara add nahi hua"); return; }
      busy = true;
      try {
        const c = await rpc("batch_precheck", { p_token: T(), p_code: code });
        if (c.status === "blocked") { beep("err"); lastResult = { type: "error", code, message: c.message }; renderLastResult(); return; }
      } catch (e) { beep("err"); toast(e.message); return; }
      finally { busy = false; }
      lastResult = null; renderLastResult();
      batchList.unshift(code); store.set("batchList", batchList); beep("ok");
      renderBatchBox(); return;
    }

    busy = true;
    try {
      if (code.startsWith("B-")) {
        // Batch slip: batch kholo, orders apne aap aage nahi jaate
        const r = await rpc("scan", { p_token: T(), p_code: code });
        batchSession = r.code; store.set("batchSession", batchSession);
        batchData = r; lastResult = null; beep("ok");
        renderLastResult(); renderBatchSession(); setHint();
        return;
      }
      const r = batchSession
        ? await rpc("batch_scan", { p_token: T(), p_batch_code: batchSession, p_code: code })
        : await rpc("scan", { p_token: T(), p_code: code });
      lastResult = r;
      beep(r.status === "ok" ? "ok" : r.status === "warn" ? "warn" : "err");
    } catch (e) {
      lastResult = { type: "error", message: e.message, code };
      beep("err");
    } finally { busy = false; }
    renderLastResult(); loadSummary();
    if (batchSession) refreshBatch();
  }

  function setHint() {
    const p = document.querySelector("#app > p.muted");
    if (p && mode === "single") p.textContent = batchSession
      ? "Batch " + batchSession + " khula hai: is batch ke labels scan karo."
      : "Order ka barcode ya batch slip scan karo. Order aapke naam ho jayega.";
  }

  // Code ke aakhri 4 digit bade dikhao, taaki tray me label jaldi mil jaye
  function lastDigits(code) {
    const c = String(code || "");
    return `<span class="muted">${esc(c.slice(0, -4))}</span><span class="last4">${esc(c.slice(-4))}</span>`;
  }

  function remarksHtml(list) {
    if (!list || !list.length) return "";
    return `<div class="remarks">${list.map((r) => `<div>
        <div><b>${esc(r.person || "")}</b> <span class="muted">${esc(r.stage || "")} · ${esc(fmtTime(r.created_at))}${r.batch ? " · " + esc(r.batch) : ""}</span></div>
        <div>${esc(r.text)}</div></div>`).join("")}</div>`;
  }
  function remarkForm(code, placeholder) {
    return `<form class="row remark-form" data-code="${esc(code)}" style="margin-top:8px">
        <label style="position:absolute;left:-9999px" for="rm-${esc(code)}">Remark</label>
        <input id="rm-${esc(code)}" class="grow" maxlength="500" placeholder="${esc(placeholder || "Agle stage ke liye remark likho…")}">
        <button class="primary">Bhejo</button></form>`;
  }
  function bindRemarkForms(root, after) {
    root.querySelectorAll(".remark-form").forEach((f) => f.onsubmit = async (ev) => {
      ev.preventDefault();
      const inp = f.querySelector("input"); const text = inp.value.trim(); if (!text) return;
      try {
        await rpc("add_remark", { p_token: T(), p_code: f.dataset.code, p_text: text });
        toast("Remark bhej diya"); inp.value = "";
        if (after) after(text);
      } catch (e) { toast(e.message); }
    });
  }

  function renderLastResult() {
    const box = document.getElementById("res"); if (!box) return;
    const r = lastResult;
    if (!r) { box.innerHTML = ""; return; }
    if (r.type === "error") {
      box.innerHTML = `<div class="result err"><div class="t">${esc(r.code)}</div><div>${esc(r.message)}</div></div>`;
      return;
    }
    const cls = r.status === "blocked" ? "err" : r.status;
    const title = r.status === "ok" ? "Order aapke paas aa gaya" : r.status === "warn" ? "Aa gaya, par dhyan do"
      : r.status === "already" ? "Pehle se scan hai" : "Add nahi hua";
    const moved = r.status === "ok" || r.status === "warn";
    box.innerHTML = `<div class="result ${cls}">
        ${r.priority ? `<div class="prio-banner">PRIORITY${r.priority_note ? " – " + esc(r.priority_note) : ""} – ise pehle karo</div>` : ""}
        <div class="row between"><div class="t">${esc(r.order_no)}</div><span class="muted">${esc(title)}</span></div>
        ${r.details ? `<div>${esc(r.details)}</div>` : ""}
        ${r.status !== "ok" ? `<div style="margin-top:4px">${esc(r.message)}</div>` : ""}
        ${moved ? `<div class="muted" style="margin-top:6px">${r.prev_stage ? `Pichla: ${esc(r.prev_stage)} (${esc(r.prev_user || "")}) · ${esc(fmtTime(r.prev_time))}` : "Pehli baar scan hua"}</div>` : ""}
        ${(r.remarks || []).length ? `<div style="margin-top:10px;font-weight:600">Remarks</div>${remarksHtml(r.remarks)}` : ""}
        ${moved ? `<div class="flags">
          ${["Stock nahi hai", "Galat model", "Print kharab", "Glass nahi hai"].map((f) => `<button data-flag="${esc(f)}">${esc(f)}</button>`).join("")}
        </div>` : ""}
        ${remarkForm(r.order_no)}
      </div>
      ${moved ? `<div class="row" style="margin-top:8px"><button id="undo" class="grow">Undo (galti se scan)</button></div>` : ""}`;
    box.querySelectorAll("[data-flag]").forEach((b) => b.onclick = async () => {
      const reason = b.dataset.flag;
      try { await rpc("flag_order", { p_token: T(), p_code: r.order_no, p_reason: reason }); toast("Flag lag gaya: " + reason); b.disabled = true; }
      catch (e) { toast(e.message); }
    });
    bindRemarkForms(box, (text) => {
      r.remarks = [{ text, person: session.user.name, stage: session.user.stage_name, created_at: new Date().toISOString() }].concat(r.remarks || []);
      renderLastResult();
    });
    const u = document.getElementById("undo");
    if (u) u.onclick = async () => {
      try {
        const x = await rpc("undo_last", { p_token: T() });
        toast(x.undone + " scan wapas liya"); lastResult = null; renderLastResult(); loadSummary();
        if (batchSession) refreshBatch();
      } catch (e) { toast(e.message); }
    };
  }

  // ---------- batch receive ----------
  async function refreshBatch() {
    if (!batchSession) return;
    try { batchData = await rpc("batch_open", { p_token: T(), p_code: batchSession }); }
    catch (e) { toast(e.message); batchSession = null; batchData = null; store.del("batchSession"); }
    renderBatchSession();
  }
  function closeBatch() {
    batchSession = null; batchData = null; store.del("batchSession");
    lastResult = null; renderLastResult(); renderBatchSession(); setHint();
  }

  // ---- 500+ labels wale batch ke liye: dropdown + last digits search + limited rows ----
  const SHOW_ROWS = 50;
  let pendOpen = true, pendQ = "";
  const isBoss = () => session && ["admin", "supervisor"].includes(session.user.role);
  function filterList(list, q) {
    q = String(q || "").trim().toUpperCase();
    if (!q) return list;
    return list.filter((x) => String(x.order_no || "").toUpperCase().includes(q) || String(x.awb || "").toUpperCase().includes(q));
  }
  const prioBadge = (x) => (x.priority ? ` <span class="prio-badge">PRIORITY</span>` : "");
  function pendRowsHtml(pend) {
    const f = filterList(pend, pendQ), shown = f.slice(0, SHOW_ROWS);
    return (shown.map((x) => `<div class="${x.priority ? "prio-row" : ""}">
        <div class="grow"><div>${lastDigits(x.order_no)} <span class="ns-badge">NOT SCANNED</span>${prioBadge(x)}</div>
          <div class="muted">${x.awb && x.awb !== x.order_no ? "AWB …" + esc(String(x.awb).slice(-4)) + " · " : ""}${esc(x.details || "")} · ${esc(x.person || "")}</div></div>
        <button data-add="${esc(x.order_no)}">Mil gaya, add</button></div>`).join("")
      || `<div class="muted" style="background:#fff">"${esc(pendQ)}" se koi label nahi mila</div>`)
      + (f.length > SHOW_ROWS ? `<div class="muted" style="background:#fff">+ ${f.length - SHOW_ROWS} aur label. Upar aakhri digits likh ke dhoondo.</div>` : "");
  }
  function bindAddButtons(root) {
    root.querySelectorAll("[data-add]").forEach((b) => b.onclick = () => handleCode(b.dataset.add, true));
  }

  function renderBatchSession() {
    const box = document.getElementById("batchBox"); if (!box || mode !== "single") return;
    const d = batchData;
    if (!batchSession || !d) { box.innerHTML = ""; return; }
    const pend = d.pending || [], recv = d.received || [], behind = d.behind || [];
    const behindN = behind.reduce((a, x) => a + x.n, 0);
    box.innerHTML = `
      <div class="card" style="margin-top:12px;border:2px solid #2563EB">
        <div class="row between"><div><div class="muted">Batch khula hai</div><h1>${esc(d.code)}</h1></div>
          <button id="bsClose">Batch band karo</button></div>
        <div class="muted" style="margin-top:4px"><b style="color:#111827">${d.total} ka batch</b> banaya tha · ${esc(d.created_by || "")}${d.created_stage ? " (" + esc(d.created_stage) + ")" : ""} · ${esc(fmtTime(d.created_at))}</div>
        <div class="grid3" style="margin-top:12px">
          <div class="card stat" style="background:#ECFDF5"><b style="color:#047857">${recv.length}</b><span>Mere paas aaye</span></div>
          <div class="card stat" style="background:#FEF2F2"><b style="color:#B91C1C">${pend.length}</b><span>Not scanned</span></div>
          <div class="card stat" style="background:#F3F4F6"><b>${d.ahead}</b><span>Aage ja chuke</span></div>
        </div>
        ${behindN ? `<details class="alert amber">
            <summary><b>${behindN} label pichhe ruke hain</b> – aapke pending me nahi gine gaye (dekho)</summary>
            ${behind.map((x) => `<div style="margin-top:6px"><b>${esc(x.person || x.stage)}</b> (${esc(x.stage)}) ke paas ${x.n}:
              <div class="muted">${(x.orders || []).slice(0, 100).map(esc).join(", ")}${x.n > 100 ? " … +" + (x.n - 100) + " aur" : ""}</div></div>`).join("")}
          </details>` : ""}
        ${pend.length ? `
          <details class="nsbox" id="nsbox" ${pendOpen ? "open" : ""}>
            <summary><span class="ns-dot"></span>${pend.length} label NOT SCANNED <span class="muted">(${pendOpen ? "band karo" : "kholo"})</span></summary>
            <p class="muted" style="margin:8px 0 6px">${esc(d.prev_stage || "Pichhla stage")} se aane wale labels. Jo label na mile, uske <b>aakhri 4 digit</b> yahan likho aur tray me dhoondo.</p>
            <label for="pendQ" style="position:absolute;left:-9999px">Label dhoondo</label>
            <input id="pendQ" inputmode="search" placeholder="Aakhri digits se dhoondo, jaise 4821" value="${esc(pendQ)}" autocomplete="off">
            <div class="list notscanned" id="pendList" style="margin-top:8px;max-height:380px;overflow:auto">${pendRowsHtml(pend)}</div>
          </details>
          <div style="height:10px"></div>
          <button class="big" id="bsAll">Bina scan kiye saare ${pend.length} le liye</button>`
        : `<div class="result ok"><div class="t">${recv.length ? "Is batch ka aapke liye kuch baaki nahi hai" : "Is batch ka koi label abhi aapke liye nahi aaya"}</div></div>`}
        ${recv.length ? `<details style="margin-top:10px"><summary class="muted">Mere paas aaye (${recv.length}) dekho</summary>
            <div class="list" style="margin-top:6px;border:1px solid #F0F1F3;max-height:300px;overflow:auto">${recv.slice(0, 100).map((x) => `<div><span class="grow">${esc(x.order_no)}${prioBadge(x)}</span><span class="muted">${esc(x.person || "")}</span></div>`).join("")}
            ${recv.length > 100 ? `<div class="muted">+ ${recv.length - 100} aur</div>` : ""}</div></details>` : ""}
        ${isBoss() ? `<button id="bsManage" style="margin-top:10px;width:100%">Admin control: is batch ke orders manage karo</button>` : ""}
        <div style="margin-top:14px;font-weight:600">Batch ke remarks</div>
        ${remarksHtml(d.remarks) || `<div class="muted">Abhi koi remark nahi</div>`}
        ${remarkForm(d.code, "Agle stage ke liye is batch ka status likho…")}
      </div>`;
    document.getElementById("bsClose").onclick = () => { pendQ = ""; closeBatch(); };
    bindAddButtons(box);
    const ns = document.getElementById("nsbox");
    if (ns) ns.addEventListener("toggle", () => {
      pendOpen = ns.open;
      const hint = ns.querySelector("summary .muted"); if (hint) hint.textContent = "(" + (pendOpen ? "band karo" : "kholo") + ")";
    });
    const pq = document.getElementById("pendQ");
    if (pq) pq.oninput = () => {
      pendQ = pq.value;
      const pl = document.getElementById("pendList"); pl.innerHTML = pendRowsHtml(pend); bindAddButtons(pl);
    };
    const all = document.getElementById("bsAll");
    if (all) all.onclick = async () => {
      if (!confirm(`Bina scan kiye ${pend.length} label apne naam karne hain? Sirf tab karo jab tray me sab gin liye ho.`)) return;
      try { const x = await rpc("batch_receive_all", { p_token: T(), p_batch_code: d.code }); toast(x.received + " label aapke paas aa gaye"); beep("ok"); refreshBatch(); loadSummary(); }
      catch (e) { toast(e.message); }
    };
    const mg = document.getElementById("bsManage");
    if (mg) mg.onclick = () => openBatchManage(d.code, () => refreshBatch());
    bindRemarkForms(box, () => refreshBatch());
  }

  // ---------- batch banao ----------
  function renderBatchBox() {
    const box = document.getElementById("batchBox"); if (!box) return;
    if (mode !== "batch") { if (!batchSession) box.innerHTML = ""; return; }
    const shown = batchList.slice(0, 30);
    box.innerHTML = `
      <div class="card" style="margin-top:12px">
        <details ${batchList.length <= 30 ? "open" : ""}>
          <summary class="row between" style="display:flex"><b>${batchList.length} label scan hue</b><span class="muted">list dekho</span></summary>
          <div class="list" style="margin-top:8px;max-height:300px;overflow:auto;border:1px solid #F0F1F3">
            ${shown.map((c) => `<div><span class="grow">${esc(c)}</span><button class="link danger" data-x="${esc(c)}" aria-label="Hatao ${esc(c)}">✕</button></div>`).join("") || `<div class="muted">Abhi koi label nahi</div>`}
            ${batchList.length > 30 ? `<div class="muted">+ ${batchList.length - 30} purane label bhi list me hain</div>` : ""}
          </div>
          ${batchList.length ? `<button class="link danger" id="bclear" style="margin-top:6px">Sab hatao</button>` : ""}
        </details>
        <div style="height:10px"></div>
        <button class="primary big" id="bmake" ${batchList.length ? "" : "disabled"}>${batchList.length} ka batch banao</button>
      </div>`;
    box.querySelectorAll("[data-x]").forEach((b) => b.onclick = () => {
      batchList = batchList.filter((c) => c !== b.dataset.x); store.set("batchList", batchList); renderBatchBox();
    });
    const clr = document.getElementById("bclear");
    if (clr) clr.onclick = () => { if (confirm("Saare label list se hata dein?")) { batchList = []; store.set("batchList", batchList); renderBatchBox(); } };
    document.getElementById("bmake").onclick = async () => {
      try {
        const r = await rpc("create_batch", { p_token: T(), p_codes: batchList });
        batchList = []; store.set("batchList", batchList); renderBatchBox(); loadSummary();
        showSlip(r.code, r.count, r.skipped || []);
      } catch (e) { toast(e.message); }
    };
  }

  function slipSvg(code) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    try { window.JsBarcode(svg, code, { format: "CODE128", height: 70, width: 2.4, fontSize: 18, margin: 8 }); } catch (e) {}
    return svg.outerHTML;
  }
  function showSlip(code, count, skipped) {
    const u = session.user;
    const html = `<div class="slip"><div style="font-size:22px;font-weight:700">${esc(code)}</div>
      ${slipSvg(code)}<div style="font-size:20px;font-weight:700">${count} ka batch</div>
      <div>${esc(u.name)} · ${esc(u.stage_name || "")} · ${esc(fmtTime(new Date()))}</div></div>`;
    $modal.innerHTML = `<div class="sheet"><h1>${count} ka batch ban gaya</h1>
      <p class="muted">Ye slip print karke tray pe lagao. Agla stage ye slip scan karke batch kholega aur labels scan karega.</p>
      ${skipped.length ? `<div class="alert amber"><b>${skipped.length} label add nahi hue:</b>${skipped.map((s) => `<div>${esc(s.order_no)} – ${esc(s.message)}</div>`).join("")}</div>` : ""}
      ${html}
      <div class="grid2" style="margin-top:14px"><button id="pclose">Band karo</button><button class="primary" id="pprint">Print slip</button></div></div>`;
    $modal.hidden = false;
    document.getElementById("pclose").onclick = () => { $modal.hidden = true; };
    document.getElementById("pprint").onclick = () => { $print.innerHTML = html; window.print(); };
  }

  async function loadSummary() {
    const box = document.getElementById("sum"); if (!box) return;
    const pbox = document.getElementById("prio");
    try {
      const s = await rpc("my_summary", { p_token: T() });
      const pr = s.priority || [];
      if (pbox) pbox.innerHTML = pr.length ? `<div class="prio-box">
          <div class="row between"><b>PRIORITY orders (${pr.length}) – inhe pehle karo</b></div>
          ${pr.slice(0, 10).map((x) => `<div class="prio-item">
            <div>${lastDigits(x.order_no)}</div>
            <div class="muted">${x.here ? "<b style='color:#B91C1C'>Aapke stage pe</b>" : "Aapke paas aane wala · " + esc(x.stage || "Scan nahi hua") + (x.person ? " – " + esc(x.person) : "")}${x.priority_note ? " · " + esc(x.priority_note) : ""}</div>
          </div>`).join("")}
          ${pr.length > 10 ? `<div class="muted">+ ${pr.length - 10} aur</div>` : ""}</div>` : "";
      box.innerHTML = `
        <div class="grid2" style="margin-top:14px">
          <div class="card stat"><b>${s.taken_today}</b><span>Aaj liye</span></div>
          <div class="card stat"><b style="color:#B45309">${s.with_me}</b><span>Abhi mere paas</span></div>
        </div>
        <h2>Recent scans</h2>
        <div class="list">${(s.recent || []).map((x) => `<div><div class="grow"><b>${esc(x.order_no)}</b>
          <div class="muted">${esc(x.details || "")}${x.batch ? " · " + esc(x.batch) : ""}</div></div>
          <span class="muted">${esc(fmtTime(x.created_at))}</span></div>`).join("") || `<div class="muted">Abhi tak koi scan nahi</div>`}</div>`;
    } catch (e) { box.innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
  }

  // ---------- admin / supervisor control ----------
  // Default: jis stage pe abhi hai uske baad wala stage
  function nextStageId(stages, curName) {
    const i = stages.findIndex((s) => s.name === curName);
    const n = stages[i + 1] || stages[i] || stages[0];
    return n ? n.id : null;
  }
  function stageOptions(stages, sel) {
    return stages.map((s) => `<option value="${s.id}" ${s.id === sel ? "selected" : ""}>${esc(s.name)} pe bhejo</option>`).join("")
      + `<option value="cancel">Cancel / clear karo (flow se hatao)</option>`;
  }
  async function doAdminMove(codes, stageVal, note, batchCode) {
    const isCancel = stageVal === "cancel";
    const what = codes.length === 1 ? codes[0] : codes.length + " orders";
    if (!confirm(isCancel ? `${what} ko cancel/clear karna hai? Ye flow se hat jayenge.` : `${what} ko chuni hui stage pe bhejna hai?`)) return false;
    const r = await rpc("admin_move", { p_token: T(), p_codes: codes, p_stage_id: isCancel ? null : Number(stageVal),
      p_note: note || null, p_batch_code: batchCode || null });
    toast(r.moved + " order update hue" + ((r.missing || []).length ? " · nahi mile: " + r.missing.join(", ") : ""));
    return true;
  }
  function closeModal() { $modal.hidden = true; $modal.innerHTML = ""; }

  async function openBatchManage(code, after) {
    let v;
    try { v = await rpc("batch_admin_view", { p_token: T(), p_code: code }); } catch (e) { return toast(e.message); }
    const opts = stageOptions(v.all_stages || []);
    $modal.innerHTML = `<div class="sheet">
      <div class="row between"><h1>${esc(v.code)}</h1><button id="mclose">Band karo</button></div>
      <p class="muted"><b style="color:#111827">${v.total} ka batch</b> · ${esc(v.created_by || "")} · ${esc(fmtTime(v.created_at))}</p>
      <p class="muted">Jo orders kisi stage pe ruke hain unhe aage badhao, pichhe bhejo ya cancel karo. Har badlaav remark me likha jayega.</p>
      ${(v.groups || []).map((g, i) => `<div class="card" style="border:1px solid var(--line);margin-top:10px">
          <div class="row between"><b>${esc(g.stage)}${g.person ? " – " + esc(g.person) : ""}</b><b style="font-size:18px">${g.n}</b></div>
          <details><summary class="muted">Orders dekho</summary><div class="muted" style="margin-top:4px">${(g.orders || []).slice(0, 200).map(esc).join(", ")}${g.n > 200 ? " … +" + (g.n - 200) : ""}</div></details>
          ${g.stage === "Cancelled" ? "" : `<div class="row" style="margin-top:8px;flex-wrap:wrap">
            <label for="gs${i}" style="position:absolute;left:-9999px">Kahan bhejna hai</label>
            <select id="gs${i}" class="grow">${stageOptions(v.all_stages || [], nextStageId(v.all_stages || [], g.stage))}</select>
            <input id="gn${i}" class="grow" placeholder="Note (optional)">
            <button class="primary" data-g="${i}">Ye ${g.n} bhejo</button></div>`}
        </div>`).join("")}
      <div class="card" style="border:1px solid var(--line);margin-top:10px">
        <b>Sirf ek ya kuch order</b>
        <label for="one">Order ID / AWB (comma se alag)</label><input id="one" placeholder="SP1234, SP5678">
        <div class="row" style="margin-top:8px;flex-wrap:wrap">
          <select id="ones" class="grow">${opts}</select><input id="onen" class="grow" placeholder="Note (optional)">
          <button class="primary" id="onego">Bhejo</button></div>
      </div></div>`;
    $modal.hidden = false;
    document.getElementById("mclose").onclick = closeModal;
    const refresh = () => { if (after) after(); openBatchManage(code, after); };
    $modal.querySelectorAll("[data-g]").forEach((b) => b.onclick = async () => {
      const i = Number(b.dataset.g), g = v.groups[i];
      try { if (await doAdminMove(g.orders, document.getElementById("gs" + i).value, document.getElementById("gn" + i).value.trim(), v.code)) refresh(); }
      catch (e) { toast(e.message); }
    });
    document.getElementById("onego").onclick = async () => {
      const codes = document.getElementById("one").value.split(/[,\s]+/).filter(Boolean);
      if (!codes.length) return toast("Order ID likho");
      try { if (await doAdminMove(codes, document.getElementById("ones").value, document.getElementById("onen").value.trim(), v.code)) refresh(); }
      catch (e) { toast(e.message); }
    };
  }
  function goSearch(code) {
    store.set("lastSearch", code);
    if ((location.hash || "").slice(1) === "search") viewSearch(); else location.hash = "#search";
  }

  // ---------- dashboard ----------
  async function viewDash() {
    $app.innerHTML = `<div class="center muted">Loading…</div>`;
    const load = async () => {
      let d;
      try { d = await rpc("dashboard", { p_token: T() }); } catch (e) { return showError(e); }
      if ((location.hash || "").slice(1) !== "dash") return;
      const pr = d.priority || [];
      $app.innerHTML = `
        <div class="row between"><div><div class="muted">Live · ${esc(fmtTime(new Date()))}</div><h1>Production</h1></div>
          <button id="rf">Refresh</button></div>
        <div class="grid3" style="margin-top:14px">
          <div class="card stat" style="background:#111827;color:#fff"><b>${d.in_progress}</b><span style="color:#D1D5DB">Chal rahe</span></div>
          <div class="card stat"><b style="color:#047857">${d.packed_today}</b><span>Aaj packed</span></div>
          <div class="card stat"><b style="color:#B91C1C">${d.stuck}</b><span>Atke hue</span></div>
        </div>
        <h2>Priority orders (${pr.length})</h2>
        <div class="prio-box" style="margin-top:0">
          ${pr.map((x) => `<div class="prio-item row">
              <div class="grow"><button class="link" style="padding:0" data-go="${esc(x.order_no)}"><b>${esc(x.order_no)}</b></button>
                <div class="muted">${esc(x.stage || "Scan nahi hua")}${x.person ? " – " + esc(x.person) : ""}${x.stage_since ? " · " + esc(ago(x.stage_since)) + " se" : ""}${x.priority_note ? " · " + esc(x.priority_note) : ""}</div></div>
              <button class="link danger" data-unprio="${esc(x.order_no)}">Hatao</button></div>`).join("") || `<div class="muted">Abhi koi priority order nahi</div>`}
          <form id="pf" class="row" style="margin-top:10px;flex-wrap:wrap">
            <label for="pcode" style="position:absolute;left:-9999px">Order ID</label>
            <input id="pcode" class="grow" placeholder="Order ID / AWB (comma se kai)">
            <input id="pnote" class="grow" placeholder="Wajah (optional)">
            <button class="primary">Priority lagao</button></form>
        </div>
        <h2>Kaunse stage pe kitne orders</h2>
        <div class="list">${d.stages.map((s, i) => `<div>
            <span class="badge">${i + 1}</span>
            <div class="grow"><b>${esc(s.name)}</b><div class="muted">${esc(s.people || "Koi assign nahi")} · limit ${esc(s.limit_hours)} ghante</div></div>
            <div style="text-align:right"><b style="font-size:18px">${s.count}</b>${s.stuck ? `<div style="color:#B91C1C;font-size:12px">${s.stuck} atke</div>` : ""}</div>
          </div>`).join("")}</div>
        <p class="muted">Aakhri stage pe aaj ke packed orders dikhte hain.</p>
        ${d.stuck_list.length ? `<h2>Atke hue orders (tap karke clear karo)</h2><div class="list">${d.stuck_list.map((x) => `<div>
            <div class="grow"><button class="link" style="padding:0" data-go="${esc(x.order_no)}"><b>${esc(x.order_no)}</b></button><div class="muted">${esc(x.stage)} · ${esc(x.person || "")}</div></div>
            <span style="color:#B91C1C;font-size:13px">${esc(ago(x.stage_since))}</span></div>`).join("")}</div>` : ""}
        ${d.flags.length ? `<h2>Problems (flags)</h2><div class="list">${d.flags.map((f) => `<div>
            <div class="grow"><button class="link" style="padding:0" data-go="${esc(f.order_no)}"><b>${esc(f.order_no)}</b></button> · ${esc(f.reason)}<div class="muted">${esc(f.person || "")} · ${esc(fmtTime(f.created_at))}</div></div>
            <button class="link" data-res="${f.id}">Solve</button></div>`).join("")}</div>` : ""}
        ${(d.batches || []).length ? `<h2>Batches (pichhle 3 din) – kitne ka bana, abhi kahan hai</h2>
          <div class="list">${d.batches.map((b) => `<div style="display:block">
            <div class="row between"><b>${esc(b.code)}</b><button class="link" data-manage="${esc(b.code)}">Manage</button></div>
            <div class="muted"><b style="color:#111827">${b.total} ka batch</b> · ${esc(b.created_by || "")}${b.created_stage ? " (" + esc(b.created_stage) + ")" : ""} · ${esc(fmtTime(b.created_at))}</div>
            <div class="spread">${(b.spread || []).map((s) => `<span class="chip gray">${esc(s.stage)}${s.person ? " – " + esc(s.person) : ""}: <b style="color:#111827">${s.n}</b></span>`).join("")}</div>
          </div>`).join("")}</div>` : ""}
        <h2>Team ke remarks (baatcheet)</h2>
        <div class="card">${remarksHtml((d.remarks || []).map((r) => Object.assign({}, r, { batch: r.target }))) || `<div class="muted">Abhi koi remark nahi</div>`}</div>`;
      document.getElementById("rf").onclick = load;
      $app.querySelectorAll("[data-res]").forEach((b) => b.onclick = async () => {
        try { await rpc("resolve_flag", { p_token: T(), p_flag_id: Number(b.dataset.res) }); load(); } catch (e) { toast(e.message); }
      });
      $app.querySelectorAll("[data-go]").forEach((b) => b.onclick = () => goSearch(b.dataset.go));
      $app.querySelectorAll("[data-manage]").forEach((b) => b.onclick = () => openBatchManage(b.dataset.manage, load));
      $app.querySelectorAll("[data-unprio]").forEach((b) => b.onclick = async () => {
        try { await rpc("set_priority", { p_token: T(), p_codes: [b.dataset.unprio], p_on: false, p_note: null }); toast("Priority hata di"); load(); }
        catch (e) { toast(e.message); }
      });
      document.getElementById("pf").onsubmit = async (ev) => {
        ev.preventDefault();
        const codes = val("pcode").split(/[,\s]+/).filter(Boolean); if (!codes.length) return;
        try { const r = await rpc("set_priority", { p_token: T(), p_codes: codes, p_on: true, p_note: val("pnote") || null }); toast(r.updated + " order PRIORITY ho gaye"); load(); }
        catch (e) { toast(e.message); }
      };
    };
    await load();
    refreshTimer = setInterval(() => { if ($modal.hidden && !document.activeElement.matches("input,select,textarea")) load(); }, 30000);
  }

  // ---------- search ----------
  function viewSearch() {
    const last = store.get("lastSearch") || "";
    $app.innerHTML = `
      <h1>Order search</h1>
      <form id="sf" class="row" style="margin-top:12px">
        <label for="q" style="position:absolute;left:-9999px">Order ID ya AWB</label>
        <input id="q" class="grow" placeholder="Order ID ya AWB" value="${esc(last)}" autocomplete="off">
        <button class="primary">Dhoondo</button>
      </form><div id="sr"></div>`;
    const go = async () => {
      const q = val("q"); if (!q) return;
      store.set("lastSearch", q);
      const box = document.getElementById("sr");
      box.innerHTML = `<div class="center muted">Dhoondh rahe hain…</div>`;
      try {
        const o = await rpc("order_search", { p_token: T(), p_code: q });
        const ev = o.events || [], code = o.order_no || o.awb;
        const status = o.cancelled ? `<span class="chip" style="background:#FEF2F2;color:#B91C1C">Cancelled</span>`
          : `<span class="chip ${o.done ? "" : "blue"}">${o.done ? "Packed" : "Abhi: " + esc(o.current_stage || "-")}</span>`;
        box.innerHTML = `
          <div class="card" style="margin-top:14px">
            ${o.priority ? `<div class="prio-banner">PRIORITY${o.priority_note ? " – " + esc(o.priority_note) : ""}</div>` : ""}
            <div class="row between"><h1>${esc(code)}</h1>${status}</div>
            <div class="muted" style="margin-top:4px">${o.awb ? "AWB " + esc(o.awb) : ""} ${o.details ? "· " + esc(o.details) : ""}</div>
            ${o.current_user && !o.cancelled ? `<div style="margin-top:8px">Abhi kiske paas: <b>${esc(o.current_user)}</b> · ${esc(ago(o.stage_since))} se</div>` : ""}
          </div>
          ${isBoss() ? `<div class="card" style="margin-top:10px;border:1px solid #DDD6FE">
              <b style="color:#5B21B6">Admin control</b>
              <div class="row" style="margin-top:8px;flex-wrap:wrap">
                <label for="as" style="position:absolute;left:-9999px">Kahan bhejna hai</label>
                <select id="as" class="grow">${stageOptions(o.all_stages || [], nextStageId(o.all_stages || [], o.current_stage))}</select>
                <input id="an" class="grow" placeholder="Note (optional)">
                <button class="primary" id="ago">Bhejo</button></div>
              <div class="row" style="margin-top:8px">
                <button id="aprio" class="grow">${o.priority ? "Priority hatao" : "PRIORITY lagao"}</button></div>
            </div>` : ""}
          <h2>Timeline</h2>
          <div class="card timeline">${ev.map((e, i) => `<div>
              <div><div class="dot ${i === ev.length - 1 && !o.done ? "now" : ""}"></div>${i < ev.length - 1 ? '<div class="bar"></div>' : ""}</div>
              <div class="item"><b>${esc(e.stage)} – ${esc(e.person)}</b>
                <div class="muted">${esc(fmtTime(e.created_at))}${e.batch ? " · " + esc(e.batch) : ""}</div></div></div>`).join("") || `<div class="muted">Abhi tak koi scan nahi</div>`}</div>
          ${(o.batches || []).length ? `<p class="muted">Batch: ${o.batches.map(esc).join(", ")}</p>` : ""}
          <h2>Remarks</h2>
          <div class="card">${remarksHtml(o.remarks) || `<div class="muted">Koi remark nahi</div>`}${remarkForm(code, "Is order pe remark likho…")}</div>
          ${(o.flags || []).length ? `<h2>Flags</h2><div class="list">${o.flags.map((f) => `<div><div class="grow">${esc(f.reason)}
            <div class="muted">${esc(f.person || "")} · ${esc(fmtTime(f.created_at))}</div></div>
            <span class="muted">${f.resolved ? "Solved" : "Open"}</span></div>`).join("")}</div>` : ""}`;
        bindRemarkForms(box, () => go());
        const ag = document.getElementById("ago");
        if (ag) ag.onclick = async () => {
          try { if (await doAdminMove([code], val("as"), val("an"), null)) go(); } catch (e) { toast(e.message); }
        };
        const ap = document.getElementById("aprio");
        if (ap) ap.onclick = async () => {
          try {
            await rpc("set_priority", { p_token: T(), p_codes: [code], p_on: !o.priority, p_note: o.priority ? null : (val("an") || null) });
            toast(o.priority ? "Priority hata di" : "PRIORITY lag gaya"); go();
          } catch (e) { toast(e.message); }
        };
      } catch (e) { box.innerHTML = `<div class="result err">${esc(e.message)}</div>`; }
    };
    document.getElementById("sf").onsubmit = (ev) => { ev.preventDefault(); go(); };
    if (last) go();
  }

  // ---------- admin ----------
  let adminTab = "stages";
  async function viewAdmin() {
    let d;
    try { d = await rpc("admin_data", { p_token: T() }); } catch (e) { return showError(e); }
    $app.innerHTML = `
      <div class="muted" style="font-weight:600;color:#5B21B6">MASTER ADMIN</div>
      <h1>${adminTab === "stages" ? "Stages" : adminTab === "users" ? "Users" : "Orders import"}</h1>
      <div class="seg" style="grid-template-columns:repeat(3,minmax(0,1fr));margin-top:12px">
        <button data-t="stages" class="${adminTab === "stages" ? "on" : ""}">Stages</button>
        <button data-t="users" class="${adminTab === "users" ? "on" : ""}">Users</button>
        <button data-t="import" class="${adminTab === "import" ? "on" : ""}">Import</button>
      </div><div id="ab"></div>`;
    $app.querySelectorAll("[data-t]").forEach((b) => b.onclick = () => { adminTab = b.dataset.t; viewAdmin(); });
    if (adminTab === "stages") adminStages(d);
    else if (adminTab === "users") adminUsers(d);
    else adminImport();
  }

  function adminStages(d) {
    const box = document.getElementById("ab");
    box.innerHTML = `
      <h2>Stages ka order (upar se neeche)</h2>
      <div class="list">${d.stages.map((s, i) => `<div style="${s.active ? "" : "opacity:.5"}">
          <span class="badge">${i + 1}</span>
          <div class="grow"><b>${esc(s.name)}</b><div class="muted">Limit ${esc(s.limit_hours)} ghante${s.active ? "" : " · Band"}</div></div>
          <button class="link" data-up="${s.id}" aria-label="Upar">↑</button>
          <button class="link" data-down="${s.id}" aria-label="Neeche">↓</button>
          <button class="link" data-edit="${s.id}">Edit</button></div>`).join("")}</div>
      <form id="sf" class="card" style="margin-top:14px">
        <b id="sfTitle">Naya stage</b>
        <input type="hidden" id="sid">
        <label for="sname">Naam</label><input id="sname" required>
        <label for="slimit">Time limit (ghante) – isse zyada ruka to "atka hua"</label><input id="slimit" type="number" step="0.5" value="24">
        <label class="row" style="color:var(--ink)"><input id="sactive" type="checkbox" checked style="width:20px;min-height:20px"> Active</label>
        <div class="grid2" style="margin-top:10px"><button type="button" id="sreset">Clear</button><button class="primary">Save</button></div>
      </form>`;
    const move = async (id, dir) => { try { await rpc("move_stage", { p_token: T(), p_id: id, p_dir: dir }); viewAdmin(); } catch (e) { toast(e.message); } };
    box.querySelectorAll("[data-up]").forEach((b) => b.onclick = () => move(Number(b.dataset.up), -1));
    box.querySelectorAll("[data-down]").forEach((b) => b.onclick = () => move(Number(b.dataset.down), 1));
    box.querySelectorAll("[data-edit]").forEach((b) => b.onclick = () => {
      const s = d.stages.find((x) => x.id === Number(b.dataset.edit));
      document.getElementById("sfTitle").textContent = "Edit: " + s.name;
      document.getElementById("sid").value = s.id; document.getElementById("sname").value = s.name;
      document.getElementById("slimit").value = s.limit_hours; document.getElementById("sactive").checked = s.active;
      document.getElementById("sf").scrollIntoView({ behavior: "smooth" });
    });
    document.getElementById("sreset").onclick = () => viewAdmin();
    document.getElementById("sf").onsubmit = async (ev) => {
      ev.preventDefault();
      const id = val("sid");
      try {
        await rpc("save_stage", { p_token: T(), p_id: id ? Number(id) : null, p_name: val("sname"),
          p_limit: Number(val("slimit") || 24), p_active: document.getElementById("sactive").checked });
        toast("Stage save ho gaya"); viewAdmin();
      } catch (e) { toast(e.message); }
    };
  }

  function adminUsers(d) {
    const box = document.getElementById("ab");
    const roleName = { admin: "Master admin", supervisor: "Supervisor", member: "Member" };
    box.innerHTML = `
      <h2>Team</h2>
      <div class="list">${d.users.map((u) => `<div style="${u.active ? "" : "opacity:.5"}">
          <div class="grow"><b>${esc(u.name)}</b><div class="muted">${esc(u.stage_name || "Koi stage nahi")} · ${esc(roleName[u.role])} · ${esc(u.phone)}${u.active ? "" : " · Band"}</div></div>
          <button class="link" data-edit="${u.id}">Edit</button></div>`).join("")}</div>
      <form id="uf" class="card" style="margin-top:14px">
        <b id="ufTitle">Naya user</b>
        <input type="hidden" id="uid">
        <label for="uname">Naam</label><input id="uname" required>
        <label for="uphone">Mobile number (login ke liye)</label><input id="uphone" inputmode="numeric" required>
        <label for="upin">PIN <span id="pinHint">(4-6 digit)</span></label><input id="upin" type="password" inputmode="numeric">
        <label for="urole">Role</label>
        <select id="urole"><option value="member">Member – sirf scan</option><option value="supervisor">Supervisor – scan + dashboard</option><option value="admin">Master admin – sab kuch</option></select>
        <label for="ustage">Stage</label>
        <select id="ustage"><option value="">Koi stage nahi</option>${d.stages.filter((s) => s.active).map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join("")}</select>
        <label class="row" style="color:var(--ink)"><input id="uactive" type="checkbox" checked style="width:20px;min-height:20px"> Active (band karne pe login nahi kar payega)</label>
        <div class="grid2" style="margin-top:10px"><button type="button" id="ureset">Clear</button><button class="primary">Save</button></div>
      </form>`;
    box.querySelectorAll("[data-edit]").forEach((b) => b.onclick = () => {
      const u = d.users.find((x) => x.id === Number(b.dataset.edit));
      document.getElementById("ufTitle").textContent = "Edit: " + u.name;
      document.getElementById("uid").value = u.id; document.getElementById("uname").value = u.name;
      document.getElementById("uphone").value = u.phone; document.getElementById("upin").value = "";
      document.getElementById("pinHint").textContent = "(khali chhodo to purana PIN rahega)";
      document.getElementById("urole").value = u.role; document.getElementById("ustage").value = u.stage_id || "";
      document.getElementById("uactive").checked = u.active;
      document.getElementById("uf").scrollIntoView({ behavior: "smooth" });
    });
    document.getElementById("ureset").onclick = () => viewAdmin();
    document.getElementById("uf").onsubmit = async (ev) => {
      ev.preventDefault();
      const id = val("uid"), stage = val("ustage");
      try {
        await rpc("save_user", { p_token: T(), p_id: id ? Number(id) : null, p_name: val("uname"), p_phone: val("uphone"),
          p_pin: val("upin") || null, p_role: val("urole"), p_stage_id: stage ? Number(stage) : null,
          p_active: document.getElementById("uactive").checked });
        toast("User save ho gaya");
        if (id && Number(id) === session.user.id) { session.user = await rpc("me", { p_token: T() }); setSession(session); }
        viewAdmin();
      } catch (e) { toast(e.message); }
    };
  }

  function parseCsv(text) {
    const rows = []; let row = [], cell = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') q = false; else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === "," || ch === "\t") { row.push(cell); cell = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text[i + 1] === "\n") i++;
        row.push(cell); cell = ""; if (row.some((c) => c.trim())) rows.push(row); row = [];
      } else cell += ch;
    }
    row.push(cell); if (row.some((c) => c.trim())) rows.push(row);
    return rows;
  }
  function adminImport() {
    const box = document.getElementById("ab");
    box.innerHTML = `
      <p class="muted" style="margin-top:12px">Shiprocket se orders ki CSV export karo aur yahan file chuno, ya text paste karo.
      Isse AWB aur order ID dono jud jayenge, aur scan pe model/details dikhega. Ye zaroori nahi hai – bina import ke bhi
      scan karne pe order apne aap ban jata hai.</p>
      <div class="card">
        <label for="file">CSV file</label><input id="file" type="file" accept=".csv,text/csv" style="padding-top:10px">
        <label for="csv">Ya paste karo (order_id, awb, details – har line me ek order)</label>
        <textarea id="csv" placeholder="SP1001, 1234567890, iPhone 15 Black x2"></textarea>
        <div style="height:10px"></div><button class="primary big" id="imp">Import karo</button>
        <div id="impr" class="muted" style="margin-top:8px"></div>
      </div>`;
    document.getElementById("file").onchange = (ev) => {
      const f = ev.target.files[0]; if (!f) return;
      const rd = new FileReader(); rd.onload = () => { document.getElementById("csv").value = rd.result; }; rd.readAsText(f);
    };
    document.getElementById("imp").onclick = async () => {
      const rows = parseCsv(document.getElementById("csv").value);
      if (!rows.length) return toast("Kuch data nahi mila");
      const head = rows[0].map((h) => h.toLowerCase().trim());
      const find = (re) => head.findIndex((h) => re.test(h));
      let iNo = find(/order\s*(id|no|number)|channel order/), iAwb = find(/awb/),
          iDet = find(/product\s*name|item|sku|product/);
      let data = rows;
      if (iNo >= 0 || iAwb >= 0) { data = rows.slice(1); } else { iNo = 0; iAwb = 1; iDet = 2; }
      const items = data.map((r) => ({ order_no: (r[iNo] || "").trim(), awb: iAwb >= 0 ? (r[iAwb] || "").trim() : "",
        details: iDet >= 0 ? (r[iDet] || "").trim() : "" })).filter((x) => x.order_no || x.awb);
      const out = document.getElementById("impr");
      let n = 0, u = 0;
      try {
        for (let i = 0; i < items.length; i += 500) {
          out.textContent = `Import ho raha hai… ${i}/${items.length}`;
          const r = await rpc("import_orders", { p_token: T(), p_rows: items.slice(i, i + 500) });
          n += r.new; u += r.updated;
        }
        out.textContent = `Ho gaya: ${n} naye, ${u} update hue.`;
      } catch (e) { out.textContent = e.message; }
    };
  }

  render();
})();
