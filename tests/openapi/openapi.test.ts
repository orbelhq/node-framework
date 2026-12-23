import { expect, test } from 'bun:test';
import { z } from 'zod';

import { pageOf, publicPath, type Route } from '../../src/routing/index.ts';
import { jsonSchemaOf } from '../../src/validation/index.ts';
import { openApiDocument } from '../../src/openapi/openapi.ts';

const User = z.object({ id: z.int(), name: z.string() });
const problem = { $ref: '#/components/responses/Problem' };

function operationOf(route: Omit<Route, 'handle'>): unknown {
  const { paths } = openApiDocument({ title: 'Shop', version: '1.0.0' }, [{ ...route, handle: String }]);

  return (paths as Record<string, Record<string, unknown>>)[publicPath(route.path)]?.[route.method.toLowerCase()];
}

test('the document names the API, and holds the schema of its problems', () => {
  expect(openApiDocument({ title: 'Shop', version: '2.0.0' }, [])).toMatchObject({
    openapi: '3.1.0',
    info: { title: 'Shop', version: '2.0.0' },
    paths: {},
    components: { schemas: { Problem: { required: ['type', 'title', 'status'] }, PageMeta: {} } },
  });
});

test('a list describes its filters, its page and its meta', () => {
  const contract = { summary: 'List the users', query: z.object({ name: z.string() }), returns: pageOf(User) };
  const operation = operationOf({ method: 'GET', path: '/v1/users', contract });

  expect(operation).toMatchObject({
    summary: 'List the users',
    parameters: [
      { name: 'name', in: 'query', required: true },
      { name: 'page', in: 'query', required: false },
      { name: 'per_page', in: 'query', required: false },
    ],
    responses: { 400: problem, 422: problem, default: problem },
  });
  expect(operation).toHaveProperty('responses.200.content.application/json.schema.required', ['data', 'meta']);
});

test('a change describes its path, its body and its value', () => {
  const contract = { body: User.partial(), returns: User };
  const operation = operationOf({ method: 'PATCH', path: '/v1/users/{id:int}/tags/{slug}', contract });

  expect(operation).toMatchObject({
    parameters: [
      { name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 0 } },
      { name: 'slug', in: 'path', required: true, schema: { type: 'string' } },
    ],
    requestBody: { required: true, content: { 'application/json': { schema: jsonSchemaOf(User.partial(), 'input') } } },
    responses: { 200: { description: 'Success' }, 400: problem, 404: problem, 422: problem },
  });
});

test('a form with a file is multipart', () => {
  const body = z.object({ photo: z.file() });
  const operation = operationOf({ method: 'POST', path: '/v1/photos', contract: { body } });

  expect(operation).toHaveProperty(['requestBody', 'content'], {
    'multipart/form-data': { schema: jsonSchemaOf(body, 'input') },
  });
});

test('a route without input nor value answers 204', () => {
  expect(operationOf({ method: 'DELETE', path: '/v1/cart', contract: {} })).toEqual({
    operationId: 'delete_v1_cart',
    responses: { 204: { description: 'Success, without a body' }, default: problem },
  });
});

test('a route with a session asks for its token, and may answer 401', () => {
  const contract = { session: { authenticate: String } };

  expect(operationOf({ method: 'DELETE', path: '/v1/session', contract })).toMatchObject({
    security: [{ Session: [] }],
    responses: { 401: problem },
  });
});

test('the methods of a path are together', () => {
  const route: Route = { method: 'GET', path: '/v1/cart', contract: {}, handle: String };
  const { paths } = openApiDocument({ title: 'Shop', version: '1.0.0' }, [route, { ...route, method: 'PUT' }]);

  expect(paths).toMatchObject({ '/v1/cart': { get: {}, put: {} } });
});

test('a write that requires If-Match says it, and the refusals that follow', () => {
  const contract = { returns: User, precondition: 'required' } as const;

  expect(operationOf({ method: 'PUT', path: '/v1/users/{id:int}', contract })).toMatchObject({
    parameters: [{ name: 'id' }, { name: 'If-Match', in: 'header', required: true }],
    responses: { 200: { headers: { ETag: {} } }, 412: problem, 428: problem },
  });
});

test('an idempotent route says the refusals of its key', () => {
  expect(operationOf({ method: 'POST', path: '/v1/payments', contract: { idempotent: true } })).toMatchObject({
    parameters: [{ name: 'Idempotency-Key', in: 'header', required: true }],
    responses: { 400: problem, 409: problem, 422: problem },
  });
});
