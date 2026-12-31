import { expect, test } from 'vitest';
import { shownFeedback } from '../../src/core/feedback.ts';
import type { Feedback } from '../../src/core/types.ts';

const item = (id: string, traveller: string, extra: Partial<Feedback>): Feedback => ({ id, traveller, on: { kind: 'place', id: 'p1' }, at: '', ...extra });

test('SHOW-9: the latest reaction of each traveller stands, and every note is kept', () => {
  const shown = shownFeedback([
    item('f1', 'Traveller A', { reaction: 'love' }),
    item('f2', 'Traveller B', { reaction: 'unsure', note: 'Long way' }),
    item('f3', 'Traveller B', { reaction: 'change' }),
    item('f4', 'Traveller B', { note: 'Or one night less' }),
    item('f5', 'Traveller B', { reaction: 'love', on: { kind: 'trip' } }),
  ]);
  expect(shown.map((f) => [f.id, f.reaction, f.note])).toEqual([
    ['f1', 'love', undefined],
    ['f2', undefined, 'Long way'],
    ['f3', 'change', undefined],
    ['f4', undefined, 'Or one night less'],
    ['f5', 'love', undefined],
  ]);
});
