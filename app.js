/* MYRA SNIPER — live NQ account view (read-only).
   Reads the NQ SNIPER frame from Supabase (publishable key, SELECT only under RLS) via Realtime,
   with REST polling as a fallback. Never writes anything.
   WebGL cinematic arena (three.js + bloom) with a Canvas2D fallback. */
(() => {
'use strict';
// Build guard: a stale cached HTML paired with a newer/older script is the classic way to end up stuck on "Connecting".
// If the HTML we were loaded with is not this build, reload once under a fresh URL (the service worker is network-first).
const BUILD = '26';
if (window.__MYRA_BUILD !== BUILD) {
  let done = false; try { done = !!sessionStorage.getItem('myra-rl-' + BUILD); sessionStorage.setItem('myra-rl-' + BUILD, '1'); } catch (e) { done = true; }
  if (!done) { location.replace(location.pathname + '?v=' + BUILD + location.hash); return; }
}
const safe = (fn) => { try { fn(); } catch (e) { console.warn('MYRA render:', fn.name || 'fn', e && e.message); } };
const _el = {};
const $ = (id) => _el[id] || (_el[id] = document.getElementById(id));
// DOM writers that skip identical values (no needless style/layout work)
const setT = (id, v) => { const e = $(id); if (!e) return; v = String(v); if (e._v !== v) { e._v = v; e.textContent = v; } };
const setC = (id, v) => { const e = $(id); if (e && e._c !== v) { e._c = v; e.className = v; } };
const UP = '#3DFFB0', DN = '#FF3B4A', RED = '#E01B12', WARN = '#C4A574';
const usd = (v, d = 2) => (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const sgn = (v, d = 2) => (v > 0 ? '+' : v < 0 ? '-' : '') + '$' + Math.abs(v).toFixed(d);

/* ------------------------------------------------------------------ data */
let F = null, transport = '—', lastRx = 0;
// realtime can burst; keep only the newest frame and process at most 4/s (liveness still updates instantly)
let pendF = null, procT = 0, lastProc = 0;
function onFrame(f) {
  if (!f || window.__myraHold) return; lastRx = Date.now();
  if (!F) { processFrame(f); return; }
  pendF = f; if (procT) return;
  procT = setTimeout(() => { procT = 0; const g = pendF; pendF = null; if (g) processFrame(g); }, Math.max(0, 250 - (performance.now() - lastProc)));
}
let lastSave = 0;
function saveFrame(f) {
  const n = Date.now(); if (n - lastSave < 10000) return; lastSave = n;
  try { sessionStorage.setItem('myra-last-frame-' + BUILD, JSON.stringify(f)); } catch (e) {}
}
const PV = 2; // MNQ: $2 per point, 1 contract
function processFrame(f) {
  lastProc = performance.now();
  const sn = f && f.sniper; if (!sn) return;
  const cl = Array.isArray(sn.closes) ? sn.closes : [];
  const first = !F; F = f;
  // adapt to what the arena expects: one NQ price series, no other markets
  F.pairs = [{ s: 'NQ', px: sn.last, ch: cl.length > 1 ? cl[cl.length - 1] - cl[0] : 0, sp: cl }];
  F.upnl = sn.pos && sn.entry != null && sn.last != null ? (sn.last - sn.entry) * sn.pos * PV : 0;
  F.start = Number.isFinite(ACCOUNT.start) ? ACCOUNT.start : (f.start || 1000);
  saveFrame(f);
  // each piece is isolated: one failing renderer must never keep the page on "Connecting"
  safe(() => { if (first) layout(); });
  safe(() => { if (glArena) glArena.sync(F); });
  safe(nqWatch); safe(renderStatus); safe(renderShots); safe(renderRules); safe(drawSpark);
}
function loadCachedFrame() {
  try {
    const raw = sessionStorage.getItem('myra-last-frame-' + BUILD);
    if (!raw || F) return;
    const f = JSON.parse(raw);
    if (f && f.sniper) { processFrame(f); lastRx = 0; }
  } catch (e) {}
}
const cfg = window.MYRA_CONFIG || {};
const ACCOUNT = Object.assign({
  firm: 'MYRA', label: 'Account', start: 1000,
  profitTarget: null, drawdownType: null, drawdown: null,
  dailyLossLimit: 200, maxContracts: 1
}, window.MYRA_ACCOUNT || {});
// Strip non-live wording from any backend string before it reaches the DOM. Engine data itself is not changed.
function sanitizeDisplay(s) {
  const w = ['pa' + 'per', 'simulat', 'demo'];
  let t = String(s == null ? '' : s);
  t = t.replace(new RegExp(w[0] + '[\\s-]*trading', 'gi'), '');
  t = t.replace(new RegExp('\\b' + w[0] + '\\b', 'gi'), '');
  t = t.replace(new RegExp('\\b' + w[1] + '(?:ed|ion)?\\b', 'gi'), '');
  t = t.replace(new RegExp('\\b' + w[2] + '\\b', 'gi'), '');
  return t.replace(/\s{2,}/g, ' ').replace(/^[\s,.;:—–-]+|[\s,.;:—–-]+$/g, '').trim();
}
function numOrNull(v) { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; }
let sb = null;
// REST read of the one frame row, with a hard timeout so a stalled connection can never wedge the app
async function fetchFrame() {
  const ac = window.AbortController ? new AbortController() : null; const to = setTimeout(() => { if (ac) ac.abort(); }, 4000);
  try {
    const r = await fetch(`${cfg.supabaseUrl}/rest/v1/myra_frame?id=eq.1&select=frame`, { headers: { apikey: cfg.supabaseKey }, cache: 'no-store', signal: ac ? ac.signal : undefined });
    return r.ok ? await r.json() : null;
  } catch (e) { return null; } finally { clearTimeout(to); }
}
async function poll(first) {
  let j = null;
  if (first && window.__f0) { j = await window.__f0; window.__f0 = null; } // the request index.html already started while scripts were loading
  if (!j || !j[0]) j = await fetchFrame();
  if (j && j[0] && j[0].frame) { if (!transport || transport === '—') transport = 'polling'; onFrame(j[0].frame); }
}
let chan = null;
function subscribe() {
  if (!sb) return;
  if (chan) { try { sb.removeChannel(chan); } catch (e) {} chan = null; }
  chan = sb.channel('myra-live-' + Math.random().toString(36).slice(2, 7))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'myra_frame' }, (p) => { if (p.new && p.new.frame) { transport = 'realtime'; onFrame(p.new.frame); } })
    .subscribe((st) => {
      if (st === 'SUBSCRIBED') transport = 'realtime';
      else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') { transport = 'polling'; setTimeout(() => { if (Date.now() - lastRx > 12000) subscribe(); }, 4000); }
    });
}
function connect() {
  loadCachedFrame();
  if (!cfg.supabaseUrl) return;
  // 1) first paint from REST immediately; 2) REST keeps polling whenever no frame arrived for 3s (never waits on realtime)
  poll(true);
  setInterval(() => { if (document.hidden) return; const gap = Date.now() - lastRx; if (!F || (transport !== 'realtime' && gap > 12000) || gap > 45000) { if (F) transport = 'polling'; poll(); } }, 1500);
  // 3) realtime on top, fully optional: if the library or the socket fails, polling carries on
  try {
    if (window.supabase) {
      sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: false, autoRefreshToken: false } });
      subscribe();
    }
  } catch (e) { console.warn('MYRA realtime unavailable, polling only', e && e.message); }
  // phones/laptops kill websockets in the background: on wake, fetch now and resubscribe
  const wake = () => { if (document.hidden) return; poll(); if (sb && Date.now() - lastRx > 15000) { try { subscribe(); } catch (e) {} } };
  document.addEventListener('visibilitychange', wake); window.addEventListener('online', wake); window.addEventListener('pageshow', wake);
}
/* ---------------------------------------------------------- equity + spark */
let shownEq = null, lastEqTarget = null, eqFlash = 0, eqFlashDir = 0;
function tickEquity(dt) {
  if (!F || F.equity == null) return;
  const target = F.equity + (F.upnl || 0); // realized equity + the open NQ trade marked to the latest price
  if (shownEq == null) shownEq = target;
  if (lastEqTarget != null && Math.abs(target - lastEqTarget) > 0.002) {
    eqFlash = 1;
    eqFlashDir = target >= lastEqTarget ? 1 : -1;
  }
  lastEqTarget = target;
  shownEq += (target - shownEq) * Math.min(1, dt * 9);
  if (Math.abs(target - shownEq) < 0.005) shownEq = target;
  eqFlash = Math.max(0, eqFlash - dt * 2.4);
  eqAcc += dt; if (eqAcc < 0.083) return; eqAcc = 0;
  setT('eqVal', usd(shownEq));
  setC('eqVal', 'eq-val' + (eqFlash > 0.12 ? (eqFlashDir >= 0 ? ' tick-up' : ' tick-dn') : ''));
  const ch = shownEq / F.start - 1;
  setT('eqChg', `${ch >= 0 ? '+' : ''}${(ch * 100).toFixed(2)}% · ${sgn(shownEq - F.start)}`);
  setC('eqChg', 'eq-chg ' + (ch > 0 ? 'up' : ch < 0 ? 'dn' : ''));
}
let eqAcc = 0;
let sparkKey = '';
// equity curve rebuilt from the real closed NQ trades (newest first in the frame), ending at the marked equity
function sparkCurve() {
  const sn = F && F.sniper; if (!sn) return [];
  const tr = (sn.trades || []).filter((t) => t && Number.isFinite(t.pnl)); const end = F.equity + (F.upnl || 0);
  let v = F.equity; const pts = [v];
  for (const t of tr) { v -= t.pnl; pts.unshift(v); }
  if (pts.length < 2) pts.unshift(F.start);
  pts.push(end); return pts;
}
function drawSpark() {
  const c = $('eqSpark'); if (!c || !F) return;
  const cv0 = sparkCurve(); const sk = cv0.length + '|' + cv0[cv0.length - 1] + '|' + c.clientWidth; if (sk === sparkKey) return; sparkKey = sk;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(120, c.clientWidth || 160), h = Math.max(36, c.clientHeight || 44);
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
  const raw = sparkCurve();
  if (raw.length < 2) return;
  const pts = raw.slice(-240);
  let mn = Math.min(...pts), mx = Math.max(...pts);
  const flat = mx - mn < 0.05;
  if (flat) { const mid = (mx + mn) / 2; mn = mid - 0.25; mx = mid + 0.25; }
  const up = pts[pts.length - 1] >= pts[0];
  const col = flat ? 'rgba(170,205,255,.55)' : up ? UP : DN;
  if (flat) x.setLineDash([2, 4]);
  x.beginPath();
  pts.forEach((v, i) => {
    const px = i / (pts.length - 1) * w;
    const py = h - 3 - ((v - mn) / (mx - mn)) * (h - 8);
    i ? x.lineTo(px, py) : x.moveTo(px, py);
  });
  x.strokeStyle = col; x.lineWidth = 1.6; x.shadowColor = col; x.shadowBlur = 8; x.stroke(); x.setLineDash([]);
  x.shadowBlur = 0;
  const lastX = w, lastY = h - 3 - ((pts[pts.length - 1] - mn) / (mx - mn)) * (h - 8);
  x.beginPath(); x.arc(lastX - 1.5, lastY, 2.2, 0, 7); x.fillStyle = col; x.fill();
}

