// Photos from Wikipedia and Wikimedia Commons (specs/0014). The only requests are to these four
// hosts, and all they carry is the words being looked up.
import type { Photo } from '../../core/types.ts';
import { saysMore, several, short, stems, things, wider, words } from '../../core/photo-words.ts';
import { ActionError } from '../errors.ts';
import { candidates, choose, chooseNamed, choosePicture, isPhoto, leads, meaning, plain, plainest, query, stands, type Article, type Picture, type Subject } from './match.ts';

const WIKIPEDIA = 'https://en.wikipedia.org/w/api.php';
const COMMONS = 'https://commons.wikimedia.org/w/api.php';
const PICTURE_HOSTS = new Set(['upload.wikimedia.org', 'thumb.wikimedia.org']);
/** Wikimedia only makes pictures in set widths. */
export const WIDTH = { kept: 960, choice: 330 } as const;
/** For presenting (PIC-8). */
const LARGER = [1920, 3840];
/** Requests a minute that looking in the background leaves for a person. */
const SPARE = 4;
/** How many titles or files one request can ask about. */
const TOGETHER = 50;
/** How long a person waits for a busy source before being told, a try at a time. */
const PATIENCE = [1000, 2500];
const LONGEST_WAIT = 8000;
const MAX_PICTURE = 8 * 1024 * 1024;
const MAX_LARGER = 20 * 1024 * 1024;

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;
/** The source did not answer, so looking again later is worthwhile. */
export class Unreachable extends Error {
  /** How long the source says to wait, in milliseconds. */
  after?: number;
  constructor(message: string, after?: number) {
    super(message);
    this.after = after;
  }
}
/** Only its search did not answer. It is often too busy when looking things up by title works. */
export class SearchBusy extends Unreachable {}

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
  /** Looks up many together, so that finding each is quick. Finding works without it. */
  prepare?(subjects: Subject[]): Promise<void>;
  find(subject: Subject): Promise<Photo | null>;
  /** For words a person or the assistant chose, so it need not be near the place. */
  named(words: string, use: 'place' | 'activity'): Promise<Photo | null>;
  search(words: string): Promise<Choice[]>;
  fromLink(link: string): Promise<Photo>;
  /** The larger copies of a photo already kept, smallest first. */
  larger(link: string): Promise<{ width: number; bytes: Buffer }[]>;
}

interface Page {
  title: string;
  index?: number;
  missing?: boolean;
  invalid?: boolean;
  pageprops?: { disambiguation?: string };
  pageimage?: string;
  coordinates?: { lat: number; lon: number }[];
  imageinfo?: { url: string; thumburl?: string; descriptionurl: string; mime: string; width: number; height: number; extmetadata?: Record<string, { value: unknown }> }[];
}

interface Answer {
  pages?: Page[];
  normalized?: { from: string; to: string }[];
  redirects?: { from: string; to: string }[];
}

const plainText = (html: unknown) =>
  String(html ?? '').replace(/<(style|script)[^>]*>.*?<\/\1>/gs, '').replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();

