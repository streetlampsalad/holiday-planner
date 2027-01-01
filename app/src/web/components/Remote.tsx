// The phone, or this computer, as the remote for the TV (specs/0009, SHOW-12 and SHOW-13). The TV
// shows the presentation; this page says which screen is up.
import { useEffect, useRef, useState } from 'react';
import type { Feedback } from '../../core/types.ts';
import { legsOf, moved, MOVING_MS, screenTitle, type At } from '../../present/steps.ts';
import type { ShowState } from '../../server/show.ts';
import type { Story } from '../../server/story.ts';
import { get } from '../api.ts';
import { phoneLink, QrCode, type Sharing } from './OtherDevice.tsx';
import { storyQuery, type Choice } from './Presenting.tsx';
import { ReactPanel } from './ReactPanel.tsx';
import { subjectsOf } from './subjects.ts';

/** Whether the TV is showing this choice. */
export const isShowing = (state: ShowState, choice: Choice) =>
  state.show !== null && state.show.version === choice.version && state.show.costs === choice.costs && state.show.others.join() === choice.others.join();

async function tell(show: object | null) {
  const res = await fetch('/api/show', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ show }) });
  if (!res.ok) throw new Error(((await res.json()) as { error: string }).error);
  return (await res.json()) as ShowState;
}

export function Remote({ choice, feedback, onLeave, handoff }: { choice: Choice; feedback: Feedback[]; onLeave(): void; handoff?: boolean }) {
  /** The link a phone scans to take over, on the computer only (SHOW-23). */
  const [link, setLink] = useState('');
  useEffect(() => {
    // Without it the computer is still the remote, so a failure here is not worth a message.
    if (handoff) get<Sharing>('/api/present').then((sharing) => setLink(phoneLink(sharing, choice) ?? ''), () => {});
  }, [handoff, choice]);
  const [story, setStory] = useState<Story | null>(null);
  const [at, setAt] = useState<At | null>(null);
  const [error, setError] = useState('');
  /** The TV is drawing the page, for want of a 4K video of this step (SHOW-20). */
  const [live, setLive] = useState(false);
  const [ready, setReady] = useState<ShowState['ready']>();
  const [traveller, setTraveller] = useState('');
  const [history, setHistory] = useState(feedback);
  /** The play of the route that is on, sent along until the presentation moves (SHOW-3). */
  const playing = useRef<{ from: number; count: number }>(undefined);
  const here = useRef<At | null>(null);
  here.current = at;
  /** When next last moved the TV on, and how many movements have been ended early. */
  const movedAt = useRef(0);
  const finishes = useRef(0);
  /** When the TV was last told anything, and how long it waits before going black (SHOW-20). */
  const toldAt = useRef(Date.now());
  const rest = useRef(Infinity);

  const show = (to: At, finish?: number, play?: { from: number; count: number }) => {
    here.current = to;
    playing.current = play;
    toldAt.current = Date.now();
    setAt(to);
    tell({ ...choice, ...to, ...(finish ? { finish } : {}), ...(play ? { play } : {}) }).then((state) => {
      setError('');
      setLive(Boolean(state.live));
      setReady(state.ready);
    }, (e: Error) => setError(e.message));
  };

  useEffect(() => {
    let gone = false;
    let events: EventSource | undefined;
    Promise.all([get<Story>(`/api/versions/${encodeURIComponent(choice.version)}/story?${storyQuery(choice)}`), get<ShowState>('/api/show')])
      .then(([loaded, state]) => {
        if (gone) return;
        setStory(loaded);
        rest.current = state.rest;
        // A reloaded remote picks up where the TV is.
        show(isShowing(state, choice) ? { screen: state.show!.screen, step: state.show!.step } : { screen: 0, step: 0 });
        // Another remote may move the TV too.
        events = new EventSource('/api/show/events');
        events.onmessage = (event) => {
          const next = JSON.parse(event.data as string) as ShowState;
          if (!isShowing(next, choice)) return;
          setAt({ screen: next.show!.screen, step: next.show!.step });
          setLive(Boolean(next.live));
          setReady(next.ready);
        };
      })
      .catch((e: Error) => setError(e.message));
    return () => {
      gone = true;
      events?.close();
    };
  }, [choice]);

  const press = (by: 1 | -1) => {
    // The first press after the TV has gone black brings back what was there, and goes no further.
    if (here.current && Date.now() - toldAt.current >= rest.current) return show(here.current, undefined, playing.current);
    // A press while the TV is still moving ends the movement and goes no further (SHOW-19).
    const screen = here.current && story?.screens[here.current.screen];
    const moving = screen && screen.screen === 'highlight' && screen.clip_seconds ? screen.clip_seconds * 1000 : MOVING_MS;
    if (by === 1 && here.current && Date.now() - movedAt.current < moving) {
      movedAt.current = 0;
      finishes.current += 1;
      return show(here.current, finishes.current, playing.current);
    }
    const to = story && here.current && moved(story, here.current, by);
    if (!to) return;
    movedAt.current = by === 1 ? Date.now() : 0;
    show(to);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as Element).closest?.('input, textarea, select, button')) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') press(1);
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') press(-1);
      else return;
      e.preventDefault();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  });

  // One message: the TV draws the rest of the route on its own (SHOW-3).
  const play = () => {
    const legs = legsOf(story!);
    const from = at!.step >= legs ? 0 : at!.step;
    // A press before the last leg is drawn goes to the end of it (SHOW-19).
    movedAt.current = Date.now() + (legs - from - 1) * MOVING_MS;
    show({ screen: at!.screen, step: legs }, undefined, { from, count: Date.now() });
  };
  const stop = () => {
    void tell(null).then(onLeave, (e: Error) => setError(e.message));
  };

  const screen = story && at ? story.screens[at.screen] : null;
  const subjects = story && at ? subjectsOf(story, choice, at.screen) : [];
  return (
    <div className="present remote" role="dialog" aria-modal="true" aria-label="TV remote">
      <div className="row row--between">
        <p className="hp-caption">On the TV</p>
        <button type="button" className="hp-button hp-button--compact" onClick={stop}>Stop</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {link && (
        <details className="remote__phone" open>
          <summary>Use your phone as the remote</summary>
          <p>Scan this with your phone's camera, on the same Wi-Fi.</p>
          <QrCode link={link} label="QR code for your phone" />
          <p className="hp-caption"><a className="present__link" href={link} data-testid="phone-link">{link}</a></p>
        </details>
      )}
      {story && at && screen && (
        <>
          <h1 data-testid="remote-screen">{screenTitle(screen)}</h1>
          <p className="hp-muted">Screen {at.screen + 1} of {story.screens.length}</p>
          {live && <p className="hp-caption" role="status">The 4K video of this step is not ready, so the TV shows the page.{ready && ` ${ready.made} of ${ready.of} videos are ready.`}</p>}
          {screen.screen === 'route' && <div><button type="button" className="hp-button" onClick={play}>Play the route</button></div>}
          <div className="remote__buttons">
            <button type="button" className="hp-button" disabled={!moved(story, at, -1)} onClick={() => press(-1)}>Back</button>
            <button type="button" className="hp-button hp-button--primary" disabled={!moved(story, at, 1)} onClick={() => press(1)}>Next</button>
          </div>
          {subjects.length > 0 && (
            <ReactPanel inline key={at.screen} trip={choice.version.split('.')[0]} version={choice.version} travellers={story.travellers} subjects={subjects}
              traveller={traveller || story.travellers[0]} onTraveller={setTraveller} history={history} onSaved={(item) => setHistory((all) => [...all, item])} />
          )}
        </>
      )}
    </div>
  );
}
