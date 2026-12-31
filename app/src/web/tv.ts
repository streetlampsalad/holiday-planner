// The TV page (specs/0009, SHOW-12 and SHOW-13). It has no controls: it shows what the remote says.
// It runs on Chromium 68, so it uses no framework and no newer methods.
// Fixed weights of Inter. The design system's variable font runs its letters together in Chromium 68.
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-ext-400.css';
import '@fontsource/inter/latin-ext-500.css';
import '@fontsource/inter/latin-ext-600.css';
import '../../../design-system/tokens.css';
import '../../../design-system/components.css';
import '../../../design-system/icons.css';
import '../../../design-system/story.css';
import './tv.css';
import { createPlayer } from './tv-video.ts';
import type { Outline } from '../present/map.ts';
import { createPresentation, type Presentation } from '../present/render.ts';
import type { ShowState } from '../server/show.ts';
import type { Story } from '../server/story.ts';

const root = document.getElementById('root')!;
root.className = 'tv';
let presentation: Presentation | null = null;
let shown = '';
let revision = -1;
let finished = 0;
let outline: Outline | null = null;
const player = createPlayer(root);

function get<T>(path: string): Promise<T> {
  return fetch(path).then((res) => {
    if (!res.ok) throw new Error(`${path} answered ${res.status}`);
    return res.json() as Promise<T>;
  });
}

function say(words: string) {
  if (presentation) presentation.destroy();
  presentation = null;
  shown = '';
  player.stop();
  root.textContent = '';
  const line = document.createElement('p');
  line.className = 'tv__message';
  line.textContent = words;
  root.appendChild(line);
}

// Nothing still stays on the screen for long: without a press it goes black (SHOW-20).
let resting: number | undefined;
function wake(after: number) {
  window.clearTimeout(resting);
  root.classList.remove('tv--resting');
  resting = window.setTimeout(() => root.classList.add('tv--resting'), after);
}

async function follow(state: ShowState) {
  const show = state.show;
  if (!show) return say('Press "Show on the TV" on your phone.');
  const query = show.others.map((id) => `with=${encodeURIComponent(id)}`).concat(show.costs ? [] : ['costs=off']).join('&');
  const path = `/api/versions/${encodeURIComponent(show.version)}/story?${query}`;
  if (path !== shown || state.rev !== revision) {
    const story = await get<Story>(path);
    if (!outline) outline = await get<Outline>('/data/outline.geojson');
    if (presentation && path === shown) {
      presentation.update(story);
    } else {
      if (presentation) presentation.destroy();
      player.stop();
      root.textContent = '';
      const trip = show.version.split('.')[0];
      presentation = createPresentation(root, story, {
        outline,
        reducedMotion: false,
        photoUrl: (place, activity, width) => `/api/photos/${encodeURIComponent(trip)}/${encodeURIComponent(place)}?w=${width}${activity ? `&activity=${encodeURIComponent(activity)}` : ''}`,
      });
    }
    shown = path;
    revision = state.rev;
  }
  const at = presentation!.position();
  if (at.screen !== show.screen || (at.steps > 0 && at.step !== show.step)) presentation!.goTo(show.screen, show.step);
  else if ((show.finish ?? 0) > finished) {
    presentation!.finish();
    player.finish();
  }
  finished = show.finish ?? 0;
  const now = presentation!.position();
  player.follow(state, now.screen, now.steps > 0 ? now.step : 0);
}

say('Waiting for your phone…');
const events = new EventSource('/api/show/events');
// One at a time, so that a slow answer cannot overtake a newer one.
let queue: Promise<unknown> = Promise.resolve();
events.onmessage = (event) => {
  const state = JSON.parse(event.data as string) as ShowState;
  wake(state.rest);
  queue = queue.then(() => follow(state)).catch((error: unknown) => {
    console.error(String(error));
    say('This could not be shown. Press "Show on the TV" again.');
  });
};
events.onerror = () => {
  if (events.readyState === EventSource.CLOSED) say('The connection ended. Open the TV address from Holiday Planner again.');
};
