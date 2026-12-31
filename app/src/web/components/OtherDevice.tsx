// The link and QR code that open this presentation on another device at home (specs/0009, SHOW-7).
import { useEffect, useState } from 'react';
import { renderSVG } from 'uqr';
import { get } from '../api.ts';
import { storyQuery, type Choice } from './Presenting.tsx';

interface Sharing {
  code: string;
  address: string | null;
  port: number;
}

export function OtherDevice({ choice }: { choice: Choice }) {
  const [open, setOpen] = useState(false);
  const [sharing, setSharing] = useState<Sharing | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (open) get<Sharing>('/api/present').then(setSharing, (e: Error) => setError(e.message));
  }, [open]);

  const replace = async () => {
    const res = await fetch('/api/present/code', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    if (res.ok) setSharing((await res.json()) as Sharing);
    else setError('The link could not be changed');
  };
  const link = sharing?.address && `http://${sharing.address}:${sharing.port}/?code=${sharing.code}#${choice.version}?${storyQuery(choice)}`;

  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Open on a phone or another device at home</summary>
      <div className="stack">
        {error && <p role="alert">{error}</p>}
        {sharing && !link && (
          <p>Home network sharing is off, so only this computer can reach the presentation. The README says how to turn it on, under "Present from your phone".</p>
        )}
        {link && (
          <>
            <img className="present__qr" alt="QR code of the link" src={`data:image/svg+xml,${encodeURIComponent(renderSVG(link, { border: 2 }))}`} />
            <a className="present__link" href={link}>{link}</a>
            <p className="hp-caption">Anyone on your Wi-Fi with this link can see the trip's presentation and add feedback.</p>
            <button type="button" className="hp-button hp-button--compact hp-button--quiet" onClick={() => void replace()}>Make a new link, and stop the old one working</button>
          </>
        )}
      </div>
    </details>
  );
}
