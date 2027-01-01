// What an assistant removed or replaced is kept, and the person can put it back (specs/0007, AI-11).
// The assistant has no way to do that, or to empty the list.
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { chain, relink } from '../../core/chain.ts';
import { activityClip, setActivityClip } from '../../core/clips.ts';
import { activityPhoto } from '../../core/photos.ts';
import { clone, type ActivityClip, type ActivityPhoto, type Change, type Draft, type Leg, type Note, type Photo, type Place, type Plan, type Trip } from '../../core/types.ts';
import { ActionError, fail } from '../errors.ts';
import { nextId, sameTransport } from '../exchange.ts';
import type { Store } from '../store.ts';
import { draftActions } from './draft.ts';
import { changeCurrency, keepCurrencies, setHome } from './trip.ts';
import { describe, undone } from './words.ts';

const SETTINGS = ['name', 'home', 'currency', 'start_date', 'length_limit_nights', 'travellers', 'split_percent', 'archived', 'chosen', 'look', 'colours'] as const;
type Setting = (typeof SETTINGS)[number];
const LISTS = ['places', 'shortlist', 'conversations', 'feedback', 'conditions', 'dates', 'fares'] as const;
/** Lists whose ids name what they are, so one put back takes the place of one added since. */
const NAMED: readonly string[] = ['places', 'conditions', 'fares'];
type List = (typeof LISTS)[number];
type Item = { id: string; [key: string]: unknown };

type Part =
  | { kind: 'trip'; before: Trip }
  | { kind: 'setting'; key: Setting; before: unknown; after: unknown }
  | { kind: 'item'; list: List; index: number; before: Item; after: Item | null }
  | { kind: 'note'; index: number; before: Note; after: Note | null }
  | { kind: 'activity_photo'; before: ActivityPhoto; after: ActivityPhoto | null }
  | { kind: 'activity_clip'; before: ActivityClip; after: ActivityClip | null }
  | { kind: 'option_name'; label: string; before: string; after: string }
  | { kind: 'leg'; label: string; index: number; pair: [string, string]; before: Leg; after: Leg }
  | { kind: 'draft'; label: string; before: Draft; versions: number }
  | { kind: 'undo'; label: string; plan: Plan; changes: Change[]; after: Plan };

export interface Kept {
  id: string;
  trip: string;
  trip_name: string;
  at: string;
  action: string;
  says: string;
  /** As they were, for putting a plan back after the trip's places or home changed. */
  home: string | null;
  currency?: string;
  places: Place[];
  parts: Part[];
}

const stored = (value: unknown) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const same = (a: unknown, b: unknown) => isDeepStrictEqual(stored(a), stored(b));
const empty = (value: unknown) => value === null || value === undefined || value === '';

const bare = (photo: Photo | null | undefined) => photo && { ...photo, larger: undefined };
const bareActivity = (a: ActivityPhoto | null) => a && { ...a, photo: bare(a.photo) };

/** An item as it compares: the list of changes made from a conversation is only a record, and a photo the app found by itself, or a larger copy of one, comes and goes. */
function plain(list: List, item: Item): Item {
  if (list === 'places') {
    const photo = item.photo as Place['photo'];
    return { ...item, photo: photo?.found ? undefined : bare(photo) };
  }
  if (list !== 'conversations') return item;
  const rest = { ...item };
  delete rest.changes;
  return rest;
}

/** Adding a photo, a country or a figure where there was none removes nothing. */
function onlyAdds(before: unknown, after: unknown): boolean {
  if (!before || typeof before !== 'object' || Array.isArray(before)) return same(before, after);
  const now = after as Record<string, unknown> | undefined;
  return Object.entries(before).every(([key, value]) => onlyAdds(value, now?.[key]));
}

