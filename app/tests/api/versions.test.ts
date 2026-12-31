/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, expect, test } from 'vitest';
import { europeV1, fixture } from '../fixtures.ts';
import { startApp, type App } from './harness.ts';

let app: App;
beforeAll(async () => { app = await startApp(); });
afterAll(() => app.close());
const europe = () => app.load(fixture('europe-2026.json'));
const script = fixture('europe-2026.actions.json') as ({ action: string } & Record<string, any>)[];

async function runScript(id: string, actor: 'user' | 'assistant') {
  for (const { action, ...input } of script) {
    if (action.startsWith('transport.')) await app.act(action, { trip: id, ...input }, { actor });
    else await app.edit(id, action, input, { actor, request_id: 'r1' });
  }
}

test('VER-1: a change starts a draft that is kept, and leaves the saved version alone', async () => {
  const id = await europe();
  await app.edit(id, 'stop.update', { stop: 2, nights: 4 });
  const option = await app.option(id);
  expect(option.has_draft).toBe(true);
  expect(option.versions.at(-1).summary.nights_in_places).toBe(29);
  expect(option.plan.summary.nights_in_places).toBe(30);
  await app.edit(id, 'draft.discard');
  expect((await app.option(id)).has_draft).toBe(false);
});

test('VER-1: a new trip is a draft of option A and its first save makes version 1', async () => {
  const { trip: id } = await app.act('trip.create', { name: 'New' });
  expect(await app.option(id)).toMatchObject({ label: 'A', has_draft: true, versions: [] });
  await app.edit(id, 'draft.save', { kind: 'iteration' });
  expect((await app.option(id)).versions.map((v: any) => v.number)).toEqual([1]);
});

test('VER-1: a change that changes nothing starts no draft', async () => {
  const id = await europe();
  await app.edit(id, 'stop.update', { stop: 2, nights: 3 });
  expect((await app.option(id)).has_draft).toBe(false);
});

test('VER-2: saving as an iteration makes a second version of the same option', async () => {
  const id = await app.load(europeV1());
  await runScript(id, 'user');
  await app.edit(id, 'draft.save', { kind: 'iteration' });
  const trip = await app.trip(id);
  expect(trip.options).toHaveLength(1);
  expect(trip.options[0].versions.map((v: any) => v.number)).toEqual([1, 2]);
  expect(trip.options[0].plan.summary.travel_minutes).toBe(4265);
});

test('VER-3: saving as an option keeps both', async () => {
  const id = await europe();
  await app.edit(id, 'stop.update', { stop: 2, nights: 4 });
  await app.edit(id, 'draft.save', { kind: 'option' });
  const trip = await app.trip(id);
  expect(trip.options.map((o: any) => [o.label, o.versions.length, o.has_draft])).toEqual([['A', 2, false], ['B', 1, false]]);
});

test('VER-4: the reason and date are kept, and an option can be named', async () => {
  const id = await europe();
  await app.edit(id, 'stop.update', { stop: 2, nights: 4 });
  await app.edit(id, 'draft.save', { kind: 'iteration', reason: 'More time in Krakow' });
  await app.act('option.rename', { trip: id, option: 'A', name: 'Add a week in Hawaii' });
  const option = await app.option(id);
  expect(option.name).toBe('Add a week in Hawaii');
  expect(option.versions.at(-1)).toMatchObject({ reason: 'More time in Krakow', saved_on: new Date().toISOString().slice(0, 10) });
});

test('VER-5: restoring version 1 adds version 3 and keeps the others', async () => {
  const id = await europe();
  await app.edit(id, 'draft.start', { from_version: 1 });
  await app.edit(id, 'draft.save', { kind: 'iteration' });
  const trip = await app.get(`/api/trips/${id}/export`);
  const [one, two, three] = trip.options[0].versions;
  expect(two).toEqual(fixture('europe-2026.json').options[0].versions[1]);
  expect({ ...three, number: 1, saved_on: undefined }).toEqual({ ...one, saved_on: undefined });
  await app.edit(id, 'stop.update', { stop: 2, nights: 4 });
  const state = await app.option(id);
  const refused = await app.post('draft.start', { trip: id, option: 'A', revision: state.revision, from_version: 1 });
  expect(refused.body.error).toContain('already has a draft');
});

test('VER-6: choosing an option marks the others, and can be undone', async () => {
  const id = await europe();
  await app.edit(id, 'stop.update', { stop: 2, nights: 4 });
  await app.edit(id, 'draft.save', { kind: 'option' });
  const states = async () => (await app.trip(id)).options.map((o: any) => o.state);
  await app.act('option.choose', { trip: id, option: 'B' });
  expect(await states()).toEqual(['not chosen', 'chosen']);
  await app.act('option.reopen', { trip: id, option: 'B' });
  expect(await states()).toEqual(['open', 'open']);
});

test('VER-7: version 1 against version 2 shows equal nights and cost, less travel and the changed legs', async () => {
  const id = await europe();
  const { columns, places } = await app.get(`/api/trips/${id}/compare?v=A.1&v=A.2`);
  expect(places.every((p: any) => !p.differs.nights)).toBe(true);
  expect(columns[1].summary.cost).toEqual(columns[0].summary.cost);
  expect(columns[0].summary.travel_minutes - columns[1].summary.travel_minutes).toBe(250);
  expect(columns[1].removed).toEqual([['salzburg', 'florence'], ['florence', 'cinque-terre'], ['cinque-terre', 'athens']]);
  expect(columns[1].added).toEqual([['salzburg', 'cinque-terre'], ['cinque-terre', 'florence'], ['florence', 'athens']]);
});

