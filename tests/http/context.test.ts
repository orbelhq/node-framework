import { expect, test } from 'bun:test';
import { z } from 'zod';

import { Problem } from '../../src/problem/index.ts';
import { type AnyContext, pageOf, type Route } from '../../src/routing/index.ts';
import { ContextReader } from '../../src/http/context.ts';

const User = z.object({ id: z.int(), name: z.string() });

function read(contract: Route['contract'], path: string, init: RequestInit = {}): Promise<AnyContext> {
  const request = new Request(`http://localhost${path}`, init);
  const exchange = { request, url: new URL(request.url), id: 'a', address: '127.0.0.1' };

  return new ContextReader({ method: 'GET', path: '/users', contract, handle: String }).read(exchange, { id: 1 });
}

function sending(body: string): RequestInit {
  return { method: 'POST', body, headers: { 'Content-Type': 'application/json' } };
}

test('a handler gets the input of its contract, validated', async () => {
  const contract = { query: z.object({ rank: z.int().optional() }), body: z.object({ name: z.string() }) };
  const context = await read(contract, '/users?rank=2&x=1', sending('{"name":"Ada","x":1}'));

  expect(context).toMatchObject({ id: 'a', address: '127.0.0.1', params: { id: 1 } });
  expect([context.query, context.body, context.page]).toEqual([{ rank: 2 }, { name: 'Ada' }, undefined]);
});

test('an input that the contract does not declare is not read', async () => {
  const context = await read({}, '/users?page=0', sending('not JSON'));

  expect([context.query, context.body, context.page]).toEqual([undefined, undefined, undefined]);
});

test('a wrong query or body answers 422 with its fields', async () => {
  const fields = z.object({ rank: z.int() });
  const errors = { rank: ['The rank field must be an integer.'] };
  const document = expect.objectContaining({ status: 422, errors }) as unknown;

  await expect(read({ query: fields }, '/users?rank=a').catch(documentOf)).resolves.toEqual(document);
  await expect(read({ body: fields }, '/users', sending('{"rank":"a"}')).catch(documentOf)).resolves.toEqual(document);
});

function documentOf(problem: { document(): unknown }): unknown {
  return problem.document();
}

test('a body of another shape answers 400', async () => {
  await expect(read({ body: User }, '/users', sending('[]'))).rejects.toMatchObject({
    status: 400,
    message: 'The request body must be an object.',
  });
  await expect(read({ body: z.array(User) }, '/users', sending('{}'))).rejects.toMatchObject({
    message: 'The request body must be an array.',
  });
});

test('a route that returns a page reads its position', async () => {
  const contract = { returns: pageOf(User) };

  expect((await read(contract, '/users?page=2&per_page=5')).page).toEqual({ number: 2, size: 5 });
  await expect(read(contract, '/users?per_page=101')).rejects.toMatchObject({
    status: 400,
    message: 'The per_page field must be at most 100.',
  });
});

test('a handler gets the precondition that its route declares', async () => {
  const write = { method: 'PUT', path: '/users', handle: String } as const;
  const request = new Request('http://localhost/users', { method: 'PUT', headers: { 'If-Match': '"3"' } });
  const exchange = { request, url: new URL(request.url), id: 'a', address: '127.0.0.1' };
  const checked = new ContextReader({ ...write, contract: { precondition: 'optional' } });
  const unchecked = new ContextReader({ ...write, contract: {} });

  expect(await checked.read(exchange, {})).toHaveProperty('precondition.version');
  await expect(unchecked.read(exchange, {})).rejects.toMatchObject({ status: 412 });
});

test('a session is asked for before the precondition', async () => {
  const guard = {
    authenticate: () => {
      throw new Problem(401, 'Sign in.');
    },
  };

  await expect(read({ session: guard, precondition: 'required' }, '/users')).rejects.toMatchObject({ status: 401 });
});

test('a form is read with its files', async () => {
  const sent = new FormData();

  sent.append('photo', new File(['abc'], 'a.png'));

  const context = await read({ body: z.object({ photo: z.file() }) }, '/photos', { method: 'POST', body: sent });

  expect(context.body).toMatchObject({ photo: { name: 'a.png', size: 3 } });
});
