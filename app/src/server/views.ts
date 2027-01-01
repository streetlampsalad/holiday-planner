// What the screens and an assistant read (ACT-5). Totals are only ever worked out here.
import { dayWords, stopActivities, stopsOver } from '../core/activities.ts';
import { journeys } from '../core/highlights.ts';
import { Decimal } from 'decimal.js';
import { activityCost, addDays, difference, summarise, type Summary } from '../core/calc.ts';
import { brokenTickets, chain } from '../core/chain.ts';
import { compare } from '../core/compare.ts';
import { compareMapData, mapData } from '../core/mapdata.ts';
import { activityClip } from '../core/clips.ts';
import { activityPhoto } from '../core/photos.ts';
import { convert, dailySpendPrice, fromSaved, isForeign, isOld, type Rates } from '../core/money.ts';
import type { Option, Photo, Plan, Priced, SavedRates, Stop, Trip } from '../core/types.ts';
import { ActionError } from './errors.ts';
import { latest } from './actions/draft.ts';
import { periodsView } from './when-views.ts';

/** What a screen needs to show a photo. Null when there is none. */
function shown(photo: Photo | null | undefined) {
  return photo ? { url: `/api/images/${photo.image}`, credit: photo.credit ?? null, link: photo.link ?? null, found: photo.found ?? false } : null;
}
export type PhotoView = ReturnType<typeof shown>;

/** A trip as it is read, with the exchange rates to its currency (FX-2). */
export type PricedTrip = Trip & { rates?: Rates };

/** What a price comes to in the trip's currency, only for a price in another. null when there is no rate. */
function converted(trip: PricedTrip, item: Priced, price: number | null | undefined): { converted?: string | null } {
  if (price === null || price === undefined || !isForeign(trip, item)) return {};
  return { converted: convert(trip, new Decimal(price), item)?.toFixed(2) ?? null };
}

/** How much dearer a saved version is now, only because of exchange rates (FX-6). */
function rateChange(trip: PricedTrip, plan: Plan & { saved_rates?: SavedRates }, now: Summary) {
  if (!plan.saved_rates) return null;
  const then = summarise({ ...trip, rates: fromSaved(plan.saved_rates) }, plan);
  if (now.unconverted || then.unconverted) return null;
  const amount = difference(now.cost.total, then.cost.total);
  return Number(amount) === 0 ? null : { amount, since: plan.saved_rates.date };
}
const ratesUsed = (summary: Summary) => (summary.rates ? { ...summary.rates, old: isOld(summary.rates.date, new Date()) } : null);

export const versionId = (trip: PricedTrip, label: string, version: number | 'draft') => `${trip.id}.${label}.${version}`;

/** What still has no figure, in words, so that an assistant can fill it in (AI-12). */
function missingFigures(plan: Plan, stops: { name: string; position: number; nights: number; nightly_rate: number | null; daily_spend_per_person?: number }[], legs: (Plan['legs'][number] & { number: number; from_name: string; to_name: string })[]) {
  if (!stops.length) return [];
  const missing: string[] = [];
  for (const stop of stops) {
    if (stop.nights && stop.nightly_rate === null) missing.push(`Nightly rate at ${stop.name} (stop ${stop.position})`);
  }
  for (const leg of legs) {
    const where = `${leg.from_name} to ${leg.to_name} (leg ${leg.number})`;
    if (!leg.segments.length) missing.push(`A way of getting from ${where}`);
    if (leg.price_per_person === null && !plan.tickets.some((t) => t.id === leg.ticket)) missing.push(`Price from ${where}`);
    if (leg.duration_minutes === null) missing.push(`Duration from ${where}`);
  }
  for (const ticket of plan.tickets) {
    if (ticket.price_per_person === null && plan.legs.some((l) => l.ticket === ticket.id)) missing.push(`Price of the ticket ${ticket.name}`);
  }
  const without = plan.daily_spend_per_person === null ? stops.filter((s) => s.nights && s.daily_spend_per_person === undefined) : [];
  if (without.length === stops.filter((s) => s.nights).length) missing.push(...(without.length ? ['Daily spend'] : []));
  else for (const stop of without) missing.push(`Daily spend at ${stop.name} (stop ${stop.position})`);
  return missing;
}

function dailySpendAt(trip: PricedTrip, plan: Plan, stop: Stop) {
  const own = stop.daily_spend_per_person !== undefined;
  const of = own ? stop : plan;
  const amount = of.daily_spend_per_person ?? null;
  return { own, amount, provenance: (own ? stop.provenance?.daily_spend_per_person : plan.daily_spend_provenance) ?? null, ...dailySpendPrice(of), ...converted(trip, dailySpendPrice(of), amount) };
}

