// The 4K cast test (specs/0009, SHOW-16): play a still test picture as video on the TV, keep it
// there, and say which size is playing. A cast web page is drawn at 1080p at most; video need not be.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { CastDevice, CastError, MEDIA_RECEIVER, type ReceiverApp } from './device.ts';
import { CAST_PORT } from './find.ts';
import { chooseDevice, explain, minutes, pause, type CastTest } from './run.ts';

const VIDEOS = [
  { name: '4k', title: '4K video (3840 x 2160)' },
  { name: '1080p', title: '1080p copy (1920 x 1080)' },
] as const;

export type VideoTest = Omit<CastTest, 'loadMs' | 'reportEveryMs'> & {
  /** How long the device gets to start a video, and how often it is asked how it is doing. */
  playMs?: number;
  askEveryMs?: number;
};

interface MediaMessage {
  type?: string;
  status?: { playerState?: string; idleReason?: string; media?: { contentId?: string }; videoInfo?: { width?: number; height?: number } }[];
}

/** Answers with a video, or with the piece of it that was asked for. */
export function sendVideo(req: IncomingMessage, res: ServerResponse, file: Buffer) {
  const headers = { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'access-control-allow-origin': '*', 'cache-control': 'no-store' };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  let [start, end] = [0, file.length - 1];
  if (range && (range[1] || range[2])) {
    if (!range[1]) start = Math.max(0, file.length - Number(range[2]));
    else {
      start = Number(range[1]);
      if (range[2]) end = Math.min(end, Number(range[2]));
    }
    if (start > end) return res.writeHead(416, { 'content-range': `bytes */${file.length}` }).end();
    res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${file.length}`, 'content-length': end - start + 1 });
  } else {
    res.writeHead(200, { ...headers, 'content-length': file.length });
  }
  res.end(req.method === 'HEAD' ? undefined : file.subarray(start, end + 1));
}

export const readVideo = (name: string) => readFileSync(new URL(`./video/${name}.mp4`, import.meta.url));

/** Serves the two videos, in whatever pieces the device asks for. */
export function videoServer(code: string, onAsk: (name: string) => void) {
  const files = new Map<string, Buffer>(VIDEOS.map(({ name }) => [`/t/${code}/${name}.mp4`, readVideo(`test-${name}`)]));
  return createServer((req, res) => {
    const path = (req.url ?? '').split('?')[0];
    const file = files.get(path);
    if (!file || (req.method !== 'GET' && req.method !== 'HEAD')) return res.writeHead(404).end();
    onAsk(path.slice(path.lastIndexOf('/') + 1, -4));
    sendVideo(req, res, file);
  });
}

export async function runVideoTest(test: VideoTest): Promise<boolean> {
  const { ownAddress, log, stop, port = 8082, castPort = CAST_PORT, stayMs = 120_000, connectMs = 10_000, playMs = 30_000, askEveryMs = 5_000 } = test;
  const code = randomBytes(6).toString('hex');
  const asked = new Set<string>();
  const server = videoServer(code, (name) => asked.add(name));
  let device: CastDevice | undefined;
  let app: ReceiverApp | undefined;
  let tv = test.tvName ? undefined : test.tvAddress;
  let playing = false;

  // What the device last said about the video.
  let refused: string | undefined;
  let heard = 0;
  let size: { width?: number; height?: number } | undefined;
  const listen = (message: MediaMessage) => {
    if (['LOAD_FAILED', 'LOAD_CANCELLED', 'INVALID_REQUEST'].includes(message.type ?? '')) refused = message.type;
    const status = message.status?.[0];
    if (message.type !== 'MEDIA_STATUS' || !status) return;
    if (status.idleReason === 'ERROR') refused = 'it reported an error';
    if (status.playerState !== 'PLAYING' && status.playerState !== 'BUFFERING') return;
    if (status.playerState === 'PLAYING') heard ||= 1;
    if (heard) heard = Date.now();
    if (status.videoInfo?.width) size = status.videoInfo;
  };

  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '0.0.0.0', () => resolve());
    });
    const listening = server.address();
    const base = `http://${ownAddress}:${typeof listening === 'object' && listening ? listening.port : port}/t/${code}`;

    tv = await chooseDevice(test, 'cast4k');
    device = await CastDevice.connect(tv, castPort, connectMs);
    log(`Connected to the Cast device at ${tv}.`);
    app = await device.launch(MEDIA_RECEIVER.appId, MEDIA_RECEIVER.namespace, 20_000);
    const send = device.talk<MediaMessage>(app, MEDIA_RECEIVER.namespace, listen);

    let chosen: (typeof VIDEOS)[number] | undefined;
    for (const video of VIDEOS) {
      refused = undefined;
      heard = 0;
      size = undefined;
      log(`Asking it to play the ${video.title}.`);
      // A queue of one, repeated, so that the minute long video stays on the screen.
      send({
        type: 'QUEUE_LOAD', startIndex: 0, repeatMode: 'REPEAT_SINGLE',
        items: [{ autoplay: true, media: { contentId: `${base}/${video.name}.mp4`, contentType: 'video/mp4', streamType: 'BUFFERED' } }],
      });
      const sent = Date.now();
      while (!heard && !refused && Date.now() - sent < playMs) {
        await pause(Math.min(500, askEveryMs), stop);
        send({ type: 'GET_STATUS' });
      }
      if (heard) {
        chosen = video;
        break;
      }
      if (!asked.size) {
        throw new CastError('The device never asked this computer for the video. Check that they are on the same network, that Windows Firewall allows Docker, and that the command had --service-ports.');
      }
      log(`It would not play the ${video.title}${refused ? ` (${refused})` : ''}.`);
    }
    if (!chosen) throw new CastError('The device played neither video.');

    playing = true;
    const started = Date.now();
    refused = undefined;
    log(`Playing the ${chosen.title}.`);
    log(`Leave it showing for ${minutes(stayMs)}. Press Ctrl+C to stop sooner.`);
    log('Walk up to the screen: stripes in the first two boxes mean every 4K pixel is drawn. Three flat grey boxes mean it is not.');

    let told = 0;
    let reported = false;
    while (Date.now() - started < stayMs) {
      await pause(askEveryMs, stop);
      send({ type: 'GET_STATUS' });
      if (refused || Date.now() - heard > askEveryMs * 4) {
        throw new CastError(`The video stopped after ${minutes(heard - started)}. Look at what the TV shows now.`);
      }
      if (!reported && size) {
        reported = true;
        log(`The device says the video it is playing is ${size.width} x ${size.height}.`);
      }
      const passed = Math.floor((Date.now() - started) / 60_000);
      if (passed > told) log(`Still playing after ${(told = passed)} min.`);
    }
    if (!reported) log('The device did not say what size it is playing.');
    log(`PASS: the ${chosen.title} played for ${minutes(stayMs)}. Whether the stripes showed is for you to say.`);
    return true;
  } catch (error) {
    if (stop?.aborted && playing) {
      log(`${size ? `The device says it was playing ${size.width} x ${size.height}. ` : ''}Stopped early, so whether the video stays was not tested.`);
      return false;
    }
    await explain(error, log, device ? undefined : tv);
    return false;
  } finally {
    if (device && app) {
      device.stop(app);
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    device?.close();
    server.close();
    server.closeAllConnections();
  }
}
