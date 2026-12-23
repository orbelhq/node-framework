import { expect, test } from 'bun:test';
import { z } from 'zod';

import { created, operationName, type Route, successStatus } from '../../src/routing/route.ts';

const User = z.object({ id: z.int() });

test('a new resource is named by its id, or by what its path says', () => {
  expect(created({ id: 7 })).toMatchObject({ value: { id: 7 }, place: 7 });
  expect(created('Ada', 'ada')).toMatchObject({ value: 'Ada', place: 'ada' });
  expect(created('Ada', { location: '/a' })).toMatchObject({ place: { location: '/a' } });
});

test('a route answers the status of its contract, 204 without a value, or 200', () => {
  const statusOf = (contract: Route['contract']): number =>
    successStatus({ method: 'POST', contract, path: '/', handle: String });

  expect([statusOf({ returns: User, status: 201 }), statusOf({}), statusOf({ returns: User })]).toEqual([
    201, 204, 200,
  ]);
});

test('an operation is named by its method and its path', () => {
  expect(operationName({ method: 'GET', path: '/v1/product-lines/{id:int}' })).toBe('get_v1_product_lines_id');
});
