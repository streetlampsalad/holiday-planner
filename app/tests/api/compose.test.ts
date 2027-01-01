// The video of a highlight that has a clip (specs/0016, CLIP-4), made from made-up pictures.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { composeClip } from '../../src/recorder/compose.ts';

const dir = mkdtempSync(join(tmpdir(), 'hp-compose-test-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const ffmpeg = (...args: string[]) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args]);
const made = (name: string, ...args: string[]) => {
  ffmpeg(...args, join(dir, name));
  return readFileSync(join(dir, name));
};
/** The colour in the middle of a quarter of a picture taken from the video. */
function colour(video: string, at: string[], x: number, y: number) {
  const pixel = ffmpeg(...at, '-i', video, '-frames:v', '1', '-vf', `crop=2:2:${x}:${y},format=rgb24`, '-f', 'rawvideo', '-');
  return [pixel[0], pixel[1], pixel[2]].map((c) => (c > 200 ? 1 : c < 60 ? 0 : 'between')).join();
}

const probe = (file: string) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height,codec_name:format=duration', '-of', 'json', file]).toString()) as { streams: object[]; format: { duration: string } };

test('CLIP-4: the clip plays where the photo is, under the card, then gives way to the photo', async () => {
  // A red clip, and a page whose photo is green, with a blue card, over a black strip for the progress.
  const clip = made('clip.mp4', '-f', 'lavfi', '-i', 'color=red:size=640x480:rate=25', '-t', '3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p');
  const card = made('card.png', '-f', 'lavfi', '-i', 'color=black@0:size=3840x2160,format=rgba,drawbox=y=1620:w=1920:h=300:color=blue:t=fill:replace=1', '-frames:v', '1');
  const still = made('still.jpg', '-f', 'lavfi', '-i', 'color=0x00ff00:size=3840x2160,drawbox=y=1620:w=1920:h=300:color=blue:t=fill,drawbox=y=2000:w=3840:h=160:color=black:t=fill', '-frames:v', '1', '-q:v', '2');
  const box = { x: 0, y: 0, width: 3840, height: 2000 };
  const save = (name: string, bytes: Buffer) => {
    writeFileSync(join(dir, name), bytes);
    return join(dir, name);
  };
  const strip = (file: string, ...at: string[]) => [colour(file, at, 10, 10), colour(file, at, 900, 1700), colour(file, at, 900, 2080)];

  const made4k = await composeClip({ clip, card: [card, card], still, photo: true, box });
  const out = save('step.mp4', made4k.video);
  expect(probe(out).streams).toEqual([{ codec_name: 'h264', width: 3840, height: 2160 }]);
  expect(probe(save('step.hd.mp4', made4k.hd!)).streams).toEqual([{ codec_name: 'h264', width: 1920, height: 1080 }]);
  expect(Number(probe(out).format.duration)).toBeGreaterThan(2);
  expect(Number(probe(out).format.duration)).toBeLessThanOrEqual(6);
  // Early on the clip, to the very edges of where the photo goes, with the card over it.
  expect(strip(out, '-ss', '1')).toEqual(['1,0,0', '0,0,1', '0,0,0']);
  // At the end the photo, with the card still there.
  expect(strip(out, '-sseof', '-0.05')).toEqual(['0,1,0', '0,0,1', '0,0,0']);

  // With no photo the clip's last picture stays.
  const plain = save('plain.mp4', (await composeClip({ clip, card: [card], still, photo: false, box })).video);
  expect(strip(plain, '-sseof', '-0.05')).toEqual(['1,0,0', '0,0,1', '0,0,0']);
}, 120_000);
