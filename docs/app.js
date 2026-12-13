// OrbitStreak frontend — static, no build step (GitHub Pages friendly).
//
// Two modes, same rules:
//  * DEMO  — localStorage simulation that mirrors the Soroban contract exactly.
//            Works with no wallet, so anyone can play in 30 seconds.
//  * LIVE  — Freighter wallet + Soroban contract on Stellar testnet via
//            @stellar/stellar-sdk (loaded lazily from esm.sh so the demo
//            still works if the CDN is unreachable).
//
// Contract interface:
//   check_in(player) -> Player
//   complete_mission(player, mission_id: u32, proof: String) -> Player
//   get_player(player) -> Player
//   get_players(start: u32, limit: u32) -> Vec<Address>
//   player_count() -> u32

const CFG = window.ORBIT_CONFIG || {
  contractId: "CD3QRBYNDE47DKAJEK5OYK327AVGWLTZ4AVWQ66X5ODZPBRXJN2YR57U",
  network: "testnet",
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
};
const CONTRACT_ID = String(CFG.contractId || "").trim();
const CONTRACT_DEPLOYED = /^C[A-Z2-7]{55}$/.test(CONTRACT_ID);

const MISSIONS = [
  { id: 1, title: "First Flight", points: 25,
    desc: "Fund a testnet wallet with Friendbot so your ship has fuel.",
    proofHint: "Friendbot tx hash or funded address" },
  { id: 2, title: "Memo Pilot", points: 25,
    desc: "Send a testnet payment that carries a memo — leave a note in orbit.",
    proofHint: "Payment tx hash" },
  { id: 3, title: "Trustline Explorer", points: 50,
    desc: "Add a trustline to any asset on testnet and open a new trade route.",
    proofHint: "Trustline tx hash" },
  { id: 4, title: "Swap Cadet", points: 50,
    desc: "Make a swap on the Stellar DEX (testnet) — trade like a cadet.",
    proofHint: "Swap tx hash" },
  { id: 5, title: "Contract Caller", points: 75,
    desc: "Invoke any Soroban smart contract on testnet. This check-in counts!",
    proofHint: "Contract invocation tx hash" },
  { id: 6, title: "Orbit Ambassador", points: 100,
    desc: "Share your streak with the world and recruit the next pilot.",
    proofHint: "Link to your post" },
];

// Badge bitmap — bit order must match the contract.
const BADGES = [
  { bit: 0, name: "First Orbit", desc: "Complete your first check-in." },
  { bit: 1, name: "3-Day Streak", desc: "Check in 3 days in a row." },
  { bit: 2, name: "7-Day Streak", desc: "Check in 7 days in a row." },
  { bit: 3, name: "14-Day Streak", desc: "Check in 14 days in a row." },
  { bit: 4, name: "250 Points", desc: "Reach 250 total points." },
  { bit: 5, name: "500 Points", desc: "Reach 500 total points." },
  { bit: 6, name: "Mission Complete", desc: "Finish all six missions." },
  { bit: 7, name: "30-Day Streak", desc: "Check in 30 days in a row." },
];

const LEVELS = [
  { min: 0, name: "Ground Crew" },
  { min: 50, name: "Low Orbit" },
  { min: 120, name: "Orbit II" },
  { min: 250, name: "Orbit III" },
  { min: 400, name: "High Orbit" },
  { min: 650, name: "Full Orbit" },
  { min: 1000, name: "Deep Space" },
];

const DEMO_KEY = "orbitstreak_demo_v1";
const $ = (id) => document.getElementById(id);
const els = {
  canvas: $("orbitCanvas"), connectBtn: $("connectBtn"), demoBtn: $("demoBtn"),
  walletStatus: $("walletStatus"), modePill: $("modePill"), contractLink: $("contractLink"),
  playerIdentity: $("playerIdentity"), statPoints: $("statPoints"), statStreak: $("statStreak"),
  statBest: $("statBest"), statCheckins: $("statCheckins"), levelNote: $("levelNote"),
  levelBar: $("levelBar"), levelNext: $("levelNext"), streakNote: $("streakNote"),
  checkinBtn: $("checkinBtn"), checkinTitle: $("checkinTitle"), checkinHint: $("checkinHint"),
  modeNote: $("modeNote"), missionGrid: $("missionGrid"), badgeGrid: $("badgeGrid"),
  leaderboardList: $("leaderboardList"), leaderboardBadge: $("leaderboardBadge"),
  leaderboardSub: $("leaderboardSub"), leaderboardNote: $("leaderboardNote"),
  refreshBoardBtn: $("refreshBoardBtn"), toast: $("toast"),
};

