import { useRef, useState } from 'react';
import type { TripSummary } from '../../server/views.ts';
import { act, useData } from '../api.ts';
import { sayOnTrip } from '../components/Conversations.tsx';
import { FormDialog, type FormSpec } from '../components/Form.tsx';
import { Removed } from '../components/Removed.tsx';
import { Badge, Icon, Menu, Message } from '../components/ui.tsx';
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
  // Straight from a chat or report to a trip, with nothing left behind if it cannot be read (AI-6).
  const fromConversation = () => setForm({
    title: 'New trip from a conversation', submit: 'Create the trip',
    message: 'In Gemini, share the chat and copy the public link. Reading a link can take up to a minute. You can also paste the text instead.',
    fields: [
      { key: 'name', label: 'Trip name', required: true },
      { key: 'from', label: 'Bring in', type: 'select', options: [{ value: 'link', label: 'A Gemini share link' }, { value: 'text', label: 'Pasted text' }] },
      { key: 'link', label: 'Gemini share link', required: true, when: (v) => v.from === 'link' },
      { key: 'text', label: 'Conversation or report', type: 'textarea', required: true, when: (v) => v.from === 'text' },
    ],
    run: async (v) => {
      const { trip } = await act('trip.create', { name: v.name });
      try {
        const added = await act<{ note?: string }>('conversation.add', { trip, ...(v.from === 'link' ? { share_link: (v.link as string).trim() } : { text: v.text }) });
        if (added.note) sayOnTrip(trip, added.note);
      } catch (error) {
        await act('trip.delete', { trip });
        throw error;
      }
      location.hash = `#/trip/${trip}`;
    },
  });
  const load = async (chosen: File) => {
    let data: unknown;
    try {
      data = JSON.parse(await chosen.text());
    } catch {
      return setProblem('That file is not a backup saved with Export. To bring in a chat or a report, use New trip from a conversation.');
    }
    await run('trip.create', { data });
  };
  const remove = (trip: TripSummary) => setForm({
    title: `Delete ${trip.name}?`, message: 'The trip and all its versions are removed for good. Archive it instead to keep it out of the way.',
    submit: 'Delete', danger: true,
    run: async () => { await act('trip.delete', { trip: trip.id }); await reload(); },
  });

  const card = (trip: TripSummary) => (
    <article key={trip.id} className="hp-card trip-card" aria-label={trip.name}>
      <div className="row row--between">
        <h2><a className="trip-card__link" href={`#/trip/${trip.id}`}>{trip.name}</a></h2>
        <div className="row">
          <Menu label={`More for ${trip.name}`}>
            {trip.archived
              ? <button type="button" className="hp-button hp-button--quiet" onClick={() => void run('trip.restore', { trip: trip.id })}>Restore</button>
              : <button type="button" className="hp-button hp-button--quiet" onClick={() => void run('trip.archive', { trip: trip.id })}>Archive</button>}
            <button type="button" className="hp-button hp-button--quiet hp-button--danger" onClick={() => remove(trip)}>Delete</button>
          </Menu>
        </div>
      </div>
      <ul className="plain trip-card__options">
        {trip.options.map((o) => (
          <li key={o.label} className="stack stack--tight">
            {(trip.options.length > 1 || o.has_draft) && (
              <div className="row">
                <Badge kind="option">Option {o.label}</Badge><a className="trip-card__option" href={`#/plan/${trip.id}/${o.label}`}>{o.name}</a>
                {o.has_draft && <Badge kind="info">Draft</Badge>}
              </div>
            )}
            {o.places.length > 0
              ? <p className="trip-card__route">{o.places.join(' › ')}</p>
              : <p className="hp-muted">No stops yet.</p>}
            <div className="row">
              <strong className="trip-card__total">{money(o.total, trip.currency, o.estimates > 0)}</strong>
              <span className="hp-caption">{nights(o.nights_away)} away</span>
              {o.estimates > 0 && <Badge kind="estimate">~ {plural(o.estimates, 'estimate')}</Badge>}
              {o.unconverted > 0 && <Badge kind="warning" icon="triangle-alert">Incomplete: {plural(o.unconverted, 'price')} not converted</Badge>}
              {o.missing_prices > 0 && <Badge kind="warning" icon="triangle-alert">Incomplete: {plural(o.missing_prices, 'price')} missing</Badge>}
            </div>
          </li>
        ))}
      </ul>
    </article>
  );

  const open = trips?.filter((t) => !t.archived) ?? [];
  const archived = trips?.filter((t) => t.archived) ?? [];
  return (
    <div className="page">
      <div className="row row--between">
        <h1>Trips</h1>
        <div className="row">
          <button type="button" className="hp-button hp-button--quiet" onClick={() => file.current!.click()}>Import a backup</button>
          <input ref={file} type="file" accept=".json,application/json" hidden aria-label="Backup file"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void load(f); }} />
          <button type="button" className="hp-button" onClick={fromConversation}>New trip from a conversation</button>
          <button type="button" className="hp-button hp-button--primary" onClick={create}><Icon name="plus" />New trip</button>
        </div>
      </div>
      {(error || problem) && <Message kind="danger">{error || problem}</Message>}
      {trips && !trips.length && <div className="hp-empty"><p>No trips yet. Choose New trip to start one, or New trip from a conversation to bring in a Gemini chat. Import a backup is only for a trip you saved earlier with Export.</p></div>}
      <div className="cards">{open.map(card)}</div>
      {archived.length > 0 && (
        <section className="section" aria-label="Archived trips">
          <h2>Archived</h2>
          <div className="cards">{archived.map(card)}</div>
        </section>
      )}
      <Removed title="Deleted by the assistant" open show={(e) => e.action === 'trip.delete'} onPutBack={() => void reload()} />
      {form && <FormDialog spec={form} onClose={() => setForm(null)} />}
    </div>
  );
}
