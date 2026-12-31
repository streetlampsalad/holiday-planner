/* eslint-disable @typescript-eslint/no-explicit-any */
// Highlights (specs/0008 LIST-10, 0009 SHOW-21 and SHOW-22, 0014 PIC-9).
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { PhotoSource } from '../../src/server/photos/wikimedia.ts';
import { fixture, picture } from '../fixtures.ts';
import { startApp, type App } from './harness.ts';

let app: App;
beforeEach(async () => { app = await startApp(); });
afterEach(() => app.close());

const steps = fixture('us-canada.highlights.json') as { step: string; actions: any[] }[];
const expected = fixture('us-canada.highlights.expected.json');

const line = (s: any): string[] => {
  if (s.screen === 'stop') return [`stop ${s.place}`];
  if (s.screen === 'highlight') return [s.journey ? `journey ${s.title}: ${s.journey.from} to ${s.journey.to}` : `highlight ${s.title}`];
  return s.screen === 'highlights' ? [`all: ${s.items.map((i: any) => i.title).join(', ')}`] : [];
};
/** Saves the draft, and returns the presentation of what was saved. */
async function presented(id: string) {
  const { version } = (await app.edit(id, 'draft.save', { kind: 'iteration' })) as any;
  return app.get(`/api/versions/${id}.A.${version}/story`);
}
const figures = (plan: any) => [plan.summary.cost.total, plan.summary.nights_away, plan.summary.travel_minutes, plan.summary.stops];
const usCanada = () => app.load(fixture('us-canada.json'));

for (const actor of ['user', 'assistant']) {
  test(`LIST-10, SHOW-21, SHOW-22: the highlight steps give the screens in the expected file, as the ${actor}`, async () => {
    const id = await usCanada();
    const before = figures((await app.option(id)).plan);
    for (const { step, actions } of steps) {
      for (const { action, ...input } of actions) await app.edit(id, action, input, { actor });
      if (step === 'mark') expect(figures((await app.option(id)).plan)).toEqual(before);
      expect((await presented(id)).screens.flatMap(line), step).toEqual(expected[step]);
    }
  });
}

test('SHOW-21: a trip without highlights has no highlight screens', async () => {
  const data = await app.get(`/api/versions/${await usCanada()}.A.1/story`);
  expect(data.screens.map((s: any) => s.screen).filter((s: string) => s.startsWith('highlight'))).toEqual([]);
});

test('SHOW-22: one highlight has no screen of all of them, and more than eight show eight', async () => {
  const id = await usCanada();
  await app.edit(id, 'activity.add', { stop: 1, name: 'Sight 1', highlight: true });
  expect((await presented(id)).screens.filter((s: any) => s.screen === 'highlights')).toEqual([]);
  for (let i = 2; i <= 10; i += 1) await app.edit(id, 'activity.add', { stop: 1, name: `Sight ${i}`, highlight: true });
  const all = (await presented(id)).screens.find((s: any) => s.screen === 'highlights');
  expect(all.items).toHaveLength(8);
  expect(all.more).toBe(2);
});

test('SHOW-4: a stop lists its highlights first', async () => {
  const id = await usCanada();
  await app.edit(id, 'activity.add', { stop: 1, name: 'Venice Beach' });
  await app.edit(id, 'activity.add', { stop: 1, name: 'Universal Studios', highlight: true });
  const stop = (await presented(id)).screens.find((s: any) => s.screen === 'stop');
  expect(stop.activities).toEqual([{ name: 'Universal Studios', days: 1, highlight: true }, { name: 'Venice Beach', days: 1 }]);
});

