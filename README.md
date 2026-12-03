# MYRA Swarm Control (paper trading, live view)

A read-only live dashboard for a **paper-trading** crypto agent swarm.
264 agents micro-scalp **SOLUSDT** only, splitting one paper account (full-port). Default take-profit is 0.50% with a 0.50% stop-loss. Fees of 0.10% plus 0.05% slippage are charged on every fill. The goal is $1,000.

No real orders are placed, and no exchange or wallet keys exist in this project.

- The swarm runs privately and publishes display state to a dedicated Supabase project.
- This page reads that state live with Supabase Realtime, using a publishable key that can only SELECT the two display tables (RLS-enforced; no writes).
- Market data: Binance public market-data mirror, polled every second.

MYRA character © No-Think Technologies. Grok Bot logomark used as trader avatars is a trademark of xAI. Not financial advice.
