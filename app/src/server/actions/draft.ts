// Changes to the plan being worked on. Each is unsaved and can be undone (specs/0004 and 0006).
import { z } from 'zod';
import { dayInStay } from '../../core/activities.ts';
import { splitProblem } from '../../core/calc.ts';
import { brokenTickets, chain, relink } from '../../core/chain.ts';
import { clone, emptyLeg, emptyPlan, type Activity, type CostItem, type Draft, type Option, type Plan, type Stop, type Ticket, type Trip, type Version } from '../../core/types.ts';
import { ActionError, fail } from '../errors.ts';
import { nextId, sameTransport, transportValues } from '../exchange.ts';
import * as s from '../schemas.ts';
import { at, changeFigure, getOption, getPlace, isTyped, keepTyped, placeRef, resolvePlace, setDailySpend, setFigure, type Ctx } from './context.ts';

export interface DraftAction {
  input: z.ZodObject;
  /** Changes the plan and says what changed. */
  run(ctx: Ctx, trip: Trip, plan: Plan, input: never): string;
}
function action<T extends z.ZodRawShape>(shape: T, run: (ctx: Ctx, trip: Trip, plan: Plan, input: z.infer<z.ZodObject<T>>) => string): DraftAction {
  return { input: z.strictObject(shape), run: run as DraftAction['run'] };
}

const meta = { source: z.string().max(2000).optional(), checked_on: s.isoDate.optional() };
const nameOf = (trip: Trip, id: string) => trip.places.find((p) => p.id === id)?.name ?? 'Home';
const legName = (trip: Trip, plan: Plan, leg: number) => {
  const [from, to] = at(chain(trip.home, plan), leg, 'leg');
  return `${nameOf(trip, from)} to ${nameOf(trip, to)}`;
};

function checkSplit(trip: Trip, split: number[]) {
  const problem = splitProblem(split, trip.travellers.length);
  if (problem) fail(problem);
}
function setSplit(trip: Trip, target: { split_percent?: number[] }, split: number[] | null | undefined) {
  if (split === undefined) return;
  if (split === null) delete target.split_percent;
  else {
    checkSplit(trip, split);
    target.split_percent = split;
  }
}

function checkDay(day: number | null | undefined, nights: number) {
  if (day && !dayInStay(day, nights)) fail(`Day ${day} is outside this stay, which has days 1 to ${nights + 1}`);
}
const priceShape = {
  price: s.money.nullable().optional(),
  per_person: z.boolean().optional(),
  currency: s.currency.optional(),
  rate_to_trip_currency: s.rate.optional(),
  split_percent: s.split.nullable().optional(),
};
type PriceInput = z.infer<z.ZodObject<typeof priceShape>> & { source?: string; checked_on?: string };

/** An activity's optional price (LIST-9). A price of null takes it off, with all that goes with it. */
function setPrice(ctx: Ctx, trip: Trip, item: Activity, input: PriceInput) {
  const details = [input.per_person, input.currency, input.rate_to_trip_currency, input.split_percent].some((v) => v !== undefined && v !== null);
  // What the price comes to also depends on who it is for, its currency and the rate.
  const differs = (key: 'per_person' | 'currency' | 'rate_to_trip_currency') => input[key] !== undefined && input[key] !== item[key];
  const reworked = differs('per_person') || differs('currency') || differs('rate_to_trip_currency');
  const changes = (input.price !== undefined && (input.price ?? undefined) !== item.price) || reworked;
  keepTyped(ctx, item.provenance?.price, item.price, changes, `the price of ${item.name}`);
  // An assistant sending a typed price back unchanged leaves it typed.
  const stays = ctx.actor === 'assistant' && !changes && item.price !== undefined && isTyped(item.provenance?.price);
  if (input.price === null) {
    delete item.price;
    delete item.per_person;
    delete item.currency;
    delete item.rate_to_trip_currency;
    delete item.split_percent;
    setFigure(ctx, item, 'price', null);
    return;
  }
  if (input.price === undefined && item.price === undefined) {
    if (details) fail('Give the price first');
    return;
  }
  if (input.price !== undefined) item.price = input.price;
  item.per_person = input.per_person ?? item.per_person ?? true;
  item.currency = input.currency ?? item.currency ?? trip.currency;
  if (input.rate_to_trip_currency) item.rate_to_trip_currency = input.rate_to_trip_currency;
  if (item.currency === trip.currency) delete item.rate_to_trip_currency;
  else if (!item.rate_to_trip_currency) fail(`Give the exchange rate from ${item.currency} to ${trip.currency}`);
  setSplit(trip, item, input.split_percent);
  // An assistant changing what it comes to unconfirms it (AI-4).
  if (!stays && (input.price !== undefined || (ctx.actor === 'assistant' && reworked))) setFigure(ctx, item, 'price', item.price, input);
}
function setOptional(target: Activity, key: 'note' | 'link', value: string | undefined) {
  if (value === undefined) return;
  if (value === '') delete target[key];
  else target[key] = value;
}

