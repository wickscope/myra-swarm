# MYRA Swarm Control (paper trading, live view)

A read-only live dashboard for a **paper-trading** crypto agent swarm.

v6 splits one paper account (start $1,000, goal $2,000):

- **50% copy sleeve** — five verified Hyperliquid leaders (Elsewhere, +convexity, alpha-032, Citadel, CF90). Public `userFills` are polled about every 5 seconds. Only **new** SOL and BTC perp fills are mirrored, sized from the pooled copy sleeve (at least 1 contract when the **3x** cap has room). Existing leader positions are not inherited. Costs are modeled on Kraken US perps (Bitnomial): $0.0113 per contract per side plus the real spread.
- **50% own sleeve at 3x** — three pooled books (reclaim, depth, tight-dip). The 220 clones share one position per strategy so each ticket meets Kraken US contract minimums. Same TP/SL as v5.

The coordinator classifies a causal 1-minute regime and sits the own sleeve out in dead or downtrend markets. After tickets close, Thompson sampling reallocates among eligible families using recent win/loss counts. A 10% drawdown breaker still halts new entries. The live view is a holo arena (three.js + bloom, Canvas2D fallback): one glowing Grok Bot per copy leader and per own family, with their agents orbiting as drones. Particle flows fire only on real paper fills or while a position is marked to market; equity is marked every second. No real orders are placed, and no exchange or wallet keys exist in this project.

- The swarm runs privately and publishes display state to a dedicated Supabase project.
- This page reads that state live with Supabase Realtime, using a publishable key that can only SELECT the two display tables (RLS-enforced; no writes).
- Market data: Binance public market-data mirror, polled every second, with Kraken/Coinbase fallbacks.

MYRA character © No-Think Technologies. Grok Bot logomark used as trader avatars is a trademark of xAI. Not financial advice.
