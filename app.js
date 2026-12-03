/* MYRA Swarm Control — live PAPER swarm viewer.
   Reads the swarm frame from Supabase (publishable key, SELECT only under RLS) via Realtime,
   with REST polling as a fallback. Never writes anything. */
(() => {
'use strict';
const $ = (id) => document.getElementById(id);
const FAM = { trend: '#4C8DFF', reversion: '#19C2B0', scalp: '#B6F24A', breakout: '#FFB020', momentum: '#FF4FA3', copy: '#FF7A2F' };
const FAM_LABEL = { trend: 'tight', reversion: 'reclaim', scalp: 'depth', breakout: 'wick', momentum: 'tick', copy: 'copy' };
const UP = '#6F8F6A', DN = '#C4544A', RED = '#E01B12', WARN = '#C4A574';
const PT = { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit', second: '2-digit' };
const usd = (v, d = 2) => (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const sgn = (v, d = 2) => (v > 0 ? '+' : v < 0 ? '-' : '') + '$' + Math.abs(v).toFixed(d);
const tPT = (sec) => new Date(sec * 1000).toLocaleTimeString('en-US', PT) + ' PT';
const fmtPx = (p) => p == null ? '—' : p >= 1000 ? p.toLocaleString('en-US', { maximumFractionDigits: 1 }) : p >= 1 ? p.toFixed(3) : p.toPrecision(4);
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };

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
  try { sessionStorage.setItem('myra-last-frame', JSON.stringify({ t: f.t, agents, cols, families: f.families, equity: f.equity, start: f.start, goal: f.goal, peak: f.peak, cash: f.cash, exposure: f.exposure, counts: f.counts, coin: f.coin, pairs: f.pairs, events: f.events, trades: f.trades, risk: f.risk, scalp: f.scalp, breaker: f.breaker, mode: f.mode, style: f.style, v: f.v, started: f.started, next: f.next, curve: f.curve, leaders: f.leaders })); } catch (e) {}
  if (first) { layout(); lastEvent = (f.events && f.events.length) ? f.events[f.events.length - 1].i : 0; }
  else ingest(f.events || []);
  syncAgents(); renderHeader(); renderTicker();
  if (activeTab !== 'arena') renderTab();
  renderLog();
}
function loadCachedFrame() {
  try {
    const raw = sessionStorage.getItem('myra-last-frame');
    if (!raw || F) return;
    const f = JSON.parse(raw);
    if (f && f.agents && f.cols) { onFrame(f); lastRx = 0; } // cached: do not claim LIVE until a fresh tick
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

/* ---------------------------------------------------------------- arena */
const cv = $('arena'), ctx = cv.getContext('2d');
let W = 360, H = 400, DPR = 1, C = { x: 0, y: 0 }, R = {};
const sectors = new Map();      // pair -> {i, a0, a1, mid, pulse, flash}
const sprites = new Map();      // agent id -> sprite
const parts = [], labels = [], shots = [], beams = [], zaps = [];
const myraImg = new Image(); myraImg.src = 'img/myra-256.png';
let myraRisk = null;
myraImg.onload = () => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  x.drawImage(myraImg, 0, 0, 128, 128);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = '#F6F3EE';
  x.fillRect(0, 0, 128, 128);
  myraRisk = c;
};
const spriteCache = {};
function botSprite(color, role, grey) {
  const k = color + role + grey; if (spriteCache[k]) return spriteCache[k];
  const rad = 8, pad = 11, c = document.createElement('canvas'); c.width = c.height = Math.ceil((rad + pad) * 2 * DPR);
  const x = c.getContext('2d'); x.scale(DPR, DPR); const o = rad + pad; const col = grey ? '#4A403C' : color;
  const eye = grey ? '#1A1413' : '#F6F3EE';
  if (!grey) {
    const halo = x.createRadialGradient(o, o, rad * 0.35, o, o, rad + pad);
    halo.addColorStop(0, hexA(col, 0.55));
    halo.addColorStop(0.45, hexA(col, 0.22));
    halo.addColorStop(1, hexA(col, 0));
    x.fillStyle = halo; x.beginPath(); x.arc(o, o, rad + pad, 0, Math.PI * 2); x.fill();
  }
  x.beginPath(); x.arc(o, o, rad, 0, Math.PI * 2); x.fillStyle = col; x.fill();
  // Official Grok Bot eye cutouts (measured from the public logomark):
  // upper-right, slanted ~63°, left eye wider than the right.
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
  const rect = cv.getBoundingClientRect(); W = Math.max(280, rect.width); H = Math.round(W * 0.92);
  DPR = Math.min(2, window.devicePixelRatio || 1); cv.style.height = H + 'px'; cv.width = W * DPR; cv.height = H * DPR;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0); for (const k in spriteCache) delete spriteCache[k];
  C = { x: W / 2, y: W * 0.52 };
  R = { core: W * 0.07, shield: W * 0.125, line: W * 0.185, inn: W * 0.215, out: W * 0.415, lab: W * 0.438, benchY: W * 1.0 };
  if (!F) return;
  const fams = (F.families && F.families.length) ? F.families : [...new Set((F.A || []).map((a) => a.family))];
  const N = Math.max(1, fams.length); sectors.clear();
  fams.forEach((f, i) => { const span = Math.PI * 2 / N, a0 = -Math.PI / 2 + i * span - span / 2; sectors.set(f, { i, key: f, a0, a1: a0 + span, mid: a0 + span / 2, span, pulse: 0, flash: 0 }); });
  homeAll();
}
function homeAll() {
  if (!F) return; const by = {};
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
  F.A.forEach((a) => { const s = sprite(a); if (a.status === 'killed' && s.bench < 0) { s.bench = benchN++; } });
  if (sprites.size && sprites.values().next().value.r == null) homeAll();
}
function posOf(s) { return { x: C.x + Math.cos(s.ang) * s.r, y: C.y + Math.sin(s.ang) * s.r }; }
function targetR(s) {
  const st = s.a.state;
  if (st === 'long') return R.line + 9 + (hash(s.id) * 6);
  if (st === 'signal') return R.line + 14 + hash(s.id) * 8;
  return s.hr;
}
function benchXY(i) { const per = Math.floor((W - 24) / 11); return { x: 14 + (i % per) * 11, y: R.benchY + 24 + Math.floor(i / per) * 11 }; }

function burst(x, y, col, n, sp = 2.4, life = 0.7) {
  for (let i = 0; i < Math.min(n, 14) && parts.length < 220; i++) { const a = Math.random() * 6.283, v = (0.3 + Math.random()) * sp * 60;
    parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, max: life, col, r: 0.8 + Math.random() * 1.6 }); }
}
function label(x, y, txt, col) { if (labels.length > 26) labels.shift(); labels.push({ x, y, txt, col, life: 1.3 }); }

