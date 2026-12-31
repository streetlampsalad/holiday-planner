// Which picture is found for a name (specs/0014, PIC-3), with answers recorded from Wikimedia.
import { expect, test } from 'vitest';
import { choose } from '../../src/server/photos/match.ts';
import { wikimedia } from '../../src/server/photos/wikimedia.ts';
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
    const key = `${hostname.startsWith('en') ? 'wikipedia' : 'commons'}: ${q.get('gsrsearch')?.replace(' filetype:bitmap', '') ?? q.get('titles')}`;
    if (!answers[key]) throw new Error(`No recorded answer for "${key}"`);
    return Response.json({ query: { pages: answers[key].map(page) } });
  },
});

test.each(matches.map((m) => ({ ...m, name: m.activity ?? m.place })))('PIC-3: $name at $place finds $picture', async ({ name, activity, place, at, picture }) => {
  const photo = await source.find({ name, activity: activity !== undefined, place: { name: place, lat: at[0], lon: at[1] } });
  expect(photo?.link?.split('File:')[1] ?? null).toBe(picture);
});

test('PIC-3: a name typed without its special letters still finds its article', () => {
  for (const [name, title, lat, lon] of [['Kauai', 'Kauaʻi', 22.05, -159.5], ['Krakow', 'Kraków', 50.06, 19.94], ['Oahu', 'Oʻahu', 21.47, -157.98]] as const) {
    expect(choose({ name, activity: false, place: { name, lat, lon } }, [{ title, index: 1, lat, lon }])?.title).toBe(title);
  }
});
