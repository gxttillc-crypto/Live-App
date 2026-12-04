// Hands out a LiveKit access token so a phone can join a stream.
// Keys come from Vercel environment variables and never reach the browser.
import { AccessToken } from 'livekit-server-sdk';

const clean = (s, max) => String(s || '').replace(/[^\w \-.']/g, '').trim().slice(0, max);

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  const { LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_URL } = process.env;
  if (!LIVEKIT_API_KEY || !LIVEKIT_API_SECRET || !LIVEKIT_URL) {
    return res.status(500).json({ error: 'LiveKit keys are not set in Vercel yet' });
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const room = clean(body.room, 40).replace(/[^\w-]/g, '');
  const name = clean(body.name, 24) || 'Guest';
  const title = clean(body.title, 60);
  const host = body.role === 'host';
  if (!room) return res.status(400).json({ error: 'Missing room' });

  const identity = (host ? 'host-' : 'viewer-') + Math.random().toString(36).slice(2, 10);
  const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
    identity,
    name,
    metadata: host ? JSON.stringify({ title }) : '',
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
  return res.status(200).json({ token: await at.toJwt(), url: LIVEKIT_URL, identity });
}
