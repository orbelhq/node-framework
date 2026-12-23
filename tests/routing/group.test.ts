import { expect, test } from 'bun:test';
import { z } from 'zod';

import { flatten, route } from '../../src/routing/group.ts';
import type { ById, Context, Middleware } from '../../src/routing/route.ts';

const first: Middleware = (_exchange, next) => next();
const second: Middleware = (_exchange, next) => next();
const third: Middleware = (_exchange, next) => next();
const nothing = (): void => undefined;
const guarded = { authenticate: (): { readonly account: number } => ({ account: 7 }) };

test('each function gives a route of its method', () => {
  const routes = [
    route.get('/users').handle(nothing),
    route.post('/users').handle(nothing),
    route.put('/users/{id:int}').handle(nothing),
    route.patch('/users/{id:int}').handle(nothing),
    route.delete('/users/{id:int}').handle(nothing),
  ];

  expect(routes.map(({ method, path }) => `${method} ${path}`)).toEqual([
    'GET /users',
    'POST /users',
    'PUT /users/{id:int}',
    'PATCH /users/{id:int}',
    'DELETE /users/{id:int}',
  ]);
});

test('a handler written apart answers a route, whatever else its contract gives', () => {
  const show = ({ params }: Context<{ params: ById }>): number => params.id;

  expect(route.get('/users/{id:int}').requireSession(guarded).returns(z.int()).handle(show).path).toBe(
    '/users/{id:int}',
  );
});

test('a group gives its prefix, its parameters, its session and its middlewares', () => {
  const team = route.group('/teams/{team_id:int}').requireSession(guarded).use(second);
  const routes = team.routes((members) => [
    members
      .group('/members')
      .get('/{id:int}')
      .use(third)
      .returns(z.int())
      .handle(({ params, session }) => params.team_id + params.id + session.account),
  ]);
  const [member] = flatten([routes], '/v1', [first]);

  expect(member).toMatchObject({
    path: '/v1/teams/{team_id:int}/members/{id:int}',
    contract: { session: guarded, use: [first, second, third] },
  });
  expect(member?.handle({ params: { team_id: 1, id: 2 }, session: { account: 7 } } as never)).toBe(10);
});

test('a route may have no middleware', () => {
  expect(flatten([route.get('/stats').handle(nothing)], '', [])).toMatchObject([
    { path: '/stats', contract: { use: [] } },
  ]);
});
