// The HTTP server: reads, the actions, and the built screens.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { isHomeAddress } from '../cast/find.ts';
import { describeActions, isLookup, runAction, runLookup, type Result } from './actions/index.ts';
import { listRemoved, putBack } from './actions/removed.ts';
import { ActionError } from './errors.ts';
import { photoInput } from './photos/choose.ts';
import { keepPhotos } from './photos/keep.ts';
import { Unreachable, type PhotoSource } from './photos/wikimedia.ts';
import { exportTrip } from './exchange.ts';
import { searchPlaces } from './places.ts';
import { changePresentCode, presentCode, tvCode } from './present-app.ts';
import { priced, pricedTrip, readBody, readVideoBody, send, sendPicture, serveClip, serveFile, serveOutline, servePhoto, serveStory } from './serve.ts';
import type { TrimClip } from './recorder.ts';
import { createCaster, LAST as CAST_USED, type Screens } from './caster.ts';
import { createVideos, type MakeVideo } from './videos.ts';
import { cast, createShows, setShow } from './show.ts';
import { fromShareLink, type ShareReader } from './share.ts';
import { keepRates, type RateSource } from './rates.ts';
import { askTheNetwork, findParks, holidayRegions, regionsOf, type Net } from './sources.ts';
import type { Store } from './store.ts';
import { comparison, planByKey, planView, tripSummary, tripView, versionMap } from './views.ts';
import { periodsView, wantedView, yearView } from './when-views.ts';

export interface Settings {
  basemapStyleUrl: string;
  readShare: ShareReader;
  /** Where exchange rates come from. None in most tests. */
  rates?: RateSource;
  clock?: () => Date;
  /** This computer's address on the home network, when the user has turned sharing on (SHOW-7). */
  presentBind?: string;
  presentPort?: number;
  /** How Cast screens are found (SHOW-12). */
  screens?: Screens;
  /** How long the TV page waits for a press before going black (SHOW-20). */
  restMs?: number;
  /** What makes the 4K videos, and where they are kept (SHOW-20). Without it the TV draws the page. */
  videos?: { record: MakeVideo; dir: string; appUrl: string; build: string };
  /** What shortens an added video (specs/0016). Without it none can be added. */
  trimClip?: TrimClip;
  /** How the lookups ask their sources; tests give their own. */
  net?: Net;
  /** Where photos are looked up. Null when that is turned off (PIC-6). */
  photos?: PhotoSource | null;
  /** How long to wait before looking again when the source does not answer. */
  photoRetry?: number;
}

