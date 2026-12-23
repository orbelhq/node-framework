import { expect, test } from 'bun:test';

import { checkTag, entityTag, matchesWeakly, versionTag } from '../../src/http/etag.ts';

test('a tag changes with the body', () => {
  expect(entityTag('a')).toMatch(/^"[\w-]{22}"$/);
  expect([entityTag('a') === entityTag('a'), entityTag('a') === entityTag('b')]).toEqual([true, false]);
});

test.each([
  ['"a"', true],
  ['"b", W/"a"', true],
  ['"a-gzip"', true],
  ['"x,y", "a"', true],
  ['*', true],
  ['"b"', false],
  ['a', false],
  [null, false],
])('If-None-Match: %s matches "a": %p', (header, matched) => {
  expect(matchesWeakly(header, '"a"')).toBe(matched);
});

test.each([
  {},
  { 'If-Match': '"a"' },
  { 'If-Match': '"b", "a"' },
  { 'If-Match': '"a-gzip"' },
  { 'If-Match': '*' },
  { 'If-None-Match': '"b"' },
])('%j lets the change through', (headers) => {
  const check = (): void => {
    checkTag(new Headers(headers), '"a"');
  };

  expect(check).not.toThrow();
});

test.each([
  [{ 'If-Match': '"b"' }, 'If-Match does not name'],
  [{ 'If-Match': 'W/"a"' }, 'If-Match does not name'],
  [{ 'If-Match': '' }, 'If-Match does not name'],
  [{ 'If-None-Match': '*' }, 'If-None-Match names'],
])('%j refuses the change', (headers, message) => {
  const check = (): void => {
    checkTag(new Headers(headers), '"a"');
  };

  expect(check).toThrow(message);
});

test('a version is a strong tag', () => {
  expect([versionTag(3), versionTag('a,b')]).toEqual(['"3"', '"a,b"']);
});

test.each(['a b', 'a"b', 'a\nb', 'é'])('%j is no version', (version) => {
  expect(() => versionTag(version)).toThrow('A version is printable ASCII');
});
