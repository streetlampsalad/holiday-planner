// Short video clips for highlights (specs/0016): added from a file where the photo is changed, and
// played when presenting, by the page and in the 4K videos.
import type { Locator, Page } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRecorder } from '../../src/recorder/record.ts';
import { createRecorderServer } from '../../src/recorder/server.ts';
import { trimClip } from '../../src/recorder/trim.ts';
import { picture } from '../fixtures.ts';
import { expect, fixture, test, type TestApp } from './fixtures.ts';

const PORT = 8290 + Number(process.env.TEST_PARALLEL_INDEX ?? 0) * 100;
test.use({ recorder: `http://127.0.0.1:${PORT}`, launchOptions: { args: [] } });

/** The real recorder service, which shortens what is added. */
const recorder = createRecorderServer(() => Promise.reject(new Error('No videos are made in this test')), trimClip);
const dir = mkdtempSync(join(tmpdir(), 'hp-clips-'));
let video: Buffer;

test.beforeAll(async () => {
  const file = join(dir, 'clip.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25', '-t', '8', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', file]);
  video = readFileSync(file);
  await new Promise<void>((done) => recorder.listen(PORT, '127.0.0.1', done));
});
test.afterAll(() => {
  recorder.closeAllConnections();
  recorder.close();
  rmSync(dir, { recursive: true, force: true });
});

test('CLIP-2: a highlight gets a video from a file, which can be replaced and removed', async ({ page, app }) => {
  const data = fixture('europe-2026.json');
  data.options[0].versions[1].stops.find((s: { place: string }) => s.place === 'salzburg').activities = [
    { name: 'Fortress on the hill', days: 1, highlight: true },
    { name: 'Lake', days: 0 },
  ];
  const id = await app.load(data);
  await page.goto(`${app.url}/#/plan/${id}/A`);
  await page.getByRole('listitem', { name: /^Stop \d+, Salzburg$/ }).getByRole('button', { name: /^Salzburg/ }).click();
  const dialog = page.getByRole('dialog');
  const clips = dialog.getByRole('region', { name: 'Video clip' });

  // Only a highlight has one.
  await page.getByRole('button', { name: /photo of Lake$/i }).click();
  await expect(dialog).toBeVisible();
  await expect(clips).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: /photo of Fortress on the hill$/i }).click();
  // A link to search Pexels by hand. The fixtures fail the test if anything is asked of it.
  await expect(clips.getByRole('link', { name: 'Search Pexels for videos' })).toHaveAttribute('href', 'https://www.pexels.com/search/videos/Fortress%20on%20the%20hill/');
  const file = clips.locator('input[type=file]');
  await file.setInputFiles({ name: 'us.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(picture('one'), 'base64') });
  await expect(clips.getByRole('alert')).toContainText(/video/i);
  await expect(clips.locator('video')).toHaveCount(0);

  await file.setInputFiles({ name: 'clip.mp4', mimeType: 'video/mp4', buffer: video });
  const shown = clips.locator('video');
  await expect(shown).toHaveAttribute('src', /^\/api\/clips\/[0-9a-f]{32}\.mp4$/);
  const first = await shown.getAttribute('src');
  await clips.getByLabel('Start at (seconds)').fill('2');
  await file.setInputFiles({ name: 'clip.mp4', mimeType: 'video/mp4', buffer: video });
  await expect(shown).not.toHaveAttribute('src', first!);
  await clips.getByRole('button', { name: 'Remove video' }).click();
  await expect(shown).toHaveCount(0);
  await expect(clips.getByText('Add a video file')).toBeVisible();
});

test('UX-14: the start box and the video buttons are one row, level with each other', async ({ page, app }) => {
  const data = fixture('europe-2026.json');
  data.options[0].versions[1].stops.find((s: { place: string }) => s.place === 'salzburg').activities = [{ name: 'Fortress', days: 1, highlight: true }];
  const id = await app.load(data);
  await page.goto(`${app.url}/#/plan/${id}/A`);
  await page.getByRole('listitem', { name: /^Stop \d+, Salzburg$/ }).getByRole('button', { name: /^Salzburg/ }).click();
  await page.getByRole('button', { name: /photo of Fortress$/i }).click();
  const clips = page.getByRole('dialog').getByRole('region', { name: 'Video clip' });
  const edges = async (...parts: Locator[]) => {
    const boxes = await Promise.all(parts.map(async (part) => (await part.boundingBox())!));
    return boxes.map((b) => [Math.round(b.y), Math.round(b.y + b.height)]);
  };
  const start = clips.getByLabel('Start at (seconds)');
  const [box, add] = await edges(start, clips.locator('.file-button'));
  expect(add).toEqual(box);

  await clips.locator('input[type=file]').setInputFiles({ name: 'clip.mp4', mimeType: 'video/mp4', buffer: video });
  await expect(clips.locator('video')).toBeVisible();
  await expect(async () => {
    const [level, replace, remove] = await edges(start, clips.locator('.file-button'), clips.getByRole('button', { name: 'Remove video' }));
    expect([replace, remove]).toEqual([level, level]);
  }).toPass();
});

/** Europe 2026 with a highlight in Salzburg that has a photo and a video. */
async function withVideo(app: TestApp) {
  const data = fixture('europe-2026.json');
  data.options[0].versions[1].stops.find((s: { place: string }) => s.place === 'salzburg').activities = [{ name: 'Fortress', days: 1, highlight: true }];
  const id = await app.load(data);
  await app.post('activity.set_photo', { trip: id, place: 'salzburg', activity: 'Fortress', mime: 'image/jpeg', data_base64: picture('Fortress'), credit: 'Photo: Ann Example, CC BY 4.0' });
  const res = await fetch(`${app.url}/api/clips`, { method: 'POST', headers: { 'content-type': 'video/mp4' }, body: new Uint8Array(video) });
  const { clip } = (await res.json()) as { clip: string };
  await app.post('activity.set_clip', { trip: id, place: 'salzburg', activity: 'Fortress', clip });
  return { id, clip };
}

const highlight = (page: Page) => page.locator('.hp-story:not(.is-before) [data-screen="highlight"]');
const still = (page: Page) => expect(page.locator('.hp-story.is-moving, .hp-story.is-coming')).toHaveCount(0);

/** Starts presenting in this window and presses next until the highlight is up. */
async function toHighlight(page: Page, app: TestApp, id: string) {
  // A full-screen window cannot be resized, and SHOW-11 has its own test.
  await page.addInitScript(() => { Element.prototype.requestFullscreen = async () => {}; });
  await page.goto(`${app.url}/#/trip/${id}`);
  await page.getByRole('button', { name: 'Present', exact: true }).click();
  await page.getByRole('button', { name: 'Start presenting' }).click();
  await expect(page.locator('.hp-story [data-screen="cover"]')).toBeVisible();
  // A press during a movement ends it, so pressing on is enough.
  for (let presses = 0; presses < 80 && !(await highlight(page).count()); presses += 1) await page.keyboard.press('ArrowRight');
  await expect(highlight(page)).toBeVisible();
}

test('CLIP-4: the video plays once over the photo, next ends it, and back shows the photo', async ({ page, app }) => {
  const { id, clip } = await withVideo(app);
  await toHighlight(page, app, id);
  const playing = highlight(page).locator('video.is-playing');
  await expect(playing).toHaveAttribute('src', `/api/clips/${clip}.mp4`);
  await expect(highlight(page).locator('.hp-highlight__card')).toContainText('Fortress');
  // The press during it leaves the photo and the card, on the same screen.
  await page.keyboard.press('ArrowRight');
  await expect(playing).toHaveCount(0);
  await expect(highlight(page).locator('img.hp-highlight__photo')).toBeVisible();
  await expect(highlight(page).locator('video')).toHaveJSProperty('paused', true);
  // The next press goes on, and coming back shows the photo with no video.
  await page.keyboard.press('ArrowRight');
  await expect(highlight(page)).toHaveCount(0);
  await still(page);
  await page.keyboard.press('ArrowLeft');
  await expect(highlight(page)).toBeVisible();
  await expect(highlight(page).locator('video')).toHaveCount(0);
});

test('CLIP-5: the highlight screen with a video names no author and has no link', async ({ page, app }) => {
  const { id } = await withVideo(app);
  await toHighlight(page, app, id);
  await expect(highlight(page).locator('video.is-playing')).toHaveCount(1);
  await expect(highlight(page).getByText(/Ann Example/)).toHaveCount(0);
  await expect(highlight(page).locator('a')).toHaveCount(0);
});

test('CLIP-4: left alone, the video ends and the photo stays', async ({ page, app }) => {
  const { id } = await withVideo(app);
  await toHighlight(page, app, id);
  await expect(highlight(page).locator('video.is-playing')).toHaveCount(1);
  await expect(highlight(page).locator('video.is-playing')).toHaveCount(0, { timeout: 8000 });
  await expect(highlight(page).locator('video')).toHaveJSProperty('ended', true);
});

test('CLIP-4: with reduced motion the video is never asked for', async ({ page, app }) => {
  const { id } = await withVideo(app);
  const asked: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/clips/')) asked.push(r.url()); });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await toHighlight(page, app, id);
  await expect(highlight(page).locator('img.hp-highlight__photo')).toBeVisible();
  await expect(highlight(page).locator('video')).toHaveCount(0);
  expect(asked).toEqual([]);
});

/** How alike two pictures are, in decibels: above 30 a difference is hard to see. */
function likeness(a: string, b: string) {
  const said = spawnSync('ffmpeg', ['-hide_banner', '-i', a, '-i', b, '-lavfi', '[0:v]format=yuv420p[a];[1:v]format=yuv420p[b];[a][b]psnr', '-f', 'null', '-']).stderr.toString();
  const found = /average:([\d.]+|inf)/.exec(said);
  if (!found) throw new Error(said.slice(-500));
  return found[1] === 'inf' ? Infinity : Number(found[1]);
}

test('CLIP-4, SHOW-20: the 4K video of the highlight shows its clip, then ends as the page does', async ({ app, browser }) => {
  test.setTimeout(240_000);
  const { id } = await withVideo(app);
  const version = `${id}.A.2`;
  const { code } = (await app.get('/api/present')) as { code: string };
  const story = await app.get(`/api/versions/${version}/story`);
  const screen = story.screens.findIndex((s: { screen: string }) => s.screen === 'highlight');
  const url = `${app.presenting}/record?code=${code}#${version}?`;
  const camera = createRecorder();
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
  try {
    const page = await context.newPage();
    await page.goto(url);
    await page.waitForFunction(() => window.hpRecording);
    const file = join(dir, 'step.mp4');
    writeFileSync(file, (await camera.record({ url, stamp: 'one', screen, step: 0 })).video);
    const length = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());
    expect(length).toBeGreaterThan(2);
    expect(length).toBeLessThanOrEqual(6);

    await page.evaluate((s) => window.hpRecording!.move(s, 0), screen);
    await page.evaluate(() => window.hpRecording!.settle());
    const end = join(dir, 'page.png');
    await page.screenshot({ path: end });
    const frame = (name: string, at: string[]) => {
      const picture = join(dir, name);
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...at, '-i', file, '-frames:v', '1', picture]);
      return picture;
    };
    expect(likeness(frame('last.png', ['-sseof', '-0.05']), end)).toBeGreaterThan(30);
    // Half way through it is the video that is seen, not the photo.
    expect(likeness(frame('middle.png', ['-ss', '2']), end)).toBeLessThan(25);
  } finally {
    await context.close();
    await camera.close();
  }
});
