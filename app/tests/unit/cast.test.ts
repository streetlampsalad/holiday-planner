import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Server } from 'castv2';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { DASHCAST } from '../../src/cast/device.ts';
import { isHomeAddress, neighbours } from '../../src/cast/find.ts';
import { runCastTest, type CastTest } from '../../src/cast/run.ts';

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
}

/** A stand-in Cast device: it records what it is asked, and loads the page as a TV would. */
async function standIn({ refuseLaunch = false, reports = Infinity }: Behaviour = {}) {
  const asked: { namespace: string; type?: string; url?: string; force?: boolean; appId?: string }[] = [];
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
      reply({ type: 'RECEIVER_STATUS', requestId: message.requestId, status: { applications: [{ appId: message.appId, sessionId: 's1', transportId: 'web-1', namespaces: [{ name: DASHCAST.namespace }] }] } });
    }
    if (message.type === 'STOP') clearInterval(timer);
    if (namespace === DASHCAST.namespace && !timer) {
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
  return { port, asked };
}

async function run(options: Partial<CastTest> & { castPort: number }) {
  const lines: string[] = [];
  const passed = await runCastTest({
    ownAddress: '192.168.1.20', tvAddress: '127.0.0.1', port: 0, stayMs: 600, connectMs: 500, loadMs: 1500, reportEveryMs: 100,
    log: (line) => lines.push(line), ...options,
  });
  return { passed, output: lines.join('\n') };
}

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
