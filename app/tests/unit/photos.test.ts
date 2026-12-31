// Which picture is found for a name (specs/0014, PIC-3), with answers recorded from Wikimedia.
import { expect, test } from 'vitest';
import { choose, choosePicture } from '../../src/server/photos/match.ts';
import { suggestions } from '../../src/core/photo-words.ts';
import { SearchBusy, wikimedia } from '../../src/server/photos/wikimedia.ts';
import { fixture } from '../fixtures.ts';

interface Match { place: string; at: [number, number]; activity?: string; picture: string | null }
interface Answer { title?: string; image?: string; at?: [number, number]; file?: string; type?: string; size?: [number, number] }
const { matches, answers } = fixture<{ matches: Match[]; answers: Record<string, Answer[]> }>('photo-matches.json');

const page = (p: Answer, i: number) => p.title
  ? { title: p.title, index: i + 1, pageimage: p.image, coordinates: p.at && [{ lat: p.at[0], lon: p.at[1] }] }
  : { title: `File:${p.file}`, index: i + 1, imageinfo: [{ url: 'https://upload.wikimedia.org/a.jpg', descriptionurl: `https://commons.wikimedia.org/wiki/File:${p.file}`, mime: p.type, width: p.size![0], height: p.size![1] }] };

const source = wikimedia({
  contact: 'test', // No waiting between requests.
  fetch: async (url) => {
    const { hostname, searchParams: q } = new URL(url);
    if (hostname === 'upload.wikimedia.org') return new Response('picture', { headers: { 'content-type': 'image/jpeg' } });
    // These were recorded from the search, so nothing is found by title.
    if (hostname.startsWith('en') && !q.has('gsrsearch')) return Response.json({ query: { pages: [] } });
    const key = `${hostname.startsWith('en') ? 'wikipedia' : 'commons'}: ${q.get('gsrsearch')?.replace(' filetype:bitmap', '') ?? q.get('titles')}`;
    if (!answers[key]) throw new Error(`No recorded answer for "${key}"`);
    return Response.json({ query: { pages: answers[key].map(page) } });
  },
});

test.each(matches.map((m) => ({ ...m, name: m.activity ?? m.place })))('PIC-3: $name at $place finds $picture', async ({ name, activity, place, at, picture }) => {
  const photo = await source.find({ name, activity: activity !== undefined, place: { name: place, lat: at[0], lon: at[1] } });
  expect(photo?.link?.split('File:')[1] ?? null).toBe(picture);
});

const named = fixture<{ matches: Match[]; titles: Record<string, Answer>; answers: Record<string, Answer[]> }>('photo-names.json');
/** Answers as recorded. Whatever has no article of its name is said to be missing. */
const recorded = (searching = true) => {
  const asked: string[] = [];
  const answer = (q: URLSearchParams, host: string) => {
    const titles = q.get('titles')?.split('|') ?? [];
    if (host === 'en.wikipedia.org' && !q.has('generator')) {
      const to = (title: string) => named.titles[title];
      const pages = [...new Map(titles.filter(to).map((title) => [to(title).title, page(to(title), 0)])).values()];
      return { redirects: titles.filter((title) => to(title) && to(title).title !== title).map((title) => ({ from: title, to: to(title).title })), pages: [...pages, ...titles.filter((title) => !to(title)).map((title) => ({ title, missing: true }))] };
    }
    if (q.get('generator') === 'images') return { pages: [page({ file: `${titles[0]} seen.jpg`, type: 'image/jpeg', size: [1600, 1000] }, 0)] };
    if (!q.has('generator')) return { pages: titles.flatMap((title) => named.answers[`file: ${title.slice(5).replace(/_/g, ' ')}`] ?? []).map(page) };
    const key = `${host.startsWith('en') ? 'wikipedia' : 'commons'}: ${q.get('gsrsearch')!.replace(' filetype:bitmap', '')}`;
    if (!named.answers[key]) throw new Error(`No recorded answer for "${key}"`);
    return { pages: named.answers[key].map(page) };
  };
  const from = wikimedia({ contact: 'test', patience: [1, 1], fetch: async (url) => {
    const { hostname, searchParams: q } = new URL(url);
    if (!url.includes('/w/api.php')) return new Response('picture', { headers: { 'content-type': 'image/jpeg' } });
    asked.push(q.get('gsrsearch') ?? q.get('titles')!);
    if (q.has('gsrsearch') && !searching) return Response.json({ error: { code: 'cirrussearch-too-busy-error', info: 'Search is currently too busy. Please try again later.' } });
    return Response.json({ query: answer(q, hostname) });
  } });
  return { from, asked };
};
const subject = ({ activity, place, at }: Match) => ({ name: activity ?? place, activity: activity !== undefined, place: { name: place, lat: at[0], lon: at[1] } });
const fileOf = (photo: { link?: string } | null) => photo?.link?.split('File:')[1] ?? null;

