/* eslint-disable @typescript-eslint/no-explicit-any */
// When to go (specs/0011). Every outside source is stood in for by a saved or made-up answer.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import type { Net } from '../../src/server/sources.ts';
import { europeWhen, fixture } from '../fixtures.ts';
import { startApp, type App } from './harness.ts';

/** What the next lookups are answered with, and what they asked for. */
let answer: Net;
let asked: string[];
let app: App;
beforeAll(async () => { app = await startApp(undefined, { net: (url) => { asked.push(url); return answer(url); } }); });
afterAll(() => app.close());
beforeEach(() => {
  asked = [];
  answer = () => Promise.reject(new Error('No network in this test'));
});

const europe = () => app.load(europeWhen());
const ok = (body: unknown) => Promise.resolve({ status: 200, body });
const periods = async (id: string, dates: string[], v = 'A.2') => (await app.get(`/api/trips/${id}/when?v=${v}&${dates.map((d) => `d=${d}`).join('&')}`)).periods;
const exported = (id: string) => app.get(`/api/trips/${id}/export`);
const assistant = { actor: 'assistant' };
const expected = fixture('europe-2026.when.expected.json');

/** A period in the shape of the expected file. */
const plain = (p: any) => {
  const point = (x: any) => (x.entry ? { place: x.place, entry: x.entry.name } : { place: x.place, factor: x.factor, nights: x.nights });
  return {
    home_arrive: p.home_arrive, flight_price_per_person: p.flight_price_per_person, wet_days: p.wet_days,
    stops: p.stops.map((s: any) => ({ place: s.place, arrive: s.arrive, depart: s.depart, weather: s.weather, crowds: s.crowds, cost: s.cost })),
    for: p.for.map(point), against: p.against.map(point), also_on: p.also_on.map(point),
    unknown_nights: p.unknown_nights, not_checked: p.not_checked.map((n: any) => n.place),
  };
};

test('WHEN-1: a date on which everything is at its worst is accepted, saved and shown like any other', async () => {
  const id = await europe();
  for (const place of ['krakow', 'salzburg', 'cinque-terre', 'florence', 'athens', 'rhodes', 'amsterdam']) {
    await app.act('conditions.set_month', { trip: id, place, month: 1, weather_level: 'poor', crowds: 'busy', cost: 'high' });
  }
  await app.edit(id, 'plan.set_start_date', { start_date: '2027-01-04' });
  await app.edit(id, 'draft.save', { kind: 'iteration' });
  const [worst] = await periods(id, ['2027-01-04'], 'A.3');
  expect(worst.stops.filter((s: any) => s.depart !== s.arrive).every((s: any) => s.weather.poor && s.crowds.busy && s.cost.high)).toBe(true);
});