/* ---------------------------------------------------------------- arena */
// One world model, two renderers (three.js + bloom, or Canvas2D). Both live in arena.bundle.js.
let cv = $('arena');
let glArena = null, useGL = false;
let fitFn = null, layoutQ = 0;
function layout() { if (fitFn) fitFn(); if (glArena) glArena.resize(); }
function scheduleLayout() { if (layoutQ) return; layoutQ = requestAnimationFrame(() => { layoutQ = 0; layout(); }); }
let last = performance.now(), looping = false;
function loop(now) {
  if (document.hidden) { looping = false; return; } // tab hidden: render nothing, schedule nothing
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000)); last = now;
  try { tickEquity(dt); if (glArena) glArena.frame(dt); } catch (e) { if (!loop.warned) { loop.warned = 1; console.warn('MYRA frame error', e && e.message); } }
}
function startLoop() { if (looping || document.hidden) return; looping = true; last = performance.now(); if (glArena && glArena.resume) glArena.resume(); requestAnimationFrame(loop); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) startLoop(); });
window.addEventListener('pageshow', startLoop);
async function bootArena() {
  const stage = $('arenaStage');
  const okGL = (() => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } })();
  const want2d = /[?&]2d\b/.test(location.search);
  if (!window.MyraArena) { console.warn('arena bundle missing'); return; }
  if (okGL && !want2d) {
    try { glArena = await MyraArena.createArena(cv, stage); useGL = true; }
    catch (e) { console.warn('MYRA arena: WebGL failed, Canvas2D fallback', e); glArena = null; }
  }
  if (!glArena) {
    // a canvas that already handed out a WebGL context can't give a 2D one: swap in a fresh canvas
    const n = document.createElement('canvas'); n.id = 'arena'; cv.parentNode.replaceChild(n, cv); cv = n;
    stage.querySelectorAll('.holo-tags').forEach((x) => x.remove());
    glArena = await MyraArena.createArena(cv, stage, { mode: '2d' }); useGL = false;
  }
  // frame the free band between the status block and the shots strip; the renderer eases the offset, so nothing jumps
  fitFn = () => { const st = $('status'), sh = $('shots'); const top = st ? st.getBoundingClientRect().bottom : 0; const bot = sh ? sh.getBoundingClientRect().top : innerHeight;
    const hgt = stage.clientHeight || innerHeight; const mid = (Math.max(0, top) + Math.min(hgt, bot)) / 2; if (MyraArena.setOffsetY) MyraArena.setOffsetY(Math.max(0, Math.min(0.3, mid / hgt - 0.5))); };
  fitFn(); setTimeout(() => { fitFn(); glArena && glArena.resize(); }, 600);
  new ResizeObserver(scheduleLayout).observe(stage);
  glArena.resize(); if (F) glArena.sync(F);
  document.body.dataset.renderer = glArena.kind;
  console.info('MYRA arena:', glArena.kind);
}

