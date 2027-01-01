// The link and QR code that open this presentation on another device at home (specs/0009, SHOW-7).
import { useEffect, useState } from 'react';
import { renderSVG } from 'uqr';
import { get } from '../api.ts';
import { CastToTv } from './CastToTv.tsx';
import { storyQuery, type Choice } from './Presenting.tsx';

export interface Sharing {
  code: string;
  /** The TV's own short code. */
  tv: string;
  address: string | null;
  port: number;
}

/** The link that opens a choice on a phone at home, when sharing is on. */
export const phoneLink = (sharing: Sharing, choice: Choice) =>
  sharing.address && `http://${sharing.address}:${sharing.port}/?code=${sharing.code}#${choice.version}${storyQuery(choice) && `?${storyQuery(choice)}`}`;
/** That link as a picture for a phone's camera. */
export const QrCode = ({ link, label }: { link: string; label: string }) =>
  <img className="present__qr" alt={label} src={`data:image/svg+xml,${encodeURIComponent(renderSVG(link, { border: 2 }))}`} />;

export function OtherDevice({ choice, onRemote }: { choice: Choice; onRemote(): Promise<void> }) {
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
  const link = sharing && phoneLink(sharing, choice);
  const [failed, setFailed] = useState('');
  const remote = () => {
    setFailed('');
    void onRemote().catch((e: Error) => setFailed(e.message));
  };

  return (
    <>
      <CastToTv onCast={remote} />
      {failed && <p role="alert">{failed}</p>}
      <details onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>Open on a phone, a TV or another device at home</summary>
        <div className="stack">
          {error && <p role="alert">{error}</p>}
          {sharing && !link && (
            <p>Home network sharing is off, so only this computer can reach the presentation. The README says how to turn it on, under "Present from your phone".</p>
          )}
          {link && (
            <>
              <p>Scan this with your phone:</p>
              <QrCode link={link} label="QR code of the link" />
              <a className="present__link" href={link}>{link}</a>
              <p className="hp-caption">Anyone on your Wi-Fi with this link can see the trip's presentation and add feedback.</p>
              <p>For the TV, open this in its web browser and bookmark it. Then press "Show on the TV" on your phone.</p>
              <strong className="present__link" data-testid="tv-address">{`http://${sharing!.address}:${sharing!.port}/tv/${sharing!.tv}`}</strong>
              <button type="button" className="hp-button hp-button--compact hp-button--quiet" onClick={() => void replace()}>Make new addresses, and stop the old ones working</button>
            </>
          )}
          <div><button type="button" className="hp-button hp-button--compact" onClick={remote}>Use this computer as the TV's remote</button></div>
        </div>
      </details>
    </>
  );
}
