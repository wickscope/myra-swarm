/* MYRA Swarm Control — live PAPER swarm viewer.
   Reads the swarm frame from Supabase (publishable key, SELECT only under RLS) via Realtime,
   with REST polling as a fallback. Never writes anything.
   WebGL cinematic arena (three.js + bloom) with a Canvas2D fallback. */
(() => {
'use strict';
const $ = (id) => document.getElementById(id);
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
function onFrame(f) {
  if (!f) return;
  const agents = (f.agents && f.agents.length) ? f.agents : (F && F.agents);
  const cols = f.cols || (F && F.cols);
  if (!agents || !cols) return;
  f.agents = agents; f.cols = cols;
  const first = !F; F = f; lastRx = Date.now();
  F.A = agents.map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]])));
  try {
    sessionStorage.setItem('myra-last-frame', JSON.stringify({
      t: f.t, agents, cols, families: f.families, equity: f.equity, start: f.start, goal: f.goal, peak: f.peak,
      cash: f.cash, exposure: f.exposure, counts: f.counts, coin: f.coin, pairs: f.pairs, events: f.events,
      trades: f.trades, risk: f.risk, scalp: f.scalp, breaker: f.breaker, mode: f.mode, style: f.style, v: f.v,
      started: f.started, next: f.next, curve: f.curve, leaders: f.leaders, regime: f.regime, upnl: f.upnl
    }));
  } catch (e) {}
  if (first) { layout(); lastEvent = (f.events && f.events.length) ? f.events[f.events.length - 1].i : 0; }
  else ingest(f.events || []);
  syncAgents();
  if (glArena) { glArena.sync(F); }
  renderHeader(); renderTicker(); drawSpark();
  if (activeTab !== 'arena') renderTab();
  renderLog();
}
function loadCachedFrame() {
  try {
    const raw = sessionStorage.getItem('myra-last-frame');
    if (!raw || F) return;
    const f = JSON.parse(raw);
    if (f && f.agents && f.cols) { onFrame(f); lastRx = 0; }
  } catch (e) {}
}
const cfg = window.MYRA_CONFIG || {};
let sb = null;
async function poll() {
  try {
    const r = await fetch(`${cfg.supabaseUrl}/rest/v1/swarm_frame?id=eq.1&select=frame`, { headers: { apikey: cfg.supabaseKey }, cache: 'no-store' });
    if (r.ok) { const j = await r.json(); if (j[0]) onFrame(j[0].frame); }
  } catch (e) { /* offline */ }
}
async function connect() {
  loadCachedFrame();
  if (!cfg.supabaseUrl || !window.supabase) { transport = 'local'; return localPoll(); }
  sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: false, autoRefreshToken: false } });
  await poll();
  const { data } = await sb.from('swarm_trades').select('*').order('ts', { ascending: false }).limit(120);
  (data || []).forEach((t) => dbTrades.set(t.id, t));
  sb.channel('myra-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'swarm_frame' }, (p) => { if (p.new && p.new.frame) { transport = 'realtime'; onFrame(p.new.frame); } })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'swarm_trades' }, (p) => { if (p.new) dbTrades.set(p.new.id, p.new); })
    .subscribe((st) => { if (st === 'SUBSCRIBED') transport = 'realtime'; });
  setInterval(() => { if (Date.now() - lastRx > 5000) { transport = 'polling'; poll(); } }, 3000);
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
  const el = $('eqVal');
  if (!el) return;
  el.textContent = usd(shownEq);
  el.className = 'eq-val' + (eqFlash > 0.12 ? (eqFlashDir >= 0 ? ' tick-up' : ' tick-dn') : '');
  const ch = shownEq / F.start - 1;
  const chEl = $('eqChg');
  chEl.textContent = `${ch >= 0 ? '+' : ''}${(ch * 100).toFixed(2)}% · ${sgn(shownEq - F.start)} today`;
  chEl.className = 'eq-chg ' + (ch > 0 ? 'up' : ch < 0 ? 'dn' : '');
}
function drawSpark() {
  const c = $('eqSpark'); if (!c || !F) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(120, c.clientWidth || 160), h = Math.max(36, c.clientHeight || 44);
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
  const raw = (F.curve || []).map((p) => Array.isArray(p) ? +p[1] : +p).filter((v) => Number.isFinite(v));
  if (F.equity != null) raw.push(F.equity);
  if (raw.length < 2) return;
  const pts = raw.slice(-240);
  let mn = Math.min(...pts), mx = Math.max(...pts);
  if (mx - mn < 0.05) { const mid = (mx + mn) / 2; mn = mid - 0.25; mx = mid + 0.25; }
  const up = pts[pts.length - 1] >= pts[0];
  const col = up ? UP : DN;
  x.beginPath();
  pts.forEach((v, i) => {
    const px = i / (pts.length - 1) * w;
    const py = h - 3 - ((v - mn) / (mx - mn)) * (h - 8);
    i ? x.lineTo(px, py) : x.moveTo(px, py);
  });
  x.strokeStyle = col; x.lineWidth = 1.6; x.shadowColor = col; x.shadowBlur = 8; x.stroke();
  x.shadowBlur = 0;
  const lastX = w, lastY = h - 3 - ((pts[pts.length - 1] - mn) / (mx - mn)) * (h - 8);
  x.beginPath(); x.arc(lastX - 1.5, lastY, 2.2, 0, 7); x.fillStyle = col; x.fill();
}

