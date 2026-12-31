// What a traveller thinks of the screen being shown, given while presenting (specs/0009, SHOW-8).
import { useState } from 'react';
import { REACTIONS, shownFeedback } from '../../core/feedback.ts';
import type { Feedback } from '../../core/types.ts';
import { act } from '../api.ts';

export interface Subject {
  on: Feedback['on'];
  name: string;
}

interface Props {
  trip: string;
  version: string;
  travellers: string[];
  subjects: Subject[];
  traveller: string;
  onTraveller(name: string): void;
  /** The trip's feedback, including what has been given during this presentation. */
  history: Feedback[];
  onSaved(item: Feedback): void;
  /** Part of the page, as on the remote, not floating over a presentation. */
  inline?: boolean;
}

export function ReactPanel({ trip, version, travellers, subjects, traveller, onTraveller, history, onSaved, inline }: Props) {
  const [picked, setPicked] = useState(0);
  const [note, setNote] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const subject = subjects[picked];
  const reaction = shownFeedback(history).find(
    (f) => f.reaction && f.traveller === traveller && f.on.kind === subject.on.kind && f.on.id === subject.on.id,
  )?.reaction;

  const save = async (choice?: Feedback['reaction']) => {
    const input = { traveller, on: subject.on, reaction: choice, note: note.trim() || undefined, version };
    setBusy(true);
    setStatus('');
    try {
      await act('feedback.add', { trip, ...input });
      setNote('');
      setStatus(`Saved for ${traveller}`);
      onSaved({ ...input, id: `new${history.length}`, at: '' });
    } catch (e) {
      setStatus((e as Error).message);
    }
    setBusy(false);
  };

  return (
    <form className={`${inline ? 'remote__react' : 'present__react'} hp-card`} aria-label={`What you think of ${subject.name}`} onSubmit={(e) => { e.preventDefault(); if (note.trim()) void save(); }}>
      <div className="hp-segmented" role="group" aria-label="Who is this">
        {travellers.map((t) => <button type="button" key={t} aria-pressed={t === traveller} onClick={() => { onTraveller(t); setStatus(''); }}>{t}</button>)}
      </div>
      {subjects.length > 1 && (
        <div className="hp-segmented" role="group" aria-label="Which do you prefer">
          {subjects.map((s, i) => <button type="button" key={s.on.id} aria-pressed={i === picked} onClick={() => { setPicked(i); setStatus(''); }}>{s.name}</button>)}
        </div>
      )}
      {subject.on.kind !== 'trip' && (
        <div className="row">
          {(Object.keys(REACTIONS) as (keyof typeof REACTIONS)[]).map((key) => (
            <button type="button" key={key} className={`hp-button${reaction === key ? ' hp-button--primary' : ''}`} aria-pressed={reaction === key} disabled={busy} onClick={() => void save(key)}>
              {REACTIONS[key]}
            </button>
          ))}
        </div>
      )}
      <div className="row">
        <input className="hp-input grow" aria-label="Note" placeholder={subject.on.kind === 'trip' ? 'What about…?' : 'Add a note (optional)'} value={note} onChange={(e) => setNote(e.target.value)} />
        <button type="submit" className="hp-button" disabled={busy || !note.trim()}>Save note</button>
      </div>
      <p className="hp-caption" role="status">{status}</p>
    </form>
  );
}
