// The switching test (specs/0009, SHOW-17): move between still 4K screens from the phone, two ways,
// and say how long each move took. Way 1 is Google's built-in player. Way 2 is a page of the app's
// own, on the free receiver, playing the same videos.
import { randomBytes } from 'node:crypto';
import { createServer, type ServerResponse } from 'node:http';
import { renderUnicodeCompact } from 'uqr';
import { CastDevice, CastError, DASHCAST, MEDIA_RECEIVER, type ReceiverApp } from './device.ts';
import { CAST_PORT } from './find.ts';
import { chooseDevice, explain, minutes, pause, type CastTest } from './run.ts';
import { phonePage, tvPage } from './switch-pages.ts';
import { readVideo, sendVideo } from './video.ts';

export const SCREENS = 4;

export type SwitchTest = Omit<CastTest, 'loadMs' | 'reportEveryMs'> & {
  /** How long the TV gets to show a screen that was asked for. */
  playMs?: number;
};

type Way = 1 | 2;
interface MediaMessage {
  type?: string;
  status?: { mediaSessionId?: number; playerState?: string; currentItemId?: number }[];
}
interface Shown { seq?: number; width?: number; height?: number; error?: string }

const NAMES = { 1: 'Way 1 (the built-in player)', 2: "Way 2 (the app's own page)" };
const plain = (value: unknown) => String(value).replace(/[^\x20-\x7e]/g, '').slice(0, 200);
const seconds = (ms: number) => (ms / 1000).toFixed(1);

