import { z } from 'zod';
import type { Actor, Figures, Place, Plan, Provenance, Trip } from '../../core/types.ts';
import { fail } from '../errors.ts';
import { lat, lon, name } from '../schemas.ts';

export interface Ctx {
  actor: Actor;
  request_id?: string;
  conversation?: string;
  now: Date;
}

export const placeRef = z.union([name, z.strictObject({ name, lat, lon })]).describe('A place id, or a new place with its position');
export type PlaceRef = z.infer<typeof placeRef>;

const slug = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'place';

export function addPlace(trip: Trip, place: Omit<Place, 'id'> & { id?: string }): string {
  let id = place.id ?? slug(place.name);
  if (place.id && trip.places.some((p) => p.id === place.id)) fail(`There is already a place with the id ${place.id}`);
  for (let n = 2; trip.places.some((p) => p.id === id); n += 1) id = `${slug(place.name)}-${n}`;
  trip.places.push({ ...place, id });
  return id;
}

export function getPlace(trip: Trip, id: string): Place {
  return trip.places.find((p) => p.id === id) ?? fail(`There is no place ${id} in this trip`);
}

export function resolvePlace(trip: Trip, ref: PlaceRef): string {
  if (typeof ref === 'string') return getPlace(trip, ref).id;
  const same = trip.places.find((p) => p.name === ref.name && Math.abs(p.lat - ref.lat) < 0.01 && Math.abs(p.lon - ref.lon) < 0.01);
  return same ? same.id : addPlace(trip, ref);
}

/** An item addressed by its position, counting from 1. */
export function at<T>(list: T[], position: number, what: string): T {
  return list[position - 1] ?? fail(`There is no ${what} ${position}`);
}

export function getOption(trip: Trip, label: string) {
  return trip.options.find((o) => o.label === label) ?? fail(`There is no option ${label}`);
}

export interface Meta {
  source?: string;
  checked_on?: string;
}

/**
 * Records where a figure came from (DATA-10). The assistant's figure is sourced with a link and an
 * estimate without one. A person setting a figure confirms it.
 */
export function figure(ctx: Ctx, current: Provenance | undefined, meta: Meta): Provenance | undefined {
  const source = meta.source ?? (ctx.actor === 'user' ? current?.source : undefined);
  const checked_on = meta.checked_on ?? (ctx.actor === 'user' ? current?.checked_on : undefined);
  const extra = { ...(source ? { source } : {}), ...(checked_on ? { checked_on } : {}) };
  if (ctx.actor === 'assistant') return { basis: source && /^https?:\/\//.test(source) ? 'sourced' : 'estimate', ...extra };
  return Object.keys(extra).length ? extra : undefined;
}

export function setFigure(ctx: Ctx, target: { provenance?: Figures }, field: string, value: unknown, meta: Meta = {}): void {
  const figures: Figures = { ...target.provenance };
  const next = value === null || value === undefined ? undefined : figure(ctx, figures[field], meta);
  if (next) figures[field] = next;
  else delete figures[field];
  if (Object.keys(figures).length) target.provenance = figures;
  else delete target.provenance;
}

export function setDailySpend(ctx: Ctx, plan: Plan, amount: number | null, meta: Meta): void {
  plan.daily_spend_per_person = amount;
  const next = amount === null ? undefined : figure(ctx, plan.daily_spend_provenance, meta);
  if (next) plan.daily_spend_provenance = next;
  else delete plan.daily_spend_provenance;
}