test('LIST-10: a journey keeps its name while its leg goes the same way, and through export and import', async () => {
  const id = await usCanada();
  const leg = async (trip = id) => (await app.option(trip)).plan.legs[5];
  await app.edit(id, 'leg.update', { leg: 6, highlight: 'Rocky Mountaineer' });
  const { segments } = await leg();
  const way = { segments: segments.map(({ mode, from, to }: any) => ({ mode, from, to })), price_per_person: 900, duration_minutes: 600 };
  const { transport } = await app.act('transport.add', { trip: id, ...way });
  await app.edit(id, 'leg.choose_transport', { leg: 6, transport });
  expect((await leg()).highlight).toBe('Rocky Mountaineer');
  await app.act('transport.update', { trip: id, transport, price_per_person: 950 });
  expect((await leg()).highlight).toBe('Rocky Mountaineer');

  await app.edit(id, 'draft.save', { kind: 'iteration' });
  const again = await app.load(await app.get(`/api/trips/${id}/export`));
  expect((await leg(again)).highlight).toBe('Rocky Mountaineer');

  await app.act('transport.update', { trip: id, transport, segments: way.segments.map((g: any) => ({ ...g, mode: 'bus' })) });
  const bus = await app.act('transport.add', { trip: id, ...way, segments: way.segments.map((g: any) => ({ ...g, mode: 'car' })) });
  await app.edit(id, 'leg.update', { leg: 6, highlight: 'Rocky Mountaineer' });
  await app.edit(id, 'leg.choose_transport', { leg: 6, transport: bus.transport });
  expect((await leg()).highlight).toBeUndefined();

  // A leg with no way chosen yet keeps its name when one is chosen.
  await app.edit(id, 'leg.choose_transport', { leg: 6, transport: null });
  await app.edit(id, 'leg.update', { leg: 6, highlight: 'Rocky Mountaineer' });
  await app.edit(id, 'leg.choose_transport', { leg: 6, transport });
  expect((await leg()).highlight).toBe('Rocky Mountaineer');
});

test('PIC-9: naming a journey finds it a photo, which its screen shows and which can be changed', async () => {
  await app.close();
  const asked: string[] = [];
  const make = (name: string) => ({ mime: 'image/jpeg', data_base64: picture(name), credit: `Photo: ${name}, CC BY 4.0` });
  const source = { find: async ({ name }: { name: string }) => { asked.push(name); return make(name); }, larger: async () => [] } as unknown as PhotoSource;
  app = await startApp(undefined, { photos: source, photoRetry: 20 });
  const id = await usCanada();
  await app.edit(id, 'leg.update', { leg: 7, highlight: 'Rocky Mountaineer' });
  const leg = async () => (await app.option(id)).plan.legs[6];
  await vi.waitFor(async () => expect((await leg()).highlight_photo?.credit).toContain('Rocky Mountaineer'), { timeout: 5000, interval: 10 });
  const data = await presented(id);
  expect(data.screens.find((s: any) => s.screen === 'highlight')).toMatchObject({ title: 'Rocky Mountaineer', photo: { credit: 'Photo: Rocky Mountaineer, CC BY 4.0' } });
  await app.act('activity.set_photo', { trip: id, place: (await leg()).highlight_place, activity: 'Rocky Mountaineer', mime: 'image/jpeg', data_base64: picture('Mine'), credit: 'Mine' });
  expect((await leg()).highlight_photo.credit).toBe('Mine');
});

test('SHOW-21: feedback about a highlight must say which, or it is refused and nothing breaks', async () => {
  const id = await usCanada();
  for (const on of [{ kind: 'highlight' }, { kind: 'highlight', id: 'anaheim' }, { kind: 'highlight', id: 'anaheim:' }]) {
    const { status, body } = await app.post('feedback.add', { trip: id, traveller: 'Traveller A', on, reaction: 'love' });
    expect([status, body.error]).toEqual([400, expect.stringContaining('which highlight')]);
  }
  expect((await app.trip(id)).feedback).toEqual([]);
  const file = await app.get(`/api/trips/${id}/export`);
  file.feedback = [{ id: 'f1', traveller: 'Traveller A', on: { kind: 'highlight' }, reaction: 'love', at: '2026-12-31T00:00:00Z' }];
  expect((await app.post('trip.create', { data: file })).status).toBe(400);
});
