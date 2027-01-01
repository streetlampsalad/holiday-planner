// Looks and colour sets for a presentation (specs/0017). The colours themselves are in the design
// system; this says what there is to pick and which set suits where a trip goes.

export const LOOKS = [
  { id: 'poster', name: 'Travel poster' },
  { id: 'pass', name: 'Boarding pass' },
  { id: 'trailer', name: 'Movie trailer' },
  { id: 'postcards', name: 'Postcards' },
] as const;
export type Look = (typeof LOOKS)[number]['id'];
export const LOOK_IDS = LOOKS.map((l) => l.id) as [Look, ...Look[]];
export const DEFAULT_LOOK: Look = 'poster';

export const COLOUR_SETS = [
  { id: 'sunset', name: 'Pacific sunset' },
  { id: 'mountains', name: 'Rocky Mountains' },
  { id: 'city', name: 'City lights' },
  { id: 'island', name: 'Island' },
  { id: 'mediterranean', name: 'Mediterranean' },
  { id: 'desert', name: 'Desert road' },
  { id: 'blossom', name: 'Blossom' },
  { id: 'northern', name: 'Northern lights' },
] as const;
export type ColourSet = (typeof COLOUR_SETS)[number]['id'];
export const COLOUR_SET_IDS = COLOUR_SETS.map((c) => c.id) as [ColourSet, ...ColourSet[]];

/** A stop with nights, as the suggestion sees it. `month` is the month of arrival, 1 to 12. */
export interface SuggestionStop {
  lat: number;
  lon: number;
  nights: number;
  month: number | null;
}

const within = (value: number, from: number, to: number) => value >= from && value <= to;
const box = (s: SuggestionStop, lat: [number, number], lon: [number, number]) => within(s.lat, ...lat) && within(s.lon, ...lon);

/** The first set that fits a stop (LOOK-4). */
function setOf(stop: SuggestionStop): ColourSet {
  if (box(stop, [24, 46], [123, 146])) return 'blossom';
  if (within(stop.lat, -23.5, 23.5)) return 'island';
  if (stop.lat >= 60 || (stop.lat >= 40 && stop.month !== null && [12, 1, 2].includes(stop.month))) return 'northern';
  if (box(stop, [44, 60], [-128, -110])) return 'mountains';
  if (box(stop, [32, 44], [-125, -117])) return 'sunset';
  if (box(stop, [23.5, 42], [-117, -93]) || box(stop, [-30, -18], [120, 142])) return 'desert';
  if (box(stop, [30, 60], [-11, 35])) return 'mediterranean';
  return 'city';
}

/** The set with the most nights; of two that tie, the one reached first. */
export function suggestColours(stops: SuggestionStop[]): ColourSet {
  const nights = new Map<ColourSet, number>();
  for (const stop of stops) {
    if (!stop.nights) continue;
    const set = setOf(stop);
    nights.set(set, (nights.get(set) ?? 0) + stop.nights);
  }
  let best: ColourSet = 'city';
  let most = 0;
  // A map keeps the order in which the sets were first reached.
  nights.forEach((count, set) => { if (count > most) [best, most] = [set, count]; });
  return best;
}
