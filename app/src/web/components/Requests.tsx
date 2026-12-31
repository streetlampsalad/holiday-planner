// What the assistant asked for that only the person can allow (specs/0007, AI-3).
import { useState } from 'react';
import type { TripView } from '../../server/views.ts';
import { answer } from '../api.ts';
import { Badge, Message } from './ui.tsx';

export function Requests({ trip, onAnswered }: { trip: TripView; onAnswered(decision: 'confirm' | 'decline', action: string): void }) {
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState('');
  if (!trip.requests.length && !problem) return null;
  const send = async (request: TripView['requests'][number], decision: 'confirm' | 'decline') => {
    setProblem('');
    setBusy(request.id);
    try {
      await answer(trip.id, request.id, decision);
      onAnswered(decision, request.action);
    } catch (e) {
      setProblem((e as Error).message);
      onAnswered('decline', '');
    } finally {
      setBusy('');
    }
  };
  return (
    <section className="hp-card" aria-label="Waiting for you">
      <div className="row"><strong className="grow">The assistant is asking</strong>{trip.requests.length > 0 && <Badge kind="info">{trip.requests.length} waiting</Badge>}</div>
      {problem && <Message kind="danger">{problem}</Message>}
      <ul className="plain stack">
        {trip.requests.map((request) => (
          <li key={request.id} className="stack stack--tight" aria-label={request.says}>
            <span>{request.says}</span>
            {request.reason && <span className="hp-caption">Why: {request.reason}</span>}
            {request.stale && <span className="hp-caption">This has changed since it was asked. Ask again, or do it yourself.</span>}
            <span className="row">
              {!request.stale && <button type="button" className="hp-button hp-button--compact" disabled={busy !== ''} onClick={() => void send(request, 'confirm')}>Confirm</button>}
              <button type="button" className="hp-button hp-button--compact hp-button--quiet" disabled={busy !== ''} onClick={() => void send(request, 'decline')}>{request.stale ? 'Dismiss' : 'Decline'}</button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
