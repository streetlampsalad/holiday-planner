// Which photo belongs to what (specs/0014). An activity's goes with its place and name, not with a
// plan, so options and versions share it (PIC-5).
import type { ActivityPhoto, Photo, Trip } from './types.ts';

export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export const activityPhoto = (trip: Pick<Trip, 'activity_photos'>, place: string, name: string): ActivityPhoto | undefined =>
  trip.activity_photos.find((a) => a.place === place && sameName(a.activity, name));

export function setActivityPhoto(trip: Trip, place: string, activity: string, photo: Photo | null): void {
  const kept = activityPhoto(trip, place, activity);
  if (kept) kept.photo = photo;
  else trip.activity_photos.push({ place, activity, photo });
}

interface Named {
  place: string;
  name: string;
}
/** Takes what a person chose, or removed, along when an activity is renamed or moved. */
export function keepPhoto(trip: Trip, from: Named, to: Named): void {
  const old = activityPhoto(trip, from.place, from.name);
  if (!old || old.photo?.found || activityPhoto(trip, to.place, to.name)) return;
  trip.activity_photos.push({ place: to.place, activity: to.name, photo: old.photo && { ...old.photo } });
}
