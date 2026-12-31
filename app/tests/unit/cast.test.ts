import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Server } from 'castv2';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { DASHCAST, MEDIA_RECEIVER } from '../../src/cast/device.ts';
import { isHomeAddress, neighbours } from '../../src/cast/find.ts';
import { runCastTest, type CastTest } from '../../src/cast/run.ts';
import { runSwitchTest, SCREENS } from '../../src/cast/switch.ts';
import { runVideoTest, type VideoTest } from '../../src/cast/video.ts';

let keys: { key: Buffer; cert: Buffer };
beforeAll(() => {
  const dir = mkdtempSync(join(tmpdir(), 'hp-cast-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=stand-in', '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' });
  keys = { key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) };
  rmSync(dir, { recursive: true });
});

const stands: Server[] = [];
afterAll(() => stands.forEach((s) => s.close()));

interface Behaviour {
  refuseLaunch?: boolean;
  /** How many reports the pretend TV sends after it is asked to open a page. */
  reports?: number;
  /** A device that cannot play 4K. */
  refuse4k?: boolean;
  /** A player that stays where it is when told to jump. */
  stuck?: boolean;
}

/** A stand-in Cast device: it records what it is asked, and loads the page as a TV would. */
async function standIn({ refuseLaunch = false, reports = Infinity, refuse4k = false, stuck = false }: Behaviour = {}) {
  const asked: { namespace: string; type?: string; url?: string; force?: boolean; appId?: string; repeatMode?: string; items?: { media: { contentId: string; contentType: string } }[] }[] = [];
  const pieces: { status: number; range: string | null }[] = [];
  let showing = 0;
  let current = 0;
  const lines = new AbortController();
  const server = new Server(keys);
  stands.push(server);
  let timer: NodeJS.Timeout | undefined;
  server.on('message', (client: string, source: string, destination: string, namespace: string, data: string) => {
    const message = JSON.parse(data);
    if (namespace.endsWith('heartbeat')) return;
    asked.push({ namespace, ...message });
    const reply = (body: object) => server.send(client, destination, source, namespace, JSON.stringify(body));
    if (message.type === 'LAUNCH') {
      if (refuseLaunch) return reply({ type: 'LAUNCH_ERROR', requestId: message.requestId, reason: 'NOT_FOUND' });
      reply({ type: 'RECEIVER_STATUS', requestId: message.requestId, status: { applications: [{ appId: message.appId, sessionId: 's1', transportId: 'web-1', namespaces: [{ name: message.appId === MEDIA_RECEIVER.appId ? MEDIA_RECEIVER.namespace : DASHCAST.namespace }] }] } });
    }
    const playing = () => reply({ type: 'MEDIA_STATUS', requestId: message.requestId, status: showing ? [{ playerState: 'PLAYING', videoInfo: { width: showing, height: (showing * 9) / 16 } }] : [] });
    const queued = () => reply({ type: 'MEDIA_STATUS', requestId: message.requestId, status: current ? [{ mediaSessionId: 7, playerState: 'PLAYING', currentItemId: current }] : [] });
    if (message.type === 'GET_STATUS') (current ? queued : playing)();
    if (message.type === 'QUEUE_UPDATE') {
      if (!stuck) current += message.jump;
      queued();
    }
    if (message.type === 'QUEUE_LOAD' && message.items.length > 1) {
      current = message.startIndex + 1;
      return queued();
    }
    if (message.type === 'QUEUE_LOAD') {
      const url = new URL(message.items[0].media.contentId);
      url.hostname = '127.0.0.1';
      void fetch(url, { headers: { range: 'bytes=4-7' } }).then(async (piece) => {
        pieces.push({ status: piece.status, range: piece.headers.get('content-range') });
        expect(Buffer.from(await piece.arrayBuffer()).toString()).toBe('ftyp');
        const fourK = url.pathname.endsWith('4k.mp4');
        if (fourK && refuse4k) return reply({ type: 'LOAD_FAILED', requestId: message.requestId });
        showing = fourK ? 3840 : 1920;
        playing();
      });
    }
    if (message.type === 'STOP') clearInterval(timer);
    // The switching test's TV page: it waits to be told a screen, and says when it shows.
    if (namespace === DASHCAST.namespace && message.url.endsWith('/tv')) {
      const base = String(message.url).replace('192.168.1.20', '127.0.0.1').replace(/\/tv$/, '');
      void fetch(`${base}/events`, { signal: lines.signal }).then(async (events) => {
        const reader = events.body!.getReader();
        for (let line = await reader.read(); !line.done; line = await reader.read()) {
          const want = JSON.parse(Buffer.from(line.value).toString().slice('data: '.length));
          await fetch(`${base}/shown`, { method: 'POST', body: JSON.stringify({ seq: want.seq, width: 3840, height: 2160 }) });
        }
      }).catch(() => {});
    } else if (namespace === DASHCAST.namespace && !timer) {
      const url = new URL(message.url);
      url.hostname = '127.0.0.1';
      let left = reports;
      const report = async () => {
        if (left-- <= 0) return;
        await fetch(`${url}/report`, { method: 'POST', body: JSON.stringify({ width: 1920, height: 1080, ratio: 1, agent: 'Stand-in Chrome/68' }) }).catch(() => {});
      };
      void fetch(url).then((page) => {
        if (!page.ok || left <= 0) return;
        timer = setInterval(report, 50);
        return report();
      });
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.server.address() as { port: number }).port;
  return { port, asked, pieces, lines };
}

async function run(options: Partial<CastTest> & { castPort: number }) {
  const lines: string[] = [];
  const passed = await runCastTest({
    ownAddress: '192.168.1.20', tvAddress: '127.0.0.1', port: 0, stayMs: 600, connectMs: 500, loadMs: 1500, reportEveryMs: 100,
    log: (line) => lines.push(line), ...options,
  });
  return { passed, output: lines.join('\n') };
}

async function runVideo(options: Partial<VideoTest> & { castPort: number }) {
  const lines: string[] = [];
  const passed = await runVideoTest({
    ownAddress: '192.168.1.20', tvAddress: '127.0.0.1', port: 0, stayMs: 600, connectMs: 500, playMs: 1500, askEveryMs: 100,
    log: (line) => lines.push(line), ...options,
  });
  return { passed, output: lines.join('\n') };
}

/** The picture size written in an MP4 file's track header. */
function sizeOf(name: string) {
  const file = readFileSync(new URL(`../../src/cast/video/test-${name}.mp4`, import.meta.url));
  const at = file.indexOf('tkhd') - 4;
  const end = at + file.readUInt32BE(at);
  return [file.readUInt32BE(end - 8) / 65536, file.readUInt32BE(end - 4) / 65536];
}

test('SHOW-16: the device is asked to play the 4K video, served in pieces, and it is reported', async () => {
  expect(sizeOf('4k')).toEqual([3840, 2160]);
  const stand = await standIn();
  const { passed, output } = await runVideo({ castPort: stand.port });
  expect(output).toContain('Playing the 4K video (3840 x 2160).');
  expect(output).toContain('The device says the video it is playing is 3840 x 2160.');
  expect(output).toContain('PASS:');
  expect(passed).toBe(true);
  expect(stand.asked.find((m) => m.type === 'LAUNCH')?.appId).toBe(MEDIA_RECEIVER.appId);
  const load = stand.asked.find((m) => m.type === 'QUEUE_LOAD');
  expect(load?.repeatMode).toBe('REPEAT_SINGLE');
  expect(load?.items?.[0].media.contentId).toMatch(/^http:\/\/192\.168\.1\.20:\d+\/t\/[0-9a-f]{12}\/4k\.mp4$/);
  expect(stand.pieces[0]).toEqual({ status: 206, range: expect.stringMatching(/^bytes 4-7\/\d+$/) });
  expect(stand.asked.some((m) => m.type === 'STOP')).toBe(true);
});

test('SHOW-16: a device that refuses 4K gets the 1080p copy, and the command says so', async () => {
  expect(sizeOf('1080p')).toEqual([1920, 1080]);
  const stand = await standIn({ refuse4k: true });
  const { passed, output } = await runVideo({ castPort: stand.port });
  expect(output).toContain('would not play the 4K video (3840 x 2160) (LOAD_FAILED)');
  expect(output).toContain('Playing the 1080p copy (1920 x 1080).');
  expect(passed).toBe(true);
});

/** Runs the switching test, and presses the phone's buttons once it shows the link. */
async function runSwitch(options: { castPort: number; playMs?: number; stayMs?: number }, presses: (phone: (path: string, body?: object) => Promise<Record<string, unknown>>) => Promise<void>) {
  const lines: string[] = [];
  const stop = new AbortController();
  let linked: (url: string) => void;
  const link = new Promise<string>((resolve) => { linked = resolve; });
  const done = runSwitchTest({
    ownAddress: '192.168.1.20', tvAddress: '127.0.0.1', port: 0, connectMs: 500, playMs: 1500, stop: stop.signal,
    log: (line) => {
      lines.push(line);
      const url = /open (http\S+)/.exec(line)?.[1];
      if (url) linked(url.replace('192.168.1.20', '127.0.0.1'));
    },
    ...options,
  });
  const url = await link;
  await presses(async (path, body) => (await fetch(`${url}${path}`, body ? { method: 'POST', body: JSON.stringify(body) } : {})).json());
  stop.abort();
  return { passed: await done, output: lines.join('\n') };
}

test('SHOW-17: "Next" on the phone brings up the second screen both ways, and each is timed', async () => {
  const stand = await standIn();
  const { passed, output } = await runSwitch({ castPort: stand.port }, async (phone) => {
    expect(await phone('/state')).toMatchObject({ way: 1, screen: 1, screens: SCREENS, busy: false });
    expect(await phone('/move', { by: 1 })).toMatchObject({ way: 1, screen: 2, took: expect.any(String) });
    expect(await phone('/move', { by: -1 })).toMatchObject({ screen: 1 });
    expect(await phone('/way', { way: 2 })).toMatchObject({ way: 2, screen: 1, busy: false });
    expect(await phone('/move', { by: 1 })).toMatchObject({ way: 2, screen: 2 });
  });
  stand.lines.abort();
  expect(passed).toBe(true);
  expect(output).toMatch(/Way 1 \(the built-in player\): screen 2 showed \d+\.\d s after the press\./);
  expect(output).toMatch(/Way 2 \(the app's own page\): screen 2 showed \d+\.\d s after the press \(the video is 3840 x 2160\)\./);
  expect(output).toContain('Way 1 (the built-in player): 2 moves,');
  expect(output).toContain('Way 2 (the app\'s own page): 1 moves,');
  expect(stand.asked.filter((m) => m.type === 'LAUNCH').map((m) => m.appId)).toEqual([MEDIA_RECEIVER.appId, DASHCAST.appId]);
});

test('SHOW-17: a player that will not jump has the screen loaded again, and it says so', async () => {
  const stand = await standIn({ stuck: true });
  const { output } = await runSwitch({ castPort: stand.port, playMs: 600 }, async (phone) => {
    expect(await phone('/move', { by: 1 })).toMatchObject({ screen: 2, busy: false });
  });
  expect(output).toContain('did not move to screen 2. Loading it instead.');
  expect(stand.asked.filter((m) => m.type === 'QUEUE_LOAD')).toHaveLength(2);
});

test('SHOW-17: the picture is taken off the TV once the phone has not been pressed for a while', async () => {
  const stand = await standIn();
  const { passed, output } = await runSwitch({ castPort: stand.port, stayMs: 800 }, async (phone) => {
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    // A press starts the wait again, so this is still up well after the first 800 ms.
    for (const by of [1, -1, 1]) {
      await wait(500);
      await phone('/move', { by });
    }
    expect(stand.asked.filter((m) => m.type === 'STOP')).toHaveLength(0);
    await expect.poll(() => stand.asked.filter((m) => m.type === 'STOP').length, { timeout: 3000 }).toBe(1);
  });
  expect(passed).toBe(true);
  expect(output).toContain('Nothing was pressed for');
});

test('SHOW-14: TV_NAME casts to the one device of that name', async () => {
  const stand = await standIn();
  const lounge = await named('127.0.0.1', 0, { '/setup/eureka_info?params=name': JSON.stringify({ name: 'Lounge Shield' }) });
  const infoPort = (lounge.address() as { port: number }).port;
  const kitchen = await named('127.0.0.2', infoPort, { '/setup/eureka_info?params=name': JSON.stringify({ name: 'Kitchen display' }) });
  // The address left over from an earlier run gives way to the name.
  const picked = await run({ castPort: stand.port, infoPort, tvAddress: '127.0.0.2', tvName: 'shield', scan: async () => ['127.0.0.2', '127.0.0.1'] });
  expect(picked.output).toContain('"Lounge Shield" is at 127.0.0.1.');
  expect(picked.passed).toBe(true);
  const nobody = await run({ castPort: stand.port, infoPort, tvName: 'bedroom', scan: async () => ['127.0.0.1', '127.0.0.2'] });
  lounge.close();
  kitchen.close();
  expect(nobody.passed).toBe(false);
  expect(nobody.output).toContain('No Cast device is called something like "bedroom"');
  expect(nobody.output).toContain('127.0.0.2  Kitchen display');
});

test('SHOW-14: the command asks the device to open the test page and reports success', async () => {
  const stand = await standIn();
  const { passed, output } = await run({ castPort: stand.port });
  expect(output).toContain('Screen 1920 x 1080');
  expect(output).toContain('Stand-in Chrome/68');
  expect(output).toContain('PASS: the page stayed on the TV');
  expect(passed).toBe(true);
  expect(stand.asked.find((m) => m.type === 'LAUNCH')?.appId).toBe(DASHCAST.appId);
  const open = stand.asked.find((m) => m.namespace === DASHCAST.namespace);
  expect(open?.url).toMatch(/^http:\/\/192\.168\.1\.20:\d+\/t\/[0-9a-f]{12}$/);
  expect(open?.force).toBe(true);
  expect(stand.asked.some((m) => m.type === 'STOP')).toBe(true);
});

/** What a device answers on its information port. */
async function named(host: string, port: number, paths: Record<string, string>) {
  const server = createServer((req, res) => {
    const body = paths[req.url ?? ''];
    res.writeHead(body ? 200 : 404).end(body);
  });
  await new Promise<void>((resolve) => server.listen(port, host, resolve));
  return server;
}

test('SHOW-14: with several devices it lists each by name and casts to none', async () => {
  const stand = await standIn();
  const first = await named('127.0.0.1', 0, { '/setup/eureka_info?params=name': JSON.stringify({ name: 'Kitchen speaker' }) });
  const infoPort = (first.address() as { port: number }).port;
  // The second only answers the older way, and tries to slip a control character into the terminal.
  const second = await named('127.0.0.2', infoPort, { '/ssdp/device-desc.xml': '<root><friendlyName>Lounge &amp; TV\u001b</friendlyName></root>' });
  const { passed, output } = await run({ castPort: stand.port, infoPort, tvAddress: undefined, scan: async () => ['127.0.0.1', '127.0.0.2', '127.0.0.3'] });
  first.close();
  second.close();
  expect(passed).toBe(false);
  expect(output).toContain('127.0.0.1  Kitchen speaker');
  expect(output).toContain('127.0.0.2  Lounge & TV\n');
  expect(output).toContain('127.0.0.3  (no name given)');
  expect(output).toContain('-e TV_ADDRESS=127.0.0.1');
  expect(stand.asked).toEqual([]);
});

test('SHOW-14: a device that does not answer is a failure, with the reason', async () => {
  // A port that was free a moment ago, with nothing listening on it.
  const gone = await standIn();
  stands.pop()!.close();
  const { passed, output } = await run({ castPort: gone.port });
  expect(passed).toBe(false);
  expect(output).toMatch(/FAIL: No Cast device answered at 127\.0\.0\.1:\d+ \(ECONNREFUSED\)/);
});

test('SHOW-14: a device that will not start the receiver is a failure, with its reason', async () => {
  const stand = await standIn({ refuseLaunch: true });
  const { passed, output } = await run({ castPort: stand.port });
  expect(passed).toBe(false);
  expect(output).toContain('would not start the receiver (NOT_FOUND)');
});

test('SHOW-14: a TV that never loads the page, or drops it, is a failure', async () => {
  const never = await run({ castPort: (await standIn({ reports: 0 })).port });
  expect(never.passed).toBe(false);
  expect(never.output).toContain('never loaded the page');
  const dropped = await run({ castPort: (await standIn({ reports: 2 })).port, stayMs: 5000 });
  expect(dropped.passed).toBe(false);
  expect(dropped.output).toContain('stopped answering');
});

test('SHOW-14: only a home network address is served on, and its neighbours are asked', () => {
  expect(['192.168.1.20', '10.0.0.5', '172.20.1.1'].every(isHomeAddress)).toBe(true);
  expect(['', '0.0.0.0', '127.0.0.1', '8.8.8.8', '172.32.0.1', '192.168.1.999'].some(isHomeAddress)).toBe(false);
  expect(neighbours('192.168.1.20')).toHaveLength(253);
  expect(neighbours('192.168.1.20')).not.toContain('192.168.1.20');
});