function parts(before: Trip, after: Trip, action: string, input: Record<string, unknown>): Part[] {
  const out: Part[] = [];
  const option = (trip: Trip, label: unknown) => trip.options.find((o) => o.label === label);
  if (action === 'draft.discard') {
    const found = option(before, input.option)!;
    return [{ kind: 'draft', label: found.label, before: found.draft!, versions: found.versions.length }];
  }
  if (action === 'draft.undo') {
    const found = option(before, input.option)!;
    return [{ kind: 'undo', label: found.label, plan: found.draft!.plan, changes: undone(before, input.option), after: option(after, input.option)!.draft!.plan }];
  }
  // Any other draft change can be undone, so it is not kept here.
  if (Object.hasOwn(draftActions, action)) return out;

  for (const key of SETTINGS) {
    if (!empty(before[key]) && !same(before[key], after[key])) out.push({ kind: 'setting', key, before: before[key], after: after[key] });
  }
  for (const list of LISTS) {
    ((before[list] ?? []) as unknown as Item[]).forEach((item, index) => {
      const now = ((after[list] ?? []) as unknown as Item[]).find((i) => i.id === item.id) ?? null;
      if (now && (same(plain(list, item), plain(list, now)) || (NAMED.includes(list) && onlyAdds(item, now)))) return;
      out.push({ kind: 'item', list, index, before: item, after: now });
    });
  }
  for (const was of before.activity_photos) {
    const now = activityPhoto(after, was.place, was.activity) ?? null;
    if (!same(bareActivity(was), bareActivity(now))) out.push({ kind: 'activity_photo', before: was, after: now });
  }
  for (const was of before.activity_clips ?? []) {
    const now = activityClip(after, was.place, was.activity) ?? null;
    if (!same(was, now)) out.push({ kind: 'activity_clip', before: was, after: now });
  }
  // Notes have no id, so the action says which one it was.
  if (action === 'note.update' || action === 'note.remove') {
    const index = (input.note as number) - 1;
    const now = action === 'note.update' ? after.notes[index] : null;
    if (!same(before.notes[index], now)) out.push({ kind: 'note', index, before: before.notes[index], after: now });
  }
  for (const was of before.options) {
    const now = option(after, was.label)!;
    if (was.name !== now.name) out.push({ kind: 'option_name', label: was.label, before: was.name, after: now.name });
    // A way of getting somewhere, and home, also change the legs of drafts.
    if (action === 'draft.save' || !was.draft || !now.draft) continue;
    const pairs = chain(before.home, was.draft.plan);
    was.draft.plan.legs.forEach((leg, index) => {
      const next = now.draft!.plan.legs[index];
      if (!same(leg, next)) out.push({ kind: 'leg', label: was.label, index, pair: pairs[index], before: leg, after: next });
    });
  }
  return out;
}

/** What to keep of one change by the assistant, or nothing if it only added. */
export function removal(before: Trip, after: Trip | null, action: string, input: Record<string, unknown>, now: Date): Kept | null {
  const kept = after ? parts(before, after, action, input) : [{ kind: 'trip' as const, before }];
  if (!kept.length) return null;
  return {
    id: randomUUID().slice(0, 8), trip: before.id, trip_name: before.name, at: now.toISOString(), action,
    says: describe(before, action, input), home: before.home, currency: before.currency,
    places: before.places.map((place) => ({ id: place.id, name: place.name, lat: place.lat, lon: place.lon })),
    parts: kept,
  };
}

export const listRemoved = (store: Store) =>
  store.allKept().map(({ id, trip, trip_name, at, action, says }) => ({ id, trip, trip_name, at, action, says }));
export type Removed = ReturnType<typeof listRemoved>[number];

/** Adds back any place a restored plan uses that the trip no longer has. */
function needPlaces(trip: Trip, kept: Kept, ids: string[]) {
  for (const id of ids) {
    if (!id || trip.places.some((p) => p.id === id)) continue;
    const place = kept.places.find((p) => p.id === id);
    if (place) trip.places.push(clone(place));
  }
}

/** Prices from before stay in the currency they were in, when the trip's has changed since. */
function repriced(trip: Trip, kept: Kept, transport: Parameters<typeof keepCurrencies>[2], plans: Plan[]) {
  if (kept.currency && kept.currency !== trip.currency) keepCurrencies(kept.currency, trip.currency, transport, plans);
}

/** A plan from before, fitted to the trip as it is now. */
function fitted(trip: Trip, kept: Kept, source: Plan): Plan {
  const plan = clone(source);
  repriced(trip, kept, [], [plan]);
  needPlaces(trip, kept, plan.stops.map((s) => s.place));
  if (trip.home !== kept.home) relink(plan, chain(kept.home, plan), trip.home);
  for (const leg of plan.legs) {
    needPlaces(trip, kept, leg.segments.flatMap((s) => [s.from, s.to]));
    const chosen = trip.shortlist.find((o) => o.id === leg.option);
    if (leg.option && !(chosen && sameTransport(chosen, leg))) delete leg.option;
  }
  return plan;
}

const hasVersions = (trip: Trip) => trip.options.some((o) => o.versions.length > 0);

