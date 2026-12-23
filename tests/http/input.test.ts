import { expect, test } from 'bun:test';
import { z } from 'zod';

import { BodyReader, QueryReader, readPage } from '../../src/http/input.ts';
import type { Problem } from '../../src/problem/index.ts';

function posted(body: string | FormData): Request {
  const headers = typeof body === 'string' ? { 'Content-Type': 'application/json' } : {};

  return new Request('http://localhost/', { method: 'POST', body, headers });
}

test('a query is read by its types, and refused with every wrong field', async () => {
  const query = new QueryReader(z.object({ rank: z.int().max(5), tag: z.array(z.string()).optional() }));

  expect(await query.read(new URL('http://localhost/?rank=2&tag=a&tag=b&other=1'))).toEqual({
    rank: 2,
    tag: ['a', 'b'],
  });
  expect(await query.read(new URL('http://localhost/?rank=2&tag='))).toEqual({ rank: 2 });
  await expect(query.read(new URL('http://localhost/?rank=9'))).rejects.toMatchObject({ status: 422 });
});

test('a query that is no object is refused with the route', () => {
  const declare = (): unknown => new QueryReader(z.string());

  expect(declare).toThrow('must be an object');
});

test('a body is JSON, or a form when it has a file', async () => {
  const form = new FormData();

  form.append('photo', new File(['abc'], 'a.png'));

  const body = new BodyReader(z.object({ name: z.string().min(1) }));

  expect(await body.read(posted('{"name":"Ada"}'))).toEqual({ name: 'Ada' });
  await expect(body.read(posted('{"name":""}'))).rejects.toMatchObject({ status: 422 });
  expect(await new BodyReader(z.object({ photo: z.file() })).read(posted(form))).toMatchObject({ photo: { size: 3 } });
  await expect(new BodyReader(z.object({ photo: z.file() })).read(posted('{}'))).rejects.toMatchObject({ status: 415 });
});

test('a page has bounds', async () => {
  expect(await readPage(new URL('http://localhost/?page=2&per_page=5'))).toEqual({ number: 2, size: 5 });
  await expect(readPage(new URL('http://localhost/?page=0'))).rejects.toMatchObject({ status: 400 });
});

test('a NUL character is refused with its field, wherever it is', async () => {
  const body = new BodyReader(z.object({ lines: z.array(z.object({ name: z.string() })) }));
  const query = new QueryReader(z.object({ q: z.string() }));

  const refused = (await body
    .read(posted('{"lines":[{"name":"a\\u0000b"}]}'))
    .catch((error: unknown) => error)) as Problem;

  expect(refused.document()).toMatchObject({
    status: 422,
    errors: { 'lines.0.name': ['The lines.0.name field must not contain the NUL character.'] },
  });
  await expect(query.read(new URL('http://localhost/?q=a%00'))).rejects.toMatchObject({ status: 422 });
});