const queue = [];
function ingest(evs) {
  const fresh = evs.filter((e) => e.i > lastEvent); if (!fresh.length) return;
  lastEvent = fresh[fresh.length - 1].i;
  const used = new Set(); const now = performance.now() / 1000; const step = Math.min(0.09, 1.3 / fresh.length);
  fresh.forEach((e, k) => {
    if (used.has(e.i)) return;
    if (e.k === 'order') { const out = fresh.find((o) => o.i > e.i && o.a === e.a && (o.k === 'fill' || o.k === 'reject') && !used.has(o.i)); if (out) used.add(out.i); e.out = out || null; }
    queue.push({ at: now + k * step, e });
  });
}
function fire(e) {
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
  const p = posOf(s); const ra = riskPos(); zaps.push({ x0: ra.x, y0: ra.y, s, life: 0.6 });
  burst(p.x, p.y, DN, 30, 2.6, 0.9); label(p.x, p.y - 12, 'KILLED', DN); s.grey = 1;
}
let coreFlash = 0, sweep = 0;
function riskPos() { const a = performance.now() / 1000 * 0.18; const r = R.shield; return { x: C.x + Math.cos(a) * r, y: C.y + Math.sin(a) * r }; }

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; const T = now / 1000;
  while (queue.length && queue[0].at <= T) fire(queue.shift().e);
  draw(dt, T); requestAnimationFrame(frame);
}
function draw(dt, T) {
  ctx.clearRect(0, 0, W, H);
  if (!F && !sprites.size) { ctx.fillStyle = '#8A7C76'; ctx.font = '500 12px "IBM Plex Mono",monospace'; ctx.textAlign = 'center'; ctx.fillText('connecting to live swarm…', W / 2, H / 2); return; }
  if (!F) { /* keep drawing cached sprites so the arena never goes empty */ }
  // family wedges (price sparkline ring removed)
  ctx.font = '600 10px "Archivo Narrow",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const sec of sectors.values()) {
    sec.pulse = Math.max(0, sec.pulse - dt * 1.4); sec.flash = Math.max(0, sec.flash - dt * 2.2);
    ctx.beginPath(); ctx.arc(C.x, C.y, R.out, sec.a0 + 0.012, sec.a1 - 0.012); ctx.arc(C.x, C.y, R.inn, sec.a1 - 0.012, sec.a0 + 0.012, true); ctx.closePath();
    const col = FAM[sec.key] || '#8aa';
    ctx.fillStyle = hexA(col, sec.i % 2 ? 0.05 : 0.08); ctx.fill();
    if (sec.pulse > 0) { ctx.strokeStyle = hexA(col, 0.5 * sec.pulse); ctx.lineWidth = 1.2; ctx.stroke(); }
    ctx.strokeStyle = 'rgba(242,230,224,.08)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(C.x + Math.cos(sec.a0) * R.line, C.y + Math.sin(sec.a0) * R.line); ctx.lineTo(C.x + Math.cos(sec.a0) * R.out, C.y + Math.sin(sec.a0) * R.out); ctx.stroke();
    const lx = C.x + Math.cos(sec.mid) * R.lab, ly = C.y + Math.sin(sec.mid) * R.lab;
    ctx.fillStyle = sec.pulse > 0.2 ? '#F3ECE8' : '#8A7C76'; ctx.letterSpacing = '0.08em'; ctx.fillText((FAM_LABEL[sec.key] || sec.key).toUpperCase(), lx, ly);
    if (sec.flash > 0) {
      ctx.beginPath(); ctx.arc(C.x, C.y, R.shield, sec.a0 + 0.04, sec.a1 - 0.04);
      ctx.strokeStyle = `rgba(196,84,74,${0.25 + 0.7 * sec.flash})`; ctx.lineWidth = 2; ctx.stroke();
    }
  }
  // soft luminous orbit (ambient glow, not a price sparkline)
  if (F) {
    const pulse = 0.10 + 0.05 * (0.5 + 0.5 * Math.sin(T * 1.15));
    ctx.beginPath(); ctx.arc(C.x, C.y, R.line, 0, 7);
    ctx.strokeStyle = `rgba(243,236,232,${pulse})`; ctx.lineWidth = 6; ctx.stroke();
    ctx.beginPath(); ctx.arc(C.x, C.y, R.line, 0, 7);
    ctx.strokeStyle = 'rgba(243,236,232,0.22)'; ctx.lineWidth = 1.2; ctx.stroke();
  }
  // core: MYRA coordinator
  coreFlash = Math.max(0, coreFlash - dt * 2);
  const g = ctx.createRadialGradient(C.x, C.y, 0, C.x, C.y, R.core * 2.0); g.addColorStop(0, `rgba(224,27,18,${0.16 + 0.28 * coreFlash})`); g.addColorStop(1, 'rgba(224,27,18,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(C.x, C.y, R.core * 2.2, 0, 7); ctx.fill();
  if (myraImg.complete) { const s = R.core * 2 * (1 + 0.015 * Math.sin(T * 1.1) + 0.08 * coreFlash); ctx.drawImage(myraImg, C.x - s / 2, C.y - s / 2 + Math.sin(T * 0.9) * 0.8, s, s); }
  // white risk MYRA with a soft halo (no old orbit track)
  const rp = riskPos();
  if (myraRisk) {
    const s = W * 0.06;
    const hg = ctx.createRadialGradient(rp.x, rp.y, 0, rp.x, rp.y, s * 1.35);
    hg.addColorStop(0, 'rgba(246,243,238,0.45)'); hg.addColorStop(0.45, 'rgba(246,243,238,0.12)'); hg.addColorStop(1, 'rgba(246,243,238,0)');
    ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(rp.x, rp.y, s * 1.35, 0, 7); ctx.fill();
    ctx.drawImage(myraRisk, rp.x - s / 2, rp.y - s / 2, s, s);
  }
  // agents
  for (const s of sprites.values()) {
    const a = s.a, killed = a.status === 'killed'; let x, y;
    if (killed && s.grey >= 1) { const b = benchXY(s.bench); s.bx = s.bx == null ? posOf(s).x : s.bx + (b.x - s.bx) * Math.min(1, dt * 5); s.by = s.by == null ? posOf(s).y : s.by + (b.y - s.by) * Math.min(1, dt * 5); x = s.bx; y = s.by; }
    else {
      if (killed) s.grey = Math.min(1, s.grey + dt * 0.8);
      const tr = targetR(s); s.r += (tr - s.r) * Math.min(1, dt * 6);
      const jit = a.tf === '1m' ? 1.1 : 0.6, sp = a.tf === '1m' ? 7 : 3; const p = posOf(s);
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
      if (inPos) { ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.strokeStyle = hexA(a.upnl >= 0 ? UP : DN, 0.7); ctx.lineWidth = 1.2; ctx.stroke(); }
    }
    const spr = botSprite(col, a.role, killed && s.grey > 0.5);
    ctx.globalAlpha = killed ? 0.75 : 0.88 + 0.12 * Math.max(s.flash, a.state !== 'idle' ? 1 : 0);
    ctx.drawImage(spr.c, x - spr.o, y - spr.o, spr.c.width / DPR, spr.c.height / DPR); ctx.globalAlpha = 1;
    s.x = x; s.y = y;
  }
  // bench
  ctx.fillStyle = '#8A7C76'; ctx.font = '500 9px "IBM Plex Mono",monospace'; ctx.textAlign = 'left';
  ctx.fillText(`BENCH · killed by risk manager · ${benchN}`, 14, R.benchY + 10);
  ctx.strokeStyle = '#1A222D'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(14, R.benchY); ctx.lineTo(W - 14, R.benchY); ctx.stroke();
  // shots (orders) → core, then fill or bounce
  for (let i = shots.length - 1; i >= 0; i--) {
    const o = shots[i]; o.t += dt / o.dur; const e = o.t < 1 ? o.t * o.t : 1;
    let tx = C.x, ty = C.y;
    const rejecting = o.out && o.out.k === 'reject';
    if (rejecting) { const ang = Math.atan2(o.sy - C.y, o.sx - C.x); tx = C.x + Math.cos(ang) * R.shield; ty = C.y + Math.sin(ang) * R.shield; }
    if (o.phase === 'in') { o.x = o.sx + (tx - o.sx) * e; o.y = o.sy + (ty - o.sy) * e;
      if (o.t >= 1) {
        if (rejecting) { o.phase = 'out'; o.t = 0; o.dur = 0.5; o.sx = o.x; o.sy = o.y; const ang = Math.atan2(o.y - C.y, o.x - C.x);
          o.ex = o.x + Math.cos(ang + 0.5) * W * 0.12; o.ey = o.y + Math.sin(ang + 0.5) * W * 0.12; burst(o.x, o.y, DN, 14, 1.8, 0.5);
          const sec = sectors.get(o.s.a.family); if (sec) sec.flash = 1; label(o.x, o.y - 8, 'REJECTED', DN); }
        else { if (o.out) landFill(o.s, o.out, o.col); shots.splice(i, 1); continue; } } }
    else { o.x = o.sx + (o.ex - o.sx) * o.t; o.y = o.sy + (o.ey - o.sy) * o.t; if (o.t >= 1) { shots.splice(i, 1); continue; } }
    ctx.strokeStyle = hexA(o.phase === 'out' ? DN : o.col, 0.75); ctx.lineWidth = 2; ctx.shadowColor = o.phase === 'out' ? DN : o.col; ctx.shadowBlur = 8; ctx.beginPath();
    const bx = o.x - (o.x - (o.phase === 'in' ? o.sx : o.sx)) * 0.25, by = o.y - (o.y - o.sy) * 0.25; ctx.moveTo(bx, by); ctx.lineTo(o.x, o.y); ctx.stroke();
    ctx.shadowBlur = 0; ctx.fillStyle = o.phase === 'out' ? DN : '#fff'; ctx.beginPath(); ctx.arc(o.x, o.y, 2.1, 0, 7); ctx.fill();
  }
  for (let i = beams.length - 1; i >= 0; i--) { const b = beams[i]; b.life -= dt; if (b.life <= 0) { beams.splice(i, 1); continue; }
    ctx.strokeStyle = hexA(b.col, b.life * 1.4); ctx.lineWidth = 1.8; ctx.shadowColor = b.col; ctx.shadowBlur = 10; ctx.beginPath(); ctx.moveTo(C.x, C.y); ctx.lineTo(b.s.x, b.s.y); ctx.stroke(); ctx.shadowBlur = 0; }
  for (let i = zaps.length - 1; i >= 0; i--) { const z = zaps[i]; z.life -= dt; if (z.life <= 0) { zaps.splice(i, 1); continue; }
    ctx.strokeStyle = `rgba(196,165,116,${z.life * 1.4})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(z.x0, z.y0);
    for (let k = 1; k <= 6; k++) { const f = k / 6; ctx.lineTo(z.x0 + (z.s.x - z.x0) * f + (Math.random() - 0.5) * 8, z.y0 + (z.s.y - z.y0) * f + (Math.random() - 0.5) * 8); } ctx.stroke(); }
  for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; p.life -= dt; if (p.life <= 0) { parts.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.93; p.vy *= 0.93; ctx.globalAlpha = p.life / p.max; ctx.fillStyle = p.col; ctx.fillRect(p.x - p.r / 2, p.y - p.r / 2, p.r, p.r); }
  ctx.globalAlpha = 1; ctx.textAlign = 'center'; ctx.font = '500 9px "IBM Plex Mono",monospace';
  for (let i = labels.length - 1; i >= 0; i--) { const l = labels[i]; l.life -= dt; l.y -= dt * 14; if (l.life <= 0) { labels.splice(i, 1); continue; }
    ctx.globalAlpha = Math.min(1, l.life * 1.6); ctx.fillStyle = l.col; ctx.fillText(l.txt, l.x, l.y); }
  ctx.globalAlpha = 1;
}
function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a))})`; }

/* -------------------------------------------------------------- panels */
function renderHeader() {
  const eq = F.equity, ch = eq / F.start - 1;
  $('eqVal').textContent = usd(eq); $('eqChg').textContent = `${ch >= 0 ? '+' : ''}${(ch * 100).toFixed(2)}% · ${sgn(eq - F.start)} today`;
  $('eqChg').className = 'eq-chg ' + (ch > 0 ? 'up' : ch < 0 ? 'dn' : '');
  $('goalVal').textContent = usd(F.goal, 0);
  const prog = Math.max(0, (eq - F.start) / (F.goal - F.start)); $('goalPct').textContent = `${(prog * 100).toFixed(2)}% of the way`;
  $('goalFill').style.width = Math.min(100, Math.max(0.6, prog * 100)) + '%';
  const open = F.A.filter((a) => a.upnl != null).length;
  $('kOpen').textContent = open; $('kFills').textContent = F.counts.fills; $('kRej').textContent = F.counts.rejects;
  $('kKill').textContent = F.A.filter((a) => a.status === 'killed').length; $('kAg').textContent = F.A.length;
  const nx = F.next && F.next['1m'] ? Math.max(0, Math.round(F.next['1m'] - Date.now() / 1000)) : null;
  const coin = (F.coin || (F.pairs[0] && F.pairs[0].s) || 'SOLUSDT').replace('USDT','');
  const px = F.pairs[0] && F.pairs[0].px;
  const nAg = (F.A && F.A.length) || (F.scalp && F.scalp.n) || 0;
  const leaders = (F.leaders || []).map((l) => l.name).filter(Boolean);
  const fee = F.scalp && F.scalp.fee_taker != null ? `HL ${((F.scalp.fee_taker||0)*100).toFixed(3)}%/${((F.scalp.fee_maker||0)*100).toFixed(3)}%` : 'HL fees';
  $('hud').innerHTML = `<span>${coin}+BTC · ${nAg} agents · copy + 1m union</span><span>${fee} · cap ${((F.scalp && F.scalp.leverage_cap) || 3)}x${leaders.length ? ' · ' + leaders.join(', ') : ''}${nx != null ? ' · next 1m ' + nx + 's' : ''}</span>`;
}
function liveTick() {
  const el = $('live');
  const rx = lastRx ? (Date.now() - lastRx) / 1000 : 1e9;
  // If the box clock and the phone clock disagree by >1h, ignore F.t and trust receipt time.
  let age = rx;
  if (F && lastRx && Math.abs(Date.now() / 1000 - F.t) < 3600) age = Math.max(rx, Date.now() / 1000 - F.t);
  el.className = 'live ' + (age < 8 ? 'on' : age < 40 ? 'stale' : 'off');
  $('liveTxt').textContent = age < 8 ? `LIVE ${Math.max(0, age).toFixed(1)}s` : age < 40 ? `STALE ${age.toFixed(0)}s` : 'OFFLINE';
  el.title = `transport: ${transport}`;
}
setInterval(liveTick, 250);
let tickerKey = '';
function renderTicker() {
  const key = F.pairs.map((p) => p.s + fmtPx(p.px)).join(); if (key === tickerKey) return; tickerKey = key;
  const html = F.pairs.map((p) => `<span><b>${p.s.replace('USDT', '')}</b>${fmtPx(p.px)} <i class="${p.ch >= 0 ? 'up' : 'dn'}">${p.ch >= 0 ? '+' : ''}${(p.ch || 0).toFixed(2)}%</i></span>`).join('');
  $('ticker').innerHTML = html;
}
function evText(e) {
  if (e.k === 'fill') return e.side === 'BUY' ? [UP, `${e.a} bought ${e.p.replace('USDT', '')} ${usd(e.usd || 0)}${e.votes ? ' · ' + e.votes + ' votes' : ''}`] : [(e.pnl >= 0 ? UP : DN), `${e.a} sold ${e.p.replace('USDT', '')} ${sgn(e.pnl || 0, 3)}`];
  if (e.k === 'reject') return [DN, `risk rejected ${e.a}: ${e.why}`];
  if (e.k === 'kill') return [WARN, `risk killed ${e.a}: ${e.why}`];
  if (e.k === 'signal') return ['#A7B2BF', `${e.a} ${e.sg === 'ENTER' ? 'entry' : 'exit'} signal`];
  if (e.k === 'breaker') return [DN, 'global breaker tripped'];
  return null;
}
function renderLog() {
  const ev = F.events.filter((e) => e.k !== 'scan' && e.k !== 'order').slice(-7).reverse();
  $('log').innerHTML = ev.map((e) => { const t = evText(e); return t ? `<div><time>${tPT(e.t)}</time><span style="color:${t[0]}">${t[1]}</span></div>` : ''; }).join('');
}
let activeTab = 'arena', agentFilter = 'all';
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
  activeTab = b.dataset.t; document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.id === 'tab-' + activeTab));
  if (activeTab === 'arena') requestAnimationFrame(layout); else if (F) renderTab(); window.scrollTo({ top: 0 });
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
  const f = agentFilter; let L = F.A.filter((a) => f === 'all' || a.role === f || a.family === f || a.tf === f || a.leader === f || (f === 'long' && a.upnl != null) || (f === 'killed' && a.status === 'killed') || (f === 'copy' && (a.family === 'copy' || a.role === 'copy')));
  const rank = (a) => (a.upnl != null ? 0 : a.state === 'signal' ? 1 : a.status === 'killed' ? 3 : 2);
  L.sort((a, b) => rank(a) - rank(b) || (b.pnl + (b.upnl || 0)) - (a.pnl + (a.upnl || 0)));
  $('agentList').innerHTML = L.map((a) => { const col = FAM[a.family]; const pn = a.pnl + (a.upnl || 0); const st = a.status === 'killed' ? 'killed' : a.state; const who = a.leader ? ` · ${a.leader}` : '';
    return `<div class="row ${a.status === 'killed' ? 'killed' : ''}"><div class="dot ${a.role === 'voter' ? 'v' : ''}" style="background:${col};border-color:${col}"></div>
    <div style="min-width:0"><div class="nm">${a.id}${who}</div><div class="sub">${a.strat} · ${a.pair.replace('USDT', '')} · ${a.tf} · ${a.role}${a.variant !== 'base' ? ' · ' + a.variant + ' exits' : ''}${a.note ? ' · ' + a.note : ''}</div></div>
    <div class="r"><span class="pill ${st}">${st}</span><div class="${pn > 0 ? 'up' : pn < 0 ? 'dn' : ''}">${a.trades || a.upnl != null ? sgn(pn, 3) : '—'}</div></div></div>`; }).join('') || '<div class="empty">No agents match this filter.</div>';
}
function renderTrades() {
  const m = new Map(dbTrades); (F.trades || []).forEach((t) => m.set(t.id, t));
  const L = [...m.values()].map((t) => ({ ...t, ts: typeof t.ts === 'string' ? Date.parse(t.ts) / 1000 : t.ts })).sort((a, b) => b.ts - a.ts).slice(0, 150);
  $('tradeList').innerHTML = L.length ? L.map((t) => `<div class="trow"><div class="side ${t.side}">${t.side}</div>
    <div style="min-width:0"><div class="nm" style="font:600 12.5px var(--mono)">${t.pair.replace('USDT', '')} · ${fmtPx(t.price)}</div><div class="sub" style="font-size:11px;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${t.leader ? t.leader + ' · ' : ''}${t.agent} · ${t.reason || ''}</div></div>
    <div class="r" style="text-align:right;font:500 12px var(--mono)"><div class="${t.pnl > 0 ? 'up' : t.pnl < 0 ? 'dn' : ''}">${t.pnl == null ? usd(t.qty * t.price) : sgn(t.pnl, 3)}</div><div style="font-size:10.5px;color:var(--mut)">${tPT(t.ts)}</div></div></div>`).join('')
    : '<div class="empty">No paper fills yet today.</div>';
}
function gauge(lbl, v, max, txt, col) { const p = Math.min(100, max ? v / max * 100 : 0);
  return `<div class="gauge"><div class="gl"><span>${lbl}</span><span>${txt}</span></div><div class="gt"><div class="gf" style="width:${p}%;background:${col || (p > 85 ? DN : p > 60 ? WARN : '#C45C4A')}"></div></div></div>`; }
