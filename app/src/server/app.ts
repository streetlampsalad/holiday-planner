// The HTTP server: reads, the actions, and the built screens.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describeActions, runAction, type Result } from './actions/index.ts';
import { listRemoved, putBack } from './actions/removed.ts';
import { ActionError } from './errors.ts';
import { exportTrip } from './exchange.ts';
import { searchPlaces } from './places.ts';
import { fromShareLink, type ShareReader } from './share.ts';
import { story } from './story.ts';
import type { Store } from './store.ts';
import { comparison, planByKey, planView, tripSummary, tripView, versionMap } from './views.ts';

export interface Settings {
  basemapStyleUrl: string;
  readShare: ShareReader;
}

const dist = fileURLToPath(new URL('../../dist/', import.meta.url));
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.geojson': 'application/geo+json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png',
};
const MAX_BODY = 30 * 1024 * 1024;

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<unknown> {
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

export function createApp(store: Store, settings: Settings) {
  const listeners = new Set<ServerResponse>();
  const getTrip = (id: string) => {
    const trip = store.get(id);
    if (!trip) throw new ActionError('There is no such trip', 404);
    return trip;
  };

  const changed = (res: ServerResponse, result: Result) => {
    for (const listener of listeners) listener.write(`data: ${JSON.stringify({ trip: result.trip })}\n\n`);
    send(res, 200, result);
  };

  async function api(req: IncomingMessage, res: ServerResponse, url: URL) {
    const path = url.pathname.slice('/api/'.length).split('/').map(decodeURIComponent);
    const [first, second, third, fourth] = path;

    if (req.method === 'POST' && first === 'actions' && second) {
      const body = (await readBody(req)) as { input?: unknown; actor?: unknown; request_id?: unknown; conversation?: unknown; replace_typed?: unknown };
      const actor = body.actor === 'assistant' ? 'assistant' : 'user';
      const request_id = typeof body.request_id === 'string' ? body.request_id : undefined;
      const conversation = typeof body.conversation === 'string' ? body.conversation : undefined;
      let input = body.input ?? {};
      let extra = {};
      // Reading a link takes a while, so it happens before the action, not inside its transaction.
      if (second === 'conversation.add' && typeof input === 'object' && 'share_link' in input) {
        ({ input, extra } = await fromShareLink(input as Record<string, unknown>, settings.readShare));
      }
      return changed(res, { ...runAction(store, second, input, { actor, request_id, conversation, replace_typed: body.replace_typed === true }), ...extra });
    }
    // The person putting back something an assistant removed or replaced (AI-11).
    if (req.method === 'POST' && first === 'removed' && second) {
      const { overwrite } = (await readBody(req)) as { overwrite?: unknown };
      return changed(res, putBack(store, second, overwrite === true));
    }
    if (req.method !== 'GET') throw new ActionError('Data changes only through /api/actions', 405);

    if (first === 'health') return send(res, 200, { ok: true });
    if (first === 'config') return send(res, 200, { basemapStyleUrl: settings.basemapStyleUrl });
    if (first === 'actions') return send(res, 200, describeActions());
    if (first === 'removed') return send(res, 200, listRemoved(store));
    if (first === 'places') return send(res, 200, searchPlaces(url.searchParams.get('q') ?? ''));
    if (first === 'events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      res.write(': ready\n\n');
      listeners.add(res);
      req.on('close', () => listeners.delete(res));
      return;
    }
    if (first === 'photos' && second && third) {
      const photo = getTrip(second).places.find((p) => p.id === third)?.photo;
      if (!photo) throw new ActionError('There is no photo for that place', 404);
      res.writeHead(200, { 'content-type': photo.mime, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      return res.end(Buffer.from(photo.data_base64, 'base64'));
    }
    if (first === 'trips' && !second) return send(res, 200, store.all().map(tripSummary));
    if (first === 'trips' && second) {
      const trip = getTrip(second);
      if (!third) return send(res, 200, tripView(trip));
      if (third === 'compare') return send(res, 200, comparison(trip, url.searchParams.getAll('v')));
      if (third === 'conversations' && fourth) {
        const conversation = trip.conversations.find((c) => c.id === fourth);
        if (!conversation) throw new ActionError('There is no such conversation', 404);
        return send(res, 200, conversation);
      }
      if (third === 'export') {
        const file = `${trip.name.replace(/[^\w -]+/g, '').trim() || 'trip'}.trip.json`;
        return send(res, 200, exportTrip(trip), { 'content-disposition': `attachment; filename="${file}"` });
      }
    }
    if (first === 'versions' && second) {
      const [id, ...rest] = second.split('.');
      const trip = getTrip(id);
      const key = rest.join('.');
      if (third === 'map') {
        const other = url.searchParams.get('compare');
        return send(res, 200, versionMap(trip, key, other ? other.slice(other.indexOf('.') + 1) : undefined));
      }
      if (third === 'story') {
        return send(res, 200, story(trip, second, { others: url.searchParams.getAll('with'), costs: url.searchParams.get('costs') !== 'off' }));
      }
      if (!third) {
        const { plan, title } = planByKey(trip, key);
        return send(res, 200, { id: second, title, plan: planView(trip, plan) });
      }
    }
    throw new ActionError('Not found', 404);
  }

  function files(res: ServerResponse, url: URL) {
    const requested = url.pathname === '/data/outline.geojson' ? join(dist, 'data', 'outline.geojson') : join(dist, 'web', normalize(decodeURIComponent(url.pathname)));
    const inside = requested.startsWith(join(dist, 'web') + sep) || requested === join(dist, 'data', 'outline.geojson');
    const file = inside && existsSync(requested) && statSync(requested).isFile() ? requested : join(dist, 'web', 'index.html');
    if (!existsSync(file)) return send(res, 404, { error: 'The screens are not built' });
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': file.includes(`${sep}assets${sep}`) ? 'max-age=31536000, immutable' : 'no-cache' });
    res.end(readFileSync(file));
  }

  const server = createServer((req, res) => {
    void (async () => {
      try {
        const url = new URL(req.url ?? '/', 'http://app');
        // Refuses a page elsewhere that points its own name at this computer.
        const host = (req.headers.host ?? '').replace(/:\d+$/, '');
        if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) return send(res, 403, { error: 'Open the app as http://localhost' });
        if (url.pathname.startsWith('/api/')) await api(req, res, url);
        else files(res, url);
      } catch (error) {
        if (error instanceof ActionError) return send(res, error.status, { error: error.message });
        if (error instanceof URIError) return send(res, 400, { error: 'Bad address' });
        console.error(error);
        send(res, 500, { error: 'Something went wrong. Your data has not changed.' });
      }
    })();
  });
  server.on('close', () => listeners.forEach((l) => l.end()));
  return server;
}
