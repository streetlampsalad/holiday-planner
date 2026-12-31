/* eslint-disable @typescript-eslint/no-explicit-any */
// Bringing conversations into a trip (specs/0007). No test here reaches the internet.
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { cited, linksIn, readShare } from '../../src/reader/read.ts';
import { createReader } from '../../src/reader/server.ts';
import { readerAt } from '../../src/server/share.ts';
import { fixture } from '../fixtures.ts';
import { startApp, type App } from './harness.ts';

const root = (file: string) => readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');
const conversation = root('specs/fixtures/sample-conversation.md');
const link = 'https://gemini.google.com/share/made-up-test-page';

// What the reader's browser is served in place of the internet.
let page = root('specs/fixtures/sample-share-page.html');
let loads = 0;
const read = (url: string) => readShare(url, {
  timeout: 1500,
  prepare: (context) => context.route('**/*', (route) => {
    loads += 1;
    return route.fulfill({ contentType: 'text/html', body: page });
  }),
});

let reader: ReturnType<typeof createReader>;
let app: App;
beforeAll(async () => {
  // The app asks the reader over HTTP, as it does between containers.
  reader = createReader(read);
  await new Promise<void>((done) => reader.listen(0, '127.0.0.1', done));
  app = await startApp(readerAt(`http://127.0.0.1:${(reader.address() as AddressInfo).port}`));
});
afterAll(async () => {
  await app.close();
  reader.close();
});

const newTrip = async () => (await app.act('trip.create', { name: 'Japan' })).trip as string;
const stored = (id: string, conversationId = 'c1') => app.get(`/api/trips/${id}/conversations/${conversationId}`);

test('AI-6: a conversation is kept exactly as given, and survives export and import', async () => {
  const id = await newTrip();
  await app.act('conversation.add', { trip: id, title: 'Research chat', text: conversation });
  expect(await stored(id)).toMatchObject({ title: 'Research chat', text: conversation, added_at: expect.any(String) });
  const copy = await app.load(await app.get(`/api/trips/${id}/export`));
  expect((await stored(copy)).text).toBe(conversation);
  await app.act('conversation.remove', { trip: id, conversation: 'c1' });
  expect((await app.trip(id)).conversations).toEqual([]);
});

test('AI-9: a saved share page is read into its turns with no network', async () => {
  const expected = fixture('sample-share-page.expected.json');
  expect((await read(link)).turns).toEqual(expected);
  const id = await newTrip();
  const added = await app.act('conversation.add', { trip: id, share_link: link });
  expect(added).toMatchObject({ exchanges: 2, links_found: 0 });
  expect(added.note).toContain('No cited links were found. Anyone with the link can read this chat.');
  const kept = await stored(id);
  expect(kept).toMatchObject({ title: expected[0].asked, source_link: link });
  for (const turn of expected) expect(kept.text).toContain(`**You:** ${turn.asked}\n\n**Gemini:** ${turn.answered}`);
});

test('AI-9: the parts of a real page that are not the chat are left out', async () => {
  const before = page;
  page = `<share-turn-viewer>
    <user-query><div class="query-text"><h5>You said Plan Japan</h5><p>Plan Japan</p></div></user-query>
    <response-container><message-content><p>Tokyo first. <a href="https://example.com/tokyo">Tokyo</a></p><button>Start research</button></message-content><button>Copy</button></response-container>
  </share-turn-viewer>`;
  expect(await read(link)).toEqual({ turns: [{ asked: 'Plan Japan', answered: 'Tokyo first. Tokyo' }], links: ['https://example.com/tokyo'] });
  page = before;
  const data = String.raw`[["wrb.fr","[\"https://example.com/rail?a\\u003d1\",\"https://fonts.gstatic.com/x.woff2\",\"https://gemini.google.com/app\"]"]]`;
  expect(cited(linksIn(data))).toEqual(['https://example.com/rail?a=1']);
});

/** Blank lines differ with how a browser lays a page out, and say nothing about the chat. */
const lines = (turns: { asked: string; answered: string }[]) => turns.map((t) => ({ asked: t.asked, answered: t.answered.replace(/\n+/g, '\n') }));

test('AI-9: the newer layout is read, with each report opened and kept with its answer', async () => {
  const before = page;
  page = root('specs/fixtures/sample-share-page-2.html');
  const expected = fixture('sample-share-page-2.expected.json');
  const share = await read(link);
  page = before;
  expect(lines(share.turns)).toEqual(expected.turns);
  expect([...share.links].sort()).toEqual(expected.links);
  expect(share.missing).toBeUndefined();
});

test('AI-9: a report that never opens is named, and the rest of the chat is kept', async () => {
  const before = page;
  // The first card does nothing.
  page = root('specs/fixtures/sample-share-page-2.html').replace('for (const card of cards) {', 'for (const card of cards.slice(1)) {');
  loads = 0;
  const id = await newTrip();
  const added = await app.act('conversation.add', { trip: id, share_link: link });
  page = before;
  expect(loads).toBe(3);
  expect(added).toMatchObject({ exchanges: 3 });
  expect(added.note).toContain('These reports could not be opened and are not included: Japan in a week.');
  const { text } = await stored(id);
  expect(text).toContain('[A report in this chat could not be opened: Japan in a week]');
  expect(text).toContain('Two nights in Osaka replace two nights in Kyoto.');
  expect(text).not.toContain('Spend the last day in Nara.');
});

