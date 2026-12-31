// The presenting port (specs/0009, SHOW-7): a second address for other devices at home. It can only
// show a presentation and take feedback, and refuses anything without the code in the app's link.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { runAction } from './actions/index.ts';
import { ActionError } from './errors.ts';
import { readBody, send, serveFile, serveOutline, servePhoto, serveStory } from './serve.ts';
import type { Store } from './store.ts';

const CODE = 'present_code';
const newCode = () => randomBytes(12).toString('base64url');

export function presentCode(store: Store): string {
  const code = store.setting(CODE);
  if (code) return code;
  return changePresentCode(store);
}

export function changePresentCode(store: Store): string {
  const code = newCode();
  store.setSetting(CODE, code);
  return code;
}

const matches = (given: string | null | undefined, code: string) =>
  typeof given === 'string' && given.length === code.length && timingSafeEqual(Buffer.from(given), Buffer.from(code));

/** `announce` tells the app's open screens that a trip changed. */
export function createPresentingApp(store: Store, announce: (trip: string) => void) {
  return createServer((req, res) => {
    void (async () => {
      try {
        const url = new URL(req.url ?? '/', 'http://app');
        const code = presentCode(store);
        // The link carries the code once. A cookie carries it after that, to the page's own requests.
        const linked = matches(url.searchParams.get('code'), code);
        const cookie = /(?:^|;\s*)present=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
        if (!linked && !matches(cookie, code)) throw new ActionError('Open the link or QR code shown in Holiday Planner', 403);

        if (req.method === 'POST') {
          if (url.pathname !== '/api/actions/feedback.add') throw new ActionError('This address can only present and take feedback', 403);
          const body = (await readBody(req)) as { input?: unknown };
          const result = runAction(store, 'feedback.add', body.input ?? {}, { actor: 'user' });
          announce(result.trip);
          return send(res, 200, result);
        }
        if (req.method !== 'GET') throw new ActionError('This address can only present and take feedback', 405);

        const [first, second, third, fourth, ...rest] = url.pathname.slice(1).split('/').map(decodeURIComponent);
        if (url.pathname === '/') {
          const headers: Record<string, string> = linked ? { 'set-cookie': `present=${code}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000` } : {};
          return serveFile(res, 'present.html', headers);
        }
        if (first === 'assets' && second && !third) return serveFile(res, `assets/${second}`);
        if (url.pathname === '/data/outline.geojson') return serveOutline(res);
        if (first === 'api' && second === 'versions' && third && fourth === 'story' && !rest.length) return serveStory(res, store, third, url);
        if (first === 'api' && second === 'photos' && third && fourth && !rest.length) return servePhoto(res, store, third, fourth);
        throw new ActionError('This address can only present and take feedback', 403);
      } catch (error) {
        if (error instanceof ActionError) return send(res, error.status, { error: error.message });
        if (error instanceof URIError) return send(res, 400, { error: 'Bad address' });
        console.error(error);
        send(res, 500, { error: 'Something went wrong. Your data has not changed.' });
      }
    })();
  });
}