/* ---------------------------------------------------------------- arena */
let cv = $('arena');
let ctx = null;
let glArena = null, useGL = false;
let W = 360, H = 400, DPR = 1, C = { x: 0, y: 0 }, R = {};
const sectors = new Map();
const sprites = new Map();
const parts = [], labels = [], shots = [], beams = [], zaps = [];
const myraImg = new Image(); myraImg.src = 'img/myra-256.png';
let starTex2d = null;
function makeStar(size) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d'); const cx = size / 2, cy = size / 2;
  const g = x.createRadialGradient(cx, cy, 1, cx, cy, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.45, 'rgba(255,255,255,0.25)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, size, size);
  x.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? size * 0.16 : size * 0.38;
    const a = -Math.PI / 2 + i * Math.PI / 5;
    i ? x.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r) : x.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  x.closePath(); x.fillStyle = '#fff'; x.fill();
  return c;
}
starTex2d = makeStar(96);

const spriteCache = {};
function botSprite(color, role, grey) {
  const k = color + role + grey; if (spriteCache[k]) return spriteCache[k];
  const rad = 8, pad = 11, c = document.createElement('canvas'); c.width = c.height = Math.ceil((rad + pad) * 2 * DPR);
  const x = c.getContext('2d'); x.scale(DPR, DPR); const o = rad + pad; const col = grey ? '#4A403C' : color;
  const eye = grey ? '#1A1413' : '#F6F3EE';
  if (!grey) {
    const halo = x.createRadialGradient(o, o, rad * 0.35, o, o, rad + pad);
    halo.addColorStop(0, hexA(col, 0.55)); halo.addColorStop(0.45, hexA(col, 0.22)); halo.addColorStop(1, hexA(col, 0));
    x.fillStyle = halo; x.beginPath(); x.arc(o, o, rad + pad, 0, Math.PI * 2); x.fill();
  }
  x.beginPath(); x.arc(o, o, rad, 0, Math.PI * 2); x.fillStyle = col; x.fill();
  const eyes = [
    { cx: 0.1945, cy: -0.4176, rx: 0.118, ry: 0.178, rot: 63.6 * Math.PI / 180 },
    { cx: 0.6249, cy: -0.4988, rx: 0.092, ry: 0.178, rot: 63.0 * Math.PI / 180 }
  ];
  x.fillStyle = eye;
  eyes.forEach((e) => {
    x.save(); x.translate(o + e.cx * rad, o + e.cy * rad); x.rotate(e.rot);
    x.beginPath(); x.ellipse(0, 0, e.rx * rad, e.ry * rad, 0, 0, Math.PI * 2); x.fill(); x.restore();
  });
  spriteCache[k] = { c, o: c.width / DPR / 2 }; return spriteCache[k];
}

