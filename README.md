# Live streaming app, first working version

Go live from a phone, share a link, viewers watch and chat. Video runs on LiveKit.

## Deploy
1. Put this folder in a GitHub repo.
2. In Vercel, import the repo (no framework, default settings).
3. In Vercel project settings, add three environment variables from the LiveKit dashboard:
   - `LIVEKIT_URL` (starts with `wss://`)
   - `LIVEKIT_API_KEY`
   - `LIVEKIT_API_SECRET`
4. Redeploy, open the site on a phone, tap Go live.

## Not in this version yet
Sign-in, 18+ check, diamonds, payments, leaderboards, moderation. Anyone with the
site address can start a stream, so do not share it publicly until sign-in is added.

## Admin wall

`/admin.html` shows every live stream at once, with sound for one at a time and an End button.
It stays switched off until an `ADMIN_KEY` environment variable (12+ characters) is set in Vercel.
Set it in Vercel only; do not commit it or paste it into chat.
