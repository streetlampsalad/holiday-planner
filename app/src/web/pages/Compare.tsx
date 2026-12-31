// Versions side by side, and the two routes on one map (VER-7, MAP-7, LIST-6).
import { useState } from 'react';
import type { MapData } from '../../core/mapdata.ts';
import type { LegInfo, PlaceCell } from '../../core/compare.ts';
import type { Comparison, TripView } from '../../server/views.ts';
import { useData } from '../api.ts';
import { Badge, Icon, Message } from '../components/ui.tsx';
import { Points } from '../components/When.tsx';
import { day, duration, MODE_NAMES, fullDay, money, nights, plural, price, travelShare } from '../format.ts';
import { RouteMap } from '../map/RouteMap.tsx';

interface CompareMap { first: MapData; second: MapData; legs: { shared: number; only_first: number; only_second: number } }

function Delta({ by, text, moreIsBetter = false }: { by: number; text(size: number): string; moreIsBetter?: boolean }) {
  if (!by) return null;
  return (
    <span className={`hp-delta hp-delta--${by > 0 === moreIsBetter ? 'better' : 'worse'}`}>
      <Icon name={by > 0 ? 'arrow-up' : 'arrow-down'} />{text(Math.abs(by))} {by > 0 ? 'more' : 'less'}
    </span>
  );
}

