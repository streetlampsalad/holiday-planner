// The screens of a presentation (specs/0009, SHOW-2). The presentation draws only this.
import { shownFeedback } from '../core/feedback.ts';
import { stopActivities } from '../core/activities.ts';
import { activityPhoto } from '../core/photos.ts';
import { summarise } from '../core/calc.ts';
import { compare } from '../core/compare.ts';
import { mapData } from '../core/mapdata.ts';
import type { Feedback, Mode, Segment } from '../core/types.ts';
import { ActionError } from './errors.ts';
import { planByKey, versionId, type PricedTrip } from './views.ts';

interface Version {
  label: string;
  number: number;
}

/** A saved version of this trip from its id. A draft is not presented (SHOW-1). */
function saved(trip: PricedTrip, id: string): Version {
  const [tripId, label, which] = id.split('.');
  if (tripId !== trip.id) throw new ActionError('Only versions of the same trip can be compared');
  if (which === 'draft') throw new ActionError('A draft is not presented. Save it first.', 409);
  planByKey(trip, `${label}.${which}`);
  return { label, number: Number(which) };
}

export interface CoverScreen {
  screen: 'cover';
  name: string;
  start?: string;
  home_arrive?: string;
  nights_away: number;
  places: number;
}
export interface RouteScreen {
  screen: 'route';
  legs: Mode[][];
}
export interface StopScreen {
  screen: 'stop';
  number: number;
  place: string;
  nights: number;
  arrive?: string;
  depart?: string;
  travel_minutes: number | null;
  estimated?: boolean;
  segments: { mode: Mode; from: string; to: string }[];
  activities?: { name: string; days: number; photo?: { credit?: string } }[];
  free_days?: number;
}
export interface Figures {
  nights_away: number;
  travel_minutes: number;
  missing_durations: number;
  total?: string;
  shares?: string[];
  missing_prices?: number;
  /** Prices with no exchange rate, left out when there are none (FX-4). */
  unconverted?: number;
}
export interface NumbersScreen extends Figures {
  screen: 'numbers';
  estimated_durations?: number;
  estimates?: number;
}
export interface ComparisonScreen {
  screen: 'comparison';
  columns: (Figures & { title: string; name: string; reason: string | null })[];
  places: { place: string; differs: { nights: boolean; travel: boolean; activities: boolean }; cells: { nights: number | null; arrive: { from: string; modes: string[]; duration_minutes: number | null }[] }[] }[];
}
export interface WrapUpScreen {
  screen: 'wrap_up';
  feedback?: { traveller: string; about: string; reaction?: Feedback['reaction']; note?: string }[];
}
export type Screen = CoverScreen | RouteScreen | StopScreen | ComparisonScreen | NumbersScreen | WrapUpScreen;

export interface StoryChoices {
  /** Ids of other saved versions to compare with. */
  others?: string[];
  costs?: boolean;
}

