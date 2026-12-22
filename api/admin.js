// Admin only: watch every live stream at once and end any of them.
// Protected by the ADMIN_KEY environment variable in Vercel. Without that variable set, this is switched off.
import { timingSafeEqual } from 'node:crypto';
import { AccessToken } from 'livekit-server-sdk';
import { env, service, liveRooms } from './_lk.js';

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
