// What the travellers think (specs/0009, SHOW-8 and SHOW-9).
import type { Feedback } from './types.ts';

export const REACTIONS = { love: 'Love it', unsure: 'Not sure', change: 'Change it' } as const;

const sameVoice = (a: Feedback, b: Feedback) => a.traveller === b.traveller && a.on.kind === b.on.kind && a.on.id === b.on.id;

/** Feedback as it is shown: a traveller's latest reaction to something stands, and every note is kept. */
export function shownFeedback(items: Feedback[]): Feedback[] {
  return items
    .map((item, i) => (item.reaction && items.slice(i + 1).some((later) => later.reaction && sameVoice(item, later)) ? { ...item, reaction: undefined } : item))
    .filter((item) => item.reaction || item.note);
}