export function story(trip: PricedTrip, id: string, { others = [], costs = true }: StoryChoices = {}) {
  if (others.length > 3) throw new ActionError('Compare with three other versions at most');
  const chosen = [id, ...others].map((each) => saved(trip, each));
  const option = trip.options.find((o) => o.label === chosen[0].label)!;
  const plan = option.versions[chosen[0].number - 1];
  const summary = summarise(trip, plan);
  const places = new Map(trip.places.map((p) => [p.id, p]));
  const nameOf = (place: string) => places.get(place)?.name ?? (place || 'Home');

  const stops: { place: string; lat: number; lon: number; photo?: { credit?: string } }[] = [];
  const stopScreens: StopScreen[] = [];
  let segments: Segment[] = [];
  let minutes: number | null = 0;
  let estimated = false;
  plan.stops.forEach((stop, i) => {
    // Everything since the previous stop with nights, through any places only passed (SHOW-4).
    const leg = plan.legs[i];
    segments = [...segments, ...leg.segments];
    minutes = minutes === null || leg.duration_minutes === null ? null : minutes + leg.duration_minutes;
    estimated ||= leg.provenance?.duration_minutes?.basis === 'estimate';
    if (!stop.nights) return;
    const dates = summary.stops?.[i];
    const activities = stopActivities(stop);
    const place = places.get(stop.place)!;
    stops.push({ place: place.id, lat: place.lat, lon: place.lon, ...(place.photo ? { photo: { credit: place.photo.credit } } : {}) });
    stopScreens.push({
      screen: 'stop',
      number: stopScreens.length + 1,
      place: place.name,
      nights: stop.nights,
      ...(dates ? { arrive: dates.arrive, depart: dates.depart } : {}),
      travel_minutes: minutes,
      ...(estimated ? { estimated: true } : {}),
      segments: segments.map((g) => ({ mode: g.mode, from: nameOf(g.from), to: nameOf(g.to) })),
      ...(activities
        ? {
            activities: activities.list.map(({ name, days }) => {
              const photo = activityPhoto(trip, stop.place, name)?.photo;
              return { name, days, ...(photo ? { photo: { credit: photo.credit } } : {}) };
            }),
            free_days: activities.free,
          }
        : {}),
    });
    [segments, minutes, estimated] = [[], 0, false];
  });

  const cover: CoverScreen = {
    screen: 'cover',
    name: trip.name,
    ...(trip.start_date ? { start: trip.start_date, home_arrive: summary.home_arrive } : {}),
    nights_away: summary.nights_away,
    places: stopScreens.length,
  };
  const route: RouteScreen = { screen: 'route', legs: plan.legs.map((leg) => leg.segments.map((g) => g.mode)) };
  const numbers: NumbersScreen = {
    screen: 'numbers',
    nights_away: summary.nights_away,
    travel_minutes: summary.travel_minutes,
    missing_durations: summary.missing_durations,
    ...(summary.estimated_durations ? { estimated_durations: summary.estimated_durations } : {}),
    ...(costs
      ? {
          total: summary.cost.total,
          shares: summary.shares,
          missing_prices: summary.missing_prices,
          ...(summary.unconverted ? { unconverted: summary.unconverted } : {}),
          ...(summary.estimates ? { estimates: summary.estimates } : {}),
        }
      : {}),
  };
  const open = shownFeedback(trip.feedback).filter((f) => !f.done);
  const about = (on: Feedback['on']) =>
    on.kind === 'place' ? nameOf(on.id!) : on.kind === 'option' ? (trip.options.find((o) => o.label === on.id)?.name ?? trip.name) : trip.name;
  const wrapUp: WrapUpScreen = {
    screen: 'wrap_up',
    ...(open.length ? { feedback: open.map((f) => ({ traveller: f.traveller, about: about(f.on), reaction: f.reaction, note: f.note })) } : {}),
  };

  return {
    version: versionId(trip, option.label, plan.number),
    option: option.name,
    currency: trip.currency,
    travellers: trip.travellers,
    /** So the app can say, before starting, that unsaved changes are not shown (SHOW-1). */
    has_draft: option.draft !== null,
    stops,
    map: mapData(trip, plan),
    screens: [cover, route, ...stopScreens, ...(others.length ? [comparisonScreen(trip, chosen, costs)] : []), numbers, wrapUp] as Screen[],
  };
}
export type Story = ReturnType<typeof story>;

/** The figures of VER-7, leaving out every money amount when costs are off. */
function comparisonScreen(trip: PricedTrip, chosen: Version[], costs: boolean): ComparisonScreen {
  const columns = chosen.map(({ label, number }) => {
    const key = `${label}.${number}`;
    return { key, ...planByKey(trip, key) };
  });
  const result = compare(trip, columns);
  return {
    screen: 'comparison',
    columns: result.columns.map((column, i) => {
      const { label, number } = chosen[i];
      const option = trip.options.find((o) => o.label === label)!;
      const s = column.summary;
      return {
        title: column.title,
        name: option.name,
        reason: option.versions[number - 1].reason,
        nights_away: s.nights_away,
        travel_minutes: s.travel_minutes,
        missing_durations: s.missing_durations,
        ...(costs ? { total: s.cost.total, shares: s.shares, missing_prices: s.missing_prices, ...(s.unconverted ? { unconverted: s.unconverted } : {}) } : {}),
      };
    }),
    places: result.places.map((row) => ({
      place: row.name,
      differs: row.differs,
      cells: row.cells.map((cell) => ({
        nights: cell.nights,
        arrive: cell.arrive.map(({ from, modes, duration_minutes }) => ({ from, modes, duration_minutes })),
      })),
    })),
  };
}
