// A trip: its options with their history, what to compare, settings and what the trip keeps.
import { useState } from 'react';
import type { OptionView, TripView } from '../../server/views.ts';
import { act, useData } from '../api.ts';
import { Conversations } from '../components/Conversations.tsx';
import { FeedbackList } from '../components/Feedback.tsx';
import { FormDialog, numberOf, type FormSpec } from '../components/Form.tsx';
import { linked } from '../components/PlanGrid.tsx';
import { PresentButton } from '../components/Present.tsx';
import { Removed } from '../components/Removed.tsx';
import { Totals } from '../components/Totals.tsx';
import { Badge, Icon, IconButton, Message, Tabs } from '../components/ui.tsx';
import { day, duration, MODE_NAMES, money, nights, plural } from '../format.ts';
import { noteForm, splitOf, transportForm } from '../forms.ts';

export function TripPage({ id }: { id: string }) {
  const { data: trip, error, reload } = useData<TripView>(`/api/trips/${id}`, id);
  const [form, setForm] = useState<FormSpec | null>(null);
  const [problem, setProblem] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [tab, setTab] = useState<string | null>(null);
  if (error) {
    return (
      <div className="page">
        <Message kind="danger">{error}</Message>
        <Removed title="Deleted by the assistant" open show={(e) => e.trip === id && e.action === 'trip.delete'} onPutBack={() => void reload()} />
      </div>
    );
  }
  if (!trip) return <div className="page"><p>Loading…</p></div>;

  const send = async (action: string, input: object) => {
    await act(action, { trip: id, ...input });
    await reload();
  };
  const run = (action: string, input: object) => {
    setProblem('');
    send(action, input).catch((e: Error) => { setProblem(e.message); void reload(); });
  };
  const placeName = (pid: string) => trip.places.find((p) => p.id === pid)?.name ?? pid;
  const pick = (key: string, on: boolean) => setPicked((p) => (on ? [...p, key] : p.filter((k) => k !== key)));
  const compareBox = (key: string, label: string) => (
    <label className="hp-checkbox">
      <input type="checkbox" aria-label={`Compare ${label}`} checked={picked.includes(key)} disabled={!picked.includes(key) && picked.length >= 4} onChange={(e) => pick(key, e.target.checked)} />
      Compare
    </label>
  );

  const settings: FormSpec = {
    title: 'Trip settings', submit: 'Save', places: trip.places,
    fields: [
      { key: 'name', label: 'Trip name', value: trip.name, required: true },
      { key: 'home', label: 'Leaving from', type: 'place', value: trip.home },
      { key: 'currency', label: 'Currency', value: trip.currency },
      { key: 'start', label: 'Start date', type: 'date', value: trip.start_date ?? '' },
      { key: 'limit', label: 'Longest it can be, in nights', type: 'number', value: trip.length_limit_nights?.toString() ?? '' },
      { key: 'travellers', label: 'Travellers, separated by commas', value: trip.travellers.join(', ') },
      { key: 'split', label: 'Usual split, such as 50/50', value: trip.split_percent.join('/') },
    ],
    run: async (v, changed) => {
      const all: Record<string, [string, () => unknown]> = {
        name: ['name', () => v.name],
        home: ['home', () => v.home],
        currency: ['currency', () => String(v.currency).toUpperCase()],
        start: ['start_date', () => v.start || null],
        limit: ['length_limit_nights', () => numberOf(v.limit, 'The limit')],
        travellers: ['travellers', () => String(v.travellers).split(',').map((t) => t.trim()).filter(Boolean)],
        split: ['split_percent', () => splitOf(v.split) ?? undefined],
      };
      await send('trip.update', Object.fromEntries([...changed].map((key) => [all[key][0], all[key][1]()])));
    },
  };

  const optionCard = (option: OptionView) => (
    <article key={option.label} className="hp-card option-card" aria-label={`Option ${option.label}`}>
      <div className="row option-card__head">
        <Badge kind="option">Option {option.label}</Badge>
        <h2 className="grow">{option.name}</h2>
        {option.state === 'chosen' && <Badge kind="success" icon="check">Chosen</Badge>}
        {option.state === 'not chosen' && <Badge>Not chosen</Badge>}
        {option.has_draft && <Badge kind="info">Unsaved changes</Badge>}
        <IconButton icon="pencil" label={`Rename option ${option.label}`} onClick={() => setForm({
          title: `Rename option ${option.label}`, submit: 'Save', fields: [{ key: 'name', label: 'Option name', value: option.name, required: true }],
          run: (v) => send('option.rename', { option: option.label, name: v.name }),
        })} />
      </div>
      <div className="stack">
        <Totals plan={option.plan} currency={trip.currency} travellers={trip.travellers} />
        <div className="row">
          <a className={`hp-button${trip.options.length === 1 ? ' hp-button--primary' : ''}`} href={`#/plan/${id}/${option.label}`}>Open plan</a>
          {option.versions.length > 0 && (option.state === 'open'
            ? <button type="button" className="hp-button" onClick={() => run('option.choose', { option: option.label })}>Choose this one</button>
            : <button type="button" className="hp-button" onClick={() => run('option.reopen', { option: option.label })}>Reopen the choice</button>)}
          <span className="grow" />
          {option.has_draft && option.versions.length > 0 && compareBox(`${option.label}.draft`, `option ${option.label} draft`)}
        </div>
      </div>
      <div className="stack stack--tight">
        <h3>History</h3>
        {!option.versions.length && <p className="hp-muted">Nothing saved yet.</p>}
        <ul className="hp-versions">
          {[...option.versions].reverse().map((v, i) => (
            <li key={v.number} aria-current={i === 0}>
              <span className="row">
                <span className="hp-versions__title">Version {v.number}{i === 0 && <Badge>Current</Badge>}</span>
                <span className="hp-caption grow">{v.saved_on && `Saved ${day(v.saved_on)}`}</span>
                {compareBox(`${option.label}.${v.number}`, `option ${option.label} version ${v.number}`)}
              </span>
              {v.reason && <span>{v.reason}</span>}
              <span className="hp-muted">{nights(v.summary.nights_away)}, {duration(v.summary.travel_minutes)} travel{v.summary.missing_durations > 0 && ' (incomplete)'}, {money(v.summary.cost.total, trip.currency, v.summary.estimates > 0)}{v.summary.missing_prices > 0 && ` (${plural(v.summary.missing_prices, 'price')} missing)`}{v.summary.unconverted > 0 && ` (${plural(v.summary.unconverted, 'price')} not converted)`}</span>
              <span className="row">
                <a className="hp-button hp-button--compact" href={`#/view/${v.id}`}>View version {v.number}</a>
                <button type="button" className="hp-button hp-button--compact hp-button--quiet" disabled={option.has_draft} title={option.has_draft ? 'Save or discard the unsaved changes first' : undefined}
                  onClick={() => { void send('draft.start', { option: option.label, revision: option.revision, from_version: v.number }).then(() => { location.hash = `#/plan/${id}/${option.label}`; }, (e: Error) => setProblem(e.message)); }}>
                  Start from this
                </button>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </article>
  );

  const placeForm = (place: TripView['places'][number] | null): FormSpec => ({
    title: place ? `Change ${place.name}` : 'Add a place', submit: place ? 'Save' : 'Add',
    fields: [
      { key: 'name', label: 'Place name', value: place?.name ?? '', required: true },
      { key: 'lat', label: 'Latitude', type: 'number', value: place?.lat.toString() ?? '', required: true },
      { key: 'lon', label: 'Longitude', type: 'number', value: place?.lon.toString() ?? '', required: true },
    ],
    run: (v) => send(place ? 'place.update' : 'place.add', { ...(place ? { place: place.id } : {}), name: v.name, lat: numberOf(v.lat, 'Latitude'), lon: numberOf(v.lon, 'Longitude') }),
  });

  const shortlist = (
    <section className="hp-card" aria-label="Ways to get between places">
      {!trip.shortlist.length && <p className="hp-muted">None yet. Add them from a leg in the plan.</p>}
      <ul className="plain rows">
        {trip.shortlist.map((o) => {
          const how = `${o.segments.map((s) => MODE_NAMES[s.mode]).join(' then ')}, ${duration(o.duration_minutes)}`;
          const label = `${placeName(o.from)} to ${placeName(o.to)}, ${how}`;
          const ends = { from: o.from, to: o.to, from_name: placeName(o.from), to_name: placeName(o.to) };
          const withNames = { ...o, segments: o.segments.map((s) => ({ ...s, from_name: placeName(s.from), to_name: placeName(s.to) })) };
          return (
            <li key={o.id} className="row">
              <span className="grow"><strong>{placeName(o.from)} to {placeName(o.to)}</strong> <span className="hp-muted">{how}</span></span>
              <span>{o.price_per_person === null ? <span className="hp-muted">no price</span> : money(o.price_per_person, trip.currency)}</span>
              <IconButton icon="pencil" label={`Change ${label}`} onClick={() => setForm(transportForm(trip, ends, withNames, async () => {}))} />
              <IconButton icon="trash-2" label={`Remove ${label}`} onClick={() => run('transport.remove', { transport: o.id })} />
            </li>
          );
        })}
      </ul>
    </section>
  );
  const places = (
    <section className="hp-card" aria-label="Places">
      <ul className="plain rows rows--columns">
        {trip.places.map((p) => (
          <li key={p.id} className="row">
            <span className="grow">{p.name}</span>
            <IconButton icon="pencil" label={`Change ${p.name}`} onClick={() => setForm(placeForm(p))} />
            <IconButton icon="trash-2" label={`Remove ${p.name}`} onClick={() => run('place.remove', { place: p.id })} />
          </li>
        ))}
      </ul>
      <div><button type="button" className="hp-button hp-button--compact" onClick={() => setForm(placeForm(null))}><Icon name="plus" />Add a place</button></div>
    </section>
  );
  const notes = (
    <section className="hp-card" aria-label="Trip notes">
      {!trip.notes.length && <p className="hp-muted">Anything about the whole trip goes here.</p>}
      <ul className="plain rows">
        {trip.notes.map((n, i) => (
          <li key={i} className="row">
            <span className="grow">{linked(n.text)} {n.author === 'assistant' && <Badge kind="info">Assistant</Badge>}</span>
            <IconButton icon="pencil" label={`Change trip note ${i + 1}`} onClick={() => setForm(noteForm('Trip note', n.text, (text) => send('note.update', { note: i + 1, text })))} />
            <IconButton icon="trash-2" label={`Remove trip note ${i + 1}`} onClick={() => run('note.remove', { note: i + 1 })} />
          </li>
        ))}
      </ul>
      <div><button type="button" className="hp-button hp-button--compact" onClick={() => setForm(noteForm('Trip note', '', (text) => send('note.add', { text })))}><Icon name="plus" />Add a note</button></div>
    </section>
  );

  return (
    <div className="page">
      <div className="row row--between row--end">
        <div className="stack stack--tight">
          <h1>{trip.name}</h1>
          <p className="hp-muted">
            {[trip.home ? `Leaving from ${placeName(trip.home)}` : 'Home not set', trip.start_date ? `from ${day(trip.start_date)}` : 'no start date', trip.length_limit_nights !== null && `up to ${nights(trip.length_limit_nights)}`, trip.travellers.join(' and ')].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="row">
          <a className="hp-button hp-button--quiet" href={`/api/trips/${id}/export`} download>Export</a>
          <button type="button" className="hp-button hp-button--quiet" onClick={() => setForm(settings)}>Trip settings</button>
          <PresentButton trip={trip} onLeave={() => void reload()} />
        </div>
      </div>
      {problem && <Message kind="danger">{problem}</Message>}
      {trip.conversations.length > 0 && trip.options.every((o) => !o.versions.length && !o.plan.stops.length) && (
        <Message>Your conversation is saved with this trip. Next, ask in the Claude desktop app: "Make a plan for the trip {trip.name} from its conversation." The stops appear here as Claude adds them.</Message>
      )}
      <Removed title="Removed or replaced by the assistant" show={(e) => e.trip === id} onPutBack={() => void reload()} />
      {picked.length > 0 && (
        <div className="compare-bar row">
          <span className="grow">{picked.length === 1 ? 'Tick one more to compare.' : `${picked.length} versions ticked.`}</span>
          <button type="button" className="hp-button hp-button--compact hp-button--quiet" onClick={() => setPicked([])}>Clear</button>
          <button type="button" className="hp-button hp-button--compact" disabled={picked.length < 2} onClick={() => { location.hash = `#/compare/${id}?${picked.map((k) => `v=${k}`).join('&')}`; }}>
            <Icon name="columns-2" />Compare selected ({picked.length})
          </button>
        </div>
      )}
      <div className={trip.options.length === 1 ? 'cards cards--one' : 'cards'}>{trip.options.map(optionCard)}</div>
      <Tabs label="About this trip" chosen={tab ?? (trip.feedback.length ? 'feedback' : trip.conversations.length ? 'research' : 'notes')} onChoose={setTab} tabs={[
        { id: 'feedback', title: 'Feedback', count: trip.feedback.filter((f) => !f.done).length, panel: <FeedbackList trip={trip} openForm={setForm} send={send} run={run} /> },
        { id: 'notes', title: 'Notes', count: trip.notes.length, panel: notes },
        { id: 'ways', title: 'Ways to get between places', count: trip.shortlist.length, panel: shortlist },
        { id: 'places', title: 'Places', count: trip.places.length, panel: places },
        { id: 'research', title: 'Conversations and research', count: trip.conversations.length, panel: <Conversations trip={trip} onChange={() => void reload()} /> },
      ]} />
      {form && <FormDialog spec={form} onClose={() => setForm(null)} />}
    </div>
  );
}
