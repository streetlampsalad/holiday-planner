// What the app's two addresses share: reading a request, answering, and the things both may show.
import { activityPhoto } from '../core/photos.ts';
import { WIDTH } from './photos/wikimedia.ts';
import { existsSync, readFileSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sendVideo } from '../cast/video.ts';
import { ratesTo } from '../core/money.ts';
import type { Trip } from '../core/types.ts';
import { ActionError } from './errors.ts';
import { story } from './story.ts';
import type { Store } from './store.ts';
import type { PricedTrip } from './views.ts';

const dist = fileURLToPath(new URL('../../dist/', import.meta.url));
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.geojson': 'application/geo+json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png',
};
const MAX_BODY = 30 * 1024 * 1024;

export function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

/** A video being added (specs/0016). Only a video type, which another website cannot send here without permission. */
export async function readVideoBody(req: IncomingMessage, largest: number): Promise<Buffer> {
  if (!req.headers['content-type']?.startsWith('video/')) throw new ActionError('Send a video file', 415);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > largest) throw new ActionError('That video is too large. Use one under 400 MB.', 413);
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

export function serveClip(req: IncomingMessage, res: ServerResponse, store: Store, name: string) {
  const clip = store.clip(name.replace(/\.mp4$/, ''));
  if (!clip) throw new ActionError('There is no such video', 404);
  sendVideo(req, res, clip);
}

export async function readBody(req: IncomingMessage): Promise<unknown> {
  // Only a JSON request, which another website cannot send here without permission.
  if (!req.headers['content-type']?.startsWith('application/json')) throw new ActionError('Send JSON', 415);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new ActionError('That is too large', 413);
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new ActionError('That is not valid JSON');
  }
}

function sendFile(res: ServerResponse, file: string, headers: Record<string, string>) {
  if (!existsSync(file)) return send(res, 404, { error: 'The screens are not built' });
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': /assets[/\\]/.test(file) ? 'max-age=31536000, immutable' : 'no-cache', ...headers });
  res.end(readFileSync(file));
}

/** A built screen file, or the app's page when there is no such file. */
export function serveFile(res: ServerResponse, path: string, headers: Record<string, string> = {}) {
  const requested = join(dist, 'web', normalize(path));
  const found = requested.startsWith(join(dist, 'web') + sep) && existsSync(requested) && statSync(requested).isFile();
  if (found) return sendFile(res, requested, headers);
  if (/^(tv-)?assets\//.test(path)) return send(res, 404, { error: 'Not found' });
  return sendFile(res, join(dist, 'web', 'index.html'), headers);
}

export const serveOutline = (res: ServerResponse) => sendFile(res, join(dist, 'data', 'outline.geojson'), {});

/** Rates are added as a trip is read, so stored trips never hold them (FX-2). */
export const priced = (store: Store, trip: Trip): PricedTrip => ({ ...trip, rates: ratesTo(trip.currency, store.rates()) });

export function pricedTrip(store: Store, id: string): PricedTrip {
  const trip = store.get(id);
  if (!trip) throw new ActionError('There is no such trip', 404);
  return priced(store, trip);
}

export function serveStory(res: ServerResponse, store: Store, version: string, url: URL) {
  const trip = pricedTrip(store, version.split('.')[0]);
  send(res, 200, story(trip, version, { others: url.searchParams.getAll('with'), costs: url.searchParams.get('costs') !== 'off' }));
}

/** The photo of a place, or of an activity there, in the smallest copy that is wide enough (PIC-8). */
export function servePhoto(res: ServerResponse, store: Store, trip: string, place: string, url: URL) {
  const found = pricedTrip(store, trip);
  const activity = url.searchParams.get('activity');
  const photo = activity === null ? found.places.find((p) => p.id === place)?.photo : activityPhoto(found, place, activity)?.photo;
  if (!photo) throw new ActionError(`There is no photo for that ${activity === null ? 'place' : 'activity'}`, 404);
  const copies = [{ width: WIDTH.kept as number, image: photo.image! }, ...(photo.larger ?? [])];
  const wanted = Number(url.searchParams.get('w')) || Infinity;
  sendPicture(res, store, (copies.find((c) => c.width >= wanted) ?? copies.at(-1)!).image, 'no-store');
}

/** A picture by its own id, which always means the same picture. */
export function sendPicture(res: ServerResponse, store: Store, id: string, cache = 'private, max-age=31536000, immutable') {
  const bytes = store.image(id);
  if (!bytes) throw new ActionError('There is no such picture', 404);
  const type = bytes[0] === 0xff ? 'image/jpeg' : bytes[0] === 0x89 ? 'image/png' : 'image/webp';
  res.writeHead(200, { 'content-type': type, 'cache-control': cache, 'x-content-type-options': 'nosniff' });
  res.end(bytes);
}