test('VER-7: a place in only one column is absent in the other, not 0 nights', async () => {
  const id = await europe();
  await app.edit(id, 'stop.add', { place: { name: 'Vienna', lat: 48.21, lon: 16.37 }, nights: 0 });
  const { places } = await app.get(`/api/trips/${id}/compare?v=A.2&v=A.draft`);
  expect(places.find((p: any) => p.name === 'Vienna').cells.map((c: any) => c.nights)).toEqual([null, 0]);
});

test('VER-8: a change or save made against an old state of the draft is refused', async () => {
  const id = await europe();
  const { revision } = await app.option(id);
  const at = { trip: id, option: 'A', revision };
  await app.act('stop.update', { ...at, stop: 2, nights: 4 });
  const change = await app.post('stop.update', { ...at, stop: 2, nights: 9 });
  const save = await app.post('draft.save', { ...at, kind: 'iteration' });
  expect([change.status, save.status]).toEqual([409, 409]);
  expect((await app.option(id)).plan.stops[1].nights).toBe(4);
});

test('ACT-1: every action in the spec is listed with its input shape', async () => {
  const { readFileSync } = await import('node:fs');
  const spec = readFileSync(new URL('../../../specs/0006-actions.md', import.meta.url), 'utf8');
  const table = spec.slice(spec.indexOf('| Item |'), spec.indexOf('`draft.save` must say'));
  const listed = [...table.matchAll(/`([a-z]+\.[a-z_]+)`/g)].map((m) => m[1]).sort();
  const actions = await app.get('/api/actions');
  const served = actions.map((a: any) => a.name).sort();
  // An action may be served while the spec still names it as not built yet (0006): by name, or as one
  // of a named family such as `conditions.`. Once a spec change moves it to the table, this allows nothing.
  const notBuilt = spec.match(/^Actions not built yet[\s\S]*?\n\n/m)?.[0] ?? '';
  const coming = served.filter((n: string) => !listed.includes(n) && (notBuilt.includes(`\`${n}\``) || notBuilt.includes(`\`${n.split('.')[0]}.\``)));
  expect(served).toEqual([...listed, ...coming].sort());
  expect(actions.every((a: any) => a.input.type === 'object')).toBe(true);
});

test('ACT-1: nothing but an action changes data', async () => {
  const id = await europe();
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    for (const path of ['/api/trips', `/api/trips/${id}`, `/api/trips/${id}/export`, '/api/config']) {
      expect((await fetch(app.url + path, { method })).status).toBeGreaterThanOrEqual(400);
    }
  }
  const plain = await fetch(`${app.url}/api/actions/trip.delete`, { method: 'POST', body: JSON.stringify({ input: { trip: id } }) });
  expect(plain.status).toBe(415);
  // Nor putting something back without JSON, which another website could send.
  expect((await fetch(`${app.url}/api/removed/x`, { method: 'POST', body: '{}' })).status).toBe(415);
  expect((await app.trip(id)).name).toBe('Europe 2026');
});

for (const actor of ['user', 'assistant'] as const) {
  test(`ACT-3: the worked script gives version 2 when sent as the ${actor}`, async () => {
    const id = await app.load(europeV1());
    await runScript(id, actor);
    await app.edit(id, 'draft.save', { kind: 'iteration' }, { actor });
    expect((await app.option(id)).versions).toHaveLength(2);
    const expected = fixture('europe-2026.expected.json').A2;
    const { plan } = await app.option(id);
    expect(plan.summary).toMatchObject({ cost: expected.cost, travel_minutes: expected.travel_minutes, shares: expected.shares });
  });
}

test('ACT-3: invalid input is refused with the same message for both, and nothing changes', async () => {
  const id = await europe();
  const before = await app.get(`/api/trips/${id}/export`);
  const { revision } = await app.option(id);
  for (const [action, input] of [['stop.update', { option: 'A', revision, stop: 2, nights: -1 }], ['trip.update', { split_percent: [60, 60] }]] as const) {
    const user = await app.post(action, { trip: id, ...input });
    const assistant = await app.post(action, { trip: id, ...input }, { actor: 'assistant' });
    expect(user.status).toBe(400);
    expect(user.body).toEqual(assistant.body);
  }
  expect(await app.get(`/api/trips/${id}/export`)).toEqual(before);
  expect((await app.option(id)).has_draft).toBe(false);
});

test('ACT-4: an assistant request of three changes undoes as one step after a change by hand', async () => {
  const id = await europe();
  const start = (await app.option(id)).plan;
  for (const stop of [2, 3, 4]) await app.edit(id, 'stop.update', { stop, nights: 1 }, { actor: 'assistant', request_id: 'ask-1' });
  await app.edit(id, 'stop.update', { stop: 5, nights: 2 });
  expect((await app.option(id)).changes.map((c: any) => c.actor)).toEqual(['assistant', 'assistant', 'assistant', 'user']);
  await app.edit(id, 'draft.undo');
  expect((await app.option(id)).plan.stops.map((s: any) => s.nights)).toEqual([0, 1, 1, 1, 6, 2, 5, 4]);
  await app.edit(id, 'draft.undo');
  expect((await app.option(id)).plan.stops).toEqual(start.stops);
});

test('ACT-5: reading a comparison returns the figures the app calculated', async () => {
  const id = await europe();
  const { columns } = await app.get(`/api/trips/${id}/compare?v=A.1&v=A.2`);
  const expected = fixture('europe-2026.expected.json');
  expect(columns.map((c: any) => [c.summary.cost.total, c.summary.travel_minutes, c.added.length])).toEqual([
    [expected.A1.cost.total, expected.A1.travel_minutes, 0],
    [expected.A2.cost.total, expected.A2.travel_minutes, 3],
  ]);
});
