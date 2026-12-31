// The page another device opens on the presenting port (specs/0009, SHOW-7 and SHOW-8). The part of
// the link after # says what to show, as the app made it.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../design-system/fonts.css';
import '../../../design-system/tokens.css';
import '../../../design-system/icons.css';
import '../../../design-system/components.css';
import './app.css';
import { Presenting, type Choice } from './components/Presenting.tsx';

function chosen(hash: string): Choice | null {
  const [version, query = ''] = hash.slice(1).split('?');
  const params = new URLSearchParams(query);
  return version ? { version, others: params.getAll('with'), costs: params.get('costs') !== 'off' } : null;
}

function PresentPage() {
  const [choice] = useState(() => chosen(location.hash));
  const [showing, setShowing] = useState(false);
  if (!choice) return <div className="page"><p>Open the link or QR code shown when you press Present in Holiday Planner.</p></div>;
  return (
    <div className="page">
      <h1>Holiday Planner</h1>
      <div>
        <button type="button" className="hp-button hp-button--primary" onClick={() => {
          // Asked for here, while the browser still counts this as the person's own tap (SHOW-11).
          void document.documentElement.requestFullscreen?.().catch(() => {});
          setShowing(true);
        }}>Start presenting</button>
      </div>
      {showing && <Presenting choice={choice} feedback={[]} onLeave={() => setShowing(false)} />}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<PresentPage />);
