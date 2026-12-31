// What is up on the TV (specs/0009, SHOW-12 and SHOW-13): the remote says, the TV follows. It is kept
// only while the app runs and changes no trip.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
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
  }).nullable(),
});
export type Show = NonNullable<z.infer<typeof showSchema>['show']>;
export interface ShowState {
  show: Show | null;
  /** Goes up when what the screens say has changed, such as when feedback is given. */
  rev: number;
}

export function createShows() {
  const state: ShowState = { show: null, rev: 0 };
  const watching = new Set<ServerResponse>();
  const tell = () => watching.forEach((res) => res.write(`data: ${JSON.stringify(state)}\n\n`));
  return {
    state,
    set(show: Show | null) {
      state.show = show;
      tell();
    },
    touch() {
      state.rev += 1;
      tell();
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
