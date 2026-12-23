import { expect, mock, test } from 'bun:test';

import { readJson } from '../../src/http/body.ts';

function post(body: string | Uint8Array<ArrayBuffer> | ReadableStream | null, type?: string): Request {
  const request = new Request('http://localhost/', { method: 'POST', body });

  request.headers.delete('Content-Type');
  if (type !== undefined) request.headers.set('Content-Type', type);

  return request;
}

test.each(['application/json', 'Application/JSON; charset=utf-8', 'application/merge-patch+json'])(
  'a body of type %s is read',
  async (type) => {
    expect(await readJson(post('{"name":"Ada"}', type))).toEqual({ name: 'Ada' });
  },
);

test('an empty body is an empty object, with a type or without one', async () => {
  expect([await readJson(post(null)), await readJson(post(' ', 'application/json'))]).toEqual([{}, {}]);
});

test.each([
  ['a form', post('{}', 'application/x-www-form-urlencoded'), 415],
  ['an empty form', post('', 'text/plain'), 415],
  ['a body without a type', post('{}'), 415],
  ['a type that only looks like JSON', post('{}', 'application/jsonp'), 415],
  ['a body cut short', post('{"name":', 'application/json'), 400],
  ['a body that is not UTF-8', post(new Uint8Array([0x22, 0xff, 0x22]), 'application/json'), 400],
  ['a body beyond 1 MB', post(`"${'a'.repeat(1 << 20)}"`, 'application/json'), 413],
])('%s is refused', async (_case, request, status) => {
  await expect(readJson(request)).rejects.toMatchObject({ status });
});

test('a body of exactly 1 MB is read', async () => {
  expect(await readJson(post(`"${'a'.repeat((1 << 20) - 2)}"`, 'application/json'))).toHaveLength((1 << 20) - 2);
});

test('a body too large stops being read', async () => {
  const pull = mock((controller: ReadableStreamDefaultController<Uint8Array>) => {
    controller.enqueue(new Uint8Array(1 << 18));
  });

  await expect(readJson(post(new ReadableStream({ pull }), 'application/json'))).rejects.toMatchObject({
    status: 413,
  });
  expect(pull.mock.calls.length).toBeLessThan(10);
});
