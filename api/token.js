// Hands out a LiveKit access token so a phone can join a stream.
// Keys come from Vercel environment variables and never reach the browser.
import { AccessToken } from 'livekit-server-sdk';
import { sbEnv, getUser, db } from './_sb.js';

const clean = (s, max) => String(s || '').replace(/[^\w \-.']/g, '').trim().slice(0, max);

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  const { LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_URL } = process.env;
  if (!LIVEKIT_API_KEY || !LIVEKIT_API_SECRET || !LIVEKIT_URL) {
    return res.status(500).json({ error: 'LiveKit keys are not set in Vercel yet' });
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const room = clean(body.room, 40).replace(/[^\w-]/g, '');
  let name = clean(body.name, 24) || 'Guest';
  const title = clean(body.title, 60);
  const host = body.role === 'host';
  if (!room) return res.status(400).json({ error: 'Missing room' });

  // Once accounts are switched on, nobody streams or watches without a signed-in, 18+ account.
  const sb = sbEnv();
  let uid = '';
  if (sb) {
    try {
      const user = await getUser(req, sb);
      if (!user) return res.status(401).json({ error: 'Sign in to continue' });
      const rows = await db(sb, 'profiles?select=display_name,banned&id=eq.' + user.id);
      if (!rows || !rows[0]) return res.status(403).json({ error: 'Finish setting up your profile first' });
      if (rows[0].banned) return res.status(403).json({ error: 'This account is suspended' });
      uid = user.id;
      name = clean(rows[0].display_name, 24) || 'Member';
      if (host) {
        // Remember whose stream this is, so gifts sent in this room are credited to them.
        const taken = await db(sb, 'streams?select=host_id&room=eq.' + room);
        if (taken && taken[0] && taken[0].host_id !== uid) return res.status(409).json({ error: 'That stream belongs to someone else' });
        await db(sb, 'streams?on_conflict=room', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: { room, host_id: uid, title } });
      }
    } catch (e) {
      return res.status(502).json({ error: 'Could not check your account' });
    }
  }

  const rand = Math.random().toString(36).slice(2, 10);
  const identity = (host ? 'host-' : 'viewer-') + (uid ? uid + (host ? '' : '-' + rand.slice(0, 4)) : rand);
  const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
    identity,
    name,
    metadata: host ? JSON.stringify({ title, uid }) : JSON.stringify({ uid }),
    ttl: '4h',
  });
  at.addGrant({
    room,
    roomJoin: true,
    canSubscribe: true,
    canPublish: host,      // only the streamer sends video
    canPublishData: true,  // everyone can chat
  });

  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ token: await at.toJwt(), url: LIVEKIT_URL, identity, name });
}
