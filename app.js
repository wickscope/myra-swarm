// MYRA Swarm: read-only PAPER snapshot. Loads bundled state.json once; arena animations still run.
const $ = id => document.getElementById(id);
const fmt$ = v => '$' + Number(v).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const PAL = ['#E01B12','#3B6CF6','#12A150','#B5179E','#D97706','#00C2D1','#FF4FA3','#9B5CFF','#F2C94C','#FF7A00','#2DD4BF','#A3E635'];
const PAIRS = ['BTCUSDT','ETHUSDT','SOLUSDT','BNBUSDT','XRPUSDT','DOGEUSDT'];
let S = null, prevPx = {}, seenTrades = new Set(), firstLoad = true, prevStatus = {};
const myraImg = new Image(); myraImg.src = 'img/myra.png';
const sparkImg = new Image(); sparkImg.src = 'img/sparkle.png';
const tinted = {};  // color -> canvas of a hue-shifted MYRA
function tintMyra(col) {
  if (tinted[col] || !myraImg.complete) return tinted[col];
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  x.drawImage(myraImg, 0, 0, 64, 64); x.globalCompositeOperation = 'source-atop'; x.globalAlpha = 0.55; x.fillStyle = col; x.fillRect(0, 0, 64, 64);
  x.globalAlpha = 1; x.globalCompositeOperation = 'destination-over'; tinted[col] = c; return c;
}
// ---------- arena ----------
const cv = $('arena'), ctx = cv.getContext('2d'); let W = 0, H = 0, DPR = Math.min(2, window.devicePixelRatio || 1);
function resize() { const r = cv.getBoundingClientRect(); W = r.width; H = r.height; cv.width = W * DPR; cv.height = H * DPR; ctx.setTransform(DPR, 0, 0, DPR, 0, 0); placePylons(); }
const pylons = {};
function placePylons() { PAIRS.forEach((p, i) => { const a = -Math.PI / 2 + i * Math.PI * 2 / 6; pylons[p] = {x: W / 2 + Math.cos(a) * W * 0.36, y: H / 2 + Math.sin(a) * H * 0.36, pulse: 0}; }); }
window.addEventListener('resize', resize);
const sprites = {}; const fx = []; const scouts = [];
for (let i = 0; i < 26; i++) scouts.push({x: Math.random() * 400, y: Math.random() * 420, vx: (Math.random() - .5) * 9, vy: (Math.random() - .5) * 9, c: PAL[i % PAL.length], s: 6 + Math.random() * 6});
const risk = {x: 0, y: 0, t: 0, target: null, zap: 0};
function sprite(a, i) {
  let s = sprites[a.id];
  if (!s) { s = sprites[a.id] = {id: a.id, x: Math.random() * W, y: Math.random() * H, vx: 0, vy: 0, col: PAL[i % PAL.length], kind: a.tier === 'hf' ? 'grok' : 'myra', ang: Math.random() * 6.28, dead: 0, flash: 0, label: ''}; }
  s.a = a; return s;
}
function burst(x, y, col, n, txt) {
  for (let i = 0; i < n; i++) { const an = Math.random() * 6.28, sp = 2 + Math.random() * 6; fx.push({x, y, vx: Math.cos(an) * sp, vy: Math.sin(an) * sp, life: 1, col, r: 2 + Math.random() * 3}); }
  if (txt) fx.push({x, y, vx: 0, vy: -1.2, life: 1.6, col, txt});
}
function drawGrok(x, y, col, sz, t, dead) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(t * 9) * 0.12);
  ctx.fillStyle = dead ? '#333' : col; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(-sz / 2, -sz / 2, sz, sz * .85, 6); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#0B0B0B'; ctx.beginPath(); ctx.roundRect(-sz * .36, -sz * .3, sz * .72, sz * .32, 4); ctx.fill();
  ctx.fillStyle = dead ? '#666' : '#fff'; const blink = (Math.sin(t * 5) > .9) ? .03 : .12;
  ctx.fillRect(-sz * .22, -sz * .2, sz * .1, sz * blink); ctx.fillRect(sz * .12, -sz * .2, sz * .1, sz * blink);
  ctx.strokeStyle = dead ? '#444' : col; ctx.beginPath(); ctx.moveTo(0, -sz / 2); ctx.lineTo(0, -sz * .75); ctx.stroke();
  ctx.fillStyle = dead ? '#444' : '#fff'; ctx.beginPath(); ctx.arc(0, -sz * .78, 2.5, 0, 6.28); ctx.fill();
  ctx.restore();
}
function drawMyra(x, y, col, sz, t, dead) {
  const img = tintMyra(col); ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(t * 6) * 0.25); if (dead) ctx.globalAlpha = .3;
  if (img) ctx.drawImage(img, -sz / 2, -sz / 2, sz, sz); else { ctx.fillStyle = col; ctx.fillRect(-sz / 3, -sz / 3, sz / 1.5, sz / 1.5); }
  ctx.restore();
}
let last = performance.now(), T = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; T += dt;
  ctx.clearRect(0, 0, W, H);
  // grid backdrop
  ctx.strokeStyle = 'rgba(255,255,255,0.04)'; ctx.lineWidth = 1;
  for (let gx = (T * 40) % 24; gx < W; gx += 24) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, H); ctx.stroke(); }
  for (let gy = (T * 25) % 24; gy < H; gy += 24) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke(); }
  // scouts (decorative data scouts)
  scouts.forEach(sc => { sc.x += sc.vx * dt * 30; sc.y += sc.vy * dt * 30; if (sc.x < 0 || sc.x > W) sc.vx *= -1; if (sc.y < 0 || sc.y > H) sc.vy *= -1;
    ctx.globalAlpha = .35; if (sparkImg.complete) ctx.drawImage(sparkImg, sc.x - sc.s / 2, sc.y - sc.s / 2, sc.s, sc.s); ctx.globalAlpha = 1; });
  // pylons
  PAIRS.forEach(p => { const py = pylons[p]; if (!py) return; py.pulse = Math.max(0, py.pulse - dt);
    const r = 20 + Math.sin(T * 4) * 2 + py.pulse * 20;
    ctx.strokeStyle = 'rgba(224,27,18,' + (0.35 + py.pulse) + ')'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(py.x, py.y, r, 0, 6.28); ctx.stroke();
    ctx.fillStyle = '#F7F5F1'; ctx.font = 'bold 10px ui-monospace,monospace'; ctx.textAlign = 'center'; ctx.fillText(p.replace('USDT', ''), py.x, py.y - 2);
    const px = S && S.prices ? S.prices[p] : null; ctx.fillStyle = '#7C7C76'; ctx.font = '9px ui-monospace,monospace';
    if (px) ctx.fillText(px < 10 ? px.toFixed(4) : px.toFixed(2), py.x, py.y + 10); });
  // risk manager at centre
  risk.x = W / 2 + Math.sin(T * 1.3) * 8; risk.y = H / 2 + Math.cos(T * 1.7) * 8; risk.zap = Math.max(0, risk.zap - dt);
  ctx.save(); ctx.translate(risk.x, risk.y); ctx.rotate(T * 0.8);
  ctx.strokeStyle = '#D97706'; ctx.lineWidth = 3; ctx.beginPath(); for (let k = 0; k < 6; k++) { const an = k * Math.PI / 3; ctx.lineTo(Math.cos(an) * 22, Math.sin(an) * 22); } ctx.closePath(); ctx.stroke(); ctx.restore();
  ctx.fillStyle = '#D97706'; ctx.font = 'bold 9px ui-monospace,monospace'; ctx.textAlign = 'center'; ctx.fillText('RISK', risk.x, risk.y + 3);
  // agents
  const list = Object.values(sprites);
  list.forEach(s => {
    const a = s.a; if (!a) return; const py = pylons[a.pair] || {x: W / 2, y: H / 2};
    const killed = a.status !== 'active'; const pos = a.position; s.flash = Math.max(0, s.flash - dt);
    let tx, ty, speed;
    if (killed) { s.dead = Math.min(1, s.dead + dt); tx = s.x + Math.sin(T + s.ang) * 2; ty = Math.min(H - 14, s.y + 12 * dt * 30); speed = 1; }
    else if (pos) { s.ang += dt * 5; tx = py.x + Math.cos(s.ang) * 34; ty = py.y + Math.sin(s.ang) * 34; speed = 10; s.label = (pos.upnl >= 0 ? '+' : '') + pos.upnl.toFixed(2); }
    else if (a.last_signal === 'ENTER') { tx = py.x; ty = py.y; speed = 14; s.label = 'ENTER'; }
    else { // scanning: zip between random points and own pylon
      if (!s.wp || Math.hypot(s.wp.x - s.x, s.wp.y - s.y) < 12) s.wp = Math.random() < 0.35 ? {x: py.x + (Math.random() - .5) * 60, y: py.y + (Math.random() - .5) * 60} : {x: 20 + Math.random() * (W - 40), y: 20 + Math.random() * (H - 40)};
      tx = s.wp.x; ty = s.wp.y; speed = 7; s.label = a.last_signal === 'EXIT' ? 'exit-zone' : 'scan';
    }
    s.vx += (tx - s.x) * speed * dt; s.vy += (ty - s.y) * speed * dt; s.vx *= 0.86; s.vy *= 0.86; s.x += s.vx * dt * 6; s.y += s.vy * dt * 6;
    s.x = Math.max(10, Math.min(W - 10, s.x)); s.y = Math.max(10, Math.min(H - 10, s.y));
    if (!killed && !pos && Math.hypot(py.x - s.x, py.y - s.y) < 90) { // scan beam
      ctx.strokeStyle = s.col + '88'; ctx.lineWidth = 1; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(py.x, py.y); ctx.stroke(); ctx.setLineDash([]); }
    if (pos) { ctx.strokeStyle = '#12A150'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(s.x, s.y, 16 + Math.sin(T * 10) * 2, 0, 6.28); ctx.stroke(); }
    // motion trail
    ctx.strokeStyle = s.col + '55'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * 0.5, s.y - s.vy * 0.5); ctx.stroke();
    const sz = 26 + s.flash * 16;
    if (s.kind === 'grok') drawGrok(s.x, s.y, s.col, sz * 0.85, T + s.ang, killed); else drawMyra(s.x, s.y, s.col, sz, T + s.ang, killed);
    if (killed) { ctx.strokeStyle = '#E01B12'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(s.x - 8, s.y - 8); ctx.lineTo(s.x + 8, s.y + 8); ctx.moveTo(s.x + 8, s.y - 8); ctx.lineTo(s.x - 8, s.y + 8); ctx.stroke(); s.label = 'KILLED'; }
    ctx.fillStyle = killed ? '#E01B12' : (pos ? '#12A150' : '#7C7C76'); ctx.font = '8px ui-monospace,monospace'; ctx.textAlign = 'center';
    ctx.fillText(s.label, s.x, s.y + 22);
  });
  // risk zap laser
  if (risk.target && risk.zap > 0) { const s = risk.target; ctx.strokeStyle = 'rgba(217,119,6,' + risk.zap + ')'; ctx.lineWidth = 4 * risk.zap + 1; ctx.beginPath(); ctx.moveTo(risk.x, risk.y);
    for (let k = 1; k <= 6; k++) ctx.lineTo(risk.x + (s.x - risk.x) * k / 6 + (Math.random() - .5) * 14, risk.y + (s.y - risk.y) * k / 6 + (Math.random() - .5) * 14); ctx.stroke(); }
  // particles
  for (let i = fx.length - 1; i >= 0; i--) { const p = fx[i]; p.life -= dt * (p.txt ? 0.6 : 1.4); if (p.life <= 0) { fx.splice(i, 1); continue; }
    p.x += p.vx; p.y += p.vy; p.vx *= 0.94; p.vy *= 0.94; ctx.globalAlpha = Math.min(1, p.life);
    if (p.txt) { ctx.fillStyle = p.col; ctx.font = 'bold 12px ui-monospace,monospace'; ctx.textAlign = 'center'; ctx.fillText(p.txt, p.x, p.y); }
    else { ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.28); ctx.fill(); } ctx.globalAlpha = 1; }
  requestAnimationFrame(frame);
}
// ---------- data ----------
function toast(m) { const t = $('toast'); t.textContent = m; t.style.opacity = 1; clearTimeout(t._h); t._h = setTimeout(() => t.style.opacity = 0, 2200); }
function spark(curve, start) {
  const c = $('spark'), x = c.getContext('2d'), w = c.clientWidth, h = 44; c.width = w * DPR; c.height = h * DPR; x.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (!curve || curve.length < 2) return; const v = curve.map(e => e.equity); const mn = Math.min(...v, start) * 0.999, mx = Math.max(...v, start) * 1.001;
  const Y = q => h - 4 - (q - mn) / (mx - mn) * (h - 8);
  x.strokeStyle = '#333'; x.setLineDash([3, 3]); x.beginPath(); x.moveTo(0, Y(start)); x.lineTo(w, Y(start)); x.stroke(); x.setLineDash([]);
  x.strokeStyle = v[v.length - 1] >= start ? '#12A150' : '#E01B12'; x.lineWidth = 2; x.beginPath(); v.forEach((q, i) => { const X = i / (v.length - 1) * w; i ? x.lineTo(X, Y(q)) : x.moveTo(X, Y(q)); }); x.stroke();
}
function render() {
  if (!S) return; const eq = S.equity, st = S.start_equity, goal = S.goal || 3000;
  $('equity').textContent = fmt$(eq); const ch = (eq / st - 1) * 100; $('chg').textContent = (ch >= 0 ? '+' : '') + ch.toFixed(2) + '% today'; $('chg').className = 'chg ' + (ch >= 0 ? 'up' : 'dn');
  $('goalv').textContent = fmt$(goal).replace('.00', ''); const pct = Math.max(0, Math.min(100, (eq - st) / (goal - st) * 100));
  $('goalpct').textContent = pct.toFixed(2) + '% of the way'; $('barfill').style.width = Math.max(1.5, pct) + '%';
  $('startv').textContent = st.toFixed(0); const nOpen = S.agents.filter(a => a.position).length; $('nopen').textContent = nOpen;
  $('expo').textContent = (S.exposure / eq * 100).toFixed(0) + '%';
  spark(S.equity_curve, st);
  const tk = PAIRS.map(p => { const v = S.prices[p]; if (!v) return ''; const pv = prevPx[p]; const cls = pv == null ? '' : (v >= pv ? 'up' : 'dn'); return `<span class="${cls}">${p.replace('USDT', '')} ${v < 10 ? v.toFixed(4) : v.toFixed(2)} ${pv == null ? '' : (v >= pv ? '▲' : '▼')}</span>`; }).join('');
  $('tick').innerHTML = tk + tk; PAIRS.forEach(p => prevPx[p] = S.prices[p]);
  // roster
  const alive = S.agents.filter(a => a.alive).length; $('alive').textContent = `${alive}/${S.agents.length} online`;
  $('roster').innerHTML = S.agents.map((a, i) => { const s = sprites[a.id]; const col = s ? s.col : PAL[i % PAL.length];
    const state = a.status !== 'active' ? 'KILLED' : (a.position ? 'LONG ' + (a.position.upnl >= 0 ? '+' : '') + a.position.upnl.toFixed(2) : a.last_signal || '...');
    const bg = a.tier === 'hf' ? `background:${col};border-radius:4px` : `background:url(img/myra.png) center/cover,${col};border-radius:50%`;
    return `<div class="ag ${a.status !== 'active' ? 'killed' : (a.position ? 'long' : '')}"><div class="av" style="${bg}"></div><div style="min-width:0"><div class="nm">${a.strategy} ${a.pair.replace('USDT', '')} ${a.tf}</div><div class="st">${a.tier} · ${state} · ${a.trades}t ${a.pnl >= 0 ? '+' : ''}${a.pnl.toFixed(2)}</div></div></div>`; }).join('');
  // feed
  const tr = S.trades || [];
  $('feed').innerHTML = tr.length ? tr.slice(0, 40).map(t => { const d = new Date(t.ts * 1000).toLocaleTimeString('en-US', {timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit', second: '2-digit'});
    const pnl = t.side === 'SELL' ? ` <span class="${t.pnl >= 0 ? 'up' : 'dn'}">${t.pnl >= 0 ? '+' : ''}${t.pnl.toFixed(3)}</span>` : '';
    return `<div class="tr ${t.side.toLowerCase()}"><span class="s">${t.side}</span><span>${t.pair.replace('USDT', '')} ${fmt$(t.qty * t.price)}${pnl}</span><span class="t">${t.agent.split('-').slice(0, -2).join('-')} · ${d} PT</span></div>`; }).join('')
    : '<div class="empty">No paper fills yet. Agents are scanning for entry signals on closed candles.</div>';
}
function events() {
  const ids = (S.trades || []).map(t => t.id);
  (S.trades || []).slice().reverse().forEach(t => { if (seenTrades.has(t.id)) return; seenTrades.add(t.id); if (firstLoad) return;
    const s = sprites[t.agent]; const py = pylons[t.pair]; if (py) py.pulse = 1; if (!s) return; s.flash = 1;
    if (t.side === 'BUY') { burst(s.x, s.y, '#12A150', 26, 'BUY ' + fmt$(t.qty * t.price)); toast(`${t.agent} bought ${t.pair.replace('USDT', '')}`); }
    else { const c = t.pnl >= 0 ? '#F2C94C' : '#E01B12'; burst(s.x, s.y, c, 34, 'SELL ' + (t.pnl >= 0 ? '+' : '') + t.pnl.toFixed(3)); toast(`${t.agent} sold ${t.pair.replace('USDT', '')} ${t.pnl >= 0 ? '+' : ''}${t.pnl.toFixed(3)}`); } });
  S.agents.forEach(a => { const was = prevStatus[a.id]; if (!firstLoad && was === 'active' && a.status !== 'active') { const s = sprites[a.id]; if (s) { risk.target = s; risk.zap = 1.5; burst(s.x, s.y, '#E01B12', 60, 'KILLED BY RISK'); } toast(`Risk manager killed ${a.id}`); } prevStatus[a.id] = a.status; });
  firstLoad = false;
}
async function loadSnapshot() {
  try {
    const r = await fetch('state.json', {cache: 'no-store'});
    if (!r.ok) throw new Error('snapshot missing');
    S = await r.json();
    const label = (S.snapshot && (S.snapshot.as_of_full || S.snapshot.as_of)) || '';
    if (label && $('snapbadge')) $('snapbadge').textContent = 'Snapshot as of ' + (S.snapshot.as_of || label);
    S.agents.forEach((a, i) => sprite(a, i)); events(); render();
    if (S.meta && S.meta.page) $('pagelink').href = S.meta.page;
  } catch (e) {
    if ($('snapbadge')) $('snapbadge').textContent = 'Snapshot unavailable';
  }
}
setInterval(() => { $('clock').textContent = new Date().toLocaleTimeString('en-US', {timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit', second: '2-digit'}) + ' PT'; }, 1000);
resize(); requestAnimationFrame(frame); loadSnapshot();
