import { expect, test } from 'vitest';
import { linePath } from '../../src/present/map.ts';

test('SHOW-3: a line is cut where it leaves the picture, and picks up again where it returns', () => {
  expect(linePath([[10, 10], [50, 10]], 100, 0)).toBe('M10.0 10.0L50.0 10.0');
  expect(linePath([[50, 10], [100_000, 10]], 100, 0)).toBe('M50.0 10.0L100.0 10.0');
  expect(linePath([[50, 10], [150, 10], [150, 20], [50, 20]], 100, 0)).toBe('M50.0 10.0L100.0 10.0M100.0 20.0L50.0 20.0');
  expect(linePath([[-500, -500], [-400, 900]], 100, 0)).toBe('');
});
