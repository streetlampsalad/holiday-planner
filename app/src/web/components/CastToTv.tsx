// "Cast to TV" (specs/0009, SHOW-12): the screens at home by name, the one used last picked already.
import { useState } from 'react';
import { get } from '../api.ts';

interface Found {
  screens: string[];
  last: string | null;
}

export function CastToTv({ onCast }: { onCast(): void }) {
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const look = () => {
    setError('');
    setFound(null);
    setBusy('Looking for screens…');
    get<Found>('/api/cast').then(setFound, (e: Error) => setError(e.message)).finally(() => setBusy(''));
  };
  const cast = async (screen: string) => {
    setError('');
    setBusy(`Casting to ${screen}…`);
    try {
      const res = await fetch('/api/cast', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ screen }) });
      if (!res.ok) throw new Error(((await res.json()) as { error: string }).error);
      setFound(null);
      onCast();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };
  const last = found?.last && found.screens.includes(found.last) ? found.last : null;

  return (
    <div className="stack">
      <div><button type="button" className="hp-button hp-button--primary" disabled={Boolean(busy)} onClick={look}>Cast to TV</button></div>
      {busy && <p role="status">{busy}</p>}
      {error && <p role="alert">{error}</p>}
      {found && !busy && (found.screens.length === 0
        ? <p>No screen answered. Turn the TV on and try again.</p>
        : (
          <div className="row" role="group" aria-label="Screens">
            {found.screens.map((screen) => (
              <button type="button" key={screen} className={`hp-button${screen === last ? ' hp-button--primary' : ''}`} autoFocus={screen === last} aria-current={screen === last ? 'true' : undefined} onClick={() => void cast(screen)}>{screen}</button>
            ))}
          </div>
        ))}
    </div>
  );
}
