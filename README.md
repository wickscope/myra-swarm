# MYRA Swarm Control (paper trading, live view)

A read-only live dashboard for a **paper-trading** crypto agent swarm.
264 agents trade **SOLUSDT** only, splitting one paper account (full-port).
Entries fire only on closed 1-minute signals from walk-forward-validated
families (band-reclaim, depth pullback, tight dip). Price is still polled
every second so stops and take-profits can exit on the tick. Take-profit /
stop-loss are 0.80%/0.80% (reclaim), 1.20%/0.80% (depth), or 0.60%/0.60%
with a 60-minute time stop (tight dip). Fees of 0.10% plus 0.05% slippage
are charged on every fill. The paper account starts at $1,000. The goal is $2,000. Live leverage is 1x (spot).

No real orders are placed, and no exchange or wallet keys exist in this project.

- The swarm runs privately and publishes display state to a dedicated Supabase project.
- This page reads that state live with Supabase Realtime, using a publishable key that can only SELECT the two display tables (RLS-enforced; no writes).
- Market data: Binance public market-data mirror, polled every second.

MYRA character © No-Think Technologies. Grok Bot logomark used as trader avatars is a trademark of xAI. Not financial advice.
