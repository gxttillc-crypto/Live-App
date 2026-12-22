// Sends a gift: takes the sender's diamonds, credits the streamer 80%, then tells everyone
// in the room to play the animation. The animation message comes from the server, so
// nobody can fake a gift without paying for it.
import { env, service } from './_lk.js';
import { sbEnv, getUser, db } from './_sb.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const lk = env(), sb = sbEnv();
  if (!lk || !sb) return res.status(503).json({ error: 'Gifts are not switched on yet' });

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const room = String(body.room || '').replace(/[^\w-]/g, '').slice(0, 40);
  const gift = String(body.gift || '').replace(/[^\w-]/g, '').slice(0, 20);
  if (!room || !gift) return res.status(400).json({ error: 'Missing room or gift' });

  let user;
  try { user = await getUser(req, sb); } catch (e) { user = null; }
  if (!user) return res.status(401).json({ error: 'Sign in to send gifts' });

  let out;
  try {
    out = await db(sb, 'rpc/send_gift', { method: 'POST', body: { p_from: user.id, p_room: room, p_gift: gift } });
  } catch (e) {
    return res.status(e.status === 400 ? 400 : 502).json({ error: e.message || 'Gift did not go through' });
  }

  // The diamonds have moved. If the broadcast fails, the gift still counts; say so instead of pretending.
  let shown = true;
  try {
    const msg = new TextEncoder().encode(JSON.stringify({ t: 'gift', g: out.gift, from: out.from }));
    await service(lk).sendData(room, msg, 0 /* reliable */, {});
  } catch (e) { shown = false; }

  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ balance: out.balance, gift: out.gift, shown });
}
