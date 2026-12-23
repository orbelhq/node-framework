import { expect, test } from 'bun:test';

import { keptResponse, keptText } from '../../src/idempotency/kept.ts';

test('an answer is given again as it was, with each of its cookies and bytes that are no text', async () => {
  const headers: [string, string][] = [
    ['Set-Cookie', 'a=1'],
    ['Set-Cookie', 'b=2'],
    ['X-Cost', '3'],
  ];
  const answer = keptResponse(await keptText(new Response(new Uint8Array([0, 255]), { status: 201, headers })));

  expect([answer.status, answer.headers.get('X-Cost'), answer.headers.getSetCookie()]).toEqual([
    201,
    '3',
    ['a=1', 'b=2'],
  ]);
  expect(new Uint8Array(await answer.arrayBuffer())).toEqual(new Uint8Array([0, 255]));
});

test('an answer without a body stays without one', async () => {
  expect(keptResponse(await keptText(new Response(null, { status: 204 }))).body).toBeNull();
});
