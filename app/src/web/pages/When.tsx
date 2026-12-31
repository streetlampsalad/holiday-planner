// When to go: dates compared, the year at a glance, events, and what is known about each place
// (specs/0011). It shows what a period means and never refuses or ranks one (WHEN-1).
import { useState } from 'react';
import type { MonthConditions, Place, Trip } from '../../core/types.ts';
import { FACTORS, weatherLevel, type Factor } from '../../core/when.ts';
import type { TripView } from '../../server/views.ts';
import type { PeriodsView, PeriodView, WantedView, YearView } from '../../server/when-views.ts';
import { act, get, useData } from '../api.ts';
import { FormDialog, numberOf, type FormSpec } from '../components/Form.tsx';
import { Icon, IconButton, Message, Tabs } from '../components/ui.tsx';
import { FACTOR_NAMES, KIND_NAMES, Levels, Points, span } from '../components/When.tsx';
import { day, money, nights, plural } from '../format.ts';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const long = (date: string) => new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
const CHOICES = {
  crowds: [['', 'Not known'], ['quiet', 'Quiet'], ['moderate', 'Moderate'], ['busy', 'Busy']],
  cost: [['', 'Not known'], ['low', 'Low'], ['mid', 'Mid'], ['high', 'High']],
  weather_level: [['', 'From the numbers'], ['ideal', 'Ideal'], ['fair', 'Fair'], ['poor', 'Poor']],
};
const options = (list: string[][]) => list.map(([value, label]) => ({ value, label }));

interface Shared {
  trip: TripView;
  id: string;
  version: string;
  openForm(spec: FormSpec): void;
  /** Runs an action and shows what it said or why it could not. */
  run(action: string, input?: object): Promise<void>;
  busy: string;
}

export function When({ id, label, params }: { id: string; label: string; params: URLSearchParams }) {
  const { data: trip, error } = useData<TripView>(`/api/trips/${id}`, id);
  const [tab, setTab] = useState(params.get('tab') ?? 'dates');
  const [dates, setDates] = useState<string[]>(params.getAll('d'));
  const [form, setForm] = useState<FormSpec | null>(null);
  const [notice, setNotice] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState('');

  if (error) return <div className="page"><Message kind="danger">{error}</Message></div>;
  if (!trip) return <div className="page"><p>Loading…</p></div>;
  const option = trip.options.find((o) => o.label === label);
  if (!option) return <div className="page"><Message kind="danger">There is no option {label}</Message></div>;
  const version = `${label}.${option.has_draft ? 'draft' : option.versions.at(-1)!.number}`;

  const run = async (action: string, input: object = {}) => {
    setProblem('');
    setNotice('');
    setBusy(action);
    try {
      const result = await act(action, { trip: id, ...input });
      setNotice(result.summary ?? '');
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy('');
    }
  };
  const shared: Shared = { trip, id, version, openForm: setForm, run, busy };
  const chooseDate = (date: string) => run('plan.set_start_date', { option: label, revision: option.revision, start_date: date })
    .then(() => setNotice(`Option ${label} now leaves on ${long(date)}. It is an unsaved change until you save it on the plan.`));

  return (
    <div className="page">
      <div className="row row--between">
        <h1 className="grow">When to go: {trip.name}</h1>
        <a className="hp-button hp-button--quiet" href={`#/plan/${id}/${label}`}><Icon name="route" />{option.name}</a>
      </div>
      <p className="hp-muted">What each time of year would be like, to help you choose. Weather is an average of past years, not a forecast. Levels starting with ~ are rough.</p>
      {trip.options.length > 1 && (
        <div className="hp-segmented" role="group" aria-label="Option">
          {trip.options.map((o) => <button key={o.label} type="button" aria-pressed={o.label === label} title={o.name} onClick={() => { location.hash = `#/when/${id}/${o.label}`; }}>{o.label}</button>)}
        </div>
      )}
      {busy.startsWith('conditions.get_') && <Message>Looking that up…</Message>}
      {notice && <Message>{notice}</Message>}
      {problem && <Message kind="danger">{problem}</Message>}
      <Tabs label="When to go" chosen={tab} onChoose={setTab} tabs={[
        { id: 'dates', title: 'Compare dates', panel: tab === 'dates' && <Dates {...shared} dates={dates} setDates={setDates} chooseDate={chooseDate} /> },
        { id: 'year', title: 'The year', panel: tab === 'year' && <Year {...shared} onMonth={(date) => { setDates([date]); setTab('dates'); }} /> },
        { id: 'events', title: 'Holidays and events', panel: tab === 'events' && <Events {...shared} onDate={(date) => { setDates([date]); setTab('dates'); }} /> },
        { id: 'places', title: 'Places and flights', panel: tab === 'places' && <Places {...shared} /> },
      ]} />
      {form && <FormDialog spec={form} onClose={() => setForm(null)} />}
    </div>
  );
}

