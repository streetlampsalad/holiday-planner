/* eslint-disable @typescript-eslint/no-explicit-any */
// The assistant connection (specs/0007), driven by a scripted MCP client with no AI model.
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { europeV1, fixture } from '../fixtures.ts';
import { startApp, type App } from './harness.ts';

let app: App;
let claude: Client;
const main = fileURLToPath(new URL('../../src/mcp/main.ts', import.meta.url));

beforeAll(async () => {
  app = await startApp();
  claude = new Client({ name: 'scripted', version: '1' });
  await claude.connect(new StdioClientTransport({ command: process.execPath, args: [main], env: { APP_URL: app.url, NODE_NO_WARNINGS: '1' } }));
});
afterAll(async () => {
  await claude.close();
  await app.close();
});

const call = async (name: string, args: object = {}) => {
  const answer = await claude.callTool({ name, arguments: args as Record<string, unknown> });
  return { failed: answer.isError === true, body: JSON.parse((answer.content as { text: string }[])[0].text) };
};
const tool = async (name: string, args: object = {}) => {
  const { failed, body } = await call(name, args);
  expect(failed, JSON.stringify(body)).toBe(false);
  return body;
};
const optionOf = async (id: string, label = 'A') => (await tool('get_trip', { trip: id })).options.find((o: any) => o.label === label);
/** A draft change by the assistant against the draft as it is now. */
const change = async (id: string, name: string, args: object = {}, ask = 'one ask') =>
  tool(name, { trip: id, option: 'A', revision: (await optionOf(id)).revision, ask, ...args });
