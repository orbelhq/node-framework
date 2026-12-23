import { expect, test } from 'bun:test';

import { appendHeaders, setHeaders } from '../../src/headers/headers.ts';

test('the headers replace those of the response, which is returned', () => {
  const response = new Response(null, { headers: { ETag: '"old"', Vary: 'Origin' } });
  const changed = setHeaders(response, { ETag: '"new"' });

  expect(changed).toBe(response);
  expect([changed.headers.get('ETag'), changed.headers.get('Vary')]).toEqual(['"new"', 'Origin']);
});

test('a value is added beside those of a list', () => {
  const response = new Response(null, { headers: { Vary: 'Origin' } });

  expect(appendHeaders(response, { Vary: 'Accept', Link: '</a>' })).toBe(response);
  expect([response.headers.get('Vary'), response.headers.get('Link')]).toEqual(['Origin, Accept', '</a>']);
});
