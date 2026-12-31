// Deciding whether an article is about the thing a photo is wanted for (specs/0014, PIC-3).
// No photo is better than a wrong one, so anything unclear is left out.
import { FILLER, parts, saysMore, short, stem, stems, words } from '../../core/photo-words.ts';

export interface Subject {
  /** The activity, or the place itself when there is none. */
  name: string;
  place: { name: string; lat: number; lon: number };
  activity: boolean;
}
export interface Article {
  title: string;
  /** Its place in the search results, from 1. */
  index: number;
  lat?: number;
  lon?: number;
  /** The article's lead picture, as a file name. */
  image?: string;
}

/** A title to ask for by name, and how much of the thing's name it is. */
export interface Candidate {
  title: string;
  /** The words of the name it stands for. */
  text: string;
  /** Whether words that may matter were left off its end. */
  cut: boolean;
}

/**
 * Titles an article about the subject would have, the best first. Asking for articles by title is
 * answered at once and for many together, while the search is often too busy (PIC-10).
 */
export function candidates({ name, place, activity }: Subject): Candidate[] {
  const list: Candidate[] = [];
  const add = (title: string, text: string, cut = false) => { if (title && !list.some((c) => c.title === title)) list.push({ title, text, cut }); };
  if (!activity) {
    const [first, rest] = [short(name), name.split(',').slice(1).join(',').trim()];
    add(name, name);
    add(first, first);
    // "Venice Beach, Los Angeles" is "Venice, Los Angeles".
    const w = first.split(/\s+/);
    if (rest) for (let n = w.length - 1; n > 0; n -= 1) add(`${w.slice(0, n).join(' ')}, ${rest}`, first);
    return list;
  }
  const own = (text: string) => saysMore(text, place.name);
  const [whole, ...others] = parts(name);
  for (const part of [whole, ...others]) {
    if (!own(part)) continue;
    add(part, part);
    const capitals = part.replace(/(^|\s)(?!(?:of|the|and|de|la|du|in|on|at)\s)(\p{Ll})/gu, (_, gap: string, letter: string) => gap + letter.toUpperCase());
    add(capitals, part);
    add(`${part}, ${short(place.name)}`, part);
    // A name of several things is not one name with words left off.
    if (part === whole && others.length > 1) continue;
    const w = part.split(/\s+/);
    for (let n = w.length - 1; n > 0; n -= 1) if (own(w.slice(0, n).join(' '))) add(w.slice(0, n).join(' '), w.slice(0, n).join(' '), !w.slice(n).every((x) => words(x).every((y) => FILLER.has(y))));
  }
  return list.slice(0, 20);
}

/** Whether an article that has the candidate's title is about the subject at that place, and not something else of that name. */
export function stands({ place, activity }: Subject, { title, text, cut }: Candidate, article: Article): boolean {
  if (NOT_A_PLACE.test(article.title)) return false;
  const away = article.lat === undefined ? null : kilometres(place, { lat: article.lat, lon: article.lon! });
  if (!activity) return away !== null && away <= 120;
  const several = words(text).length > 1;
  if (away !== null) return away <= (several && !cut ? 150 : 80);
  // The place is in its title, such as "Los Angeles Lakers" for "Lakers", or was asked for with it.
  const full = new Set(stems(article.title));
  if (place.name.split(',').some((part) => stems(part).length && stems(part).every((w) => full.has(w)))) return true;
  if (title !== text && title.includes(',')) return true;
  // Nothing says where it is. A name of its own will do, but "Beach" or "Whale" could be anywhere.
  return several && (!cut || text.split(/\s+/).every((w) => /^\p{Lu}/u.test(w)));
}

/** The title without what is in brackets or after a comma, such as "Banff, Alberta". */
export const plain = (title: string) => title.replace(/\s*\([^)]*\)/g, '').replace(/,.*$/, '');

export const meaning = (text: string) => words(text).filter((w) => !FILLER.has(w));

export function kilometres(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(h));
}

/** What to search for. Nothing when the name says nothing about what will be seen. */
export function query({ name, place, activity }: Subject): string | null {
  if (!activity) return name;
  const kept = meaning(name);
  if (!kept.length) return null;
  const known = new Set(words(place.name));
  return [...kept, ...(kept.every((w) => known.has(w)) ? [] : words(place.name).filter((w) => !kept.includes(w)))].join(' ');
}

const NOT_A_PLACE = /^(list|lists|history|index|timeline|outline|geography|economy|demographics|climate) of\b|^\d{4}\b|\bdisambiguation\b/i;