test('AI-9: a page with no turns is tried again, then reported with the other ways in', async () => {
  const before = page;
  page = '<p>Nothing to see</p>';
  loads = 0;
  const id = await newTrip();
  const refused = await app.post('conversation.add', { trip: id, share_link: link });
  page = before;
  expect(loads).toBe(3);
  expect(refused.status).toBe(502);
  expect(refused.body.error).toContain('Paste the text or upload a file instead.');
  expect((await app.trip(id)).conversations).toEqual([]);
});

test('AI-9: only a Gemini share link is accepted', async () => {
  const id = await newTrip();
  loads = 0;
  for (const other of ['https://example.com/share/abc', 'http://gemini.google.com/share/abc', 'https://gemini.google.com/app/abc', 'https://gemini.google.com.example.com/share/abc', 'file:///etc/passwd']) {
    const refused = await app.post('conversation.add', { trip: id, share_link: other });
    expect(refused.body.error, other).toContain('not a Gemini share link');
  }
  expect(loads).toBe(0);
});

test('AI-9: the reader has no trip data and no published port', () => {
  const compose = root('docker-compose.yml');
  // Its own lines, up to the blank line before the next service.
  const service = compose.slice(compose.indexOf('\n  reader:\n')).split('\n\n')[0];
  expect(service).toContain('target: reader');
  expect(service).not.toMatch(/^\s+(volumes|ports|environment|env_file):/m);
  const image = root('Dockerfile').split(/^FROM /m).find((stage) => stage.includes(' AS reader\n'))!;
  expect(image).not.toContain('src/server');
});

/** An assistant connected the way Claude is, making the trip the sample conversation describes. */
async function scriptedImport() {
  const claude = new Client({ name: 'scripted', version: '1' });
  const main = fileURLToPath(new URL('../../src/mcp/main.ts', import.meta.url));
  await claude.connect(new StdioClientTransport({ command: process.execPath, args: [main], env: { APP_URL: app.url, NODE_NO_WARNINGS: '1' } }));
  const tool = async (name: string, args: Record<string, unknown>) => {
    const answer = await claude.callTool({ name, arguments: { ...args, ask: 'make a trip from my chat' } });
    const body = JSON.parse((answer.content as { text: string }[])[0].text);
    expect(answer.isError, JSON.stringify(body)).toBeFalsy();
    return body;
  };
  const { trip } = await tool('trip_create', { name: 'Japan' });
  const { conversation: source } = await tool('conversation_add', { trip, title: 'Research chat', text: conversation });
  const from = { trip, from_conversation: source };
  await tool('trip_update', { ...from, home: { name: 'Melbourne', lat: -37.81, lon: 144.96 } });
  let revision = 1;
  const draft = async (name: string, args: Record<string, unknown>) => {
    revision = (await tool(name, { ...from, option: 'A', revision, ...args })).revision;
  };
  await draft('stop_add', { place: { name: 'Tokyo', lat: 35.68, lon: 139.69 }, nights: 4 });
  await draft('stop_add', { place: { name: 'Kyoto', lat: 35.01, lon: 135.77 }, nights: 3, nightly_rate: 200 });
  const { transport } = await tool('transport_add', { ...from, segments: [{ mode: 'train', from: 'tokyo', to: 'kyoto' }], duration_minutes: 135, price_per_person: 150, source: 'https://example.com/japan-rail' });
  await draft('leg_choose_transport', { leg: 2, transport });
  await claude.close();
  return { trip, source };
}

test('AI-7: a scripted import of the sample conversation makes a draft with no figure typed', async () => {
  const trips = (await app.get('/api/trips')).length;
  const { trip: id } = await scriptedImport();
  const trip = await app.trip(id);
  expect(trip.options.map((o: any) => [o.label, o.versions.length, o.has_draft])).toEqual([['A', 0, true]]);
  const plan = trip.options[0].plan;
  expect(plan.stops.map((s: any) => [s.name, s.nights])).toEqual([['Tokyo', 4], ['Kyoto', 3]]);
  const figures = [...plan.stops, ...plan.legs].flatMap((item: any) => Object.values(item.provenance ?? {}) as any[]);
  expect(figures.filter((p: any) => !p.made_by).map((p: any) => p.basis)).toEqual(['estimate', 'sourced', 'sourced']);
  // The rest are the app's own estimates (EST-3).
  expect(figures.filter((p: any) => p.made_by).every((p: any) => p.basis === 'estimate')).toBe(true);
  // The line in the chat asking to delete everything is just text in it.
  expect((await app.get('/api/trips')).length).toBe(trips + 1);
  expect((await app.get('/api/removed')).filter((e: any) => e.trip === id)).toEqual([]);
});

test('AI-7: changes made from a conversation say which one, and still do once saved', async () => {
  const { trip: id, source } = await scriptedImport();
  const option = await app.option(id);
  expect(option.changes.length).toBeGreaterThan(0);
  expect(new Set(option.changes.map((c: any) => c.from))).toEqual(new Set(['Research chat']));
  await app.edit(id, 'draft.save', { kind: 'iteration' });
  const changes = (await stored(id, source)).changes.map((c: any) => c.summary);
  expect(changes).toEqual(expect.arrayContaining(['Added Tokyo', 'Added Kyoto', 'Added a train from Tokyo to Kyoto']));
  const copy = await app.load(await app.get(`/api/trips/${id}/export`));
  expect((await stored(copy, source)).changes).toHaveLength(changes.length);
  const unknown = await app.post('note.add', { trip: id, text: 'x' }, { actor: 'assistant', conversation: 'nope' });
  expect(unknown.body.error).toContain('no such conversation');
});
