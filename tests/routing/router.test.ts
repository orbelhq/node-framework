import { expect, test } from 'bun:test';
import { z } from 'zod';

import type { Context, Middleware, Route } from '../../src/routing/route.ts';
import { Router } from '../../src/routing/router.ts';

const first: Middleware = (_exchange, next) => next();
const second: Middleware = (_exchange, next) => next();
const third: Middleware = (_exchange, next) => next();
const nothing = (): void => undefined;

function declared(declare: (router: Router) => void): readonly Route[] {
  const routes: Route[] = [];

  declare(new Router('', { add: (route) => routes.push(route), use: [first] }));

  return routes;
}

function declareEach(router: Router): void {
  router.get('/users').handle(nothing);
  router.post('/users').handle(nothing);
  router.put('/users/{id}').handle(nothing);
  router.patch('/users/{id}').handle(nothing);
  router.delete('/users/{id}').handle(nothing);
}

test('each function declares its method', () => {
  expect(declared(declareEach).map(({ method, path }) => `${method} ${path}`)).toEqual([
    'GET /users',
    'POST /users',
    'PUT /users/{id}',
    'PATCH /users/{id}',
    'DELETE /users/{id}',
  ]);
});

const guarded = { authenticate: (): { readonly account: number } => ({ account: 7 }) };
const show = ({ params }: Context<{ readonly id: number }>): number => params.id;

test('a handler written apart answers a route, whatever else its contract gives', () => {
  const routes = declared((router) => {
    router.get('/users/{id}').requireSession(guarded).returns(z.int()).handle(show);
  });

  expect(routes.map(({ path }) => path)).toEqual(['/users/{id}']);
});

function declareGroup(router: Router): void {
  router.group('/teams/{team_id}', [second], declareMember);
}

function declareMember(team: Router<'/teams/{team_id}'>): void {
  team
    .get('/members/{id}')
    .summary('Show a member')
    .use(third)
    .handle(({ params }) => {
      expect(params.team_id + params.id).toBe(3);
    });
}

test('a group adds its prefix, its parameters and its middlewares', () => {
  const [route] = declared(declareGroup);

  expect(route).toMatchObject({
    path: '/teams/{team_id}/members/{id}',
    contract: { summary: 'Show a member', use: [first, second, third] },
  });
  route?.handle({ params: { team_id: 1, id: 2 } } as never);
});

test('a router may have no middleware', () => {
  const routes: Route[] = [];

  new Router('', { add: (route) => routes.push(route) }).group('/admin', [], (admin) => {
    admin.get('/stats').handle(nothing);
  });

  expect(routes[0]).toMatchObject({ path: '/admin/stats', contract: { use: [] } });
});
