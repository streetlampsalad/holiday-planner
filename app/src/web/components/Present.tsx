// Presenting a trip on this screen (specs/0009): choose what to show, then run it full screen.
import { useRef, useState } from 'react';
import { COLOUR_SETS, DEFAULT_LOOK, LOOKS } from '../../core/themes.ts';
import type { Story } from '../../server/story.ts';
import type { TripView } from '../../server/views.ts';
import { act, useData } from '../api.ts';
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
  // The colour set that suits where the trip goes, to name it in the list (LOOK-4).
  const { data: story } = useData<Story>(asking && first ? `/api/versions/${encodeURIComponent(first.value)}/story` : null, trip.id);
  const suggested = COLOUR_SETS.find((c) => c.id === story?.theme.suggested)?.name;
  /** What is picked is kept with the trip (LOOK-3), and is there before anything is shown. */
  const keeping = useRef<Promise<unknown>>(Promise.resolve());
  const keep = (input: object) => {
    keeping.current = keeping.current.catch(() => {}).then(() => act('trip.update', { trip: trip.id, ...input }));
    // A failure is said by whoever waits for it, below.
    keeping.current.catch(() => {});
  };
  /** Waits for what was picked to be saved. A failed save is said once, and does not stop the next try. */
  const kept = () => keeping.current.catch((problem: unknown) => {
    keeping.current = Promise.resolve();
    throw problem;
  });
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
            { key: 'look', label: 'Look', type: 'select', options: LOOKS.map((l) => ({ value: l.id, label: l.name })), value: trip.look ?? DEFAULT_LOOK, onChange: (look) => keep({ look }) },
            {
              key: 'colours', label: 'Colours', type: 'select', value: trip.colours ?? '', onChange: (colours) => keep({ colours: colours || null }),
              options: [{ value: '', label: suggested ? `Suggested: ${suggested}` : 'Suggested for this trip' }, ...COLOUR_SETS.map((c) => ({ value: c.id, label: c.name }))],
            },
          ],
          extra: (v) => <OtherDevice choice={choiceOf(v)} onRemote={() => void kept().catch(() => {}).then(() => { setAsking(false); setRemote(choiceOf(v)); })} />,
          run: async (v) => {
            const { version, others, costs } = choiceOf(v);
            if (others.length > 3) throw new Error('Compare with three other versions at most');
            // Asked for here, while the browser still counts this as the person's own click (SHOW-11).
            void document.documentElement.requestFullscreen?.().catch(() => {});
            await kept();
            setShowing({ version, others, costs });
          },
        }} />
      )}
      {remote && <Remote handoff choice={remote} feedback={trip.feedback} onLeave={() => { setRemote(null); onLeave(); }} />}
      {showing && <Presenting choice={showing} feedback={trip.feedback} onLeave={() => { setShowing(null); onLeave(); }} />}
    </>
  );
}
