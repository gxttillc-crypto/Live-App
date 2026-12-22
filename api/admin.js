// Admin only: watch every live stream at once and end any of them.
// Protected by the ADMIN_KEY environment variable in Vercel. Without that variable set, this is switched off.
import { timingSafeEqual } from 'node:crypto';
import { AccessToken } from 'livekit-server-sdk';
import { env, service, liveRooms } from './_lk.js';
import { sbEnv, db, uuidOk } from './_sb.js';

function allowed(req) {
  const want = process.env.ADMIN_KEY || '';
  const got = String(req.headers['x-admin-key'] || '');
  if (want.length < 12 || got.length !== want.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!process.env.ADMIN_KEY) return res.status(503).json({ error: 'Admin is not set up yet: ADMIN_KEY is missing in Vercel' });
  if (!allowed(req)) return res.status(401).json({ error: 'Wrong admin key' });
  const e = env();
  if (!e) return res.status(500).json({ error: 'LiveKit keys are not set in Vercel yet' });

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const svc = service(e);
  res.setHeader('Cache-Control', 'no-store');

  try {
    // Reports and bans need the accounts database.
    if (body.action === 'reports' || body.action === 'ban' || body.action === 'unban' || body.action === 'close') {
      const sb = sbEnv();
      if (!sb) return res.status(503).json({ error: 'Accounts are not switched on yet' });
      if (body.action === 'reports') {
        const rows = await db(sb, 'reports?select=id,room,reason,status,created_at,reporter:profiles!reports_reporter_fkey(display_name),target:profiles!reports_target_id_fkey(id,display_name,banned)&status=eq.open&order=created_at.desc&limit=100');
        return res.status(200).json({ reports: rows || [] });
      }
      if (body.action === 'close') {
        const id = Number(body.id); if (!Number.isInteger(id)) return res.status(400).json({ error: 'Missing report' });
        await db(sb, 'reports?id=eq.' + id, { method: 'PATCH', prefer: 'return=minimal', body: { status: 'closed' } });
        return res.status(200).json({ closed: id });
      }
      if (!uuidOk(body.user)) return res.status(400).json({ error: 'Missing user' });
      const banned = body.action === 'ban';
      await db(sb, 'profiles?id=eq.' + body.user, { method: 'PATCH', prefer: 'return=minimal', body: { banned } });
      if (banned) {
        // Kick them off any stream they are running right now.
        const rooms = await db(sb, 'streams?select=room&host_id=eq.' + body.user);
        for (const r of rooms || []) await svc.deleteRoom(r.room).catch(() => {});
      }
      return res.status(200).json({ user: body.user, banned });
    }

    if (body.action === 'end') {
      const room = String(body.room || '').replace(/[^\w-]/g, '').slice(0, 40);
      if (!room) return res.status(400).json({ error: 'Missing room' });
      await svc.deleteRoom(room);   // disconnects the streamer and every viewer
      return res.status(200).json({ ended: room });
    }

    // Default: list streams, each with a watch-only token. "hidden" keeps the admin out of
    // the viewer count and the participant list, so nobody in the room sees you watching.
    const rooms = await liveRooms(svc);
    for (const r of rooms) {
      const at = new AccessToken(e.key, e.secret, { identity: 'admin-' + Math.random().toString(36).slice(2, 10), ttl: '1h' });
      at.addGrant({ room: r.room, roomJoin: true, canSubscribe: true, canPublish: false, canPublishData: false, hidden: true });
      r.token = await at.toJwt();
    }
    return res.status(200).json({ url: e.url, rooms });
  } catch (err) {
    return res.status(502).json({ error: 'LiveKit did not answer' });
  }
}
