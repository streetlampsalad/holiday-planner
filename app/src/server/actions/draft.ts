// Changes to the plan being worked on. Each is unsaved and can be undone (specs/0004 and 0006).
import { z } from 'zod';
import { dayInStay } from '../../core/activities.ts';
import { splitProblem, summarise } from '../../core/calc.ts';
import { keepClip } from '../../core/clips.ts';
import { keepPhoto } from '../../core/photos.ts';
import { brokenTickets, chain, relink } from '../../core/chain.ts';
import { STYLE_NAMES } from '../../core/estimates.ts';
import { ratesTo } from '../../core/money.ts';
import { clone, emptyLeg, emptyPlan, type Activity, type CostItem, type Draft, type Leg, type Option, type Plan, type Stop, type Ticket, type Trip, type Version } from '../../core/types.ts';
import { ActionError, fail } from '../errors.ts';
import { nextId, sameTransport, transportValues } from '../exchange.ts';
import * as s from '../schemas.ts';
import { at, changeFigure, getOption, getPlace, keepTyped, placeRef, priceKey, resolvePlace, paidShape, pricedShape, setDailySpend, setPaid, setPrice, setStopDailySpend, type Ctx } from './context.ts';
import { clearDailySpend, estimateAgain, estimateDailySpend, estimateStop, estimateTicket, fillEstimates, isApps } from './estimate.ts';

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
const activityPriceShape = {
  price: s.money.nullable().optional(),
  per_person: z.boolean().optional(),
  ...pricedShape,
  ...paidShape,
  split_percent: s.split.nullable().optional(),
};
type ActivityPrice = z.infer<z.ZodObject<typeof activityPriceShape>> & { source?: string; checked_on?: string };

