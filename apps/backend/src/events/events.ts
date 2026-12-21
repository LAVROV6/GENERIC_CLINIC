import { Router, type NextFunction, type Request, type Response } from 'express';
import { sessionStillValid } from '../auth/auth.service';

/**
 * Live updates: each signed-in browser keeps one Server-Sent Events stream open; after any successful
 * write we send a bare "change" signal (no data) and browsers refetch what they show, with their own
 * permissions. shortcut: in-memory, so it only reaches browsers on this server process; with several
 * instances behind a load balancer, switch to Postgres LISTEN/NOTIFY or Redis pub/sub.
 */
type Stream = { res: Response; sessionId: string; beat: NodeJS.Timeout };
const streams = new Set<Stream>();

let pending: NodeJS.Timeout | null = null;
/** Coalesces bursts (an import, a multi-step save) into one signal. */
export function broadcastChange() {
  if (pending) return;
  pending = setTimeout(() => {
    pending = null;
    for (const s of streams) s.res.write('event: change\ndata: {}\n\n');
  }, 150);
}

/** Ends the live streams of a session (logout). */
export function closeSessionStreams(sessionId: string) {
  for (const s of streams) if (s.sessionId === sessionId) s.res.end();
}

// POSTs that only read or preview: no one else's screen needs refreshing.
const NOT_A_CHANGE = /^\/(auth\/|events$|reports\/|imports\/preview|clients\/check-duplicates|settings\/integrations\/test-email)/;
const WRITE = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

/** Mount on /api before the routers: announces every successful write. */
export function announceWrites(req: Request, res: Response, next: NextFunction) {
  if (WRITE.has(req.method) && !NOT_A_CHANGE.test(req.path)) {
    res.on('finish', () => { if (res.statusCode < 400) broadcastChange(); });
  }
  next();
}

export const eventsRouter = Router();
eventsRouter.get('/', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  res.write('retry: 5000\n\n');
  const sessionId = req.user!.sessionId;
  // Heartbeat keeps proxies from closing the stream and ends it once the session is revoked, expired or idle.
  // It deliberately does not count as activity, so the idle timeout still logs out unattended screens.
  const beat = setInterval(async () => {
    if (!(await sessionStillValid(sessionId).catch(() => false))) return res.end();
    res.write(': ping\n\n');
  }, 25_000);
  const s: Stream = { res, sessionId, beat };
  streams.add(s);
  res.on('close', () => { clearInterval(beat); streams.delete(s); });
});
