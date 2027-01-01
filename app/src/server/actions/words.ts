// What a change to the trip itself did, in words: for the list of what can be put back (specs/0007,
// AI-11) and the list kept with a conversation (AI-7). Draft changes describe themselves.
import { COLOUR_SETS, DEFAULT_LOOK, LOOKS } from '../../core/themes.ts';
import type { TransportOption, Trip } from '../../core/types.ts';

type Input = Record<string, unknown>;

/** The changes the next undo would step back (ACT-4). */
export function undone(trip: Trip, label: unknown) {
  const changes = trip.options.find((o) => o.label === label)?.draft?.changes ?? [];
  const last = changes.at(-1);
  if (!last) return [];
  let from = changes.length - 1;
  while (last.request_id && changes[from - 1]?.request_id === last.request_id) from -= 1;
  return changes.slice(from);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const quote = (text: string) => `“${text.length > 80 ? `${text.slice(0, 80)}…` : text}”`;
const nameIn = (list: readonly { id: string; name: string }[], id: unknown) => list.find((item) => item.id === id)?.name ?? '';

const shown = (value: unknown): string => {
  if (value === null || value === undefined || value === '') return 'nothing';
  if (Array.isArray(value)) return value.join(', ');
  return String(value);
};

/** What an action did, naming what was there before it ran. */
export function describe(trip: Trip, action: string, input: Input): string {
  const placeName = (id: unknown) => trip.places.find((p) => p.id === id)?.name ?? (id === null || id === '' ? 'Home' : String(id));
  const placeOf = (ref: unknown) => (ref === null ? 'nothing' : typeof ref === 'string' ? placeName(ref) : (ref as { name: string }).name);
  const option = trip.options.find((o) => o.label === input.option);
  const transport = trip.shortlist.find((o) => o.id === input.transport);
  const route = (o?: Pick<TransportOption, 'segments'>) =>
    o?.segments.length ? `${o.segments.map((s) => s.mode).join(' then ')} from ${placeName(o.segments[0].from)} to ${placeName(o.segments.at(-1)!.to)}` : 'way of getting there';
  const price = (amount: number | null | undefined, currency = trip.currency) => (amount === null || amount === undefined ? 'no price' : `${amount} ${currency} each`);
  const minutes = (m: number | null | undefined) => (m === null || m === undefined ? 'no duration' : `${m} minutes`);
  /** "name from x to y" for each field given. */
  const changes = (fields: [string, string, string][]) => fields.map(([what, from, to]) => `${what} from ${from} to ${to}`).join(', ');
  const given = (keys: string[]) => keys.filter((k) => input[k] !== undefined);
  const note = () => trip.notes[(input.note as number) - 1]?.text ?? '';
  const conversation = () => trip.conversations.find((c) => c.id === input.conversation)?.title ?? '';
  const feedback = () => {
    const found = trip.feedback.find((f) => f.id === input.feedback);
    return found ? `${found.traveller}'s comment ${quote(found.note ?? found.reaction ?? '')}` : 'a comment';
  };

  switch (action) {
    case 'trip.update': {
      const current: Record<string, () => [string, string]> = {
        name: () => [trip.name, shown(input.name)],
        home: () => [trip.home === null ? 'nothing' : placeName(trip.home), placeOf(input.home)],
        currency: () => [trip.currency, shown(input.currency)],
        start_date: () => [shown(trip.start_date), shown(input.start_date)],
        length_limit_nights: () => [shown(trip.length_limit_nights), shown(input.length_limit_nights)],
        travellers: () => [shown(trip.travellers), shown(input.travellers)],
        split_percent: () => [trip.split_percent.join('/'), (input.split_percent as number[] | undefined)?.join('/') ?? ''],
        look: () => [nameIn(LOOKS, trip.look ?? DEFAULT_LOOK), nameIn(LOOKS, input.look)],
        colours: () => [nameIn(COLOUR_SETS, trip.colours) || 'the suggested set', nameIn(COLOUR_SETS, input.colours) || 'the suggested set'],
      };
      return `Changed the trip's ${changes(given(Object.keys(current)).map((k) => [k.replaceAll('_', ' '), ...current[k]()]))}`;
    }
    case 'trip.archive': return `Archived the trip ${quote(trip.name)}`;
    case 'trip.restore': return `Brought back the trip ${quote(trip.name)} from the archive`;
    case 'trip.delete': return `Deleted the trip ${quote(trip.name)} and all its versions`;
    case 'place.add': return `Added the place ${shown(input.name)}`;
    case 'place.update': {
      const place = trip.places.find((p) => p.id === input.place);
      const words: Record<string, string> = { name: 'name', lat: 'latitude', lon: 'longitude', country: 'country', school_region: 'school holiday region', statistical_region: 'statistical region' };
      const fields = given(Object.keys(words)).map((k): [string, string, string] => [words[k], shown(place?.[k as 'name']), shown(input[k])]);
      return `Changed ${placeName(input.place)}: ${changes(fields)}`;
    }
    case 'place.remove': return `Removed the place ${placeName(input.place)}`;
    case 'place.set_photo': return `${trip.places.find((p) => p.id === input.place)?.photo ? 'Replaced' : 'Added'} the photo of ${placeName(input.place)}`;
    case 'place.remove_photo': return `Removed the photo of ${placeName(input.place)}`;
    case 'activity.set_photo': return `Set the photo of ${quote(String(input.activity))} at ${placeName(input.place)}`;
    case 'activity.remove_photo': return `Removed the photo of ${quote(String(input.activity))} at ${placeName(input.place)}`;
    case 'activity.set_clip': return `Set the clip of ${quote(String(input.activity))} at ${placeName(input.place)}`;
    case 'activity.remove_clip': return `Removed the clip of ${quote(String(input.activity))} at ${placeName(input.place)}`;
    case 'transport.add': return `Added a ${route(input as unknown as TransportOption)}`;
    case 'transport.update': {
      const fields: [string, string, string][] = [];
      if (input.price_per_person !== undefined || input.currency !== undefined) {
        const next = input.price_per_person === undefined ? transport?.price_per_person : (input.price_per_person as number | null);
        fields.push(['price', price(transport?.price_per_person, transport?.currency), price(next, (input.currency as string | undefined) ?? transport?.currency)]);
      }
      if (input.rate_to_trip_currency !== undefined) fields.push(['fixed rate', shown(transport?.rate_to_trip_currency), shown(input.rate_to_trip_currency)]);
      if (input.duration_minutes !== undefined) fields.push(['duration', minutes(transport?.duration_minutes), minutes(input.duration_minutes as number | null)]);
      if (input.extra_minutes !== undefined) fields.push(['extra time', shown(transport?.extra_minutes ?? null), shown(input.extra_minutes)]);
      if (input.segments !== undefined) fields.push(['route', route(transport), route(input as unknown as TransportOption)]);
      if (input.transit_nights !== undefined) fields.push(['nights on the way', shown(transport?.transit_nights), shown(input.transit_nights)]);
      if (input.split_percent !== undefined) fields.push(['split', shown(transport?.split_percent), shown(input.split_percent)]);
      if (input.source !== undefined) fields.push(['source', shown(transport?.provenance?.price_per_person?.source), shown(input.source)]);
      return `Changed the ${route(transport)}: ${changes(fields)}`;
    }
    case 'transport.remove': return `Removed the ${route(transport)} (${price(transport?.price_per_person, transport?.currency)}, ${minutes(transport?.duration_minutes)})`;
    case 'note.add': return `Added the trip note ${quote(String(input.text))}`;
    case 'note.update': return `Changed the trip note ${quote(note())} to ${quote(String(input.text))}`;
    case 'note.remove': return `Removed the trip note ${quote(note())}`;
    case 'conditions.set_month': case 'conditions.clear_month': {
      const month = MONTHS[(input.month as number) - 1];
      const at = placeName(input.place === 'home' ? trip.home : input.place);
      return action === 'conditions.clear_month' ? `Cleared what was known about ${at} in ${month}` : `Changed what is known about ${at} in ${month}`;
    }
    case 'conditions.add_date': return `Added ${quote(String(input.name))}`;
    case 'conditions.update_date': case 'conditions.remove_date': {
      const entry = trip.dates?.find((d) => d.id === input.date);
      return `${action === 'conditions.remove_date' ? 'Removed' : 'Changed'} ${quote(entry?.name ?? '')}${entry ? ` at ${placeName(entry.place)}, ${entry.from}` : ''}`;
    }
    case 'conditions.set_fare': case 'conditions.remove_fare': {
      const fare = trip.fares?.find((f) => f.month === input.month);
      const month = MONTHS[(input.month as number) - 1];
      return action === 'conditions.remove_fare' ? `Removed the ${month} flight price (${price(fare?.price_per_person)})` : `Changed the ${month} flight price from ${price(fare?.price_per_person)} to ${price(input.price_per_person as number)}`;
    }
    case 'conditions.get_weather': return 'Looked up the weather';
    case 'conditions.get_crowds': return 'Looked up crowd levels';
    case 'conditions.get_holidays': return 'Looked up holidays';
    case 'conditions.get_park_hours': return `Looked up the hours of ${shown(input.name)}`;
    case 'option.rename': return `Renamed option ${shown(input.option)} from ${quote(option?.name ?? '')} to ${quote(String(input.name))}`;
    case 'option.choose': return `Chose option ${shown(input.option)}, ${quote(option?.name ?? '')}`;
    case 'option.reopen': return 'Reopened the choice between options';
    case 'conversation.add': return 'Added a conversation';
    case 'conversation.remove': return `Removed the conversation ${quote(conversation())}`;
    case 'feedback.add': return `Added a comment for ${shown(input.traveller)}`;
    case 'feedback.resolve': return `Marked ${feedback()} as done`;
    case 'feedback.remove': return `Removed ${feedback()}`;
    case 'draft.save':
      if (input.kind === 'option') return `Saved option ${shown(input.option)}'s changes as a new option`;
      return `Saved option ${shown(input.option)} as version ${(option?.versions.length ?? 0) + 1}`;
    case 'draft.discard': return `Discarded the unsaved changes to option ${shown(input.option)}`;
    case 'draft.undo': return `Undid ${undone(trip, input.option).map((c) => quote(c.summary)).join(', ')} in option ${shown(input.option)}`;
    default: return action;
  }
}
