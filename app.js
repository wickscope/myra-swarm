/* MYRA Swarm Control — live PAPER swarm viewer.
   Reads the swarm frame from Supabase (publishable key, SELECT only under RLS) via Realtime,
   with REST polling as a fallback. Never writes anything.
   WebGL cinematic arena (three.js + bloom) with a Canvas2D fallback. */
(() => {
'use strict';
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
  if (!f) return; lastRx = Date.now();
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
  if (first) { layout(); lastEvent = (f.events && f.events.length) ? f.events[f.events.length - 1].i : 0; }
  else ingest(f.events || []);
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
    if (f && f.agents && f.cols) { processFrame(f); lastRx = 0; }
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
let chan = null;
function subscribe() {
  if (chan) { try { sb.removeChannel(chan); } catch (e) {} chan = null; }
  chan = sb.channel('myra-live-' + Math.random().toString(36).slice(2, 7))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'swarm_frame' }, (p) => { if (p.new && p.new.frame) { transport = 'realtime'; onFrame(p.new.frame); } })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'swarm_trades' }, (p) => { if (p.new) dbTrades.set(p.new.id, p.new); })
    .subscribe((st) => {
      if (st === 'SUBSCRIBED') transport = 'realtime';
      else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') { transport = 'polling'; setTimeout(() => { if (Date.now() - lastRx > 4000) subscribe(); }, 4000); }
    });
}
async function connect() {
  loadCachedFrame();
  if (!cfg.supabaseUrl || !window.supabase) { transport = 'local'; return localPoll(); }
  sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: false, autoRefreshToken: false } });
  await poll();
  try { const { data } = await sb.from('swarm_trades').select('*').order('ts', { ascending: false }).limit(120); (data || []).forEach((t) => dbTrades.set(t.id, t)); } catch (e) {}
  subscribe();
  // REST fallback: if no frame for 3s (socket dropped, phone woke up), poll every 2s until realtime is back
  setInterval(() => { if (Date.now() - lastRx > 3000) { transport = 'polling'; poll(); } }, 2000);
  // phones kill websockets in the background: on wake, fetch now and resubscribe
  const wake = () => { if (document.hidden) return; poll(); if (Date.now() - lastRx > 3000) subscribe(); };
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
  setT('eqChg', `${ch >= 0 ? '+' : ''}${(ch * 100).toFixed(2)}% · ${sgn(shownEq - F.start)} today`);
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
function syncAgents() { if (glArena && F) glArena.sync(F); }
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
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000)); last = now;
  tickEquity(dt);
  if (glArena && activeTab === 'arena') glArena.frame(dt);
  requestAnimationFrame(loop);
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
  // frame the free band between the HUD and the log; the offset eases in the renderer, so nothing jumps
  fitFn = () => { if (activeTab !== 'arena') return; const hud = document.querySelector('.hud-row') || $('hud'); const top = hud ? hud.getBoundingClientRect().bottom : 0; const bot = ($('log') ? $('log').getBoundingClientRect().top : innerHeight) || innerHeight;
    const sh = stage.clientHeight || innerHeight; const mid = (Math.max(0, top) + Math.min(sh, bot)) / 2; if (MyraArena.setOffsetY) MyraArena.setOffsetY(Math.max(0, Math.min(0.3, mid / sh - 0.5))); };
  fitFn(); setTimeout(() => { fitFn(); glArena && glArena.resize(); }, 600);
  new ResizeObserver(scheduleLayout).observe(stage);
  glArena.resize(); if (F) glArena.sync(F);
  document.body.dataset.renderer = glArena.kind;
  console.info('MYRA arena:', glArena.kind);
}
/* ---------------------------------------------------------------- chrome */
let fillLblEl = null;
function renderHeader() {
  if (!F) return;
  const eq = F.equity;
  if (shownEq == null) { shownEq = eq; $('eqVal').textContent = usd(eq); }
  let open = 0, killedN = 0; for (const a of F.A) { if (a.upnl != null) open++; if (a.status === 'killed') killedN++; }
  setT('kOpen', open); setT('kFills', F.counts.fills); setT('kRej', F.counts.rejects);
  if (!fillLblEl) { const kf = $('kFills'); fillLblEl = kf && kf.parentElement && kf.parentElement.querySelector('span'); }
  if (fillLblEl) { const v = (F.v >= 7 || (F.book && F.book.fills_label)) ? 'since pool' : 'fills'; if (fillLblEl._v !== v) { fillLblEl._v = v; fillLblEl.textContent = v; } }
  setT('kKill', killedN); setT('kAg', F.A.length);
  setT('goalVal', usd(F.goal, 0));
  const prog = Math.max(0, (eq - F.start) / (F.goal - F.start));
  setT('goalPct', `${(prog * 100).toFixed(2)}% of the way`);
  const gw = Math.min(100, Math.max(0.6, prog * 100)).toFixed(1) + '%'; const gf = $('goalFill'); if (gf._w !== gw) { gf._w = gw; gf.style.width = gw; }
  const nx = F.next && F.next['1m'] ? Math.max(0, Math.round(F.next['1m'] - Date.now() / 1000)) : null;
  const coin = (F.coin || (F.pairs[0] && F.pairs[0].s) || 'SOLUSDT').replace('USDT', '');
  const nAg = (F.A && F.A.length) || (F.scalp && F.scalp.n) || 0;
  const leaders = (F.leaders || []).map((l) => l.name).filter(Boolean);
  const fee = (F.scalp && F.scalp.fee_label) ? F.scalp.fee_label : (F.scalp && F.scalp.fee_taker != null ? `fees ${((F.scalp.fee_taker || 0) * 100).toFixed(3)}%/${((F.scalp.fee_maker || 0) * 100).toFixed(3)}%` : 'Kraken US perp fees');
  const rg = (F.regime && (F.regime.sol || F.regime.name)) || '';
  const active = (F.regime && F.regime.active) || [];
  const rgLabel = rg ? String(rg).replace(/_/g, ' ') : '';
  const act = active.length ? 'own: ' + active.join(', ') : (rg && rg !== 'warmup' ? 'own sitting out' : '');
  const band = F.regime && F.regime.bandit;
  const btxt = band && Object.keys(band).length ? ' · bandit on' : '';
  const upnl = F.upnl || 0;
  const why = open ? `${open} open · marked live ${sgn(upnl, 3)}` : (rg === 'dead' || rg === 'trend_down' ? `flat · ${rgLabel} market, own bots sitting out` : 'flat · waiting for an entry');
  { let hb = $('hudB'); if (!hb) { hb = document.createElement('span'); hb.id = 'hudB'; $('hud').appendChild(hb); _el.hudB = hb; }
    const hc = 'h-b ' + (open ? (upnl >= 0 ? 'up' : 'dn') : ''); if (hb._c !== hc) { hb._c = hc; hb.className = hc; } if (hb._v !== why) { hb._v = why; hb.textContent = why; } }
  renderSniper();
  const chip = $('regimeChip');
  if (chip) {
    if (chip.hidden !== !rg) chip.hidden = !rg;
    setC('regimeChip', 'regime ' + (rg || ''));
    setT('regimeChip', rg ? ('MYRA · ' + rgLabel) : '');
  }
}
let snKey = null;
function renderSniper() {
  const el = $('sniper'); const sn = F && F.sniper; if (!el) return;
  if (!sn || sn.err || sn.last == null) { el.hidden = true; return; }
  if (el.hidden) el.hidden = false;
  const st = sn.stats || {}; const pos = sn.pos || 0;
  const state = pos > 0 ? 'LONG 1' : pos < 0 ? 'SHORT 1' : sn.pending ? 'ARMED' : 'FLAT';
  const net = st.net || 0; const wr = st.win_rate != null ? Math.round(st.win_rate * 100) + '%' : '—';
  const stale = sn.age != null && sn.age > 300;
  if (!el._built) { el._built = 1; el.innerHTML = '<div class="h"><span>NQ SNIPER</span><span class="sn-st"></span></div><div class="px"></div><div class="s"><b class="sn-n"></b> trades · <span class="sn-wr"></span> · <span class="sn-net"></span></div>'; el._q = (c) => el.querySelector(c); el._r = { st: el._q('.sn-st'), px: el._q('.px'), n: el._q('.sn-n'), wr: el._q('.sn-wr'), net: el._q('.sn-net') }; }
  const cl = 'sniper-card' + (pos || sn.pending ? ' armed' : ''); if (el._c !== cl) { el._c = cl; el.className = cl; }
  const r = el._r, w = (n, v) => { if (n._v !== v) { n._v = v; n.textContent = v; } };
  w(r.st, stale ? 'STALE' : state); w(r.px, Number(sn.last).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })); w(r.n, String(sn.n || 0)); w(r.wr, wr); w(r.net, sgn(net));
  const nc = 'sn-net ' + (net > 0 ? 'up' : net < 0 ? 'dn' : ''); if (r.net._c !== nc) { r.net._c = nc; r.net.className = nc; }
  const k = `${sn.n}|${pos}|${sn.pending || 0}`;
  if (snKey !== null && k !== snKey) snipeFx();
  snKey = k;
}
function snipeFx() {
  const fx = $('snipe'); if (!fx || !glArena || !glArena.core) return;
  const p = glArena.core(); fx.style.left = p.x + 'px'; fx.style.top = p.y + 'px';
  fx.classList.remove('go'); requestAnimationFrame(() => requestAnimationFrame(() => fx.classList.add('go')));
}
window.__myraSnipeTest = snipeFx;
window.__myraStats = () => (glArena && glArena.stats ? glArena.stats() : null);
function liveTick() {
  const el = $('live');
  const rx = lastRx ? (Date.now() - lastRx) / 1000 : 1e9;
  let age = rx;
  if (F && F.t) age = Math.max(lastRx ? 0 : rx, Date.now() / 1000 - F.t);
  if (!F) age = 1e9;
  setC('live', 'live ' + (age < 8 ? 'on' : age < 40 ? 'stale' : 'off'));
  setT('liveTxt', !F ? 'CONNECTING' : age < 8 ? `LIVE ${Math.max(0, age).toFixed(1)}s` : age < 40 ? `STALE ${age.toFixed(0)}s` : `OFFLINE · last ${new Date(F.t * 1000).toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' })} PT`);
  if ((ltN++ & 7) === 0) { const st = glArena && glArena.stats ? glArena.stats() : null; el.title = `transport: ${transport} · ${glArena ? glArena.kind : 'no arena'}` + (glArena && glArena.fps ? ` · ${glArena.fps().toFixed(0)} fps` : '') + (st ? ` · q${st.tier}` : ''); }
  const off = !!F && age >= 40; if (off !== offNow) { offNow = off; document.body.classList.toggle('offline', off); }
}
let ltN = 0, offNow = false;
setInterval(() => { if (!document.hidden) liveTick(); }, 250);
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
  if (!F || !F.events || !$('log')) return;
  const ev = F.events.filter((e) => e.k === 'fill' || e.k === 'reject' || e.k === 'kill' || e.k === 'breaker');
  // identical clones fire together: fold "TightR7-1m-T55..T60 sold" into one line
  const groups = [];
  for (const e of ev) {
    const base = (e.a || '').replace(/\d+$/, '').replace(/-T$/, ''); const g = groups[groups.length - 1];
    const key = `${e.k}|${base}|${e.side}|${Math.round(e.t)}`;
    if (g && g.key === key) { g.n++; g.pnl += e.pnl || 0; g.usd += e.usd || 0; } else groups.push({ key, e, base, n: 1, pnl: e.pnl || 0, usd: e.usd || 0 });
  }
  const tm = (t) => new Date(t * 1000).toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' });
  const logHtml = groups.slice(-3).reverse().map((g) => {
    const e = g.e; const who = (g.n > 1 ? `${g.base} ×${g.n}` : e.a) + (e.leader ? ' · ' + e.leader : '');
    let col = '#A7B2BF', txt = '';
    if (e.k === 'fill') { if (e.pnl == null) { col = UP; txt = `${who} opened ${e.p.replace('USDT', '')} ${usd(g.usd)}`; } else { col = g.pnl >= 0 ? UP : DN; txt = `${who} closed ${e.p.replace('USDT', '')} ${sgn(g.pnl, 3)}`; } }
    else if (e.k === 'reject') { col = DN; txt = `blocked ${who}: ${e.why}`; } else if (e.k === 'kill') { col = WARN; txt = `killed ${who}`; } else { col = DN; txt = 'global breaker tripped'; }
    return `<div style="color:${col}"><span class="t">${tm(e.t)}</span> ${txt}</div>`; }).join('');
  if (logHtml !== logLast) { logLast = logHtml; $('log').innerHTML = logHtml; }
}
let logLast = '';

