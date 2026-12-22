// Shared helpers for talking to LiveKit from the server.
import { RoomServiceClient } from 'livekit-server-sdk';

export function env() {
  const { LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_URL } = process.env;
  if (!LIVEKIT_API_KEY || !LIVEKIT_API_SECRET || !LIVEKIT_URL) return null;
  return { key: LIVEKIT_API_KEY, secret: LIVEKIT_API_SECRET, url: LIVEKIT_URL };
}

export function service(e) {
  return new RoomServiceClient(e.url.replace(/^ws/, 'http'), e.key, e.secret);
}

// Every room that has a streamer in it right now, with the streamer's name, title and viewer count.
export async function liveRooms(svc) {
  const rooms = await svc.listRooms();
  const out = await Promise.all(rooms.map(async (r) => {
    const people = await svc.listParticipants(r.name).catch(() => []);
    const host = people.find((p) => p.identity.startsWith('host-'));
    if (!host) return null;
    let title = '', uid = '';
    try { const md = JSON.parse(host.metadata || '{}'); title = md.title || ''; uid = md.uid || ''; } catch (e) {}
    return {
      room: r.name,
      uid,
      name: host.name || 'Streamer',
      title,
      viewers: people.filter((p) => p.identity.startsWith('viewer-')).length,
      startedAt: Number(r.creationTime || 0),
    };
  }));
  return out.filter(Boolean).sort((a, b) => b.viewers - a.viewers);
}
