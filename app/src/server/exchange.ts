// Import and export of a whole trip (DATA-9). Drafts are not exported.
import { splitProblem } from '../core/calc.ts';
import { chain } from '../core/chain.ts';
import { clone, emptyPlan, type Actor, type Figures, type Leg, type Photo, type TransportOption, type Trip, type Version } from '../core/types.ts';
import { fail } from './errors.ts';
import { exported, firstProblem, type Exported } from './schemas.ts';

type Values = Omit<TransportOption, 'id' | 'from' | 'to'>;

/** The parts of a leg that belong to the transport it chose, in a fixed order for comparing. */
export function transportValues(leg: Leg | TransportOption | Values): Values {
  return clone({
    transit_nights: leg.transit_nights,
    duration_minutes: leg.duration_minutes,
    ...(leg.extra_minutes === undefined ? {} : { extra_minutes: leg.extra_minutes }),
    price_per_person: leg.price_per_person,
    ...(leg.currency ? { currency: leg.currency } : {}),
    ...(leg.rate_to_trip_currency ? { rate_to_trip_currency: leg.rate_to_trip_currency } : {}),
    segments: leg.segments.map((s) => ({ mode: s.mode, from: s.from, to: s.to })),
    ...(leg.split_percent ? { split_percent: leg.split_percent } : {}),
    ...(leg.provenance ? { provenance: leg.provenance } : {}),
  });
}
export const sameTransport = (a: Leg | TransportOption, b: Leg | TransportOption) => JSON.stringify(transportValues(a)) === JSON.stringify(transportValues(b));

/** Extra time is a part of the door-to-door time (TIME-4). */
export function extraProblem({ duration_minutes, extra_minutes }: Pick<Leg, 'duration_minutes' | 'extra_minutes'>): string | null {
  if (extra_minutes === undefined) return null;
  if (duration_minutes === null) return 'Extra time needs a door-to-door time';
  return extra_minutes > duration_minutes ? 'Extra time is part of the door-to-door time, so it cannot be longer' : null;
}

