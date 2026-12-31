import { useEffect, useState } from 'react';
import { Compare } from './pages/Compare.tsx';
import { Plan } from './pages/Plan.tsx';
import { TripList } from './pages/TripList.tsx';
import { TripPage } from './pages/Trip.tsx';
import { VersionView } from './pages/VersionView.tsx';

export function App() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const change = () => setHash(location.hash);
    addEventListener('hashchange', change);
    return () => removeEventListener('hashchange', change);
  }, []);
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?');
  const [page, id, extra] = path.split('/').map(decodeURIComponent);

  return (
    <>
      <nav className="topbar" aria-label="Where you are">
        <a href="#/">Holiday Planner</a>
        {id && page !== 'view' && <a href={`#/trip/${id}`}>Trip overview</a>}
        {page === 'view' && <a href={`#/trip/${id.split('.')[0]}`}>Trip overview</a>}
      </nav>
      <main>
        {page === 'trip' ? <TripPage key={id} id={id} />
          : page === 'plan' ? <Plan key={`${id}${extra}`} id={id} label={extra} />
          : page === 'compare' ? <Compare key={hash} id={id} keys={new URLSearchParams(query).getAll('v')} />
          : page === 'view' ? <VersionView key={id} id={id} />
          : <TripList />}
      </main>
    </>
  );
}
