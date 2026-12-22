// Public list of who is live right now, for the home screen.
import { env, service, liveRooms } from './_lk.js';

export default async function handler(req, res) {
  const e = env();
  if (!e) return res.status(500).json({ error: 'LiveKit keys are not set in Vercel yet' });
  try {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ rooms: await liveRooms(service(e)) });
  } catch (err) {
    return res.status(502).json({ error: 'Could not load live streams' });
  }
}
