// Makes the 4K video of one step of a presentation (specs/0009, SHOW-20): it opens the recording page
// in a browser, steps through the movement frame by frame, and hands the pictures to ffmpeg.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import type { Clip } from '../web/record.ts';
import { composeClip } from './compose.ts';

export const FPS = 30;
/** No movement lasts longer (SHOW-19). */
const LONGEST_MS = 2000;
/** The last picture is given this many frames, so that a player has it to stop on. */
const LAST_FRAMES = 3;

export interface Job {
  /** The recording page, with the presentation to draw. */
  url: string;
  /** Changes when what the page would draw has changed. */
  stamp: string;
  screen: number;
  step: number;
  /** The video runs through every step up to this one, as the route played to its end (SHOW-3). */
  through?: boolean;
}

/** The 4K video of a step, and its 1920 by 1080 copy for a screen that cannot play that (SHOW-20). */
export interface Video {
  video: Buffer;
  hd?: Buffer;
}

async function encode(frames: AsyncIterable<Buffer>): Promise<Video> {
  const dir = await mkdtemp(join(tmpdir(), 'hp-video-'));
  const file = join(dir, 'step.mp4');
  const small = join(dir, 'step.hd.mp4');
  const h264 = (level: string, to: string) => ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-profile:v', 'high', '-level', level, '-color_range', 'tv', '-movflags', '+faststart', to];
  try {
    const ffmpeg = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
      '-filter_complex', '[0:v]scale=in_range=pc:out_range=tv,format=yuv420p,split[uhd][full];[full]scale=1920:1080:flags=lanczos[hd]',
      '-map', '[uhd]', ...h264('5.1', file), '-map', '[hd]', ...h264('4.1', small)], { stdio: ['pipe', 'ignore', 'pipe'] });
    let said = '';
    ffmpeg.stderr.on('data', (chunk) => {
      said = `${said}${String(chunk)}`.slice(-500);
    });
    const ended = new Promise<number | null>((done, fail) => {
      ffmpeg.on('error', fail);
      ffmpeg.on('close', done);
    });
    // A program that stops early is reported by how it ended.
    ffmpeg.stdin.on('error', () => {});
    for await (const frame of frames) {
      if (!ffmpeg.stdin.write(frame)) await Promise.race([new Promise((done) => ffmpeg.stdin.once('drain', done)), ended]);
    }
    ffmpeg.stdin.end();
    if ((await ended) !== 0) throw new Error(`ffmpeg failed: ${said}`);
    return { video: await readFile(file), hd: await readFile(small) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export function createRecorder() {
  let browser: Browser | undefined;
  let open: { key: string; page: Page } | undefined;
  let queue: Promise<unknown> = Promise.resolve();

  async function pageFor({ url, stamp }: Job) {
    const key = `${url} ${stamp}`;
    if (open?.key === key && !open.page.isClosed()) return open.page;
    if (!browser?.isConnected()) browser = await chromium.launch();
    await open?.page.context().close().catch(() => {});
    open = undefined;
    // 1920 by 1080 with two pixels each way for every one: the layout of the TV page, drawn at 4K.
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    await page.goto(url);
    await page.waitForFunction(() => window.hpRecording, undefined, { timeout: 30_000 });
    open = { key, page };
    return page;
  }

  /** The legs of the route drawn one after another, each lasting as long as it does alone (SHOW-3). */
  async function whole(page: Page, { screen, step }: Job) {
    const picture = () => page.screenshot({ type: 'jpeg', quality: 95 });
    async function* frames() {
      for (let leg = 1; leg <= step; leg += 1) {
        const length = Math.min(LONGEST_MS, await page.evaluate(([s, t]) => window.hpRecording!.move(s, t), [screen, leg]));
        for (let at = 0; at * 1000 / FPS < length; at += 1) {
          await page.evaluate((ms) => window.hpRecording!.seek(ms), at * 1000 / FPS);
          yield await picture();
        }
      }
      await page.evaluate(() => window.hpRecording!.settle());
      const last = await picture();
      for (let i = 0; i < LAST_FRAMES; i += 1) yield last;
    }
    return encode(frames());
  }

  async function record(job: Job) {
    const page = await pageFor(job);
    if (job.through) return whole(page, job);
    const length = Math.min(LONGEST_MS, await page.evaluate(([screen, step]) => window.hpRecording!.move(screen, step), [job.screen, job.step]));
    const picture = () => page.screenshot({ type: 'jpeg', quality: 95 });
    const clip = await page.evaluate((screen) => window.hpRecording!.clip(screen), job.screen);
    if (clip) return withClip(page, clip, length);
    async function* frames() {
      for (let at = 0; at * 1000 / FPS < length; at += 1) {
        await page.evaluate((ms) => window.hpRecording!.seek(ms), at * 1000 / FPS);
        yield await picture();
      }
      await page.evaluate(() => window.hpRecording!.settle());
      const last = await picture();
      for (let i = 0; i < LAST_FRAMES; i += 1) yield last;
    }
    return encode(frames());
  }

  /** A highlight with a clip: its card is drawn alone and laid over the clip (CLIP-4). */
  async function withClip(page: Page, clip: Clip, length: number) {
    const kept = await page.context().request.get(new URL(clip.url, page.url()).href);
    if (!kept.ok()) throw new Error(`The clip answered ${kept.status()}`);
    const card: Buffer[] = [];
    const alone = async () => {
      await page.evaluate(() => window.hpRecording!.cardOnly(true));
      card.push(await page.screenshot({ type: 'png', omitBackground: true }));
      await page.evaluate(() => window.hpRecording!.cardOnly(false));
    };
    for (let at = 0; at * 1000 / FPS < length; at += 1) {
      await page.evaluate((ms) => window.hpRecording!.seek(ms), at * 1000 / FPS);
      await alone();
    }
    await page.evaluate(() => window.hpRecording!.settle());
    await alone();
    const still = await page.screenshot({ type: 'jpeg', quality: 95 });
    return composeClip({ clip: await kept.body(), card, still, photo: clip.photo, box: clip.box });
  }

  return {
    /** One at a time: each uses all the computer it is given. */
    record(job: Job) {
      const next = queue.then(() => record(job));
      // A page that failed is not used again.
      queue = next.catch(async () => {
        await open?.page.context().close().catch(() => {});
        open = undefined;
      });
      return next;
    },
    async close() {
      await browser?.close();
    },
  };
}
export type Recorder = ReturnType<typeof createRecorder>;
