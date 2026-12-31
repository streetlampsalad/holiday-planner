/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, expect, test } from 'vitest';
import { fixture } from '../fixtures.ts';
import { startApp, type App } from './harness.ts';

let app: App;
beforeAll(async () => {
  app = await startApp();
});
afterAll(() => app.close());

const europe = () => app.load(fixture('europe-2026.json'));
const salzburgOf = async (id: string) => (await app.trip(id)).places.find((p: any) => p.name === 'Salzburg').id as string;

test('SHOW-8: feedback changes no version, draft, total or date', async () => {
  const id = await europe();
  const before = await app.trip(id);
  const salzburg = await salzburgOf(id);
  await app.act('feedback.add', { trip: id, traveller: 'Traveller B', on: { kind: 'place', id: salzburg }, reaction: 'unsure', note: 'Long', version: `${id}.A.2` });
  const after = await app.trip(id);
  expect(after.options).toEqual(before.options);
  expect(after.feedback).toMatchObject([{ traveller: 'Traveller B', reaction: 'unsure', note: 'Long', version: `${id}.A.2`, at: expect.any(String) }]);
});

test('SHOW-9: feedback stays on the place through a new iteration, export and import', async () => {
  const id = await europe();
  const salzburg = await salzburgOf(id);
  await app.act('feedback.add', { trip: id, traveller: 'Traveller B', on: { kind: 'place', id: salzburg }, reaction: 'love' });
  const stop = (await app.option(id)).plan.stops.find((s: any) => s.name === 'Salzburg').position;
  await app.edit(id, 'stop.update', { stop, nights: 5 });
  await app.edit(id, 'draft.save', { kind: 'iteration', reason: 'One night less' });
  const file = await app.get(`/api/trips/${id}/export`);
  expect(file.feedback).toMatchObject([{ on: { kind: 'place', id: salzburg }, reaction: 'love' }]);
  const again = await app.load(file);
  expect((await app.trip(again)).feedback).toEqual((await app.trip(id)).feedback);
});
