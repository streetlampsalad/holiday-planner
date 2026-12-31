// Presenting a trip on this screen (specs/0009): choose what to show, then run it full screen.
import { useEffect, useRef, useState } from 'react';
import '../../../../design-system/story.css';
import type { Feedback } from '../../core/types.ts';
import type { Outline } from '../../present/map.ts';
import { createPresentation, type Position, type Presentation } from '../../present/render.ts';
import type { Story } from '../../server/story.ts';
import type { TripView } from '../../server/views.ts';
import { get } from '../api.ts';
import { ReactPanel, type Subject } from './ReactPanel.tsx';
import { FormDialog } from './Form.tsx';
import { IconButton } from './ui.tsx';

interface Choice {
  version: string;
  others: string[];
  costs: boolean;
}

export function PresentButton({ trip, onLeave }: { trip: TripView; onLeave(): void }) {
  const [asking, setAsking] = useState(false);
  const [showing, setShowing] = useState<Choice | null>(null);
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
          run: (v) => {
            const version = String(v.version);
            const others = ((v.others as string[] | undefined) ?? []).filter((id) => id !== version);
            if (others.length > 3) throw new Error('Compare with three other versions at most');
            // Asked for here, while the browser still counts this as the person's own click (SHOW-11).
            void document.documentElement.requestFullscreen?.().catch(() => {});
            setShowing({ version, others, costs: v.costs === true });
          },
        }} />
      )}
      {showing && <Presenting trip={trip} choice={showing} onLeave={() => { setShowing(null); onLeave(); }} />}
    </>
  );
}

function Presenting({ trip, choice, onLeave }: { trip: TripView; choice: Choice; onLeave(): void }) {
  const stage = useRef<HTMLDivElement>(null);
  const presentation = useRef<Presentation | null>(null);
  const [position, setPosition] = useState<Position | null>(null);
  const [error, setError] = useState('');
  const [story, setStory] = useState<Story | null>(null);
  const [reacting, setReacting] = useState(false);
  const [traveller, setTraveller] = useState('');
  const [history, setHistory] = useState(trip.feedback);
  const panel = useRef(false);
  panel.current = reacting;
  const source = useRef('');
  const leave = useRef(onLeave);
  leave.current = onLeave;

  useEffect(() => {
    let gone = false;
    const query = [...choice.others.map((id) => `with=${encodeURIComponent(id)}`), ...(choice.costs ? [] : ['costs=off'])].join('&');
    const tripId = choice.version.split('.')[0];
    source.current = `/api/versions/${encodeURIComponent(choice.version)}/story?${query}`;
    Promise.all([get<Story>(source.current), get<Outline>('/data/outline.geojson')])
      .then(([story, outline]) => {
        if (gone) return;
        setStory(story);
        presentation.current = createPresentation(stage.current!, story, {
          outline,
          reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
          photoUrl: (place) => `/api/photos/${encodeURIComponent(tripId)}/${encodeURIComponent(place)}`,
          onChange: setPosition,
        });
      })
      .catch((e: Error) => setError(e.message));
    return () => {
      gone = true;
      presentation.current?.destroy();
      presentation.current = null;
    };
  }, [choice]);

  useEffect(() => {
    let wasFull = Boolean(document.fullscreenElement);
    // The Escape key leaves full screen without telling the page about the key, so this leaves too.
    const full = () => {
      if (document.fullscreenElement) wasFull = true;
      else if (wasFull) leave.current();
    };
    const key = (e: KeyboardEvent) => {
      // While someone is writing what they think, keys belong to them.
      if (panel.current && e.key === 'Escape') {
        e.preventDefault();
        setReacting(false);
        return;
      }
      if ((e.target as Element).closest?.('input, textarea, select')) return;
      const onButton = (e.target as Element).closest?.('button') && (e.key === ' ' || e.key === 'Enter');
      if (onButton) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') presentation.current?.next();
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') presentation.current?.back();
      else if (e.key === 'Escape') leave.current();
      else return;
      e.preventDefault();
    };
    let from: number | null = null;
    const down = (e: PointerEvent) => { from = (e.target as Element).closest?.('button, .present__react') ? null : e.clientX; };
    const up = (e: PointerEvent) => {
      if (from === null) return;
      if (e.clientX - from < -50) presentation.current?.next();
      else if (e.clientX - from > 50) presentation.current?.back();
      from = null;
    };
    document.addEventListener('fullscreenchange', full);
    document.addEventListener('keydown', key);
    document.addEventListener('pointerdown', down);
    document.addEventListener('pointerup', up);
    return () => {
      document.removeEventListener('fullscreenchange', full);
      document.removeEventListener('keydown', key);
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('pointerup', up);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    };
  }, []);

  // What the screen being shown is about, if it is something to react to (SHOW-8).
  const subjects: Subject[] = [];
  if (story && position?.kind === 'stop') {
    subjects.push({ on: { kind: 'place', id: position.place }, name: trip.places.find((p) => p.id === position.place)?.name ?? 'This stop' });
  } else if (position?.kind === 'comparison') {
    for (const label of new Set([choice.version, ...choice.others].map((id) => id.split('.')[1]))) {
      subjects.push({ on: { kind: 'option', id: label }, name: trip.options.find((o) => o.label === label)?.name ?? label });
    }
  } else if (position?.kind === 'wrap_up') {
    subjects.push({ on: { kind: 'trip' }, name: 'the whole trip' });
  }
  const screenNumber = position?.screen;
  useEffect(() => setReacting(false), [screenNumber]);
  const saved = (item: Feedback) => {
    setHistory((all) => [...all, item]);
    void get<Story>(source.current).then((next) => presentation.current?.update(next)).catch((e: Error) => setError(e.message));
  };

  return (
    <div className="present" role="dialog" aria-modal="true" aria-label="Presentation">
      <div className="present__stage" ref={stage}>{error && <p className="present__error">{error}</p>}</div>
      <div className="present__controls">
        <IconButton icon="x" label="Leave the presentation" onClick={onLeave} />
        {position && position.steps > 0 && <button type="button" className="hp-button hp-button--compact" onClick={() => presentation.current?.play()}>Play the route</button>}
        <span className="grow" />
        {story && subjects.length > 0 && (
          <button type="button" className="hp-button" aria-expanded={reacting} onClick={() => setReacting(!reacting)}>
            {position?.kind === 'wrap_up' ? 'Add an idea' : 'React'}
          </button>
        )}
        <button type="button" className="hp-button" disabled={!position || position.screen === 0} onClick={() => presentation.current?.back()}>Back</button>
        <button type="button" className="hp-button hp-button--primary" autoFocus disabled={!position || position.screen === position.screens - 1} onClick={() => presentation.current?.next()}>Next</button>
      </div>
      {reacting && story && subjects.length > 0 && (
        <ReactPanel key={screenNumber} trip={trip.id} version={choice.version} travellers={story.travellers} subjects={subjects}
          traveller={traveller || story.travellers[0]} onTraveller={setTraveller} history={history} onSaved={saved} />
      )}
    </div>
  );
}
