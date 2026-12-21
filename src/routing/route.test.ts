import { expect, test } from 'bun:test';

import { Page } from '../database/index.ts';
import { integer, object } from '../schema/index.ts';
import { created, type Method, pageOf, PageQuery, Reply, type Route, successStatus } from './route.ts';

const User = object({ id: integer() });

test('created answers 201 with the path of the resource', () => {
  expect(created('/v1/users/1', 'Ada')).toEqual(
    new Reply('Ada', { status: 201, headers: { Location: '/v1/users/1' } }),
  );
});

test('a page shows and describes its rows', () => {
  const row = { id: 1, password: 'secret' };
  const page = new Page([row], { page: 1, per_page: 20, total: 1, last_page: 1 });

  expect(pageOf(User).shape(page)).toEqual([{ id: 1 }]);
  expect(pageOf(User).jsonSchema()).toEqual({ type: 'array', items: User.jsonSchema() });
});

test('a page asked without a query is the first one', () => {
  expect(PageQuery.check({})).toEqual({ value: { page: 1, per_page: 20 } });
});

test('a creation answers 201, a route without a value 204, any other 200', () => {
  const statusOf = (method: Method, contract: Route['contract']): number =>
    successStatus({ method, contract, path: '/', handle: String });

  expect([statusOf('POST', { returns: User }), statusOf('DELETE', {}), statusOf('GET', { returns: User })]).toEqual([
    201, 204, 200,
  ]);
});