test('WHEN-1: the year shows all twelve months in calendar order and marks none as the one to choose', async () => {
  const id = await europe();
  const year = await app.get(`/api/trips/${id}/when/year?v=A.2&year=2027`);
  expect(year.months.map((m: any) => m.departure)).toEqual(Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, '0')}-15`));
  expect(JSON.stringify(year)).not.toMatch(/best|recommend|rank|score/i);
});

test('WHEN-2: the levels follow the numbers, and one set by hand wins', async () => {
  const id = await europe();
  const [may] = await periods(id, ['2027-05-14']);
  expect(may.stops.map((s: any) => [s.place, s.weather])).toEqual(expected['2027-05-14'].stops.map((s: any) => [s.place, s.weather]));
  // Rhodes in June is fair by its numbers; by hand it is ideal in the fixture, and poor once said so.
  await app.act('conditions.set_month', { trip: id, place: 'rhodes', month: 6, weather_level: 'poor' });
  const [after] = await periods(id, ['2027-05-14']);
  expect(after.stops.find((s: any) => s.place === 'rhodes').weather).toEqual({ poor: 5 });
});

test('WHEN-2: conditions survive export and import, and saving a version does not copy them', async () => {
  const id = await europe();
  const before = await exported(id);
  expect(before.conditions).toEqual(europeWhen().conditions);
  await app.edit(id, 'stop.update', { stop: 2, nights: 4 });
  await app.edit(id, 'draft.save', { kind: 'iteration' });
  const file = await exported(id);
  expect(file.conditions).toEqual(before.conditions);
  expect(JSON.stringify(file.options)).not.toContain('avg_high_c');
  expect((await exported(await app.load(file))).conditions).toEqual(before.conditions);
});

const sample = fixture('open-meteo-sample.json');

test('WHEN-3: the sample answer gives its monthly figures, and only coordinates are sent', async () => {
  const id = await europe();
  answer = () => ok(sample);
  await app.act('conditions.get_weather', { trip: id, places: ['rhodes'] });
  const june = (await app.trip(id)).conditions.find((c: any) => c.id === 'rhodes:6');
  // The fixture's June was typed, so it stays as it was.
  expect(june).toMatchObject({ avg_high_c: 30, wet_days: 0 });
  await app.act('conditions.clear_month', { trip: id, place: 'rhodes', month: 6 });
  await app.act('conditions.get_weather', { trip: id, places: ['rhodes'] });
  const fetched = (await app.trip(id)).conditions.find((c: any) => c.id === 'rhodes:6');
  expect(fetched).toMatchObject(fixture('open-meteo-sample.expected.json')['6']);
  expect(fetched.provenance.avg_high_c).toMatchObject({ basis: 'sourced', source: 'https://open-meteo.com/' });
  const url = new URL(asked[0]);
  expect(url.host).toBe('archive-api.open-meteo.com');
  expect([...url.searchParams.keys()].sort()).toEqual(['daily', 'end_date', 'latitude', 'longitude', 'start_date', 'timezone']);
  expect(Number(url.searchParams.get('end_date')!.slice(0, 4)) - Number(url.searchParams.get('start_date')!.slice(0, 4))).toBe(9);
  // Once fetched it is kept, and not asked for again.
  asked = [];
  await app.act('conditions.get_weather', { trip: id, places: ['rhodes'] });
  expect(asked).toEqual([]);
});

test('WHEN-3: a refusal or no network is reported, stops there and changes nothing', async () => {
  const id = await europe();
  const before = await exported(id);
  answer = () => Promise.resolve({ status: 429, body: null });
  const refused = await app.act('conditions.get_weather', { trip: id, places: ['krakow', 'athens'] });
  expect(refused.summary).toContain('limit');
  expect(refused.not_done).toEqual(['Krakow', 'Athens']);
  expect(asked).toHaveLength(1);
  answer = () => Promise.reject(new Error('offline'));
  expect((await app.act('conditions.get_weather', { trip: id, places: ['krakow'] })).summary).toContain('Could not reach Open-Meteo');
  expect(await exported(id)).toEqual(before);
});

test('WHEN-4: the sample answer gives its crowd levels, with the region and the year', async () => {
  const id = await europe();
  await app.act('place.update', { trip: id, place: 'rhodes', statistical_region: 'EL42' });
  await app.act('conditions.clear_month', { trip: id, place: 'rhodes', month: 6 });
  await app.act('conditions.clear_month', { trip: id, place: 'rhodes', month: 10 });
  answer = () => ok(fixture('eurostat-sample.json'));
  await app.act('conditions.get_crowds', { trip: id, places: ['rhodes'] });
  const months = (await app.trip(id)).conditions.filter((c: any) => c.place === 'rhodes').sort((a: any, b: any) => a.month - b.month);
  expect(months.map((c: any) => c.crowds)).toEqual(fixture('eurostat-sample.expected.json'));
  expect(months[0].crowds_from).toEqual({ region: 'Notio Aigaio', year: 2025 });
});

test('WHEN-4: two places in one region are both filled in, and the region is asked for once', async () => {
  const id = await europe();
  for (const place of ['rhodes', 'athens']) await app.act('place.update', { trip: id, place, statistical_region: 'EL42' });
  for (const place of ['rhodes', 'athens']) await app.act('conditions.clear_month', { trip: id, place, month: 6 });
  answer = () => ok(fixture('eurostat-sample.json'));
  asked = [];
  await app.act('conditions.get_crowds', { trip: id, places: ['rhodes', 'athens'] });
  expect(asked).toHaveLength(1);
  const { conditions } = await app.trip(id);
  for (const place of ['rhodes', 'athens']) expect(conditions.find((c: any) => c.id === `${place}:6`).crowds, place).toBe(fixture('eurostat-sample.expected.json')[5]);
});

test('WHEN-5: an entry starting the day a stop is left counts for it, and entries survive export and import', async () => {
  const id = await europe();
  await app.act('conditions.add_date', { trip: id, place: 'krakow', kind: 'busy', name: 'Leaving day fair', from: '2027-05-18' });
  const [may] = await periods(id, ['2027-05-14']);
  expect(may.stops.find((s: any) => s.place === 'krakow').entries.map((e: any) => e.name)).toContain('Leaving day fair');
  const file = await exported(id);
  expect((await exported(await app.load(file))).dates).toEqual(file.dates);
});

/** Europe with nothing looked up: Melbourne in Victoria, and Salzburg in its region. */
async function unchecked() {
  const id = await app.load(fixture('europe-2026.json'));
  await app.act('place.update', { trip: id, place: 'melbourne', country: 'AU', school_region: 'AU-VIC' });
  await app.act('place.update', { trip: id, place: 'salzburg', country: 'AT', school_region: 'AT-SB' });
  return id;
}

test('WHEN-6: with no network, public holidays are added for a country and school holidays for Victoria', async () => {
  const id = await unchecked();
  await app.act('conditions.get_holidays', { trip: id, places: ['melbourne', 'krakow'], years: [2027] });
  const dates = (await app.trip(id)).dates;
  expect(dates.some((d: any) => d.place === 'melbourne' && d.kind === 'public_holiday' && d.from === '2027-03-26')).toBe(true);
  expect(dates.some((d: any) => d.place === 'krakow' && d.kind === 'public_holiday')).toBe(true);
  expect(dates).toContainEqual(expect.objectContaining({ place: 'melbourne', kind: 'school_holiday', from: '2027-06-26', to: '2027-07-11' }));
  // Melbourne asked nobody. Krakow's school holidays need OpenHolidays, which was not there.
  expect(asked.every((url) => url.startsWith('https://openholidaysapi.org/') && url.includes('countryIsoCode=PL'))).toBe(true);
});

test('WHEN-6: a made-up OpenHolidays answer gives school holidays, and asking twice adds nothing twice', async () => {
  const id = await unchecked();
  answer = () => ok([
    { startDate: '2027-07-10', endDate: '2027-09-12', name: [{ language: 'EN', text: 'Made-up summer holidays' }], nationwide: false, subdivisions: [{ code: 'AT-SB' }] },
    { startDate: '2027-07-03', endDate: '2027-09-05', name: [{ language: 'EN', text: 'Elsewhere' }], nationwide: false, subdivisions: [{ code: 'AT-WI' }] },
  ]);
  await app.act('conditions.get_holidays', { trip: id, places: ['salzburg'], years: [2027] });
  const once = (await app.trip(id)).dates.filter((d: any) => d.kind === 'school_holiday');
  expect(once.map((d: any) => [d.name, d.from, d.to])).toEqual([['Made-up summer holidays', '2027-07-10', '2027-09-12']]);
  const count = (await app.trip(id)).dates.length;
  await app.act('conditions.get_holidays', { trip: id, places: ['salzburg'], years: [2027] });
  expect((await app.trip(id)).dates).toHaveLength(count);
});

test('WHEN-6: a place never looked up is listed as not checked, and one with no school source says so', async () => {
  const id = await unchecked();
  await app.act('conditions.get_holidays', { trip: id, places: ['athens'], years: [2027] });
  const [may] = await periods(id, ['2027-05-14']);
  expect(may.not_checked.map((n: any) => n.place)).toContain('florence');
  expect(may.not_checked.map((n: any) => n.place)).not.toContain('athens');
  expect(may.no_school_source).toEqual(['Athens']);
});

const park = { park: '00000000-0000-4000-8000-000000000001', name: 'Made-up Park' };
const at = (date: string, type: string, from: string, to: string, description?: string) => ({ date, type, openingTime: `${date}T${from}:00+02:00`, closingTime: `${date}T${to}:00+02:00`, ...(description ? { description } : {}) });

test('WHEN-7: a made-up schedule gives each day its hours, a closed day, an early close and what is not published', async () => {
  const id = await europe();
  answer = (url) => ok({ schedule: url.endsWith('/2027/05') ? [
    at('2027-05-27', 'OPERATING', '08:00', '22:00'),
    at('2027-05-28', 'OPERATING', '08:00', '20:00'), at('2027-05-28', 'TICKETED_EVENT', '21:00', '23:00', 'Made-up night'),
    at('2027-05-30', 'OPERATING', '09:00', '18:00'),
  ] : [] });
  await app.act('conditions.get_park_hours', { trip: id, place: 'florence', ...park, from: '2027-05-27', to: '2027-06-01' });
  const [may] = await periods(id, ['2027-05-14']);
  const days = may.stops.find((s: any) => s.place === 'florence').days;
  expect(days.map((d: any) => d.parks[0].hours)).toEqual([
    '08:00 to 22:00', '08:00 to 20:00; Made-up night from 21:00', 'closed', '09:00 to 18:00', 'not published yet', 'not published yet', 'not published yet',
  ]);
  expect(days[2].entries.map((e: any) => [e.kind, e.name])).toEqual([['closed', 'Made-up Park is closed']]);
});

test('WHEN-8: Europe version 2 leaving in May and in September gives the expected stops and lists', async () => {
  const id = await europe();
  const [may, september] = await periods(id, ['2027-05-14', '2027-09-10']);
  expect(plain(may)).toEqual(expected['2027-05-14']);
  expect(plain(september)).toEqual(expected['2027-09-10']);
});

test('WHEN-9: two to four dates can be compared, and no more', async () => {
  const id = await europe();
  expect((await periods(id, ['2027-05-14', '2027-09-10'])).map((p: any) => p.departure)).toEqual(['2027-05-14', '2027-09-10']);
  expect((await app.get(`/api/trips/${id}/when?v=A.2&d=2027-01-01&d=2027-02-01&d=2027-03-01&d=2027-04-01&d=2027-05-01`)).error).toContain('two to four');
});

test('WHEN-10: the May column matches the period leaving on the 15th, and moving a stop changes its row with nothing fetched', async () => {
  const id = await europe();
  const [may] = await periods(id, ['2027-05-15'], 'A.2');
  const year = () => app.get(`/api/trips/${id}/when/year?v=A.draft&year=2027`);
  await app.edit(id, 'draft.start', {});
  const before = await year();
  expect(before.rows.map((r: any) => [r.place, r.cells[4].arrive, r.cells[4].weather, r.cells[4].crowds, r.cells[4].cost]))
    .toEqual(may.stops.map((s: any) => [s.place, s.arrive, s.weather, s.crowds, s.cost]));
  expect(before.months[4].flight_price_per_person).toBe(5500);
  await app.edit(id, 'stop.move', { from: 2, to: 3 });
  const after = await year();
  expect(after.rows[2].place).toBe('krakow');
  expect(after.rows[2].cells[4].arrive).not.toBe(before.rows[1].cells[4].arrive);
  expect(asked).toEqual([]);
});

test('WHEN-11: a wanted event lists the dates that get you there, and missing it blocks nothing', async () => {
  const id = await europe();
  const [event] = await app.get(`/api/trips/${id}/when/events?v=A.2`);
  expect(event.entry.name).toBe('Made-up river race');
  expect(event.departures.map((d: any) => d.date)).toEqual(expected.wanted_departures['Made-up river race']);
  await app.edit(id, 'plan.set_start_date', { start_date: '2027-09-10' });
  const [late] = await periods(id, ['2027-09-10'], 'A.draft');
  expect(late.against.map((p: any) => p.entry?.name)).toContain('Made-up river race');
});

test('WHEN-12: a busy day shows on that day alone, and an activity can still be put there', async () => {
  const id = await europe();
  const [may] = await periods(id, ['2027-05-14']);
  const days = may.stops.find((s: any) => s.place === 'cinque-terre').days;
  expect(days.filter((d: any) => d.entries.some((e: any) => e.kind === 'busy')).map((d: any) => [d.date, d.weekday])).toEqual([['2027-05-25', 'Tue']]);
  await app.edit(id, 'activity.add', { stop: 4, name: 'Coast walk', days: 1, day: 2 });
  expect((await app.option(id)).plan.stops[3].activities[0]).toMatchObject({ name: 'Coast walk', day: 2 });
});

test('WHEN-13: flight prices change no total, and a month without one is not known', async () => {
  const id = await app.load(fixture('europe-2026.json'));
  const totals = async () => (await app.option(id)).versions.map((v: any) => v.summary.cost.total);
  const before = await totals();
  await app.act('conditions.set_fare', { trip: id, month: 5, price_per_person: 9000 });
  await app.act('conditions.set_fare', { trip: id, month: 9, price_per_person: 100 });
  expect(await totals()).toEqual(before);
  expect((await periods(id, ['2027-05-14', '2027-07-14'])).map((p: any) => p.flight_price_per_person)).toEqual([9000, null]);
});

test('WHEN-14: two options can leave on different dates at the same total, and one without a date uses the trip\'s', async () => {
  const id = await europe();
  await app.edit(id, 'stop.update', { stop: 2, nights: 4 });
  await app.edit(id, 'stop.update', { stop: 2, nights: 3 });
  await app.edit(id, 'plan.set_start_date', { start_date: '2027-09-10' });
  await app.edit(id, 'draft.save', { kind: 'option' });
  const trip = await app.trip(id);
  const [a, b] = trip.options;
  expect([a.plan.summary.stops[0].arrive, b.plan.summary.stops[0].arrive]).toEqual(['2026-05-15', '2027-09-11']);
  expect(b.plan.summary.cost.total).toBe(a.plan.summary.cost.total);
  const compared = await app.get(`/api/trips/${id}/compare?v=A.2&v=B.1`);
  expect(compared.when.map((p: any) => p.departure)).toEqual(['2026-05-14', '2027-09-10']);
});

test('WHEN-14: the date of an option is kept by export and import', async () => {
  const id = await europe();
  await app.edit(id, 'plan.set_start_date', { start_date: '2027-09-10' });
  await app.edit(id, 'draft.save', { kind: 'iteration' });
  const file = await exported(id);
  expect(file.options[0].versions.at(-1).start_date).toBe('2027-09-10');
  expect((await exported(await app.load(file))).options).toEqual(file.options);
});

test('WHEN-15: an assistant\'s level with no link is an estimate until the user confirms it', async () => {
  const id = await europe();
  await app.act('conditions.set_month', { trip: id, place: 'krakow', month: 1, crowds: 'quiet' }, assistant);
  const crowds = async () => (await app.trip(id)).conditions.find((c: any) => c.id === 'krakow:1');
  expect((await crowds()).provenance.crowds).toEqual({ basis: 'estimate' });
  await app.act('conditions.set_month', { trip: id, place: 'krakow', month: 1, crowds: 'quiet' });
  expect((await crowds()).provenance).toBeUndefined();
});

test('WHEN-15: an assistant cannot change or clear a typed level unless the user asked', async () => {
  const id = await europe();
  const input = { trip: id, place: 'krakow', month: 5, crowds: 'busy' };
  expect((await app.post('conditions.set_month', input, assistant)).body.error).toContain('stays');
  expect((await app.post('conditions.clear_month', { trip: id, place: 'krakow', month: 5 }, assistant)).status).toBe(400);
  expect((await app.post('conditions.remove_fare', { trip: id, month: 5 }, assistant)).status).toBe(400);
  await app.act('conditions.set_month', input, { ...assistant, replace_typed: true });
  expect((await app.trip(id)).conditions.find((c: any) => c.id === 'krakow:5')).toMatchObject({ crowds: 'busy', provenance: { crowds: { basis: 'estimate' } } });
});

test('WHEN-15: what a lookup by the assistant replaces can be put back', async () => {
  const id = await europe();
  await app.act('conditions.clear_month', { trip: id, place: 'rhodes', month: 6 });
  await app.act('conditions.set_month', { trip: id, place: 'rhodes', month: 6, avg_high_c: 12 }, assistant);
  answer = () => ok(sample);
  await app.act('conditions.get_weather', { trip: id, places: ['rhodes'] }, assistant);
  const [kept] = ((await app.get('/api/removed')) as any[]).filter((e) => e.trip === id);
  expect(kept.action).toBe('conditions.get_weather');
  await fetch(`${app.url}/api/removed/${kept.id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  expect((await app.trip(id)).conditions.find((c: any) => c.id === 'rhodes:6').avg_high_c).toBe(12);
});

