// The shapes of values the actions accept and the export file holds.
import { z } from 'zod';
import { COLOUR_SET_IDS, LOOK_IDS } from '../core/themes.ts';
import { DATE_KINDS, MODES, STYLES } from '../core/types.ts';

export const text = z.string().trim().min(1, 'cannot be empty').max(2000);
export const name = z.string().trim().min(1, 'cannot be empty').max(200);
export const money = z.number().min(0, 'must be 0 or more').max(1e9);
export const nights = z.number().int('must be a whole number').min(0, 'must be 0 or more').max(1000);
export const minutes = z.number().int('must be a whole number').min(0, 'must be 0 or more').max(100_000);
export const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be a time of day such as 11:00');
export const position = z.number().int().min(1, 'must be 1 or more');
export const halfDays = z.number().min(0, 'cannot be negative').max(1000).refine((d) => (d * 2) % 1 === 0, 'must be a multiple of 0.5');
export const split = z.array(z.number().min(0).max(100)).min(1);
export const currency = z.string().regex(/^[A-Z]{3}$/, 'must be a three letter code such as AUD');
export const isoDate = z.iso.date('must be a date such as 2026-05-14');
export const country = z.string().regex(/^[A-Z]{2}$/, 'must be a two letter code such as AU');
export const region = z.string().regex(/^[A-Z0-9-]{2,12}$/, 'must be a region code such as AU-VIC');
export const mode = z.enum(MODES);
export const lat = z.number().min(-90).max(90);
export const lon = z.number().min(-180).max(360);
export const segment = z.strictObject({ mode, from: name, to: name });
export const provenance = z.strictObject({
  basis: z.enum(['typed', 'sourced', 'estimate']).optional(),
  source: z.string().max(2000).optional(),
  checked_on: isoDate.optional(),
  made_by: z.literal('app').optional(),
});
export const figures = z.record(z.string(), provenance);
export const rate = z.number().positive('must be more than 0');

/** The currency a price is in, and a rate fixed for it (FX-1, FX-7). */
const priced = { currency: currency.optional(), rate_to_trip_currency: rate.optional() };
const payable = { ...priced, paid_total: money.optional() };

const ownDailySpend = { daily_spend_currency: currency.optional(), daily_spend_rate_to_trip_currency: rate.optional() };
export const style = z.enum(STYLES);

const note = z.strictObject({ text, author: z.enum(['user', 'assistant']) });
const activity = z.strictObject({
  name,
  days: halfDays,
  day: z.number().int().min(1).max(1000).nullish(),
  note: z.string().max(2000).optional(),
  link: z.string().max(2000).optional(),
  highlight: z.boolean().optional(),
  price: money.optional(),
  per_person: z.boolean().optional(),
  ...payable,
  split_percent: split.optional(),
  provenance: figures.optional(),
});
const legFields = {
  duration_minutes: minutes.nullable(),
  extra_minutes: minutes.optional(),
  price_per_person: money.nullable(),
  ...priced,
  segments: z.array(segment),
  split_percent: split.optional(),
  provenance: figures.optional(),
};
export const exportedLeg = z.strictObject({ ...legFields, highlight: name.optional(), transit_nights: nights, ticket: name.optional(), paid_total: payable.paid_total });
const stop = z.strictObject({
  place: name,
  nights,
  nightly_rate: money.nullable(),
  ...payable,
  daily_spend_per_person: money.optional(),
  ...ownDailySpend,
  daily_style: style.optional(),
  split_percent: split.optional(),
  provenance: figures.optional(),
  notes: z.array(note).optional(),
  activities: z.array(activity).optional(),
});
const ticket = z.strictObject({ id: name, name, price_per_person: money.nullable(), ...payable, split_percent: split.optional(), provenance: figures.optional() });
const costItem = z.strictObject({
  name,
  amount: money,
  ...payable,
  currency,
  per_person: z.boolean(),
  split_percent: split.optional(),
  provenance: figures.optional(),
});
const version = z.strictObject({
  number: position,
  reason: z.string().max(2000).nullable(),
  saved_on: isoDate.optional(),
  start_date: isoDate.optional(),
  saved_rates: z.strictObject({ date: isoDate, rates: z.record(currency, rate) }).optional(),
  daily_spend_per_person: money.nullable(),
  ...ownDailySpend,
  daily_spend_provenance: provenance.optional(),
  leave_home_at: clock.optional(),
  get_home_at: clock.optional(),
  tickets: z.array(ticket),
  cost_items: z.array(costItem),
  stops: z.array(stop),
  legs: z.array(exportedLeg),
});
/** Each kind of picture the app takes, by the bytes it starts with. */
const PICTURES = { 'image/jpeg': /^\xff\xd8\xff/, 'image/png': /^\x89PNG/, 'image/webp': /^RIFF[^]{4}WEBP/ };
export const mime = z.enum(['image/jpeg', 'image/png', 'image/webp'], 'must be a JPEG, PNG or WebP picture');
/** A kept video's id (specs/0016). */
export const clipId = z.string().regex(/^[0-9a-f]{32}$/, 'is not a clip');
export const base64 = z.base64().max(12_000_000, 'is too large: use a picture under 9 MB');
export const isPicture = (type: z.infer<typeof mime>, data: string) => PICTURES[type].test(Buffer.from(data.slice(0, 24), 'base64').toString('latin1'));
export const photo = z.strictObject({
  mime, data_base64: base64, credit: z.string().max(500).optional(), link: z.string().max(2000).optional(), found: z.boolean().optional(),
}).refine((p) => isPicture(p.mime, p.data_base64), 'is not a JPEG, PNG or WebP picture');
export const reaction = z.enum(['love', 'unsure', 'change']);
export const subject = z.strictObject({ kind: z.enum(['place', 'highlight', 'option', 'trip']), id: name.optional() })
  // A highlight is known only by its id: its place, a colon and its name (SHOW-21).
  .refine((on) => on.kind !== 'highlight' || /^[^:]+:./.test(on.id ?? ''), 'say which highlight, as its place id, a colon and its name');

