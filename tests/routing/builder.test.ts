import { expect, test } from 'bun:test';
import { z } from 'zod';

import { RouteBuilder } from '../../src/routing/builder.ts';
import type { AnyContext, Middleware, Route } from '../../src/routing/route.ts';

type Declared = Pick<Route, 'contract' | 'handle'>;

const first: Middleware = (_exchange, next) => next();
const second: Middleware = (_exchange, next) => next();
const guard = { authenticate: (): { readonly account: number } => ({ account: 7 }) };

function builderOf(declared: Declared[]): RouteBuilder<'/users/{id}'> {
  return new RouteBuilder({ use: [first] }, (route) => declared.push(route));
}

const [query, body] = [z.object({ sort: z.string() }), z.object({ name: z.string() })];

test('each call adds a part of the contract', () => {
  const declared: Declared[] = [];
  const route = builderOf(declared).summary('Change').query(query).body(body).returns(body);

  expect(declared).toEqual([]);
  route
    .requireSession(guard)
    .use(second)
    .mcp()
    .handle((context) => context.body);

  expect(declared.map(({ contract }) => contract)).toEqual([
    { summary: 'Change', query, body, returns: body, session: guard, mcp: true, use: [first, second] },
  ]);
});

test('the calls type what the handler receives', () => {
  const declared: Declared[] = [];
  const route = builderOf(declared).query(query).requireSession(guard).returns(z.string());
  const context = { params: { id: 1 }, query: { sort: 'id' }, session: { account: 7 } };

  route.handle((given) => given.query.sort + String(given.params.id + given.session.account));

  expect(declared[0]?.handle(context as never as AnyContext)).toBe('id8');
});

test('a contract that several routes share stays as it is', () => {
  const declared: Declared[] = [];
  const shared = builderOf(declared).summary('Show');

  shared.mcp().handle(() => undefined);
  shared.handle(() => undefined);

  expect(declared.map(({ contract }) => contract.mcp)).toEqual([true, undefined]);
});