// ---------------------------------------------------------------- state
let mode = "demo";            // "demo" | "live"
let walletAddress = null;     // Freighter address when connected
let busy = false;             // a transaction / connect is in flight
let player = loadDemoPlayer();

function emptyPlayer() {
  return { points: 0, streak: 0, best_streak: 0, checkins: 0,
           last_day: 0, missions: 0, badges: 0, joined: 0 };
}
function utcDay(nowMs = Date.now()) { return Math.floor(nowMs / 86400000); }
function shortAddr(a) {
  if (!a || a.length < 12) return a || "";
  return `${a.slice(0, 6)}…${a.slice(-6)}`;
}
function levelFor(points) {
  let cur = LEVELS[0], next = null;
  for (const l of LEVELS) { if (points >= l.min) cur = l; else { next = l; break; } }
  return { cur, next };
}

// ------------------------------------------------- demo engine (mirrors contract)
function loadDemoPlayer() {
  try {
    const raw = localStorage.getItem(DEMO_KEY);
    if (raw) return { ...emptyPlayer(), ...JSON.parse(raw) };
  } catch (_) { /* storage unavailable — play in memory */ }
  return emptyPlayer();
}
function saveDemoPlayer() {
  try { localStorage.setItem(DEMO_KEY, JSON.stringify(player)); } catch (_) {}
}
function refreshBadges(p) {
  const set = (bit, ok) => { if (ok) p.badges |= (1 << bit); };
  set(0, p.checkins >= 1);
  set(1, p.best_streak >= 3);
  set(2, p.best_streak >= 7);
  set(3, p.best_streak >= 14);
  set(4, p.points >= 250);
  set(5, p.points >= 500);
  set(6, (p.missions & 0b111111) === 0b111111);
  set(7, p.best_streak >= 30);
}
function demoCheckIn() {
  const today = utcDay();
  if (player.last_day === today) throw new Error("Already checked in today (UTC). Come back tomorrow to extend your streak.");
  player.streak = player.last_day === today - 1 ? player.streak + 1 : 1;
  const earned = 10 + Math.min(player.streak, 10) * 2;
  player.points += earned;
  player.checkins += 1;
  player.best_streak = Math.max(player.best_streak, player.streak);
  player.last_day = today;
  if (!player.joined) player.joined = Math.floor(Date.now() / 1000);
  refreshBadges(player);
  saveDemoPlayer();
  return earned;
}
function demoCompleteMission(mission, proof) {
  if (!proof) throw new Error("Paste a proof (tx hash or link) first — missions are self-attested.");
  const bit = 1 << (mission.id - 1);
  if (player.missions & bit) throw new Error("Mission already completed. Each mission pays out once.");
  player.missions |= bit;
  player.points += mission.points;
  if (!player.joined) player.joined = Math.floor(Date.now() / 1000);
  refreshBadges(player);
  saveDemoPlayer();
  return mission.points;
}

// ---------------------------------------------------------------- toast
let toastTimer = null;
function toast(msg, kind = "") {
  els.toast.textContent = msg;
  els.toast.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove("show"), 5200);
}
function friendlyError(err) {
  const m = String((err && err.message) || err || "Something went wrong.");
  if (/reject|denied|declin/i.test(m)) return "Request rejected in Freighter. No transaction was sent.";
  if (/not installed|not detected|freighter/i.test(m)) return "Freighter wallet not detected. Install it from freighter.app, or keep playing the demo.";
  if (/insufficient|underfunded|balance/i.test(m)) return "Not enough testnet XLM for fees. Fund this account with Friendbot, then retry.";
  if (/already.*check|checked in/i.test(m)) return "Already checked in today (UTC). Come back tomorrow to extend your streak.";
  if (/mission.*(done|complete|already)/i.test(m)) return "Mission already completed. Each mission pays out once.";
  return m.length > 220 ? m.slice(0, 220) + "…" : m;
}

