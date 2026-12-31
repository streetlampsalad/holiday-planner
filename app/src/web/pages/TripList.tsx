import { useRef, useState } from 'react';
import type { TripSummary } from '../../server/views.ts';
import { act, useData } from '../api.ts';
import { FormDialog, type FormSpec } from '../components/Form.tsx';
import { Badge, Icon, Message } from '../components/ui.tsx';
import { money, nights, plural } from '../format.ts';

export function TripList() {
  const { data: trips, error, reload } = useData<TripSummary[]>('/api/trips');
  const [form, setForm] = useState<FormSpec | null>(null);
  const [problem, setProblem] = useState('');
  const file = useRef<HTMLInputElement>(null);

  const run = async (action: string, input: object) => {
    try {
      setProblem('');
      await act(action, input);
      await reload();
    } catch (e) {
      setProblem((e as Error).message);
    }
  };
  const create = () => setForm({
    title: 'New trip', submit: 'Create', fields: [{ key: 'name', label: 'Trip name', required: true }],
    run: async (v) => {
      const { trip } = await act('trip.create', { name: v.name });
      location.hash = `#/plan/${trip}/A`;
    },
  });
  const load = async (chosen: File) => {
    let data: unknown;
    try {
      data = JSON.parse(await chosen.text());
    } catch {
      return setProblem('That file is not a backup saved with Export');
    }
    await run('trip.create', { data });
  };
  const remove = (trip: TripSummary) => setForm({
    title: `Delete ${trip.name}?`, message: 'The trip and all its versions are removed for good. Archive it instead to keep it out of the way.',
    submit: 'Delete', danger: true,
    run: async () => { await act('trip.delete', { trip: trip.id }); await reload(); },
  });

  const card = (trip: TripSummary) => (
    <article key={trip.id} className="hp-card" aria-label={trip.name}>
      <h2><a href={`#/trip/${trip.id}`}>{trip.name}</a></h2>
      {trip.waiting > 0 && <div className="row"><Badge kind="info">{trip.waiting} waiting for you</Badge></div>}
      <ul className="plain stack">
        {trip.options.map((o) => (
          <li key={o.label} className="stack stack--tight">
            <div className="row"><Badge kind="option">Option {o.label}</Badge><a href={`#/plan/${trip.id}/${o.label}`}>{o.name}</a>{o.has_draft && <Badge kind="info">Draft</Badge>}</div>
            <div className="row">
              <span>{nights(o.nights_away)} away</span>
              <strong>{money(o.total, trip.currency, o.estimates > 0)}</strong>
              {o.estimates > 0 && <Badge kind="estimate">~ {plural(o.estimates, 'estimate')}</Badge>}
              {o.missing_prices > 0 && <Badge kind="warning" icon="triangle-alert">Incomplete: {plural(o.missing_prices, 'price')} missing</Badge>}
            </div>
          </li>
        ))}
      </ul>
      <div className="row">
        {trip.archived
          ? <button type="button" className="hp-button hp-button--compact" onClick={() => void run('trip.restore', { trip: trip.id })}>Restore</button>
          : <button type="button" className="hp-button hp-button--compact" onClick={() => void run('trip.archive', { trip: trip.id })}>Archive</button>}
        <button type="button" className="hp-button hp-button--compact hp-button--danger" onClick={() => remove(trip)}>Delete</button>
      </div>
    </article>
  );

  const open = trips?.filter((t) => !t.archived) ?? [];
  const archived = trips?.filter((t) => t.archived) ?? [];
  return (
    <div className="page">
      <div className="row row--between">
        <h1>Trips</h1>
        <div className="row">
          <button type="button" className="hp-button" onClick={() => file.current!.click()}>Import a backup</button>
          <input ref={file} type="file" accept=".json,application/json" hidden aria-label="Backup file"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void load(f); }} />
          <button type="button" className="hp-button hp-button--primary" onClick={create}><Icon name="plus" />New trip</button>
        </div>
      </div>
      {(error || problem) && <Message kind="danger">{error || problem}</Message>}
      {trips && !trips.length && <div className="hp-empty"><p>No trips yet. Choose New trip to start one. Import a backup is only for a trip you saved earlier with Export.</p></div>}
      <div className="cards">{open.map(card)}</div>
      {archived.length > 0 && (
        <section className="section" aria-label="Archived trips">
          <h2>Archived</h2>
          <div className="cards">{archived.map(card)}</div>
        </section>
      )}
      {form && <FormDialog spec={form} onClose={() => setForm(null)} />}
    </div>
  );
}
