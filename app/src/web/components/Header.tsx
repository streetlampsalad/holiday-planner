// The same header on every screen: the app, then where you are in it.
import type { TripView } from '../../server/views.ts';
import { useData } from '../api.ts';
import { Icon } from './ui.tsx';

export function Header({ page, id, extra }: { page?: string; id?: string; extra?: string }) {
  // A saved version's address starts with its trip's.
  const tripId = id?.split('.')[0];
  const { data: trip } = useData<TripView>(tripId ? `/api/trips/${tripId}` : null, tripId);
  const here = page === 'plan' ? trip?.options.find((o) => o.label === extra)?.name
    : page === 'compare' ? 'Compare'
    : page === 'view' ? 'Saved version'
    : page === 'when' ? 'When to go'
    : undefined;
  return (
    <header className="hp-header">
      <nav className="header-path" aria-label="Where you are">
        <a className="hp-header__brand" href="#/"><span className="hp-header__mark"><Icon name="route" /></span>Holiday Planner</a>
        {tripId && trip && trip.id === tripId && (
          <>
            <span className="hp-header__separator" aria-hidden="true">/</span>
            <a className="hp-header__crumb" href={`#/trip/${tripId}`} aria-current={page === 'trip' ? 'page' : undefined}>{trip.name}</a>
            {here && <><span className="hp-header__separator" aria-hidden="true">/</span><span className="header-here" aria-current="page">{here}</span></>}
          </>
        )}
      </nav>
    </header>
  );
}
