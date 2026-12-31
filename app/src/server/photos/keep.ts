// Finds photos in the background for whatever has none (specs/0014, PIC-2). It compares the trips with
// the photos they have, so it does not matter who added something or how, and it never touches a plan.
import { activityPhoto, setActivityPhoto } from '../../core/photos.ts';
import type { Trip } from '../../core/types.ts';
import type { Store } from '../store.ts';
import type { Subject } from './match.ts';
import { Unreachable, type PhotoSource } from './wikimedia.ts';

const LOOK_AGAIN = 30 * 24 * 60 * 60_000;

interface Wanted {
  trip: string;
  place: string;
  activity?: string;
  key: string;
  subject: Subject;
}

/** Each stop's place and activity without a photo, the plans being worked on first. */
export function wanted(trip: Trip): Wanted[] {
  const plans = [...trip.options.flatMap((o) => (o.draft ? [o.draft.plan] : [])), ...trip.options.flatMap((o) => [...o.versions].reverse())];
  const list = new Map<string, Wanted>();
  for (const stop of plans.flatMap((p) => p.stops)) {
    const place = trip.places.find((p) => p.id === stop.place)!;
    const at = { name: place.name, lat: place.lat, lon: place.lon > 180 ? place.lon - 360 : place.lon };
    const add = (activity?: string) => {
      const key = JSON.stringify([trip.id, place.id, place.name.toLowerCase(), activity?.trim().toLowerCase() ?? null]);
      if (!list.has(key)) list.set(key, { trip: trip.id, place: place.id, activity, key, subject: { name: activity ?? place.name, activity: activity !== undefined, place: at } });
    };
    if (place.photo === undefined) add();
    for (const { name } of stop.activities ?? []) if (!activityPhoto(trip, place.id, name)) add(name);
  }
  return [...list.values()];
}

export function keepPhotos(store: Store, source: PhotoSource, announce: (trip: string) => void, retry = 30_000) {
  let running = false;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let wait = retry;
  /** How often each got no answer. The search is sometimes too busy for one name and fine for the next, so those go last. */
  const failures = new Map<string, number>();

  const next = () => {
    let best: Wanted | undefined;
    for (const trip of store.all()) {
      if (trip.archived) continue;
      for (const w of wanted(trip)) {
        const tries = failures.get(w.key) ?? 0;
        if ((best && tries >= (failures.get(best.key) ?? 0)) || (store.photoLook(w.key) ?? 0) >= Date.now() - LOOK_AGAIN) continue;
        if (!tries) return w;
        best = w;
      }
    }
    return best;
  };

  async function run() {
    for (let w = next(); w && !stopped; w = next()) {
      let photo = null;
      try {
        photo = await source.find(w.subject);
        wait = retry;
      } catch (error) {
        if (error instanceof Unreachable) {
          failures.set(w.key, (failures.get(w.key) ?? 0) + 1);
          timer = setTimeout(() => { timer = undefined; look(); }, wait);
          timer.unref();
          wait = Math.min(wait * 2, 10 * 60_000);
          return;
        }
        console.error(`No photo for ${w.key}: ${(error as Error).message}`);
      }
      if (stopped) return;
      const changed = store.transaction(() => {
        failures.delete(w.key);
        store.setPhotoLook(w.key, Date.now());
        const trip = store.get(w.trip);
        // It may have been changed, or given a photo by hand, in the meantime.
        if (!photo || !trip || !wanted(trip).some((still) => still.key === w.key)) return false;
        const kept = { ...photo, found: true };
        if (w.activity === undefined) trip.places.find((p) => p.id === w.place)!.photo = kept;
        else setActivityPhoto(trip, w.place, w.activity, kept);
        store.put(trip);
        return true;
      });
      if (changed) announce(w.trip);
    }
  }

  function look() {
    if (running || stopped || timer) return;
    running = true;
    run().catch((error) => console.error(error)).finally(() => { running = false; });
  }
  return {
    look,
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
