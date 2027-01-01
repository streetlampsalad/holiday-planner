// Actions on things that belong to the whole trip. They take effect at once, not through a draft.
import { z } from 'zod';
import { splitProblem } from '../../core/calc.ts';
import { chain, relink } from '../../core/chain.ts';
import { emptyLeg, emptyPlan, type Leg, type Photo, type Plan, type Priced, type TransportOption, type Trip } from '../../core/types.ts';
import { fail } from '../errors.ts';
import { extraProblem, nextId, transportValues } from '../exchange.ts';
import { setActivityClip } from '../../core/clips.ts';
import { setActivityPhoto } from '../../core/photos.ts';
import { COLOUR_SET_IDS, LOOK_IDS } from '../../core/themes.ts';
import * as s from '../schemas.ts';
import { addPlace, at, changeFigure, getOption, getPlace, keepTyped, placeRef, pricedShape, resolvePlace, reworksPrice, setDailySpendPrice, setPrice, type Ctx } from './context.ts';
import { estimateFare, isApps } from './estimate.ts';

export interface TripAction {
  input: z.ZodObject;
  run(ctx: Ctx, trip: Trip, input: never): object | void;
}
function action<T extends z.ZodRawShape>(shape: T, run: (ctx: Ctx, trip: Trip, input: z.infer<z.ZodObject<T>>) => object | void): TripAction {
  return { input: z.strictObject(shape), run: run as TripAction['run'] };
}

const meta = { source: z.string().max(2000).optional(), checked_on: s.isoDate.optional() };

export function newTrip(id: string, name: string): Trip {
  return {
    id, name, archived: false, home: null, currency: 'AUD', start_date: null, length_limit_nights: null,
    travellers: ['Traveller A', 'Traveller B'], split_percent: [50, 50], places: [], notes: [], shortlist: [],
    options: [{ label: 'A', name: 'Main plan', revision: 0, versions: [], draft: { base: null, plan: emptyPlan(), changes: [] } }],
    chosen: null, conversations: [], feedback: [], activity_photos: [],
  };
}

const equalSplit = (count: number) => {
  const each = Math.floor(10000 / count) / 100;
  return Array.from({ length: count }, (_, i) => (i === count - 1 ? Math.round((100 - each * (count - 1)) * 100) / 100 : each));
};

const hasVersions = (trip: Trip) => trip.options.some((o) => o.versions.length > 0);

export function setHome(trip: Trip, home: string | null) {
  if (home === trip.home) return;
  if (hasVersions(trip) && trip.home !== null) fail('Home cannot change once a version is saved');
  for (const option of trip.options) {
    if (!option.draft) continue;
    for (const plan of [option.draft.plan, ...option.draft.changes.map((c) => c.before)]) {
      relink(plan, chain(trip.home, plan), home);
    }
    option.revision += 1;
  }
  trip.home = home;
}

/** Every plan of every draft, including the states undo can return to, with the option it is in. */
function draftPlans(trip: Trip) {
  return trip.options.flatMap((option) => (option.draft ? [option.draft.plan, ...option.draft.changes.map((c) => c.before)].map((plan) => ({ option, plan })) : []));
}

/**
 * Fits prices from when the trip's currency was `from` to one whose currency is `to`: each stays in
 * the currency it was entered in (FX-1). `transport` is legs and ways of getting there.
 */
export function keepCurrencies(from: string, to: string, transport: (Priced & { price_per_person: number | null; paid_total?: number })[], plans: Plan[]) {
  const payable = [...transport, ...plans.flatMap((p) => [...p.legs, ...p.tickets, ...p.cost_items, ...p.stops, ...p.stops.flatMap((st) => st.activities ?? [])])];
  if (payable.some((item) => item.paid_total !== undefined)) fail(`What was paid is recorded in ${from}. Remove those amounts before changing the currency.`);
  const keep = (item: Priced, price: number | null | undefined) => {
    if (price === null || price === undefined) return;
    item.currency ??= from;
    delete item.rate_to_trip_currency;
    if (item.currency === to) delete item.currency;
  };
  for (const option of transport) keep(option, option.price_per_person);
  for (const plan of plans) {
    for (const item of [...plan.legs, ...plan.tickets]) keep(item, item.price_per_person);
    for (const item of plan.cost_items) {
      keep(item, item.amount);
      item.currency ??= to;
    }
    for (const stop of plan.stops) {
      keep(stop, stop.nightly_rate);
      for (const activity of stop.activities ?? []) keep(activity, activity.price);
    }
    for (const of of [plan, ...plan.stops]) {
      const daily: Priced = { currency: of.daily_spend_currency };
      keep(daily, of.daily_spend_per_person);
      setDailySpendPrice(of, daily);
    }
  }
}

