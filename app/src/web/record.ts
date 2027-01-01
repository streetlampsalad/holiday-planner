// The page the 4K videos are made from (specs/0009, SHOW-20). It draws a presentation as the TV page
// does, and lets the recorder stop each movement at any instant.
import '../../../design-system/fonts.css';
import '../../../design-system/tokens.css';
import '../../../design-system/components.css';
import '../../../design-system/icons.css';
import '../../../design-system/story.css';
import '../../../design-system/looks.css';
import './tv.css';
import type { Outline } from '../present/map.ts';
import { createPresentation, type Presentation } from '../present/render.ts';
import type { Story } from '../server/story.ts';

export interface Clip {
  url: string;
  /** With no photo, the clip's last picture stays. */
  photo: boolean;
  box: { x: number; y: number; width: number; height: number };
}

export interface Recording {
  /** Starts the movement that ends at this step, holds it at its start, and says how long it lasts. */
  move(screen: number, step: number): Promise<number>;
  seek(ms: number): void;
  /** Ends the movement: the page as it stays. */
  settle(): void;
  /** The clip of the screen that is up, and where its photo is, in pictures' pixels (specs/0016). */
  clip(screen: number): Clip | null;
  /** Leaves only the highlight's card to be seen, to be laid over the clip. */
  cardOnly(on: boolean): void;
}
declare global {
  interface Window { hpRecording?: Recording }
}

const root = document.getElementById('root')!;
root.className = 'tv';

const get = async <T>(path: string): Promise<T> => {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path} answered ${res.status}`);
  return res.json() as Promise<T>;
};

const movements = () => document.getAnimations();
const pictures = () => Promise.all(Array.from(document.images, (image) => image.decode().catch(() => {})));

function recording(presentation: Presentation, story: Story): Recording {
  return {
    async move(screen, step) {
      // From the step before, or for a title from another screen, so that the movement is the one seen.
      if (step) presentation.goTo(screen, step - 1);
      else presentation.goTo(screen ? screen - 1 : 1, 0);
      presentation.finish();
      await document.fonts.ready;
      await pictures();
      presentation.goTo(screen, step);
      const all = movements();
      all.forEach((movement) => {
        movement.pause();
        movement.currentTime = 0;
      });
      await pictures();
      return Math.max(0, ...all.map((movement) => Number(movement.effect?.getComputedTiming().endTime ?? 0)));
    },
    seek(ms) {
      movements().forEach((movement) => {
        movement.currentTime = ms;
      });
    },
    settle: () => presentation.finish(),
    clip(screen) {
      const told = story.screens[screen];
      const box = document.querySelector('.hp-highlight');
      if (!box || told.screen !== 'highlight' || !told.clip) return null;
      const { left, top, width, height } = box.getBoundingClientRect();
      const ratio = window.devicePixelRatio;
      // Even sizes, which the video needs.
      const even = (n: number) => 2 * Math.round((n * ratio) / 2);
      return { url: `/api/clips/${told.clip}.mp4`, photo: Boolean(told.photo), box: { x: even(left), y: even(top), width: even(width), height: even(height) } };
    },
    cardOnly(on) {
      document.documentElement.classList.toggle('is-card-only', on);
    },
  };
}

async function start() {
  const [version, query = ''] = location.hash.slice(1).split('?');
  const trip = version.split('.')[0];
  const [story, outline] = await Promise.all([
    get<Story>(`/api/versions/${encodeURIComponent(version)}/story?${query}`),
    get<Outline>('/data/outline.geojson'),
  ]);
  window.hpRecording = recording(createPresentation(root, story, {
    outline,
    reducedMotion: false,
    held: true,
    // The page is drawn at two pixels for one, so this asks for the copy a 4K picture needs (SHOW-15).
    photoUrl: (place, activity, width) => `/api/photos/${encodeURIComponent(trip)}/${encodeURIComponent(place)}?w=${width}${activity ? `&activity=${encodeURIComponent(activity)}` : ''}`,
  }), story);
}

void start();
