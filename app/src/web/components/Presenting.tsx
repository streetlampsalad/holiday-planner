// A presentation running over the whole window (specs/0009). The app and the presenting port's page
// both use it, so it knows a trip only through its story.
import { useEffect, useRef, useState } from 'react';
import '../../../../design-system/story.css';
import type { Feedback } from '../../core/types.ts';
import type { Outline } from '../../present/map.ts';
import { createPresentation, type Position, type Presentation } from '../../present/render.ts';
import type { Story } from '../../server/story.ts';
import { get } from '../api.ts';
import { ReactPanel, type Subject } from './ReactPanel.tsx';
import { IconButton } from './ui.tsx';

export interface Choice {
  version: string;
  others: string[];
  costs: boolean;
}
/** What to ask the server for the story of a choice. */
export const storyQuery = (choice: Choice) =>
  [...choice.others.map((id) => `with=${encodeURIComponent(id)}`), ...(choice.costs ? [] : ['costs=off'])].join('&');

export function Presenting({ choice, feedback, onLeave }: { choice: Choice; feedback: Feedback[]; onLeave(): void }) {
  const stage = useRef<HTMLDivElement>(null);
  const presentation = useRef<Presentation | null>(null);
  const [position, setPosition] = useState<Position | null>(null);
  const [error, setError] = useState('');
  const [story, setStory] = useState<Story | null>(null);
  const [reacting, setReacting] = useState(false);
  const [traveller, setTraveller] = useState('');
  const [history, setHistory] = useState(feedback);
  const tripId = choice.version.split('.')[0];
  const panel = useRef(false);
  panel.current = reacting;
  const source = useRef('');
  const leave = useRef(onLeave);
  leave.current = onLeave;

  useEffect(() => {
    let gone = false;
    source.current = `/api/versions/${encodeURIComponent(choice.version)}/story?${storyQuery(choice)}`;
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
  }, [choice, tripId]);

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
    subjects.push({ on: { kind: 'place', id: position.place }, name: position.title ?? 'This stop' });
  } else if (story && position?.kind === 'comparison') {
    const compared = story.screens.find((s) => s.screen === 'comparison');
    [choice.version, ...choice.others].forEach((id, i) => {
      const label = id.split('.')[1];
      if (!subjects.some((s) => s.on.id === label)) subjects.push({ on: { kind: 'option', id: label }, name: compared?.columns[i]?.name ?? label });
    });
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
        <ReactPanel key={screenNumber} trip={tripId} version={choice.version} travellers={story.travellers} subjects={subjects}
          traveller={traveller || story.travellers[0]} onTraveller={setTraveller} history={history} onSaved={saved} />
      )}
    </div>
  );
}
