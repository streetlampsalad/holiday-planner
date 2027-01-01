// Shortens a video the user added to the few seconds a highlight shows (specs/0016, CLIP-3): no
// sound, no bigger than 4K, and in the one form every screen here plays.
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { CLIP_SECONDS } from '../core/clips.ts';

const run = promisify(execFile);
/** Shorter than this is a picture, not a clip. */
const SHORTEST = 0.5;

/** What is wrong with the file, said to the person who added it. */
export class NotAVideo extends Error {}

async function lengthOf(file: string): Promise<number> {
  const unreadable = () => new NotAVideo('That is not a video the app can read');
  const said = await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type:format=duration,format_name', '-of', 'json', file]).catch(() => { throw unreadable(); });
  const found = JSON.parse(said.stdout) as { streams?: { codec_type: string }[]; format?: { duration?: string; format_name?: string } };
  const seconds = Number(found.format?.duration);
  const picture = /image2|_pipe/.test(found.format?.format_name ?? '');
  if (picture || !found.streams?.some((s) => s.codec_type === 'video') || !(seconds >= SHORTEST)) throw unreadable();
  return seconds;
}

export async function trimClip(video: Buffer, start: number): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), 'hp-clip-'));
  try {
    const from = join(dir, 'added');
    const to = join(dir, 'clip.mp4');
    await writeFile(from, video);
    const seconds = await lengthOf(from);
    if (start > seconds - SHORTEST) throw new NotAVideo(`That video is only ${Math.floor(seconds)} seconds long, so start earlier`);
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(start), '-i', from, '-t', String(CLIP_SECONDS), '-map', '0:v:0', '-an',
      '-vf', "scale=w='min(3840,iw)':h='min(2160,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,fps=30,format=yuv420p",
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-profile:v', 'high', '-level', '5.1', '-movflags', '+faststart', to]);
    return await readFile(to);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