/** An activity's optional price (LIST-9). A price of null takes it off, with all that goes with it. */
function setActivityPrice(ctx: Ctx, trip: Trip, item: Activity, input: ActivityPrice) {
  setPaid(ctx, item, input.paid_total, input);
  if (input.price === null || (input.price === undefined && item.price === undefined)) {
    if (input.price === undefined && [input.per_person, input.currency, input.rate_to_trip_currency].some((v) => v !== undefined && v !== null)) fail('Give the price first');
    setPrice(ctx, trip, item, 'price', input.price === null ? null : undefined, {}, false, `the price of ${item.name}`);
    delete item.price;
    delete item.per_person;
    if (item.paid_total === undefined) {
      if (input.split_percent) fail('Give the price first');
      delete item.split_percent;
    } else setSplit(trip, item, input.split_percent);
    return;
  }
  // What it comes to also depends on who it is for, so an assistant changing that unconfirms it (AI-4).
  const perPerson = input.per_person ?? item.per_person ?? true;
  setPrice(ctx, trip, item, 'price', input.price, input, item.per_person !== undefined && perPerson !== item.per_person, `the price of ${item.name}`);
  item.per_person = perPerson;
  setSplit(trip, item, input.split_percent);
}
function setHighlight(item: Activity, highlight: boolean | undefined) {
  if (highlight === undefined) return;
  if (highlight) item.highlight = true;
  else delete item.highlight;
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
  ...pricedShape,
  ...paidShape,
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
  'stop.add': action({ place: placeRef, at: s.position.optional(), nights: s.nights.default(1), nightly_rate: s.money.nullable().optional(), ...pricedShape, ...meta }, (ctx, trip, plan, input) => {
    const place = resolvePlace(trip, input.place);
    const index = input.at === undefined ? plan.stops.length : input.at - 1;
    if (index > plan.stops.length) fail(`There is no position ${input.at}`);
    const before = chain(trip.home, plan);
    const stop: Stop = { place, nights: input.nights, nightly_rate: null };
    setPrice(ctx, trip, stop, 'nightly_rate', input.nightly_rate, input);
    estimateStop(trip, plan, stop);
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
    stop: s.position, nights: s.nights.optional(), nightly_rate: s.money.nullable().optional(), ...pricedShape, ...paidShape, place: placeRef.optional(), split_percent: s.split.nullable().optional(), ...meta,
  }, (ctx, trip, plan, input) => {
    const stop = at(plan.stops, input.stop, 'stop');
    const what: string[] = [];
    if (input.place !== undefined) {
      const before = chain(trip.home, plan);
      const was = stop.place;
      stop.place = resolvePlace(trip, input.place);
      if (stop.place !== was) estimateAgain(trip, stop);
      relink(plan, before, trip.home);
      what.push('place');
    }
    if (input.nights !== undefined && input.nights !== stop.nights) {
      what.push(`nights from ${stop.nights} to ${input.nights}`);
      stop.nights = input.nights;
    }
    setPrice(ctx, trip, stop, 'nightly_rate', input.nightly_rate, input);
    if ([input.nightly_rate, input.currency, input.rate_to_trip_currency].some((v) => v !== undefined)) what.push('nightly rate');
    setPaid(ctx, stop, input.paid_total, input);
    if (input.paid_total !== undefined) what.push('amount paid');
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

  'leg.update': action({ leg: s.position, transit_nights: s.nights.optional(), highlight: s.name.nullable().optional().describe('The name of a journey worth showing off, such as "Rocky Mountaineer", or null to take it off. Give neighbouring legs of one journey the same name'), ...paidShape, split_percent: s.split.nullable().optional() }, (ctx, trip, plan, input) => {
    const leg = at(plan.legs, input.leg, 'leg');
    if (input.transit_nights !== undefined) leg.transit_nights = input.transit_nights;
    if (input.paid_total && leg.ticket) fail('A ticket covers this leg, so record what was paid on the ticket');
    setPaid(ctx, leg, input.paid_total, {});
    setSplit(trip, leg, input.split_percent);
    if (input.highlight === null) delete leg.highlight;
    else if (input.highlight !== undefined) leg.highlight = input.highlight;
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
    const sameWay = JSON.stringify(leg.segments) === JSON.stringify(transportValues(option).segments);
    if (sameWay) {
      keepTyped(ctx, leg.provenance?.price_per_person, leg.price_per_person, priceKey(trip, leg, leg.price_per_person) !== priceKey(trip, option, option.price_per_person), 'the price');
      keepTyped(ctx, leg.provenance?.duration_minutes, leg.duration_minutes, leg.duration_minutes !== option.duration_minutes, 'the duration');
    }
    const next: Leg = { ...transportValues(option), ...ticket, option: option.id };
    // A journey's name stays while the leg goes the same way, or had no way chosen yet (LIST-10).
    if (leg.highlight && (sameWay || !leg.segments.length)) next.highlight = leg.highlight;
    // What was paid for it was still paid (FX-9).
    if (sameWay && leg.paid_total !== undefined) {
      next.paid_total = leg.paid_total;
      if (leg.provenance?.paid_total) next.provenance = { ...next.provenance, paid_total: leg.provenance.paid_total };
    }
    plan.legs[input.leg - 1] = next;
    return `Chose how to get from ${legName(trip, plan, input.leg)}`;
  }),

  'ticket.add': action({ id: s.name.optional(), name: s.name, price_per_person: s.money.nullable(), ...pricedShape, ...paidShape, legs: z.array(s.position).min(1), split_percent: s.split.optional(), ...meta }, (ctx, trip, plan, input) => {
    if (input.id && plan.tickets.some((t) => t.id === input.id)) fail(`There is already a ticket ${input.id}`);
    const ticket: Ticket = { id: input.id ?? nextId('k', plan.tickets), name: input.name, price_per_person: null };
    setSplit(trip, ticket, input.split_percent);
    setPrice(ctx, trip, ticket, 'price_per_person', input.price_per_person, input);
    setPaid(ctx, ticket, input.paid_total, input);
    plan.tickets.push(ticket);
    cover(trip, plan, ticket.id, input.legs);
    if (ticket.price_per_person === null) estimateTicket(trip, plan, ticket);
    return `Added the ticket ${input.name}`;
  }),
  'ticket.update': action({
    ticket: s.name, name: s.name.optional(), price_per_person: s.money.nullable().optional(), ...pricedShape, ...paidShape, legs: z.array(s.position).min(1).optional(), split_percent: s.split.nullable().optional(), ...meta,
  }, (ctx, trip, plan, input) => {
    const ticket = plan.tickets.find((t) => t.id === input.ticket) ?? fail(`There is no ticket ${input.ticket}`);
    if (input.name) ticket.name = input.name;
    setPrice(ctx, trip, ticket, 'price_per_person', input.price_per_person, input);
    setPaid(ctx, ticket, input.paid_total, input);
    setSplit(trip, ticket, input.split_percent);
    if (input.legs) {
      cover(trip, plan, ticket.id, input.legs);
      if (input.price_per_person === undefined && isApps(ticket, 'price_per_person')) estimateTicket(trip, plan, ticket);
    }
    return `Changed the ticket ${ticket.name}`;
  }),
  'ticket.remove': action({ ticket: s.name }, (_ctx, _trip, plan, input) => {
    const ticket = plan.tickets.find((t) => t.id === input.ticket) ?? fail(`There is no ticket ${input.ticket}`);
    plan.tickets = plan.tickets.filter((t) => t !== ticket);
    for (const leg of plan.legs) if (leg.ticket === ticket.id) delete leg.ticket;
    return `Removed the ticket ${ticket.name}`;
  }),

  'cost.add': action(costShape, (ctx, trip, plan, input) => {
    const item: CostItem = { name: input.name, amount: input.amount, currency: trip.currency, per_person: input.per_person };
    setSplit(trip, item, input.split_percent);
    setPrice(ctx, trip, item, 'amount', input.amount, input);
    // A cost always names its currency.
    item.currency ??= trip.currency;
    setPaid(ctx, item, input.paid_total, input);
    plan.cost_items.push(item);
    return `Added the cost ${input.name}`;
  }),
  'cost.update': action({ cost: s.position, ...z.strictObject(costShape).partial().shape }, (ctx, trip, plan, input) => {
    const item = at(plan.cost_items, input.cost, 'cost');
    // What it comes to also depends on who it is for.
    const perPerson = input.per_person !== undefined && input.per_person !== item.per_person;
    if (input.per_person !== undefined) item.per_person = input.per_person;
    setPrice(ctx, trip, item, 'amount', input.amount, input, perPerson, `the cost ${item.name}`);
    if (input.name) item.name = input.name;
    item.currency ??= trip.currency;
    setPaid(ctx, item, input.paid_total, input);
    setSplit(trip, item, input.split_percent);
    return `Changed the cost ${item.name}`;
  }),
  'cost.remove': action({ cost: s.position }, (_ctx, _trip, plan, input) => {
    const item = at(plan.cost_items, input.cost, 'cost');
    plan.cost_items.splice(input.cost - 1, 1);
    return `Removed the cost ${item.name}`;
  }),
  'plan.set_daily_spend': action({ amount: s.money.nullable(), ...pricedShape, ...meta }, (ctx, trip, plan, input) => {
    setDailySpend(ctx, trip, plan, input.amount, input);
    // The app's own guesses give way to it, except where a way of living was chosen (EST-4).
    if (input.amount !== null) for (const stop of plan.stops) if (!stop.daily_style && isApps(stop, 'daily_spend_per_person')) clearDailySpend(stop);
    return 'Changed the daily spend';
  }),
  'stop.set_daily_spend': action({
    stop: s.position,
    amount: s.money.nullable().optional().describe('Per person per night. null takes it off, so the version\'s daily spend applies'),
    style: s.style.optional().describe('How they will live there. Without an amount, the app sets its estimate for it'),
    ...pricedShape, ...meta,
  }, (ctx, trip, plan, input) => {
    const stop = at(plan.stops, input.stop, 'stop');
    if (input.amount === undefined && !input.style) fail('Give an amount or a style');
    if (input.amount === null && input.style) fail('Give an amount or a style, not a style with no amount');
    if (input.amount === undefined) {
      const { daily_spend_per_person: previous, provenance } = stop;
      keepTyped(ctx, provenance?.daily_spend_per_person, previous, true, 'the daily spend here');
      stop.daily_style = input.style;
      if (!estimateDailySpend(trip, stop)) fail(`The app has no figures for ${nameOf(trip, stop.place)}, so give an amount`);
      return `Set ${nameOf(trip, stop.place)} to ${STYLE_NAMES[input.style!].toLowerCase()}`;
    }
    setStopDailySpend(ctx, trip, stop, input.amount, input);
    if (input.style) stop.daily_style = input.style;
    return `Changed the daily spend at ${nameOf(trip, stop.place)}`;
  }),
  'plan.fill_estimates': action({}, (_ctx, trip, plan) => {
    const count = fillEstimates(trip, plan);
    return `Estimated ${count} missing ${count === 1 ? 'price' : 'prices'}`;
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
    stop: s.position, name: s.name, highlight: z.boolean().optional(), days: s.halfDays.default(1), day: z.number().int().min(1).nullable().optional(), note: z.string().max(2000).optional(), link: z.string().max(2000).optional(), ...activityPriceShape, ...meta,
  }, (ctx, trip, plan, input) => {
    const stop = at(plan.stops, input.stop, 'stop');
    checkDay(input.day, stop.nights);
    const item = { name: input.name, day: input.day ?? null } as Activity;
    setOptional(item, 'note', input.note);
    setOptional(item, 'link', input.link);
    setHighlight(item, input.highlight);
    changeFigure(ctx, item, 'days', input.days, input);
    setActivityPrice(ctx, trip, item, input);
    (stop.activities ??= []).push(item);
    return `Added ${input.name} at ${nameOf(trip, stop.place)}`;
  }),
  'activity.update': action({
    stop: s.position, activity: s.position, name: s.name.optional(), highlight: z.boolean().optional(), days: s.halfDays.optional(), day: z.number().int().min(1).nullable().optional(), note: z.string().max(2000).optional(), link: z.string().max(2000).optional(), ...activityPriceShape, ...meta,
  }, (ctx, trip, plan, input) => {
    const stop = at(plan.stops, input.stop, 'stop');
    const item = at(stop.activities ?? [], input.activity, 'activity');
    if (input.name) {
      keepPhoto(trip, { place: stop.place, name: item.name }, { place: stop.place, name: input.name });
      keepClip(trip, { place: stop.place, name: item.name }, { place: stop.place, name: input.name });
      item.name = input.name;
    }
    if (input.day !== undefined) {
      if (input.day !== item.day) checkDay(input.day, stop.nights);
      item.day = input.day;
    }
    if (input.days !== undefined) {
      changeFigure(ctx, item, 'days', input.days, input);
    }
    setActivityPrice(ctx, trip, item, input);
    setOptional(item, 'note', input.note);
    setOptional(item, 'link', input.link);
    setHighlight(item, input.highlight);
    return `Changed ${item.name} at ${nameOf(trip, stop.place)}`;
  }),
  'activity.move': action({ stop: s.position, activity: s.position, to_stop: s.position }, (_ctx, trip, plan, input) => {
    const stop = at(plan.stops, input.stop, 'stop');
    const target = at(plan.stops, input.to_stop, 'stop');
    const item = at(stop.activities ?? [], input.activity, 'activity');
    stop.activities!.splice(input.activity - 1, 1);
    keepPhoto(trip, { place: stop.place, name: item.name }, { place: target.place, name: item.name });
    keepClip(trip, { place: stop.place, name: item.name }, { place: target.place, name: item.name });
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
  const plan = clone(version) as Plan & Partial<Version>;
  for (const key of ['number', 'reason', 'saved_on', 'saved_rates'] as const) delete plan[key];
  return plan;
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
    const { rates } = summarise({ ...trip, rates: ratesTo(trip.currency, ctx.rates) }, draft.plan);
    const saved = (number: number): Version => ({
      number, reason: input.reason?.trim() || null, saved_on: ctx.now.toISOString().slice(0, 10), ...(rates ? { saved_rates: rates } : {}), ...clone(draft.plan),
    });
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
