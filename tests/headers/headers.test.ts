import { expect, test } from 'bun:test';

import { setHeaders } from '../../src/headers/headers.ts';

test('the headers replace those of the response, which is returned', () => {
  const response = new Response(null, { headers: { ETag: '"old"', Vary: 'Origin' } });
  const changed = setHeaders(response, { ETag: '"new"' });

  expect(changed).toBe(response);
  expect([changed.headers.get('ETag'), changed.headers.get('Vary')]).toEqual(['"new"', 'Origin']);
});
