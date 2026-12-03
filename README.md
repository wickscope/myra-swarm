# MYRA Swarm Control (paper trading, live view)

A read-only live dashboard for a **paper-trading** crypto agent swarm (264 simulated agents across 24 markets).
No real orders are placed, and no exchange or wallet keys exist anywhere in this project.

- The swarm runs privately and publishes display state to a Supabase project.
- This page reads that state live with Supabase Realtime, using a publishable key that can only SELECT the two display tables (RLS-enforced; no writes).
- Market data: Binance public market-data mirror.

MYRA character © No-Think Technologies. Not financial advice.