const month = z.number().int().min(1).max(12);
const condition = z.strictObject({
  id: name, place: name, month,
  avg_high_c: z.number().optional(), avg_low_c: z.number().optional(), wet_days: z.number().min(0).max(31).optional(),
  crowds: z.enum(['quiet', 'moderate', 'busy']).optional(), cost: z.enum(['low', 'mid', 'high']).optional(),
  weather_level: z.enum(['ideal', 'fair', 'poor']).optional(),
  provenance: figures.optional(),
  weather_years: z.tuple([z.number().int(), z.number().int()]).optional(),
  crowds_from: z.strictObject({ region: name, year: z.number().int() }).optional(),
});
const themePark = z.strictObject({ id: name, name });
const datedEntry = z.strictObject({
  id: name, place: name, kind: z.enum(DATE_KINDS), name, from: isoDate, to: isoDate,
  about: name.optional(), wanted: z.boolean().optional(), park: themePark.optional(), provenance: provenance.optional(),
});

/** The import and export file (DATA-9). */
export const exported = z.strictObject({
  name,
  home: name.nullable(),
  currency,
  start_date: isoDate.nullable(),
  length_limit_nights: nights.nullable(),
  travellers: z.array(name).min(1).max(20),
  split_percent: split,
  places: z.array(z.strictObject({ id: name, name, lat, lon, photo: photo.nullable().optional(), country: country.optional(), school_region: region.optional(), statistical_region: region.optional() })),
  activity_photos: z.array(z.strictObject({ place: name, activity: name, photo: photo.nullable() })).optional(),
  options: z.array(z.strictObject({ label: z.string().regex(/^[A-Z]{1,2}$/), name, versions: z.array(version) })).min(1),
  shortlist: z.array(z.strictObject({ ...legFields, transit_nights: nights })).optional(),
  notes: z.array(note).optional(),
  chosen: z.string().optional(),
  look: z.enum(LOOK_IDS).optional(),
  colours: z.enum(COLOUR_SET_IDS).optional(),
  conditions: z.array(condition).optional(),
  dates: z.array(datedEntry).optional(),
  fares: z.array(z.strictObject({ id: name, month, price_per_person: money, provenance: figures.optional() })).optional(),
  holidays_checked: z.array(z.strictObject({ id: name, place: name, year: z.number().int(), school: z.enum(['found', 'no_source', 'no_region', 'failed']) })).optional(),
  parks: z.array(z.strictObject({
    id: name, place: name, park: themePark, checked_on: isoDate,
    days: z.array(z.strictObject({ date: isoDate, opens: z.string().optional(), closes: z.string().optional(), closed: z.boolean().optional(), event: z.string().optional() })),
  })).optional(),
  archived: z.boolean().optional(),
  conversations: z.array(z.strictObject({
    id: name, title: name, source_link: z.string().optional(), added_at: z.string(), text: z.string(),
    changes: z.array(z.strictObject({ at: z.string(), summary: z.string() })).optional(),
  })).optional(),
  feedback: z.array(z.strictObject({
    id: name, traveller: name, on: subject, reaction: reaction.optional(), note: z.string().optional(),
    version: z.string().optional(), at: z.string(), done: z.boolean().optional(),
  })).optional(),
});
export type Exported = z.infer<typeof exported>;

/** The first problem, naming where it is. */
export function firstProblem(error: z.ZodError): string {
  const issue = error.issues[0];
  const where = issue.path.reduce<string>((out, part) => (typeof part === 'number' ? `${out}[${part}]` : out ? `${out}.${String(part)}` : String(part)), '');
  return where ? `${where}: ${issue.message}` : issue.message;
}
