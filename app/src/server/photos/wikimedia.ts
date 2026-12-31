// Photos from Wikipedia and Wikimedia Commons (specs/0014). The only requests are to these four
// hosts, and all they carry is the words being looked up.
import type { Photo } from '../../core/types.ts';
import { ActionError } from '../errors.ts';
import { choose, chooseNamed, choosePicture, isPhoto, leads, meaning, plain, query, words, type Article, type Picture, type Subject } from './match.ts';

const WIKIPEDIA = 'https://en.wikipedia.org/w/api.php';
const COMMONS = 'https://commons.wikimedia.org/w/api.php';
const PICTURE_HOSTS = new Set(['upload.wikimedia.org', 'thumb.wikimedia.org']);
/** Wikimedia only makes pictures in set widths. */
export const WIDTH = { place: 1920, activity: 960, choice: 330 } as const;
/** Requests a minute that looking in the background leaves for a person. */
const SPARE = 3;
const MAX_PICTURE = 8 * 1024 * 1024;

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;
/** The source did not answer, so looking again later is worthwhile. */
export class Unreachable extends Error {}

export interface Found extends Picture {
  /** Where to download it at the width asked for. */
  url: string;
  credit: string;
  link: string;
}
/** One result to pick from, with a small picture held in the answer itself. */
export interface Choice {
  link: string;
  title: string;
  credit: string;
  preview: string;
}
export interface PhotoSource {
  find(subject: Subject): Promise<Photo | null>;
  /** For words a person or the assistant chose, so it need not be near the place. */
  named(words: string, use: 'place' | 'activity'): Promise<Photo | null>;
  search(words: string): Promise<Choice[]>;
  fromLink(link: string, use: 'place' | 'activity'): Promise<Photo>;
}

interface Page {
  title: string;
  index?: number;
  missing?: boolean;
  pageimage?: string;
  coordinates?: { lat: number; lon: number }[];
  imageinfo?: { url: string; thumburl?: string; descriptionurl: string; mime: string; width: number; height: number; extmetadata?: Record<string, { value: unknown }> }[];
}

const plainText = (html: unknown) =>
  String(html ?? '').replace(/<(style|script)[^>]*>.*?<\/\1>/gs, '').replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();

