// Finds photos in the background for whatever has none (specs/0014, PIC-2). It compares the trips with
// the photos they have, so it does not matter who added something or how, and it never touches a plan.
// Then it fetches larger copies of the photos there are, for presenting (PIC-8).
import { activityPhoto, setActivityPhoto } from '../../core/photos.ts';
import type { Photo, Trip } from '../../core/types.ts';
import type { Store } from '../store.ts';
import type { Subject } from './match.ts';
import { COMMONS_LINK, Unreachable, type PhotoSource } from './wikimedia.ts';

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

const photosOf = (trip: Trip) => [...trip.places, ...trip.activity_photos].flatMap(({ photo }) => (photo ? [photo] : []));
const needsLarger = (photo: Photo) => !photo.larger && photo.link !== undefined && COMMONS_LINK.test(photo.link);

type Job = { key: string } & ({ wanted: Wanted } | { link: string });

export function keepPhotos(store: Store, source: PhotoSource, announce: (trip: string) => void, retry = 30_000) {
  let running = false;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let wait = retry;
  /** How often each got no answer. The search is sometimes too busy for one name and fine for the next, so those go last. */
  const failures = new Map<string, number>();

  /** Missing photos come before larger copies, and what has failed comes after what has not. */
  function next(): Job | undefined {
    const trips = store.all().filter((trip) => !trip.archived);
    const jobs: Job[] = [
      ...trips.flatMap(wanted).filter((w) => (store.photoLook(w.key) ?? 0) < Date.now() - LOOK_AGAIN).map((w) => ({ key: w.key, wanted: w })),
      ...trips.flatMap(photosOf).filter(needsLarger).map(({ link }) => ({ key: `larger ${link}`, link: link! })),
    ];
    const tries = (job: Job) => failures.get(job.key) ?? 0;
    return jobs.reduce<Job | undefined>((best, job) => (best && tries(best) <= tries(job) ? best : job), undefined);
  }

  async function findPhoto(w: Wanted) {
    const photo = await source.find(w.subject).catch(unlessAway(w.key, null));
    if (stopped) return;
    const changed = store.transaction(() => {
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

  async function fetchLarger(link: string) {
    const copies = await source.larger(link).catch(unlessAway(link, []));
    if (stopped) return;
    store.transaction(() => {
      const larger = copies.map(({ width, bytes }) => ({ width, image: store.addImage(bytes) }));
      for (const trip of store.all()) {
        const missing = photosOf(trip).filter((photo) => photo.link === link && !photo.larger);
        missing.forEach((photo) => { photo.larger = larger; });
        if (missing.length) store.put(trip);
      }
    });
  }

  /** Any other failure would only happen again, so it counts as an answer. */
  const unlessAway = <T>(what: string, answer: T) => (error: unknown): T => {
    if (error instanceof Unreachable) throw error;
    console.error(`No photo for ${what}: ${(error as Error).message}`);
    return answer;
  };

  async function run() {
    for (let job = next(); job && !stopped; job = next()) {
      try {
        await ('wanted' in job ? findPhoto(job.wanted) : fetchLarger(job.link));
        failures.delete(job.key);
        wait = retry;
      } catch (error) {
        if (!(error instanceof Unreachable)) throw error;
        failures.set(job.key, (failures.get(job.key) ?? 0) + 1);
        timer = setTimeout(() => { timer = undefined; look(); }, wait);
        timer.unref();
        wait = Math.min(wait * 2, 10 * 60_000);
        return;
      }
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
