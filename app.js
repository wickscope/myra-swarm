/* MYRA SNIPER — live PAPER swarm viewer (read-only).
   Reads the swarm frame from Supabase (publishable key, SELECT only under RLS) via Realtime,
   with REST polling as a fallback. Never writes anything.
   WebGL cinematic arena (three.js + bloom) with a Canvas2D fallback. */
(() => {
'use strict';
// Build guard: a stale cached HTML paired with a newer/older script is the classic way to end up stuck on "Connecting".
// If the HTML we were loaded with is not this build, reload once under a fresh URL (the service worker is network-first).
const BUILD = '22';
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
const FAM = { trend: '#4C9CFF', reversion: '#1AE0C8', scalp: '#B8FF3D', breakout: '#FFB020', momentum: '#FF4FA3', copy: '#FF7A2F' };
const FAM_LABEL = { trend: 'tight', reversion: 'reclaim', scalp: 'depth', breakout: 'wick', momentum: 'tick', copy: 'copy' };
const UP = '#3DFFB0', DN = '#FF3B4A', RED = '#E01B12', WARN = '#C4A574';
const PT = { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit', second: '2-digit' };
const usd = (v, d = 2) => (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const sgn = (v, d = 2) => (v > 0 ? '+' : v < 0 ? '-' : '') + '$' + Math.abs(v).toFixed(d);
const tPT = (sec) => new Date(sec * 1000).toLocaleTimeString('en-US', PT) + ' PT';
const fmtPx = (p) => p == null ? '—' : p >= 1000 ? p.toLocaleString('en-US', { maximumFractionDigits: 1 }) : p >= 1 ? p.toFixed(3) : p.toPrecision(4);
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
const hexA = (hex, a) => { const n = parseInt(String(hex).replace('#', ''), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a))})`; };

/* ------------------------------------------------------------------ data */
let F = null, lastEvent = 0, transport = '—', lastRx = 0;
const dbTrades = new Map();
// realtime can burst; keep only the newest frame and process at most 4/s (liveness still updates instantly)
let pendF = null, procT = 0, lastProc = 0;
function onFrame(f) {
  if (!f || window.__myraHold) return; lastRx = Date.now();
  if (!F) { processFrame(f); return; }
  pendF = f; if (procT) return;
  procT = setTimeout(() => { procT = 0; const g = pendF; pendF = null; if (g) processFrame(g); }, Math.max(0, 250 - (performance.now() - lastProc)));
}
let lastSave = 0;
function saveFrame(f, agents, cols) {
  const n = Date.now(); if (n - lastSave < 10000) return; lastSave = n;
  try {
    sessionStorage.setItem('myra-last-frame', JSON.stringify({
      t: f.t, agents, cols, families: f.families, equity: f.equity, start: f.start, goal: f.goal, peak: f.peak,
      cash: f.cash, exposure: f.exposure, counts: f.counts, coin: f.coin, pairs: f.pairs, events: f.events,
      trades: f.trades, risk: f.risk, scalp: f.scalp, breaker: f.breaker, mode: f.mode, style: f.style, v: f.v,
      started: f.started, next: f.next, curve: f.curve, leaders: f.leaders, regime: f.regime, upnl: f.upnl, sniper: f.sniper
    }));
  } catch (e) {}
}
function processFrame(f) {
  lastProc = performance.now();
  const agents = (f.agents && f.agents.length) ? f.agents : (F && F.agents);
  const cols = f.cols || (F && F.cols);
  if (!agents || !cols) return;
  f.agents = agents; f.cols = cols;
  const first = !F; F = f;
  const nc = cols.length; F.A = agents.map((r) => { const o = {}; for (let i = 0; i < nc; i++) o[cols[i]] = r[i]; return o; });
  saveFrame(f, agents, cols);
  // each piece is isolated: one failing renderer must never keep the page on "Connecting"
  safe(() => { if (first) { layout(); lastEvent = (f.events && f.events.length) ? f.events[f.events.length - 1].i : 0; } else ingest(f.events || []); });
  safe(() => { if (glArena) glArena.sync(F); });
  safe(nqWatch); safe(renderStatus); safe(renderShots); safe(drawSpark);
}
function loadCachedFrame() {
  try {
    const raw = sessionStorage.getItem('myra-last-frame');
    if (!raw || F) return;
    const f = JSON.parse(raw);
    if (f && f.agents && f.cols) { processFrame(f); lastRx = 0; }
  } catch (e) {}
}
const cfg = window.MYRA_CONFIG || {};
let sb = null;
// REST read of the one frame row, with a hard timeout so a stalled connection can never wedge the app
async function fetchFrame() {
  const ac = window.AbortController ? new AbortController() : null; const to = setTimeout(() => { if (ac) ac.abort(); }, 4000);
  try {
    const r = await fetch(`${cfg.supabaseUrl}/rest/v1/swarm_frame?id=eq.1&select=frame`, { headers: { apikey: cfg.supabaseKey }, cache: 'no-store', signal: ac ? ac.signal : undefined });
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
    .on('postgres_changes', { event: '*', schema: 'public', table: 'swarm_frame' }, (p) => { if (p.new && p.new.frame) { transport = 'realtime'; onFrame(p.new.frame); } })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'swarm_trades' }, (p) => { if (p.new) dbTrades.set(p.new.id, p.new); })
    .subscribe((st) => {
      if (st === 'SUBSCRIBED') transport = 'realtime';
      else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') { transport = 'polling'; setTimeout(() => { if (Date.now() - lastRx > 4000) subscribe(); }, 4000); }
    });
}
function connect() {
  loadCachedFrame();
  if (!cfg.supabaseUrl) { transport = 'local'; localPoll(); return; }
  // 1) first paint from REST immediately; 2) REST keeps polling whenever no frame arrived for 3s (never waits on realtime)
  poll(true);
  setInterval(() => { if (!document.hidden && (!F || Date.now() - lastRx > 3000)) { transport = 'polling'; poll(); } }, 1500);
  // 3) realtime on top, fully optional: if the library or the socket fails, polling carries on
  try {
    if (window.supabase) {
      sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: false, autoRefreshToken: false } });
      subscribe();
      Promise.resolve(sb.from('swarm_trades').select('*').order('ts', { ascending: false }).limit(120)).then(({ data }) => (data || []).forEach((t) => dbTrades.set(t.id, t))).catch(() => {});
    }
  } catch (e) { console.warn('MYRA realtime unavailable, polling only', e && e.message); }
  // phones/laptops kill websockets in the background: on wake, fetch now and resubscribe
  const wake = () => { if (document.hidden) return; poll(); if (sb && Date.now() - lastRx > 3000) { try { subscribe(); } catch (e) {} } };
  document.addEventListener('visibilitychange', wake); window.addEventListener('online', wake); window.addEventListener('pageshow', wake);
}
async function localPoll() {
  try { const r = await fetch('state.json', { cache: 'no-store' }); if (r.ok) onFrame(await r.json()); } catch (e) {}
  setTimeout(localPoll, 1500);
}

/* ---------------------------------------------------------- equity + spark */
let shownEq = null, lastEqTarget = null, eqFlash = 0, eqFlashDir = 0;
function tickEquity(dt) {
  if (!F || F.equity == null) return;
  const target = F.equity;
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
function drawSpark() {
  const c = $('eqSpark'); if (!c || !F) return;
  const cv0 = F.curve || []; const sk = cv0.length + '|' + JSON.stringify(cv0[cv0.length - 1]) + '|' + F.equity + '|' + c.clientWidth; if (sk === sparkKey) return; sparkKey = sk;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(120, c.clientWidth || 160), h = Math.max(36, c.clientHeight || 44);
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
  const raw = (F.curve || []).map((p) => Array.isArray(p) ? +p[1] : +p).filter((v) => Number.isFinite(v));
  if (F.equity != null) raw.push(F.equity);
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
function ingest(evs) {
  const fresh = evs.filter((e) => e.i > lastEvent); if (!fresh.length) return;
  lastEvent = fresh[fresh.length - 1].i;
  if (glArena) glArena.ingest(fresh.filter((e) => e.k !== 'scan'));
}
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
const REGIME = { dead: 'market quiet', warmup: 'warming up', range: 'range, scanning', trend_up: 'uptrend', trend_down: 'downtrend · sitting out', vol_expand: 'volatile, scanning' };
const coinOf = (p) => String(p || '').replace('USDT', '');
function nowPT() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { dow: { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[p.weekday], m: (+p.hour) * 60 + (+p.minute) };
}
// MYRA's NQ sniper trades RTH entries only: 6:30 AM to 12:45 PM PT, Mon to Fri
function nqLine() {
  const sn = F && F.sniper; if (!sn || sn.err || sn.last == null) return '';
  if (sn.pos) return `NQ · in a trade · ${sn.pos > 0 ? 'long' : 'short'} ${sgn((sn.last - sn.entry) * sn.pos * 2)}`;
  if (sn.pending) return 'NQ · armed';
  const { dow, m } = nowPT();
  if (dow >= 1 && dow <= 5 && m >= 390 && m < 765) return 'NQ · watching';
  const toMon = dow === 6 || dow === 0 || (dow === 5 && m >= 765);
  return toMon ? 'NQ opens Mon 6:30 AM PT' : 'NQ opens 6:30 AM PT';
}
function renderStatus() {
  if (!F) { setT('stTxt', 'Connecting…'); setC('status', 'status'); return; }
  const sn = F.sniper && !F.sniper.err ? F.sniper : null; const nqPos = sn ? (sn.pos || 0) : 0;
  const open = F.A.filter((a) => a.upnl != null);
  let t, cls = 'status';
  if (F.breaker) { t = 'Breaker tripped · trading paused'; cls += ' dn'; }
  else if (open.length || nqPos) {
    const parts = [];
    if (open.length) {
      const seen = new Set(); open.forEach((a) => seen.add(`${a.state === 'short' ? 'short' : 'long'} ${coinOf(a.pair)}`));
      const up = F.upnl != null ? F.upnl : open.reduce((x, a) => x + (a.upnl || 0), 0);
      parts.push(`${[...seen].join(', ')} ${sgn(up)}`);
    }
    if (nqPos && !open.length) { const pts = (sn.last - sn.entry) * nqPos * 2; parts.push(`${nqPos > 0 ? 'long' : 'short'} NQ ${sgn(pts)}`); }
    const tot = (open.length ? (F.upnl || 0) : 0) + (nqPos ? (sn.last - sn.entry) * nqPos * 2 : 0);
    t = 'In a trade: ' + parts.join(' · '); cls += ' trade ' + (tot >= 0 ? 'up' : 'dn');
  } else {
    const sig = [...new Set(F.A.filter((a) => a.state === 'signal').map((a) => coinOf(a.pair)))];
    if (sig.length) { t = 'Lining up a shot: ' + sig.join(', '); cls += ' aim'; }
    else { const rg = F.regime && (F.regime.sol || F.regime.name); t = 'Watching: ' + (REGIME[rg] || (rg ? String(rg).replace(/_/g, ' ') : 'getting set')); }
  }
  setT('stTxt', t); setC('status', cls); setT('nqTxt', nqLine());
}
let snPrev = null;
function nqWatch() { // a real NQ fill / exit fires the visual shot too
  const sn = F && F.sniper; if (!sn || sn.err) return; const k = { n: sn.n || 0, pos: sn.pos || 0 };
  if (snPrev && glArena && glArena.fire) {
    if (k.n > snPrev.n) { const lt = (sn.trades || []).slice(-1)[0]; glArena.fire(lt && lt.pnl > 0 ? 'win' : 'loss'); }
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
  if (!F) return;
  const m = new Map(dbTrades); (F.trades || []).forEach((t) => m.set(t.id, t));
  const grp = new Map();
  for (const t of m.values()) {
    if (t.pnl == null) continue; const ts = typeof t.ts === 'string' ? Date.parse(t.ts) / 1000 : t.ts;
    const base = String(t.agent || '').replace(/\d+$/, '').replace(/-T$/, ''); const k = `${Math.round(ts / 10)}|${t.pair}|${t.leader || base}`;
    const g = grp.get(k) || { ts, pnl: 0, c: coinOf(t.pair) }; g.pnl += t.pnl; g.ts = Math.max(g.ts, ts); grp.set(k, g);
  }
  const L = [...grp.values()];
  const sn = F.sniper && !F.sniper.err ? F.sniper : null; if (sn) for (const t of (sn.trades || [])) L.push({ ts: nyTs(t.exit_t), pnl: t.pnl, c: 'NQ' });
  L.sort((a, b) => b.ts - a.ts);
  const top = L.slice(0, 6);
  const key = top.map((x) => x.c + x.pnl.toFixed(3) + ago(x.ts)).join('|'); if (key === shotsKey) return; shotsKey = key;
  const el = $('shots'); if (!el) return;
  el.innerHTML = '<span class="lbl">LAST SHOTS</span>' + (top.length ? top.map((x) => { const hit = x.pnl > 0.0005; return `<span class="shot ${hit ? 'hit' : 'miss'}"><i></i>${sgn(x.pnl)}<em>${x.c}${x.ts ? ' · ' + ago(x.ts) : ''}</em></span>`; }).join('') : '<span class="none">none yet</span>');
}

/* ---------------------------------------------------------------- live */
function liveTick() {
  const rx = lastRx ? (Date.now() - lastRx) / 1000 : 1e9;
  let age = rx;
  if (F && F.t) age = Math.max(lastRx ? 0 : rx, Date.now() / 1000 - F.t);
  if (!F) age = 1e9;
  setC('live', 'live ' + (age < 8 ? 'on' : age < 40 ? 'stale' : 'off'));
  setT('liveTxt', !F ? (performance.now() > 9000 ? 'OFFLINE · retrying' : 'CONNECTING') : age < 8 ? `LIVE ${Math.max(0, age).toFixed(1)}s` : age < 40 ? `STALE ${age.toFixed(0)}s` : `OFFLINE · last ${new Date(F.t * 1000).toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' })} PT`);
  if ((ltN++ & 7) === 0) { const st = glArena && glArena.stats ? glArena.stats() : null; $('live').title = `transport: ${transport} · ${glArena ? glArena.kind : 'no arena'}` + (glArena && glArena.fps ? ` · ${glArena.fps().toFixed(0)} fps` : '') + (st ? ` · q${st.tier}` : ''); }
  if ((ltN % 60) === 1) { renderStatus(); renderShots(); } // clock-driven bits (NQ session, "5m ago")
  const off = !!F && age >= 40; if (off !== offNow) { offNow = off; document.body.classList.toggle('offline', off); }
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
