import { expect, test } from 'bun:test';

import { readJson } from '../../src/http/body.ts';

function post(body: string | Uint8Array<ArrayBuffer> | ReadableStream | null, type?: string): Request {
  const request = new Request('http://localhost/', { method: 'POST', body, duplex: 'half' });

  request.headers.delete('Content-Type');
  if (type !== undefined) request.headers.set('Content-Type', type);

  return request;
}

/** Objects and arrays inside one another, on this many levels. */
function nested(levels: number): string {
  return Array.from({ length: levels }).reduce<string>((inner, _, level) => {
    return level % 2 === 0 ? `[${inner}]` : `{"a":${inner}}`;
  }, '1');
}

test.each(['application/json', 'Application/JSON; charset=utf-8', 'application/vnd.shop+json'])(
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
  ['a body in Latin-1', post('{}', 'application/json; charset=ISO-8859-1'), 415],
  ['a merge patch', post('{}', 'application/merge-patch+json'), 415],
  ['a JSON patch', post('[]', 'application/json-patch+json'), 415],
  ['a body cut short', post('{"name":', 'application/json'), 400],
  ['a body that is not UTF-8', post(new Uint8Array([0x22, 0xff, 0x22]), 'application/json'), 400],
  ['half a character', post('{"name":"\\ud800"}', 'application/json'), 400],
  ['a body beyond 128 KiB', post(`"${'a'.repeat(128 << 10)}"`, 'application/json'), 413],
  ['a body of 33 levels', post(nested(33), 'application/json'), 400],
])('%s is refused', async (_case, request, status) => {
  await expect(readJson(request)).rejects.toMatchObject({ status });
});

test('a body of exactly 128 KiB is read, and of 32 levels', async () => {
  const largest = 128 << 10;

  expect(await readJson(post(`"${'a'.repeat(largest - 2)}"`, 'application/json'))).toHaveLength(largest - 2);
  expect(JSON.stringify(await readJson(post(nested(32), 'application/json')))).toBe(nested(32));
});

test('a pair of halves is a character', async () => {
  expect(await readJson(post('"\\ud83d\\ude00"', 'application/json'))).toBe('\u{1f600}');
});

test('a route may take a body of another size', async () => {
  expect(await readJson(post('"12345678"', 'application/json'), 10)).toBe('12345678');
  await expect(readJson(post('"123456789"', 'application/json'), 10)).rejects.toMatchObject({
    message: 'The request body is larger than 10 bytes.',
  });
});

test.each(['utf-8', '"UTF-8"', 'us-ascii', 'utf-8; profile="a; charset=latin1"'])('%s is read', async (charset) => {
  expect(await readJson(post('{"a":1}', `application/json; charset=${charset}`))).toEqual({ a: 1 });
});

test('a body too large stops being read', async () => {
  let pulls = 0;
  const pull = (controller: ReadableStreamDefaultController<Uint8Array>): void => {
    pulls += 1;
    controller.enqueue(new Uint8Array(1 << 18));
  };

  await expect(readJson(post(new ReadableStream({ pull }), 'application/json'))).rejects.toMatchObject({
    status: 413,
  });
  expect(pulls).toBeLessThan(10);
});

test('a PATCH of another type names the one that it takes', async () => {
  const request = new Request('http://localhost/', { method: 'PATCH', body: 'a' });

  await expect(readJson(request)).rejects.toMatchObject({ headers: { 'Accept-Patch': 'application/json' } });
});

test.each([
  ['identity', 200],
  ['gzip', 415],
])('a body in the coding %s answers %d', async (coding, status) => {
  const request = post('{}', 'application/json');

  request.headers.set('Content-Encoding', coding);

  const read = readJson(request).then(
    () => 200,
    (error: unknown) => error,
  );
  const refusal = expect.objectContaining({ status, headers: { 'Accept-Encoding': 'identity' } }) as unknown;

  expect(await read).toEqual(status === 200 ? status : refusal);
});
