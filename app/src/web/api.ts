import { useCallback, useEffect, useRef, useState } from 'react';

export async function get<T>(path: string): Promise<T> {
  const res = await fetch(path);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error);
  return body as T;
}

export async function act<T = { trip: string; revision?: number; summary?: string }>(action: string, input: object): Promise<T> {
  const res = await fetch(`/api/actions/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input }) });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error);
  return body as T;
}

/**
 * Puts back something the assistant removed (AI-11). Returns why, when it has changed since and the
 * person has to agree to overwrite it.
 */
export async function putBack(id: string, overwrite: boolean): Promise<string | null> {
  const res = await fetch(`/api/removed/${id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ overwrite }) });
  if (res.ok) return null;
  const { error } = (await res.json()) as { error: string };
  if (res.status === 409) return error;
  throw new Error(error);
}

// One connection for the whole tab, dropped while the tab is hidden: a browser allows only a few to
// one address, and several open tabs would otherwise use them all up.
const listeners = new Set<(trip: string | null) => void>();
let events: EventSource | null = null;
function connect() {
  const wanted = listeners.size > 0 && document.visibilityState === 'visible';
  if (wanted && !events) {
    events = new EventSource('/api/events');
    events.onmessage = (e) => listeners.forEach((l) => l((JSON.parse(e.data) as { trip: string }).trip));
  } else if (!wanted && events) {
    events.close();
    events = null;
  }
}
document.addEventListener('visibilitychange', () => {
  connect();
  // Anything may have changed while the tab was away.
  if (document.visibilityState === 'visible') listeners.forEach((l) => l(null));
});

/** Reads an address and reads it again when a trip changes, whoever changed it (VER-1). */
export function useData<T>(path: string | null, trip?: string) {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: string }>({ path });
  const asked = useRef(0);
  const reload = useCallback(async () => {
    if (!path) return;
    const mine = (asked.current += 1);
    // An answer to an older question never replaces a newer one.
    try {
      const data = await get<T>(path);
      if (mine === asked.current) setState({ path, data });
    } catch (error) {
      if (mine === asked.current) setState({ path, error: (error as Error).message });
    }
  }, [path]);
  useEffect(() => {
    void reload();
    const listener = (changed: string | null) => {
      if (!trip || changed === null || changed === trip) void reload();
    };
    listeners.add(listener);
    connect();
    return () => {
      listeners.delete(listener);
      connect();
    };
  }, [reload, trip]);
  const current = state.path === path ? state : { path };
  return { data: (current as { data?: T }).data, error: (current as { error?: string }).error, reload };
}
