import { expect, test } from 'bun:test';

import type { Middleware, Route } from './route.ts';
import { Router } from './router.ts';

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
  router.get('/users', {}, nothing);
  router.post('/users', {}, nothing);
  router.put('/users/{id}', {}, nothing);
  router.patch('/users/{id}', {}, nothing);
  router.delete('/users/{id}', {}, nothing);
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

function declareGroup(router: Router): void {
  router.group('/teams/{team_id}', [second], declareMember);
}

function declareMember(team: Router<'/teams/{team_id}'>): void {
  team.get('/members/{id}', { summary: 'Show a member', use: [third] }, ({ params }) => {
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
    admin.get('/stats', {}, nothing);
  });

  expect(routes[0]).toMatchObject({ path: '/admin/stats', contract: { use: [] } });
});
