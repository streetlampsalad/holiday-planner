// The 4K videos of a presentation (specs/0009, SHOW-20), made for real from the app's own pages.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { legsOf, MOVING_MS } from '../../src/present/steps.ts';
import { createRecorder } from '../../src/recorder/record.ts';
import { picture } from '../fixtures.ts';
import { expect, fixture, test } from './fixtures.ts';

test.use({ launchOptions: { args: [] } });

const probe = (file: string) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,codec_name,pix_fmt:format=duration', '-of', 'json', file]).toString()) as { streams: { width: number; height: number; codec_name: string; pix_fmt: string }[]; format: { duration: string } };

/** How alike two pictures are, in decibels: above 30 a difference is hard to see. */
function likeness(a: string, b: string) {
  const said = spawnSync('ffmpeg', ['-hide_banner', '-i', a, '-i', b, '-lavfi', '[0:v]format=yuv420p[a];[1:v]format=yuv420p[b];[a][b]psnr', '-f', 'null', '-']).stderr.toString();
  const found = /average:([\d.]+|inf)/.exec(said);
  if (!found) throw new Error(said.slice(-500));
  return found[1] === 'inf' ? Infinity : Number(found[1]);
}

test('SHOW-20, SHOW-21: a step of each kind of screen is a 4K video, at most 2 seconds long, that ends as the page does', async ({ app, browser }) => {
  test.setTimeout(240_000);
  const data = fixture('europe-2026.json');
  data.options[0].versions[1].stops.find((s: { place: string }) => s.place === 'salzburg').activities = [{ name: 'Fortress', days: 1, highlight: true }];
  const id = await app.load(data);
  const version = `${id}.A.2`;
  const { code } = (await app.get('/api/present')) as { code: string };
  const story = await app.get(`/api/versions/${version}/story`);
  const salzburg = story.screens.findIndex((s: { place?: string }) => s.place === 'Salzburg');
  await app.post('place.set_photo', { trip: id, place: 'salzburg', mime: 'image/jpeg', data_base64: picture('Salzburg') });
  await app.post('activity.set_photo', { trip: id, place: 'salzburg', activity: 'Fortress', mime: 'image/jpeg', data_base64: picture('Fortress') });
  const url = `${app.presenting}/record?code=${code}#${version}?`;

  const dir = mkdtempSync(join(tmpdir(), 'hp-record-'));
  const recorder = createRecorder();
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
  try {
    const page = await context.newPage();
    await page.goto(url);
    await page.waitForFunction(() => window.hpRecording);
    // The cover, the first leg of the route, the way to a stop, its photo and its highlight.
    for (const [screen, step] of [[0, 0], [1, 1], [salzburg, 1], [salzburg, 2], [salzburg + 1, 0]]) {
      const name = `screen ${screen}, step ${step}`;
      const video = join(dir, `${screen}-${step}.mp4`);
      const made = await recorder.record({ url, stamp: 'one', screen, step });
      writeFileSync(video, made.video);
      const { streams, format } = probe(video);
      expect(streams[0], name).toEqual({ codec_name: 'h264', width: 3840, height: 2160, pix_fmt: 'yuv420p' });
      const small = join(dir, `${screen}-${step}.hd.mp4`);
      writeFileSync(small, made.hd!);
      expect(probe(small).streams[0], name).toEqual({ codec_name: 'h264', width: 1920, height: 1080, pix_fmt: 'yuv420p' });
      expect(probe(small).format.duration, name).toBe(format.duration);
      expect(Number(format.duration), name).toBeGreaterThan(0.3);
      expect(Number(format.duration), name).toBeLessThanOrEqual(2.1);

      await page.evaluate(([s, t]) => window.hpRecording!.move(s, t), [screen, step]);
      await page.evaluate(() => window.hpRecording!.settle());
      const still = join(dir, `${screen}-${step}.png`);
      await page.screenshot({ path: still });
      const last = join(dir, `${screen}-${step}-last.png`);
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-sseof', '-0.05', '-i', video, '-frames:v', '1', last]);
      expect(likeness(last, still), name).toBeGreaterThan(30);
      // And it moved: the first picture is not the last.
      const first = join(dir, `${screen}-${step}-first.png`);
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', video, '-frames:v', '1', first]);
      expect(likeness(first, last), name).toBeLessThan(45);
    }
  } finally {
    await context.close();
    await recorder.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('SHOW-3: the video of the whole route lasts as long as its legs, and ends on the finished route', async ({ app, browser }) => {
  test.setTimeout(240_000);
  const id = await app.load('europe-2026.json');
  const { code } = (await app.get('/api/present')) as { code: string };
  const url = `${app.presenting}/record?code=${code}#${id}.A.2?`;
  const story = await app.get(`/api/versions/${id}.A.2/story`);
  const legs = legsOf(story);

  const dir = mkdtempSync(join(tmpdir(), 'hp-record-'));
  const recorder = createRecorder();
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
  try {
    const video = join(dir, 'route.mp4');
    writeFileSync(video, (await recorder.record({ url, stamp: 'one', screen: 1, step: legs, through: true })).video);
    const { streams, format } = probe(video);
    expect(streams[0]).toEqual({ codec_name: 'h264', width: 3840, height: 2160, pix_fmt: 'yuv420p' });
    // Each leg as long as it is alone, and the last picture held for a moment.
    expect(Math.abs(Number(format.duration) - (legs * MOVING_MS) / 1000 - 0.1)).toBeLessThan(0.1);

    const page = await context.newPage();
    await page.goto(url);
    await page.waitForFunction(() => window.hpRecording);
    await page.evaluate(([s, t]) => window.hpRecording!.move(s, t), [1, legs]);
    await page.evaluate(() => window.hpRecording!.settle());
    const still = join(dir, 'route.png');
    await page.screenshot({ path: still });
    const last = join(dir, 'route-last.png');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-sseof', '-0.05', '-i', video, '-frames:v', '1', last]);
    expect(likeness(last, still)).toBeGreaterThan(30);
  } finally {
    await context.close();
    await recorder.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
