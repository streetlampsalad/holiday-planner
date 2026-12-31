// The page another device opens on the presenting port (specs/0009, SHOW-7 and SHOW-8). The part of
// the link after # says what to show, as the app made it.
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../design-system/fonts.css';
import '../../../design-system/tokens.css';
import '../../../design-system/icons.css';
import '../../../design-system/components.css';
import './app.css';
import { get } from './api.ts';
import { CastToTv } from './components/CastToTv.tsx';
import { Presenting, type Choice } from './components/Presenting.tsx';
import { isShowing, Remote } from './components/Remote.tsx';
import type { ShowState } from '../server/show.ts';

function chosen(hash: string): Choice | null {
  const [version, query = ''] = hash.slice(1).split('?');
  const params = new URLSearchParams(query);
  return version ? { version, others: params.getAll('with'), costs: params.get('costs') !== 'off' } : null;
}

function PresentPage() {
  const [choice] = useState(() => chosen(location.hash));
  const [showing, setShowing] = useState(false);
  const [remote, setRemote] = useState(false);
  // Opening the link again picks up the remote, if the TV is still showing this (SHOW-12).
  useEffect(() => {
    if (choice) get<ShowState>('/api/show').then((state) => { if (isShowing(state, choice)) setRemote(true); }, () => {});
  }, [choice]);
  if (!choice) return <div className="page"><p>Open the link or QR code shown when you press Present in Holiday Planner.</p></div>;
  return (
    <div className="page">
      <h1>Holiday Planner</h1>
      <CastToTv onCast={() => setRemote(true)} />
      <div className="row">
        <button type="button" className="hp-button" onClick={() => setRemote(true)}>Show on the TV</button>
        <button type="button" className="hp-button" onClick={() => {
          // Asked for here, while the browser still counts this as the person's own tap (SHOW-11).
          void document.documentElement.requestFullscreen?.().catch(() => {});
          setShowing(true);
        }}>Present on this screen</button>
      </div>
      {remote && <Remote choice={choice} feedback={[]} onLeave={() => setRemote(false)} />}
      {showing && <Presenting choice={choice} feedback={[]} onLeave={() => setShowing(false)} />}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<PresentPage />);
