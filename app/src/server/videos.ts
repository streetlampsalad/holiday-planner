// The 4K videos of a presentation (specs/0009, SHOW-20): one for each step of each screen, made by
// the recorder ahead of the press that needs it, and kept by what it shows.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { activityPhoto } from '../core/photos.ts';
import { stepsOf } from '../present/steps.ts';
import type { Job, Video } from '../recorder/record.ts';
import type { Show } from './show.ts';
import { pricedTrip } from './serve.ts';
import { story, type Story } from './story.ts';
import type { Store } from './store.ts';

export type Choice = Pick<Show, 'version' | 'others' | 'costs'>;
export type MakeVideo = (job: Job) => Promise<Video>;

/** A video that nobody has wanted for this long is thrown away. */
const KEPT_MS = 30 * 24 * 3600_000;
/** After the recorder has failed, it is left alone this long. */
const REST_AFTER_FAILURE_MS = 30_000;
/** A step's video, or with `.hd` its 1920 by 1080 copy. */
const NAME = /^[0-9a-f]{32}(\.hd)?$/;

export interface Settings {
  dir: string;
  record: MakeVideo;
  /** The recording page for a choice. */
  pageFor(choice: Choice): string;
  /** Changes with the app, so that an update makes its videos again. */
  build: string;
  /** A video became ready. */
  ready(): void;
}

interface Step {
  key: string;
  screen: number;
  step: number;
  /** The whole route being drawn, up to this step (SHOW-3). */
  through?: boolean;
}

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);

export function createVideos(store: Store, { dir, record, pageFor, build, ready }: Settings) {
  mkdirSync(dir, { recursive: true });
  for (const name of readdirSync(dir)) {
    const file = join(dir, name);
    if (name.endsWith('.part') || Date.now() - statSync(file).mtimeMs > KEPT_MS) rmSync(file, { force: true });
  }
  const fileOf = (key: string) => join(dir, `${key}.mp4`);
  /** Steps the TV said it could not play. */
  const unplayable = new Set<string>();
  let waiting: (Step & { url: string; stamp: string })[] = [];
  let working = false;
  let stopped = false;
  let failedAt = 0;

  /** What a screen draws, so that only a change to it makes its videos again. */
  function steps(choice: Choice): Step[] {
    const trip = pricedTrip(store, choice.version.split('.')[0]);
    const told: Story = story(trip, choice.version, choice);
    const places = new Map(trip.places.map((p) => [p.id, p]));
    return told.screens.flatMap((screen, index) => {
      const here = screen.screen === 'stop' ? told.stops[screen.number - 1] : undefined;
      const imageOf = (at: string, name: string) => activityPhoto(trip, at, name)?.photo?.image;
      const images = here && screen.screen === 'stop'
        ? [places.get(here.place)?.photo?.image, ...(screen.activities ?? []).map((a) => imageOf(here.place, a.name))]
        : screen.screen === 'highlight' ? [imageOf(screen.at, screen.title)]
          : screen.screen === 'highlights' ? screen.items.map((item) => imageOf(item.at, item.title))
            // The cover shows photos of the trip (specs/0017, LOOK-1).
            : screen.screen === 'cover' ? told.stops.map((stop) => places.get(stop.place)?.photo?.image)
              .concat(told.screens.map((s) => (s.screen === 'highlight' ? imageOf(s.at, s.title) : undefined))).filter(Boolean).slice(0, 3)
              : [];
      const map = screen.screen === 'stop' || screen.screen === 'route' ? told.map : undefined;
      const shows = [build, told.theme.look, told.theme.colours, screen, index, told.screens.length, told.currency, told.travellers, map, here, images, told.stops.length];
      const count = stepsOf(told, screen);
      const each: Step[] = Array.from({ length: count + 1 }, (_, step) => ({ key: hash([...shows, step]), screen: index, step }));
      // The whole route comes second, so that it is ready early.
      if (screen.screen === 'route' && count) each.splice(1, 0, { key: hash([...shows, 'through']), screen: index, step: count, through: true });
      return each;
    });
  }

  async function work() {
    if (working) return;
    working = true;
    while (waiting.length && !stopped) {
      const next = waiting.shift()!;
      if (existsSync(fileOf(next.key))) continue;
      try {
        const { video, hd } = await record({ url: next.url, stamp: next.stamp, screen: next.screen, step: next.step, ...(next.through ? { through: true } : {}) });
        if (stopped) break;
        const keep = (name: string, bytes: Buffer) => {
          writeFileSync(`${fileOf(name)}.part`, bytes);
          renameSync(`${fileOf(name)}.part`, fileOf(name));
        };
        // The 4K one last: a step counts as made once both are there.
        if (hd) keep(`${next.key}.hd`, hd);
        keep(next.key, video);
        ready();
      } catch (error) {
        // The same would happen to the rest. They are asked for again with the next presentation.
        console.error(`4K videos are not being made: ${(error as Error).message}`);
        waiting = [];
        failedAt = Date.now();
      }
    }
    working = false;
  }

  return {
    /** Makes what is missing of a presentation, from the screen that is up onwards. */
    want(choice: Choice, screen = 0) {
      if (Date.now() - failedAt < REST_AFTER_FAILURE_MS) return;
      const all = steps(choice);
      const url = pageFor(choice);
      const stamp = hash(all.map((s) => s.key));
      const now = new Date();
      for (const name of all.flatMap(({ key }) => [key, `${key}.hd`])) if (existsSync(fileOf(name))) utimesSync(fileOf(name), now, now);
      const missing = all.filter((s) => !existsSync(fileOf(s.key))).map((s) => ({ ...s, url, stamp }));
      const first = [...missing.filter((s) => s.screen >= screen), ...missing.filter((s) => s.screen < screen)];
      waiting = [...first, ...waiting.filter((w) => !missing.some((m) => m.key === w.key))];
      void work();
    },
    /** The videos for the step that is up and the one a press of next would bring, where made, and
     * how many of the presentation's are made. */
    keysFor(show: Show): { video?: string; next?: string; ready: { made: number; of: number } } {
      const all = steps(show);
      const single = all.filter((s) => !s.through);
      const at = single.findIndex((s) => s.screen === show.screen && s.step === show.step);
      const whole = all.find((s) => s.through && s.screen === show.screen);
      const made = (found: Step | undefined) => (found && !unplayable.has(found.key) && existsSync(fileOf(found.key)) ? found.key : undefined);
      const ready = { made: all.filter(made).length, of: all.length };
      if (at < 0) return { ready };
      // On arriving at the route, playing it is the likely press, so that video is fetched ahead.
      const next = (show.step === 0 && !show.play && made(whole)) || made(single[at + 1]);
      return { video: made(show.play ? whole : single[at]), next, ready };
    },
    read: (key: string) => (NAME.test(key) && existsSync(fileOf(key)) ? readFileSync(fileOf(key)) : undefined),
    cannotPlay(name: string) {
      unplayable.add(name.replace(/\.hd$/, ''));
    },
    stop() {
      stopped = true;
      waiting = [];
    },
    steps,
  };
}
export type Videos = ReturnType<typeof createVideos>;