test.each(named.matches.map((m) => ({ ...m, name: m.activity ?? m.place, match: m })))('PIC-10: $name at $place finds $picture', async ({ match, picture }) => {
  expect(fileOf(await recorded().from.find(subject(match)))).toBe(picture);
});

test('PIC-11: with a search that is always too busy, what has an article of its name is found, in fewer requests than photos', async () => {
  const { from, asked } = recorded(false);
  const subjects = named.matches.map(subject);
  await from.prepare!(subjects);
  const together = asked.length;
  const found = [];
  for (const s of subjects) {
    const photo = await from.find(s).catch((error) => { if (!(error instanceof SearchBusy)) throw error; return null; });
    if (photo) found.push(s.name);
  }
  expect(found).toEqual(expect.arrayContaining(['Waikiki, Honolulu', 'Rams NFL game at SoFi Stadium', 'Disneyland Park', 'CN Tower, downtown and waterfront', 'Stanley Park and the Seawall', 'Moraine Lake', 'Na Pali Coast boat tour or Waimea Canyon tour']));
  expect(together).toBeLessThanOrEqual(5);
  expect(together).toBeLessThan(found.length);
});

test('PIC-11: searching by hand offers an article\'s own pictures when the search is too busy, and otherwise says so in the app\'s words', async () => {
  const { from } = recorded(false);
  expect((await from.search('Moraine Lake')).map((c) => c.title)).toEqual(['Moraine Lake seen']);
  expect(await from.named('Moraine Lake', 'activity')).toMatchObject({ link: expect.stringContaining('Moraine Lake 17092005') });
  await expect(from.search('Nowhere at all')).rejects.toThrow('Wikimedia’s search is busy');
});

test('PIC-11: a search that is too busy once is asked again', async () => {
  let times = 0;
  const from = wikimedia({ patience: [1, 1], fetch: async (url) => {
    const q = new URL(url).searchParams;
    if (!url.includes('/w/api.php')) return new Response('picture', { headers: { 'content-type': 'image/jpeg' } });
    if (!q.has('gsrsearch')) return Response.json({ query: { pages: [] } });
    times += 1;
    return Response.json(times === 1 ? { error: { code: 'cirrussearch-too-busy-error', info: 'Search is currently too busy.' } } : { query: { pages: [page({ file: 'Castle.jpg', type: 'image/jpeg', size: [1600, 1000] }, 0)] } });
  } });
  expect((await from.search('Castle')).map((c) => c.title)).toEqual(['Castle']);
});

test('PIC-12: the words offered are the things a name holds, with the place beside a single word', () => {
  expect(suggestions('CN Tower, downtown and waterfront', 'Toronto')).toEqual(['CN Tower', 'waterfront Toronto']);
  expect(suggestions('Rams NFL game at SoFi Stadium', 'Venice Beach, Los Angeles')).toEqual(['Rams NFL', 'SoFi Stadium']);
  expect(suggestions('Poutine quest', 'Montréal')).toEqual(['Poutine Montréal']);
  expect(suggestions('Lakers home game (if the dates fit)', 'Venice Beach, Los Angeles')[0]).toBe('Lakers home');
  expect(suggestions('Old Montréal', 'Montréal')).toEqual(['Old Montréal']);
  expect(suggestions('Rest day', 'Vancouver')).toEqual(['Vancouver']);
  expect(suggestions('Waikiki, Honolulu')).toEqual(['Waikiki, Honolulu', 'Waikiki']);
});

test('PIC-13: the words offered leave out the part of the city the stop is in', () => {
  const stop = 'Venice Beach, Los Angeles';
  expect(suggestions('Universal Studios Hollywood', stop)).toEqual(['Universal Studios Hollywood']);
  expect(suggestions('Disneyland day trip', stop)).toEqual(['Disneyland Los Angeles']);
  expect(suggestions('Venice Beach boardwalk', stop)).toEqual(['Venice Beach boardwalk']);
  expect(suggestions('Rest day', stop)).toEqual(['Venice Beach']);
});

