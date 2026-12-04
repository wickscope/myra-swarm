# MYRA SNIPER (paper)

A read-only live view of **MYRA SNIPER**, a paper-trading NQ futures engine (1 MNQ, $1,000 paper account).

- Rule: RSI(2) chop fade on 5-minute NQ bars. Entries in the regular session only (6:30 AM to 12:45 PM PT), +20 pt target, 2 h time stop, $200 daily loss limit, flat before the close.
- Fills are modeled with fees ($1/side) and 1 tick of slippage. Nothing is faked and no real orders exist.
- The engine runs in Supabase (Edge Function on pg_cron). This page only reads one display row with a publishable key that can only SELECT (RLS), via Realtime with REST polling as a fallback.
- Market data is Yahoo NQ=F, delayed about 10 minutes. Fine for paper, not for live execution.

MYRA character © No-Think Technologies. Not financial advice.
