// Server-side helpers for Supabase (accounts and database). Uses plain fetch, no extra packages.
// SUPABASE_SERVICE_ROLE_KEY is a secret: it lives only in Vercel and is never sent to the browser.
export function sbEnv() {
  const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) return null;
  return { url: SUPABASE_URL.replace(/\/+$/, ''), anon: SUPABASE_ANON_KEY, service: SUPABASE_SERVICE_ROLE_KEY };
}

// Who is calling? Checks the sign-in token the browser sent with Supabase itself.
export async function getUser(req, sb) {
  const m = /^Bearer (.+)$/.exec(String(req.headers.authorization || ''));
  if (!m) return null;
  const r = await fetch(sb.url + '/auth/v1/user', { headers: { apikey: sb.anon, Authorization: 'Bearer ' + m[1] } });
  if (!r.ok) return null;
  const u = await r.json().catch(() => null);
  return u && u.id ? u : null;
}

// Database call with full (server) rights.
export async function db(sb, path, opts = {}) {
  const r = await fetch(sb.url + '/rest/v1/' + path, {
    method: opts.method || 'GET',
    headers: { apikey: sb.service, Authorization: 'Bearer ' + sb.service, 'Content-Type': 'application/json', Prefer: opts.prefer || 'return=representation' },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) {}
  if (!r.ok) { const err = new Error((data && data.message) || 'Database error'); err.status = r.status; throw err; }
  return data;
}

export const uuidOk = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s || ''));