// ---------------------------------------------------------------- rendering
const MEDAL_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="14" r="5.2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8.5 9.5 6 3h4l2 4 2-4h4l-2.5 6.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="m12 11.4.9 1.8 2 .3-1.45 1.4.35 2L12 16l-1.8.9.35-2L8.7 13.5l2-.3.9-1.8Z" fill="currentColor"/></svg>`;
const CHECK_SVG = `<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function buildMissions() {
  els.missionGrid.innerHTML = MISSIONS.map((m) => `
    <article class="panel mission" id="mission-${m.id}">
      <div class="mission-top">
        <span class="mission-num">${m.id}</span>
        <h3>${m.title}</h3>
        <span class="mission-points">+${m.points} <small>pts</small></span>
      </div>
      <p>${m.desc}</p>
      <div class="proof-row">
        <input type="text" id="proof-${m.id}" placeholder="${m.proofHint}" autocomplete="off" spellcheck="false" aria-label="Proof for ${m.title}" />
        <button class="btn btn-small btn-primary" type="button" data-complete="${m.id}">Complete</button>
      </div>
      <span class="mission-status" id="mission-status-${m.id}">Not completed yet</span>
    </article>`).join("");
  els.missionGrid.querySelectorAll("[data-complete]").forEach((btn) => {
    btn.addEventListener("click", () => onCompleteMission(Number(btn.dataset.complete)));
  });
}
function buildBadges() {
  els.badgeGrid.innerHTML = BADGES.map((b) => `
    <article class="panel badge" id="badge-${b.bit}">
      <span class="badge-medal">${MEDAL_SVG}</span>
      <h3>${b.name}</h3>
      <p>${b.desc}</p>
      <span class="badge-state">Locked</span>
    </article>`).join("");
}

function render() {
  const p = player;
  els.statPoints.textContent = p.points;
  els.statStreak.textContent = p.streak;
  els.statBest.innerHTML = `${p.best_streak}<small>days</small>`;
  els.statCheckins.textContent = p.checkins;

  const { cur, next } = levelFor(p.points);
  els.levelNote.textContent = `Level: ${cur.name}`;
  if (next) {
    const span = next.min - cur.min;
    els.levelBar.style.width = `${Math.min(100, ((p.points - cur.min) / span) * 100)}%`;
    els.levelNext.textContent = `${next.min - p.points} pts to ${next.name}`;
  } else {
    els.levelBar.style.width = "100%";
    els.levelNext.textContent = "Maximum orbit reached.";
  }

  const checkedToday = p.last_day === utcDay();
  els.streakNote.textContent = checkedToday
    ? "Checked in today. Streak secured."
    : p.streak > 0 ? "Check in today to keep the streak alive."
    : "Check in today to start a streak.";
  els.checkinTitle.textContent = checkedToday ? "Checked in for today" : "Daily check-in";
  const nextStreak = p.last_day === utcDay() - 1 ? p.streak + 1 : 1;
  els.checkinHint.textContent = checkedToday
    ? "Your next check-in opens at 00:00 UTC. Missions are still open below."
    : `Earn ${10 + Math.min(nextStreak, 10) * 2} points today (10 base + streak bonus).`;
  els.checkinBtn.disabled = busy || checkedToday;
  els.checkinBtn.innerHTML = checkedToday ? `${CHECK_SVG} Done for today` : "Daily Check-In";
  els.checkinBtn.classList.toggle("btn-done", checkedToday);
  els.checkinBtn.classList.toggle("btn-primary", !checkedToday);

  for (const m of MISSIONS) {
    const done = Boolean(p.missions & (1 << (m.id - 1)));
    const card = $(`mission-${m.id}`);
    if (!card) continue;
    card.classList.toggle("is-done", done);
    card.querySelector(".mission-num").innerHTML = done ? CHECK_SVG : m.id;
    $(`mission-status-${m.id}`).textContent = done ? "Completed" : "Not completed yet";
    const btn = card.querySelector("[data-complete]");
    const input = $(`proof-${m.id}`);
    btn.disabled = busy || done;
    btn.textContent = done ? "Done" : "Complete";
    btn.classList.toggle("btn-done", done);
    btn.classList.toggle("btn-primary", !done);
    input.disabled = busy || done;
    if (done) input.placeholder = "Proof recorded";
  }
  for (const b of BADGES) {
    const open = Boolean(p.badges & (1 << b.bit));
    const card = $(`badge-${b.bit}`);
    if (!card) continue;
    card.classList.toggle("is-open", open);
    card.querySelector(".badge-state").textContent = open ? "Unlocked" : "Locked";
  }

  const live = mode === "live";
  els.modePill.textContent = live ? "LIVE · TESTNET" : "DEMO MODE";
  els.modePill.className = `pill ${live ? "pill-live" : "pill-demo"}`;
  els.playerIdentity.textContent = live && walletAddress
    ? `Pilot ${shortAddr(walletAddress)} — progress lives on-chain in the Soroban contract.`
    : "Demo pilot — progress is stored only in this browser.";
  els.modeNote.textContent = live
    ? "Live mode: check-ins and missions are Soroban contract calls signed with Freighter on Stellar testnet."
    : "Demo mode mirrors the on-chain contract rules exactly and saves to localStorage. Nothing leaves your browser.";
  els.connectBtn.disabled = busy;
  els.connectBtn.lastChild.textContent = live && walletAddress
    ? ` ${shortAddr(walletAddress)}` : " Connect Freighter";
}

// ---------------------------------------------------------------- leaderboard
const DEMO_BOARD = [
  { name: "NovaPilot", addr: "GDEMOPILOT7XK2QWERTYUIOPASDFGHJKLZXCVBNM1234567890AB", points: 612, streak: 14 },
  { name: "orbit.ana", addr: "GDEMOANA8PLKJHGFDSAQWERTYUIOPZXCVBNM0987654321CD", points: 480, streak: 9 },
  { name: "StellarFox", addr: "GDEMOFOX3MNBVCXZLKJHGFDSAPOIUYTREWQ1122334455EF", points: 395, streak: 7 },
  { name: "cadet_jun", addr: "GDEMOJUN5QAZWSXEDCRFVTGBYHNUJMIKOLP6677889900GH", points: 260, streak: 5 },
  { name: "LumenLark", addr: "GDEMOLARK9PLOKMIJNUHBYGVTFCRDXESZAQ1357924680IJ", points: 175, streak: 3 },
  { name: "rookie_ray", addr: "GDEMORAY2ZXCVBNMASDFGHJKLQWERTYUIOP2468013579KL", points: 90, streak: 2 },
];

function renderBoard(rows, { demo, note }) {
  const sorted = [...rows].sort((a, b) => b.points - a.points).slice(0, 10);
  els.leaderboardList.innerHTML = sorted.length ? sorted.map((r, i) => `
    <li class="${r.you ? "is-you" : ""}">
      <span class="rank">${i + 1}</span>
      <span class="lb-who">
        <span class="lb-name">${escapeHtml(r.name)}${r.you ? " (you)" : ""}</span>
        <span class="lb-addr">${escapeHtml(shortAddr(r.addr))}</span>
      </span>
      <span class="lb-stats">
        <span class="lb-points">${r.points} pts</span>
        <span class="lb-streak">${r.streak}-day streak</span>
      </span>
    </li>`).join("")
    : `<li><span class="lb-who"><span class="lb-name">No pilots yet — be the first to check in.</span></span></li>`;
  els.leaderboardBadge.textContent = demo ? "DEMO DATA" : "ON-CHAIN · TESTNET";
  els.leaderboardBadge.className = `pill ${demo ? "pill-demo" : "pill-live"}`;
  els.leaderboardSub.textContent = demo
    ? "Sample pilots for demo mode. Your demo score is ranked in live."
    : "Read directly from the Soroban contract via Stellar RPC.";
  els.leaderboardNote.textContent = note || "";
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function demoBoard() {
  const rows = DEMO_BOARD.map((r) => ({ ...r }));
  rows.push({ name: mode === "live" && walletAddress ? shortAddr(walletAddress) : "Demo Pilot",
              addr: walletAddress || "GDEMOYOU0000000000000000000000000000000000000000000",
              points: player.points, streak: player.streak, you: true });
  renderBoard(rows, { demo: true,
    note: CONTRACT_DEPLOYED
      ? "Could not read the contract right now, so demo data is shown instead."
      : "The contract is not deployed yet (config.js), so the leaderboard shows demo data." });
}
async function refreshBoard() {
  if (!CONTRACT_DEPLOYED) { demoBoard(); return; }
  try {
    const rows = await readLeaderboardOnChain();
    renderBoard(rows, { demo: false, note: `Contract ${shortAddr(CONTRACT_ID)} · ${rows.length} pilot(s) shown.` });
  } catch (err) {
    console.warn("Leaderboard RPC read failed:", err);
    demoBoard();
  }
}

// ------------------------------------------------- Stellar / Freighter (lazy CDN)
let sdkPromise = null, freighterPromise = null;
function loadSdk() {
  if (!sdkPromise) sdkPromise = import("https://esm.sh/@stellar/stellar-sdk");
  return sdkPromise;
}
function loadFreighter() {
  if (!freighterPromise) freighterPromise = import("https://esm.sh/@stellar/freighter-api");
  return freighterPromise;
}

function normalizePlayer(raw) {
  const p = emptyPlayer();
  if (!raw) return p;
  const get = (k) => (raw instanceof Map ? raw.get(k) : raw[k]);
  for (const k of Object.keys(p)) {
    const v = get(k);
    if (v !== undefined && v !== null) p[k] = Number(v);
  }
  return p;
}

// Read-only contract call via simulation (no signature, no fees).
async function simulateRead(fnName, args = []) {
  const Sdk = await loadSdk();
  const server = new Sdk.rpc.Server(CFG.rpcUrl);
  const source = walletAddress || Sdk.Keypair.random().publicKey();
  const account = new Sdk.Account(source, "0");
  const contract = new Sdk.Contract(CONTRACT_ID);
  const tx = new Sdk.TransactionBuilder(account, {
    fee: Sdk.BASE_FEE, networkPassphrase: CFG.networkPassphrase,
  }).addOperation(contract.call(fnName, ...args)).setTimeout(60).build();
  const sim = await server.simulateTransaction(tx);
  if (Sdk.rpc.Api.isSimulationError(sim)) {
    throw new Error(`Contract read failed: ${sim.error || "simulation error"}`);
  }
  if (!sim.result || !sim.result.retval) throw new Error("Contract returned no value.");
  return Sdk.scValToNative(sim.result.retval);
}

async function readLeaderboardOnChain() {
  const Sdk = await loadSdk();
  const count = Number(await simulateRead("player_count"));
  if (!count) return [];
  const addrsRaw = await simulateRead("get_players", [
    Sdk.nativeToScVal(0, { type: "u32" }),
    Sdk.nativeToScVal(Math.min(count, 50), { type: "u32" }),
  ]);
  const addrs = (Array.isArray(addrsRaw) ? addrsRaw : [])
    .map((a) => (typeof a === "string" ? a : a && a.toString ? a.toString() : ""))
    .filter(Boolean).slice(0, 20);
  const rows = [];
  for (const addr of addrs) {
    try {
      const raw = await simulateRead("get_player", [new Sdk.Address(addr).toScVal()]);
      const p = normalizePlayer(raw);
      rows.push({ name: shortAddr(addr), addr, points: p.points, streak: p.streak,
                  you: addr === walletAddress });
    } catch (e) { console.warn("get_player failed for", addr, e); }
  }
  return rows;
}

async function fetchOnChainPlayer() {
  const Sdk = await loadSdk();
  const raw = await simulateRead("get_player", [new Sdk.Address(walletAddress).toScVal()]);
  player = normalizePlayer(raw);
}

// Build -> simulate -> assemble -> Freighter sign -> send -> poll.
async function invokeContract(fnName, args) {
  const Sdk = await loadSdk();
  const freighter = await loadFreighter();
  const server = new Sdk.rpc.Server(CFG.rpcUrl);
  const account = await server.getAccount(walletAddress)
    .catch(() => { throw new Error("Account not found on testnet. Fund it with Friendbot first, then retry."); });
  const contract = new Sdk.Contract(CONTRACT_ID);
  const tx = new Sdk.TransactionBuilder(account, {
    fee: Sdk.BASE_FEE, networkPassphrase: CFG.networkPassphrase,
  }).addOperation(contract.call(fnName, ...args)).setTimeout(120).build();

  const sim = await server.simulateTransaction(tx);
  if (Sdk.rpc.Api.isSimulationError(sim)) {
    throw new Error(sim.error || "The contract rejected this call (already done today / mission completed?).");
  }
  const prepared = Sdk.rpc.assembleTransaction(tx, sim).build();

  const signed = await freighter.signTransaction(prepared.toXDR(), {
    networkPassphrase: CFG.networkPassphrase, address: walletAddress,
  });
  if (signed && signed.error) throw new Error(signed.error.message || String(signed.error));
  const signedXdr = typeof signed === "string" ? signed : signed.signedTxXdr;
  if (!signedXdr) throw new Error("Freighter did not return a signed transaction.");

  const sent = await server.sendTransaction(
    Sdk.TransactionBuilder.fromXDR(signedXdr, CFG.networkPassphrase));
  if (sent.status === "ERROR") throw new Error("Transaction was rejected by the network. Please retry.");

  for (let i = 0; i < 30; i++) {
    const res = await server.getTransaction(sent.hash);
    if (res.status === "SUCCESS") {
      return res.returnValue ? Sdk.scValToNative(res.returnValue) : null;
    }
    if (res.status === "FAILED") throw new Error("Transaction failed on-chain. No points were changed.");
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error("Transaction is taking a while to confirm. Check Stellar Expert, then refresh.");
}

// ---------------------------------------------------------------- actions
function setBusy(v) { busy = v; render(); }

async function onConnect() {
  if (busy) return;
  if (mode === "live" && walletAddress) {
    toast(`Connected as ${shortAddr(walletAddress)} on Stellar testnet.`, "ok");
    return;
  }
  setBusy(true);
  els.walletStatus.textContent = "Looking for Freighter…";
  try {
    const freighter = await loadFreighter();
    const conn = await freighter.isConnected();
    if (conn && conn.error) throw new Error(conn.error.message || "Freighter not detected.");
    if (!conn || conn.isConnected === false) {
      throw new Error("Freighter not detected. Install it from freighter.app, unlock it, and set it to Testnet.");
    }
    const access = await freighter.requestAccess();
    if (access && access.error) throw new Error(access.error.message || "Access denied in Freighter.");
    const address = access && (access.address || access.publicKey);
    if (!address) throw new Error("Freighter did not share an address.");

    walletAddress = address;
    mode = "live";
    if (CONTRACT_DEPLOYED) {
      try { await fetchOnChainPlayer(); }
      catch (e) { console.warn(e); player = emptyPlayer();
        toast("Connected, but your on-chain record could not be read yet. Check in to create it."); }
    } else {
      player = emptyPlayer();
      toast("Wallet connected. The contract is not deployed yet, so on-chain play opens after deployment — demo mode still works.", "err");
    }
    els.walletStatus.innerHTML =
      `Connected: <strong>${shortAddr(walletAddress)}</strong> · Stellar testnet` +
      (CONTRACT_DEPLOYED ? "" : " · contract pending deployment");
    render(); refreshBoard();
    if (CONTRACT_DEPLOYED) toast("Wallet connected. Welcome aboard, pilot.", "ok");
  } catch (err) {
    els.walletStatus.textContent =
      "Could not connect Freighter. Demo mode is ready below — no wallet needed.";
    toast(friendlyError(err), "err");
  } finally { setBusy(false); }
}

function onPlayDemo() {
  mode = "demo";
  walletAddress = null;
  player = loadDemoPlayer();
  els.walletStatus.textContent =
    "Demo mode: same rules as the contract, saved in this browser only.";
  render(); refreshBoard();
  document.getElementById("play").scrollIntoView({ behavior: "smooth" });
  toast("Demo mode on. Hit Daily Check-In to earn your first points.", "ok");
}

async function onCheckIn() {
  if (busy) return;
  if (mode === "demo") {
    try {
      const earned = demoCheckIn();
      render(); refreshBoard();
      toast(`Check-in complete: +${earned} points. Streak: ${player.streak} day(s).`, "ok");
    } catch (err) { toast(friendlyError(err), "err"); }
    return;
  }
  if (!CONTRACT_DEPLOYED) {
    toast("The contract is not deployed yet, so live check-ins are not open. Play the demo meanwhile.", "err");
    return;
  }
  setBusy(true);
  try {
    const Sdk = await loadSdk();
    toast("Sending check-in… approve it in Freighter.");
    const raw = await invokeContract("check_in", [new Sdk.Address(walletAddress).toScVal()]);
    if (raw) player = normalizePlayer(raw); else await fetchOnChainPlayer();
    render(); refreshBoard();
    toast(`On-chain check-in confirmed. Streak: ${player.streak} day(s), ${player.points} points.`, "ok");
  } catch (err) { toast(friendlyError(err), "err"); }
  finally { setBusy(false); }
}

async function onCompleteMission(id) {
  if (busy) return;
  const mission = MISSIONS.find((m) => m.id === id);
  const proof = ($(`proof-${id}`).value || "").trim();
  if (!proof) { toast("Paste a proof (tx hash or link) first — missions are self-attested.", "err"); return; }
  if (mode === "demo") {
    try {
      const earned = demoCompleteMission(mission, proof);
      render(); refreshBoard();
      toast(`${mission.title} complete: +${earned} points.`, "ok");
    } catch (err) { toast(friendlyError(err), "err"); }
    return;
  }
  if (!CONTRACT_DEPLOYED) {
    toast("The contract is not deployed yet, so live missions are not open. Play the demo meanwhile.", "err");
    return;
  }
  setBusy(true);
  try {
    const Sdk = await loadSdk();
    toast(`Submitting ${mission.title}… approve it in Freighter.`);
    const raw = await invokeContract("complete_mission", [
      new Sdk.Address(walletAddress).toScVal(),
      Sdk.nativeToScVal(mission.id, { type: "u32" }),
      Sdk.nativeToScVal(proof, { type: "string" }),
    ]);
    if (raw) player = normalizePlayer(raw); else await fetchOnChainPlayer();
    render(); refreshBoard();
    toast(`${mission.title} recorded on-chain: +${mission.points} points.`, "ok");
  } catch (err) { toast(friendlyError(err), "err"); }
  finally { setBusy(false); }
}

// ---------------------------------------------------------------- hero orbit canvas
// A planet with tilted orbit rings and a satellite. The satellite flies
// faster and its trail grows as the player's streak / points grow.
function startOrbitCanvas() {
  const canvas = els.canvas;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let w = 0, h = 0, stars = [];
  const TILT = -0.42; // orbit ring tilt (radians)

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = Math.max(1, w * dpr);
    canvas.height = Math.max(1, h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    stars = Array.from({ length: Math.min(190, Math.floor(w * h / 6500)) }, () => ({
      x: Math.random() * w, y: Math.random() * h,
      r: Math.random() * 1.5 + 0.3, tw: Math.random() * Math.PI * 2,
    }));
  }
  resize();
  window.addEventListener("resize", resize);

  function orbitPoint(cx, cy, rx, ry, angle) {
    const x = Math.cos(angle) * rx, y = Math.sin(angle) * ry;
    return [cx + x * Math.cos(TILT) - y * Math.sin(TILT),
            cy + x * Math.sin(TILT) + y * Math.cos(TILT)];
  }

  let t = 0, last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const energy = 1 + Math.min(player.streak, 14) * 0.16 + Math.min(player.points, 600) / 900;
    if (!reduced) t += dt * 0.55 * energy;

    ctx.clearRect(0, 0, w, h);
    for (const s of stars) {
      const a = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(now / 900 + s.tw));
      ctx.globalAlpha = a; ctx.fillStyle = "#cfe4ff";
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    const cx = w > 760 ? w * 0.72 : w * 0.5;
    const cy = h * 0.52;
    const R = Math.min(w, h) * (w > 760 ? 0.21 : 0.26); // planet radius
    const rings = [1.55, 2.05, 2.6];

    // back halves of the orbit rings
    for (const k of rings) {
      ctx.strokeStyle = "rgba(56,225,255,0.20)"; ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let a = Math.PI; a <= Math.PI * 2.001; a += 0.05) {
        const [x, y] = orbitPoint(cx, cy, R * k, R * k * 0.36, a);
        a === Math.PI ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // planet glow + body
    const glow = ctx.createRadialGradient(cx, cy, R * 0.4, cx, cy, R * 2.1);
    glow.addColorStop(0, "rgba(245,150,50,0.34)");
    glow.addColorStop(0.55, "rgba(56,140,255,0.13)");
    glow.addColorStop(1, "rgba(56,140,255,0)");
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(cx, cy, R * 2.1, 0, Math.PI * 2); ctx.fill();

    const body = ctx.createRadialGradient(cx - R * 0.45, cy - R * 0.5, R * 0.15, cx, cy, R * 1.15);
    body.addColorStop(0, "#ffe3a3"); body.addColorStop(0.35, "#f5b942");
    body.addColorStop(0.72, "#c96a2e"); body.addColorStop(1, "#5e2f4d");
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();

    // surface bands
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
    ctx.globalAlpha = 0.16; ctx.fillStyle = "#fff3d6";
    for (const off of [-0.45, -0.1, 0.3, 0.62]) {
      ctx.beginPath();
      ctx.ellipse(cx, cy + R * off, R * 1.05, R * 0.13, -0.12, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1; ctx.restore();

    // front halves of the rings
    for (const k of rings) {
      ctx.strokeStyle = "rgba(56,225,255,0.42)"; ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let a = 0; a <= Math.PI + 0.001; a += 0.05) {
        const [x, y] = orbitPoint(cx, cy, R * k, R * k * 0.36, a);
        a === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // satellite + trail on the middle ring
    const trailLen = 14 + Math.min(46, player.streak * 3 + Math.floor(player.points / 25));
    for (let i = trailLen; i >= 0; i--) {
      const a = t - i * 0.022;
      const [x, y] = orbitPoint(cx, cy, R * rings[1], R * rings[1] * 0.36, a);
      const f = 1 - i / (trailLen + 1);
      ctx.globalAlpha = f * 0.75;
      ctx.fillStyle = "#38e1ff";
      ctx.beginPath(); ctx.arc(x, y, 1 + f * 2.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    const [sx, sy] = orbitPoint(cx, cy, R * rings[1], R * rings[1] * 0.36, t);
    ctx.save();
    ctx.translate(sx, sy); ctx.rotate(t + TILT);
    ctx.fillStyle = "#eaf6ff";
    ctx.fillRect(-3.4, -3.4, 6.8, 6.8);                       // body
    ctx.fillStyle = "#2b8cff";
    ctx.fillRect(-13, -2.4, 8, 4.8); ctx.fillRect(5, -2.4, 8, 4.8); // panels
    ctx.fillStyle = "#f5b942";
    ctx.beginPath(); ctx.arc(0, 0, 2.1, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // small moon on the outer ring, opposite phase
    const [mx, my] = orbitPoint(cx, cy, R * rings[2], R * rings[2] * 0.36, -t * 0.6 + 2.2);
    const moon = ctx.createRadialGradient(mx - 3, my - 3, 1, mx, my, 11);
    moon.addColorStop(0, "#ffffff"); moon.addColorStop(1, "#8fa5cc");
    ctx.fillStyle = moon;
    ctx.beginPath(); ctx.arc(mx, my, 8, 0, Math.PI * 2); ctx.fill();

    if (!reduced) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- init
function init() {
  if (CONTRACT_DEPLOYED) {
    els.contractLink.textContent = shortAddr(CONTRACT_ID);
    els.contractLink.href = `https://stellar.expert/explorer/testnet/contract/${CONTRACT_ID}`;
    els.contractLink.title = CONTRACT_ID;
  } else {
    els.contractLink.textContent = "pending deployment";
    els.contractLink.removeAttribute("href");
    els.contractLink.title = "Set contractId in config.js after deploying to testnet.";
  }
  buildMissions();
  buildBadges();
  render();
  refreshBoard();
  startOrbitCanvas();
  els.connectBtn.addEventListener("click", onConnect);
  els.demoBtn.addEventListener("click", onPlayDemo);
  els.checkinBtn.addEventListener("click", onCheckIn);
  els.refreshBoardBtn.addEventListener("click", () => { refreshBoard(); toast("Leaderboard refreshed."); });
}
init();