// ---- dates side by side (WHEN-8, WHEN-9, WHEN-12) ----

function Dates({ trip, id, version, dates, setDates, chooseDate }: Shared & { dates: string[]; setDates(d: string[]): void; chooseDate(d: string): void }) {
  const [next, setNext] = useState('');
  const query = dates.map((d) => `&d=${d}`).join('');
  const { data, error } = useData<PeriodsView>(`/api/trips/${id}/when?v=${version}${query}`, id);
  const periods = data?.periods ?? [];
  const shown = dates.length ? dates : periods.map((p) => p.departure);
  const add = () => {
    if (next && !shown.includes(next) && shown.length < 4) setDates([...shown, next]);
    setNext('');
  };
  const differs = (i: number, pick: (p: PeriodView) => unknown) => (i > 0 && JSON.stringify(pick(periods[i])) !== JSON.stringify(pick(periods[0])) ? 'is-changed' : undefined);
  const row = (title: string, cell: (p: PeriodView) => React.ReactNode, pick?: (p: PeriodView) => unknown) => (
    <tr>
      <th scope="row">{title}</th>
      {periods.map((p, i) => <td key={p.departure} className={pick ? differs(i, pick) : undefined}>{cell(p)}</td>)}
    </tr>
  );

  return (
    <div className="stack">
      <div className="row row--end">
        <label className="hp-field">
          <span className="hp-field__label">Leaving on</span>
          <input className="hp-input" type="date" aria-label="Leaving on" value={next} onChange={(e) => setNext(e.target.value)} />
        </label>
        <button type="button" className="hp-button" disabled={!next || shown.length >= 4} onClick={add}>{shown.length ? 'Compare' : 'Show'}</button>
        {shown.length >= 4 && <span className="hp-caption">Four dates is the most. Remove one to add another.</span>}
      </div>
      {error && <Message kind="danger">{error}</Message>}
      {data && !periods.length && <p className="hp-muted">This trip has no start date yet. Choose a date to see what it would be like.</p>}
      {periods.length > 0 && (
        <div className="compare">
          <table className="hp-table hp-periods" aria-label="Dates compared">
            <thead>
              <tr>
                <th scope="col"><span className="visually-hidden">What is compared</span></th>
                {periods.map((p) => (
                  <th key={p.departure} scope="col">
                    <div className="row">
                      <span className="grow">Leaving {long(p.departure)}</span>
                      {periods.length > 1 && <IconButton icon="x" label={`Remove ${long(p.departure)}`} onClick={() => setDates(shown.filter((d) => d !== p.departure))} />}
                    </div>
                    {p.departure === data!.start_date
                      ? <span className="hp-caption">This option's date</span>
                      : <button type="button" className="hp-button hp-button--compact" onClick={() => chooseDate(p.departure)}>Use this date</button>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {row('Getting home', (p) => long(p.home_arrive))}
              {row('Flights, each', (p) => (p.flight_price_per_person === null ? <span className="hp-muted">Not known</span> : money(p.flight_price_per_person, trip.currency)), (p) => p.flight_price_per_person)}
              {row('Wet days to expect', (p) => (p.wet_days === null ? <span className="hp-muted">Not known</span> : p.wet_days), (p) => p.wet_days)}
              {row('For', (p) => <Points period={p} only="for" />)}
              {row('Against', (p) => <Points period={p} only="against" />)}
              {row('Also on', (p) => <Points period={p} only="also_on" />)}
              {periods[0].stops.map((first, n) => (
                <tr key={n}>
                  <th scope="row">{first.name}</th>
                  {periods.map((p, i) => <td key={p.departure} className={differs(i, (x) => [x.stops[n]?.weather, x.stops[n]?.crowds, x.stops[n]?.cost, x.stops[n]?.entries.map((e) => e.id)])}>{p.stops[n] && <StopCell stop={p.stops[n]} />}</td>)}
                </tr>
              ))}
              {periods.some((p) => p.not_checked.length || p.no_school_source.length) && row('Holidays not checked', (p) => (
                <>
                  <div>{p.not_checked.map((n) => n.name).join(', ') || 'All checked'}</div>
                  {p.no_school_source.length > 0 && <div className="hp-caption">No source for school holidays in {p.no_school_source.join(', ')}</div>}
                </>
              ))}
              {periods.some((p) => p.missing_levels.length) && row('Not filled in', (p) => (
                <ul className="plain">{p.missing_levels.map((m) => <li key={`${m.place}${m.month}`}>{m.name}, {MONTHS[m.month - 1]}: {[m.crowds && 'crowds', m.cost && 'cost'].filter(Boolean).join(' and ')}</li>)}</ul>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function StopCell({ stop }: { stop: PeriodView['stops'][number] }) {
  const stayed = stop.arrive !== stop.depart;
  return (
    <div className="hp-periods__cell">
      <span>{span(stop.arrive, stop.depart)}</span>
      {stayed && FACTORS.map((f) => <Levels key={f} factor={f} counts={stop[f]} rough={stop.rough[f]} />)}
      {stop.entries.map((e) => <span key={e.id} className="hp-caption">{e.name} ({KIND_NAMES[e.kind].toLowerCase()})</span>)}
      <details>
        <summary>Day by day</summary>
        <ul className="plain stack stack--tight">
          {stop.days.map((d) => (
            <li key={d.date}>
              <strong>{d.weekday} {day(d.date)}</strong>
              {d.entries.map((e) => <div key={e.id}>{e.name} <span className="hp-caption">{KIND_NAMES[e.kind]}{e.about ? `, ${e.about}` : ''}</span></div>)}
              {d.parks.map((p) => <div key={p.id}>{p.name}: {p.hours}</div>)}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

// ---- the year at a glance (WHEN-10) ----

function Year({ trip, id, version, onMonth }: Shared & { onMonth(date: string): void }) {
  const [year, setYear] = useState<number | null>(null);
  const { data, error } = useData<YearView>(`/api/trips/${id}/when/year?v=${version}${year ? `&year=${year}` : ''}`, id);
  if (error) return <Message kind="danger">{error}</Message>;
  if (!data) return <p>Loading…</p>;
  const total = (factor: Factor, i: number) => Object.entries(data.months[i].totals[factor]).map(([level, n]) => `${n} ${level === 'unknown' ? 'not known' : level}`).join(', ');
  return (
    <div className="stack">
      <div className="row">
        <IconButton icon="minus" label="Year before" onClick={() => setYear(data.year - 1)} />
        <strong>{data.year}</strong>
        <IconButton icon="plus" label="Year after" onClick={() => setYear(data.year + 1)} />
        <span className="hp-caption">Each column leaves on the 15th of that month. A cell lists weather, crowds, then cost.</span>
      </div>
      {!data.rows.length ? <p className="hp-muted">No stops yet.</p> : (
        <div className="compare">
          <table className="hp-table hp-periods year" aria-label={`Departure months of ${data.year}`}>
            <thead>
              <tr>
                <th scope="col">Stop</th>
                {data.months.map((m, i) => <th key={m.departure} scope="col"><button type="button" className="hp-button hp-button--compact hp-button--quiet" title={`Show leaving ${long(m.departure)}`} onClick={() => onMonth(m.departure)}>{MONTHS[i].slice(0, 3)}</button></th>)}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r, n) => (
                <tr key={n}>
                  <th scope="row">{r.name}</th>
                  {r.cells.map((c, i) => (
                    <td key={i}>
                      <div className="hp-periods__cell">
                        {c.arrive !== c.depart && (FACTORS.every((f) => Object.keys(c[f]).join() === 'unknown')
                          ? <span className="hp-level hp-level--unknown">Not known</span>
                          : FACTORS.map((f) => <Levels key={f} factor={f} counts={c[f]} rough={c.rough[f]} short />))}
                        {c.entries.length > 0 && <span className="hp-caption" title={c.entries.join(', ')}>{plural(c.entries.length, 'date')} to know</span>}
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
              <tr>
                <th scope="row">Flights, each</th>
                {data.months.map((m) => <td key={m.departure}>{m.flight_price_per_person === null ? <span className="hp-muted">Not known</span> : money(m.flight_price_per_person, trip.currency)}</td>)}
              </tr>
              <tr>
                <th scope="row">Wet days</th>
                {data.months.map((m) => <td key={m.departure}>{m.wet_days ?? <span className="hp-muted">Not known</span>}</td>)}
              </tr>
              {FACTORS.map((f) => (
                <tr key={f}>
                  <th scope="row">{FACTOR_NAMES[f]}, nights</th>
                  {data.months.map((m, i) => <td key={m.departure} className="hp-caption">{total(f, i)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---- holidays, events and park hours (WHEN-5, 6, 7, 11) ----

function entryForm(trip: TripView, entry?: NonNullable<Trip['dates']>[number]): FormSpec {
  return {
    title: entry ? 'Change a date' : 'Add a date',
    submit: entry ? 'Change' : 'Add',
    fields: [
      { key: 'place', label: 'Where', type: 'select', value: entry?.place ?? trip.home ?? trip.places[0]?.id, options: trip.places.map((p) => ({ value: p.id, label: p.id === trip.home ? `${p.name} (home)` : p.name })) },
      { key: 'kind', label: 'What it is', type: 'select', value: entry?.kind ?? 'event', options: Object.entries(KIND_NAMES).map(([value, label]) => ({ value, label })) },
      { key: 'name', label: 'Name', value: entry?.name ?? '', required: true },
      { key: 'from', label: 'First day', type: 'date', value: entry?.from ?? '', required: true },
      { key: 'to', label: 'Last day (if more than one)', type: 'date', value: entry?.to ?? '' },
      { key: 'about', label: 'What it is about, such as a park (optional)', value: entry?.about ?? '' },
      { key: 'wanted', label: 'We want to be there for it', type: 'checkbox', value: Boolean(entry?.wanted), when: (v) => v.kind === 'event' },
      { key: 'source', label: 'Where you found it (link, optional)', value: entry?.provenance?.source ?? '' },
    ],
    run: async (v, changed) => {
      const input = {
        place: v.place, kind: v.kind, name: v.name, from: v.from, to: (v.to as string) || (v.from as string),
        wanted: v.kind === 'event' && Boolean(v.wanted),
        ...(v.about || entry?.about ? { about: (v.about as string) || null } : {}),
        ...(changed.has('source') ? { source: v.source } : {}),
      };
      if (entry) await act('conditions.update_date', { trip: trip.id, date: entry.id, ...input });
      else await act('conditions.add_date', { trip: trip.id, ...input });
    },
  };
}

function Events({ trip, id, version, openForm, run, busy, onDate }: Shared & { onDate(date: string): void }) {
  const { data: wanted } = useData<WantedView>(`/api/trips/${id}/when/events?v=${version}`, id);
  const entries = [...(trip.dates ?? [])].sort((a, b) => a.from.localeCompare(b.from) || a.name.localeCompare(b.name));
  const placeName = (place: string) => trip.places.find((p) => p.id === place)?.name ?? place;
  return (
    <div className="stack">
      <div className="row">
        <button type="button" className="hp-button" onClick={() => openForm(entryForm(trip))} disabled={!trip.places.length}><Icon name="plus" />Add a date</button>
        <button type="button" className="hp-button" disabled={Boolean(busy)} onClick={() => void run('conditions.get_holidays')}>Get holidays</button>
      </div>
      <p className="hp-caption">Holidays come from date-holidays (CC BY-SA 3.0), bundled with the app, and <a href="https://www.openholidaysapi.org/" target="_blank" rel="noreferrer">OpenHolidays</a>.</p>

      {wanted?.map((event) => (
        <section key={event.entry.id} className="section" aria-label={event.entry.name}>
          <h2>Getting to {event.entry.name}</h2>
          <p className="hp-muted">{event.entry.place_name}, {span(event.entry.from, event.entry.to)}. Leaving on any of these dates puts you there.</p>
          {!event.departures.length ? <Message>This plan does not stop at {event.entry.place_name}, so no date gets you there.</Message> : (
            <ul className="plain rows">
              {event.departures.map((d) => (
                <li key={d.date} className="row">
                  <button type="button" className="hp-button hp-button--compact hp-button--quiet" onClick={() => onDate(d.date)}>{d.weekday} {long(d.date)}</button>
                  <span className="hp-caption">{nights(d.poor)} of poor weather, {d.busy} busy, {d.high} high cost, {plural(d.holidays, 'holiday')}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}

      <section className="section" aria-label="Dates">
        <h2>Dates to know</h2>
        {!entries.length && <p className="hp-muted">Nothing yet. Get the holidays, add an event, or ask Claude to research them.</p>}
        <ul className="plain rows">
          {entries.map((e) => (
            <li key={e.id} className="row">
              <span className="grow">
                <strong>{e.name}</strong> <span className="hp-caption">{KIND_NAMES[e.kind]}{e.wanted ? ', wanted' : ''} · {placeName(e.place)} · {long(e.from)}{e.to !== e.from && ` to ${long(e.to)}`}{e.about ? ` · ${e.about}` : ''}</span>
                {e.provenance?.source && <span className="hp-caption"> · {/^https?:\/\//.test(e.provenance.source) ? <a href={e.provenance.source} target="_blank" rel="noreferrer">{new URL(e.provenance.source).hostname}</a> : e.provenance.source}</span>}
              </span>
              <IconButton icon="pencil" label={`Change ${e.name}`} onClick={() => openForm(entryForm(trip, e))} />
              <IconButton icon="trash-2" label={`Remove ${e.name}`} onClick={() => void run('conditions.remove_date', { date: e.id })} />
            </li>
          ))}
        </ul>
      </section>

      <ParkHours trip={trip} version={version} id={id} run={run} busy={busy} />
    </div>
  );
}

function ParkHours({ trip, id, version, run, busy }: Pick<Shared, 'trip' | 'id' | 'version' | 'run' | 'busy'>) {
  const { data } = useData<PeriodsView>(`/api/trips/${id}/when?v=${version}`, id);
  const stops = data?.periods[0]?.stops ?? [];
  const [place, setPlace] = useState('');
  const [words, setWords] = useState('');
  const [found, setFound] = useState<{ id: string; name: string; resort: string }[] | null>(null);
  const [park, setPark] = useState<{ id: string; name: string } | null>(null);
  const [range, setRange] = useState({ from: '', to: '' });
  const [problem, setProblem] = useState('');
  const chosen = place || stops[0]?.place || trip.places.find((p) => p.id !== trip.home)?.id || '';
  const stay = stops.find((s) => s.place === chosen);
  const from = range.from || stay?.arrive || '';
  const to = range.to || stay?.depart || '';
  const search = async (event: React.FormEvent) => {
    event.preventDefault();
    setProblem('');
    setPark(null);
    try {
      setFound(await get(`/api/parks?q=${encodeURIComponent(words)}`));
    } catch (e) {
      setProblem((e as Error).message);
    }
  };
  return (
    <section className="section" aria-label="Theme park hours">
      <h2>Theme park hours</h2>
      <p className="hp-caption">Opening hours, not crowds, from <a href="https://www.themeparks.wiki/" target="_blank" rel="noreferrer">ThemeParks.wiki</a>. For quiet and busy months, read a site such as Thrill Data and add what you find as dates.</p>
      {(trip.parks ?? []).map((p) => <p key={p.id} className="hp-caption">{p.park.name}: hours read {long(p.checked_on)}, shown day by day under the stop.</p>)}
      <form className="row row--end" onSubmit={(e) => void search(e)}>
        <label className="hp-field">
          <span className="hp-field__label">At</span>
          <select className="hp-select" aria-label="At" value={chosen} onChange={(e) => { setPlace(e.target.value); setRange({ from: '', to: '' }); }}>
            {trip.places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="hp-field">
          <span className="hp-field__label">Park name</span>
          <input className="hp-input" aria-label="Park name" value={words} onChange={(e) => setWords(e.target.value)} />
        </label>
        <button type="submit" className="hp-button" disabled={words.trim().length < 2}>Find</button>
      </form>
      {problem && <Message kind="danger">{problem}</Message>}
      {found && !found.length && <p className="hp-muted">No park by that name.</p>}
      {found && found.length > 0 && (
        <div className="row" role="group" aria-label="Parks found">
          {found.map((p) => <button key={p.id} type="button" className="hp-button hp-button--compact" aria-pressed={park?.id === p.id} onClick={() => setPark(p)}>{p.name}{p.resort !== p.name ? `, ${p.resort}` : ''}</button>)}
        </div>
      )}
      {park && (
        <div className="row row--end">
          <label className="hp-field"><span className="hp-field__label">From</span><input className="hp-input" type="date" aria-label="From" value={from} onChange={(e) => setRange({ from: e.target.value, to })} /></label>
          <label className="hp-field"><span className="hp-field__label">To</span><input className="hp-input" type="date" aria-label="To" value={to} onChange={(e) => setRange({ from, to: e.target.value })} /></label>
          <button type="button" className="hp-button hp-button--primary" disabled={!from || !to || Boolean(busy)}
            onClick={() => void run('conditions.get_park_hours', { place: chosen, park: park.id, name: park.name, from, to })}>Get hours for {park.name}</button>
        </div>
      )}
    </section>
  );
}

// ---- what is known about each place, and flight prices (WHEN-2, 3, 4, 13) ----

/** A figure as shown: rough ones start with ~ (WHEN-17). */
const shown = (record: MonthConditions | undefined, field: 'crowds' | 'cost') => {
  const value = record?.[field];
  if (!value) return '';
  const basis = record.provenance?.[field]?.basis;
  return `${basis && basis !== 'typed' ? '~' : ''}${value[0].toUpperCase()}${value.slice(1)}`;
};
const LEVEL_NAMES = { ideal: 'Ideal', fair: 'Fair', poor: 'Poor', unknown: '' };

function monthForm(trip: TripView, place: Place | TripView['places'][number], month: number): FormSpec {
  const record = trip.conditions?.find((c) => c.place === place.id && c.month === month);
  const numbers = [['avg_high_c', 'Average high, °C'], ['avg_low_c', 'Average low, °C'], ['wet_days', 'Wet days (5 mm or more)']] as const;
  const choices = [['crowds', 'Crowds'], ['cost', 'Cost of stays and things to do'], ['weather_level', 'Weather level']] as const;
  return {
    title: `${place.name} in ${MONTHS[month - 1]}`,
    submit: 'Save',
    fields: [
      ...numbers.map(([key, label]) => ({ key, label, type: 'number' as const, value: record?.[key]?.toString() ?? '' })),
      ...choices.map(([key, label]) => ({ key, label, type: 'select' as const, value: record?.[key] ?? '', options: options(CHOICES[key]) })),
      { key: 'mine', label: 'The rough figures shown are right: keep them as mine', type: 'checkbox' as const, when: () => Object.values(record?.provenance ?? {}).some((p) => p.basis && p.basis !== 'typed') },
    ],
    run: async (v, changed) => {
      const input: Record<string, unknown> = {};
      for (const [key, label] of numbers) if (changed.has(key) || (v.mine && record?.[key] !== undefined)) input[key] = numberOf(v[key], label);
      for (const [key] of choices) if (changed.has(key) || (v.mine && record?.[key] !== undefined)) input[key] = v[key] || null;
      if (Object.keys(input).length) await act('conditions.set_month', { trip: trip.id, place: place.id, month, ...input });
    },
  };
}

/** Every two letter code that names a country. */
function countryOptions() {
  const names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const found = [...letters].flatMap((a) => [...letters].flatMap((b) => {
    const name = names.of(a + b);
    return name ? [{ value: a + b, label: name }] : [];
  }));
  return [{ value: '', label: 'Not set' }, ...found.sort((a, b) => a.label.localeCompare(b.label))];
}

function Places({ trip, openForm, run, busy, version }: Shared) {
  const [problem, setProblem] = useState('');
  const option = trip.options.find((o) => version.startsWith(`${o.label}.`))!;
  const used = new Set([...option.plan.stops.filter((s) => s.nights > 0).map((s) => s.place), ...(trip.conditions ?? []).map((c) => c.place)]);
  const places = trip.places.filter((p) => used.has(p.id) || p.id === trip.home);

  const settings = async (place: TripView['places'][number]) => {
    setProblem('');
    let regions: { statistical: { code: string; name: string }[]; holiday: { code: string; name: string }[] | null } = { statistical: [], holiday: [] };
    try {
      if (place.country) regions = await get(`/api/regions?country=${place.country}`);
    } catch (e) {
      setProblem((e as Error).message);
    }
    const list = (items: { code: string; name: string }[], current?: string) => [
      { value: '', label: 'Not set' },
      ...(current && !items.some((r) => r.code === current) ? [{ value: current, label: current }] : []),
      ...items.map((r) => ({ value: r.code, label: r.name })),
    ];
    openForm({
      title: `Where ${place.name} is`,
      message: place.country ? undefined : 'Choose the country first. Open this again to choose its regions.',
      submit: 'Save',
      fields: [
        { key: 'country', label: 'Country', type: 'select', value: place.country ?? '', options: countryOptions() },
        ...(place.country ? [
          { key: 'school_region', label: 'School holiday region', type: 'select' as const, value: place.school_region ?? '', options: list(regions.holiday ?? [], place.school_region) },
          { key: 'statistical_region', label: 'Statistical region, for crowd figures in Europe', type: 'select' as const, value: place.statistical_region ?? '', options: list(regions.statistical, place.statistical_region) },
        ] : []),
      ],
      run: async (v, changed) => {
        const input: Record<string, unknown> = {};
        for (const key of ['country', 'school_region', 'statistical_region']) if (changed.has(key)) input[key] = v[key] || null;
        // A region belongs to its country, so it does not outlast a change of country.
        if (changed.has('country') && place.country) Object.assign(input, { school_region: null, statistical_region: null });
        if (Object.keys(input).length) await act('place.update', { trip: trip.id, place: place.id, ...input });
      },
    });
  };

  const fareForm = (month?: number): FormSpec => ({
    title: 'Flight price for a month',
    message: 'For your main flights, per person. It is for comparing dates and changes no total.',
    submit: 'Save',
    fields: [
      { key: 'month', label: 'Leaving in', type: 'select', value: String(month ?? 1), options: MONTHS.map((label, i) => ({ value: String(i + 1), label })) },
      { key: 'price', label: `Price each, ${trip.currency}`, type: 'number', value: trip.fares?.find((f) => f.month === month)?.price_per_person.toString() ?? '', required: true },
      { key: 'source', label: 'Where you found it (link, optional)', value: trip.fares?.find((f) => f.month === month)?.provenance?.price_per_person?.source ?? '' },
    ],
    run: async (v, changed) => {
      await act('conditions.set_fare', { trip: trip.id, month: Number(v.month), price_per_person: numberOf(v.price, 'The price'), ...(changed.has('source') ? { source: v.source } : {}) });
    },
  });

  return (
    <div className="stack">
      {problem && <Message kind="danger">{problem}</Message>}
      <div className="row">
        <button type="button" className="hp-button" disabled={Boolean(busy)} onClick={() => void run('conditions.get_weather')}>Get weather</button>
        <button type="button" className="hp-button" disabled={Boolean(busy)} onClick={() => void run('conditions.get_crowds')}>Get crowds</button>
      </div>
      <p className="hp-caption">Weather data by <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo.com</a> (CC BY 4.0). Crowd figures: <a href="https://ec.europa.eu/eurostat/web/tourism/information-data" target="_blank" rel="noreferrer">Eurostat</a>, nights in tourist accommodation across a whole region. Click a month to change it.</p>

      <section className="section" aria-label="Flight prices">
        <h2>Flight prices by departure month</h2>
        <ul className="plain rows">
          {[...(trip.fares ?? [])].sort((a, b) => a.month - b.month).map((f) => (
            <li key={f.id} className="row">
              <span className="grow">{MONTHS[f.month - 1]}: {money(f.price_per_person, trip.currency, f.provenance?.price_per_person?.basis === 'estimate')} each</span>
              <IconButton icon="pencil" label={`Change the ${MONTHS[f.month - 1]} price`} onClick={() => openForm(fareForm(f.month))} />
              <IconButton icon="trash-2" label={`Remove the ${MONTHS[f.month - 1]} price`} onClick={() => void run('conditions.remove_fare', { month: f.month })} />
            </li>
          ))}
        </ul>
        <div className="row"><button type="button" className="hp-button hp-button--compact" onClick={() => openForm(fareForm())}><Icon name="plus" />Add a flight price</button></div>
      </section>

      {places.map((place) => {
        const records = (trip.conditions ?? []).filter((c) => c.place === place.id);
        const years = records.find((c) => c.weather_years)?.weather_years;
        const region = records.find((c) => c.crowds_from)?.crowds_from;
        return (
          <details key={place.id} className="section">
            <summary><strong>{place.name}</strong> <span className="hp-caption">{records.length ? `${plural(records.length, 'month')} filled in` : 'Nothing yet'}{years ? ` · weather is the average of ${years[0]} to ${years[1]}` : ''}{region ? ` · crowds from ${region.region}, ${region.year}` : ''}</span></summary>
            <div className="row">
              <button type="button" className="hp-button hp-button--compact" onClick={() => void settings(place)}>Country and regions</button>
              <span className="hp-caption">{[place.country, place.school_region, place.statistical_region].filter(Boolean).join(' · ') || 'Not set'}</span>
            </div>
            <div className="compare">
              <table className="hp-table hp-periods" aria-label={`${place.name} by month`}>
                <thead><tr>{['Month', 'High °C', 'Low °C', 'Wet days', 'Weather', 'Crowds', 'Cost'].map((h) => <th key={h} scope="col">{h}</th>)}<th scope="col"><span className="visually-hidden">Clear</span></th></tr></thead>
                <tbody>
                  {MONTHS.map((name, i) => {
                    const record = records.find((c) => c.month === i + 1);
                    return (
                      <tr key={name}>
                        <th scope="row"><button type="button" className="hp-button hp-button--compact hp-button--quiet" aria-label={`Change ${place.name} in ${name}`} onClick={() => openForm(monthForm(trip, place, i + 1))}>{name}</button></th>
                        <td>{record?.avg_high_c}</td>
                        <td>{record?.avg_low_c}</td>
                        <td>{record?.wet_days}</td>
                        <td>{LEVEL_NAMES[weatherLevel(record)]}</td>
                        <td>{shown(record, 'crowds')}</td>
                        <td>{shown(record, 'cost')}</td>
                        <td>{record && <IconButton icon="trash-2" label={`Clear ${place.name} in ${name}`} onClick={() => void run('conditions.clear_month', { place: place.id, month: i + 1 })} />}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </details>
        );
      })}
    </div>
  );
}
