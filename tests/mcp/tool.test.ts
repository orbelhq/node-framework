import { expect, test } from 'bun:test';
import { z } from 'zod';

import { type Contract, pageOf, type Route } from '../../src/routing/index.ts';
import { ArgumentError, Tool } from '../../src/mcp/tool.ts';

const User = z.object({ id: z.int(), name: z.string() });
const query = z.object({ q: z.string().optional() });
const body = User.pick({ name: true });

function toolOf(route: string, contract: Contract = {}): Tool {
  const [method, path] = route.split(' ') as [Route['method'], string];

  return new Tool({ method, path, contract, handle: String });
}

const origin = new Request('http://localhost:8000/mcp', {
  method: 'POST',
  headers: { Authorization: 'Bearer a', 'If-Match': '"a"', 'Accept-Encoding': 'gzip', 'Content-Length': '999' },
});

test('a tool shows its path, its query and its body as one object', () => {
  const contract = { summary: 'Change', query, body };
  const tool = toolOf('PUT /v1/users/{id:int}/tags/{slug}', contract);

  expect(tool.describe()).toEqual({
    name: 'put_v1_users_id_tags_slug',
    description: 'Change',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer', minimum: 0 },
        slug: { type: 'string' },
        q: { type: 'string' },
        name: { type: 'string' },
      },
      required: ['id', 'slug', 'name'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  });
});

test('a tool that lists takes a page', () => {
  expect(toolOf('GET /v1/users', { returns: pageOf(User) }).describe()).toMatchObject({
    description: 'GET /v1/users',
    inputSchema: { properties: { page: {}, per_page: {} }, required: [] },
    annotations: { readOnlyHint: true },
  });
});

test('a call becomes the request of its route, with the credentials of the client', async () => {
  const contract = {
    query: z.object({ tag: z.array(z.string()), rank: z.int() }),
    body: z.object({ name: z.string() }),
  };
  const given = { slug: 'a/é?', tag: ['b', 'c&d'], rank: 2, name: 'Ada', other: 1 };
  const request = toolOf('POST /v1/x/{slug}', contract).toRequest(origin, given);

  expect([request.method, request.url]).toEqual([
    'POST',
    'http://localhost:8000/v1/x/a%2F%C3%A9%3F?tag=b&tag=c%26d&rank=2',
  ]);
  expect(await request.json()).toEqual({ name: 'Ada' });
  expect(
    ['Authorization', 'If-Match', 'Accept-Encoding', 'Content-Length'].map((name) => request.headers.get(name)),
  ).toEqual(['Bearer a', null, null, null]);
});

test('a route without a body sends none', () => {
  expect(toolOf('GET /v1/users/{id:int}').toRequest(origin, { id: 7 }).body).toBeNull();
});

test.each([
  ['/a/{id:int}', { id: '7' }, 'id must be a whole number'],
  ['/a/{id:int}', { id: -1 }, 'id must be a whole number'],
  ['/a/{slug}', {}, 'slug must be a text'],
  ['/a/{key:uuid}', { key: '' }, 'key must be a UUID'],
  ['/a/{slug}', { slug: '' }, 'slug must be a text'],
  ['/a/{slug}', { slug: '.' }, 'slug must be a text'],
  ['/a/{slug}', { slug: '..' }, 'slug must be a text'],
])('%s refuses %j', (path, given, message) => {
  const call = (): Request => toolOf(`GET ${path}`).toRequest(origin, given);

  expect(call).toThrow(ArgumentError);
  expect(call).toThrow(message);
});

test.each([
  ['a file', { body: z.object({ photo: z.file() }) }, 'needs a body that is an object'],
  ['a list', { body: z.array(User) }, 'needs a body that is an object'],
  ['a name taken by the path', { body: User }, 'two arguments of the same name'],
])('a route with %s cannot be a tool', (_case, contract, message) => {
  const declare = (): unknown => toolOf('POST /v1/users/{id:int}', contract).describe();

  expect(declare).toThrow(message);
});