/** How many blank prices the app could estimate (EST-3). */
function estimable(plan: Plan): number {
  const used = new Set(plan.legs.map((l) => l.ticket));
  return plan.stops.filter((s) => s.nights && s.nightly_rate === null).length
    + (plan.daily_spend_per_person === null ? plan.stops.filter((s) => s.nights && s.daily_spend_per_person === undefined).length : 0)
    + plan.legs.filter((l) => l.price_per_person === null && l.segments.length && !l.ticket).length
    + plan.tickets.filter((t) => t.price_per_person === null && used.has(t.id)).length;
}

export function planView(trip: PricedTrip, plan: Plan & { saved_rates?: SavedRates }) {
  const summary = summarise(trip, plan);
  const nameOf = (id: string) => trip.places.find((p) => p.id === id)?.name ?? (id || 'Home');
  const pairs = chain(trip.home, plan);
  const stops = plan.stops.map((stop, i) => {
    const dates = summary.stops?.[i];
    const activities = stopActivities(stop, dates?.arrive, addDays);
    return {
      ...stop,
      ...converted(trip, stop, stop.nightly_rate),
      /** What applies here: the stop's own, or the version's (EST-1). */
      daily_spend: dailySpendAt(trip, plan, stop),
      position: i + 1,
      name: nameOf(stop.place),
      photo: shown(trip.places.find((p) => p.id === stop.place)?.photo),
      arrive: dates?.arrive ?? null,
      depart: dates?.depart ?? null,
      days: activities ? {
        ...activities,
        /** Each with what its price comes to in the trip's currency (LIST-9). */
        list: activities.list.map((a) => ({ ...a, photo: shown(activityPhoto(trip, stop.place, a.name)?.photo), clip: activityClip(trip, stop.place, a.name)?.clip, ...converted(trip, a, a.price), cost: activityCost(trip, a)?.toFixed(2) ?? null })),
        words: dayWords(stop.nights, activities),
      } : null,
    };
  });
  const marked = journeys(trip.home, plan);
  const legs = plan.legs.map((leg, i) => {
    const [from, to] = pairs[i];
    const journey = marked.find((j) => i >= j.first && i <= j.last);
    return {
      ...leg,
      /** Where the journey highlight's photo is kept, and the photo (PIC-9). */
      ...(journey ? { highlight_place: journey.place, highlight_photo: shown(activityPhoto(trip, journey.place, journey.name)?.photo), highlight_clip: activityClip(trip, journey.place, journey.name)?.clip } : {}),
      ...converted(trip, leg, leg.price_per_person),
      number: i + 1,
      from,
      to,
      from_name: nameOf(from),
      to_name: nameOf(to),
      segments: leg.segments.map((g) => ({ ...g, from_name: nameOf(g.from), to_name: nameOf(g.to) })),
      transport: leg.option ?? null,
      shortlist: trip.shortlist
        .filter((o) => o.from === from && o.to === to)
        .map((o) => ({ ...o, ...converted(trip, o, o.price_per_person), segments: o.segments.map((g) => ({ ...g, from_name: nameOf(g.from), to_name: nameOf(g.to) })) })),
    };
  });
  const broken = new Set(brokenTickets(trip.home, plan).map((t) => t.id));
  const over = trip.length_limit_nights === null ? null : summary.nights_away - trip.length_limit_nights;
  return {
    summary,
    stops,
    legs,
    missing_figures: missingFigures(plan, stops, legs),
    estimable: estimable(plan),
    tickets: plan.tickets.map((t) => ({ ...t, ...converted(trip, t, t.price_per_person), legs: plan.legs.flatMap((l, i) => (l.ticket === t.id ? [i + 1] : [])), broken: broken.has(t.id) })),
    cost_items: plan.cost_items.map((c) => ({ ...c, ...converted(trip, c, c.amount) })),
    daily_spend_per_person: plan.daily_spend_per_person,
    daily_spend: { ...dailySpendPrice(plan), ...converted(trip, dailySpendPrice(plan), plan.daily_spend_per_person) },
    rates: ratesUsed(summary),
    rate_change: rateChange(trip, plan, summary),
    daily_spend_provenance: plan.daily_spend_provenance ?? null,
    leave_home_at: plan.leave_home_at ?? null,
    get_home_at: plan.get_home_at ?? null,
    stops_over: stopsOver(plan.stops),
    nights_over_limit: over,
  };
}
export type PlanView = ReturnType<typeof planView>;

