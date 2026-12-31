// Monthly conditions, dated entries and flight prices, kept by hand or by an assistant
// (specs/0011). They belong to the trip and take effect at once.
import { z } from 'zod';
import { DATE_KINDS, type DatedEntry, type Fare, type MonthConditions, type Trip } from '../../core/types.ts';
import { fail } from '../errors.ts';
import { nextId } from '../exchange.ts';
import * as s from '../schemas.ts';
import { changeFigure, figure, getPlace, keepTyped, type Ctx } from './context.ts';
import type { TripAction } from './trip.ts';

function action<T extends z.ZodRawShape>(shape: T, run: (ctx: Ctx, trip: Trip, input: z.infer<z.ZodObject<T>>) => object | void): TripAction {
  return { input: z.strictObject(shape), run: run as TripAction['run'] };
}

const meta = { source: z.string().max(2000).optional(), checked_on: s.isoDate.optional() };
const placeId = s.name.describe('A place id, or "home"');
export const monthNumber = z.number().int().min(1, 'must be 1 to 12').max(12, 'must be 1 to 12');

export function placeIn(trip: Trip, id: string): string {
  if (id === 'home') return trip.home ?? fail('This trip has no home yet');
  return getPlace(trip, id).id;
}

export const MONTH_FIELDS = ['avg_high_c', 'avg_low_c', 'wet_days', 'crowds', 'cost', 'weather_level'] as const;
const FIELD_WORDS: Record<(typeof MONTH_FIELDS)[number], string> = {
  avg_high_c: 'the average high', avg_low_c: 'the average low', wet_days: 'the wet days', crowds: 'the crowd level', cost: 'the cost level', weather_level: 'the weather level',
};

/** The record for a place and month, made if there is none. */
export function monthRecord(trip: Trip, place: string, month: number): MonthConditions {
  const id = `${place}:${month}`;
  let record = trip.conditions?.find((c) => c.id === id);
  if (!record) (trip.conditions ??= []).push((record = { id, place, month }));
  return record;
}
export const dropEmptyMonths = (trip: Trip) => {
  if (trip.conditions) trip.conditions = trip.conditions.filter((c) => MONTH_FIELDS.some((f) => c[f] !== undefined));
};

/** The same entry again, so that asking twice adds nothing twice (WHEN-6). */
export const sameEntry = (a: Omit<DatedEntry, 'id'>, b: Omit<DatedEntry, 'id'>) =>
  a.place === b.place && a.kind === b.kind && a.name === b.name && a.from === b.from && a.to === b.to;
export function addEntry(trip: Trip, entry: Omit<DatedEntry, 'id'>): DatedEntry {
  const dates = (trip.dates ??= []);
  const added = { id: nextId('d', dates), ...entry };
  dates.push(added);
  return added;
}

function checkEntry(entry: Omit<DatedEntry, 'id'>) {
  if (entry.to < entry.from) fail('The last day is before the first');
  if (entry.wanted && entry.kind !== 'event') fail('Only an event can be one you want to be there for');
}

const entryShape = {
  place: placeId,
  kind: z.enum(DATE_KINDS),
  name: s.name,
  from: s.isoDate,
  to: s.isoDate.optional(),
  about: s.name.nullable().optional(),
  wanted: z.boolean().optional(),
  ...meta,
};

const findEntry = (trip: Trip, id: string) => trip.dates?.find((d) => d.id === id) ?? fail(`There is no dated entry ${id}`);
const findFare = (trip: Trip, month: number) => trip.fares?.find((f) => f.month === month);