export function createApp(store: Store, settings: Settings) {
  const listeners = new Set<ServerResponse>();
  const getTrip = (id: string) => pricedTrip(store, id);

  const address = (key: string) => `/api/videos/${key}.mp4`;
  const videos = settings.videos && createVideos(store, {
    dir: settings.videos.dir,
    record: settings.videos.record,
    build: settings.videos.build,
    pageFor: (choice) => `${settings.videos!.appUrl}/record?code=${presentCode(store)}#${choice.version}?${[...choice.others.map((id) => `with=${encodeURIComponent(id)}`), ...(choice.costs ? [] : ['costs=off'])].join('&')}`,
    ready: () => shows.refresh(),
  });
  const shows = createShows(settings.restMs, () => void caster.stop(), (show) => {
    if (!videos) return {};
    try {
      videos.want(show, show.screen);
      const { video, next, ready } = videos.keysFor(show);
      return { ...(video ? { video: address(video) } : { live: true, ready }), ...(next ? { next: address(next) } : {}) };
    } catch (error) {
      // What was up may have been deleted since.
      if (error instanceof ActionError) return {};
      throw error;
    }
  });
  const announce = (trip: string | null | undefined) => {
    shows.touch();
    for (const listener of listeners) listener.write(`data: ${JSON.stringify({ trip })}\n\n`);
  };
  // Open screens read their prices again when new rates arrive.
  const rates = keepRates(store, settings.rates ?? null, () => announce(null), settings.clock);
  void rates.refresh(true);
  const changed = (res: ServerResponse, result: Result) => {
    announce(result.trip);
    photos?.look();
    send(res, 200, result);
  };
  const source = settings.photos ?? null;
  const photos = source && keepPhotos(store, source, announce, settings.photoRetry);
  /** How another device at home opens a presentation (SHOW-7). */
  const sharing = () => {
    const address = (settings.presentBind ?? '').trim();
    return { code: presentCode(store), tv: tvCode(store), address: isHomeAddress(address) ? address : null, port: settings.presentPort ?? 8081 };
  };

  const caster = createCaster(store, {
    ...settings.screens,
    ownAddress: () => sharing().address,
    tvPage: () => {
      const { address, port, tv } = sharing();
      return `http://${address}:${port}/tv/${tv}`;
    },
  });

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
      const request = { actor, request_id, conversation, replace_typed: body.replace_typed === true } as const;
      if (second === 'place.set_photo' || second === 'activity.set_photo') input = await photoInput(store, second, input as Record<string, unknown>, source);
      if (isLookup(second)) return changed(res, await runLookup(store, second, input, request, settings.net));
      const result = runAction(store, second, input, request);
      changed(res, { ...result, ...extra });
      // A saved version has its videos made at once, where a TV has been cast to (SHOW-20).
      if (second === 'draft.save' && videos && store.setting(CAST_USED)) videos.want({ version: `${result.trip}.${String(result.option)}.${String(result.version)}`, others: [], costs: true });
      return;
    }
    // The person putting back something an assistant removed or replaced (AI-11).
    if (req.method === 'POST' && first === 'removed' && second) {
      const { overwrite } = (await readBody(req)) as { overwrite?: unknown };
      return changed(res, putBack(store, second, overwrite === true));
    }
    // Not an action: the code is no part of a trip, and the assistant has no use for it.
    if (req.method === 'POST' && first === 'present' && second === 'code') {
      await readBody(req);
      changePresentCode(store);
      shows.disconnect();
      await caster.stop();
      return send(res, 200, sharing());
    }
    // This computer as the remote for the TV (SHOW-12).
    if (req.method === 'POST' && first === 'show' && !second) return setShow(req, res, store, shows);
    if (first === 'cast' && !second && (req.method === 'GET' || req.method === 'POST')) return cast(req, res, caster);
    // The video itself, which activity.set_clip then puts on a highlight (specs/0016).
    if (req.method === 'POST' && first === 'clips' && !second) {
      if (!settings.trimClip) throw new ActionError('Videos cannot be added without the part of the app that handles them', 409);
      const start = Math.max(0, Number(url.searchParams.get('start')) || 0);
      const added = await readVideoBody(req, 400 * 1024 * 1024);
      return send(res, 200, { clip: store.addClip(await settings.trimClip(added, start)) });
    }
    if (req.method !== 'GET') throw new ActionError('Data changes only through /api/actions', 405);
    if (first === 'clips' && second && !third) return serveClip(req, res, store, second);
    if (first === 'show') return second === 'events' ? void shows.watch(req, res) : send(res, 200, shows.state);
    if (first === 'present' && !second) return send(res, 200, sharing());

    if (first === 'health') return send(res, 200, { ok: true });
    if (first === 'config') return send(res, 200, { basemapStyleUrl: settings.basemapStyleUrl });
    if (first === 'actions') return send(res, 200, describeActions());
    if (first === 'removed') return send(res, 200, listRemoved(store));
    if (first === 'places') return send(res, 200, searchPlaces(url.searchParams.get('q') ?? ''));
    // Lists to choose from for the lookups (specs/0011). A source that cannot be reached says so.
    if (first === 'parks' || first === 'regions') {
      const net = settings.net ?? askTheNetwork;
      const country = url.searchParams.get('country') ?? '';
      try {
        if (first === 'parks') return send(res, 200, await findParks(net, url.searchParams.get('q') ?? ''));
        if (!/^[A-Z]{2}$/.test(country)) throw new ActionError('Give a two letter country code such as AT');
        return send(res, 200, { statistical: regionsOf(country), holiday: await holidayRegions(net, country).catch(() => null) });
      } catch (error) {
        if (error instanceof ActionError) throw error;
        throw new ActionError((error as Error).message, 502);
      }
    }
    if (first === 'events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      res.write(': ready\n\n');
      listeners.add(res);
      req.on('close', () => listeners.delete(res));
      return;
    }
    if (first === 'images' && second) return sendPicture(res, store, second);
    if (first === 'photo-search') {
      if (!source) throw new ActionError('Looking up photos is turned off. Use a picture file instead.', 409);
      try {
        return send(res, 200, await source.search((url.searchParams.get('q') ?? '').trim().slice(0, 200)));
      } catch (error) {
        if (error instanceof Unreachable) throw new ActionError(`${error.message}. Try again in a minute, or use a picture file.`, 502);
        throw error;
      }
    }
    if (first === 'photos' && second && third) return servePhoto(res, store, second, third, url);
    if (first === 'trips' || first === 'versions') void rates.refresh();
    if (first === 'trips' && !second) return send(res, 200, store.all().map((trip) => tripSummary(priced(store, trip))));
    if (first === 'trips' && second) {
      const trip = getTrip(second);
      if (!third) return send(res, 200, tripView(trip));
      if (third === 'compare') return send(res, 200, comparison(trip, url.searchParams.getAll('v')));
      if (third === 'when') {
        const { plan } = planByKey(trip, url.searchParams.get('v') ?? '');
        if (!fourth) return send(res, 200, periodsView(trip, plan, url.searchParams.getAll('d')));
        if (fourth === 'year') return send(res, 200, yearView(trip, plan, url.searchParams.has('year') ? Number(url.searchParams.get('year')) : null));
        if (fourth === 'events') return send(res, 200, wantedView(trip, plan));
      }
      if (third === 'conversations' && fourth) {
        const conversation = trip.conversations.find((c) => c.id === fourth);
        if (!conversation) throw new ActionError('There is no such conversation', 404);
        return send(res, 200, conversation);
      }
      if (third === 'export') {
        const file = `${trip.name.replace(/[^\w -]+/g, '').trim() || 'trip'}.trip.json`;
        return send(res, 200, exportTrip(trip, (image) => store.image(image)), { 'content-disposition': `attachment; filename="${file}"` });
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
      if (third === 'story') return serveStory(res, store, second, url);
      if (!third) {
        const { plan, title } = planByKey(trip, key);
        return send(res, 200, { id: second, title, plan: planView(trip, plan) });
      }
    }
    throw new ActionError('Not found', 404);
  }

  const server = createServer((req, res) => {
    void (async () => {
      try {
        const url = new URL(req.url ?? '/', 'http://app');
        // Refuses a page elsewhere that points its own name at this computer.
        const host = (req.headers.host ?? '').replace(/:\d+$/, '');
        if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) return send(res, 403, { error: 'Open the app as http://localhost' });
        if (url.pathname.startsWith('/api/')) await api(req, res, url);
        else if (url.pathname === '/data/outline.geojson') serveOutline(res);
        else serveFile(res, decodeURIComponent(url.pathname.slice(1)));
      } catch (error) {
        if (error instanceof ActionError) return send(res, error.status, { error: error.message });
        if (error instanceof URIError) return send(res, 400, { error: 'Bad address' });
        console.error(error);
        send(res, 500, { error: 'Something went wrong. Your data has not changed.' });
      }
    })();
  });
  store.sweepClips();
  server.on('listening', () => photos?.look());
  server.on('close', () => {
    photos?.stop();
    listeners.forEach((l) => l.end());
    shows.disconnect();
    videos?.stop();
    void caster.stop();
  });
  return Object.assign(server, { announce, shows, caster, videos });
}