function layout() {
  if (useGL && glArena) { glArena.resize(); return; }
  if (!ctx || !cv) return;
  const rect = cv.getBoundingClientRect(); W = Math.max(280, rect.width); H = Math.max(280, rect.height);
  DPR = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0); for (const k in spriteCache) delete spriteCache[k];
  C = { x: W / 2, y: H * 0.46 };
  R = { core: Math.min(W, H) * 0.07, shield: Math.min(W, H) * 0.125, line: Math.min(W, H) * 0.185, inn: Math.min(W, H) * 0.215, out: Math.min(W, H) * 0.40, lab: Math.min(W, H) * 0.43, benchY: H * 0.92 };
  if (!F) return;
  const fams = (F.families && F.families.length) ? F.families : [...new Set((F.A || []).map((a) => a.family))];
  const N = Math.max(1, fams.length); sectors.clear();
  fams.forEach((f, i) => { const span = Math.PI * 2 / N, a0 = -Math.PI / 2 + i * span - span / 2; sectors.set(f, { i, key: f, a0, a1: a0 + span, mid: a0 + span / 2, span, pulse: 0, flash: 0 }); });
  homeAll();
}
function homeAll() {
  if (!F || useGL) return; const by = {};
  F.A.forEach((a) => (by[a.family] = by[a.family] || []).push(a));
  const tfR = { '1s': 0, '1m': 1, '3m': 2, '5m': 3 };
  for (const [fam, list] of Object.entries(by)) {
    const sec = sectors.get(fam); if (!sec) continue;
    const groups = { '1s': [], '1m': [], '3m': [], '5m': [] };
    list.forEach((a) => (groups[a.tf] || groups['1m']).push(a));
    const rings = 4, step = (R.out - R.inn) / rings;
    Object.keys(groups).forEach((tf) => {
      const ring = groups[tf]; const row = tfR[tf] ?? 1;
      const r = R.inn + step * (row + 0.5);
      ring.forEach((a, idx) => { const s = sprite(a);
        const t = ring.length === 1 ? 0.5 : idx / (ring.length - 1);
        const pad = sec.span * 0.14;
        s.ang = sec.a0 + pad + t * (sec.span - 2 * pad); s.hr = r; if (s.r == null || s.r === R.out) s.r = r; });
    });
  }
}
function sprite(a) {
  let s = sprites.get(a.id);
  if (!s) { const h = hash(a.id); s = { id: a.id, x: C.x, y: C.y, ang: 0, hr: R.out, r: null, ph: h * 6.28, glow: 0, flash: 0, grey: 0, bench: -1, a }; sprites.set(a.id, s); }
  s.a = a; return s;
}
let benchN = 0;
function syncAgents() {
  if (useGL || !F) return;
  F.A.forEach((a) => { const s = sprite(a); if (a.status === 'killed' && s.bench < 0) { s.bench = benchN++; } });
  if (sprites.size && sprites.values().next().value.r == null) homeAll();
}
function posOf(s) { return { x: C.x + Math.cos(s.ang) * s.r, y: C.y + Math.sin(s.ang) * s.r }; }
function targetR(s) {
  const st = s.a.state;
  if (st === 'long' || st === 'short') return R.line + 9 + (hash(s.id) * 6);
  if (st === 'signal') return R.line + 14 + hash(s.id) * 8;
  return s.hr;
}
function benchXY(i) { const per = Math.max(1, Math.floor((W - 24) / 11)); return { x: 14 + (i % per) * 11, y: R.benchY + Math.floor(i / per) * 11 }; }
function burst(x, y, col, n, sp = 2.4, life = 0.7) {
  for (let i = 0; i < Math.min(n, 14) && parts.length < 220; i++) { const a = Math.random() * 6.283, v = (0.3 + Math.random()) * sp * 60;
    parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, max: life, col, r: 0.8 + Math.random() * 1.6 }); }
}
function label(x, y, txt, col) { if (labels.length > 26) labels.shift(); labels.push({ x, y, txt, col, life: 1.3 }); }

const queue = [];
function ingest(evs) {
  const fresh = evs.filter((e) => e.i > lastEvent); if (!fresh.length) return;
  lastEvent = fresh[fresh.length - 1].i;
  if (glArena) glArena.ingest(fresh);
  const used = new Set(); const now = performance.now() / 1000; const step = Math.min(0.09, 1.3 / fresh.length);
  fresh.forEach((e, k) => {
    if (used.has(e.i)) return;
    if (e.k === 'order') { const out = fresh.find((o) => o.i > e.i && o.a === e.a && (o.k === 'fill' || o.k === 'reject') && !used.has(o.i)); if (out) used.add(out.i); e.out = out || null; }
    queue.push({ at: now + k * step, e });
  });
}
function fire(e) {
  if (useGL) return; // WebGL arena handles its own FX
  const sec = (e.a && sprites.get(e.a) && sectors.get(sprites.get(e.a).a.family)) || (e.p && sectors.get(e.p)); const s = e.a && sprites.get(e.a);
  if (e.k === 'scan') { if (sec) sec.pulse = 1; for (const sp of sprites.values()) if (sp.a.pair === e.p && sp.a.tf === e.tf && sp.a.status !== 'killed') sp.flash = Math.max(sp.flash, 0.6); return; }
  if (!s) { if (e.k === 'breaker') label(C.x, C.y - R.shield - 10, 'BREAKER TRIPPED', DN); return; }
  const col = FAM[s.a.family] || '#fff';
  if (e.k === 'signal') { s.glow = 1; s.flash = 1; const p = posOf(s); if (e.sg === 'ENTER') burst(p.x, p.y, col, 5, 0.8, 0.45); return; }
  if (e.k === 'order') { const p = posOf(s); shots.push({ s, x: p.x, y: p.y, sx: p.x, sy: p.y, t: 0, dur: 0.42, col, out: e.out, side: e.side, phase: 'in' }); return; }
  if (e.k === 'fill') { landFill(s, e, col); return; }
  if (e.k === 'reject') { if (sec) sec.flash = 1; return; }
  if (e.k === 'kill') { setTimeout(() => killFx(s, e), 700); return; }
}
function landFill(s, e, col) {
  burst(C.x, C.y, e.side === 'BUY' ? UP : (e.pnl >= 0 ? UP : DN), 26, 3.2, 0.8); coreFlash = 1;
  const p = posOf(s); beams.push({ s, life: 0.55, col: e.side === 'BUY' ? UP : (e.pnl >= 0 ? UP : DN) });
  label(p.x, p.y - 10, e.side === 'BUY' ? `BUY ${usd(e.usd || 0)}` : `${sgn(e.pnl || 0, 3)}`, e.side === 'BUY' ? UP : (e.pnl >= 0 ? UP : DN));
}
function killFx(s, e) {
  const p = posOf(s); burst(p.x, p.y, DN, 30, 2.6, 0.9); label(p.x, p.y - 12, 'KILLED', DN); s.grey = 1;
}
let coreFlash = 0;

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; const T = now / 1000;
  tickEquity(dt);
  while (queue.length && queue[0].at <= T) fire(queue.shift().e);
  if (useGL && glArena) {
    if (activeTab === 'arena') glArena.frame(dt);
  } else if (ctx) {
    draw(dt, T);
  }
  requestAnimationFrame(loop);
}

