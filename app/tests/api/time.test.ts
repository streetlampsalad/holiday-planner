import { afterAll, beforeAll, expect, test } from 'vitest';
import { fixture } from '../fixtures.ts';
import { startApp, type App } from './harness.ts';

let app: App;
beforeAll(async () => { app = await startApp(); });
afterAll(() => app.close());
const europe = () => app.load(fixture('europe-2026.json'));
const expected = fixture('europe-2026.time.expected.json');
const timeOf = async (id: string) => (await app.option(id)).plan.summary.time;
const train = { segments: [{ mode: 'train', from: 'krakow', to: 'salzburg' }] };

test('TIME-2: home times survive saving, export and import, and a time that is not one is refused', async () => {
  const id = await europe();
  const { revision } = await app.option(id);
  const refused = await app.post('plan.set_times', { trip: id, option: 'A', revision, leave_home_at: '25:00' });
  expect(refused.body.error).toContain('must be a time of day');
  await app.edit(id, 'plan.set_times', { leave_home_at: '11:00', get_home_at: '18:00' });
  await app.edit(id, 'draft.save', { kind: 'iteration' });
  const file = await app.get(`/api/trips/${id}/export`);
  expect(file.options[0].versions[2]).toMatchObject({ leave_home_at: '11:00', get_home_at: '18:00' });
  expect(file.options[0].versions[1]).not.toHaveProperty('leave_home_at');
  const again = await app.load(file);
  expect(await app.get(`/api/trips/${again}/export`)).toEqual(file);
  expect(await timeOf(again)).toMatchObject(expected['A2 with times']);
  // A new draft starts from the saved times, and they can be cleared.
  await app.edit(again, 'plan.set_times', { get_home_at: null });
  expect((await app.option(again)).plan).toMatchObject({ leave_home_at: '11:00', get_home_at: null });
});

test('TIME-4: extra time is part of the door-to-door time, and is kept with it', async () => {
  const id = await europe();
  const add = (input: object) => app.post('transport.add', { trip: id, ...train, ...input });
  expect((await add({ duration_minutes: 60, extra_minutes: 61 })).body.error).toContain('cannot be longer');
  expect((await add({ extra_minutes: 60 })).body.error).toContain('needs a door-to-door time');
  const { transport } = (await add({ duration_minutes: 300, extra_minutes: 45, price_per_person: 60 })).body;
  await app.edit(id, 'leg.choose_transport', { leg: 3, transport });
  await app.edit(id, 'draft.save', { kind: 'iteration' });
  const file = await app.get(`/api/trips/${id}/export`);
  expect(file.options[0].versions[2].legs[2]).toMatchObject({ duration_minutes: 300, extra_minutes: 45 });
  expect(file.options[0].versions[2].legs[1]).not.toHaveProperty('extra_minutes');
  expect(await app.get(`/api/trips/${await app.load(file)}/export`)).toEqual(file);
  file.options[0].versions[2].legs[2].extra_minutes = 301;
  expect((await app.post('trip.create', { data: file })).body.error).toContain('legs[2]: Extra time');
  // A draft leg follows its way, also when the extra time or the whole time is cleared.
  await app.edit(id, 'draft.start');
  await app.act('transport.update', { trip: id, transport, extra_minutes: null });
  expect((await app.option(id)).plan.legs[2]).not.toHaveProperty('extra_minutes');
  await app.act('transport.update', { trip: id, transport, extra_minutes: 30 });
  await app.act('transport.update', { trip: id, transport, duration_minutes: null });
  expect((await app.option(id)).plan.legs[2]).toMatchObject({ duration_minutes: null });
  expect((await app.option(id)).plan.legs[2]).not.toHaveProperty('extra_minutes');
});

test('TIME-7: the times and extra time give the same figures as either actor, and undo brings the earlier ones back', async () => {
  const results = [];
  for (const actor of ['user', 'assistant']) {
    const id = await europe();
    const before = await timeOf(id);
    const { transport } = await app.act('transport.add', { trip: id, ...train, duration_minutes: 300, extra_minutes: 45, source: 'https://example.com/times' }, { actor });
    await app.edit(id, 'leg.choose_transport', { leg: 3, transport }, { actor, replace_typed: true });
    const chosen = await timeOf(id);
    expect(chosen.travel_minutes).toBe(before.travel_minutes - 210);
    await app.edit(id, 'plan.set_times', { leave_home_at: '11:00', get_home_at: '18:00' }, { actor });
    results.push(await timeOf(id));
    const { columns } = await app.get(`/api/trips/${id}/compare?v=A.2&v=A.draft`);
    expect(columns[1].summary.time).toEqual(results.at(-1));
    expect((await app.option(id)).difference.awake_minutes).toBe(210 + 420);
    await app.edit(id, 'draft.undo');
    expect(await timeOf(id)).toEqual(chosen);
  }
  expect(results[1]).toEqual(results[0]);
});

test('TIME-4: extra time the user typed stays unless they asked for it to change', async () => {
  const id = await europe();
  const { transport } = await app.act('transport.add', { trip: id, ...train, duration_minutes: 300, extra_minutes: 45 });
  const change = { trip: id, transport, extra_minutes: 90 };
  expect((await app.post('transport.update', change, { actor: 'assistant' })).body.error).toContain('typed the extra time');
  await app.act('transport.update', change, { actor: 'assistant', replace_typed: true });
  expect((await app.trip(id)).shortlist.find((o: { id: string }) => o.id === transport).extra_minutes).toBe(90);
});
