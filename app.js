/* WickScope NQ (MYRA) v29 — live 3D NQ/MNQ view (read-only).
   Frame: Supabase myra_frame (publishable key, SELECT only under RLS), polled. Candles: myra-bars edge function (Yahoo NQ=F 5m, ~10 min delayed).
   Never writes anything. */
(() => {
'use strict';
const BUILD = '29';
if (window.__MYRA_BUILD !== BUILD) {
  let done = false; try { done = !!sessionStorage.getItem('myra-rl-' + BUILD); sessionStorage.setItem('myra-rl-' + BUILD, '1'); } catch (e) { done = true; }
  if (!done) { location.replace(location.pathname + '?v=' + BUILD + location.hash); return; }
}
const C = window.MYRA_CONFIG || {}, A = window.MYRA_ACCOUNT || {};
const $ = (id) => document.getElementById(id);
const setT = (id, v, cls) => { const e = $(id); if (!e) return; v = String(v); if (e._v !== v) { e._v = v; e.textContent = v; } if (cls !== undefined && e._c !== cls) { e._c = cls; e.className = cls; } };
const usd = (v) => (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sgn = (v) => (v > 0 ? '+' : v < 0 ? '-' : '') + '$' + Math.abs(v).toFixed(2);
const px = (p) => p == null ? '—' : Number(p).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const PV = 2; // MNQ $2/pt, 1 contract
const pt = (d, sec) => d.toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit', second: sec ? '2-digit' : undefined });
let F = null, chart = null, lastRx = 0, barsT = 0;

function onBars(j) {
  if (!j || !Array.isArray(j.bars) || !j.bars.length) return;
  const out = [];
  for (const r of j.bars) {
    const [t, o, h, l, c, v] = r; const b0 = Math.floor(t / 300) * 300, L = out[out.length - 1];
    if (L && L.t === b0) { L.h = Math.max(L.h, h); L.l = Math.min(L.l, l); L.c = c; L.v += v || 0; }
    else out.push({ t: b0, o, h, l, c, v: v || 0 });
  }
  barsT = Date.now();
  if (chart) chart.setBars(out); else window.__pendingBars = out;
}
function onFrame(f) {
  if (!f || !f.sniper) return; F = f; lastRx = Date.now();
  if (chart) chart.setFrame(f.sniper);
  render();
}
function render() {
  const sn = F.sniper, st = sn.stats || {};
  const start = Number.isFinite(A.start) ? A.start : (F.start || 1000);
  const eq = Number.isFinite(sn.equity) ? sn.equity : F.equity;
  const upnl = sn.pos && sn.entry != null && sn.last != null ? (sn.last - sn.entry) * sn.pos * PV : 0;
  if (Number.isFinite(eq)) { const e = eq + upnl, d = e - start; setT('eqVal', usd(e)); setT('eqChg', sgn(d) + '  ' + (d >= 0 ? '+' : '') + (d / start * 100).toFixed(1) + '%', 's ' + (d >= 0 ? 'up' : 'dn')); }
  const day = (sn.day_pnl || 0) + upnl; setT('dayVal', sgn(day), 'v ' + (day > 0 ? 'up' : day < 0 ? 'dn' : ''));
  if (st.trades) { setT('wrVal', (st.win_rate * 100).toFixed(1) + '%'); setT('wrN', st.trades + ' trades'); }
  if (sn.pos) { setT('posVal', (sn.pos > 0 ? 'LONG ' : 'SHORT ') + Math.abs(sn.pos) + ' ' + (sn.sym || 'MNQ'), 'v ' + (upnl >= 0 ? 'up' : 'dn')); setT('posSub', '@ ' + px(sn.entry) + '  ' + sgn(upnl), 's ' + (upnl >= 0 ? 'up' : 'dn')); }
  else { setT('posVal', sn.pending ? 'ARMED' : 'FLAT', 'v'); setT('posSub', 'last ' + px(sn.last), 's'); }
  const tr = Array.isArray(sn.trades) && sn.trades[0];
  if (tr) { const d = new Date(Date.parse(String(tr.exit_t).replace(' ', 'T'))); setT('lastTr', 'LAST  ' + (tr.side === 'S' ? 'SHORT' : 'LONG') + '  ' + px(tr.entry) + ' → ' + px(tr.exit) + '   ' + sgn(tr.pnl) + '   ' + (tr.why || '') + '   ' + d.toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric' }) + ' ' + pt(d) + ' PT', 'last ' + (tr.pnl >= 0 ? 'up' : 'dn')); }
  const r = []; if (A.dailyLossLimit) r.push('Daily loss limit $' + A.dailyLossLimit); if (A.maxContracts) r.push('Max ' + A.maxContracts + (A.maxContracts == 1 ? ' contract' : ' contracts')); if (A.profitTarget) r.push('Target $' + A.profitTarget); setT('rulesTxt', r.join(' · '));
  setT('feedTxt', '5m bars · ~10 min delayed' + (sn.err ? ' · feed error' : ''));
}
function tick() {
  setT('clock', pt(new Date(), true) + ' PT');
  let age = 1e9; if (F && F.t) age = Date.now() / 1000 - F.t;
  const s = age < 150 ? 'on' : age < 400 ? 'stale' : 'off';
  setT('liveTxt', !F ? 'CONNECTING' : s === 'on' ? 'LIVE' : s === 'stale' ? 'STALE' : 'OFFLINE', 'live ' + (F ? s : 'off'));
}
async function pullFrame() { if (document.hidden || window.__myraHold) return; try { const r = await fetch(C.supabaseUrl + '/rest/v1/myra_frame?id=eq.1&select=frame', { headers: { apikey: C.supabaseKey }, cache: 'no-store' }); if (r.ok) { const j = await r.json(); if (j && j[0]) onFrame(j[0].frame); } } catch (e) {} }
async function pullBars() { if (document.hidden || window.__myraHold) return; try { const r = await fetch(C.supabaseUrl + '/functions/v1/myra-bars', { cache: 'no-store' }); if (r.ok) onBars(await r.json()); } catch (e) {} }

// boot
try { chart = window.MyraChart3D && window.MyraChart3D.createChart($('chart3d'), $('labels')); } catch (e) { console.warn('MYRA 3D failed', e && e.message); chart = null; }
if (!chart) $('nogl').hidden = false;
else if (window.__pendingBars) chart.setBars(window.__pendingBars);
(window.__b0 || Promise.resolve(null)).then((j) => { if (j) onBars(j); else pullBars(); });
(window.__f0 || Promise.resolve(null)).then((j) => { if (j && j[0]) onFrame(j[0].frame); else pullFrame(); });
setInterval(pullFrame, 5000); setInterval(pullBars, 20000); setInterval(tick, 1000); tick();
document.addEventListener('visibilitychange', () => { if (!document.hidden) { pullFrame(); pullBars(); } });
window.__myraFeed = (f, bars) => { window.__myraHold = true; if (bars) onBars(bars); if (f) onFrame(f); }; // visual test hook, client-side only
window.__myraFps = () => chart && chart.fps ? chart.fps() : null;
})();
