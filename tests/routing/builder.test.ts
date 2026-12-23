import { expect, test } from 'bun:test';
import { z } from 'zod';

import { RouteBuilder } from '../../src/routing/builder.ts';
import { pageOf } from '../../src/routing/output.ts';
import { accepted, created, type Middleware, type Precondition } from '../../src/routing/route.ts';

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

  expect(route.handle(context as never)).toBe('id8');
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

test('a write may check or require If-Match, and gives the precondition to its handler', () => {
  const read = ({ precondition }: { readonly precondition: Precondition }): void => {
    precondition.version(3);
  };

  expect(builder().precondition().handle(read).contract.precondition).toBe('optional');
  expect(builder().requirePrecondition().handle(read).contract.precondition).toBe('required');
});

test('each header of the success is described', () => {
  const { contract } = builder()
    .header('X-Cost', 'In cents.')
    .header('X-Left', 'What is left.')
    .handle(() => undefined);

  expect(contract.headers).toEqual({ 'X-Cost': 'In cents.', 'X-Left': 'What is left.' });
});

test('a contract that contradicts itself is refused where it is written', () => {
  const read = new RouteBuilder({ method: 'GET', path: '/users' }, {}).precondition();

  expect(() => read.handle(() => undefined)).toThrow('GET /users: only a write checks If-Match.');
  expect(() =>
    builder()
      .requirePrecondition()
      .mcp()
      .handle(() => undefined),
  ).toThrow('an AI agent sends no If-Match');
});

test.each([
  ['PUT', 'only a POST or a PATCH is idempotent by a key'],
  ['POST', 'an AI agent sends no Idempotency-Key'],
] as const)('a %s is not idempotent by a key for an agent: %s', (method, reason) => {
  const write = new RouteBuilder({ method, path: '/users' }, {}).mcp().idempotent();

  expect(() => write.handle(() => undefined)).toThrow(reason);
});

test('the session comes before the keys that belong to its account', () => {
  const keyed = builder().idempotent();

  expect(() => keyed.requireSession(guard)).toThrow('/users/{id:int}: requireSession comes before idempotent');
});

test('a route that accepts work answers 202, and a GET may be kept by its client', () => {
  const accepting = builder()
    .accepts(body)
    .handle(() => accepted({ name: 'Ada' }));
  const read = new RouteBuilder({ method: 'GET', path: '/users' }, {});

  expect(accepting.contract).toMatchObject({ returns: body, status: 202 });
  expect(read.cache(60).handle(() => undefined).contract.cache).toBe(60);
});

test.each([
  ['GET', 0, 'a whole number of seconds, from 1'],
  ['GET', 1.5, 'a whole number of seconds, from 1'],
  ['PUT', 60, 'only the answer of a GET is kept'],
] as const)('a %s is not kept for %d seconds', (method, seconds, reason) => {
  const route = new RouteBuilder({ method, path: '/users' }, {}).cache(seconds);

  expect(() => route.handle(() => undefined)).toThrow(reason);
});