/** Puts one part back. Says whether what is there now had changed since it was taken. */
function restore(trip: Trip, kept: Kept, part: Part, ids: Map<string, string>): boolean {
  const option = (label: string) => trip.options.find((o) => o.label === label) ?? fail(`There is no option ${label}`);
  switch (part.kind) {
    case 'trip': return false;
    case 'setting': {
      const changed = !same(trip[part.key], part.after) && !same(trip[part.key], part.before);
      if (part.key === 'home') {
        needPlaces(trip, kept, [part.before as string]);
        setHome(trip, part.before as string);
      } else {
        if (part.key === 'currency' && hasVersions(trip) && trip.currency !== part.before) fail('Currency cannot change once a version is saved');
        if (part.key === 'currency') changeCurrency(trip, part.before as string);
        else Object.assign(trip, { [part.key]: clone(part.before) });
      }
      return changed;
    }
    case 'item': {
      const list = ((trip as unknown as Record<List, Item[]>)[part.list] ??= []);
      const at = list.findIndex((i) => i.id === part.before.id);
      const current = at < 0 ? null : list[at];
      const before = clone(part.before);
      if (part.list === 'shortlist') repriced(trip, kept, [before as unknown as Trip['shortlist'][number]], []);
      if (current && same(plain(part.list, current), plain(part.list, before))) return false;
      let changed = !same(current && plain(part.list, current), part.after && plain(part.list, part.after));
      if (part.list === 'shortlist') {
        const transport = before as unknown as Trip['shortlist'][number];
        needPlaces(trip, kept, transport.segments.flatMap((s) => [s.from, s.to]));
      }
      if (current && !part.after && !NAMED.includes(part.list)) {
        // Its id has gone to something added since, which stays.
        const id = nextId(before.id.replace(/\d+$/, ''), list);
        ids.set(before.id, id);
        list.splice(part.index, 0, { ...before, id });
        changed = false;
      } else if (current) list[at] = before;
      else list.splice(part.index, 0, before);
      return changed;
    }
    case 'note': {
      if (!part.after) {
        trip.notes.splice(part.index, 0, clone(part.before));
        return false;
      }
      let at = same(trip.notes[part.index], part.after) ? part.index : trip.notes.findIndex((n) => same(n, part.after));
      if (at >= 0) {
        trip.notes[at] = clone(part.before);
        return false;
      }
      at = Math.min(part.index, trip.notes.length);
      trip.notes.splice(at, trip.notes[at] ? 1 : 0, clone(part.before));
      return true;
    }
    case 'activity_photo': {
      const { place, activity } = part.before;
      const current = activityPhoto(trip, place, activity) ?? null;
      trip.activity_photos = [...trip.activity_photos.filter((a) => a !== current), clone(part.before)];
      return !same(bareActivity(current), bareActivity(part.after)) && !same(bareActivity(current), bareActivity(part.before));
    }
    case 'activity_clip': {
      const { place, activity, clip, seconds } = part.before;
      const current = activityClip(trip, place, activity) ?? null;
      setActivityClip(trip, place, activity, clip, seconds);
      return !same(current, part.after) && !same(current, part.before);
    }
    case 'option_name': {
      const found = option(part.label);
      const changed = found.name !== part.after && found.name !== part.before;
      found.name = part.before;
      return changed;
    }
    case 'leg': {
      const found = option(part.label);
      const changed = !found.draft;
      // The draft it was in has been saved or discarded since, so it goes into a new one.
      found.draft ??= { base: found.versions.length || null, plan: clone(found.versions.at(-1)!), changes: [] };
      const plan = found.draft.plan;
      const pairs = chain(trip.home, plan);
      const matches = (i: number) => pairs[i]?.[0] === part.pair[0] && pairs[i]?.[1] === part.pair[1];
      const index = matches(part.index) ? part.index : pairs.findIndex((_, i) => matches(i));
      if (index < 0) return true;
      const { ticket, ...current } = plan.legs[index];
      const before = clone(part.before);
      repriced(trip, kept, [before], []);
      if (before.option) before.option = ids.get(before.option) ?? before.option;
      delete before.ticket;
      needPlaces(trip, kept, before.segments.flatMap((s) => [s.from, s.to]));
      const expected: Partial<Leg> = { ...part.after };
      delete expected.ticket;
      plan.legs[index] = { ...before, ...(ticket ? { ticket } : {}) };
      return changed || !(same(current, expected) || same(current, before));
    }
    case 'draft': {
      const found = option(part.label);
      const changed = found.draft !== null || found.versions.length !== part.versions;
      const draft = clone(part.before);
      repriced(trip, kept, [], draft.changes.map((c) => c.before));
      found.draft = { ...draft, plan: fitted(trip, kept, draft.plan) };
      return changed;
    }
    case 'undo': {
      const found = option(part.label);
      const changed = !found.draft || !same(found.draft.plan, part.after);
      found.draft ??= { base: found.versions.length || null, plan: clone(part.after), changes: [] };
      found.draft.plan = fitted(trip, kept, part.plan);
      const changes = clone(part.changes);
      repriced(trip, kept, [], changes.map((c) => c.before));
      found.draft.changes.push(...changes);
      return changed;
    }
  }
}

/** The person puts something back. Only the screens call this. */
export function putBack(store: Store, id: string, overwrite: boolean): { trip: string } {
  return store.transaction(() => {
    const kept = store.getKept(id) ?? fail('That has already been put back');
    const whole = kept.parts.find((p) => p.kind === 'trip');
    if (whole) {
      if (!store.get(kept.trip)) store.put(whole.before);
    } else {
      const trip = store.get(kept.trip) ?? fail('Put the deleted trip back first');
      const drafts = () => trip.options.map((o) => JSON.stringify(o.draft));
      const was = drafts();
      // The list of what can come back goes first, so that legs find their way of getting there.
      const ids = new Map<string, string>();
      const changed = kept.parts.map((part) => restore(trip, kept, part, ids)).some(Boolean);
      if (changed && !overwrite) {
        throw new ActionError('This has changed since Claude did that. Putting it back replaces what is there now.', 409);
      }
      drafts().forEach((draft, i) => {
        if (draft !== was[i]) trip.options[i].revision += 1;
      });
      store.put(trip);
    }
    store.dropKept(id);
    return { trip: kept.trip };
  });
}
