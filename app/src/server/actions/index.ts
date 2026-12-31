// Every change to data is one of these actions (specs/0006). Screens and assistants use the same.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { clone, type Actor, type Trip } from '../../core/types.ts';
import { ActionError, fail } from '../errors.ts';
import { exported, firstProblem, name as nameSchema } from '../schemas.ts';
import { importTrip, nextId } from '../exchange.ts';
import type { Store } from '../store.ts';
import type { Ctx } from './context.ts';
import { checkRevision, controlActions, draftActions, draftOf, getOption, latest, revision } from './draft.ts';
import { describe, needsConfirmation, stale } from './held.ts';
import { newTrip, tripActions } from './trip.ts';

const tripId = nameSchema.describe('The trip');
const optionLabel = nameSchema.describe('The option, such as A');
const inTrip = (shape: z.ZodObject) => z.strictObject({ trip: tripId, ...shape.shape });
const inDraft = (shape: z.ZodObject) => z.strictObject({ trip: tripId, option: optionLabel, revision, ...shape.shape });

const createInput = z.strictObject({ name: nameSchema.optional(), data: z.unknown().describe('A trip export file, to import it').optional() });
const deleteInput = z.strictObject({ trip: tripId });

export const inputs: Record<string, z.ZodType> = {
  'trip.create': createInput,
  'trip.delete': deleteInput,
  ...Object.fromEntries(Object.entries(tripActions).map(([n, a]) => [n, inTrip(a.input)])),
  ...Object.fromEntries(Object.entries(draftActions).map(([n, a]) => [n, inDraft(a.input)])),
  ...Object.fromEntries(Object.entries(controlActions).map(([n, a]) => [n, inDraft(a.input)])),
};

export const describeActions = () =>
  Object.entries(inputs).map(([name, schema]) => ({ name, draft: name in draftActions || name in controlActions, input: z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) }));

export interface Request {
  actor?: Actor;
  request_id?: string;
  /** The conversation the assistant is working from (AI-7). */
  conversation?: string;
}

export interface Result {
  trip: string;
  /** Set when nothing happened yet because the person has to confirm it (AI-3). */
  held?: string;
  summary?: string;
  [key: string]: unknown;
}

type Data = { trip: string; option: string; revision: number; [key: string]: unknown };
type Outcome = { summary?: string; revision?: number; [key: string]: unknown };

/** One action on a trip that has been read. Changes the trip, and the caller stores it. */
function apply(ctx: Ctx, trip: Trip, action: string, data: Data): Outcome {
  const own: Record<string, unknown> = { ...data };
  delete own.trip;
  if (Object.hasOwn(tripActions, action)) return { ...tripActions[action].run(ctx, trip, own as never) };
  const { option: label, revision: given, ...rest } = own as Data;
  const option = getOption(trip, label);
  checkRevision(option, given);
  if (Object.hasOwn(controlActions, action)) {
    const result = controlActions[action].run(ctx, trip, option, rest as never);
    option.revision += 1;
    return { ...result };
  }
  // Changing a saved version starts a draft (VER-1).
  const had = option.draft;
  option.draft ??= draftOf(trip, latest(option));
  const before = clone(option.draft.plan);
  const summary = draftActions[action].run(ctx, trip, option.draft.plan, rest as never);
  // Saving a form without changing anything is not a change, and starts no draft.
  if (JSON.stringify(before) === JSON.stringify(option.draft.plan)) {
    option.draft = had;
    return { summary: 'Nothing changed', revision: option.revision };
  }
  option.draft.changes.push({
    actor: ctx.actor, at: ctx.now.toISOString(), ...(ctx.request_id ? { request_id: ctx.request_id } : {}),
    ...(ctx.conversation ? { conversation: ctx.conversation } : {}), summary, before,
  });
  if (option.draft.changes.length > 200) option.draft.changes.shift();
  option.revision += 1;
  return { summary, revision: option.revision };
}

