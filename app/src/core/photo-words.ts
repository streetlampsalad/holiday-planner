// What a name says will be seen, for finding its photo (specs/0014, PIC-10). "CN Tower, downtown and
// waterfront" is three things, and "Niagara Falls day trip" is Niagara Falls.

/** Words that say what you do there, not what the thing is. */
export const FILLER = new Set(('a an and at the of in on to for with from by or our my some near around visit visiting see seeing watch watching go going explore exploring '
  + 'tour tours trip day days half full morning afternoon evening night nights sunset sunrise walk walking stroll hike hiking ride riding '
  + 'game games match show concert ticket tickets entry pass guided private free time lunch dinner breakfast brunch drinks coffee food eat eating local '
  + 'rest relax relaxing sleep recover recovery pack packing laundry shopping shop swim swimming chill travel arrive arrival depart departure check checkin checkout '
  + 'maybe optional visitors first last big quest crawl hunt adventure experience').split(' '));

export const words = (text: string): string[] =>
  text.normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/gi, 'l').replace(/ø/gi, 'o').toLowerCase().replace(/['’]s\b/g, '').replace(/['’‘ʻʼ`.]/g, '')
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Close enough to compare "museums" with "museum". */
export const stem = (word: string) => (word.length > 3 ? word.replace(/(?<!s)s$/, '') : word);
export const stems = (text: string) => words(text).map(stem);

const BETWEEN_THINGS = /\s*[,;:/&+|–—]\s*|\s+-\s+|\s+(?:and|or|then|plus|with)\s+/i;
const WHERE = /\s+(?:at|on|in|to|from|via|near|by)\s+/i;
const inBrackets = /\s*\([^)]*\)/g;
const isFiller = (word: string) => words(word).every((w) => FILLER.has(w));

/** Without what is done there at either end: "See the Hollywood Sign" is "Hollywood Sign". */
function trimmed(text: string): string {
  const list = text.split(/\s+/).filter(Boolean);
  while (list.length && isFiller(list[0])) list.shift();
  while (list.length && isFiller(list.at(-1)!)) list.pop();
  return list.join(' ');
}
/** Whether a name is of more than one thing, such as "Stanley Park and the Seawall". */
export const several = (name: string) => name.replace(inBrackets, '').split(BETWEEN_THINGS).map(trimmed).filter(Boolean).length > 1;
const unique = (list: string[]) => list.filter((text, i) => text && list.findIndex((other) => other.toLowerCase() === text.toLowerCase()) === i);

/** The things a name holds, in its own order, each as it was written. */
export const things = (name: string): string[] => unique(name.replace(inBrackets, '').split(BETWEEN_THINGS).flatMap((part) => part.split(WHERE)).map(trimmed));
/** The whole name, then each thing in it with where it is said to be, then those apart. */
export function parts(name: string): string[] {
  const whole = name.replace(inBrackets, '').trim();
  return unique([whole, trimmed(whole), ...whole.split(BETWEEN_THINGS).map(trimmed), ...things(name)]);
}
const AREA = new Set(['town', 'city', 'downtown', 'centre', 'center']);
/** Whether words say more than the place itself, as "Banff town" at Banff does not. */
export function saysMore(text: string, place: string): boolean {
  const local = new Set(stems(place));
  return words(text).some((w) => !local.has(stem(w)) && !FILLER.has(w) && !AREA.has(w));
}
/** A place without what is after its comma, such as "Waikiki, Honolulu". */
export const short = (place: string) => place.split(',')[0].trim();
/** What a place is part of: "Los Angeles" for "Venice Beach, Los Angeles", and "Toronto" for itself (PIC-13). */
export const wider = (place: string) => place.split(',').slice(1).join(',').trim() || place;

/** Words to offer for a search. One word alone says too little, so it gets the place's name too, or the city's
 * when the place is one part of it: Disneyland is not in Venice Beach (PIC-13). */
export function suggestions(name: string, place?: string): string[] {
  if (place === undefined) return unique([name, short(name)]);
  const list = things(name).filter((text) => saysMore(text, place))
    .map((text) => (words(text).length > 1 ? text : `${text} ${wider(place)}`));
  return unique(list.length ? list : [trimmed(name) || short(place)]).slice(0, 5);
}