function draw(dt, T) {
  ctx.clearRect(0, 0, W, H);
  if (!F && !sprites.size) { ctx.fillStyle = '#8A7C76'; ctx.font = '500 12px "IBM Plex Mono",monospace'; ctx.textAlign = 'center'; ctx.fillText('connecting to live swarm…', W / 2, H / 2); return; }
  ctx.font = '600 10px "IBM Plex Sans",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const sec of sectors.values()) {
    sec.pulse = Math.max(0, sec.pulse - dt * 1.4); sec.flash = Math.max(0, sec.flash - dt * 2.2);
    ctx.beginPath(); ctx.arc(C.x, C.y, R.out, sec.a0 + 0.012, sec.a1 - 0.012); ctx.arc(C.x, C.y, R.inn, sec.a1 - 0.012, sec.a0 + 0.012, true); ctx.closePath();
    const col = FAM[sec.key] || '#8aa';
    ctx.fillStyle = hexA(col, sec.i % 2 ? 0.05 : 0.08); ctx.fill();
    if (sec.pulse > 0) { ctx.strokeStyle = hexA(col, 0.5 * sec.pulse); ctx.lineWidth = 1.2; ctx.stroke(); }
    const lx = C.x + Math.cos(sec.mid) * R.lab, ly = C.y + Math.sin(sec.mid) * R.lab;
    ctx.fillStyle = sec.pulse > 0.2 ? '#F3ECE8' : '#8A7C76'; ctx.fillText((FAM_LABEL[sec.key] || sec.key).toUpperCase(), lx, ly);
  }
  // core MYRA — no circular track
  coreFlash = Math.max(0, coreFlash - dt * 2);
  const g = ctx.createRadialGradient(C.x, C.y, 0, C.x, C.y, R.core * 2.0); g.addColorStop(0, `rgba(224,27,18,${0.16 + 0.28 * coreFlash})`); g.addColorStop(1, 'rgba(224,27,18,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(C.x, C.y, R.core * 2.2, 0, 7); ctx.fill();
  if (myraImg.complete && myraImg.naturalWidth) { const s = R.core * 2 * (1 + 0.015 * Math.sin(T * 1.1) + 0.08 * coreFlash); ctx.drawImage(myraImg, C.x - s / 2, C.y - s / 2 + Math.sin(T * 0.9) * 0.8, s, s); }
  // white risk star, fixed under MYRA, no orbit track
  const rs = R.core * 0.95, rx = C.x, ry = C.y + R.core * 1.55 + Math.sin(T * 1.05) * 1.2;
  if (starTex2d) ctx.drawImage(starTex2d, rx - rs / 2, ry - rs / 2, rs, rs);
  for (const s of sprites.values()) {
    const a = s.a, killed = a.status === 'killed'; let x, y;
    if (killed && s.grey >= 1) { const b = benchXY(s.bench); s.bx = s.bx == null ? posOf(s).x : s.bx + (b.x - s.bx) * Math.min(1, dt * 5); s.by = s.by == null ? posOf(s).y : s.by + (b.y - s.by) * Math.min(1, dt * 5); x = s.bx; y = s.by; }
    else {
      if (killed) s.grey = Math.min(1, s.grey + dt * 0.8);
      const tr = targetR(s); s.r += (tr - s.r) * Math.min(1, dt * 6);
      const jit = 0.8, sp = 3; const p = posOf(s);
      x = p.x + Math.sin(T * sp + s.ph) * jit; y = p.y + Math.cos(T * sp * 0.8 + s.ph) * jit;
    }
    const inPos = a.state === 'long' || a.state === 'short';
    s.glow = Math.max(a.state === 'signal' ? 0.7 : inPos ? 0.55 : 0.22, s.glow - dt * 0.9); s.flash = Math.max(0, s.flash - dt * 2.5);
    const col = FAM[a.family] || '#9AA';
    if (!killed) {
      const haloR = (inPos ? 16 : a.state === 'signal' ? 14 : 11) + s.glow * 6;
      const hg = ctx.createRadialGradient(x, y, 2, x, y, haloR);
      const hc = inPos ? (a.upnl >= 0 ? UP : DN) : col;
      hg.addColorStop(0, hexA(hc, 0.18 + 0.28 * s.glow)); hg.addColorStop(0.45, hexA(hc, 0.08 + 0.12 * s.glow)); hg.addColorStop(1, hexA(hc, 0));
      ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(x, y, haloR, 0, 7); ctx.fill();
    }
    const spr = botSprite(col, a.role, killed && s.grey > 0.5);
    ctx.globalAlpha = killed ? 0.75 : 0.88 + 0.12 * Math.max(s.flash, a.state !== 'idle' ? 1 : 0);
    ctx.drawImage(spr.c, x - spr.o, y - spr.o, spr.c.width / DPR, spr.c.height / DPR); ctx.globalAlpha = 1;
    s.x = x; s.y = y;
  }
  for (let i = shots.length - 1; i >= 0; i--) {
    const o = shots[i]; o.t += dt; const k = Math.min(1, o.t / o.dur);
    if (o.phase === 'in') { o.x = o.sx + (C.x - o.sx) * k; o.y = o.sy + (C.y - o.sy) * k; }
    ctx.strokeStyle = hexA(o.phase === 'out' ? DN : o.col, 0.75); ctx.lineWidth = 2; ctx.beginPath();
    ctx.moveTo(o.sx, o.sy); ctx.lineTo(o.x, o.y); ctx.stroke();
    if (k >= 1) {
      if (o.out && o.out.k === 'fill') landFill(o.s, o.out, o.col);
      shots.splice(i, 1);
    }
  }
  for (let i = beams.length - 1; i >= 0; i--) {
    const b = beams[i]; b.life -= dt;
    ctx.strokeStyle = hexA(b.col, b.life * 1.4); ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(C.x, C.y); ctx.lineTo(b.s.x, b.s.y); ctx.stroke();
    if (b.life <= 0) beams.splice(i, 1);
  }
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt;
    ctx.globalAlpha = Math.max(0, p.life / p.max); ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
    if (p.life <= 0) parts.splice(i, 1);
  }
  for (let i = labels.length - 1; i >= 0; i--) {
    const L = labels[i]; L.life -= dt; L.y -= 12 * dt;
    ctx.globalAlpha = Math.max(0, L.life); ctx.fillStyle = L.col; ctx.font = '600 10px "IBM Plex Mono",monospace'; ctx.fillText(L.txt, L.x, L.y); ctx.globalAlpha = 1;
    if (L.life <= 0) labels.splice(i, 1);
  }
}

