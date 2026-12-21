import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';

/**
 * Listens to the server's live stream (/api/events) while signed in. When anyone saves something,
 * every query on screen is refetched (lists not on screen are only marked stale), so other users see
 * the change within about a second. The browser reconnects on its own after sleep or a dropped network,
 * and we refetch on reconnect to catch anything missed meanwhile.
 */
export function useLiveUpdates() {
  const qc = useQueryClient();
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const es = new EventSource('/api/events');
    let timer: number | undefined;
    let opened = false;
    const refresh = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'me' }), 250);
    };
    es.addEventListener('change', refresh);
    es.addEventListener('open', () => { if (opened) refresh(); opened = true; });
    return () => { window.clearTimeout(timer); es.close(); };
  }, [qc]);
}