/** Runs an action and remembers it against the conversation it came from. */
function perform(ctx: Ctx, store: Store, trip: Trip, action: string, data: Data): Result {
  if (action === 'trip.delete') {
    store.delete(trip.id);
    return { trip: trip.id };
  }
  const words = Object.hasOwn(tripActions, action) ? describe(trip, action, data) : undefined;
  const before = JSON.stringify(trip);
  const result = apply(ctx, trip, action, data);
  if (ctx.conversation && action !== 'conversation.remove' && JSON.stringify(trip) !== before) {
    const source = trip.conversations.find((c) => c.id === ctx.conversation);
    if (source) (source.changes ??= []).push({ at: ctx.now.toISOString(), summary: words ?? result.summary ?? describe(trip, action, data) });
  }
  store.put(trip);
  return { ...result, trip: trip.id };
}

/** Keeps what an assistant asked for until the person answers, after checking it could be done. */
function hold(ctx: Ctx, store: Store, trip: Trip, action: string, data: Data): Result {
  if (action !== 'trip.delete') {
    const trial = clone(trip);
    apply(ctx, trial, action, data);
    if (JSON.stringify(trial) === JSON.stringify(trip)) return { trip: trip.id, summary: 'Nothing changed' };
  }
  const input: Record<string, unknown> = { ...data };
  const says = describe(trip, action, input);
  const same = (trip.requests ?? []).filter((r) => r.action !== action || JSON.stringify(r.input) !== JSON.stringify(input));
  const id = nextId('r', same);
  trip.requests = [...same, { id, at: ctx.now.toISOString(), action, input, says, ...(ctx.request_id ? { request_id: ctx.request_id } : {}), ...(ctx.conversation ? { conversation: ctx.conversation } : {}) }];
  store.put(trip);
  return { trip: trip.id, held: id, summary: `Not done yet. Waiting for the person to confirm in the app: ${says}` };
}

export function runAction(store: Store, action: string, input: unknown, request: Request = {}): Result {
  const schema = Object.hasOwn(inputs, action) ? inputs[action] : undefined;
  if (!schema) throw new ActionError(`There is no action called ${action}`, 404);
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new ActionError(firstProblem(parsed.error));
  const data = parsed.data as Data;
  const ctx: Ctx = { actor: request.actor ?? 'user', request_id: request.request_id, conversation: request.conversation, now: new Date() };

  return store.transaction(() => {
    if (action === 'trip.create') {
      const create = data as unknown as z.infer<typeof createInput>;
      const id = randomUUID().slice(0, 8);
      if (create.data === undefined && !create.name) fail('A new trip needs a name');
      const trip = create.data === undefined ? newTrip(id, create.name!) : importTrip(id, create.data, ctx.actor, create.name);
      store.put(trip);
      return { trip: id };
    }
    const trip: Trip = store.get(data.trip) ?? fail('There is no such trip');
    if (ctx.conversation && !trip.conversations.some((c) => c.id === ctx.conversation)) fail('There is no such conversation in this trip');
    if (ctx.actor === 'assistant' && needsConfirmation(trip, action, data)) return hold(ctx, store, trip, action, data);
    return perform(ctx, store, trip, action, data);
  });
}

/** The person's answer to a request. Only the screens call this: an assistant has no way to. */
export function answerRequest(store: Store, tripId: string, id: string, decision: 'confirm' | 'decline'): Result {
  return store.transaction(() => {
    const trip: Trip = store.get(tripId) ?? fail('There is no such trip');
    const held = trip.requests?.find((r) => r.id === id);
    if (!held) throw new ActionError('That has already been answered', 404);
    if (decision === 'confirm' && stale(trip, held)) throw new ActionError('Something has changed since this was asked, so it can no longer be confirmed', 409);
    trip.requests = trip.requests!.filter((r) => r !== held);
    if (decision === 'decline') {
      store.put(trip);
      return { trip: trip.id };
    }
    // It stays the assistant's change, so its figures are still unconfirmed (DATA-10).
    const ctx: Ctx = { actor: 'assistant', request_id: held.request_id, conversation: held.conversation, now: new Date() };
    return perform(ctx, store, trip, held.action, held.input as Data);
  });
}

export { exported };