export async function runSwitchTest(test: SwitchTest): Promise<boolean> {
  const { ownAddress, log, stop, port = 8082, castPort = CAST_PORT, stayMs = 300_000, connectMs = 10_000, playMs = 20_000 } = test;
  const code = randomBytes(6).toString('hex');
  const videos = new Map(Array.from({ length: SCREENS }, (_, i) => [`/t/${code}/screen-${i + 1}.mp4`, readVideo(`screen-${i + 1}`)]));
  const took: Record<Way, number[]> = { 1: [], 2: [] };

  let device: CastDevice | undefined;
  let app: ReceiverApp | undefined;
  let tv = test.tvName ? undefined : test.tvAddress;
  let base = '';
  let way: Way = 1;
  let screen = 1;
  let last: string | undefined;
  let busy = false;
  let ready = false;
  let pressedAt: number;

  // Way 1: what the player last said it is showing.
  let player: { session?: number; item?: number; playing?: boolean; failed?: string } = {};
  let send: (message: object) => void = () => {};
  const listen = (message: MediaMessage) => {
    if (['LOAD_FAILED', 'LOAD_CANCELLED', 'INVALID_REQUEST'].includes(message.type ?? '')) player.failed = message.type;
    const status = message.status?.[0];
    if (message.type !== 'MEDIA_STATUS' || !status) return;
    player.session = status.mediaSessionId ?? player.session;
    player.item = status.currentItemId ?? player.item;
    player.playing = status.playerState === 'PLAYING';
  };
  // Way 2: the TV page waits for the screen wanted, and reports when it shows.
  let tvLine: ServerResponse | undefined;
  let want = 0;
  let shown: Shown = {};
  const tellTv = () => tvLine?.write(`data: ${JSON.stringify({ seq: ++want, screen, screens: SCREENS })}\n\n`);

  const until = async (met: () => boolean, what: () => string) => {
    const asked = Date.now();
    for (let turn = 1; !met(); turn += 1) {
      if (Date.now() - asked >= playMs) throw new CastError(what());
      await pause(50, stop);
      // The player only says where it is when asked, or when something changes.
      if (way === 1 && turn % 5 === 0) send({ type: 'GET_STATUS' });
    }
  };

  const item = (n: number) => ({ autoplay: true, preloadTime: 10, media: { contentId: `${base}/screen-${n}.mp4`, contentType: 'video/mp4', streamType: 'BUFFERED' } });

  /** Gives the player all the screens, to start at the present one. */
  async function loadQueue() {
    player = {};
    send({ type: 'QUEUE_LOAD', startIndex: screen - 1, repeatMode: 'REPEAT_SINGLE', items: Array.from({ length: SCREENS }, (_, i) => item(i + 1)) });
    await until(() => !!player.playing || !!player.failed, () => `${NAMES[1]} did not show the screen.`);
    if (player.failed) throw new CastError(`${NAMES[1]} would not play the screen (${player.failed}).`);
  }

  /** Puts a way on the TV, showing the present screen. */
  async function start(next: Way) {
    way = next;
    ready = false;
    if (way === 1) {
      app = await device!.launch(MEDIA_RECEIVER.appId, MEDIA_RECEIVER.namespace, 20_000);
      send = device!.talk<MediaMessage>(app, MEDIA_RECEIVER.namespace, listen);
      await loadQueue();
    } else {
      tvLine?.end();
      tvLine = undefined;
      app = await device!.launch(DASHCAST.appId, DASHCAST.namespace, 20_000);
      const open = { url: `${base}/tv`, force: true, reload: false, reload_time: 0 };
      // A receiver that has only just started can miss the first request.
      for (let tries = 0; !tvLine && tries < 3; tries += 1) {
        device!.send(app, DASHCAST.namespace, open);
        for (let waited = 0; !tvLine && waited < playMs / 3; waited += 50) await pause(50, stop);
      }
      if (!tvLine) throw new CastError(`${NAMES[2]} never loaded on the TV.`);
      await pageShows();
    }
    ready = true;
    log(`${NAMES[way]} is on the TV.`);
  }

  async function pageShows() {
    const asked = want + 1;
    tellTv();
    await until(() => shown.seq === asked, () => `${NAMES[2]} did not show the screen.`);
    if (shown.error) throw new CastError(`${NAMES[2]} could not play the screen (${shown.error}).`);
  }

  /** Moves to another screen, and says how long it took to show. */
  async function move(by: number) {
    const to = Math.max(1, Math.min(SCREENS, screen + by));
    if (to === screen) return;
    const from = screen;
    let pressed = Date.now();
    screen = to;
    if (way === 1) {
      const before = player.item;
      player.playing = false;
      send({ type: 'QUEUE_UPDATE', mediaSessionId: player.session, jump: to - from });
      try {
        await until(() => !!player.playing && player.item !== before, () => `${NAMES[1]} did not move to screen ${to}.`);
      } catch (error) {
        if (stop?.aborted) throw error;
        log(`${(error as Error).message} Loading it instead.`);
        pressed = Date.now();
        await loadQueue();
      }
    } else {
      await pageShows();
    }
    const ms = Date.now() - pressed;
    took[way].push(ms);
    last = seconds(ms);
    const size = way === 2 && shown.width ? ` (the video is ${shown.width} x ${shown.height})` : '';
    log(`${NAMES[way]}: screen ${to} showed ${seconds(ms)} s after the press${size}.`);
  }

  /** One thing at a time: a press while the TV is still moving is left out. */
  async function act(action: () => Promise<void>) {
    if (busy || !device) return;
    busy = true;
    try {
      await action();
    } catch (error) {
      if (!stop?.aborted) log(`PROBLEM: ${(error as Error).message}`);
    } finally {
      busy = false;
    }
  }

  const state = () => ({ way, screen, screens: SCREENS, took: last, busy: busy || !ready });
  const server = createServer((req, res) => {
    const path = (req.url ?? '').split('?')[0];
    const video = videos.get(path);
    if (video && (req.method === 'GET' || req.method === 'HEAD')) return sendVideo(req, res, video);
    if (!path.startsWith(`/t/${code}`)) return res.writeHead(404).end();
    const rest = path.slice(code.length + 3);
    const json = () => res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(state()));
    if (req.method === 'GET') {
      if (rest === '' || rest === '/tv') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(rest ? tvPage() : phonePage());
      if (rest === '/state') return json();
      if (rest !== '/events') return res.writeHead(404).end();
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      res.flushHeaders();
      tvLine = res;
      // A page that lost the line and came back is told where things are.
      if (ready) tellTv();
      return;
    }
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 2000) req.destroy();
    });
    req.on('end', async () => {
      let sent: Record<string, unknown>;
      try {
        sent = JSON.parse(body) as Record<string, unknown>;
      } catch {
        return res.writeHead(400).end();
      }
      if (rest === '/shown') {
        shown = { seq: Number(sent.seq), width: Number(sent.width), height: Number(sent.height), error: sent.error ? plain(sent.error) : undefined };
        return res.writeHead(204).end();
      }
      // A still picture left long can burn into an OLED screen, so the wait runs from the last press.
      pressedAt = Date.now();
      if (rest === '/move') await act(() => move(Number(sent.by) > 0 ? 1 : -1));
      else if (rest === '/way') await act(() => start(Number(sent.way) === 2 ? 2 : 1));
      else return res.writeHead(404).end();
      json();
    });
  });

  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '0.0.0.0', () => resolve());
    });
    const listening = server.address();
    base = `http://${ownAddress}:${typeof listening === 'object' && listening ? listening.port : port}/t/${code}`;

    tv = await chooseDevice(test, 'cast4k-switch');
    device = await CastDevice.connect(tv, castPort, connectMs);
    log(`Connected to the Cast device at ${tv}.`);
    busy = true;
    await start(1);
    busy = false;
    log(`On your phone, on the same Wi-Fi, scan this or open ${base}`);
    log(renderUnicodeCompact(base, { border: 2 }));
    log(`Press Next and Back, then try the other way. Press Ctrl+C here when you are done. The picture is taken off the TV after ${minutes(stayMs)} without a press.`);
    pressedAt = Date.now();
    while (Date.now() - pressedAt < stayMs) await pause(Math.min(200, stayMs), stop);
    log(`Nothing was pressed for ${minutes(stayMs)}, so the picture is taken off the TV.`);
    return true;
  } catch (error) {
    if (stop?.aborted && ready) return true;
    await explain(error, log, device ? undefined : tv);
    return false;
  } finally {
    for (const each of [1, 2] as const) {
      if (took[each].length) log(`${NAMES[each]}: ${took[each].length} moves, ${seconds(took[each].reduce((a, b) => a + b, 0) / took[each].length)} s on average, the slowest ${seconds(Math.max(...took[each]))} s.`);
    }
    if (device && app) {
      device.stop(app);
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    device?.close();
    server.close();
    server.closeAllConnections();
  }
}
