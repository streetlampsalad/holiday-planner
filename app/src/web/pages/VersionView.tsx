// A saved version, to read (VER-5).
import { useState } from 'react';
import type { MapData } from '../../core/mapdata.ts';
import type { PlanView, TripView } from '../../server/views.ts';
import { useData } from '../api.ts';
import { PlanGrid, type Selection } from '../components/PlanGrid.tsx';
import { Totals } from '../components/Totals.tsx';
import { Message } from '../components/ui.tsx';
import { RouteMap } from '../map/RouteMap.tsx';

export function VersionView({ id }: { id: string }) {
  const tripId = id.split('.')[0];
  const { data: trip } = useData<TripView>(`/api/trips/${tripId}`, tripId);
  const { data: version, error } = useData<{ title: string; plan: PlanView }>(`/api/versions/${id}`, tripId);
  const { data: map } = useData<MapData>(`/api/versions/${id}/map`, tripId);
  const { data: config } = useData<{ basemapStyleUrl: string }>('/api/config');
  const [selected, setSelected] = useState<Selection>(null);
  if (error) return <div className="page"><Message kind="danger">{error}</Message></div>;
  if (!trip || !version || !map || !config) return <div className="page"><p>Loading…</p></div>;
  return (
    <div className="hp-app plan">
      <div className="hp-app__panel">
        <h1>{trip.name}</h1>
        <p>{version.title}</p>
        <Message>This is a saved version. It cannot be changed.</Message>
        <Totals plan={version.plan} currency={trip.currency} travellers={trip.travellers} />
        <PlanGrid trip={trip} plan={version.plan} selected={selected} onSelect={setSelected} />
      </div>
      <div className="hp-app__map">
        <RouteMap data={map} basemap={{ url: config.basemapStyleUrl }} view={id} selected={selected} onSelect={setSelected} />
      </div>
    </div>
  );
}
