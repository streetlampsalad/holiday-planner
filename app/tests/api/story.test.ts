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
const story = (id: string, query = '') => app.get(`/api/versions/${id}.A.2/story${query}`);
const screen = (data: any, name: string) => data.screens.find((s: any) => s.screen === name);
const salzburg = (data: any) => data.screens.find((s: any) => s.place === 'Salzburg');
const keys = (value: unknown): string[] =>
  value && typeof value === 'object' ? Object.entries(value).flatMap(([key, child]) => [key, ...keys(child)]) : [];

test('SHOW-2: Europe version 2 gives the screens in the spec', async () => {
  const data = await story(await europe());
  expect(data.screens).toEqual(fixture('europe-2026.story.expected.json'));
});

test('SHOW-2: with costs switched off, the data holds no money amounts', async () => {
  const id = await europe();
  const on = await story(id, `?with=${id}.A.1`);
  const off = await story(id, `?with=${id}.A.1&costs=off`);
  expect(screen(on, 'numbers').total).toBe('34533.31');
  expect(screen(on, 'comparison').columns.map((c: any) => c.total !== undefined)).toEqual([true, true]);
  for (const key of ['total', 'shares', 'cost', 'price_per_person', 'nightly_rate', 'amount', 'missing_prices']) expect(keys(off)).not.toContain(key);
  const amounts = [screen(on, 'numbers').total, ...screen(on, 'numbers').shares, ...screen(on, 'comparison').columns.map((c: any) => c.total)];
  for (const amount of amounts) expect(JSON.stringify(off)).not.toContain(amount);
  expect(screen(off, 'numbers')).toMatchObject({ nights_away: 31, travel_minutes: 4265 });
});

test('SHOW-2: the comparison is there only when other versions are chosen, three at most', async () => {
  const id = await europe();
  expect(screen(await story(id), 'comparison')).toBeUndefined();
  const data = await story(id, `?with=${id}.A.1`);
  expect(data.screens.map((s: any) => s.screen).slice(-3)).toEqual(['comparison', 'numbers', 'wrap_up']);
  expect(screen(data, 'comparison').columns.map((c: any) => c.title)).toEqual(['Option A, version 2', 'Option A, version 1']);
  const four = await story(id, `?${`with=${id}.A.1&`.repeat(4)}`);
  expect(four.error).toContain('three');
  expect((await story(id, `?with=other.A.1`)).error).toContain('same trip');
});

test('SHOW-1: with an unsaved draft, the saved version is shown and the draft is refused', async () => {
  const id = await europe();
  await app.edit(id, 'stop.update', { stop: 3, nights: 1 });
  const data = await story(id);
  expect(data.has_draft).toBe(true);
  expect(salzburg(data).nights).toBe(6);
  expect(screen(data, 'numbers').total).toBe('34533.31');
  const draft = await fetch(`${app.url}/api/versions/${id}.A.draft/story`);
  expect([draft.status, ((await draft.json()) as any).error]).toEqual([409, 'A draft is not presented. Save it first.']);
});

test('SHOW-4: the Salzburg screen shows its nights, dates and how to get there', async () => {
  const data = await story(await europe());
  expect(salzburg(data)).toMatchObject({
    nights: 6, arrive: '2026-05-18', depart: '2026-05-24', travel_minutes: 510,
    segments: [{ mode: 'train', from: 'Krakow', to: 'Salzburg' }],
  });
  expect(data.stops[salzburg(data).number - 1].lat).toBeCloseTo(47.8, 0);
});

test('SHOW-4: activities and free days are listed, and a stop note appears nowhere', async () => {
  const id = await europe();
  const stop = (await app.option(id)).plan.stops.find((s: any) => s.name === 'Salzburg').position;
  await app.edit(id, 'stop.note_add', { stop, text: 'Surprise dinner booking' });
  await app.edit(id, 'activity.add', { stop, name: 'Sound of Music tour', days: 1 });
  await app.edit(id, 'draft.save', { kind: 'iteration' });
  const data = await app.get(`/api/versions/${id}.A.3/story?with=${id}.A.2`);
  expect(salzburg(data)).toMatchObject({ activities: [{ name: 'Sound of Music tour', days: 1 }], free_days: 5 });
  expect(JSON.stringify(data)).not.toContain('Surprise');
});
