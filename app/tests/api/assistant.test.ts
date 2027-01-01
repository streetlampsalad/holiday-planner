/* eslint-disable @typescript-eslint/no-explicit-any */
// The assistant connection (specs/0007), driven by a scripted MCP client with no AI model.
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { fileURLToPath } from 'node:url';
import { pack, packed } from '../../scripts/pack-plugin.ts';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { europeV1, fixture, picture } from '../fixtures.ts';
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
const putBack = async (entry: string, overwrite?: boolean) => {
  const res = await fetch(`${app.url}/api/removed/${entry}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ overwrite }) });
  return { status: res.status, body: (await res.json()) as any };
};
/** What can be put back for a trip, newest first. */
const removed = async (id: string) => ((await app.get('/api/removed')) as any[]).filter((e) => e.trip === id);
const putBackLast = async (id: string) => expect((await putBack((await removed(id))[0].id)).status).toBe(200);
/** Everything about a trip but how many times its drafts have changed. */
const everything = async (id: string) => {
  const trip = await app.trip(id);
  for (const option of trip.options) delete option.revision;
  return trip;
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

test('AI-10: a save, a discard, a delete and a change to a way of getting there all happen at once', async () => {
  const id = await europe();
  await change(id, 'stop_update', { stop: 2, nights: 4 });
  expect(await change(id, 'draft_save', { kind: 'iteration' })).toMatchObject({ version: 3 });
  expect(await saved(id)).toHaveLength(3);

  await change(id, 'stop_update', { stop: 2, nights: 6 });
  await change(id, 'draft_discard');
  expect((await optionOf(id)).has_draft).toBe(false);

  const way = (await app.trip(id)).shortlist[0];
  await tool('transport_update', { trip: id, transport: way.id, split_percent: [60, 40], ask: 'x' });
  expect((await app.trip(id)).shortlist[0].split_percent).toEqual([60, 40]);

  // Undoing a change made by hand does not wait either.
  await app.edit(id, 'stop.update', { stop: 2, nights: 9 });
  await change(id, 'draft_undo');
  expect((await optionOf(id)).plan.stops[1].nights).toBe(4);

  await tool('trip_delete', { trip: id, ask: 'x' });
  expect((await app.get('/api/trips')).map((t: any) => t.id)).not.toContain(id);
  expect((await app.get('/api/trips')).every((t: any) => !('waiting' in t))).toBe(true);
});

test('AI-11: what the assistant removes or discards can be put back as it was', async () => {
  const id = await europe();
  await app.act('note.add', { trip: id, text: 'Book early' });
  await app.act('note.add', { trip: id, text: 'Pack light' });
  await app.edit(id, 'stop.update', { stop: 2, nights: 9 });
  // A way of getting there that the draft is using, so that its legs have to come back too.
  const draft = (await app.option(id)).plan;
  const way = (await app.trip(id)).shortlist.find((o: any) => draft.legs.some((l: any) => l.transport === o.id));
  expect(way).toBeTruthy();

  const steps: [string, () => Promise<unknown>][] = [
    ['draft_discard', () => change(id, 'draft_discard')],
    ['transport_update', () => tool('transport_update', { trip: id, transport: way.id, duration_minutes: 999, replace_typed: true, ask: 'x' })],
    ['note_remove', () => tool('note_remove', { trip: id, note: 1, ask: 'x' })],
    ['trip_delete', () => tool('trip_delete', { trip: id, ask: 'x' })],
  ];
  for (const [name, step] of steps) {
    const before = await everything(id);
    await step();
    const listed = await app.get('/api/removed');
    expect((listed as any[])[0], name).toMatchObject({ trip: id, trip_name: 'Europe 2026', action: name.replace('_', '.') });
    await putBackLast(id);
    expect(await everything(id), name).toEqual(before);
    expect(await removed(id), name).toEqual([]);
  }
});

test('AI-11: every action outside a draft that removes or replaces something can be put back', async () => {
  const id = await europe();
  await app.act('note.add', { trip: id, text: 'Book early' });
  await app.act('place.add', { trip: id, name: 'Siena', lat: 43.32, lon: 11.33 });
  await app.act('place.set_photo', { trip: id, place: 'siena', mime: 'image/jpeg', data_base64: picture('one') });
  await app.act('activity.set_photo', { trip: id, place: 'florence', activity: 'Uffizi', mime: 'image/jpeg', data_base64: picture('three') });
  // Two kept videos, so that one can replace the other.
  const [first, second] = [app.store.addClip(Buffer.from('one')), app.store.addClip(Buffer.from('two'))];
  await app.act('activity.set_clip', { trip: id, place: 'florence', activity: 'Uffizi', clip: first });
  await app.act('conversation.add', { trip: id, title: 'Chat', text: 'Hello' });
  await app.act('feedback.add', { trip: id, traveller: 'Traveller B', on: { kind: 'trip' }, note: 'More time in Italy?' });
  await app.act('option.choose', { trip: id, option: 'A' });
  const [traveller, way] = [(await app.trip(id)).travellers, (await app.trip(id)).shortlist[0].id];
  const rough = { actor: 'assistant' };
  await app.act('conditions.set_month', { trip: id, place: 'krakow', month: 5, crowds: 'quiet' }, rough);
  await app.act('conditions.add_date', { trip: id, place: 'krakow', kind: 'busy', name: 'A fair', from: '2027-05-16' }, rough);
  await app.act('conditions.set_fare', { trip: id, month: 5, price_per_person: 2500 }, rough);

  /** The actions that only add, so there is nothing to keep. */
  const adds = ['trip.create', 'place.add', 'transport.add', 'note.add', 'conversation.add', 'feedback.add', 'conditions.add_date'];
  // These ask a source first; what they replace is covered with WHEN-15 in when.test.ts.
  const lookups = ['conditions.get_weather', 'conditions.get_crowds', 'conditions.get_holidays', 'conditions.get_park_hours'];
  const changes: Record<string, object> = {
    'trip.update': { name: 'Europe again', travellers: [...traveller, 'Traveller C'], start_date: '2027-05-01' },
    'trip.archive': {},
    'trip.restore': {},
    'place.update': { place: 'siena', name: 'Sienna' },
    'place.set_photo': { place: 'siena', mime: 'image/jpeg', data_base64: picture('two') },
    'place.remove_photo': { place: 'siena' },
    'place.remove': { place: 'siena' },
    'activity.set_photo': { place: 'florence', activity: 'Uffizi', mime: 'image/jpeg', data_base64: picture('four') },
    'activity.remove_photo': { place: 'florence', activity: 'Uffizi' },
    'activity.set_clip': { place: 'florence', activity: 'Uffizi', clip: second },
    'activity.remove_clip': { place: 'florence', activity: 'Uffizi' },
    'transport.update': { transport: way, split_percent: [60, 40] },
    'transport.remove': { transport: way },
    'note.update': { note: 1, text: 'Book later' },
    'note.remove': { note: 1 },
    'option.rename': { option: 'A', name: 'Renamed' },
    'option.reopen': { option: 'A' },
    'option.choose': { option: 'A' },
    'conversation.remove': { conversation: 'c1' },
    'feedback.resolve': { feedback: 'f1' },
    'feedback.remove': { feedback: 'f1' },
    'draft.save': { option: 'A', kind: 'iteration', name: 'Saved under a new name' },
    'conditions.set_month': { place: 'krakow', month: 5, crowds: 'busy' },
    'conditions.clear_month': { place: 'krakow', month: 5 },
    'conditions.update_date': { date: 'd1', name: 'A bigger fair' },
    'conditions.remove_date': { date: 'd1' },
    'conditions.set_fare': { month: 5, price_per_person: 2600 },
    'conditions.remove_fare': { month: 5 },
    'trip.delete': {},
  };
  const outside = ((await app.get('/api/actions')) as any[]).filter((a) => !a.draft || a.name === 'draft.save').map((a) => a.name);
  expect(outside.filter((n) => !adds.includes(n) && !lookups.includes(n)).sort()).toEqual(Object.keys(changes).sort());

  for (const [action, input] of Object.entries(changes)) {
    if (action === 'trip.restore') await app.act('trip.archive', { trip: id });
    if (action === 'option.choose') await app.act('option.reopen', { trip: id, option: 'A' });
    if (action === 'draft.save') {
      await app.edit(id, 'stop.update', { stop: 2, nights: 4 });
      await app.act(action, { trip: id, revision: (await app.option(id)).revision, ...input }, { actor: 'assistant' });
      await putBackLast(id);
      // The version it saved stays. Only the name it replaced comes back.
      expect((await app.option(id)).name).toBe('Main plan');
      continue;
    }
    // Choosing when nothing was chosen only adds.
    if (action === 'option.choose') {
      await app.act(action, { trip: id, ...input }, { actor: 'assistant' });
      expect(await removed(id), action).toEqual([]);
      continue;
    }
    const before = await everything(id);
    await app.act(action, { trip: id, ...input }, { actor: 'assistant' });
    expect((await removed(id)).map((e: any) => e.action), action).toEqual([action]);
    await putBackLast(id);
    expect(await everything(id), action).toEqual(before);
    if (action === 'trip.restore') await app.act('trip.restore', { trip: id });
  }
});

test('AI-11: an undo can be put back, and something added under a freed id stays', async () => {
  const id = await europe();
  await change(id, 'stop_update', { stop: 2, nights: 4 });
  const before = await everything(id);
  await change(id, 'draft_undo');
  await putBackLast(id);
  expect(await everything(id)).toEqual(before);

  await app.act('conversation.add', { trip: id, title: 'First', text: 'one' });
  await tool('conversation_remove', { trip: id, conversation: 'c1', ask: 'x' });
  await app.act('conversation.add', { trip: id, title: 'Second', text: 'two' });
  await putBackLast(id);
  expect((await app.trip(id)).conversations.map((c: any) => [c.id, c.title])).toEqual([['c2', 'First'], ['c1', 'Second']]);
});

test('AI-11: putting back something that has changed since asks first', async () => {
  const id = await europe();
  await app.act('note.add', { trip: id, text: 'Book early' });
  await tool('note_update', { trip: id, note: 1, text: 'Book in March', ask: 'x' });
  await app.act('note.update', { trip: id, note: 1, text: 'Book in April' });
  const [entry] = await removed(id);
  const refused = await putBack(entry.id);
  expect(refused.status).toBe(409);
  expect(refused.body.error).toContain('changed since');
  expect((await app.trip(id)).notes[0].text).toBe('Book in April');
  expect((await putBack(entry.id, true)).status).toBe(200);
  expect((await app.trip(id)).notes[0].text).toBe('Book early');
  expect((await putBack(entry.id, true)).status).toBe(400);

  // A discarded draft, with another started since.
  await change(id, 'stop_update', { stop: 2, nights: 6 });
  await change(id, 'draft_discard');
  await app.edit(id, 'stop.update', { stop: 3, nights: 1 });
  const [draft] = await removed(id);
  expect((await putBack(draft.id)).status).toBe(409);
  expect((await app.option(id)).plan.stops[1].nights).not.toBe(6);
  await putBack(draft.id, true);
  expect((await app.option(id)).plan.stops[1].nights).toBe(6);
});

test('AI-11: only the assistant\'s removals are kept, and a trip deleted by hand takes its list with it', async () => {
  const id = await europe();
  await app.act('note.add', { trip: id, text: 'Book early' });
  await app.act('note.remove', { trip: id, note: 1 });
  expect(await removed(id)).toEqual([]);
  await tool('note_add', { trip: id, text: 'Again', ask: 'x' });
  await tool('note_remove', { trip: id, note: 1, ask: 'x' });
  expect(await removed(id)).toHaveLength(1);
  await app.act('trip.delete', { trip: id });
  expect(await removed(id)).toEqual([]);
});

test('AI-4: the assistant cannot create or change a figure so that it shows as typed', async () => {
  const id = await europe();
  await change(id, 'stop_update', { stop: 2, nightly_rate: 210, replace_typed: true });
  await change(id, 'stop_update', { stop: 3, nightly_rate: 220, source: 'https://example.com/rates', replace_typed: true });
  await change(id, 'cost_update', { cost: 1, per_person: true, replace_typed: true });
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
  await change(id, 'draft_save', { kind: 'iteration' }, 'research');

  const file = await app.get(`/api/trips/${id}/export`);
  const copy = await app.trip(await app.load(file));
  for (const view of [await app.trip(id), copy]) {
    expect(view.options[0].plan.stops[1].notes).toEqual([{ text: 'Old town is walkable. https://example.com/krakow', author: 'assistant' }]);
    const found = view.shortlist.find((o: any) => o.duration_minutes === 600);
    expect(found.provenance.price_per_person).toMatchObject({ basis: 'sourced', source: 'https://example.com/night-train' });
  }
});

test('AI-8: an MCP client lists a tool for every action and read, and none that puts something back', async () => {
  const { tools } = await claude.listTools();
  const actions = (await app.get('/api/actions')).map((a: any) => a.name.replace('.', '_'));
  const reads = ['list_trips', 'get_trip', 'get_version', 'compare_versions', 'search_places', 'get_conversation', 'get_period', 'get_year', 'get_event_dates', 'search_parks', 'list_regions'];
  expect(tools.map((t) => t.name).filter((n) => /put_back|removed|kept|confirm/.test(n))).toEqual([]);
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

test('AI-15: the plugin file is what packing its source gives, and starts the connection in the app\'s container', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (file: string) => readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');
  expect(readFileSync(packed).equals(pack()), 'run node scripts/pack-plugin.ts').toBe(true);
  const project = read('docker-compose.yml').match(/^name: (.+)$/m)![1];
  // Nothing but the command: no settings to fill in, no key, no script of its own.
  expect(JSON.parse(read('plugin/.mcp.json'))).toEqual({
    mcpServers: { 'holiday-planner': { command: 'docker', args: ['exec', '-i', `${project}-app-1`, 'node', 'src/mcp/main.ts'] } },
  });
  expect(JSON.parse(read('plugin/.claude-plugin/plugin.json')).name).toBe('holiday-planner');
  expect(read('README.md')).toContain('dist\\holiday-planner.plugin');
});

test('AI-12: reading a draft names every missing figure', async () => {
  const { trip: id } = await tool('trip_create', { name: 'Japan', ask: 'new' });
  await tool('trip_update', { trip: id, home: { name: 'Home town', lat: -33.9, lon: 151.2 }, ask: 'new' });
  await change(id, 'stop_add', { place: { name: 'Kyoto', lat: 35.01, lon: 135.77 }, nights: 3 });
  // The app filled these two in with its own estimates (EST-3).
  await app.edit(id, 'stop.update', { stop: 1, nightly_rate: null });
  await app.edit(id, 'stop.set_daily_spend', { stop: 1, amount: null });
  expect((await optionOf(id)).plan.missing_figures).toEqual([
    'Nightly rate at Kyoto (stop 1)',
    'A way of getting from Home town to Kyoto (leg 1)', 'Price from Home town to Kyoto (leg 1)', 'Duration from Home town to Kyoto (leg 1)',
    'A way of getting from Kyoto to Home town (leg 2)', 'Price from Kyoto to Home town (leg 2)', 'Duration from Kyoto to Home town (leg 2)',
    'Daily spend',
  ]);
  expect((await tool('get_version', { trip: id, version: 'A.draft' })).plan.missing_figures).toHaveLength(8);
});

test('AI-12: a figure the user typed stays unless the call says they asked for it to change', async () => {
  const id = await europe();
  await app.edit(id, 'plan.set_daily_spend', { amount: 100 });
  await app.edit(id, 'activity.add', { stop: 1, name: 'Walking tour', days: 1 });
  const before = await everything(id);
  const way = before.shortlist.find((o: any) => o.price_per_person !== null);
  const { revision } = await optionOf(id);
  const draft = { option: 'A', revision };
  const attempts: [string, object][] = [
    ['stop_update', { ...draft, stop: 2, nightly_rate: 1 }],
    ['stop_update', { ...draft, stop: 2, nightly_rate: null }],
    ['cost_update', { ...draft, cost: 1, amount: 1 }],
    ['cost_update', { ...draft, cost: 1, per_person: !before.options[0].plan.cost_items[0].per_person }],
    ['plan_set_daily_spend', { ...draft, amount: 1 }],
    ['activity_update', { ...draft, stop: 1, activity: 1, days: 3 }],
    ['transport_update', { transport: way.id, price_per_person: 1 }],
  ];
  for (const [name, input] of attempts) {
    const refused = await call(name, { trip: id, ask: 'x', ...input });
    expect(refused.failed, name).toBe(true);
    expect(refused.body.error, name).toContain('typed');
  }
  expect(await everything(id)).toEqual(before);

  // Sending it back unchanged is not replacing it, and it stays typed.
  const rate = before.options[0].plan.stops[1].nightly_rate;
  await change(id, 'stop_update', { stop: 2, nightly_rate: rate, nights: 4 });
  expect((await optionOf(id)).plan.stops[1].provenance?.nightly_rate?.basis).toBeUndefined();

  await change(id, 'stop_update', { stop: 2, nightly_rate: 1, replace_typed: true });
  const stop = (await optionOf(id)).plan.stops[1];
  expect([stop.nightly_rate, stop.provenance.nightly_rate.basis]).toEqual([1, 'estimate']);
  // Its own estimate it can change freely.
  await change(id, 'stop_update', { stop: 2, nightly_rate: 2 });
  expect((await optionOf(id)).plan.stops[1].nightly_rate).toBe(2);
});

test('AI-12: a second, cheaper copy of the same way of getting there does not replace a typed price', async () => {
  const id = await europe();
  await app.edit(id, 'stop.update', { stop: 2, nights: 4 });
  const view = await app.trip(id);
  const plan = view.options[0].plan;
  const index = plan.legs.findIndex((l: any) => l.transport && l.price_per_person !== null);
  const way = view.shortlist.find((o: any) => o.id === plan.legs[index].transport);
  const { transport } = await tool('transport_add', { trip: id, segments: way.segments.map(({ mode, from, to }: any) => ({ mode, from, to })), price_per_person: 1, duration_minutes: way.duration_minutes, ask: 'x' });
  const args = { trip: id, option: 'A', revision: (await optionOf(id)).revision, leg: index + 1, transport, ask: 'x' };
  const refused = await call('leg_choose_transport', args);
  expect(refused.failed).toBe(true);
  expect(refused.body.error).toContain('typed');
  await tool('leg_choose_transport', { ...args, replace_typed: true });
  expect((await optionOf(id)).plan.legs[index].price_per_person).toBe(1);
});

test('AI-12: a typed activity price stays, whether the assistant changes it or takes it off', async () => {
  const id = await europe();
  await app.edit(id, 'activity.add', { stop: 1, name: 'Salt mine', price: 40 });
  const before = (await optionOf(id)).plan.stops[0].activities[0];
  const args = { trip: id, option: 'A', revision: (await optionOf(id)).revision, stop: 1, activity: 1, ask: 'x' };
  for (const change_ of [{ price: 1 }, { price: null }, { per_person: false }]) {
    const refused = await call('activity_update', { ...args, ...change_ });
    expect(refused.body.error, JSON.stringify(change_)).toContain('typed');
  }
  await change(id, 'activity_update', { stop: 1, activity: 1, price: 40, note: 'Book ahead' });
  expect((await optionOf(id)).plan.stops[0].activities[0].provenance).toEqual(before.provenance);
  await change(id, 'activity_update', { stop: 1, activity: 1, price: null, replace_typed: true });
  expect((await optionOf(id)).plan.stops[0].activities[0].price).toBeUndefined();
});

test('AI-13: the connection tells the assistant to research activities and nights, and to fill every figure', () => {
  const instructions = claude.getInstructions()!;
  for (const words of ['rough idea', 'nothing needs to be imported', 'Research things to do in each place and how long to stay', 'give every price, nightly rate, duration and daily spend a figure']) {
    expect(instructions).toContain(words);
  }
});

test('AI-13: a scripted connection builds a trip from a rough idea, with no figure missing', async () => {
  const places = ['Los Angeles', 'Dallas', 'New York City', 'Niagara Falls', 'Toronto', 'Banff', 'Vancouver'];
  const stays = [4, 2, 4, 2, 3, 3, 3];
  const todo = ['Disneyland', 'Sixth Floor Museum', 'Central Park', 'Boat to the falls', 'CN Tower', 'Lake Louise', 'Stanley Park'];
  const ask = '3 weeks around the US and Canada';
  const find = async (query: string) => {
    const [found] = await tool('search_places', { query });
    expect(found, query).toBeTruthy();
    return { name: found.name, lat: found.lat, lon: found.lon };
  };
  const { trip: id } = await tool('trip_create', { name: 'US and Canada', ask });
  await tool('trip_update', { trip: id, home: await find('Melbourne'), length_limit_nights: 21, ask });
  const ids: string[] = [];
  for (const [i, name] of places.entries()) {
    await change(id, 'stop_add', { place: await find(name), nights: stays[i], nightly_rate: 250 }, ask);
    await change(id, 'activity_add', { stop: i + 1, name: todo[i], days: 1 }, ask);
    await change(id, 'stop_note_add', { stop: i + 1, text: `Why ${stays[i]} nights: https://example.com/${i}` }, ask);
  }
  const home = (await app.trip(id)).home;
  ids.push(home, ...(await optionOf(id)).plan.stops.map((s: any) => s.place), home);
  for (let leg = 1; leg < ids.length; leg += 1) {
    const { transport } = await tool('transport_add', { trip: id, segments: [{ mode: 'flight', from: ids[leg - 1], to: ids[leg] }], price_per_person: 300, duration_minutes: 240, ask });
    await change(id, 'leg_choose_transport', { leg, transport }, ask);
  }
  await change(id, 'plan_set_daily_spend', { amount: 120 }, ask);

  const option = await optionOf(id);
  const { plan } = option;
  expect([option.versions.length, option.has_draft, plan.stops.length]).toEqual([0, true, 7]);
  expect(plan.summary.nights_away).toBeLessThanOrEqual(21);
  expect(plan.nights_over_limit).toBeLessThanOrEqual(0);
  for (const stop of plan.stops) {
    expect(stop.activities).toHaveLength(1);
    expect(stop.notes[0].text).toContain('https://');
  }
  expect(plan.legs.every((l: any) => l.segments.length > 0)).toBe(true);
  expect([plan.missing_figures, plan.summary.missing_prices, plan.summary.missing_durations]).toEqual([[], 0, 0]);
  const map = await app.get(`/api/versions/${id}.A.draft/map`);
  expect(map.features.filter((f: any) => f.properties.kind === 'stop')).toHaveLength(7);
});

