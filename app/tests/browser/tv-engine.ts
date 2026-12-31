// The engine of the browser in a 2020 LG TV, Chromium 68, driven over its debugging protocol.
// Playwright cannot drive a browser this old. The verify image holds it (see the Dockerfile).
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function openTv() {
  const binary = process.env.CHROMIUM68;
  if (!binary) throw new Error('Set CHROMIUM68 to a Chromium 68 program. "docker compose run --rm verify" has one.');
  const dir = mkdtempSync(join(tmpdir(), 'hp-tv-'));
  const child = spawn(binary, ['--headless', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--window-size=1920,1080', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const port = await new Promise<string>((done, fail) => {
    let said = '';
    child.stderr.on('data', (chunk) => {
      said += String(chunk);
      const found = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(said);
      if (found) done(found[1]);
    });
    child.on('exit', () => fail(new Error(`Chromium 68 stopped: ${said.slice(-500)}`)));
  });
  // It answers a moment before its first page exists, so ask until the page is listed.
  type Target = { type: string; webSocketDebuggerUrl: string };
  let page: Target | undefined;
  for (const until = Date.now() + 10_000; !page && Date.now() < until;) {
    page = ((await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as Target[]).find((p) => p.type === 'page');
    if (!page) await new Promise((done) => setTimeout(done, 50));
  }
  if (!page) throw new Error('Chromium 68 opened no page');
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done) => socket.addEventListener('open', done));

  /** What the page said went wrong. */
  const errors: string[] = [];
  const waiting = new Map<number, (result: { result?: { value?: unknown }; exceptionDetails?: unknown }) => void>();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data));
    if (message.id) return waiting.get(message.id)?.(message.result);
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(message.params.args.map((a: { value?: unknown }) => String(a.value)).join(' '));
  });
  let id = 0;
  const send = (method: string, params: object = {}) =>
    new Promise<{ result?: { value?: unknown } }>((done) => {
      id += 1;
      waiting.set(id, done);
      socket.send(JSON.stringify({ id, method, params }));
    });
  await send('Runtime.enable');

  return {
    errors,
    open: (url: string) => send('Page.navigate', { url }),
    evaluate: async <T>(expression: string) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result?.value as T,
    async close() {
      socket.close();
      const gone = new Promise((done) => child.on('exit', done));
      child.kill();
      await gone;
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}
