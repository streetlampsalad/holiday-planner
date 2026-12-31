// Makes the pictures and videos of the 4K cast tests (specs/0009, SHOW-16 and SHOW-17). The videos are
// committed, so this only needs running when a picture changes: node scripts/make-test-videos.mjs (needs ffmpeg).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

/** Stripes and grey average to the same brightness, so only drawn stripes tell the boxes apart. */
const picture = (which) => `<!doctype html><meta charset="utf-8"><style>
  body { margin: 0; width: 3840px; height: 2160px; background: black; color: white; font-family: sans-serif; }
  div { position: absolute; white-space: nowrap; }
  .box { width: 760px; height: 760px; top: 560px; }
  .label { top: 1360px; font-size: 56px; }
</style>
<div style="left:160px;top:90px;font-size:150px;font-weight:bold">4K test picture</div>
<div style="left:160px;top:300px;font-size:72px">Walk up close. In a 4K picture the first two boxes are striped and the third is flat grey.</div>
<div class="box" style="left:160px;background:repeating-linear-gradient(90deg,white 0 1px,black 1px 2px)"></div>
<div class="box" style="left:1080px;background:repeating-linear-gradient(0deg,white 0 1px,black 1px 2px)"></div>
<div class="box" style="left:2000px;background:rgb(50% 50% 50%)"></div>
<div class="label" style="left:160px">Upright lines</div>
<div class="label" style="left:1080px">Level lines</div>
<div class="label" style="left:2000px">Flat grey</div>
${[40, 28, 20, 16].map((size, i) => `<div style="left:2880px;top:${600 + i * 90}px;font-size:${size}px">Small text at ${size} pixels: 6 nights</div>`).join('')}
<div style="left:160px;top:1700px;font-size:120px;font-weight:bold">${which}</div>`;

const out = fileURLToPath(new URL('../src/cast/video/', import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'hp-video-'));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 3840, height: 2160 }, deviceScaleFactor: 1 });

for (const [file, label, size, level] of [['4k', 'This is the 4K video', '3840:2160', '5.1'], ['1080p', 'This is the 1080p copy', '1920:1080', '4.1']]) {
  const png = join(work, `${file}.png`);
  await page.setContent(picture(label));
  await page.screenshot({ path: png });
  // A still picture for a minute, in the H.264 that 4K Cast devices play.
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '10', '-loop', '1', '-i', png, '-t', '60',
    '-vf', `scale=${size}`, '-c:v', 'libx264', '-profile:v', 'high', '-level:v', level, '-pix_fmt', 'yuv420p',
    '-preset', 'veryslow', '-tune', 'stillimage', '-crf', '18', '-g', '100', '-movflags', '+faststart', '-an',
    join(out, `test-${file}.mp4`)]);
}
// The screens of the switching test (SHOW-17): told apart at a glance, with sizes to judge (SHOW-18).
const screen = (n, colour) => `<!doctype html><meta charset="utf-8"><style>
  body { margin: 0; width: 3840px; height: 2160px; background: ${colour}; color: white; font-family: sans-serif; }
  div { position: absolute; white-space: nowrap; left: 200px; }
</style>
<div style="top:140px;font-size:240px;font-weight:bold">Screen ${n} of 4</div>
<div style="top:620px;font-size:144px">144 pixels: Salzburg, 6 nights</div>
<div style="top:880px;font-size:96px">96 pixels: 18 May to 24 May, by train from Krakow</div>
<div style="top:1090px;font-size:72px">72 pixels: 8 h 30 min getting there, with 2 days free</div>
<div style="top:1270px;font-size:60px">60 pixels: the smallest text planned for a presentation</div>
<div style="top:1500px;width:420px;height:420px;background:repeating-linear-gradient(90deg,white 0 1px,black 1px 2px)"></div>
<div style="top:1500px;left:700px;width:420px;height:420px;background:rgb(50% 50% 50%)"></div>
<div style="top:1960px;font-size:60px">Stripes, then flat grey</div>`;

for (const [i, colour] of ['midnightblue', 'darkgreen', 'maroon', 'black'].entries()) {
  const png = join(work, `screen-${i + 1}.png`);
  await page.setContent(screen(i + 1, colour));
  await page.screenshot({ path: png });
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '10', '-loop', '1', '-i', png, '-t', '20',
    '-c:v', 'libx264', '-profile:v', 'high', '-level:v', '5.1', '-pix_fmt', 'yuv420p',
    '-preset', 'veryslow', '-tune', 'stillimage', '-crf', '18', '-g', '50', '-movflags', '+faststart', '-an',
    join(out, `screen-${i + 1}.mp4`)]);
}
await browser.close();
rmSync(work, { recursive: true });