async function bootArena() {
  const okGL = (() => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } })();
  if (okGL && window.MyraArena && typeof MyraArena.createArena === 'function') {
    try {
      glArena = await MyraArena.createArena(cv);
      useGL = true;
      const ro = new ResizeObserver(() => { if (glArena) glArena.resize(); });
      ro.observe($('arenaStage') || cv);
      glArena.resize();
      if (F) glArena.sync(F);
      console.info('MYRA arena: WebGL');
    } catch (e) {
      console.warn('MYRA arena: WebGL failed, Canvas2D fallback', e);
      useGL = false; glArena = null;
    }
  }
  if (!useGL) {
    ctx = cv.getContext('2d', { alpha: false });
    if (!ctx) {
      const n = document.createElement('canvas'); n.id = 'arena';
      cv.parentNode.replaceChild(n, cv); cv = n;
      ctx = cv.getContext('2d', { alpha: false });
    }
    layout();
    console.info('MYRA arena: Canvas2D');
  }
}

/* ---------------------------------------------------------------- chrome */
function renderHeader() {
  if (!F) return;
  const eq = F.equity;
  if (shownEq == null) { shownEq = eq; $('eqVal').textContent = usd(eq); }
  const open = F.A.filter((a) => a.upnl != null).length;
  $('kOpen').textContent = open; $('kFills').textContent = F.counts.fills; $('kRej').textContent = F.counts.rejects;
  $('kKill').textContent = F.A.filter((a) => a.status === 'killed').length; $('kAg').textContent = F.A.length;
  $('goalVal').textContent = usd(F.goal, 0);
  const prog = Math.max(0, (eq - F.start) / (F.goal - F.start));
  $('goalPct').textContent = `${(prog * 100).toFixed(2)}% of the way`;
  $('goalFill').style.width = Math.min(100, Math.max(0.6, prog * 100)) + '%';
  const nx = F.next && F.next['1m'] ? Math.max(0, Math.round(F.next['1m'] - Date.now() / 1000)) : null;
  const coin = (F.coin || (F.pairs[0] && F.pairs[0].s) || 'SOLUSDT').replace('USDT', '');
  const nAg = (F.A && F.A.length) || (F.scalp && F.scalp.n) || 0;
  const leaders = (F.leaders || []).map((l) => l.name).filter(Boolean);
  const fee = F.scalp && F.scalp.fee_taker != null ? `HL ${((F.scalp.fee_taker || 0) * 100).toFixed(3)}%/${((F.scalp.fee_maker || 0) * 100).toFixed(3)}%` : 'HL fees';
  const rg = (F.regime && (F.regime.sol || F.regime.name)) || '';
  const active = (F.regime && F.regime.active) || [];
  const rgLabel = rg ? String(rg).replace(/_/g, ' ') : '';
  const act = active.length ? 'own: ' + active.join(', ') : (rg && rg !== 'warmup' ? 'own sitting out' : '');
  const band = F.regime && F.regime.bandit;
  const btxt = band && Object.keys(band).length ? ' · bandit on' : '';
  $('hud').innerHTML =
    `<span>${coin}+BTC · ${nAg} agents · copy + adaptive</span>` +
    `<span>${rg ? 'REGIME ' + rgLabel.toUpperCase() + (act ? ' · ' + act : '') + btxt + ' · ' : ''}${fee} · own 1x · copy cap ${((F.scalp && F.scalp.leverage_cap) || 3)}x` +
    `${leaders.length ? ' · ' + leaders.join(', ') : ''}${nx != null ? ' · next 1m ' + nx + 's' : ''}</span>`;
  const chip = $('regimeChip');
  if (chip) {
    chip.hidden = !rg;
    chip.className = 'regime ' + (rg || '');
    chip.textContent = rg ? ('MYRA · ' + rgLabel) : '';
  }
}
function liveTick() {
  const el = $('live');
  const rx = lastRx ? (Date.now() - lastRx) / 1000 : 1e9;
  let age = rx;
  if (F && lastRx && Math.abs(Date.now() / 1000 - F.t) < 3600) age = Math.max(rx, Date.now() / 1000 - F.t);
  el.className = 'live ' + (age < 8 ? 'on' : age < 40 ? 'stale' : 'off');
  $('liveTxt').textContent = age < 8 ? `LIVE ${Math.max(0, age).toFixed(1)}s` : age < 40 ? `STALE ${age.toFixed(0)}s` : 'OFFLINE';
  el.title = `transport: ${transport}` + (useGL && glArena && glArena.fps ? ` · ${glArena.fps().toFixed(0)} fps` : useGL ? ' · webgl' : ' · canvas2d');
}
setInterval(liveTick, 250);
let tickerKey = '';
function renderTicker() {
  if (!F || !F.pairs) return;
  const key = F.pairs.map((p) => p.s + fmtPx(p.px)).join(); if (key === tickerKey) return; tickerKey = key;
  $('ticker').innerHTML = F.pairs.map((p) => `<span><b>${p.s.replace('USDT', '')}</b>${fmtPx(p.px)} <i class="${p.ch >= 0 ? 'up' : 'dn'}">${p.ch >= 0 ? '+' : ''}${(p.ch || 0).toFixed(2)}%</i></span>`).join('');
}
function evText(e) {
  if (e.k === 'fill') return e.side === 'BUY' ? [UP, `${e.a} bought ${e.p.replace('USDT', '')} ${usd(e.usd || 0)}${e.leader ? ' · ' + e.leader : ''}`] : [(e.pnl >= 0 ? UP : DN), `${e.a} sold ${e.p.replace('USDT', '')} ${sgn(e.pnl || 0, 3)}${e.leader ? ' · ' + e.leader : ''}`];
  if (e.k === 'reject') return [DN, `risk rejected ${e.a}: ${e.why}`];
  if (e.k === 'kill') return [WARN, `risk killed ${e.a}: ${e.why}`];
  if (e.k === 'signal') return ['#A7B2BF', `${e.a} ${e.sg === 'ENTER' ? 'entry' : 'exit'} signal`];
  if (e.k === 'breaker') return [DN, 'global breaker tripped'];
  return null;
}
function renderLog() {
  if (!F || !F.events) return;
  const ev = F.events.filter((e) => e.k !== 'scan' && e.k !== 'order').slice(-7).reverse();
  $('log').innerHTML = ev.map((e) => { const t = evText(e); return t ? `<div style="color:${t[0]}">${t[1]}</div>` : ''; }).join('');
}