export function optionView(trip: PricedTrip, option: Option) {
  const current = latest(option);
  const draft = option.draft;
  const base = draft?.base ? option.versions[draft.base - 1] : undefined;
  const view = planView(trip, draft ? draft.plan : current!);
  const before = base ? summarise(trip, base) : null;
  return {
    label: option.label,
    name: option.name,
    revision: option.revision,
    state: trip.chosen === null ? 'open' : trip.chosen === option.label ? 'chosen' : 'not chosen',
    versions: option.versions.map((v) => {
      const summary = summarise(trip, v);
      return {
      number: v.number,
      id: versionId(trip, option.label, v.number),
      reason: v.reason,
      saved_on: v.saved_on ?? null,
      summary,
      rate_change: rateChange(trip, v, summary),
    };
    }),
    has_draft: draft !== null,
    /** The plan on screen: the draft when there is one, otherwise the current version. */
    plan: view,
    plan_id: versionId(trip, option.label, draft ? 'draft' : current!.number),
    base: draft?.base ?? null,
    changes: (draft?.changes ?? []).map(({ actor, at, summary, conversation }) => ({
      actor, at, summary,
      from: trip.conversations.find((c) => c.id === conversation)?.title ?? null,
    })),
    difference: before
      ? {
          total: difference(view.summary.cost.total, before.cost.total),
          travel_minutes: view.summary.travel_minutes - before.travel_minutes,
          nights_away: view.summary.nights_away - before.nights_away,
          awake_minutes: view.summary.time.awake_minutes === null || before.time.awake_minutes === null ? null : view.summary.time.awake_minutes - before.time.awake_minutes,
          shares: view.summary.shares.map((s, i) => difference(s, before.shares[i])),
        }
      : null,
  };
}
export type OptionView = ReturnType<typeof optionView>;

export function tripView(trip: PricedTrip) {
  // A trip saved by an earlier version may still hold requests that were waiting to be confirmed.
  const { options, activity_photos, rates, ...rest } = trip as PricedTrip & { requests?: unknown };
  delete rest.requests;
  return {
    ...rest,
    /** Every currency there is a rate for, to choose from. */
    currencies: [trip.currency, ...Object.keys(rates ?? {}).sort()],
    /** Each plan has its activities' photos. Here, only which were chosen or removed. */
    activity_photos: activity_photos.map((a) => ({ place: a.place, activity: a.activity, photo: shown(a.photo) })),
    places: trip.places.map(({ photo, ...place }) => ({ ...place, photo: shown(photo) })),
    conversations: trip.conversations.map(({ text, ...c }) => ({ ...c, length: text.length })),
    options: options.map((o) => optionView(trip, o)),
  };
}
export type TripView = ReturnType<typeof tripView>;

export function tripSummary(trip: PricedTrip) {
  return {
    id: trip.id,
    name: trip.name,
    archived: trip.archived,
    currency: trip.currency,
    options: trip.options.map((option) => {
      const current = latest(option);
      const plan = current ?? option.draft!.plan;
      const summary = summarise(trip, plan);
      return {
        label: option.label,
        name: option.name,
        // Where it goes, in order: the places stayed at, not those passed through.
        places: plan.stops.filter((s) => s.nights > 0).map((s) => trip.places.find((p) => p.id === s.place)?.name ?? s.place),
        saved: Boolean(current),
        has_draft: option.draft !== null,
        nights_away: summary.nights_away,
        total: summary.cost.total,
        missing_prices: summary.missing_prices,
        unconverted: summary.unconverted,
        estimates: summary.estimates,
      };
    }),
  };
}
export type TripSummary = ReturnType<typeof tripSummary>;

/** A version's plan by its key within a trip, such as "A.2" or "A.draft". */
export function planByKey(trip: PricedTrip, key: string): { plan: Plan; title: string } {
  const [label, which] = key.split('.');
  const option = trip.options.find((o) => o.label === label);
  const plan = which === 'draft' ? option?.draft?.plan : option?.versions[Number(which) - 1];
  if (!option || !plan) throw new ActionError(`There is no version ${key}`, 404);
  return { plan, title: which === 'draft' ? `Option ${label}, draft` : `Option ${label}, version ${which}` };
}

export function comparison(trip: PricedTrip, keys: string[]) {
  if (keys.length < 2 || keys.length > 4) throw new ActionError('Compare two to four versions');
  const plans = keys.map((key) => ({ key, ...planByKey(trip, key) }));
  const compared = compare(trip, plans);
  // Each column's own departure date, with what is for and against it (VER-7, WHEN-14).
  return { ...compared, when: plans.map(({ plan }) => periodsView(trip, plan, []).periods[0] ?? null) };
}

export function versionMap(trip: PricedTrip, key: string, other?: string) {
  const { plan } = planByKey(trip, key);
  return other ? compareMapData(trip, plan, planByKey(trip, other).plan) : mapData(trip, plan);
}
export type Comparison = ReturnType<typeof comparison>;
