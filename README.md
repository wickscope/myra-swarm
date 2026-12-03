# MYRA Swarm Control (paper trading, live view)

A read-only live dashboard for a **paper-trading** crypto agent swarm.

v6 splits one paper account (start $1,000, goal $2,000):

- **50% copy sleeve** — five verified Hyperliquid leaders (Elsewhere, +convexity, alpha-032, Citadel, CF90). Public `userFills` are polled about every 5 seconds. Only **new** SOL and BTC perp fills are mirrored, sized to our sleeve and capped at **3x**. Existing leader positions are not inherited. Fees match the leader's fill (Hyperliquid maker 0.015% or taker 0.045%).
- **50% own sleeve** — the walk-forward-validated SOL 1-minute union (80 reclaim, 80 depth, 60 tight dip), charged at Hyperliquid perp taker 0.045%, 1x, same TP/SL as v5.

The coordinator classifies a causal 1-minute regime and sits the own sleeve out in dead or downtrend markets. After tickets close, Thompson sampling reallocates among eligible families using recent win/loss counts. A 10% drawdown breaker still halts new entries. The live view is a cinematic WebGL arena (Canvas2D fallback) with 1-second mark-to-market equity. No real orders are placed, and no exchange or wallet keys exist in this project.

- The swarm runs privately and publishes display state to a dedicated Supabase project.
- This page reads that state live with Supabase Realtime, using a publishable key that can only SELECT the two display tables (RLS-enforced; no writes).
- Market data: Binance public market-data mirror, polled every second, with Kraken/Coinbase fallbacks.

MYRA character © No-Think Technologies. Grok Bot logomark used as trader avatars is a trademark of xAI. Not financial advice.
