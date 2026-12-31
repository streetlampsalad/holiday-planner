// "Cast to TV" (specs/0009, SHOW-12), against stand-in Cast devices that open the page as a TV would.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Server } from 'castv2';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { DASHCAST } from '../../src/cast/device.ts';
import { createPresentingApp, presentCode, tvCode } from '../../src/server/present-app.ts';
import { startApp, type App } from './harness.ts';

const TV = '127.0.0.1';
const SPARE = '127.0.0.2';
/** Nothing listens here. */
const OFF = '127.0.0.3';

interface Asked { type?: string; url?: string; appId?: string }
const asked: Record<string, Asked[]> = { [TV]: [], [SPARE]: [] };
const closing: { close(): void }[] = [];
let app: App;
let presenting: ReturnType<typeof createPresentingApp>;
let presentingUrl = '';
let there: string[] = [];

/** A stand-in device: it records what it is asked, and opens the page it is given. */
async function standIn(address: string, name: string, keys: { key: Buffer; cert: Buffer }, castPort: number, infoPort: number) {
  const cast = new Server(keys);
  cast.on('message', (client: string, source: string, destination: string, namespace: string, data: string) => {
    if (namespace.endsWith('heartbeat')) return;
    const message = JSON.parse(data) as Asked & { requestId?: number };
    asked[address].push(message);
    if (message.type === 'LAUNCH') {
      cast.send(client, destination, source, namespace, JSON.stringify({ type: 'RECEIVER_STATUS', requestId: message.requestId, status: { applications: [{ appId: message.appId, sessionId: 's1', transportId: 'web-1', namespaces: [{ name: DASHCAST.namespace }] }] } }));
    }
    if (namespace === DASHCAST.namespace && message.url) void fetch(message.url.replace(/^http:\/\/[^/]+/, presentingUrl));
  });
  await new Promise<void>((done) => cast.listen(castPort, address, done));
  const info = createServer((_req, res) => res.end(JSON.stringify({ name })));
  await new Promise<void>((done) => info.listen(infoPort, address, done));
  closing.push(cast, info);
}

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hp-casting-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=stand-in', '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' });
  const keys = { key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) };
  rmSync(dir, { recursive: true });
  const castPort = 18_009;
  const infoPort = 18_008;
  await standIn(TV, 'Stand-in Lounge', keys, castPort, infoPort);
  await standIn(SPARE, 'Stand-in Spare', keys, castPort, infoPort);
  there = [TV, SPARE];
  const settings = { presentBind: '192.168.1.9', presentPort: 0, screens: { scan: async () => there, castPort, infoPort, connectMs: 500, loadMs: 2000 } };
  app = await startApp(undefined, settings);
  presenting = createPresentingApp(app.store, app.server);
  await new Promise<void>((done) => presenting.listen(0, '127.0.0.1', done));
  presentingUrl = `http://127.0.0.1:${(presenting.address() as AddressInfo).port}`;
});
afterAll(async () => {
  closing.forEach((c) => c.close());
  presenting.closeAllConnections();
  presenting.close();
  await app.close();
});

/** As the phone does it, on the presenting port. */
const phone = async (path: string, body?: object) => {
  const res = await fetch(presentingUrl + path, { method: body ? 'POST' : 'GET', headers: { cookie: `present=${presentCode(app.store)}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as { screens: string[]; last: string | null; casting: string | null; error?: string } };
};
const types = (address: string) => asked[address].map((m) => m.type ?? (m.url ? 'open' : '')).filter((t) => ['LAUNCH', 'open', 'STOP'].includes(t));

test('SHOW-12: both screens are listed by name, only the one picked is asked to open the TV page, and stop ends it', async () => {
  const listed = await phone('/api/cast');
  expect(listed.body).toEqual({ screens: ['Stand-in Lounge', 'Stand-in Spare'], last: null, casting: null });

  expect((await phone('/api/cast', { screen: 'Stand-in Spare' })).body).toEqual({ casting: 'Stand-in Spare' });
  expect(types(SPARE)).toEqual(['LAUNCH', 'open']);
  expect(asked[SPARE].find((m) => m.url)?.url).toBe(`http://192.168.1.9:0/tv/${tvCode(app.store)}`);
  expect(asked[TV]).toEqual([]);

  await phone('/api/show', { show: null });
  await expect.poll(() => types(SPARE)).toEqual(['LAUNCH', 'open', 'STOP']);

  // The next time, that one is already picked, and picking the other asks only the other.
  expect((await phone('/api/cast')).body.last).toBe('Stand-in Spare');
  await phone('/api/cast', { screen: 'Stand-in Lounge' });
  expect(types(TV)).toEqual(['LAUNCH', 'open']);
  expect(types(SPARE)).toEqual(['LAUNCH', 'open', 'STOP']);
  expect((await phone('/api/cast')).body).toMatchObject({ last: 'Stand-in Lounge', casting: 'Stand-in Lounge' });
  await phone('/api/show', { show: null });
  await expect.poll(() => types(TV)).toEqual(['LAUNCH', 'open', 'STOP']);
});

test('SHOW-12: a screen that does not answer is reported, with the address to use instead', async () => {
  there = [TV, OFF];
  const listed = await phone('/api/cast');
  expect(listed.body.screens).toContain(OFF);
  const failed = await phone('/api/cast', { screen: OFF });
  expect(failed.status).toBe(502);
  expect(failed.body.error).toContain(`did not answer. Open http://192.168.1.9:0/tv/${tvCode(app.store)} in the TV's web browser instead.`);
  there = [TV, SPARE];
});

test('SHOW-12: nothing is cast without the link\'s code', async () => {
  const res = await fetch(`${presentingUrl}/api/cast`, { headers: { cookie: `tv=${tvCode(app.store)}` } });
  expect(res.status).toBe(403);
});
