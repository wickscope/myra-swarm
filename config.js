// Public, read-only client config. The publishable key only allows SELECT on the display tables (RLS).
window.MYRA_CONFIG = {
  supabaseUrl: "https://psqylrkoputgyauofxsz.supabase.co",
  supabaseKey: "sb_publishable_XU00ZiteOguUm2PJDYC-SA_4L4Nau_1"
};

// One-object swap when hooking a prop-firm account. Leave a field null or blank to hide that row.
window.MYRA_ACCOUNT = {
  firm: 'MYRA',
  label: 'Account',
  start: 1000,
  profitTarget: null,
  drawdownType: null, // 'trailing' | 'static' | null
  drawdown: null,
  dailyLossLimit: 200,
  maxContracts: 1
};