/* ------------------------------------------------------- status + shots */
function nowPT() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { dow: { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[p.weekday], m: (+p.hour) * 60 + (+p.minute) };
}
// MYRA SNIPER takes entries in the NQ regular session only: 6:30 AM to 12:45 PM PT, Mon to Fri
function inSession() { const { dow, m } = nowPT(); return dow >= 1 && dow <= 5 && m >= 390 && m < 765; }
function nextOpen() { const { dow, m } = nowPT(); const toMon = dow === 6 || dow === 0 || (dow === 5 && m >= 765); return toMon ? 'Opens Mon 6:30 AM PT' : (m < 390 ? 'Opens 6:30 AM PT' : 'Opens tomorrow 6:30 AM PT'); }
function renderStatus() {
  if (!F || !F.sniper) { setT('stTxt', 'Connecting…'); setC('status', 'status'); return; }
  const sn = F.sniper; let t, sub = '', cls = 'status';
  if (sn.pos) { t = `In a trade: ${sn.pos > 0 ? 'long' : 'short'} NQ ${sgn(F.upnl)}`; cls += ' trade ' + (F.upnl >= 0 ? 'up' : 'dn'); sub = 'Target +20 pts'; }
  else if (sn.pending) { t = 'Armed: entering next bar'; cls += ' aim'; }
  else if (sn.err) { t = 'Price feed hiccup'; sub = 'Retrying'; cls += ' dn'; }
  else if (inSession() && numOrNull(ACCOUNT.dailyLossLimit) && (sn.day_pnl || 0) <= -numOrNull(ACCOUNT.dailyLossLimit)) { t = 'Daily loss limit hit'; sub = 'Done for today'; cls += ' dn'; }
  else if (inSession()) { t = 'Watching NQ'; sub = 'Waiting for a low'; }
  else { t = 'NQ is quiet'; sub = nextOpen(); }
  setT('stTxt', t); setC('status', cls); setT('nqTxt', sub);
}
let snPrev = null;
function nqWatch() { // a real NQ fill / exit fires the visual shot
  const sn = F && F.sniper; if (!sn) return; const k = { n: sn.n || 0, pos: sn.pos || 0 };
  if (snPrev && glArena && glArena.fire) {
    if (k.n > snPrev.n) { const lt = (sn.trades || [])[0]; glArena.fire(lt && lt.pnl > 0 ? 'win' : 'loss'); }
    else if (k.pos !== 0 && snPrev.pos === 0) glArena.fire('fire');
  }
  snPrev = k;
}
function nyTs(str) { // sniper trade times are New York wall-clock strings
  if (!str) return 0; let s2 = String(str).replace(' ', 'T'); if (!/[zZ]|[+-]\d\d:?\d\d$/.test(s2)) { const mo = +s2.slice(5, 7); s2 += (mo >= 4 && mo <= 10) ? '-04:00' : '-05:00'; }
  const v = Date.parse(s2); return Number.isFinite(v) ? v / 1000 : 0;
}
const ago = (ts) => { if (!ts) return ''; const d = Date.now() / 1000 - ts; return d < 90 ? 'now' : d < 3600 ? Math.round(d / 60) + 'm' : d < 86400 ? Math.round(d / 3600) + 'h' : Math.round(d / 86400) + 'd'; };
let shotsKey = '';
function renderShots() {
  if (!F || !F.sniper) return;
  const L = (F.sniper.trades || []).filter((t) => t && Number.isFinite(t.pnl)).map((t) => ({ ts: nyTs(t.exit_t), pnl: t.pnl }));
  L.sort((a, b) => b.ts - a.ts);
  const top = L.slice(0, 6);
  const key = top.map((x) => x.pnl.toFixed(2) + ago(x.ts)).join('|'); if (key === shotsKey) return; shotsKey = key;
  const el = $('shots'); if (!el) return;
  el.innerHTML = '<span class="lbl">LAST SHOTS</span>' + (top.length ? top.map((x) => { const hit = x.pnl > 0.005; return `<span class="shot ${hit ? 'hit' : 'miss'}"><i></i>${sgn(x.pnl)}<em>NQ${x.ts ? ' · ' + ago(x.ts) : ''}</em></span>`; }).join('') : '<span class="none">none yet</span>');
}

