import { useEffect, useState } from 'react';
import { Header } from './components/Header.tsx';
import { Compare } from './pages/Compare.tsx';
import { Plan } from './pages/Plan.tsx';
import { TripList } from './pages/TripList.tsx';
import { TripPage } from './pages/Trip.tsx';
import { VersionView } from './pages/VersionView.tsx';
import { When } from './pages/When.tsx';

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
      <Header page={page} id={id} extra={extra} />
      <main>
        {page === 'trip' ? <TripPage key={id} id={id} />
          : page === 'plan' ? <Plan key={`${id}${extra}`} id={id} label={extra} />
          : page === 'compare' ? <Compare key={hash} id={id} keys={new URLSearchParams(query).getAll('v')} />
          : page === 'view' ? <VersionView key={id} id={id} />
          : page === 'when' ? <When key={`${id}${extra}`} id={id} label={extra} params={new URLSearchParams(query)} />
          : <TripList />}
      </main>
    </>
  );
}