/** A source with these pictures, found only by a search of which every word is in their name, and these articles. */
const holding = (files: string[], articles: string[] = []) => wikimedia({ contact: 'test', patience: [1, 1], fetch: async (url) => {
  const { hostname, searchParams: q } = new URL(url);
  if (!url.includes('/w/api.php')) return new Response('picture', { headers: { 'content-type': 'image/jpeg' } });
  const pages = (list: string[]) => Response.json({ query: { pages: list.map((file, i) => page({ file, type: 'image/jpeg', size: [1600, 1000] }, i)) } });
  if (q.get('generator') === 'images') return pages([`${q.get('titles')} seen.jpg`]);
  const text = q.get('gsrsearch')?.replace(' filetype:bitmap', '').toLowerCase();
  if (text && hostname.startsWith('commons')) return pages(files.filter((file) => text.split(/[^a-z]+/).every((word) => file.toLowerCase().includes(word))));
  return Response.json({ query: { pages: (q.get('titles')?.split('|') ?? []).map((title) => ({ title, missing: !articles.includes(title) })) } });
} });

test('PIC-13: an item elsewhere in the city gets a picture that names only the city', async () => {
  const at = (name: string, place: string) => ({ name, activity: true, place: { name: place, lat: 33.985, lon: -118.4695 } });
  const from = holding(['Paramount Backlot in Los Angeles.jpg', 'Tacos in Los Angeles.jpg']);
  expect(fileOf(await from.find(at('Paramount Backlot', 'Venice Beach, Los Angeles')))).toBe('Paramount Backlot in Los Angeles.jpg');
  expect(fileOf(await from.find(at('Tacos quest', 'Venice Beach, Los Angeles')))).toBe('Tacos in Los Angeles.jpg');
  expect(await from.find(at('Paramount Backlot', 'Venice Beach'))).toBeNull();
  // The part of the city still comes first.
  expect(fileOf(await holding(['Tacos in Los Angeles.jpg', 'Tacos in Venice Beach, Los Angeles.jpg']).find(at('Tacos quest', 'Venice Beach, Los Angeles')))).toBe('Tacos in Venice Beach, Los Angeles.jpg');
});

test('PIC-13: searching by hand with the part of the city still offers the pictures of the thing itself', async () => {
  const found = await holding([], ['Los Angeles', 'Universal Studios Hollywood']).search('Universal Studios Hollywood Venice Beach, Los Angeles');
  expect(found.map((c) => c.title)).toEqual(['Universal Studios Hollywood seen']);
});

test('PIC-3: a name typed without its special letters still finds its article', () => {
  for (const [name, title, lat, lon] of [['Kauai', 'Kauaʻi', 22.05, -159.5], ['Krakow', 'Kraków', 50.06, 19.94], ['Oahu', 'Oʻahu', 21.47, -157.98]] as const) {
    expect(choose({ name, activity: false, place: { name, lat, lon } }, [{ title, index: 1, lat, lon }])?.title).toBe(title);
  }
});

test('PIC-8: of pictures that fit equally well one that fills a 4K screen is taken, and a better match still wins', () => {
  const file = (name: string, width: number, height: number) => ({ file: `${name}.jpg`, mime: 'image/jpeg', width, height });
  const small = (name: string) => file(name, 1600, 1000);
  const pick = (...files: ReturnType<typeof file>[]) => choosePicture('Dallas', 'skyline', files)?.file;
  const sharp = file('Dallas sharp', 3840, 2160);
  expect(pick(small('Dallas one'), sharp)).toBe('Dallas sharp.jpg');
  expect(pick(small('Dallas one'), small('Dallas two'), sharp)).toBe('Dallas sharp.jpg');
  // Wide enough but not high enough is no better.
  expect(pick(small('Dallas one'), file('Dallas wide', 3840, 2000))).toBe('Dallas one.jpg');
  // A name that fits better wins, wherever it is, and so does one well ahead in the search.
  expect(pick(sharp, small('Dallas skyline'))).toBe('Dallas skyline.jpg');
  expect(pick(small('Dallas one'), small('Dallas two'), small('Dallas three'), sharp)).toBe('Dallas one.jpg');
});