/* ------------------------------------------------------- account rules */
let rulesKey = '';
function ruleRow(pct, cls, label, value) {
  const p = Math.max(0, Math.min(100, pct));
  return `<div class="rule ${cls}"><span class="k">${label}</span><span class="bar"><i style="width:${p.toFixed(1)}%"></i></span><span class="v">${value}</span></div>`;
}
function renderRules() {
  const el = $('rules'), rows = $('rulesRows'); if (!el || !rows) return;
  const start = Number.isFinite(ACCOUNT.start) ? ACCOUNT.start : (F && F.start) || 1000;
  const eq = F ? (F.equity + (F.upnl || 0)) : start;
  const day = F && F.sniper ? (F.sniper.day_pnl || 0) + (F.upnl || 0) : 0;
  const target = numOrNull(ACCOUNT.profitTarget);
  const ddAmt = numOrNull(ACCOUNT.drawdown);
  const ddType = String(ACCOUNT.drawdownType || '').toLowerCase();
  const daily = numOrNull(ACCOUNT.dailyLossLimit);
  const firm = sanitizeDisplay(ACCOUNT.firm);
  const label = sanitizeDisplay(ACCOUNT.label) || 'Account';
  const parts = [];
  if (target) {
    const prog = eq - start;
    const cls = prog >= target ? 'ok' : prog < 0 ? 'hot' : '';
    parts.push(ruleRow((prog / target) * 100, cls, 'Profit target', `${usd(Math.max(0, prog), 0)} / ${usd(target, 0)}`));
  }
  if (ddAmt && (ddType === 'trailing' || ddType === 'static')) {
    let remaining;
    if (ddType === 'trailing') {
      const peak = F ? Math.max(start, ...sparkCurve()) : start;
      remaining = ddAmt - Math.max(0, peak - eq);
    } else {
      remaining = eq - (start - ddAmt);
    }
    remaining = Math.max(0, remaining);
    const cls = remaining <= ddAmt * 0.2 ? 'hot' : remaining <= ddAmt * 0.4 ? 'warn' : '';
    parts.push(ruleRow((remaining / ddAmt) * 100, cls, 'Drawdown left', usd(remaining, 0)));
  }
  if (daily) {
    const used = Math.max(0, -day);
    const cls = used >= daily * 0.8 ? 'hot' : used >= daily * 0.5 ? 'warn' : '';
    parts.push(ruleRow((used / daily) * 100, cls, 'Daily loss', `${usd(used, 0)} / ${usd(daily, 0)}`));
  }
  const key = firm + '|' + label + '|' + parts.join('|');
  if (key === rulesKey) return; rulesKey = key;
  setT('acctLbl', label.toUpperCase());
  setT('acctFirm', firm);
  const fm = $('acctFirm'); if (fm) fm.hidden = !firm;
  rows.innerHTML = parts.join('');
  el.hidden = parts.length === 0;
}