export const nextId = (prefix: string, taken: { id?: string }[]) => {
  let n = taken.length + 1;
  while (taken.some((t) => t.id === `${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
};

/** An assistant cannot bring in a figure as typed (DATA-10). */
function unconfirmed(figures: Figures | undefined, fields: Record<string, unknown>): Figures | undefined {
  const out: Figures = { ...figures };
  for (const [field, value] of Object.entries(fields)) {
    if (value === null || value === undefined) continue;
    const source = out[field]?.source;
    out[field] = { ...out[field], basis: source && /^https?:\/\//.test(source) ? 'sourced' : 'estimate' };
  }
  return Object.keys(out).length ? out : undefined;
}

export function importTrip(id: string, data: unknown, actor: Actor, name?: string): Trip {
  const parsed = exported.safeParse(data);
  if (!parsed.success) fail(`The file is not a trip: ${firstProblem(parsed.error!)}`);
  const file = clone(parsed.data!) as Exported;
  const bad = (where: string, why: string) => fail(`The file is not a trip: ${where}: ${why}`);
  const travellers = file.travellers.length;
  const badSplit = (where: string, split?: number[]) => {
    const problem = split ? splitProblem(split, travellers) : null;
    if (problem) bad(where, problem);
  };

  badSplit('split_percent', file.split_percent);
  const places = new Set(file.places.map((p) => p.id));
  if (places.size !== file.places.length) bad('places', 'two places share an id');
  (file.activity_photos ?? []).forEach((a, i) => { if (!places.has(a.place)) bad(`activity_photos[${i}]`, `unknown place ${a.place}`); });
  if (file.home && !places.has(file.home)) bad('home', `unknown place ${file.home}`);
  if (new Set(file.options.map((o) => o.label)).size !== file.options.length) bad('options', 'two options share a label');
  if (file.chosen && !file.options.some((o) => o.label === file.chosen)) bad('chosen', `there is no option ${file.chosen}`);

  const shortlist: TransportOption[] = [];
  const shortlisted = (leg: Leg): string => {
    const [from, to] = [leg.segments[0].from, leg.segments[leg.segments.length - 1].to];
    const found = shortlist.find((o) => sameTransport(o, leg));
    if (found) return found.id;
    const option = { id: nextId('t', shortlist), from, to, ...transportValues(leg) };
    shortlist.push(option);
    return option.id;
  };
  const checkSegments = (where: string, leg: Leg) => {
    leg.segments.forEach((segment, i) => {
      if (!places.has(segment.from) || !places.has(segment.to)) bad(where, `unknown place in a segment`);
      if (i && leg.segments[i - 1].to !== segment.from) bad(where, 'segments do not join');
    });
    badSplit(where, leg.split_percent);
    const extra = extraProblem(leg);
    if (extra) bad(where, extra);
    for (const value of [leg.duration_minutes, leg.price_per_person]) if (value !== null && leg.segments.length === 0) bad(where, 'has figures but no segments');
  };

  const options = file.options.map((option, o) => {
    const versions = option.versions.map((source, v) => {
      const at = `options[${o}].versions[${v}]`;
      const version = source as Version;
      if (version.number !== v + 1) bad(`${at}.number`, `should be ${v + 1}`);
      if (version.legs.length !== version.stops.length + 1) bad(`${at}.legs`, 'there must be one more leg than stops');
      version.stops.forEach((stop, i) => {
        if (!places.has(stop.place)) bad(`${at}.stops[${i}]`, `unknown place ${stop.place}`);
        badSplit(`${at}.stops[${i}]`, stop.split_percent);
        stop.activities?.forEach((a, j) => {
          const where = `${at}.stops[${i}].activities[${j}]`;
          badSplit(where, a.split_percent);
        });
      });
      version.tickets.forEach((t, i) => badSplit(`${at}.tickets[${i}]`, t.split_percent));
      version.cost_items.forEach((c, i) => {
        badSplit(`${at}.cost_items[${i}]`, c.split_percent);
      });
      const pairs = chain(file.home, version);
      version.legs.forEach((leg, i) => {
        const where = `${at}.legs[${i}]`;
        checkSegments(where, leg);
        if (leg.segments.length && (leg.segments[0].from !== pairs[i][0] || leg.segments.at(-1)!.to !== pairs[i][1])) {
          bad(where, `segments do not join ${pairs[i][0]} to ${pairs[i][1]}`);
        }
        if (leg.ticket && !version.tickets.some((t) => t.id === leg.ticket)) bad(where, `unknown ticket ${leg.ticket}`);
      });
      if (actor === 'assistant') assistantFigures(version);
      for (const ticket of version.tickets) ticket.pairs = pairs.filter((_, i) => version.legs[i].ticket === ticket.id);
      version.legs.forEach((leg) => {
        if (leg.segments.length) leg.option = shortlisted(leg);
      });
      return version;
    });
    // Drafts are not exported, so an option never saved comes back as an empty draft.
    const draft = versions.length ? null : { base: null, plan: emptyPlan(), changes: [] };
    return { label: option.label, name: option.name, revision: 0, versions, draft };
  });
  (file.shortlist ?? []).forEach((entry, i) => {
    const leg = entry as Leg;
    checkSegments(`shortlist[${i}]`, leg);
    if (!leg.segments.length) bad(`shortlist[${i}]`, 'needs a segment');
    if (actor === 'assistant') leg.provenance = unconfirmed(leg.provenance, { price_per_person: leg.price_per_person, duration_minutes: leg.duration_minutes });
    shortlisted(leg);
  });

  return {
    id,
    name: name ?? file.name,
    archived: file.archived ?? false,
    home: file.home,
    currency: file.currency,
    start_date: file.start_date,
    length_limit_nights: file.length_limit_nights,
    travellers: file.travellers,
    split_percent: file.split_percent,
    places: file.places,
    notes: (file.notes ?? []).map((n) => (actor === 'assistant' ? { ...n, author: actor } : n)),
    shortlist,
    options,
    chosen: file.chosen ?? null,
    ...(file.look ? { look: file.look } : {}),
    ...(file.colours ? { colours: file.colours } : {}),
    conversations: file.conversations ?? [],
    feedback: file.feedback ?? [],
    activity_photos: file.activity_photos ?? [],
    ...whenFrom(file, places, actor, bad),
  };
}

/** Conditions, dated entries, flight prices and what was looked up (specs/0011). */
function whenFrom(file: Exported, places: Set<string>, actor: Actor, bad: (where: string, why: string) => never): Pick<Trip, 'conditions' | 'dates' | 'fares' | 'holidays_checked' | 'parks'> {
  for (const key of ['conditions', 'dates', 'holidays_checked', 'parks'] as const) {
    file[key]?.forEach((item, i) => {
      if (!places.has(item.place)) bad(`${key}[${i}]`, `unknown place ${item.place}`);
    });
  }
  file.dates?.forEach((entry, i) => {
    if (entry.to < entry.from) bad(`dates[${i}]`, 'the last day is before the first');
  });
  if (actor === 'assistant') {
    for (const c of file.conditions ?? []) c.provenance = unconfirmed(c.provenance, { avg_high_c: c.avg_high_c, avg_low_c: c.avg_low_c, wet_days: c.wet_days, crowds: c.crowds, cost: c.cost, weather_level: c.weather_level });
    for (const f of file.fares ?? []) f.provenance = unconfirmed(f.provenance, { price_per_person: f.price_per_person });
    for (const d of file.dates ?? []) d.provenance = { ...d.provenance, basis: d.provenance?.source && /^https?:\/\//.test(d.provenance.source) ? 'sourced' : 'estimate' };
  }
  return {
    ...(file.conditions?.length ? { conditions: file.conditions } : {}),
    ...(file.dates?.length ? { dates: file.dates } : {}),
    ...(file.fares?.length ? { fares: file.fares } : {}),
    ...(file.holidays_checked?.length ? { holidays_checked: file.holidays_checked } : {}),
    ...(file.parks?.length ? { parks: file.parks } : {}),
  };
}

function assistantFigures(version: Version) {
  for (const stop of version.stops) {
    stop.provenance = unconfirmed(stop.provenance, { nightly_rate: stop.nightly_rate, daily_spend_per_person: stop.daily_spend_per_person, paid_total: stop.paid_total });
    for (const item of stop.activities ?? []) item.provenance = unconfirmed(item.provenance, { days: item.days, price: item.price, paid_total: item.paid_total });
    for (const note of stop.notes ?? []) note.author = 'assistant';
  }
  for (const leg of version.legs) leg.provenance = unconfirmed(leg.provenance, { price_per_person: leg.price_per_person, duration_minutes: leg.duration_minutes, paid_total: leg.paid_total });
  for (const t of version.tickets) t.provenance = unconfirmed(t.provenance, { price_per_person: t.price_per_person, paid_total: t.paid_total });
  for (const c of version.cost_items) c.provenance = unconfirmed(c.provenance, { amount: c.amount, paid_total: c.paid_total });
  if (version.daily_spend_per_person !== null) {
    version.daily_spend_provenance = unconfirmed(version.daily_spend_provenance ? { amount: version.daily_spend_provenance } : undefined, { amount: version.daily_spend_per_person })?.amount;
  }
}

/** Removes empty and internal fields, leaving the file format. */
export function exportTrip(trip: Trip, image: (id: string) => Buffer | undefined): Exported {
  /** With the picture itself, so that the file is complete. Larger copies are fetched again (PIC-8). */
  const whole = (photo: Photo) => {
    const { image: id, ...rest } = photo;
    delete rest.larger;
    return { ...rest, data_base64: photo.data_base64 ?? image(id!)?.toString('base64') };
  };
  const used = trip.options.flatMap((o) => o.versions.flatMap((v) => v.legs));
  const spare = trip.shortlist.filter((entry) => !used.some((leg) => sameTransport(leg, entry)));
  const options = trip.options.map((option) => ({
    label: option.label,
    name: option.name,
    versions: option.versions.map((source) => {
      const version = clone(source);
      for (const leg of version.legs) delete leg.option;
      for (const ticket of version.tickets) delete ticket.pairs;
      for (const stop of version.stops) {
        if (!stop.notes?.length) delete stop.notes;
        if (!stop.activities?.length) delete stop.activities;
        for (const item of stop.activities ?? []) if (!item.day) delete item.day;
      }
      return version;
    }),
  }));
  return clone({
    name: trip.name,
    home: trip.home,
    currency: trip.currency,
    start_date: trip.start_date,
    length_limit_nights: trip.length_limit_nights,
    travellers: trip.travellers,
    split_percent: trip.split_percent,
    places: trip.places.map((p) => (p.photo ? { ...p, photo: whole(p.photo) } : p)),
    options,
    ...(spare.length ? { shortlist: spare.map(transportValues) } : {}),
    ...(trip.notes.length ? { notes: trip.notes } : {}),
    ...(trip.chosen ? { chosen: trip.chosen } : {}),
    ...(trip.look ? { look: trip.look } : {}),
    ...(trip.colours ? { colours: trip.colours } : {}),
    ...(trip.archived ? { archived: true } : {}),
    ...(trip.conversations.length ? { conversations: trip.conversations } : {}),
    ...(trip.feedback.length ? { feedback: trip.feedback } : {}),
    ...(trip.conditions?.length ? { conditions: trip.conditions } : {}),
    ...(trip.dates?.length ? { dates: trip.dates } : {}),
    ...(trip.fares?.length ? { fares: trip.fares } : {}),
    ...(trip.holidays_checked?.length ? { holidays_checked: trip.holidays_checked } : {}),
    ...(trip.parks?.length ? { parks: trip.parks } : {}),
    ...(trip.activity_photos.length ? { activity_photos: trip.activity_photos.map((a) => ({ ...a, photo: a.photo && whole(a.photo) })) } : {}),
  }) as Exported;
}
