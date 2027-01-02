// Asks the recorder container for a video (specs/0009, SHOW-20), or to shorten one (specs/0016).
import { ActionError } from './errors.ts';
import type { MakeVideo } from './videos.ts';

export type TrimClip = (video: Buffer, start: number) => Promise<Buffer>;

export const trimmerAt = (url: string): TrimClip => async (video, start) => {
  const res = await fetch(`${url}/trim?start=${start}`, { method: 'POST', headers: { 'content-type': 'video/mp4' }, body: new Uint8Array(video), signal: AbortSignal.timeout(180_000) })
    .catch(() => { throw new ActionError('The part of the app that handles video is not running. Start it with "docker compose up".', 502); });
  if (res.ok) return Buffer.from(await res.arrayBuffer());
  throw new ActionError(((await res.json()) as { error?: string }).error ?? 'The video could not be read', res.status === 502 ? 502 : 400);
};

export const recorderAt = (url: string): MakeVideo => async (job) => {
  const res = await fetch(`${url}/record`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(job), signal: AbortSignal.timeout(job.long ? 600_000 : 180_000) });
  if (!res.ok) throw new Error(`The recorder answered ${res.status}: ${((await res.json()) as { error?: string }).error}`);
  const both = Buffer.from(await res.arrayBuffer());
  const hd = Number(res.headers.get('x-hd-length') ?? 0);
  return hd ? { video: both.subarray(0, -hd), hd: both.subarray(-hd) } : { video: both };
};