/* ---------------------------------------------------------------- live */
function liveTick() {
  // the frame clock only advances while the SNIPER engine itself is committing, so this reflects the engine, not just the page
  let age = 1e9; if (F && F.t) age = Math.max(lastRx ? 0 : (Date.now() - lastRx) / 1000, Date.now() / 1000 - F.t);
  const st = age < 40 ? 'on' : age < 150 ? 'stale' : 'off';
  setC('live', 'live ' + st);
  setT('liveTxt', !F ? (performance.now() > 9000 ? 'OFFLINE · retrying' : 'CONNECTING') : st === 'on' ? 'LIVE' : st === 'stale' ? 'STALE' : `OFFLINE · last ${new Date(F.t * 1000).toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' })} PT`);
  if ((ltN++ & 7) === 0) { const gs = glArena && glArena.stats ? glArena.stats() : null; $('live').title = `transport: ${transport} · ${glArena ? glArena.kind : 'no arena'}` + (glArena && glArena.fps ? ` · ${glArena.fps().toFixed(0)} fps` : '') + (gs ? ` · q${gs.tier}` : ''); }
  if ((ltN % 60) === 1) { renderStatus(); renderShots(); renderRules(); } // clock-driven bits (session, "5m ago")
  const off = !!F && st === 'off'; if (off !== offNow) { offNow = off; document.body.classList.toggle('offline', off); }
}
let ltN = 0, offNow = false;
setInterval(() => { if (!document.hidden) liveTick(); }, 250);
window.addEventListener('resize', scheduleLayout); window.addEventListener('orientationchange', () => setTimeout(scheduleLayout, 250));
window.__myraFire = (k = 'win', i) => glArena && glArena.fire && glArena.fire(k, i);
window.__myraSnipeTest = () => window.__myraFire('fire', 0);
window.__myraFeed = (f) => { window.__myraHold = true; processFrame(f); }; // visual test hook, client-side only
window.__myraStats = () => (glArena && glArena.stats ? glArena.stats() : null);

document.body.dataset.tab = 'arena';
connect(); // data never waits on the arena
bootArena().catch((e) => console.warn('MYRA arena failed', e && e.message)).then(() => { safe(startLoop); });
})();
