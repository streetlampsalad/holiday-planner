// What is up on the TV (specs/0009, SHOW-12 and SHOW-13): the remote says, the TV follows. It is kept
// only while the app runs and changes no trip.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import type { Caster } from './caster.ts';
import { ActionError } from './errors.ts';
import { readBody, send } from './serve.ts';
import { story } from './story.ts';
import type { Store } from './store.ts';

const showSchema = z.strictObject({
  show: z.strictObject({
    version: z.string(),
    others: z.array(z.string()).max(3),
    costs: z.boolean(),
    screen: z.int().min(0),
    step: z.int().min(0),
    /** Goes up when next is pressed during a movement, which ends it (SHOW-19). */
    finish: z.int().min(0).optional(),
    /** The route is played from leg `from` to `step`; `count` tells one press from another (SHOW-3). */
    play: z.strictObject({ from: z.int().min(0), count: z.int().min(0) }).optional(),
  }).nullable(),
});
export type Show = NonNullable<z.infer<typeof showSchema>['show']>;
export interface ShowState {
  show: Show | null;
  /** Goes up when what the screens say has changed, such as when feedback is given. */
  rev: number;
  /** After this long without a press the TV page goes black (SHOW-20). */
  rest: number;
  /** The 4K video of the step that is up, once it is made (SHOW-20). Without it the TV draws the page. */
  video?: string;
  /** The video of the step after, to be fetched ahead. */
  next?: string;
  /** Videos are made, and the one for this step is not ready or will not play. */
  live?: boolean;
  /** With `live`: how many of the presentation's videos are ready. */
  ready?: { made: number; of: number };
}
export type Picture = Pick<ShowState, 'video' | 'next' | 'live' | 'ready'>;

/** A still picture left long can burn into an OLED screen. */
export const REST_MS = 300_000;

export function createShows(rest = REST_MS, cleared: () => void = () => {}, picture: (show: Show) => Picture = () => ({})) {
  const state: ShowState = { show: null, rev: 0, rest };
  const watching = new Set<ServerResponse>();
  const tell = () => watching.forEach((res) => res.write(`data: ${JSON.stringify(state)}\n\n`));
  const look = () => {
    const { video, next, live, ready } = state.show ? picture(state.show) : {};
    state.video = video;
    state.next = next;
    state.live = live;
    state.ready = ready;
  };
  return {
    state,
    set(show: Show | null) {
      state.show = show;
      look();
      tell();
      // Stop on the remote also ends a cast (SHOW-12).
      if (!show) cleared();
    },
    touch() {
      state.rev += 1;
      look();
      tell();
    },
    /** A video became ready, or turned out not to play. */
    refresh() {
      if (!state.show) return;
      const seen = () => `${state.video} ${state.next} ${state.live} ${state.ready?.made}`;
      const before = seen();
      look();
      if (seen() !== before) tell();
    },
    watch(req: IncomingMessage, res: ServerResponse) {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      res.write(`data: ${JSON.stringify(state)}\n\n`);
      watching.add(res);
      req.on('close', () => watching.delete(res));
    },
    /** Ends every stream, so that each has to come back and show its code again. */
    disconnect() {
      watching.forEach((res) => res.end());
      watching.clear();
    },
  };
}
export type Shows = ReturnType<typeof createShows>;

/** The remote saying which screen is up, or that it has stopped. */
export async function setShow(req: IncomingMessage, res: ServerResponse, store: Store, shows: Shows) {
  const body = showSchema.safeParse(await readBody(req));
  if (!body.success) throw new ActionError('Say which screen of which version to show');
  const { show } = body.data;
  if (show) {
    const trip = store.get(show.version.split('.')[0]);
    if (!trip) throw new ActionError('There is no such trip', 404);
    // Refuses a draft or a version that does not exist.
    story(trip, show.version, { others: show.others, costs: show.costs });
  }
  shows.set(show);
  send(res, 200, shows.state);
}

const castSchema = z.strictObject({ screen: z.string().min(1).max(100) });

/** "Cast to TV": the screens to choose from, and casting to the one picked (SHOW-12). */
export async function cast(req: IncomingMessage, res: ServerResponse, caster: Caster) {
  if (req.method === 'GET') return send(res, 200, await caster.list());
  const body = castSchema.safeParse(await readBody(req));
  if (!body.success) throw new ActionError('Say which screen to cast to');
  send(res, 200, await caster.start(body.data.screen));
}