/** The article that is clearly about the subject, or null. */
export function choose(subject: Subject, articles: Article[]): Article | null {
  const { place } = subject;
  const wanted = [...new Set((subject.activity ? meaning(subject.name) : words(short(subject.name))).map(stem))];
  if (!wanted.length) return null;
  const local = new Set(stems(place.name));
  let best: { article: Article; score: number } | null = null;
  for (const article of articles) {
    if (NOT_A_PLACE.test(article.title)) continue;
    const title = [...new Set(stems(plain(article.title)))];
    const full = new Set(stems(article.title));
    const missing = wanted.filter((w) => !title.includes(w));
    const extra = title.filter((w) => !wanted.includes(w) && !local.has(w) && !FILLER.has(w));
    const away = article.lat === undefined ? null : kilometres(place, { lat: article.lat, lon: article.lon! });
    if (!subject.activity) {
      // A region's centre can be far from the point the trip uses for it.
      if (missing.length || extra.length || away === null || away > 120) continue;
    } else {
      if (away !== null && away > 150) continue;
      const near = away !== null && away <= 80;
      const named = [...local].every((w) => full.has(w)) && [...local].some((w) => !wanted.includes(w));
      if (missing.length) {
        // Part of a longer name will do only for something that stands right there.
        if (!near || missing.length > 1 || wanted.length < 3) continue;
      }
      // Neither there nor named for it: only when the title is the whole name, such as "Whale watching" or a film.
      const whole = extra.length === 0 && (wanted.length > 1 || title.length === new Set(words(subject.name)).size);
      if (!near && !named && !whole) continue;
      if (extra.length > 2) continue;
      // A single word is thin evidence, so the title has to lead with it: not "26 Broadway" for "Broadway show".
      if (wanted.length === 1 && title.find((w) => !local.has(w) || wanted.includes(w)) !== wanted[0]) continue;
    }
    const score = 10 - missing.length * 4 - extra.length * 2 - article.index * 0.3 + (away !== null && away <= 80 ? 2 : 0);
    if (!best || score > best.score) best = { article, score };
  }
  return best?.article ?? null;
}

/** For words chosen on purpose: the article named by them, wherever it is. */
export function chooseNamed(text: string, articles: Article[]): Article | null {
  const wanted = stems(text);
  const fits = articles.filter((a) => !NOT_A_PLACE.test(a.title) && wanted.length && wanted.every((w) => stems(a.title).includes(w)));
  return fits.sort((a, b) => stems(a.title).length - stems(b.title).length || a.index - b.index)[0] ?? null;
}

const NOT_A_PHOTO = /logo|wordmark|\bmap\b|locator|location|\bflag\b|coat of arms|\bseal\b|\bicon\b|diagram|\bplan\b|emblem|crest|poster|signature|chart|ticket|stub|scan|stamp|postcard|newspaper|brochure|painting|engraving|drawing|sketch|satellite|sentinel|landsat|from space/i;

export interface Picture {
  file: string;
  mime: string;
  width: number;
  height: number;
}
/** Whether a file is a usable photo rather than a logo, map or drawing. */
export const isPhoto = (p: Picture) =>
  p.mime === 'image/jpeg' && !NOT_A_PHOTO.test(p.file.replace(/_/g, ' ')) && p.width >= 600 && p.height >= 400 && p.width / p.height < 3.2 && p.height / p.width < 1.6;

/**
 * Fills a 4K screen without being enlarged (PIC-8). Between pictures whose names fit alike, it is worth
 * up to two places in the search results, and never as much as a name that fits better.
 */
export const sharp = (p: Picture) => p.width >= 3840 && p.height >= 2160;

/** Without its ending, which would stick to the last word. */
const fileStems = (file: string) => stems(file.replace(/\.\w{3,4}$/, ''));

/** Whether a file is named for the thing first: "Toronto Raptors Court" or "Celtics at Toronto Raptors", not "Dog in a Toronto Raptors shirt". */
export function leads(title: string, file: string, place: string): boolean {
  const [needed, name] = [stems(plain(title)), fileStems(file)];
  const before = name.slice(0, Math.min(...needed.map((w) => name.indexOf(w)).filter((i) => i >= 0)));
  const local = stems(place);
  return before.every((w) => FILLER.has(w) || local.includes(w) || /^\d+$/.test(w)) || /^(vs|v|versus|at)$/.test(before.at(-1)!);
}

/** Beside the point, unless that is what was asked for. */
const ASIDE = ['cheerleader', 'mascot', 'jersey', 'shirt', 'uniform', 'trophy', 'trophies', 'parade', 'player', 'coache', 'close', 'closeup', 'detail'];

/** The one most about the thing as a whole: fewer other words in its name. For pictures in no order of their own. */
export const plainest = <T extends Picture>(pictures: T[]): T[] => [...pictures].sort((a, b) => fileStems(a.file).length - fileStems(b.file).length);

/** The best of Commons' own search results for something already known to be the right thing. */
export function choosePicture<T extends Picture>(title: string, activity: string, pictures: T[]): T | null {
  const needed = stems(plain(title));
  const liked = stems(activity);
  const scored = pictures.flatMap((p, i) => {
    const has = new Set(fileStems(p.file));
    if (!isPhoto(p) || !needed.every((w) => has.has(w))) return [];
    return [{ p, score: liked.filter((w) => has.has(w)).length * 2 + (p.width > p.height ? 1 : 0) + (sharp(p) ? 0.5 : 0) - (ASIDE.some((w) => has.has(w) && !liked.includes(w)) ? 4 : 0) - i * 0.2 }];
  });
  return scored.sort((a, b) => b.score - a.score)[0]?.p ?? null;
}