export const COMMONS_LINK = /^https:\/\/commons\.(?:m\.)?wikimedia\.org\/wiki\/(File:[^?#]+)/;

export function wikimedia({ fetch: send = fetch, contact = '' }: { fetch?: Fetch; contact?: string } = {}): PhotoSource {
  // Wikimedia allows 10 requests a minute to a program that gives no contact, and 200 to one that does.
  const agent = `HolidayPlanner/1.0 (${contact || 'self-hosted personal app'})`;
  const perMinute = contact ? 180 : 10;
  const recent: number[] = [];

  async function request(url: string, accept: string): Promise<Response> {
    let res: Response;
    try {
      res = await send(url, { headers: { 'user-agent': agent, accept }, signal: AbortSignal.timeout(20_000) });
    } catch {
      throw new Unreachable('Wikimedia is not answering');
    }
    if (res.status === 429 || res.status >= 500) throw new Unreachable('Wikimedia is busy');
    if (!res.ok) throw new ActionError(`Wikimedia answered with ${res.status}`, 502);
    return res;
  }

  /** Waits its turn, so that filling in a whole trip stays inside the limit and leaves room for a person's own search. */
  async function turn(spare: number) {
    for (;;) {
      const now = Date.now();
      while (recent.length && recent[0] <= now - 60_000) recent.shift();
      if (recent.length < perMinute - spare) break;
      await new Promise((done) => setTimeout(done, recent[0] + 60_000 - now).unref());
    }
    recent.push(Date.now());
  }

  async function ask(api: string, params: Record<string, string>, spare = 0): Promise<Page[]> {
    await turn(spare);
    const url = `${api}?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', ...params })}`;
    const body = (await (await request(url, 'application/json')).json()) as { error?: { info: string }; query?: { pages?: Page[] } };
    if (body.error) throw new Unreachable(body.error.info);
    return (body.query?.pages ?? []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  }

  const details = (width: number) => ({ prop: 'imageinfo', iiprop: 'url|mime|size|extmetadata', iiurlwidth: String(width), iiextmetadatafilter: 'Artist|LicenseShortName|Credit' });
  function found(page: Page): Found[] {
    const info = page.imageinfo?.[0];
    if (!info) return [];
    const value = (key: string) => plainText(info.extmetadata?.[key]?.value);
    const author = value('Artist') || 'Unknown author';
    return [{
      file: page.title.replace(/^File:/, ''), mime: info.mime, width: info.width, height: info.height, url: info.thumburl ?? info.url, link: info.descriptionurl,
      credit: `Photo: ${author.length > 120 ? `${author.slice(0, 120)}…` : author}, ${value('LicenseShortName') || 'see its page for the licence'}, Wikimedia Commons`,
    }];
  }
  const byFile = async (file: string, width: number, spare = 0) => (await ask(COMMONS, { titles: `File:${file}`, ...details(width) }, spare)).flatMap(found)[0];
  const searchFiles = async (text: string, width: number, limit: number, spare = 0) =>
    (await ask(COMMONS, { generator: 'search', gsrsearch: `${text} filetype:bitmap`, gsrnamespace: '6', gsrlimit: String(limit), ...details(width) }, spare)).flatMap(found);
  const searchArticles = async (text: string, spare = 0) =>
    (await ask(WIKIPEDIA, {
      generator: 'search', gsrsearch: text, gsrnamespace: '0', gsrlimit: '10',
      prop: 'pageimages|coordinates', piprop: 'name', pilicense: 'free', pilimit: 'max', colimit: 'max', redirects: '1',
    }, spare)).map((p): Article => ({
      title: p.title, index: p.index ?? 99, image: p.pageimage, ...(p.coordinates?.[0] ? { lat: p.coordinates[0].lat, lon: p.coordinates[0].lon } : {}),
    }));

  /** The article's own lead picture when it is a photo, otherwise the best one named for it. */
  async function pictureOf(article: Article, name: string, place: string, use: 'place' | 'activity', spare = 0): Promise<Photo | null> {
    const width = WIDTH[use];
    const lead = article.image ? await byFile(article.image, width, spare) : undefined;
    if (lead && isPhoto(lead)) return photoOf(lead);
    // A city's lead picture is often a collage, so look for the city as a whole rather than something in it.
    // A team's is its logo, so look for what is done there: "Dallas Cowboys game".
    const about = plain(article.title);
    const liked = use === 'place' ? 'skyline' : words(name).filter((w) => !meaning(name).includes(w)).join(' ');
    // Taken near it, so that Florence in Italy is not shown as Florence in Alabama.
    const near = article.lat === undefined ? '' : ` nearcoord:${use === 'place' ? 15 : 3}km,${article.lat.toFixed(3)},${article.lon!.toFixed(3)}`;
    for (const text of liked ? [`${about} ${liked}${near}`, about + near] : [about + near]) {
      const files = await searchFiles(text, width, 20, spare);
      // Anything taken there shows the place, but a fan in a shirt does not show the team.
      const best = choosePicture(about, liked, near ? files : files.filter((f) => leads(about, f.file, place)));
      if (best) return photoOf(best);
    }
    return null;
  }

  async function picture(url: string): Promise<{ mime: 'image/jpeg' | 'image/png' | 'image/webp'; data_base64: string }> {
    const at = new URL(url);
    if (at.protocol !== 'https:' || !PICTURE_HOSTS.has(at.hostname)) throw new ActionError('That picture is not on Wikimedia', 502);
    const res = await request(url, 'image/jpeg,image/png');
    const mime = (res.headers.get('content-type') ?? '').split(';')[0];
    if (mime !== 'image/jpeg' && mime !== 'image/png' && mime !== 'image/webp') throw new ActionError('That is not a picture this app can show');
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > MAX_PICTURE) throw new ActionError('That picture is too large');
    return { mime, data_base64: bytes.toString('base64') };
  }
  const photoOf = async (f: Found): Promise<Photo> => ({ ...(await picture(f.url)), credit: f.credit.slice(0, 500), link: f.link });

  return {
    async find(subject) {
      const text = query(subject);
      if (!text) return null;
      const article = choose(subject, await searchArticles(text, SPARE));
      if (article) return pictureOf(article, subject.name, subject.place.name, subject.activity ? 'activity' : 'place', SPARE);
      // Not everything has an article. A picture whose own name has every word, the place's too, will do.
      if (!subject.activity || new Set(meaning(subject.name)).size < 2) return null;
      const named = `${meaning(subject.name).join(' ')} ${subject.place.name}`;
      const best = choosePicture(named, subject.name, await searchFiles(text, WIDTH.activity, 20, SPARE));
      return best ? photoOf(best) : null;
    },
    async named(text, use) {
      const article = chooseNamed(text, await searchArticles(text));
      if (article) return pictureOf(article, text, '', use);
      const best = choosePicture(text, '', await searchFiles(text, WIDTH[use], 20));
      return best ? photoOf(best) : null;
    },
    async search(text) {
      const files = (await searchFiles(text, WIDTH.choice, 12)).filter((f) => f.mime === 'image/jpeg' || f.mime === 'image/png').slice(0, 8);
      const choices = await Promise.all(files.map(async (f) => {
        try {
          const { mime, data_base64 } = await picture(f.url);
          return [{ link: f.link, title: f.file.replace(/\.\w+$/, '').replace(/_/g, ' '), credit: f.credit, preview: `data:${mime};base64,${data_base64}` }];
        } catch {
          return [];
        }
      }));
      return choices.flat();
    },
    async fromLink(link, use) {
      const file = COMMONS_LINK.exec(link)?.[1];
      if (!file) throw new ActionError('That is not a Wikimedia Commons file page, such as https://commons.wikimedia.org/wiki/File:…');
      let name: string;
      try {
        name = decodeURIComponent(file).slice('File:'.length);
      } catch {
        throw new ActionError('That link is not complete');
      }
      const f = await byFile(name, WIDTH[use]);
      if (!f) throw new ActionError('There is no such file on Wikimedia Commons');
      return photoOf(f);
    },
  };
}

/** For tests: sends every request to one local address instead, with the real host at the start of its path. */
export const standIn = (address: string): Fetch => (url, init) => fetch(`${address}/${url.replace('https://', '')}`, init);
