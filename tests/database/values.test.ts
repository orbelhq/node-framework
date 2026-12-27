import { expect, test } from 'bun:test';

import { instantOf } from '../../src/database/values.ts';

test.each([
  ['2026-01-01 10:00:00', '2026-01-01T10:00:00.000Z'],
  ['2026-01-01 10:00:00+02', '2026-01-01T08:00:00.000Z'],
  ['2026-01-01 10:00:00.5+02:00', '2026-01-01T08:00:00.500Z'],
  ['2026-01-01T10:00:00Z', '2026-01-01T10:00:00.000Z'],
  ['infinity', 'infinity'],
  ['0000-00-00 00:00:00', '0000-00-00 00:00:00'],
])('the time %s is %s', (text, instant) => {
  expect(instantOf(text)).toBe(instant);
});
