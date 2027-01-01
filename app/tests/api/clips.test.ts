/* eslint-disable @typescript-eslint/no-explicit-any */
// Short video clips for highlights (specs/0016): adding one, what is kept of the file, and which
// highlight it belongs to. The videos are made with ffmpeg, which is also what shortens them.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createRecorderServer } from '../../src/recorder/server.ts';
import { trimClip } from '../../src/recorder/trim.ts';
import { trimmerAt } from '../../src/server/recorder.ts';
import { createPresentingApp, presentCode } from '../../src/server/present-app.ts';
import type { AddressInfo } from 'node:net';
import { fixture, picture } from '../fixtures.ts';
import { startApp, type App } from './harness.ts';

const dir = mkdtempSync(join(tmpdir(), 'hp-clips-'));
let app: App;
/** The real recorder service, which shortens what is added. */
const recorder = createRecorderServer(() => Promise.reject(new Error('No videos are made in this test')), trimClip);
/** Twelve seconds of moving test picture with a tone. */
let long: Buffer;

beforeAll(async () => {
  const file = join(dir, 'long.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25', '-f', 'lavfi', '-i', 'sine', '-t', '12', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', file]);
  long = readFileSync(file);
  await new Promise<void>((done) => recorder.listen(0, '127.0.0.1', done));
  app = await startApp(undefined, { trimClip: trimmerAt(`http://127.0.0.1:${(recorder.address() as AddressInfo).port}`) });
});
afterAll(async () => {
  await app.close();
  recorder.closeAllConnections();
  recorder.close();
  rmSync(dir, { recursive: true, force: true });
});

const probe = (video: Buffer) => {
  const file = join(dir, 'probe.mp4');
  writeFileSync(file, video);
  return JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height:format=duration', '-of', 'json', file]).toString()) as { streams: { codec_type: string; codec_name: string; width: number; height: number }[]; format: { duration: string } };
};
const add = async (video: Buffer, query = '', type = 'video/mp4') => {
  const res = await fetch(`${app.url}/api/clips${query}`, { method: 'POST', headers: { 'content-type': type }, body: new Uint8Array(video) });
  return { status: res.status, body: (await res.json()) as any };
};
const kept = async (id: string) => Buffer.from(await (await fetch(`${app.url}/api/clips/${id}.mp4`)).arrayBuffer());
const clipOf = async (trip: string, version: string, title: string) => (await app.get(`/api/versions/${trip}.${version}/story`)).screens.find((s: any) => s.screen === 'highlight' && s.title === title)?.clip;

/** A trip with a highlight in Salzburg, saved as two options. */
async function trip() {
  const id = await app.load(fixture('europe-2026.json'));
  await app.edit(id, 'activity.add', { stop: 3, name: 'Fortress', highlight: true });
  await app.edit(id, 'draft.save', { kind: 'iteration' });
  await app.edit(id, 'activity.add', { stop: 3, name: 'Lake' });
  await app.edit(id, 'draft.save', { kind: 'option' });
  return id;
}

test('CLIP-3: an added video is kept as 5 seconds of it, with no sound', async () => {
  const { status, body } = await add(long, '?start=2');
  expect(status).toBe(200);
  const { streams, format } = probe(await kept(body.clip));
  expect(streams).toEqual([{ codec_type: 'video', codec_name: 'h264', width: 640, height: 360 }]);
  expect(Number(format.duration)).toBeCloseTo(5, 1);
  // A picture larger than 4K is made to fit it.
  const large = join(dir, 'large.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=4096x2304:rate=10', '-t', '0.5', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', large]);
  const fitted = await add(readFileSync(large));
  expect(probe(await kept(fitted.body.clip)).streams[0]).toMatchObject({ width: 3840, height: 2160 });
  // Near the end there is less of it left, and that is what is kept.
  const end = await add(long, '?start=10');
  expect(Number(probe(await kept(end.body.clip)).format.duration)).toBeCloseTo(2, 1);
});

test('CLIP-2: a file that is not a video is refused, and says why', async () => {
  for (const [file, type] of [[Buffer.from(picture('one'), 'base64'), 'video/mp4'], [Buffer.from('not a video'), 'video/quicktime']] as const) {
    const { status, body } = await add(file, '', type);
    expect([status, body.error]).toEqual([400, 'That is not a video the app can read']);
  }
  const late = await add(long, '?start=30');
  expect(late.body.error).toBe('That video is only 12 seconds long, so start earlier');
  // Another website cannot send a plain form here.
  expect((await add(long, '', 'text/plain')).status).toBe(415);
});

test('CLIP-1: a clip goes with its highlight in every option, through a rename, until it is removed', async () => {
  const id = await trip();
  expect(await clipOf(id, 'A.3', 'Fortress')).toBeUndefined();
  const { clip } = (await add(long)).body;
  await app.act('activity.set_clip', { trip: id, place: 'salzburg', activity: 'fortress', clip });
  for (const version of ['A.3', 'B.1']) expect(await clipOf(id, version, 'Fortress')).toBe(clip);
  const { screens } = await app.get(`/api/versions/${id}.A.3/story`);
  expect(JSON.stringify(screens.filter((s: any) => s.screen !== 'highlight'))).not.toContain(clip);

  await app.edit(id, 'activity.update', { stop: 3, activity: 1, name: 'Old fortress' });
  await app.edit(id, 'draft.save', { kind: 'iteration' });
  expect(await clipOf(id, 'A.4', 'Old fortress')).toBe(clip);
  await app.act('activity.remove_clip', { trip: id, place: 'salzburg', activity: 'Old fortress' });
  expect(await clipOf(id, 'A.4', 'Old fortress')).toBeUndefined();

  const refused = await app.post('activity.set_clip', { trip: id, place: 'salzburg', activity: 'Lake', clip: '0'.repeat(32) });
  expect(refused.body.error).toBe('There is no such clip. Add the video file again.');
});

test('CLIP-3: a trip\'s export holds no video', async () => {
  const id = await trip();
  const { clip } = (await add(long)).body;
  await app.act('activity.set_clip', { trip: id, place: 'salzburg', activity: 'Fortress', clip });
  const exported = await app.get(`/api/trips/${id}/export`);
  expect(JSON.stringify(exported)).not.toContain('activity_clips');
  expect(await app.load(exported)).not.toBe(id);
});

test('CLIP-3: the TV and the phone can fetch a clip from the presenting port, and nobody else can', async () => {
  const presenting = createPresentingApp(app.store, app.server);
  await new Promise<void>((done) => presenting.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${(presenting.address() as AddressInfo).port}`;
  const { clip } = (await add(long)).body;
  const piece = await fetch(`${url}/api/clips/${clip}.mp4`, { headers: { cookie: `present=${presentCode(app.store)}`, range: 'bytes=0-9' } });
  expect([piece.status, (await piece.arrayBuffer()).byteLength]).toEqual([206, 10]);
  expect((await fetch(`${url}/api/clips/${clip}.mp4`)).status).toBe(403);
  presenting.closeAllConnections();
  presenting.close();
});