/** Marks which legs a ticket covers, and remembers those pairs of places (PLAN-8). */
function cover(trip: Trip, plan: Plan, id: string, legs: number[]) {
  const pairs = chain(trip.home, plan);
  for (const n of legs) at(plan.legs, n, 'leg');
  plan.legs.forEach((leg, i) => {
    if (legs.includes(i + 1)) leg.ticket = id;
    else if (leg.ticket === id) delete leg.ticket;
  });
  plan.tickets.find((t) => t.id === id)!.pairs = pairs.filter((_, i) => legs.includes(i + 1));
}

const costShape = {
  name: s.name,
  amount: s.money,
  currency: s.currency.optional(),
  rate_to_trip_currency: s.rate.optional(),
  per_person: z.boolean(),
  split_percent: s.split.nullable().optional(),
  ...meta,
};

export const draftActions: Record<string, DraftAction> = {
  'plan.set_start_date': action({ start_date: s.isoDate.nullable().describe('This option\'s own departure date, or null to use the trip\'s') }, (_ctx, _trip, plan, input) => {
    if (input.start_date === null) {
      delete plan.start_date;
      return 'Took the departure date off this option';
    }
    plan.start_date = input.start_date;
    return `Set this option to leave on ${input.start_date}`;
  }),
  'stop.add': action({ place: placeRef, at: s.position.optional(), nights: s.nights.default(1), nightly_rate: s.money.nullable().optional(), ...meta }, (ctx, trip, plan, input) => {
    const place = resolvePlace(trip, input.place);
    const index = input.at === undefined ? plan.stops.length : input.at - 1;
    if (index > plan.stops.length) fail(`There is no position ${input.at}`);
    const before = chain(trip.home, plan);
    const stop: Stop = { place, nights: input.nights, nightly_rate: null };
    changeFigure(ctx, stop, 'nightly_rate', input.nightly_rate ?? null, input);
    plan.stops.splice(index, 0, stop);
    relink(plan, before, trip.home);
    return `Added ${nameOf(trip, place)}`;
  }),
  'stop.move': action({ from: s.position, to: s.position }, (_ctx, trip, plan, input) => {
    const stop = at(plan.stops, input.from, 'stop');
    at(plan.stops, input.to, 'stop');
    const before = chain(trip.home, plan);
    plan.stops.splice(input.from - 1, 1);
    plan.stops.splice(input.to - 1, 0, stop);
    relink(plan, before, trip.home);
    return `Moved ${nameOf(trip, stop.place)} to stop ${input.to}`;
  }),
  'stop.update': action({
    stop: s.position, nights: s.nights.optional(), nightly_rate: s.money.nullable().optional(), place: placeRef.optional(), split_percent: s.split.nullable().optional(), ...meta,
  }, (ctx, trip, plan, input) => {
    const stop = at(plan.stops, input.stop, 'stop');
    const what: string[] = [];
    if (input.place !== undefined) {
      const before = chain(trip.home, plan);
      stop.place = resolvePlace(trip, input.place);
      relink(plan, before, trip.home);
      what.push('place');
    }
    if (input.nights !== undefined && input.nights !== stop.nights) {
      what.push(`nights from ${stop.nights} to ${input.nights}`);
      stop.nights = input.nights;
    }
    if (input.nightly_rate !== undefined) {
      changeFigure(ctx, stop, 'nightly_rate', input.nightly_rate, input);
      what.push('nightly rate');
    }
    setSplit(trip, stop, input.split_percent);
    return `Changed ${what.join(' and ') || 'the stop'} at ${nameOf(trip, stop.place)}`;
  }),
  'stop.remove': action({ stop: s.position }, (_ctx, trip, plan, input) => {
    const stop = at(plan.stops, input.stop, 'stop');
    const before = chain(trip.home, plan);
    plan.stops.splice(input.stop - 1, 1);
    relink(plan, before, trip.home);
    const count = stop.activities?.length ?? 0;
    return `Removed ${nameOf(trip, stop.place)}${count ? ` and its ${count} ${count === 1 ? 'activity' : 'activities'}` : ''}`;
  }),

  'leg.update': action({ leg: s.position, transit_nights: s.nights.optional(), split_percent: s.split.nullable().optional() }, (_ctx, trip, plan, input) => {
    const leg = at(plan.legs, input.leg, 'leg');
    if (input.transit_nights !== undefined) leg.transit_nights = input.transit_nights;
    setSplit(trip, leg, input.split_percent);
    return `Changed ${legName(trip, plan, input.leg)}`;
  }),
  'leg.choose_transport': action({ leg: s.position, transport: s.name.nullable() }, (ctx, trip, plan, input) => {
    const leg = at(plan.legs, input.leg, 'leg');
    const [from, to] = chain(trip.home, plan)[input.leg - 1];
    const ticket = leg.ticket ? { ticket: leg.ticket } : {};
    if (input.transport === null) {
      plan.legs[input.leg - 1] = { ...emptyLeg(), ...ticket };
      return `Cleared the transport for ${legName(trip, plan, input.leg)}`;
    }
    const option = trip.shortlist.find((o) => o.id === input.transport) ?? fail(`There is no transport option ${input.transport}`);
    if (option.from !== from || option.to !== to) fail(`That option does not go from ${nameOf(trip, from)} to ${nameOf(trip, to)}`);
    // Another price for the same way of getting there replaces the figure. A different way is a choice.
    if (JSON.stringify(leg.segments) === JSON.stringify(transportValues(option).segments)) {
      keepTyped(ctx, leg.provenance?.price_per_person, leg.price_per_person, leg.price_per_person !== option.price_per_person, 'the price');
      keepTyped(ctx, leg.provenance?.duration_minutes, leg.duration_minutes, leg.duration_minutes !== option.duration_minutes, 'the duration');
    }
    plan.legs[input.leg - 1] = { ...transportValues(option), ...ticket, option: option.id };
    return `Chose how to get from ${legName(trip, plan, input.leg)}`;
  }),

  'ticket.add': action({ id: s.name.optional(), name: s.name, price_per_person: s.money.nullable(), legs: z.array(s.position).min(1), split_percent: s.split.optional(), ...meta }, (ctx, trip, plan, input) => {
    if (input.id && plan.tickets.some((t) => t.id === input.id)) fail(`There is already a ticket ${input.id}`);
    const ticket: Ticket = { id: input.id ?? nextId('k', plan.tickets), name: input.name, price_per_person: input.price_per_person };
    setSplit(trip, ticket, input.split_percent);
    setFigure(ctx, ticket, 'price_per_person', ticket.price_per_person, input);
    plan.tickets.push(ticket);
    cover(trip, plan, ticket.id, input.legs);
    return `Added the ticket ${input.name}`;
  }),
  'ticket.update': action({
    ticket: s.name, name: s.name.optional(), price_per_person: s.money.nullable().optional(), legs: z.array(s.position).min(1).optional(), split_percent: s.split.nullable().optional(), ...meta,
  }, (ctx, trip, plan, input) => {
    const ticket = plan.tickets.find((t) => t.id === input.ticket) ?? fail(`There is no ticket ${input.ticket}`);
    if (input.name) ticket.name = input.name;
    if (input.price_per_person !== undefined) {
      changeFigure(ctx, ticket, 'price_per_person', input.price_per_person, input);
    }
    setSplit(trip, ticket, input.split_percent);
    if (input.legs) cover(trip, plan, ticket.id, input.legs);
    return `Changed the ticket ${ticket.name}`;
  }),
  'ticket.remove': action({ ticket: s.name }, (_ctx, _trip, plan, input) => {
    const ticket = plan.tickets.find((t) => t.id === input.ticket) ?? fail(`There is no ticket ${input.ticket}`);
    plan.tickets = plan.tickets.filter((t) => t !== ticket);
    for (const leg of plan.legs) if (leg.ticket === ticket.id) delete leg.ticket;
    return `Removed the ticket ${ticket.name}`;
  }),

  'cost.add': action(costShape, (ctx, trip, plan, input) => {
    const currency = input.currency ?? trip.currency;
    if (currency !== trip.currency && !input.rate_to_trip_currency) fail(`Give the exchange rate from ${currency} to ${trip.currency}`);
    const item: CostItem = { name: input.name, amount: input.amount, currency, per_person: input.per_person, ...(currency !== trip.currency ? { rate_to_trip_currency: input.rate_to_trip_currency } : {}) };
    setSplit(trip, item, input.split_percent);
    setFigure(ctx, item, 'amount', item.amount, input);
    plan.cost_items.push(item);
    return `Added the cost ${input.name}`;
  }),
  'cost.update': action({ cost: s.position, ...z.strictObject(costShape).partial().shape }, (ctx, trip, plan, input) => {
    const item = at(plan.cost_items, input.cost, 'cost');
    // What the figure comes to also depends on who it is for, its currency and the rate.
    const differs = (key: 'amount' | 'per_person' | 'currency' | 'rate_to_trip_currency') => input[key] !== undefined && input[key] !== item[key];
    const reworked = differs('per_person') || differs('currency') || differs('rate_to_trip_currency');
    const changes = differs('amount') || reworked;
    keepTyped(ctx, item.provenance?.amount, item.amount, changes, `the cost ${item.name}`);
    // An assistant sending a typed cost back unchanged leaves it typed.
    const stays = ctx.actor === 'assistant' && !changes && isTyped(item.provenance?.amount);
    if (input.name) item.name = input.name;
    if (input.per_person !== undefined) item.per_person = input.per_person;
    if (input.currency) item.currency = input.currency;
    if (input.rate_to_trip_currency) item.rate_to_trip_currency = input.rate_to_trip_currency;
    if (item.currency === trip.currency) delete item.rate_to_trip_currency;
    else if (!item.rate_to_trip_currency) fail(`Give the exchange rate from ${item.currency} to ${trip.currency}`);
    if (input.amount !== undefined) item.amount = input.amount;
    // An assistant changing what it comes to unconfirms it (AI-4).
    if (!stays && (input.amount !== undefined || (ctx.actor === 'assistant' && reworked))) setFigure(ctx, item, 'amount', item.amount, input);
    setSplit(trip, item, input.split_percent);
    return `Changed the cost ${item.name}`;
  }),
  'cost.remove': action({ cost: s.position }, (_ctx, _trip, plan, input) => {
    const item = at(plan.cost_items, input.cost, 'cost');
    plan.cost_items.splice(input.cost - 1, 1);
    return `Removed the cost ${item.name}`;
  }),
  'plan.set_daily_spend': action({ amount: s.money.nullable(), ...meta }, (ctx, _trip, plan, input) => {
    setDailySpend(ctx, plan, input.amount, input);
    return 'Changed the daily spend';
  }),
  'plan.set_times': action({
    leave_home_at: s.clock.nullable().optional().describe('Local time of leaving home, such as 11:00, or null to clear it'),
    get_home_at: s.clock.nullable().optional().describe('Local time of getting home, such as 18:00, or null to clear it'),
  }, (_ctx, _trip, plan, input) => {
    for (const key of ['leave_home_at', 'get_home_at'] as const) {
      const value = input[key];
      if (value === null) delete plan[key];
      else if (value !== undefined) plan[key] = value;
    }
    return 'Changed the times of leaving and getting home';
  }),

  'stop.note_add': action({ stop: s.position, text: s.text }, (ctx, trip, plan, input) => {
    const stop = at(plan.stops, input.stop, 'stop');
    (stop.notes ??= []).push({ text: input.text, author: ctx.actor });
    return `Added a note at ${nameOf(trip, stop.place)}`;
  }),
  'stop.note_update': action({ stop: s.position, note: s.position, text: s.text }, (ctx, trip, plan, input) => {
    const stop = at(plan.stops, input.stop, 'stop');
    Object.assign(at(stop.notes ?? [], input.note, 'note'), { text: input.text, author: ctx.actor });
    return `Changed a note at ${nameOf(trip, stop.place)}`;
  }),
  'stop.note_remove': action({ stop: s.position, note: s.position }, (_ctx, trip, plan, input) => {
    const stop = at(plan.stops, input.stop, 'stop');
    at(stop.notes ?? [], input.note, 'note');
    stop.notes!.splice(input.note - 1, 1);
    return `Removed a note at ${nameOf(trip, stop.place)}`;
  }),

  'activity.add': action({
    stop: s.position, name: s.name, days: s.halfDays.default(1), day: z.number().int().min(1).nullable().optional(), note: z.string().max(2000).optional(), link: z.string().max(2000).optional(), ...priceShape, ...meta,
  }, (ctx, trip, plan, input) => {
    const stop = at(plan.stops, input.stop, 'stop');
    checkDay(input.day, stop.nights);
    const item = { name: input.name, day: input.day ?? null } as Activity;
    setOptional(item, 'note', input.note);
    setOptional(item, 'link', input.link);
    changeFigure(ctx, item, 'days', input.days, input);
    setPrice(ctx, trip, item, input);
    (stop.activities ??= []).push(item);
    return `Added ${input.name} at ${nameOf(trip, stop.place)}`;
  }),
  'activity.update': action({
    stop: s.position, activity: s.position, name: s.name.optional(), days: s.halfDays.optional(), day: z.number().int().min(1).nullable().optional(), note: z.string().max(2000).optional(), link: z.string().max(2000).optional(), ...priceShape, ...meta,
  }, (ctx, trip, plan, input) => {
    const stop = at(plan.stops, input.stop, 'stop');
    const item = at(stop.activities ?? [], input.activity, 'activity');
    if (input.name) item.name = input.name;
    if (input.day !== undefined) {
      if (input.day !== item.day) checkDay(input.day, stop.nights);
      item.day = input.day;
    }
    if (input.days !== undefined) {
      changeFigure(ctx, item, 'days', input.days, input);
    }
    setPrice(ctx, trip, item, input);
    setOptional(item, 'note', input.note);
    setOptional(item, 'link', input.link);
    return `Changed ${item.name} at ${nameOf(trip, stop.place)}`;
  }),
  'activity.move': action({ stop: s.position, activity: s.position, to_stop: s.position }, (_ctx, trip, plan, input) => {
    const stop = at(plan.stops, input.stop, 'stop');
    const target = at(plan.stops, input.to_stop, 'stop');
    const item = at(stop.activities ?? [], input.activity, 'activity');
    stop.activities!.splice(input.activity - 1, 1);
    (target.activities ??= []).push({ ...item, day: null });
    return `Moved ${item.name} to ${nameOf(trip, target.place)}`;
  }),
  'activity.remove': action({ stop: s.position, activity: s.position }, (_ctx, trip, plan, input) => {
    const stop = at(plan.stops, input.stop, 'stop');
    const item = at(stop.activities ?? [], input.activity, 'activity');
    stop.activities!.splice(input.activity - 1, 1);
    return `Removed ${item.name} from ${nameOf(trip, stop.place)}`;
  }),
};

