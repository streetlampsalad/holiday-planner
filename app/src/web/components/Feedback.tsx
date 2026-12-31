// What the travellers think, where the planning happens (specs/0009, SHOW-9).
import { highlightOf, REACTIONS, shownFeedback } from '../../core/feedback.ts';
import type { Feedback } from '../../core/types.ts';
import type { TripView } from '../../server/views.ts';
import { day } from '../format.ts';
import type { FormSpec } from './Form.tsx';
import { Badge, Icon, IconButton } from './ui.tsx';

const said = (item: Feedback) => [item.reaction && REACTIONS[item.reaction], item.note].filter(Boolean).join('. ');

/** The open feedback about a place and its highlights, under its stop in the plan grid. */
export function StopFeedback({ trip, place }: { trip: TripView; place: string }) {
  const items = shownFeedback(trip.feedback).filter((f) => !f.done
    && ((f.on.kind === 'place' && f.on.id === place) || (f.on.kind === 'highlight' && highlightOf(f.on.id!).place === place)));
  if (!items.length) return null;
  return (
    <ul className="plain stop-feedback" aria-label="Feedback">
      {items.map((f) => <li key={f.id}><Badge kind="info">{f.traveller}</Badge> {f.on.kind === 'highlight' ? `${highlightOf(f.on.id!).name}: ` : ''}{said(f)}</li>)}
    </ul>
  );
}

interface Props {
  trip: TripView;
  openForm(spec: FormSpec): void;
  send(action: string, input: object): Promise<void>;
  run(action: string, input: object): void;
}

export function FeedbackList({ trip, openForm, send, run }: Props) {
  const items = [...shownFeedback(trip.feedback)].reverse();
  const about = (on: Feedback['on']) =>
    on.kind === 'place' ? (trip.places.find((p) => p.id === on.id)?.name ?? 'A place') : on.kind === 'highlight' ? highlightOf(on.id!).name : on.kind === 'option' ? (trip.options.find((o) => o.label === on.id)?.name ?? 'An option') : 'The whole trip';

  const add: FormSpec = {
    title: 'Add feedback', submit: 'Add',
    fields: [
      { key: 'traveller', label: 'Who', type: 'select', options: trip.travellers.map((t) => ({ value: t, label: t })), value: trip.travellers[0] },
      {
        key: 'on', label: 'About', type: 'select', value: 'trip',
        options: [
          { value: 'trip', label: 'The whole trip' },
          ...trip.options.map((o) => ({ value: `option:${o.label}`, label: `Option ${o.label}, ${o.name}` })),
          ...trip.places.filter((p) => p.id !== trip.home).map((p) => ({ value: `place:${p.id}`, label: p.name })),
        ],
      },
      { key: 'reaction', label: 'Reaction', type: 'select', value: '', options: [{ value: '', label: 'None' }, ...Object.entries(REACTIONS).map(([value, label]) => ({ value, label }))] },
      { key: 'note', label: 'Note', type: 'textarea' },
    ],
    run: (v) => {
      const [kind, ...rest] = String(v.on).split(':');
      const id = rest.join(':');
      return send('feedback.add', { traveller: v.traveller, on: { kind, ...(id ? { id } : {}) }, reaction: v.reaction || undefined, note: String(v.note).trim() || undefined });
    },
  };

  return (
    <section className="hp-card" aria-label="Feedback">
      {!items.length && <p className="hp-muted">None yet. It can be given here or while presenting.</p>}
      <ul className="plain rows">
        {items.map((f) => (
          <li key={f.id} className="row">
            <span className={`grow${f.done ? ' hp-muted' : ''}`}>
              {f.traveller} on {about(f.on)}: {said(f)} <span className="hp-caption">{day(f.at.slice(0, 10))}</span> {f.done && <Badge kind="success" icon="check">Done</Badge>}
            </span>
            {!f.done && <IconButton icon="check" label={`Mark done: ${f.traveller} on ${about(f.on)}`} onClick={() => run('feedback.resolve', { feedback: f.id })} />}
            <IconButton icon="trash-2" label={`Remove: ${f.traveller} on ${about(f.on)}`} onClick={() => run('feedback.remove', { feedback: f.id })} />
          </li>
        ))}
      </ul>
      <div><button type="button" className="hp-button hp-button--compact" onClick={() => openForm(add)}><Icon name="plus" />Add feedback</button></div>
    </section>
  );
}
