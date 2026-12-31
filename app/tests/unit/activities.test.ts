import { expect, test } from 'vitest';
import { dayWords, stopActivities } from '../../src/core/activities.ts';

const stop = (nights: number, activities: { name: string; days: number; day?: number }[]) => ({ place: 'x', nights, nightly_rate: null, activities });

test('LIST-2: the words say how many days are free, full or over', () => {
  const words = (nights: number, days: number) => dayWords(nights, stopActivities(stop(nights, [{ name: 'a', days }]))!);
  expect(words(3, 2.5)).toBe('2.5 of 3 days planned, 0.5 days free');
  expect(words(2, 2)).toBe('2 of 2 days planned, full');
  expect(words(1, 2.5)).toBe('2.5 of 1 day planned, 1.5 days over');
  expect(stopActivities(stop(3, []))).toBeNull();
});

test('LIST-3: activities with a day come first and a day filled beyond 1 day is marked', () => {
  const result = stopActivities(stop(3, [{ name: 'loose', days: 1 }, { name: 'long', days: 2, day: 2 }, { name: 'game', days: 0.5, day: 2 }]))!;
  expect(result.list.map((a) => a.name)).toEqual(['long', 'game', 'loose']);
  expect(result.full_days).toEqual([2]);
});

test('LIST-8: planned days that include an estimate start with ~', () => {
  const result = stopActivities({ place: 'x', nights: 2, nightly_rate: null, activities: [{ name: 'a', days: 1, provenance: { days: { basis: 'estimate' } } }] })!;
  expect(dayWords(2, result)).toBe('~1 of 2 days planned, ~1 day free');
});