test('WHEN-16: a figure read from a site keeps its link through export and import', async () => {
  const id = await europe();
  await app.act('conditions.add_date', { trip: id, place: 'athens', kind: 'busy', name: 'Made-up week', from: '2027-06-02', source: 'https://example.com/calendar' }, assistant);
  const file = await exported(await app.load(await exported(id)));
  expect(file.dates.at(-1).provenance).toEqual({ basis: 'sourced', source: 'https://example.com/calendar' });
});

test('WHEN-16: the only outside addresses in the code for this are those of the four services', () => {
  const files = ['server/sources.ts', 'server/actions/lookups.ts', 'server/actions/conditions.ts', 'server/when-views.ts', 'core/when.ts'];
  const hosts = files.flatMap((f) => [...readFileSync(new URL(`../../src/${f}`, import.meta.url), 'utf8').matchAll(/https?:\/\/([a-z0-9.-]+)/g)].map((m) => m[1]));
  expect([...new Set(hosts)].sort()).toEqual(['api.themeparks.wiki', 'archive-api.open-meteo.com', 'ec.europa.eu', 'open-meteo.com', 'openholidaysapi.org', 'www.openholidaysapi.org', 'www.themeparks.wiki']);
});

test('WHEN-17: a level from the assistant or a lookup shows as rough and a typed one does not', async () => {
  const id = await europe();
  await app.act('conditions.set_month', { trip: id, place: 'krakow', month: 5, cost: 'high' }, { ...assistant, replace_typed: true });
  const [may] = await periods(id, ['2027-05-14']);
  expect(may.stops.find((s: any) => s.place === 'krakow').rough).toEqual({ weather: false, crowds: false, cost: true });
});

test('WHEN-17: a period names each place and month with no crowd or cost level', async () => {
  const id = await europe();
  const [september] = await periods(id, ['2027-09-10']);
  expect(september.missing_levels).toEqual([{ place: 'amsterdam', name: 'Amsterdam', month: 10, crowds: false, cost: true }]);
});
