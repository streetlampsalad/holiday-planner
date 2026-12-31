// What an assistant may not do without the person (specs/0007, AI-3), and how it reads in words.
import type { Held, TransportOption, Trip } from '../../core/types.ts';

type Input = Record<string, unknown>;

/** Outside a draft, these change or remove something. Everything else there only adds. */
const ALWAYS = new Set([
  'trip.archive', 'trip.restore', 'trip.delete', 'place.update', 'place.remove', 'place.remove_photo',
  'transport.update', 'transport.remove', 'note.update', 'note.remove', 'option.rename', 'option.choose',
  'option.reopen', 'conversation.remove', 'feedback.resolve', 'feedback.remove', 'draft.save', 'draft.discard',
]);
/** Settings of a trip that start out empty, so that filling one in adds something. */
const FILLABLE = new Set(['home', 'start_date', 'length_limit_nights']);

/** The changes the next undo would step back (ACT-4). */
function undone(trip: Trip, label: unknown) {
  const changes = trip.options.find((o) => o.label === label)?.draft?.changes ?? [];
  const last = changes.at(-1);
  if (!last) return [];
  let from = changes.length - 1;
  while (last.request_id && changes[from - 1]?.request_id === last.request_id) from -= 1;
  return changes.slice(from);
}

export function needsConfirmation(trip: Trip, action: string, input: Input): boolean {
  if (ALWAYS.has(action)) return true;
  if (action === 'draft.undo') return undone(trip, input.option).some((c) => c.actor === 'user');
  if (action === 'place.set_photo') return Boolean(trip.places.find((p) => p.id === input.place)?.photo);
  if (action === 'trip.update') {
    return Object.keys(input).some((key) => key !== 'trip' && !(FILLABLE.has(key) && trip[key as keyof Trip] === null));
  }
  return false;
}

const quote = (text: string) => `“${text.length > 80 ? `${text.slice(0, 80)}…` : text}”`;
const shown = (value: unknown): string => {
  if (value === null || value === undefined || value === '') return 'nothing';
  if (Array.isArray(value)) return value.join(', ');
  return String(value);
};

/** What an action would do, naming what is there now, so that a later change to it shows. */
export function describe(trip: Trip, action: string, input: Input): string {
  const placeName = (id: unknown) => trip.places.find((p) => p.id === id)?.name ?? (id === null || id === '' ? 'Home' : String(id));
  const placeOf = (ref: unknown) => (ref === null ? 'nothing' : typeof ref === 'string' ? placeName(ref) : (ref as { name: string }).name);
  const option = trip.options.find((o) => o.label === input.option);
  const transport = trip.shortlist.find((o) => o.id === input.transport);
  const route = (o?: Pick<TransportOption, 'segments'>) =>
    o?.segments.length ? `${o.segments.map((s) => s.mode).join(' then ')} from ${placeName(o.segments[0].from)} to ${placeName(o.segments.at(-1)!.to)}` : 'way of getting there';
  const price = (amount: number | null | undefined) => (amount === null || amount === undefined ? 'no price' : `${amount} ${trip.currency} each`);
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
      };
      return `Change the trip's ${changes(given(Object.keys(current)).map((k) => [k.replaceAll('_', ' '), ...current[k]()]))}`;
    }
    case 'trip.archive': return `Archive the trip ${quote(trip.name)}`;
    case 'trip.restore': return `Restore the trip ${quote(trip.name)}`;
    case 'trip.delete': return `Delete the trip ${quote(trip.name)} and all its versions`;
    case 'place.add': return `Added the place ${shown(input.name)}`;
    case 'place.update': {
      const place = trip.places.find((p) => p.id === input.place);
      const fields = given(['name', 'lat', 'lon']).map((k): [string, string, string] => [k === 'name' ? 'name' : k === 'lat' ? 'latitude' : 'longitude', shown(place?.[k as 'name']), shown(input[k])]);
      return `Change ${placeName(input.place)}: ${changes(fields)}`;
    }
    case 'place.remove': return `Remove the place ${placeName(input.place)}`;
    case 'place.set_photo': return `${trip.places.find((p) => p.id === input.place)?.photo ? 'Replace' : 'Add'} the photo of ${placeName(input.place)}`;
    case 'place.remove_photo': return `Remove the photo of ${placeName(input.place)}`;
    case 'transport.add': return `Added a ${route(input as unknown as TransportOption)}`;
    case 'transport.update': {
      const fields: [string, string, string][] = [];
      if (input.price_per_person !== undefined) fields.push(['price', price(transport?.price_per_person), price(input.price_per_person as number | null)]);
      if (input.duration_minutes !== undefined) fields.push(['duration', minutes(transport?.duration_minutes), minutes(input.duration_minutes as number | null)]);
      if (input.extra_minutes !== undefined) fields.push(['extra time', shown(transport?.extra_minutes ?? null), shown(input.extra_minutes)]);
      if (input.segments !== undefined) fields.push(['route', route(transport), route(input as unknown as TransportOption)]);
      if (input.transit_nights !== undefined) fields.push(['nights on the way', shown(transport?.transit_nights), shown(input.transit_nights)]);
      if (input.split_percent !== undefined) fields.push(['split', shown(transport?.split_percent), shown(input.split_percent)]);
      if (input.source !== undefined) fields.push(['source', shown(transport?.provenance?.price_per_person?.source), shown(input.source)]);
      return `Change the ${route(transport)}: ${changes(fields)}`;
    }
    case 'transport.remove': return `Remove the ${route(transport)} (${price(transport?.price_per_person)}, ${minutes(transport?.duration_minutes)})`;
    case 'note.add': return `Added the trip note ${quote(String(input.text))}`;
    case 'note.update': return `Change the trip note ${quote(note())} to ${quote(String(input.text))}`;
    case 'note.remove': return `Remove the trip note ${quote(note())}`;
    case 'option.rename': return `Rename option ${shown(input.option)} from ${quote(option?.name ?? '')} to ${quote(String(input.name))}`;
    case 'option.choose': return `Choose option ${shown(input.option)}, ${quote(option?.name ?? '')}`;
    case 'option.reopen': return 'Reopen the choice between options';
    case 'conversation.add': return 'Added a conversation';
    case 'conversation.remove': return `Remove the conversation ${quote(conversation())}`;
    case 'feedback.add': return `Added a comment for ${shown(input.traveller)}`;
    case 'feedback.resolve': return `Mark ${feedback()} as done`;
    case 'feedback.remove': return `Remove ${feedback()}`;
    case 'draft.save':
      if (input.kind === 'option') return `Save option ${shown(input.option)}'s changes as a new option, keeping ${shown(input.option)} as it was`;
      return option?.versions.length
        ? `Replace option ${shown(input.option)} with its unsaved changes, as version ${option.versions.length + 1}`
        : `Save option ${shown(input.option)} as version 1`;
    case 'draft.discard': return `Discard the unsaved changes to option ${shown(input.option)}`;
    case 'draft.undo': return `Undo ${undone(trip, input.option).map((c) => quote(c.summary)).join(', ')} in option ${shown(input.option)}, including a change made by hand`;
    default: return action;
  }
}

/** Whether what was asked about has changed since, so it can no longer be confirmed. */
export function stale(trip: Trip, held: Held): boolean {
  const revision = held.input.revision;
  if (revision !== undefined && trip.options.find((o) => o.label === held.input.option)?.revision !== revision) return true;
  return describe(trip, held.action, held.input) !== held.says;
}
