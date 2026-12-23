import { expect, test } from 'bun:test';
import { z } from 'zod';

import { RouteBuilder } from '../../src/routing/builder.ts';
import { pageOf } from '../../src/routing/output.ts';
import { type AnyContext, created, type Middleware } from '../../src/routing/route.ts';

const first: Middleware = (_exchange, next) => next();
const second: Middleware = (_exchange, next) => next();
const guard = { authenticate: (): { readonly account: number } => ({ account: 7 }) };
const address = { method: 'PATCH', path: '/users/{id:int}' } as const;
const [query, body] = [z.object({ sort: z.string() }), z.object({ name: z.string() })];

function builder(): RouteBuilder<{ params: { id: number } }> {
  return new RouteBuilder(address, { use: [first] });
}

test('each call adds a part of the contract', () => {
  const declared = builder().summary('Change').query(query).body(body).returns(body).requireSession(guard);

  const route = declared.use(second).mcp();

  expect(route.handle((context) => context.body)).toMatchObject({
    ...address,
    contract: {
      summary: 'Change',
      query,
      body,
      returns: body,
      session: guard,
      mcp: true,
      use: [first, second],
    },
  });
});

test('the calls type what the handler receives', () => {
  const route = builder()
    .query(query)
    .requireSession(guard)
    .returns(z.string())
    .handle((given) => given.query.sort + String(given.params.id + given.session.account));
  const context = { params: { id: 1 }, query: { sort: 'id' }, session: { account: 7 } };

  expect(route.handle(context as never as AnyContext)).toBe('id8');
});

test('a route that returns a page reads it', () => {
  const route = builder()
    .returns(pageOf(z.string()))
    .handle(({ page }) => new Response(String(page.size)));

  expect(route.handle({ page: { number: 1, size: 5 } } as never)).toBeInstanceOf(Response);
});

test('a route that creates answers 201', () => {
  const { contract } = builder()
    .creates(body)
    .handle(() => created({ name: 'Ada' }, 1));

  expect(contract).toMatchObject({ returns: body, status: 201 });
});

test('a contract that several routes share stays as it is', () => {
  const shared = builder().summary('Show');
  const routes = [shared.mcp().handle(() => undefined), shared.handle(() => undefined)];

  expect(routes.map(({ contract }) => contract.mcp)).toEqual([true, undefined]);
});

test('a route may take a larger body', () => {
  const { contract } = builder()
    .body(body)
    .maxBody(1 << 20)
    .handle(() => undefined);

  expect(contract.maxBody).toBe(1 << 20);
});