test('EST-7: a scripted connection reads the app\'s estimate as such and replaces it with its own', async () => {
  const { trip: id } = await tool('trip_create', { name: 'New', ask: 'x' });
  await change(id, 'stop_add', { place: { name: 'Krakow', lat: 50.06, lon: 19.94 } });
  const read = (await tool('get_trip', { trip: id })).options[0].plan;
  expect(read.stops[0].provenance.nightly_rate).toMatchObject({ basis: 'estimate', made_by: 'app' });
  expect(read.missing_figures.filter((f: string) => /Krakow \(stop|Daily spend/.test(f))).toEqual([]);
  await change(id, 'stop_update', { stop: 1, nightly_rate: 280, source: 'https://example.com/hotels' });
  await change(id, 'stop_set_daily_spend', { stop: 1, amount: 120 });
  const { provenance } = (await optionOf(id)).plan.stops[0];
  expect(provenance).toEqual({ nightly_rate: { basis: 'sourced', source: 'https://example.com/hotels' }, daily_spend_per_person: { basis: 'estimate' } });
});

test('EST-7: the connection says what to do with the app\'s estimates', () => {
  const instructions = claude.getInstructions()!;
  for (const words of ['Treat them as placeholders', 'stays and long flights first', 'how they will live somewhere', 'stop_set_daily_spend']) {
    expect(instructions).toContain(words);
  }
});

test('SHOW-10: a scripted assistant reads the feedback for a trip, with who gave it', async () => {
  const id = await europe();
  await app.act('feedback.add', { trip: id, traveller: 'Traveller B', on: { kind: 'trip' }, note: 'What about Siena?' });
  expect((await tool('get_trip', { trip: id })).feedback).toMatchObject([{ traveller: 'Traveller B', note: 'What about Siena?' }]);
});

test('LOOK-5: a scripted assistant sets the look and colour set, and reading the trip returns them', async () => {
  const id = await europe();
  await tool('trip_update', { trip: id, ask: 'make it look like a ticket', look: 'pass', colours: 'desert' });
  expect(await tool('get_trip', { trip: id })).toMatchObject({ look: 'pass', colours: 'desert' });
});
