import { useEffect, useRef } from 'react';
import { supabase } from './supabase';

/**
 * Calls `onChange` whenever the server pings `session:<id>`, on an interval fallback,
 * and whenever the tab regains focus or the network comes back. Pings carry no game data.
 */
export function useSessionSignal(sessionId: string | null | undefined, onChange: () => void, pollMs = 15000) {
  const cb = useRef(onChange);
  useEffect(() => {
    cb.current = onChange;
  }, [onChange]);

  useEffect(() => {
    // Coalesce bursts (e.g. many teams solving at once, or a flood of pings) into at most
    // one refetch per second, with a trailing call so the latest change is never missed.
    let last = 0;
    let trailing: number | undefined;
    const fire = () => {
      const wait = 1000 - (Date.now() - last);
      if (wait <= 0) {
        last = Date.now();
        cb.current();
      } else if (trailing === undefined) {
        trailing = window.setTimeout(() => {
          trailing = undefined;
          last = Date.now();
          cb.current();
        }, wait);
      }
    };
    const onVisible = () => document.visibilityState === 'visible' && fire();
    window.addEventListener('online', fire);
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(fire, pollMs);

    const channel = sessionId
      ? supabase
          .channel(`session:${sessionId}`)
          .on('broadcast', { event: 'changed' }, fire)
          .subscribe((status) => {
            if (status === 'SUBSCRIBED') fire(); // catch anything missed while (re)connecting
          })
      : null;

    return () => {
      window.removeEventListener('online', fire);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
      window.clearTimeout(trailing);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [sessionId, pollMs]);
}

/** Ticking elapsed seconds anchored to server time (corrects for device clock skew). */
export function serverOffsetMs(serverNow: string): number {
  return Date.parse(serverNow) - Date.now();
}