let activeTab = 'arena', agentFilter = 'all';
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
  activeTab = b.dataset.t; document.body.dataset.tab = activeTab; document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.id === 'tab-' + activeTab));
  if (glArena) glArena.setVisible(activeTab === 'arena');
  if (activeTab === 'arena') { scheduleLayout(); startLoop(); } else if (F) renderTab(true);
  if (window.scrollY) window.scrollTo(0, 0);
}));
const CHIPS = [['all', 'All'], ['long', 'In position'], ['killed', 'Killed'],
  ['copy', 'Copy'], ['reversion', 'Reclaim'], ['scalp', 'Depth'], ['trend', 'Tight'],
  ['1m', '1m']];
$('chips').innerHTML = CHIPS.map(([k, l]) => `<button data-f="${k}" class="${k === 'all' ? 'on' : ''}">${l}</button>`).join('');
$('chips').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; agentFilter = b.dataset.f;
  $('chips').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); renderTab(true); });
let tabAt = 0;
function renderTab(force) {
  const n = performance.now(); if (!force && n - tabAt < 1500) return; tabAt = n; // lists rebuild at most every 1.5s unless the user just acted
  if (activeTab === 'agents') renderAgents(); else if (activeTab === 'trades') renderTrades(); else if (activeTab === 'risk') renderRisk();
}
function setHtml(id, html) { const e = $(id); if (e._h !== html) { e._h = html; e.innerHTML = html; } }
function renderAgents() {
  const f = agentFilter; let L = F.A.filter((a) => f === 'all' || a.role === f || a.family === f || a.tf === f || a.leader === f || (f === 'long' && a.upnl != null) || (f === 'killed' && a.status === 'killed') || (f === 'copy' && (a.family === 'copy' || a.role === 'copy' || a.leader)));
  const rank = (a) => (a.upnl != null ? 0 : a.state === 'signal' ? 1 : a.status === 'killed' ? 3 : 2);
  L.sort((a, b) => rank(a) - rank(b) || (b.pnl + (b.upnl || 0)) - (a.pnl + (a.upnl || 0)));
  setHtml('agentList', L.map((a) => { const col = FAM[a.family]; const pn = a.pnl + (a.upnl || 0); const st = a.status === 'killed' ? 'killed' : a.state; const who = a.leader ? ` · ${a.leader}` : '';
    return `<div class="row ${a.status === 'killed' ? 'killed' : ''}"><div class="dot" style="background:${col};box-shadow:0 0 8px ${col}"></div>
    <div class="nm"><b>${a.id}${who}</b><small>${a.strat} · ${a.pair.replace('USDT', '')} · ${a.tf}${a.note ? ' · ' + a.note : ''}</small></div>
    <div class="r"><span class="pill ${st}">${st}</span><div class="pn ${pn > 0 ? 'up' : pn < 0 ? 'dn' : ''}">${a.trades || a.upnl != null ? sgn(pn, 3) : '—'}</div></div></div>`; }).join('') || '<div class="empty">No agents match this filter.</div>');
}
function renderTrades() {
  const m = new Map(dbTrades); (F.trades || []).forEach((t) => m.set(t.id, t));
  const L = [...m.values()].map((t) => ({ ...t, ts: typeof t.ts === 'string' ? Date.parse(t.ts) / 1000 : t.ts })).sort((a, b) => b.ts - a.ts).slice(0, 150);
  setHtml('tradeList', L.length ? L.map((t) => `<div class="row"><div class="side ${t.side}">${t.side}</div>
    <div class="nm"><b>${t.pair.replace('USDT', '')} · ${fmtPx(t.price)}</b><small>${t.leader ? t.leader + ' · ' : ''}${t.agent} · ${t.reason || ''}</small></div>
    <div class="r pn ${t.pnl > 0 ? 'up' : t.pnl < 0 ? 'dn' : ''}">${t.pnl == null ? usd(t.qty * t.price) : sgn(t.pnl, 3)}<small style="display:block;color:var(--muted)">${tPT(t.ts)}</small></div></div>`).join('')
    : '<div class="empty">No paper fills yet today.</div>');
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
  setHtml('riskView', `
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
    <div class="kv"><span>Leverage</span><b>own ${((F.scalp && F.scalp.leverage) || 3)}x pooled · copy cap ${((F.scalp && F.scalp.leverage_cap) || 3)}x</b></div>
    <div class="kv"><span>Venue</span><b>${(F.scalp && F.scalp.venue) === "kraken_us_perps" ? "Kraken Derivatives US (Bitnomial perps, paper)" : ((F.scalp && F.scalp.venue) || "paper")}</b></div>
    <div class="kv"><span>Fees</span><b>${(F.scalp && F.scalp.fee_label) || "Kraken US perps $0.0113/contract/side"}</b></div>
    <div class="kv"><span>Copy sleeve</span><b>50% of equity, 5 verified Hyperliquid leaders (signals only), new SOL/BTC fills, Kraken US prices/costs, no inherit</b></div>
    <div class="kv"><span>Own sleeve</span><b>regime-gated 1m union + Thompson on closed tickets (sit out dead / downtrend)</b></div>
    <div class="kv"><span>New-entry TP/SL</span><b>reclaim 0.40/0.80 · depth 0.50/1.00 · tight 0.30/0.70</b></div>
    <div class="kv"><span>Gross cap</span><b>${(r.max_gross_pct * 100).toFixed(0)}% of equity</b></div>
    <div class="kv"><span>Max open</span><b>${r.max_open}</b></div>
    <div class="kv"><span>Kill an agent at</span><b>${r.kill_losses} losses in a row or -${usd(r.kill_loss_usd)}</b></div>
    <div class="kv"><span>Global breaker</span><b>-${(r.global_dd * 100).toFixed(0)}% from peak</b></div></div>`);
}
setInterval(() => { if (F && activeTab !== 'arena' && !document.hidden) renderTab(); }, 2000);
window.addEventListener('resize', scheduleLayout); window.addEventListener('orientationchange', () => setTimeout(scheduleLayout, 250));

document.body.dataset.tab = 'arena';
bootArena().then(() => { startLoop(); connect(); });
})();