/** Only for a trip with no saved version. */
export function changeCurrency(trip: Trip, to: string) {
  keepCurrencies(trip.currency, to, trip.shortlist, draftPlans(trip).map((d) => d.plan));
  trip.currency = to;
  for (const option of trip.options) if (option.draft) option.revision += 1;
}

/** Draft legs follow the option they chose; saved versions keep their own copy (PLAN-7). */
function followTransport(trip: Trip, id: string, apply: (leg: Leg) => void) {
  const touched = new Set<string>();
  for (const { option, plan } of draftPlans(trip)) {
    for (const leg of plan.legs) {
      if (leg.option !== id) continue;
      apply(leg);
      touched.add(option.label);
    }
  }
  for (const label of touched) getOption(trip, label).revision += 1;
}

/** What a leg may or may not take from the option it chose. */
const TRANSPORT_EXTRAS = ['split_percent', 'provenance', 'extra_minutes', 'currency', 'rate_to_trip_currency'] as const;

const transportShape = {
  duration_minutes: s.minutes.nullable().optional().describe('Door to door, in minutes really spent, not the difference between local clock times'),
  extra_minutes: s.minutes.nullable().optional().describe('How much of duration_minutes goes on getting to and from the station or airport, checking in and waiting. 0 means none'),
  price_per_person: s.money.nullable().optional(),
  ...pricedShape,
  segments: z.array(s.segment).min(1).optional(),
  transit_nights: s.nights.optional(),
  split_percent: s.split.nullable().optional(),
  ...meta,
};

function checkTransport(trip: Trip, segments: TransportOption['segments']) {
  segments.forEach((segment, i) => {
    getPlace(trip, segment.from);
    getPlace(trip, segment.to);
    if (i && segments[i - 1].to !== segment.from) fail('The segments do not join');
  });
}

function writeTransport(ctx: Ctx, trip: Trip, target: TransportOption, input: z.infer<z.ZodObject<typeof transportShape>>) {
  if (input.segments) {
    checkTransport(trip, input.segments);
    target.segments = input.segments;
    target.from = input.segments[0].from;
    target.to = input.segments.at(-1)!.to;
  }
  if (input.transit_nights !== undefined) target.transit_nights = input.transit_nights;
  if (input.split_percent !== undefined) {
    if (input.split_percent === null) delete target.split_percent;
    else {
      const problem = splitProblem(input.split_percent, trip.travellers.length);
      if (problem) fail(problem);
      target.split_percent = input.split_percent;
    }
  }
  // Extra time is as sure as the duration it is part of, so a typed one stays too (TIME-4, AI-12).
  if (input.extra_minutes !== undefined) keepTyped(ctx, target.provenance?.duration_minutes, target.extra_minutes, input.extra_minutes !== target.extra_minutes, 'the extra time');
  if (input.extra_minutes === null || (input.extra_minutes === undefined && input.duration_minutes === null)) delete target.extra_minutes;
  else if (input.extra_minutes !== undefined) target.extra_minutes = input.extra_minutes;
  if (input.duration_minutes !== undefined) changeFigure(ctx, target, 'duration_minutes', input.duration_minutes, input);
  setPrice(ctx, trip, target, 'price_per_person', input.price_per_person, input);
  // Another way of travelling makes the app's own estimate out of date (EST-4).
  if (input.segments && input.price_per_person === undefined && isApps(target, 'price_per_person')) estimateFare(trip, target, target.segments);
  for (const field of ['duration_minutes', 'price_per_person'] as const) {
    const given = input[field] !== undefined || (field === 'price_per_person' && reworksPrice(ctx, input));
    if (given) continue;
    if ((input.source !== undefined || input.checked_on !== undefined) && target[field] !== null) {
      // A new source or date for a figure that stays as it is does not confirm it.
      const current = target.provenance?.[field];
      target.provenance = { ...target.provenance, [field]: { ...current, made_by: undefined, ...(input.source !== undefined ? { source: input.source } : {}), ...(input.checked_on ? { checked_on: input.checked_on } : {}) } };
    }
  }
  const extra = extraProblem(target);
  if (extra) fail(extra);
}

