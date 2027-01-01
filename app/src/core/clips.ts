// Which clip belongs to what (specs/0016). Like a photo, it goes with a place and a name, not with a
// plan, so options and versions share it.
import { sameName } from './photos.ts';
import type { ActivityClip, Trip } from './types.ts';

/** The longest a clip runs (CLIP-3). */
export const CLIP_SECONDS = 5;

export const activityClip = (trip: Pick<Trip, 'activity_clips'>, place: string, name: string): ActivityClip | undefined =>
  trip.activity_clips?.find((c) => c.place === place && sameName(c.activity, name));

/** Puts a clip on a highlight, in place of any it had. Null takes it off. */
export function setActivityClip(trip: Trip, place: string, activity: string, clip: string | null, seconds?: number): void {
  const others = (trip.activity_clips ?? []).filter((c) => !(c.place === place && sameName(c.activity, activity)));
  trip.activity_clips = clip === null ? others : [...others, { place, activity, clip, ...(seconds ? { seconds } : {}) }];
}

interface Named {
  place: string;
  name: string;
}
/** Takes a clip along when its activity is renamed or moved. */
export function keepClip(trip: Trip, from: Named, to: Named): void {
  const old = activityClip(trip, from.place, from.name);
  if (old && !activityClip(trip, to.place, to.name)) setActivityClip(trip, to.place, to.name, old.clip, old.seconds);
}

/** How long an MP4 runs, as its movie header says. */
export function mp4Seconds(video: Uint8Array): number | undefined {
  // "mvhd", then a version, two times of writing, the time scale and the length.
  let at = 0;
  while (at + 32 < video.length && !(video[at] === 0x6d && video[at + 1] === 0x76 && video[at + 2] === 0x68 && video[at + 3] === 0x64)) at += 1;
  if (at + 32 >= video.length) return undefined;
  const view = new DataView(video.buffer, video.byteOffset + at + 4);
  const long = view.getUint8(0) === 1;
  const scale = view.getUint32(long ? 20 : 12);
  const length = long ? Number(view.getBigUint64(24)) : view.getUint32(16);
  return scale ? length / scale : undefined;
}