function renderRisk() {
  const r = F.risk, eq = F.equity, open = F.A.filter((a) => a.upnl != null), dd = 1 - eq / F.peak;
  const pairExp = {}; open.forEach((a) => { pairExp[a.pair] = (pairExp[a.pair] || 0) + 0; });
  const rej = {}; F.events.filter((e) => e.k === 'reject').forEach((e) => (rej[e.why] = (rej[e.why] || 0) + 1));
  const killed = F.A.filter((a) => a.status === 'killed');
  const perPair = {}; open.forEach((a) => (perPair[a.pair] = (perPair[a.pair] || 0) + 1));
  $('riskView').innerHTML = `
  <div class="card"><h4>MYRA risk manager</h4>
    ${gauge('Gross exposure', F.exposure, eq * r.max_gross_pct, `${usd(F.exposure)} / ${usd(eq * r.max_gross_pct)}`)}
    ${gauge('Open positions', open.length, r.max_open, `${open.length} / ${r.max_open}`)}
    ${gauge('Drawdown from peak', dd, r.global_dd, `${(dd * 100).toFixed(2)}% / ${(r.global_dd * 100).toFixed(0)}%`)}
    <div class="kv"><span>Global breaker</span><b class="${F.breaker ? 'dn' : 'up'}">${F.breaker ? 'TRIPPED · no new entries' : 'armed'}</b></div>
    <div class="kv"><span>Cash</span><b>${usd(F.cash)}</b></div></div>
  <div class="card"><h4>Open positions by market</h4>${Object.keys(perPair).length ? Object.entries(perPair).sort((a, b) => b[1] - a[1]).map(([p, n]) => `<div class="kv"><span>${p.replace('USDT', '')}</span><b>${n} open</b></div>`).join('') : '<div class="empty">Flat: no open positions.</div>'}</div>
  <div class="card"><h4>Recent rejections</h4>${Object.keys(rej).length ? Object.entries(rej).sort((a, b) => b[1] - a[1]).map(([w, n]) => `<div class="kv"><span>${w}</span><b>${n}</b></div>`).join('') : '<div class="empty">None in the recent window.</div>'}</div>
  <div class="card"><h4>Bench · killed agents (${killed.length})</h4>${killed.length ? killed.map((a) => `<div class="kv"><span>${a.id}</span><b class="dn">${a.note || 'killed'}</b></div>`).join('') : '<div class="empty">No agent has been killed yet.</div>'}</div>
  <div class="card"><h4>Rules</h4>
    <div class="kv"><span>Full-port slot</span><b>${(r.slot_pct * 100).toFixed(2)}% of equity each (no $5.50 minimum)</b></div>
    <div class="kv"><span>Markets</span><b>SOL + BTC paper perps</b></div>
    <div class="kv"><span>Leverage</span><b>own ${( (F.scalp && F.scalp.leverage) || 1)}x · copy match leader, cap ${( (F.scalp && F.scalp.leverage_cap) || 3)}x</b></div>
    <div class="kv"><span>Fees</span><b>Hyperliquid perp maker ${((((F.scalp&&F.scalp.fee_maker)||0.00015)*100).toFixed(3))}% / taker ${((((F.scalp&&F.scalp.fee_taker)||0.00045)*100).toFixed(3))}%</b></div>
    <div class="kv"><span>Copy sleeve</span><b>50% of equity, 5 verified Hyperliquid leaders, new SOL/BTC fills only</b></div>
    <div class="kv"><span>Entries</span><b>Live copy of leader fills + closed 1m union (no 1s tick entries)</b></div>
    <div class="kv"><span>Reclaim (80)</span><b>TP 0.80% / SL 0.80%</b></div>
    <div class="kv"><span>Depth (80)</span><b>TP 1.20% / SL 0.80%</b></div>
    <div class="kv"><span>Tight dip (60)</span><b>TP 0.60% / SL 0.60% · 60-min time stop</b></div>
    <div class="kv"><span>Gross cap</span><b>${(r.max_gross_pct * 100).toFixed(0)}% of equity (3x max)</b></div>
    <div class="kv"><span>Max open positions</span><b>${r.max_open}</b></div>
    <div class="kv"><span>Kill an agent at</span><b>${r.kill_losses} losses in a row or -${usd(r.kill_loss_usd)}</b></div>
    <div class="kv"><span>Global breaker</span><b>-${(r.global_dd * 100).toFixed(0)}% from peak</b></div></div>`;
}
setInterval(() => { if (F && activeTab !== 'arena') renderTab(); }, 2000);
window.addEventListener('resize', () => requestAnimationFrame(layout));
layout(); requestAnimationFrame(frame); connect();
})();
