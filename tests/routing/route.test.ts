import { expect, test } from 'bun:test';
import { z } from 'zod';

import { created, type Method, Reply, type Route, successStatus } from '../../src/routing/route.ts';

const User = z.object({ id: z.int() });

test('created answers 201 with the path of the resource', () => {
  expect(created('/v1/users/1', 'Ada')).toEqual(
    new Reply('Ada', { status: 201, headers: { Location: '/v1/users/1' } }),
  );
});

test('a creation answers 201, a route without a value 204, any other 200', () => {
  const statusOf = (method: Method, contract: Route['contract']): number =>
    successStatus({ method, contract, path: '/', handle: String });

  expect([statusOf('POST', { returns: User }), statusOf('DELETE', {}), statusOf('GET', { returns: User })]).toEqual([
    201, 204, 200,
  ]);
});
