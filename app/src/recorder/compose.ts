// The 4K video of a highlight that has a clip (specs/0016, CLIP-4): the clip plays where the photo
// is, the card comes in over it, and it fades to the photo.
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { FPS, type Video } from './record.ts';

const run = promisify(execFile);
/** How long the fade from the clip to the photo takes, and how long the photo is then held for. */
const FADE_S = 0.5;
const HOLD_S = 0.1;

export interface Composition {
  /** The clip, as the app keeps it. */
  clip: Buffer;
  /** The card coming in, drawn on nothing (PNG with transparency), a frame each. The last one stays. */
  card: Buffer[];
  /** The page as it stays (JPEG): the photo, or the mark for none, with the card on it. */
  still: Buffer;
  /** Whether there is a photo to fade to. With none, the clip's last picture stays. */
  photo: boolean;
  /** Where on the page the photo is. */
  box: { x: number; y: number; width: number; height: number };
}

export async function composeClip({ clip, card, still, photo, box }: Composition): Promise<Video> {
  const dir = await mkdtemp(join(tmpdir(), 'hp-compose-'));
  const [source, page, out, small] = ['clip.mp4', 'still.jpg', 'step.mp4', 'step.hd.mp4'].map((name) => join(dir, name));
  try {
    await Promise.all([
      writeFile(source, clip),
      writeFile(page, still),
      ...card.map((frame, i) => writeFile(join(dir, `card-${String(i).padStart(3, '0')}.png`), frame)),
    ]);
    const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', source]);
    const length = Number(stdout);
    const fade = photo ? Math.min(FADE_S, length / 2) : 0;
    // The matrix the other step videos are made with, so the colours do not shift between steps.
    const filter = [
      `[0:v]scale=${box.width}:${box.height}:force_original_aspect_ratio=increase:out_color_matrix=bt601:out_range=tv,crop=${box.width}:${box.height},fps=${FPS},format=yuv420p,setsar=1[clip]`,
      `[2:v]scale=in_range=pc:out_range=tv,fps=${FPS},format=yuv420p,setsar=1,split[base][end]`,
      `[base][clip]overlay=${box.x}:${box.y}:shortest=1[under]`,
      `[under][1:v]overlay=eof_action=repeat,format=yuv420p,settb=AVTB[top]`,
      // Fading, the photo takes over. Without one the clip just ends.
      fade ? `[end]trim=duration=${fade + HOLD_S},setpts=PTS-STARTPTS,settb=AVTB[photo];[top][photo]xfade=transition=fade:duration=${fade}:offset=${length - fade},format=yuv420p[whole]` : '[end]nullsink;[top]copy[whole]',
      '[whole]split[uhd][full];[full]scale=1920:1080:flags=lanczos[hd]',
    ].join(';');
    const h264 = (level: string, to: string) => ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-profile:v', 'high', '-level', level, '-color_range', 'tv', '-movflags', '+faststart', to];
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', source,
      '-framerate', String(FPS), '-i', join(dir, 'card-%03d.png'),
      // The page is there for as long as the clip, and a moment past the fade.
      '-loop', '1', '-framerate', String(FPS), '-t', String(photo ? length + HOLD_S : length), '-i', page,
      '-filter_complex', filter, '-map', '[uhd]', ...h264('5.1', out), '-map', '[hd]', ...h264('4.1', small)]);
    return { video: await readFile(out), hd: await readFile(small) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