let activeTab = 'arena', agentFilter = 'all';
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
  activeTab = b.dataset.t; document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.id === 'tab-' + activeTab));
  if (glArena) glArena.setVisible(activeTab === 'arena');
  if (activeTab === 'arena') requestAnimationFrame(layout); else if (F) renderTab();
  window.scrollTo({ top: 0 });
}));
const CHIPS = [['all', 'All'], ['long', 'In position'], ['killed', 'Killed'],
  ['copy', 'Copy'], ['reversion', 'Reclaim'], ['scalp', 'Depth'], ['trend', 'Tight'],
  ['1m', '1m']];
$('chips').innerHTML = CHIPS.map(([k, l]) => `<button data-f="${k}" class="${k === 'all' ? 'on' : ''}">${l}</button>`).join('');
$('chips').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; agentFilter = b.dataset.f;
  $('chips').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); renderTab(); });
function renderTab() {
  if (activeTab === 'agents') renderAgents(); else if (activeTab === 'trades') renderTrades(); else if (activeTab === 'risk') renderRisk();
}
function renderAgents() {
  const f = agentFilter; let L = F.A.filter((a) => f === 'all' || a.role === f || a.family === f || a.tf === f || a.leader === f || (f === 'long' && a.upnl != null) || (f === 'killed' && a.status === 'killed') || (f === 'copy' && (a.family === 'copy' || a.role === 'copy' || a.leader)));
  const rank = (a) => (a.upnl != null ? 0 : a.state === 'signal' ? 1 : a.status === 'killed' ? 3 : 2);
  L.sort((a, b) => rank(a) - rank(b) || (b.pnl + (b.upnl || 0)) - (a.pnl + (a.upnl || 0)));
  $('agentList').innerHTML = L.map((a) => { const col = FAM[a.family]; const pn = a.pnl + (a.upnl || 0); const st = a.status === 'killed' ? 'killed' : a.state; const who = a.leader ? ` · ${a.leader}` : '';
    return `<div class="row ${a.status === 'killed' ? 'killed' : ''}"><div class="dot" style="background:${col};box-shadow:0 0 8px ${col}"></div>
    <div class="nm"><b>${a.id}${who}</b><small>${a.strat} · ${a.pair.replace('USDT', '')} · ${a.tf}${a.note ? ' · ' + a.note : ''}</small></div>
    <div class="r"><span class="pill ${st}">${st}</span><div class="pn ${pn > 0 ? 'up' : pn < 0 ? 'dn' : ''}">${a.trades || a.upnl != null ? sgn(pn, 3) : '—'}</div></div></div>`; }).join('') || '<div class="empty">No agents match this filter.</div>';
}
function renderTrades() {
  const m = new Map(dbTrades); (F.trades || []).forEach((t) => m.set(t.id, t));
  const L = [...m.values()].map((t) => ({ ...t, ts: typeof t.ts === 'string' ? Date.parse(t.ts) / 1000 : t.ts })).sort((a, b) => b.ts - a.ts).slice(0, 150);
  $('tradeList').innerHTML = L.length ? L.map((t) => `<div class="row"><div class="side ${t.side}">${t.side}</div>
    <div class="nm"><b>${t.pair.replace('USDT', '')} · ${fmtPx(t.price)}</b><small>${t.leader ? t.leader + ' · ' : ''}${t.agent} · ${t.reason || ''}</small></div>
    <div class="r pn ${t.pnl > 0 ? 'up' : t.pnl < 0 ? 'dn' : ''}">${t.pnl == null ? usd(t.qty * t.price) : sgn(t.pnl, 3)}<small style="display:block;color:var(--muted)">${tPT(t.ts)}</small></div></div>`).join('')
    : '<div class="empty">No paper fills yet today.</div>';
}
function gauge(lbl, v, max, txt, col) { const p = Math.min(100, max ? v / max * 100 : 0);
  return `<div class="gauge"><div class="gl"><span>${lbl}</span><span>${txt}</span></div><div class="gt"><div class="gf" style="width:${p}%;background:${col || (p > 85 ? DN : p > 60 ? WARN : '#C45C4A')}"></div></div></div>`; }
