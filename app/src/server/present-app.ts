// The presenting port (specs/0009, SHOW-7): a second address for other devices at home. It can only
// show a presentation and take feedback, and refuses anything without the code in the app's link. The
// TV's browser has a shorter code of its own, which lets it show what the remote says and no more.
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { runAction } from './actions/index.ts';
import { ActionError } from './errors.ts';
import { readBody, send, serveClip, serveFile, serveOutline, servePhoto, serveStory } from './serve.ts';
import { sendVideo } from '../cast/video.ts';
import type { Caster } from './caster.ts';
import type { Videos } from './videos.ts';
import { cast, setShow, type Shows } from './show.ts';
import type { Store } from './store.ts';

const CODE = 'present_code';
const TV_CODE = 'tv_code';
const newCode = () => randomBytes(12).toString('base64url');
/** Typed with a TV remote, so it is short and has no letters that look like each other. */
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const newTvCode = () => Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
/** With a short code, guessing has to be slow. */
const GUESSES_A_MINUTE = 20;

function kept(store: Store, name: string, make: () => string): string {
  const value = store.setting(name);
  if (value) return value;
  const made = make();
  store.setSetting(name, made);
  return made;
}
export const presentCode = (store: Store) => kept(store, CODE, newCode);
export const tvCode = (store: Store) => kept(store, TV_CODE, newTvCode);

export function changePresentCode(store: Store): string {
  store.setSetting(CODE, newCode());
  store.setSetting(TV_CODE, newTvCode());
  return presentCode(store);
}

const matches = (given: string | null | undefined, code: string) =>
  typeof given === 'string' && given.length === code.length && timingSafeEqual(Buffer.from(given), Buffer.from(code));
const cookieOf = (header: string | undefined, name: string) => new RegExp(`(?:^|;\\s*)${name}=([\\w-]+)`).exec(header ?? '')?.[1];
const keep = (name: string, value: string): Record<string, string> => ({ 'set-cookie': `${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000` });
const ONLY = 'This address can only present and take feedback';

export interface Hooks {
  /** Tells the app's open screens, and the TV, that a trip changed. */
  announce(trip: string): void;
  shows: Shows;
  /** Absent where nothing can be cast, as in some tests. */
  caster?: Caster;
  videos?: Videos | null;
}

export function createPresentingApp(store: Store, { announce, shows, caster, videos }: Hooks) {
  let wrong: number[] = [];
  return createServer((req, res) => {
    void (async () => {
      try {
        const url = new URL(req.url ?? '/', 'http://app');
        const code = presentCode(store);
        const [first, second, third, fourth, ...rest] = url.pathname.slice(1).split('/').map(decodeURIComponent);

        // The TV's address, which can be bookmarked.
        if (req.method === 'GET' && first === 'tv' && second && !third) {
          wrong = wrong.filter((at) => at > Date.now() - 60_000);
          if (wrong.length >= GUESSES_A_MINUTE) throw new ActionError('Too many wrong addresses. Wait a minute.', 429);
          const tv = tvCode(store);
          if (!matches(second.toLowerCase(), tv)) {
            wrong.push(Date.now());
            throw new ActionError('Type the TV address shown in Holiday Planner', 403);
          }
          caster?.pageOpened();
          return serveFile(res, 'tv.html', keep('tv', tv));
        }

        // The link carries the code once. A cookie carries it after that, to the page's own requests.
        const linked = matches(url.searchParams.get('code'), code);
        const full = linked || matches(cookieOf(req.headers.cookie, 'present'), code);
        if (!full && !matches(cookieOf(req.headers.cookie, 'tv'), tvCode(store))) throw new ActionError('Open the link or QR code shown in Holiday Planner', 403);

        // The TV says when a video will not play, and draws the page instead (SHOW-20).
        if (req.method === 'POST' && url.pathname === '/api/show/failed') {
          const { video } = (await readBody(req)) as { video?: unknown };
          videos?.cannotPlay(String(video).replace(/^\/api\/videos\/|\.mp4$/g, ''));
          shows.refresh();
          return send(res, 200, shows.state);
        }
        if (url.pathname === '/api/cast' && caster && full && (req.method === 'GET' || req.method === 'POST')) return await cast(req, res, caster);
        if (req.method === 'POST' && full) {
          if (url.pathname === '/api/show') return await setShow(req, res, store, shows);
          if (url.pathname !== '/api/actions/feedback.add') throw new ActionError(ONLY, 403);
          const body = (await readBody(req)) as { input?: unknown };
          const result = runAction(store, 'feedback.add', body.input ?? {}, { actor: 'user' });
          announce(result.trip!);
          return send(res, 200, result);
        }
        if (req.method !== 'GET') throw new ActionError(ONLY, req.method === 'POST' ? 403 : 405);

        if (url.pathname === '/' && full) return serveFile(res, 'present.html', linked ? keep('present', code) : {});
        // The page the videos are made from (SHOW-20).
        if (url.pathname === '/record' && full) return serveFile(res, 'record.html', linked ? keep('present', code) : {});
        if ((first === 'assets' || first === 'tv-assets') && second && !third) return serveFile(res, `${first}/${second}`);
        if (url.pathname === '/data/outline.geojson') return serveOutline(res);
        if (first === 'api' && second === 'videos' && third && !fourth) {
          const video = videos?.read(third.replace(/\.mp4$/, ''));
          if (!video) throw new ActionError('There is no such video', 404);
          return sendVideo(req, res, video);
        }
        if (first === 'api' && second === 'clips' && third && !fourth) return serveClip(req, res, store, third);
        if (url.pathname === '/api/show') return send(res, 200, shows.state);
        if (url.pathname === '/api/show/events') return shows.watch(req, res);
        if (first === 'api' && second === 'versions' && third && fourth === 'story' && !rest.length) return serveStory(res, store, third, url);
        if (first === 'api' && second === 'photos' && third && fourth && !rest.length) return servePhoto(res, store, third, fourth, url);
        throw new ActionError(ONLY, 403);
      } catch (error) {
        if (error instanceof ActionError) return send(res, error.status, { error: error.message });
        if (error instanceof URIError) return send(res, 400, { error: 'Bad address' });
        console.error(error);
        send(res, 500, { error: 'Something went wrong. Your data has not changed.' });
      }
    })();
  });
}