// ---- the draft itself ----

export const revision = z.number().int().min(0).describe('The state of the draft this was made against (VER-8)');

export const latest = (option: Option): Version | undefined => option.versions.at(-1);

export function planOf(version: Version): Plan {
  const { start_date, daily_spend_per_person, daily_spend_provenance, leave_home_at, get_home_at, tickets, cost_items, stops, legs } = clone(version);
  return { ...(start_date ? { start_date } : {}), daily_spend_per_person, ...(daily_spend_provenance ? { daily_spend_provenance } : {}), ...(leave_home_at ? { leave_home_at } : {}), ...(get_home_at ? { get_home_at } : {}), tickets, cost_items, stops, legs };
}

/** A new draft of a saved version. A leg stays linked to its option only while they still match. */
export function draftOf(trip: Trip, version: Version | undefined): Draft {
  const plan = version ? planOf(version) : emptyPlan();
  for (const leg of plan.legs) {
    const chosen = leg.option ? trip.shortlist.find((o) => o.id === leg.option) : undefined;
    if (leg.option && !(chosen && sameTransport(chosen, leg))) delete leg.option;
  }
  return { base: version?.number ?? null, plan, changes: [] };
}

export function checkRevision(option: Option, given: number) {
  if (given !== option.revision) throw new ActionError('The draft has changed since you looked at it. Nothing was lost: here it is as it is now.', 409);
}

