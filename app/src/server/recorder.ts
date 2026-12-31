// Asks the recorder container for a video (specs/0009, SHOW-20).
import type { MakeVideo } from './videos.ts';

export const recorderAt = (url: string): MakeVideo => async (job) => {
  const res = await fetch(`${url}/record`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(job), signal: AbortSignal.timeout(180_000) });
  if (!res.ok) throw new Error(`The recorder answered ${res.status}: ${((await res.json()) as { error?: string }).error}`);
  return Buffer.from(await res.arrayBuffer());
};