function renderRisk() {
  const r = F.risk, eq = F.equity, open = F.A.filter((a) => a.upnl != null), dd = 1 - eq / F.peak;
  const rej = {}; F.events.filter((e) => e.k === 'reject').forEach((e) => (rej[e.why] = (rej[e.why] || 0) + 1));
  const killed = F.A.filter((a) => a.status === 'killed');
  const perPair = {}; open.forEach((a) => (perPair[a.pair] = (perPair[a.pair] || 0) + 1));
  const rg = (F.regime && F.regime.sol) || '—';
  const active = ((F.regime && F.regime.active) || []).join(', ') || 'own sitting out';
  $('riskView').innerHTML = `
  <div class="card"><h3>MYRA risk manager</h3>
    ${gauge('Gross exposure', F.exposure, eq * r.max_gross_pct, `${usd(F.exposure)} / ${usd(eq * r.max_gross_pct)}`)}
    ${gauge('Open positions', open.length, r.max_open, `${open.length} / ${r.max_open}`)}
    ${gauge('Drawdown from peak', dd, r.global_dd, `${(dd * 100).toFixed(2)}% / ${(r.global_dd * 100).toFixed(0)}%`)}
    <div class="kv"><span>Global breaker</span><b class="${F.breaker ? 'dn' : 'up'}">${F.breaker ? 'TRIPPED · no new entries' : 'armed'}</b></div>
    <div class="kv"><span>Cash</span><b>${usd(F.cash)}</b></div>
    <div class="kv"><span>Regime</span><b>${String(rg).replace(/_/g, ' ')} · ${active}</b></div></div>
  <div class="card"><h3>Open positions by market</h3>${Object.keys(perPair).length ? Object.entries(perPair).sort((a, b) => b[1] - a[1]).map(([p, n]) => `<div class="kv"><span>${p.replace('USDT', '')}</span><b>${n} open</b></div>`).join('') : '<div class="empty">Flat: no open positions.</div>'}</div>
  <div class="card"><h3>Recent rejections</h3>${Object.keys(rej).length ? Object.entries(rej).sort((a, b) => b[1] - a[1]).map(([w, n]) => `<div class="kv"><span>${w}</span><b>${n}</b></div>`).join('') : '<div class="empty">None in the recent window.</div>'}</div>
  <div class="card"><h3>Bench · killed agents (${killed.length})</h3>${killed.length ? killed.map((a) => `<div class="kv"><span>${a.id}</span><b class="dn">${a.note || 'killed'}</b></div>`).join('') : '<div class="empty">No agent has been killed yet.</div>'}</div>
  <div class="card"><h3>Rules</h3>
    <div class="kv"><span>Markets</span><b>SOL + BTC paper perps</b></div>
    <div class="kv"><span>Leverage</span><b>own 1x · copy match leader, cap ${((F.scalp && F.scalp.leverage_cap) || 3)}x</b></div>
    <div class="kv"><span>Fees</span><b>Hyperliquid perp maker ${((((F.scalp && F.scalp.fee_maker) || 0.00015) * 100).toFixed(3))}% / taker ${((((F.scalp && F.scalp.fee_taker) || 0.00045) * 100).toFixed(3))}%</b></div>
    <div class="kv"><span>Copy sleeve</span><b>50% of equity, 5 verified Hyperliquid leaders, new SOL/BTC fills only</b></div>
    <div class="kv"><span>Own sleeve</span><b>regime-gated 1m union + Thompson on closed tickets (sit out dead / downtrend)</b></div>
    <div class="kv"><span>New-entry TP/SL</span><b>reclaim 0.40/0.80 · depth 0.50/1.00 · tight 0.30/0.70</b></div>
    <div class="kv"><span>Gross cap</span><b>${(r.max_gross_pct * 100).toFixed(0)}% of equity</b></div>
    <div class="kv"><span>Max open</span><b>${r.max_open}</b></div>
    <div class="kv"><span>Kill an agent at</span><b>${r.kill_losses} losses in a row or -${usd(r.kill_loss_usd)}</b></div>
    <div class="kv"><span>Global breaker</span><b>-${(r.global_dd * 100).toFixed(0)}% from peak</b></div></div>`;
}
setInterval(() => { if (F && activeTab !== 'arena') renderTab(); }, 2000);
window.addEventListener('resize', () => requestAnimationFrame(layout));

bootArena().then(() => { requestAnimationFrame(loop); connect(); });
})();