export function Compare({ id, keys }: { id: string; keys: string[] }) {
  const query = keys.map((k) => `v=${encodeURIComponent(k)}`).join('&');
  const { data: trip } = useData<TripView>(`/api/trips/${id}`, id);
  const { data, error } = useData<Comparison>(`/api/trips/${id}/compare?${query}`, id);
  if (error) return <div className="page"><Message kind="danger">{error}</Message></div>;
  if (!trip || !data) return <div className="page"><p>Loading…</p></div>;
  const { columns, places } = data;
  const base = columns[0].summary;
  const rates = columns.flatMap((c) => (c.summary.rates ? [c.summary.rates.date] : [])).sort()[0];
  const changed = (yes: boolean) => (yes ? 'is-changed' : undefined);
  const legText = (leg: LegInfo, other: string) => [
    `${other}: ${leg.modes.length ? leg.modes.map((m) => MODE_NAMES[m]).join(' then ') : 'no transport chosen'}`,
    duration(leg.duration_minutes),
    leg.ticket ? `on ${leg.ticket}` : leg.price_per_person === null ? 'price missing' : `${price(leg.price_per_person, leg, trip.currency)} each`,
  ].join(', ');
  const travel = (cell: PlaceCell) => (cell.nights === null ? <span className="hp-muted">Not in this plan</span> : (
    <ul className="plain">
      {cell.arrive.map((l, i) => <li key={`a${i}`}>{legText(l, `From ${l.from}`)}</li>)}
      {cell.leave.map((l, i) => <li key={`l${i}`}>{legText(l, `To ${l.to}`)}</li>)}
    </ul>
  ));
  const row = (label: string, cells: (i: number) => React.ReactNode, differs: (i: number) => boolean) => (
    <tr>
      <th scope="row">{label}</th>
      {columns.map((c, i) => <td key={c.key} className={changed(i > 0 && differs(i))}>{cells(i)}</td>)}
    </tr>
  );

  return (
    <div className="page">
      <h1>Compare: {trip.name}</h1>
      <p className="hp-muted">Shaded cells differ from the first column.{rates && ` Totals are in ${trip.currency}, all at the same exchange rates from ${fullDay(rates)}.`}</p>
      <div className="compare">
        <table className="hp-table" aria-label="Comparison">
          <thead>
            <tr><th scope="col"><span className="visually-hidden">What is compared</span></th>{columns.map((c) => <th key={c.key} scope="col">{c.title}</th>)}</tr>
          </thead>
          <tbody>
            {row('Total cost', (i) => {
              const s = columns[i].summary;
              return <>{money(s.cost.total, trip.currency, s.estimates > 0)}{s.estimates > 0 && <Badge kind="estimate">~ {plural(s.estimates, 'estimate')}</Badge>}{s.missing_prices > 0 && <Badge kind="warning">Incomplete: {plural(s.missing_prices, 'price')} missing</Badge>}{s.unconverted > 0 && <Badge kind="warning">Incomplete: {plural(s.unconverted, 'price')} not converted</Badge>}{i > 0 && <Delta by={Number(s.cost.total) - Number(base.cost.total)} text={(n) => money(n.toFixed(2), trip.currency)} />}</>;
            }, (i) => columns[i].summary.cost.total !== base.cost.total)}
            {row('Travel time', (i) => <>{duration(columns[i].summary.travel_minutes, columns[i].summary.estimated_durations > 0)}{travelShare(columns[i].summary.time) && ` · ${travelShare(columns[i].summary.time)} of waking time`}{columns[i].summary.time.flights_without_extra > 0 && <div className="hp-caption">{plural(columns[i].summary.time.flights_without_extra, 'flight')} may leave out airport time</div>}{columns[i].summary.missing_durations > 0 && <Badge kind="warning">Incomplete: {plural(columns[i].summary.missing_durations, 'time')} missing</Badge>}{i > 0 && <Delta by={columns[i].summary.travel_minutes - base.travel_minutes} text={(m) => duration(m)} />}</>, (i) => columns[i].summary.travel_minutes !== base.travel_minutes)}
            {row('Nights away', (i) => <>{nights(columns[i].summary.nights_away)}{i > 0 && <Delta by={columns[i].summary.nights_away - base.nights_away} text={nights} />}</>, (i) => columns[i].summary.nights_away !== base.nights_away)}
            {data.when.some(Boolean) && row('Leaving', (i) => {
              const period = data.when[i];
              return period ? <><div>{day(period.departure)} {period.departure.slice(0, 4)}</div><Points period={period} /></> : <span className="hp-muted">No date yet</span>;
            }, (i) => data.when[i]?.departure !== data.when[0]?.departure)}
            {row('Awake in places', (i) => {
              const [time, first] = [columns[i].summary.time, base.time];
              if (time.awake_minutes === null) return <span className="hp-muted">Not known yet</span>;
              return <>{duration(time.awake_minutes, time.approximate)}{i > 0 && first.awake_minutes !== null && <Delta by={time.awake_minutes - first.awake_minutes} text={duration} moreIsBetter />}</>;
            }, (i) => columns[i].summary.time.awake_minutes !== base.time.awake_minutes)}
            {trip.travellers.map((t, n) => <tr key={t}><th scope="row">{t}'s share</th>{columns.map((c, i) => <td key={c.key} className={changed(i > 0 && c.summary.shares[n] !== base.shares[n])}>{money(c.summary.shares[n], trip.currency)}</td>)}</tr>)}
            {places.map((p) => [
              <tr key={p.place}>
                <th scope="row">{p.name}</th>
                {p.cells.map((cell, i) => {
                  const otherNights = i > 0 && cell.nights !== p.cells[0].nights;
                  const otherWay = i > 0 && JSON.stringify([cell.arrive, cell.leave]) !== JSON.stringify([p.cells[0].arrive, p.cells[0].leave]);
                  return (
                    <td key={columns[i].key} className={changed(otherNights || otherWay)}>
                      {cell.nights !== null && <strong>{nights(cell.nights)}</strong>}
                      {i > 0 && cell.nights !== null && p.cells[0].nights !== null && <Delta by={cell.nights - p.cells[0].nights} text={nights} />}
                      <div className="compare__travel">{travel(cell)}</div>
                    </td>
                  );
                })}
              </tr>,
              p.cells.some((c) => c.activities.length) && (
                <tr key={`${p.place}a`}>
                  <th scope="row">{p.name}, things to do</th>
                  {p.cells.map((cell, i) => (
                    <td key={columns[i].key} className={changed(cell.activities.some((a) => a.highlight))}>
                      {cell.planned !== null && <div>{cell.estimated ? '~' : ''}{plural(cell.planned, 'day')} planned, {cell.free! < 0 ? `${plural(-cell.free!, 'day')} over` : `${plural(cell.free!, 'day')} free`}</div>}
                      <ul className="plain">
                        {cell.activities.map((a, j) => <li key={j}>{a.name}, {plural(a.days, 'day')}{a.original && `, ${a.original}`}{a.cost !== null && `, ${money(a.cost, trip.currency, a.estimated_cost)}`} {a.highlight && <Badge kind="info">Differs</Badge>}</li>)}
                      </ul>
                    </td>
                  ))}
                </tr>
              ),
            ])}
          </tbody>
        </table>
      </div>
      <Routes id={id} keys={keys} titles={columns.map((c) => c.title)} />
    </div>
  );
}

function Routes({ id, keys, titles }: { id: string; keys: string[]; titles: string[] }) {
  const [other, setOther] = useState(1);
  const [show, setShow] = useState<'both' | 'first' | 'second'>('both');
  const { data: config } = useData<{ basemapStyleUrl: string }>('/api/config');
  const { data } = useData<CompareMap>(`/api/versions/${id}.${keys[0]}/map?compare=${id}.${keys[other]}`, id);
  if (!data || !config) return null;
  const lines = (d: MapData, status?: string) => d.features.filter((f) => f.geometry.type === 'LineString' && (!status || (f.properties as { status?: string }).status === status));
  const plain = (d: MapData): MapData => ({ ...d, features: d.features.map((f) => ({ ...f, properties: { ...f.properties, status: undefined } })) });
  // Differences: shared legs faint, the first's own muted, the second's own in their mode style.
  const both: MapData = {
    type: 'FeatureCollection',
    features: [...data.second.features.filter((f) => f.geometry.type === 'Point'), ...lines(data.second, 'shared'), ...lines(data.first, 'only_first'), ...lines(data.second, 'only_second')],
  };
  const shown = show === 'both' ? both : plain(data[show]);
  return (
    <section className="section" aria-label="Routes">
      <div className="row">
        <h2>Routes</h2>
        {keys.length > 2 && (
          <select className="hp-select grow" aria-label="Compare the first with" value={other} onChange={(e) => setOther(Number(e.target.value))}>
            {titles.slice(1).map((t, i) => <option key={t} value={i + 1}>{t}</option>)}
          </select>
        )}
        <div className="hp-segmented" role="group" aria-label="Which route">
          {([['both', 'Differences'], ['first', titles[0]], ['second', titles[other]]] as const).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={show === value} onClick={() => setShow(value)}>{label}</button>
          ))}
        </div>
      </div>
      <p className="hp-caption">{plural(data.legs.shared, 'leg')} shared, {data.legs.only_first} only in the first, {data.legs.only_second} only in the second.</p>
      <div className="compare-map">
        <RouteMap data={shown} basemap={{ url: config.basemapStyleUrl }} view={`${keys[0]}-${keys[other]}`} selected={null} onSelect={() => {}} />
      </div>
    </section>
  );
}