export const COMMONS_LINK = /^https:\/\/commons\.(?:m\.)?wikimedia\.org\/wiki\/(File:[^?#]+)/;

/** The file a Commons page is about. */
function fileOf(link: string): string {
  const file = COMMONS_LINK.exec(link)?.[1];
  if (!file) throw new ActionError('That is not a Wikimedia Commons file page, such as https://commons.wikimedia.org/wiki/File:…');
  try {
    return decodeURIComponent(file).slice('File:'.length);
  } catch {
    throw new ActionError('That link is not complete');
  }
}

export function wikimedia({ fetch: send = fetch, contact = '', patience = PATIENCE }: { fetch?: Fetch; contact?: string; patience?: number[] } = {}): PhotoSource {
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
    if (res.status === 429 || res.status >= 500) throw new Unreachable('Wikimedia is busy', Number(res.headers.get('retry-after')) * 1000 || undefined);
    if (!res.ok) throw new ActionError(`Wikimedia answered with ${res.status}`, 502);
    return res;
  }

  /** Looking in the background waits its turn, so that filling in a whole trip stays inside the limit and leaves room for a person. */
  async function turn(person: boolean) {
    for (;;) {
      const now = Date.now();
      while (recent.length && recent[0] <= now - 60_000) recent.shift();
      if (person || recent.length < perMinute - SPARE) break;
      await new Promise((done) => setTimeout(done, recent[0] + 60_000 - now).unref());
    }
    recent.push(Date.now());
  }

  async function answer(api: string, params: Record<string, string>, person = false): Promise<Answer> {
    await turn(person);
    const url = `${api}?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', ...params })}`;
    const body = (await (await request(url, 'application/json')).json()) as { error?: { code?: string; info: string }; query?: Answer };
    if (body.error) {
      if (/too.busy/i.test(`${body.error.code} ${body.error.info}`)) throw new SearchBusy('Wikimedia’s search is busy');
      throw new Unreachable('Wikimedia is busy');
    }
    return body.query ?? {};
  }
  const sorted = ({ pages = [] }: Answer) => pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  /** For a person, a busy source is asked again before they are told. */
  async function ask(api: string, params: Record<string, string>, person = false): Promise<Page[]> {
    return sorted(await (person ? patiently(() => answer(api, params, true)) : answer(api, params)));
  }
  async function patiently<T>(work: () => Promise<T>): Promise<T> {
    for (const wait of patience) {
      try {
        return await work();
      } catch (error) {
        if (!(error instanceof Unreachable) || (error.after ?? 0) > LONGEST_WAIT) throw error;
        await new Promise((done) => setTimeout(done, Math.max(wait, error.after ?? 0)));
      }
    }
    return work();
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
  // What was asked about already. Titles and files hardly change while the app runs.
  const articles = new Map<string, Article | null>();
  const pictures = new Map<string, Found | null>();
  const chunks = <T>(list: T[]) => Array.from({ length: Math.ceil(list.length / TOGETHER) }, (_, i) => list.slice(i * TOGETHER, (i + 1) * TOGETHER));
  const spaced = (title: string) => title.replace(/_/g, ' ');

  /** The articles with these very titles, or that these are other names for. This does not use the search. */
  async function byTitle(titles: string[], person = false): Promise<Map<string, Article | null>> {
    if (articles.size > 5000) articles.clear();
    const asking = [...new Set(titles)].filter((title) => !articles.has(title) && !/[|#<>[\]{}]/.test(title));
    for (const some of chunks(asking)) {
      const params = { titles: some.join('|'), redirects: '1', prop: 'pageimages|coordinates|pageprops', ppprop: 'disambiguation', piprop: 'name', pilicense: 'free', pilimit: 'max', colimit: 'max' };
      const { pages = [], normalized = [], redirects = [] } = await (person ? patiently(() => answer(WIKIPEDIA, params, true)) : answer(WIKIPEDIA, params));
      const to = new Map([...normalized, ...redirects].map((step) => [step.from, step.to]));
      const page = new Map(pages.map((p) => [p.title, p]));
      for (const title of some) {
        let at = title;
        for (let i = 0; i < 4 && to.has(at) && to.get(at) !== at; i += 1) at = to.get(at)!;
        const p = page.get(at);
        articles.set(title, p && !p.missing && !p.invalid && !p.pageprops ? articleOf(p) : null);
      }
    }
    return new Map(titles.map((title) => [title, articles.get(title) ?? null]));
  }
  const articleOf = (p: Page): Article => ({
    title: p.title, index: p.index ?? 99, image: p.pageimage, ...(p.coordinates?.[0] ? { lat: p.coordinates[0].lat, lon: p.coordinates[0].lon } : {}),
  });

  async function lookAtFiles(files: string[], person = false) {
    if (pictures.size > 2000) pictures.clear();
    for (const some of chunks([...new Set(files)].filter((file) => !pictures.has(spaced(file))))) {
      const answered = (await ask(COMMONS, { titles: some.map((file) => `File:${file}`).join('|'), ...details(WIDTH.kept) }, person)).flatMap(found);
      for (const file of some) pictures.set(spaced(file), answered.find((f) => spaced(f.file) === spaced(file)) ?? (some.length === 1 ? answered[0] : undefined) ?? null);
    }
  }
  async function kept(file: string, person = false): Promise<Found | null> {
    await lookAtFiles([file], person);
    return pictures.get(spaced(file)) ?? null;
  }
  const byFile = async (file: string, width: number, person = false) => (await ask(COMMONS, { titles: `File:${file}`, ...details(width) }, person)).flatMap(found)[0];
  const searchFiles = async (text: string, width: number, limit: number, person = false) =>
    (await ask(COMMONS, { generator: 'search', gsrsearch: `${text} filetype:bitmap`, gsrnamespace: '6', gsrlimit: String(limit), ...details(width) }, person)).flatMap(found);
  /** The pictures in an article. This does not use the search. */
  const inArticle = async (title: string, width: number, person = false) =>
    (await ask(WIKIPEDIA, { generator: 'images', titles: title, gimlimit: String(TOGETHER), ...details(width) }, person)).flatMap(found).filter((f) => COMMONS_LINK.test(f.link));
  const searchArticles = async (text: string, person = false) =>
    (await ask(WIKIPEDIA, {
      generator: 'search', gsrsearch: text, gsrnamespace: '0', gsrlimit: '10',
      prop: 'pageimages|coordinates', piprop: 'name', pilicense: 'free', pilimit: 'max', colimit: 'max', redirects: '1',
    }, person)).map(articleOf);

  /** The article's own lead picture when it is a photo, otherwise the best one named for it. */
  async function pictureOf(article: Article, name: string, place: string, use: 'place' | 'activity', person = false): Promise<Photo | null> {
    const lead = article.image ? await kept(article.image, person) : null;
    // Kept even when it is small: a sharper one of the same place is often harder to recognise.
    if (lead && isPhoto(lead)) return photoOf(lead);
    // A city's lead picture is often a collage, so look for the city as a whole rather than something in it.
    // A team's is its logo, so look for what is done there: "Dallas Cowboys game".
    const about = plain(article.title);
    const liked = use === 'place' ? 'skyline' : words(name).filter((w) => w.length > 2 && w !== 'and' && w !== 'the' && !meaning(name).includes(w)).join(' ');
    const near = article.lat === undefined ? '' : ` nearcoord:${use === 'place' ? 15 : 3}km,${article.lat.toFixed(3)},${article.lon!.toFixed(3)}`;
    // Anything taken there shows the place, but a fan in a shirt does not show the team.
    const best = (files: Found[]) => choosePicture(about, liked, near ? files : files.filter((f) => leads(about, f.file, place)));
    // Taken near it, so that Florence in Italy is not shown as Florence in Alabama.
    try {
      for (const text of liked ? [`${about} ${liked}${near}`, about + near] : [about + near]) {
        const one = best(await searchFiles(text, WIDTH.kept, 20, person));
        if (one) return photoOf(one);
      }
    } catch (error) {
      if (!(error instanceof SearchBusy)) throw error;
    }
    const own = best(plainest(await inArticle(article.title, WIDTH.kept, person)));
    return own ? photoOf(own) : null;
  }

  /** The articles that have one of the subject's titles and are about it, the best first. */
  async function titled(subject: Subject): Promise<Article[]> {
    const list = candidates(subject);
    const got = await byTitle(list.map((c) => c.title));
    const fits = list.flatMap((c) => { const a = got.get(c.title); return a && stands(subject, c, a) ? [a] : []; });
    return fits.filter((a, i) => fits.findIndex((b) => b.title === a.title) === i);
  }
  const isThePlace = (article: Article, { place }: Subject) => {
    const local = new Set(stems(place.name));
    return stems(plain(article.title)).every((w) => local.has(w));
  };

  async function searchFor(subject: Subject): Promise<Photo | null> {
    const text = query(subject);
    if (!text) return null;
    const article = choose(subject, await searchArticles(text));
    if (article) return pictureOf(article, subject.name, subject.place.name, subject.activity ? 'activity' : 'place');
    // Not everything has an article. A picture whose own name has every word, the place's too, will do.
    if (!subject.activity || new Set(meaning(subject.name)).size < 2) return null;
    return namedFor(`${meaning(subject.name).join(' ')} ${subject.place.name}`, subject.name, text);
  }
  async function namedFor(needed: string, liked: string, text = needed): Promise<Photo | null> {
    const best = choosePicture(needed, liked, await searchFiles(text, WIDTH.kept, 20));
    return best ? photoOf(best) : null;
  }

  async function download(url: string, max: number): Promise<{ mime: 'image/jpeg' | 'image/png' | 'image/webp'; bytes: Buffer }> {
    const at = new URL(url);
    if (at.protocol !== 'https:' || !PICTURE_HOSTS.has(at.hostname)) throw new ActionError('That picture is not on Wikimedia', 502);
    const res = await request(url, 'image/jpeg,image/png');
    const mime = (res.headers.get('content-type') ?? '').split(';')[0];
    if (mime !== 'image/jpeg' && mime !== 'image/png' && mime !== 'image/webp') throw new ActionError('That is not a picture this app can show');
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > max) throw new ActionError('That picture is too large');
    return { mime, bytes };
  }
  async function picture(url: string) {
    // Even the picture itself is refused at times, for a moment.
    const { mime, bytes } = await patiently(() => download(url, MAX_PICTURE));
    return { mime, data_base64: bytes.toString('base64') };
  }
  const photoOf = async (f: Found): Promise<Photo> => ({ ...(await picture(f.url)), credit: f.credit.slice(0, 500), link: f.link });

  return {
    async prepare(subjects) {
      await byTitle(subjects.flatMap((s) => candidates(s).map((c) => c.title)));
      const leading = await Promise.all(subjects.map(async (s) => (await titled(s)).slice(0, 2)));
      await lookAtFiles(leading.flat().flatMap((a) => a.image ?? []));
    },
    async find(subject) {
      if (!query(subject)) return null;
      const use = subject.activity ? 'activity' : 'place';
      const fits = await titled(subject);
      for (const article of fits.filter((a) => !subject.activity || !isThePlace(a, subject)).slice(0, 3)) {
        const photo = await pictureOf(article, subject.name, subject.place.name, use);
        if (photo) return photo;
      }
      if (!subject.activity) return searchFor(subject);
      const list = several(subject.name) ? things(subject.name).filter((text) => saysMore(text, subject.place.name)).slice(0, 3) : [subject.name];
      // "Waikiki Beach" is another name for Waikiki, and is better shown by its own picture than by the place's.
      const same = fits.find((a) => isThePlace(a, subject));
      const { lat, lon } = subject.place;
      for (const name of list) {
        const photo = same ? await namedFor(name, '', `${name} nearcoord:15km,${lat.toFixed(3)},${lon.toFixed(3)}`) : await searchFor({ ...subject, name });
        if (photo) return photo;
      }
      // It may be elsewhere in the city, where nothing names this part of it (PIC-13).
      const city = wider(subject.place.name);
      const elsewhere = city !== subject.place.name && !same;
      for (const name of elsewhere ? list : []) {
        const photo = await searchFor({ ...subject, name, place: { ...subject.place, name: city } });
        if (photo) return photo;
      }
      // "Poutine quest" in Montréal: a picture named for its one telling word and the place. With two such
      // words, leaving one off could show something else entirely.
      const [first, ...more] = [...new Set(meaning(list[0] ?? ''))];
      const alone = first && !more.length && saysMore(first, subject.place.name);
      const last = alone ? await namedFor(`${first} ${short(subject.place.name)}`, subject.name) ?? (elsewhere ? await namedFor(`${first} ${city}`, subject.name) : null) : null;
      return last ?? (same ? pictureOf(same, subject.name, subject.place.name, use) : null);
    },
    async named(text, use) {
      const titles = [text, ...things(text)];
      const got = await byTitle(titles, true);
      const article = titles.map((title) => got.get(title)).find(Boolean) ?? chooseNamed(text, await searchArticles(text, true));
      const photo = article && await pictureOf(article, text, '', use, true);
      if (photo) return photo;
      const best = choosePicture(text, '', await searchFiles(text, WIDTH.kept, 20, true));
      return best ? photoOf(best) : null;
    },
    async search(text) {
      // Both at once: what the search finds, and the pictures in the article of that name, which can
      // be had when the search is too busy.
      let busy: unknown;
      const unlessBusy = (error: unknown) => {
        if (!(error instanceof Unreachable)) throw error;
        busy = error;
        return [];
      };
      const fromArticle = async () => {
        // "Poutine Montréal" has no article, and "Poutine" does. The first thing is what is meant, so it is
        // shortened before the next is tried, but one word alone comes last.
        const shorter = (thing: string) => thing.split(/\s+/).map((_, i, list) => list.slice(0, list.length - i).join(' '));
        const all = [text, ...things(text).flatMap(shorter), ...shorter(text)];
        const titles = [text, ...all.filter((title) => title.includes(' ')), ...things(text), ...all];
        const got = await byTitle(titles, true);
        const article = titles.map((title) => got.get(title)).find(Boolean);
        if (!article) return [];
        const files = plainest((await inArticle(article.title, WIDTH.choice, true)).filter(isPhoto));
        const lead = spaced(article.image ?? '');
        return files.sort((a, b) => Number(spaced(b.file) === lead) - Number(spaced(a.file) === lead));
      };
      const [searched, own] = await Promise.all([searchFiles(text, WIDTH.choice, 16, true).catch(unlessBusy), fromArticle().catch(unlessBusy)]);
      const all = [...own.slice(0, 1), ...searched, ...own.slice(1)].filter((f, i, list) => (f.mime === 'image/jpeg' || f.mime === 'image/png') && list.findIndex((g) => g.link === f.link) === i);
      if (!all.length && busy) throw busy;
      const choices: Choice[][] = [];
      // A few at a time: Wikimedia refuses many at once.
      const waiting = [...all.slice(0, 12).entries()];
      await Promise.all(Array.from({ length: 4 }, async () => {
        for (let next = waiting.shift(); next; next = waiting.shift()) {
          const [i, f] = next;
          const got = await picture(f.url).catch(() => null);
          choices[i] = got ? [{ link: f.link, title: f.file.replace(/\.\w+$/, '').replace(/_/g, ' '), credit: f.credit, preview: `data:${got.mime};base64,${got.data_base64}` }] : [];
        }
      }));
      return choices.flat();
    },
    async fromLink(link) {
      const f = await byFile(fileOf(link), WIDTH.kept, true);
      if (!f) throw new ActionError('There is no such file on Wikimedia Commons');
      return photoOf(f);
    },
    async larger(link) {
      const name = fileOf(link);
      const copies: { width: number; bytes: Buffer }[] = [];
      let has = WIDTH.kept as number;
      for (const width of LARGER) {
        const f = await byFile(name, width);
        // Wikimedia gives the original when it is no wider than what was asked for.
        if (!f || f.width <= has) break;
        has = Math.min(width, f.width);
        try {
          copies.push({ width: has, bytes: (await download(f.url, MAX_LARGER)).bytes });
        } catch (error) {
          if (error instanceof Unreachable) throw error;
          // Too large, or not a picture a screen can show: the smaller copies will do.
        }
      }
      return copies;
    },
  };
}

/** For tests: sends every request to one local address instead, with the real host at the start of its path. */
export const standIn = (address: string): Fetch => (url, init) => fetch(`${address}/${url.replace('https://', '')}`, init);
