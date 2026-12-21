# WickScope NQ

Live account view of **WickScope NQ**, an NQ futures engine with MYRA as its mascot (1 MNQ, $1,000 starting equity).

- Rule: RSI(2) chop fade on 5-minute NQ bars. Entries in the regular session only (6:30 AM to 12:45 PM PT), +20 pt target, 2 h time stop, $200 daily loss limit, flat before the close.
- Fills include fees ($1/side) and 1 tick of slippage.
- The engine runs in Supabase (Edge Function on pg_cron). This page only reads one display row with a publishable key that can only SELECT (RLS), via Realtime with REST polling as a fallback.
- Market data is Yahoo NQ=F, delayed about 10 minutes.

Account rules (profit target, drawdown, daily loss, size) are set in one `MYRA_ACCOUNT` object in `config.js`.

MYRA character © No-Think Technologies. Not financial advice.