export const conditionActions: Record<string, TripAction> = {
  'conditions.set_month': action({
    place: placeId,
    month: monthNumber,
    avg_high_c: z.number().min(-90).max(60).nullable().optional(),
    avg_low_c: z.number().min(-90).max(60).nullable().optional(),
    wet_days: z.number().min(0).max(31).nullable().optional(),
    crowds: z.enum(['quiet', 'moderate', 'busy']).nullable().optional(),
    cost: z.enum(['low', 'mid', 'high']).nullable().optional(),
    weather_level: z.enum(['ideal', 'fair', 'poor']).nullable().optional(),
    ...meta,
  }, (ctx, trip, input) => {
    const record = monthRecord(trip, placeIn(trip, input.place), input.month);
    for (const field of MONTH_FIELDS) {
      if (input[field] === undefined) continue;
      const value = input[field] ?? undefined;
      const before = record[field];
      changeFigure(ctx, record, field, value as never, input);
      if (value === undefined) delete record[field];
      if (before !== value) {
        if (field === 'crowds') delete record.crowds_from;
        if (field === 'avg_high_c' || field === 'avg_low_c' || field === 'wet_days') delete record.weather_years;
      }
    }
    dropEmptyMonths(trip);
  }),
  'conditions.clear_month': action({ place: placeId, month: monthNumber }, (ctx, trip, input) => {
    const place = placeIn(trip, input.place);
    const record = trip.conditions?.find((c) => c.place === place && c.month === input.month) ?? fail('Nothing is filled in for that month');
    for (const field of MONTH_FIELDS) keepTyped(ctx, record.provenance?.[field], record[field], record[field] !== undefined, FIELD_WORDS[field]);
    trip.conditions = trip.conditions!.filter((c) => c !== record);
  }),

  'conditions.add_date': action(entryShape, (ctx, trip, input) => {
    const { source, checked_on, place, to, about, wanted, ...rest } = input;
    const entry: Omit<DatedEntry, 'id'> = {
      ...rest, place: placeIn(trip, place), to: to ?? rest.from,
      ...(about ? { about } : {}), ...(wanted ? { wanted } : {}),
    };
    checkEntry(entry);
    const provenance = figure(ctx, undefined, { source, checked_on });
    const same = trip.dates?.find((d) => sameEntry(d, entry));
    if (same) return { date: same.id, summary: 'Nothing changed' };
    return { date: addEntry(trip, { ...entry, ...(provenance ? { provenance } : {}) }).id };
  }),
  'conditions.update_date': action({ date: s.name, ...z.strictObject(entryShape).partial().shape }, (ctx, trip, input) => {
    const entry = findEntry(trip, input.date);
    const before = JSON.stringify(entry);
    if (input.place) entry.place = placeIn(trip, input.place);
    for (const key of ['kind', 'name', 'from', 'to'] as const) if (input[key] !== undefined) Object.assign(entry, { [key]: input[key] });
    if (input.about !== undefined) {
      if (input.about) entry.about = input.about;
      else delete entry.about;
    }
    if (input.wanted !== undefined) {
      if (input.wanted) entry.wanted = true;
      else delete entry.wanted;
    }
    checkEntry(entry);
    if (before === JSON.stringify(entry) && input.source === undefined && input.checked_on === undefined) return;
    const provenance = figure(ctx, entry.provenance, input);
    if (provenance) entry.provenance = provenance;
    else delete entry.provenance;
  }),
  'conditions.remove_date': action({ date: s.name }, (_ctx, trip, input) => {
    const entry = findEntry(trip, input.date);
    trip.dates = trip.dates!.filter((d) => d !== entry);
  }),

  'conditions.set_fare': action({ month: monthNumber, price_per_person: s.money, ...meta }, (ctx, trip, input) => {
    let fare: Fare | undefined = findFare(trip, input.month);
    if (!fare) (trip.fares ??= []).push((fare = { id: `m${input.month}`, month: input.month, price_per_person: undefined as never }));
    changeFigure(ctx, fare, 'price_per_person', input.price_per_person, input);
  }),
  'conditions.remove_fare': action({ month: monthNumber }, (ctx, trip, input) => {
    const fare = findFare(trip, input.month) ?? fail('There is no flight price for that month');
    keepTyped(ctx, fare.provenance?.price_per_person, fare.price_per_person, true, 'the flight price');
    trip.fares = trip.fares!.filter((f) => f !== fare);
  }),
};