export interface ControlAction {
  input: z.ZodObject;
  run(ctx: Ctx, trip: Trip, option: Option, input: never): object | void;
}
function control<T extends z.ZodRawShape>(shape: T, run: (ctx: Ctx, trip: Trip, option: Option, input: z.infer<z.ZodObject<T>>) => object | void): ControlAction {
  return { input: z.strictObject(shape), run: run as ControlAction['run'] };
}

export const controlActions: Record<string, ControlAction> = {
  'draft.start': control({ from_version: s.position.optional() }, (_ctx, trip, option, input) => {
    if (option.draft) fail(`Option ${option.label} already has a draft. Save or discard it first.`);
    const version = input.from_version === undefined ? latest(option) : at(option.versions, input.from_version, 'version');
    option.draft = draftOf(trip, version);
  }),
  'draft.undo': control({}, (_ctx, _trip, option) => {
    const changes = option.draft?.changes;
    if (!changes?.length) fail('There is nothing to undo');
    // Everything from one request to the assistant undoes as one step (ACT-4).
    let change = changes!.pop()!;
    while (change.request_id && changes!.at(-1)?.request_id === change.request_id) change = changes!.pop()!;
    option.draft!.plan = change.before;
  }),
  'draft.discard': control({}, (_ctx, _trip, option) => {
    if (!option.draft) fail('There is no draft to discard');
    if (!option.versions.length) fail('This trip has no saved version yet. Delete or archive the trip instead.');
    option.draft = null;
  }),
  'draft.save': control({ kind: z.enum(['iteration', 'option'], 'say which kind: "iteration" or "option"'), reason: z.string().max(2000).optional(), name: s.name.optional() }, (ctx, trip, option, input) => {
    const draft = option.draft ?? fail('There are no changes to save');
    const broken = brokenTickets(trip.home, draft.plan);
    if (broken.length) fail(`${broken[0].name} no longer matches its legs. Mark its legs again or remove it.`);
    const saved = (number: number): Version => ({ number, reason: input.reason?.trim() || null, saved_on: ctx.now.toISOString().slice(0, 10), ...clone(draft.plan) });
    if (input.kind === 'iteration') {
      option.versions.push(saved(option.versions.length + 1));
      if (input.name) option.name = input.name;
      option.draft = null;
      return { option: option.label, version: option.versions.length };
    }
    if (!option.versions.length) fail('The first save makes version 1 of this option; save it as an iteration');
    let index = trip.options.length;
    const label = (n: number) => (n < 26 ? String.fromCharCode(65 + n) : `A${String.fromCharCode(65 + n - 26)}`);
    while (trip.options.some((o) => o.label === label(index))) index += 1;
    trip.options.push({ label: label(index), name: input.name ?? `Option ${label(index)}`, revision: 0, versions: [saved(1)], draft: null });
    option.draft = null;
    return { option: label(index), version: 1 };
  }),
};

export { getOption, getPlace };
