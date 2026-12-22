import { expect, test } from 'bun:test';

import { gzipTag, resourceTag } from '../../src/headers/tags.ts';

test('the tag of a compressed body differs, and leads back to the resource', () => {
  expect(gzipTag('"a"')).toBe('"a-gzip"');
  expect([gzipTag('"a"'), 'W/"a-gzip"', '"a"', '*'].map(resourceTag)).toEqual(['"a"', 'W/"a"', '"a"', '*']);
});
