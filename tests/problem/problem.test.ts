import { expect, test } from 'bun:test';

import { PreconditionFailed, PreconditionRequired, Problem } from '../../src/problem/problem.ts';

test('a problem is the document of RFC 9457', () => {
  expect(JSON.stringify(new Problem(409, 'Already paid.').document())).toBe(
    '{"type":"about:blank","title":"Conflict","status":409,"detail":"Already paid."}',
  );
});

test('a problem without a detail leaves it out', () => {
  expect(JSON.stringify(new Problem(404).document())).toBe('{"type":"about:blank","title":"Not Found","status":404}');
});

test.each([
  [413, 'Content Too Large'],
  [422, 'Unprocessable Content'],
  [799, 'Error'],
])('the title of %d is %s', (status, title) => {
  expect(new Problem(status).document()['title']).toBe(title);
});

test('an extension adds a member and never replaces a standard one', () => {
  const problem = new Problem(409, 'Taken.', { extensions: { field: 'slug', status: 200 } });

  expect(problem.document()).toMatchObject({ field: 'slug', status: 409 });
});

test('a problem keeps its headers and its cause out of the document', () => {
  const cause = new Error('secret');
  const problem = new Problem(503, 'Later.', { headers: { 'Retry-After': '60' }, cause });

  expect([problem.headers, problem.cause]).toEqual([{ 'Retry-After': '60' }, cause]);
  expect(JSON.stringify(problem.document())).not.toContain('secret');
  expect(new Problem(500).headers).toEqual({});
});

test('a problem may name its occurrence, and a precondition has a class of its own', () => {
  expect(new Problem(409, '', { instance: '/orders/7' }).document()['instance']).toBe('/orders/7');
  expect([new PreconditionFailed('Old.'), new PreconditionRequired('None.')].map(({ status }) => status)).toEqual([
    412, 428,
  ]);
});

test('a problem may have a type and a title of its own', () => {
  const type = 'https://example.com/problems/order-closed';

  expect(new Problem(409, 'Closed.', { type, title: 'The order is closed' }).document()).toMatchObject({
    type,
    title: 'The order is closed',
    status: 409,
  });
});
