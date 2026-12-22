// Tells the page where the accounts service is. Both values are public by design
// (the "anon" key only allows what the database rules allow). No secrets here.
export default function handler(req, res) {
  const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  const on = !!(SUPABASE_URL && SUPABASE_ANON_KEY && SUPABASE_SERVICE_ROLE_KEY);
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json(on ? { accounts: true, supabaseUrl: SUPABASE_URL.replace(/\/+$/, ''), supabaseAnonKey: SUPABASE_ANON_KEY } : { accounts: false });
}