const photoShape = {
  search: z.string().trim().min(1).max(200).optional().describe('Words that name what the picture should show, such as "Toronto Raptors"'),
  link: z.string().max(2000).optional().describe('A Wikimedia Commons file page, instead of words'),
  mime: s.mime.optional(),
  data_base64: s.base64.optional().describe('The picture itself, instead of words or a link'),
  credit: z.string().max(500).optional(),
};
function chosen(input: z.infer<z.ZodObject<typeof photoShape>>): Photo {
  const { mime, data_base64, credit, link } = input;
  if (!mime || !data_base64) fail('Give words to search for, a Wikimedia Commons link or a picture');
  if (!s.isPicture(mime!, data_base64!)) fail('That is not a JPEG, PNG or WebP picture');
  return { mime: mime!, data_base64, ...(credit ? { credit } : {}), ...(link ? { link } : {}) };
}

export const tripActions: Record<string, TripAction> = {
  'trip.update': action({
    name: s.name.optional(),
    home: placeRef.nullable().optional(),
    currency: s.currency.optional(),
    start_date: s.isoDate.nullable().optional(),
    length_limit_nights: s.nights.nullable().optional(),
    travellers: z.array(s.name).min(1).max(20).optional(),
    split_percent: s.split.optional(),
    look: z.enum(LOOK_IDS).optional(),
    colours: z.enum(COLOUR_SET_IDS).nullable().optional(),
  }, (_ctx, trip, input) => {
    if (input.currency && input.currency !== trip.currency) {
      if (hasVersions(trip)) fail('Currency cannot change once a version is saved');
      changeCurrency(trip, input.currency);
    }
    if (input.home !== undefined) setHome(trip, input.home === null ? null : resolvePlace(trip, input.home));
    if (input.travellers) {
      if (input.travellers.length !== trip.travellers.length && !input.split_percent) trip.split_percent = equalSplit(input.travellers.length);
      trip.travellers = input.travellers;
    }
    if (input.split_percent) {
      const problem = splitProblem(input.split_percent, trip.travellers.length);
      if (problem) fail(problem);
      trip.split_percent = input.split_percent;
    }
    if (input.name) trip.name = input.name;
    if (input.start_date !== undefined) trip.start_date = input.start_date;
    if (input.length_limit_nights !== undefined) trip.length_limit_nights = input.length_limit_nights;
    if (input.look) trip.look = input.look;
    // No set of its own means the suggested one (LOOK-4).
    if (input.colours === null) delete trip.colours;
    else if (input.colours) trip.colours = input.colours;
  }),
  'trip.archive': action({}, (_ctx, trip) => { trip.archived = true; }),
  'trip.restore': action({}, (_ctx, trip) => { trip.archived = false; }),

  'place.add': action({ id: s.name.optional(), name: s.name, lat: s.lat, lon: s.lon }, (_ctx, trip, input) => ({ place: addPlace(trip, input) })),
  'place.update': action({
    place: s.name, name: s.name.optional(), lat: s.lat.optional(), lon: s.lon.optional(),
    country: s.country.nullable().optional(), school_region: s.region.nullable().optional(), statistical_region: s.region.nullable().optional(),
  }, (_ctx, trip, input) => {
    const place = getPlace(trip, input.place);
    for (const key of ['country', 'school_region', 'statistical_region'] as const) {
      if (input[key] === undefined) continue;
      if (input[key]) place[key] = input[key];
      else delete place[key];
    }
    if (input.name && input.name !== place.name) {
      place.name = input.name;
      // One the app picked was for the old name, so it looks again (PIC-2).
      if (place.photo?.found) delete place.photo;
    }
    if (input.lat !== undefined) place.lat = input.lat;
    if (input.lon !== undefined) place.lon = input.lon;
  }),
  'place.remove': action({ place: s.name }, (_ctx, trip, input) => {
    const place = getPlace(trip, input.place);
    const plans = [...trip.options.flatMap((o) => o.versions), ...draftPlans(trip).map((d) => d.plan)];
    const used = trip.home === place.id
      || plans.some((p) => p.stops.some((st) => st.place === place.id) || p.legs.some((l) => l.segments.some((g) => g.from === place.id || g.to === place.id)))
      || trip.shortlist.some((o) => o.segments.some((g) => g.from === place.id || g.to === place.id))
      || trip.feedback.some((f) => f.on.kind === 'place' && f.on.id === place.id);
    if (used) fail(`${place.name} is still used by this trip, so it cannot be removed`);
    trip.places = trip.places.filter((p) => p.id !== place.id);
    // What was known about when to go there goes with it (specs/0011).
    for (const key of ['conditions', 'dates', 'holidays_checked', 'parks'] as const) {
      if (trip[key]) Object.assign(trip, { [key]: trip[key].filter((item) => item.place !== place.id) });
    }
    trip.activity_photos = trip.activity_photos.filter((a) => a.place !== place.id);
    if (trip.activity_clips) trip.activity_clips = trip.activity_clips.filter((c) => c.place !== place.id);
  }),
  // Words and links are turned into the picture before these run (see photos/choose.ts).
  'place.set_photo': action({ place: s.name, ...photoShape }, (_ctx, trip, input) => { getPlace(trip, input.place).photo = chosen(input); }),
  'place.remove_photo': action({ place: s.name }, (_ctx, trip, input) => { getPlace(trip, input.place).photo = null; }),
  'activity.set_photo': action({ place: s.name, activity: s.name.describe('The name of the activity at that place'), ...photoShape }, (_ctx, trip, input) => {
    getPlace(trip, input.place);
    setActivityPhoto(trip, input.place, input.activity, chosen(input));
  }),
  'activity.remove_photo': action({ place: s.name, activity: s.name }, (_ctx, trip, input) => {
    getPlace(trip, input.place);
    setActivityPhoto(trip, input.place, input.activity, null);
  }),

  // The video is sent and shortened first (see clips.ts), and this puts it on the highlight.
  'activity.set_clip': action({ place: s.name, activity: s.name.describe('The name of the highlight at that place'), clip: s.clipId }, (ctx, trip, input) => {
    getPlace(trip, input.place);
    const video = ctx.clip(input.clip);
    if (!video) fail('There is no such clip. Add the video file again.');
    setActivityClip(trip, input.place, input.activity, input.clip, video?.seconds);
  }),
  'activity.remove_clip': action({ place: s.name, activity: s.name }, (_ctx, trip, input) => {
    getPlace(trip, input.place);
    setActivityClip(trip, input.place, input.activity, null);
  }),

  'transport.add': action({ id: s.name.optional(), ...transportShape, segments: z.array(s.segment).min(1) }, (ctx, trip, input) => {
    if (input.id && trip.shortlist.some((o) => o.id === input.id)) fail(`There is already a transport option ${input.id}`);
    const added: TransportOption = { id: input.id ?? nextId('t', trip.shortlist), from: '', to: '', transit_nights: 0, duration_minutes: null, price_per_person: null, segments: [] };
    writeTransport(ctx, trip, added, { ...input, duration_minutes: input.duration_minutes ?? null, price_per_person: input.price_per_person ?? null });
    if (added.price_per_person === null) estimateFare(trip, added, added.segments);
    trip.shortlist.push(added);
    return { transport: added.id };
  }),
  'transport.update': action({ transport: s.name, ...transportShape }, (ctx, trip, input) => {
    const target = trip.shortlist.find((o) => o.id === input.transport) ?? fail(`There is no transport option ${input.transport}`);
    const pair = [target.from, target.to];
    writeTransport(ctx, trip, target, input);
    const moved = target.from !== pair[0] || target.to !== pair[1];
    followTransport(trip, target.id, (leg) => {
      const ticket = leg.ticket;
      // A journey's name stays only while the leg goes the same way (LIST-10).
      if (moved || JSON.stringify(leg.segments) !== JSON.stringify(transportValues(target).segments)) delete leg.highlight;
      for (const key of TRANSPORT_EXTRAS) delete leg[key];
      Object.assign(leg, moved ? emptyLeg() : transportValues(target), ticket ? { ticket } : {});
      if (moved) {
        delete leg.option;
        delete leg.paid_total;
      }
    });
  }),
  'transport.remove': action({ transport: s.name }, (_ctx, trip, input) => {
    if (!trip.shortlist.some((o) => o.id === input.transport)) fail(`There is no transport option ${input.transport}`);
    followTransport(trip, input.transport, (leg) => {
      for (const key of [...TRANSPORT_EXTRAS, 'option', 'paid_total', 'highlight'] as const) delete leg[key];
      Object.assign(leg, emptyLeg());
    });
    trip.shortlist = trip.shortlist.filter((o) => o.id !== input.transport);
  }),

  'note.add': action({ text: s.text }, (ctx, trip, input) => { trip.notes.push({ text: input.text, author: ctx.actor }); }),
  'note.update': action({ note: s.position, text: s.text }, (ctx, trip, input) => {
    Object.assign(at(trip.notes, input.note, 'note'), { text: input.text, author: ctx.actor });
  }),
  'note.remove': action({ note: s.position }, (_ctx, trip, input) => {
    at(trip.notes, input.note, 'note');
    trip.notes.splice(input.note - 1, 1);
  }),

  'option.rename': action({ option: s.name, name: s.name }, (_ctx, trip, input) => { getOption(trip, input.option).name = input.name; }),
  'option.choose': action({ option: s.name }, (_ctx, trip, input) => {
    const option = getOption(trip, input.option);
    if (!option.versions.length) fail('Save this option before choosing it');
    trip.chosen = option.label;
  }),
  'option.reopen': action({ option: s.name }, (_ctx, trip, input) => {
    getOption(trip, input.option);
    trip.chosen = null;
  }),

  // A share link is read into the text before this runs (see server/share.ts).
  'conversation.add': action({
    title: z.string().max(100_000).optional(),
    text: z.string().max(2_000_000).optional().describe('The conversation, kept exactly as given'),
    share_link: z.string().max(2000).optional().describe('A public Gemini share link to read, instead of text'),
    source_link: z.string().max(2000).optional(),
  }, (ctx, trip, input) => {
    const { text, source_link } = input;
    if (!text?.trim()) fail('Give the text of the conversation, or a Gemini share link');
    const firstLine = text!.split('\n').map((line) => line.replace(/^[#>*\s-]+/, '').trim()).find(Boolean)!;
    const given = input.title?.trim() || firstLine;
    const title = given.replace(/\s+/g, ' ').slice(0, 100);
    const id = nextId('c', trip.conversations);
    trip.conversations.push({ id, title, text: text!, ...(source_link ? { source_link } : {}), added_at: ctx.now.toISOString() });
    return { conversation: id };
  }),
  'conversation.remove': action({ conversation: s.name }, (_ctx, trip, input) => {
    if (!trip.conversations.some((c) => c.id === input.conversation)) fail('There is no such conversation');
    trip.conversations = trip.conversations.filter((c) => c.id !== input.conversation);
  }),

  'feedback.add': action({
    traveller: s.name, on: s.subject, reaction: s.reaction.optional(), note: s.text.optional(), version: z.string().optional(),
  }, (ctx, trip, input) => {
    if (!trip.travellers.includes(input.traveller)) fail(`There is no traveller called ${input.traveller}`);
    if (!input.reaction && !input.note) fail('Give a reaction, a note or both');
    const id = nextId('f', trip.feedback);
    trip.feedback.push({ id, ...input, at: ctx.now.toISOString() });
    return { feedback: id };
  }),
  'feedback.resolve': action({ feedback: s.name }, (_ctx, trip, input) => {
    (trip.feedback.find((f) => f.id === input.feedback) ?? fail('There is no such feedback')).done = true;
  }),
  'feedback.remove': action({ feedback: s.name }, (_ctx, trip, input) => {
    if (!trip.feedback.some((f) => f.id === input.feedback)) fail('There is no such feedback');
    trip.feedback = trip.feedback.filter((f) => f.id !== input.feedback);
  }),
};