const europe = () => app.load(fixture('europe-2026.json'));
const answer = async (id: string, request: string, decision: string) => {
  const res = await fetch(`${app.url}/api/trips/${id}/requests/${request}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision }) });
  return { status: res.status, body: (await res.json()) as any };
};
const saved = async (id: string) => (await app.get(`/api/trips/${id}/export`)).options[0].versions;

async function runScript(id: string) {
  for (const { action, ...input } of fixture('europe-2026.actions.json')) {
    const name = action.replace('.', '_');
    if (action.startsWith('transport.')) await tool(name, { trip: id, ask: 'swap the cities', ...input });
    else await change(id, name, input, 'swap the cities');
  }
}

test('AI-1: a scripted assistant connection runs the worked script and reads the results back', async () => {
  const id = await app.load(europeV1());
  await runScript(id);
  const expected = fixture('europe-2026.expected.json').A2;
  expect((await optionOf(id)).plan.summary).toMatchObject({ cost: expected.cost, travel_minutes: expected.travel_minutes, shares: expected.shares });
  const comparison = await tool('compare_versions', { trip: id, versions: ['A.1', 'A.draft'] });
  expect(comparison.columns[1].added).toHaveLength(3);
  expect((await tool('get_version', { trip: id, version: 'A.draft' })).plan.stops).toHaveLength(8);
});

test('AI-2: assistant changes leave the saved version alone and are listed as the assistant\'s', async () => {
  const id = await europe();
  const before = await saved(id);
  await change(id, 'stop_update', { stop: 2, nights: 4 });
  expect(await saved(id)).toEqual(before);
  const option = await optionOf(id);
  expect(option.versions.at(-1).summary.nights_in_places).toBe(29);
  expect(option.changes).toEqual([expect.objectContaining({ actor: 'assistant', summary: 'Changed nights from 3 to 4 at Krakow' })]);
  // One ask undoes as one step, without anyone confirming, since only its own changes go.
  await change(id, 'stop_update', { stop: 3, nights: 1 });
  await change(id, 'draft_undo');
  expect((await optionOf(id)).changes).toEqual([]);
});

test('AI-3: a save waits for the person, who can confirm or decline it', async () => {
  const id = await europe();
  await change(id, 'stop_update', { stop: 2, nights: 4 });
  const draft = (await app.option(id)).plan;

  const asked = await change(id, 'draft_save', { kind: 'option' });
  expect(asked.summary).toContain('Waiting for the person to confirm');
  expect(await saved(id)).toHaveLength(2);
  expect((await app.trip(id)).requests).toEqual([expect.objectContaining({ says: 'Save option A\'s changes as a new option, keeping A as it was', stale: false })]);

  expect((await answer(id, asked.held, 'decline')).status).toBe(200);
  let trip = await app.trip(id);
  expect([trip.requests, trip.options.length, trip.options[0].plan]).toEqual([[], 1, draft]);
  expect((await answer(id, asked.held, 'confirm')).status).toBe(404);

  const again = await change(id, 'draft_save', { kind: 'iteration' });
  expect((await answer(id, again.held, 'confirm')).body).toMatchObject({ version: 3 });
  trip = await app.trip(id);
  expect([trip.options[0].versions.length, trip.options[0].has_draft, trip.requests]).toEqual([3, false, []]);
});

test('AI-3: changes and removals outside a draft wait, and additions do not', async () => {
  const { trip: id } = await tool('trip_create', { name: 'Japan', ask: 'new' });
  // Filling in an empty setting adds something.
  await tool('trip_update', { trip: id, home: { name: 'Home town', lat: -33.9, lon: 151.2 }, start_date: '2027-04-01', ask: 'new' });
  await tool('note_add', { trip: id, text: 'Cherry blossom in April', ask: 'new' });
  await tool('place_add', { trip: id, name: 'Kyoto', lat: 35.01, lon: 135.77, ask: 'new' });
  const before = await app.get(`/api/trips/${id}/export`);
  expect([before.start_date, before.notes.length, before.places.length]).toEqual(['2027-04-01', 1, 2]);

  const held = [
    await tool('note_remove', { trip: id, note: 1, ask: 'tidy' }),
    await tool('place_remove', { trip: id, place: 'kyoto', ask: 'tidy' }),
    await tool('trip_update', { trip: id, name: 'Japan in spring', ask: 'tidy' }),
    await tool('trip_delete', { trip: id, ask: 'tidy' }),
  ];
  expect(held.every((h) => h.held)).toBe(true);
  expect(await app.get(`/api/trips/${id}/export`)).toEqual(before);
  expect((await app.trip(id)).requests.map((r: any) => r.says)).toEqual([
    'Remove the trip note “Cherry blossom in April”', 'Remove the place Kyoto', 'Change the trip\'s name from Japan to Japan in spring', 'Delete the trip “Japan” and all its versions',
  ]);
  expect((await app.get('/api/trips')).find((t: any) => t.id === id).waiting).toBe(4);

  // Something the action would refuse is refused at once, and nothing waits.
  const refused = await call('place_remove', { trip: id, place: 'home-town', ask: 'tidy' });
  expect(refused.body.error).toContain('still used');
  expect((await app.trip(id)).requests).toHaveLength(4);
});

test('AI-3: undoing a change made by hand waits for the person', async () => {
  const id = await europe();
  await app.edit(id, 'stop.update', { stop: 2, nights: 9 });
  const asked = await change(id, 'draft_undo');
  expect(asked.held).toBeTruthy();
  expect((await optionOf(id)).plan.stops[1].nights).toBe(9);
  expect((await answer(id, asked.held, 'confirm')).status).toBe(200);
  expect((await optionOf(id)).plan.stops[1].nights).toBe(3);
  await change(id, 'stop_update', { stop: 2, nights: 5 });
  const discard = await change(id, 'draft_discard');
  expect((await optionOf(id)).has_draft).toBe(true);
  await answer(id, discard.held, 'confirm');
  expect((await optionOf(id)).has_draft).toBe(false);
});

test('AI-3: a request whose draft or target has changed since cannot be confirmed', async () => {
  const id = await europe();
  await change(id, 'stop_update', { stop: 2, nights: 4 });
  const save = await change(id, 'draft_save', { kind: 'iteration' });
  await tool('note_add', { trip: id, text: 'First', ask: 'notes' });
  const remove = await tool('note_remove', { trip: id, note: 1, ask: 'notes' });
  await app.edit(id, 'stop.update', { stop: 3, nights: 1 });
  await app.act('note.update', { trip: id, note: 1, text: 'Rewritten by hand' });

  const trip = await app.trip(id);
  expect(trip.requests.map((r: any) => r.stale)).toEqual([true, true]);
  for (const request of [save.held, remove.held]) expect((await answer(id, request, 'confirm')).status).toBe(409);
  expect([(await saved(id)).length, (await app.trip(id)).notes[0].text]).toEqual([2, 'Rewritten by hand']);
  for (const request of [save.held, remove.held]) expect((await answer(id, request, 'decline')).status).toBe(200);
});

test('AI-3: the assistant connection has no way to confirm a request', async () => {
  const names = (await claude.listTools()).tools.map((t) => t.name);
  expect(names.filter((n) => /confirm|decline|request|answer/.test(n))).toEqual([]);
  // Nor by naming itself the person: the connection always says who is asking.
  const id = await europe();
  const asked = await call('trip_delete', { trip: id, ask: 'x', actor: 'user' });
  expect(asked.failed).toBe(true);
  expect((await app.trip(id)).name).toBe('Europe 2026');
});

test('AI-4: the assistant cannot create or change a figure so that it shows as typed', async () => {
  const id = await europe();
  await change(id, 'stop_update', { stop: 2, nightly_rate: 210 });
  await change(id, 'stop_update', { stop: 3, nightly_rate: 220, source: 'https://example.com/rates' });
  await change(id, 'cost_update', { cost: 1, per_person: true });
  await tool('transport_add', { trip: id, segments: [{ mode: 'train', from: 'krakow', to: 'salzburg' }], price_per_person: 90, duration_minutes: 400, ask: 'x' });
  const view = await tool('get_trip', { trip: id });
  const plan = view.options[0].plan;
  expect(plan.stops[1].provenance.nightly_rate.basis).toBe('estimate');
  expect(plan.stops[2].provenance.nightly_rate.basis).toBe('sourced');
  expect(plan.cost_items[0].provenance.amount.basis).toBe('estimate');
  expect(Object.values(view.shortlist.at(-1).provenance).map((p: any) => p.basis)).toEqual(['estimate', 'estimate']);
  // A tool has no input that says a figure is typed.
  const sneaky = await call('stop_update', { trip: id, option: 'A', revision: view.options[0].revision, stop: 2, nightly_rate: 1, basis: 'typed', ask: 'x' });
  expect(sneaky.failed).toBe(true);
});

test('AI-5: research shows on the stop and in the shortlist, and survives export and import', async () => {
  const id = await europe();
  await change(id, 'stop_note_add', { stop: 2, text: 'Old town is walkable. https://example.com/krakow' }, 'research');
  await tool('transport_add', {
    trip: id, id: 'night-train', segments: [{ mode: 'train', from: 'krakow', to: 'salzburg' }], transit_nights: 1, duration_minutes: 600, price_per_person: 75, source: 'https://example.com/night-train', ask: 'research',
  });
  const save = await change(id, 'draft_save', { kind: 'iteration' }, 'research');
  await answer(id, save.held, 'confirm');

  const file = await app.get(`/api/trips/${id}/export`);
  const copy = await app.trip(await app.load(file));
  for (const view of [await app.trip(id), copy]) {
    expect(view.options[0].plan.stops[1].notes).toEqual([{ text: 'Old town is walkable. https://example.com/krakow', author: 'assistant' }]);
    const found = view.shortlist.find((o: any) => o.duration_minutes === 600);
    expect(found.provenance.price_per_person).toMatchObject({ basis: 'sourced', source: 'https://example.com/night-train' });
  }
});

test('AI-8: an MCP client lists a tool for every action and read, and none that confirms', async () => {
  const { tools } = await claude.listTools();
  const actions = (await app.get('/api/actions')).map((a: any) => a.name.replace('.', '_'));
  const reads = ['list_trips', 'get_trip', 'get_version', 'compare_versions', 'search_places', 'get_conversation'];
  expect(tools.map((t) => t.name).sort()).toEqual([...actions, ...reads].sort());
  for (const t of tools) {
    expect(t.name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
    expect(t.inputSchema.type).toBe('object');
    expect(Object.keys(t.inputSchema).filter((k) => ['oneOf', 'anyOf', 'allOf'].includes(k))).toEqual([]);
    expect((t.description ?? '').length, t.name).toBeGreaterThan(12);
    if (actions.includes(t.name)) expect(t.inputSchema.required).toContain('ask');
  }
});

test('AI-8: a change against an old state of the draft is refused with the draft as it is now', async () => {
  const id = await europe();
  const stale = await call('stop_update', { trip: id, option: 'A', revision: 7, stop: 2, nights: 4, ask: 'x' });
  expect(stale.failed).toBe(true);
  expect(stale.body.now.options[0].revision).toBe(0);
});

test('AI-8: the command in the README starts the connection in the app\'s container, with no key', async () => {
  const { readFileSync, existsSync } = await import('node:fs');
  const root = (file: string) => new URL(`../../../${file}`, import.meta.url);
  const block = readFileSync(root('README.md'), 'utf8').match(/```json\n([\s\S]*?)```/)![1];
  const server = JSON.parse(block.replaceAll(/^ {3}/gm, '')).mcpServers['holiday-planner'];
  const project = readFileSync(root('docker-compose.yml'), 'utf8').match(/^name: (.+)$/m)![1];
  expect(server.command).toBe('docker');
  expect(server.args).toEqual(['exec', '-i', `${project}-app-1`, 'node', 'src/mcp/main.ts']);
  expect(existsSync(root('app/src/mcp/main.ts'))).toBe(true);
  expect(server.env).toBeUndefined();
});

test('SHOW-10: a scripted assistant reads the feedback for a trip, with who gave it', async () => {
  const id = await europe();
  await app.act('feedback.add', { trip: id, traveller: 'Traveller B', on: { kind: 'trip' }, note: 'What about Siena?' });
  expect((await tool('get_trip', { trip: id })).feedback).toMatchObject([{ traveller: 'Traveller B', note: 'What about Siena?' }]);
});
