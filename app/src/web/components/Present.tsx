// Presenting a trip on this screen (specs/0009): choose what to show, then run it full screen.
import { useState } from 'react';
import type { TripView } from '../../server/views.ts';
import { FormDialog, type Values } from './Form.tsx';
import { OtherDevice } from './OtherDevice.tsx';
import { Presenting, type Choice } from './Presenting.tsx';
import { Remote } from './Remote.tsx';

const choiceOf = (v: Values): Choice => {
  const version = String(v.version);
  return { version, others: ((v.others as string[] | undefined) ?? []).filter((id) => id !== version), costs: v.costs === true };
};

export function PresentButton({ trip, onLeave }: { trip: TripView; onLeave(): void }) {
  const [asking, setAsking] = useState(false);
  const [showing, setShowing] = useState<Choice | null>(null);
  const [remote, setRemote] = useState<Choice | null>(null);
  const saved = trip.options.flatMap((o) => [...o.versions].reverse().map((v, i) => ({
    value: v.id,
    label: `Option ${o.label}, ${o.name}, version ${v.number}${i === 0 ? ' (current)' : ''}`,
    chosen: trip.chosen === o.label && i === 0,
  })));
  const first = saved.find((v) => v.chosen) ?? saved[0];
  const unsaved = trip.options.filter((o) => o.has_draft && o.versions.length).map((o) => o.label);
  return (
    <>
      <button type="button" className="hp-button" disabled={!saved.length} title={saved.length ? undefined : 'Save a version first'} onClick={() => setAsking(true)}>
        Present
      </button>
      {asking && first && (
        <FormDialog onClose={() => setAsking(false)} spec={{
          title: 'Present this trip', submit: 'Start presenting',
          message: unsaved.length ? `Unsaved changes in option ${unsaved.join(' and ')} are not shown. Save them first to include them.` : undefined,
          fields: [
            { key: 'version', label: 'Version to show', type: 'select', options: saved, value: first.value },
            ...(saved.length > 1 ? [{ key: 'others', label: 'Compare with, up to three', type: 'checks' as const, options: saved }] : []),
            { key: 'costs', label: 'Show costs', type: 'checkbox', value: true },
          ],
          extra: (v) => <OtherDevice choice={choiceOf(v)} onRemote={() => { setAsking(false); setRemote(choiceOf(v)); }} />,
          run: (v) => {
            const { version, others, costs } = choiceOf(v);
            if (others.length > 3) throw new Error('Compare with three other versions at most');
            // Asked for here, while the browser still counts this as the person's own click (SHOW-11).
            void document.documentElement.requestFullscreen?.().catch(() => {});
            setShowing({ version, others, costs });
          },
        }} />
      )}
      {remote && <Remote handoff choice={remote} feedback={trip.feedback} onLeave={() => { setRemote(null); onLeave(); }} />}
      {showing && <Presenting choice={showing} feedback={trip.feedback} onLeave={() => { setShowing(null); onLeave(); }} />}
    </>
  );
}
