import { expect, test } from 'bun:test';
import { gunzipSync } from 'node:zlib';

import { compress } from './compress.ts';

const text = 'a long text '.repeat(200);
const json = { 'Content-Type': 'application/json', 'Content-Length': String(text.length), ETag: '"a"' };

async function answer(sent: Record<string, string>, response: Response): Promise<Response> {
  const request = new Request('http://localhost/');

  // A Request refuses the headers that only a browser sets, unless they are added to it.
  Object.entries(sent).forEach(([name, value]) => {
    request.headers.set(name, value);
  });

  return compress()({ request, url: new URL(request.url), id: 'a', address: '' }, () => Promise.resolve(response));
}

function encodingOf({ headers }: Response): readonly (string | null)[] {
  return ['Content-Encoding', 'Vary', 'ETag'].map((name) => headers.get(name));
}

test('a long text is compressed, with a tag of its own', async () => {
  const response = await answer({ 'Accept-Encoding': 'br, gzip' }, new Response(text, { status: 201, headers: json }));
  const bytes = await response.arrayBuffer();

  expect([response.status, ...encodingOf(response)]).toEqual([201, 'gzip', 'Accept-Encoding', '"a-gzip"']);
  expect(response.headers.get('Content-Length')).toBe(String(bytes.byteLength));
  expect(gunzipSync(bytes).toString()).toBe(text);
});

test.each([
  ['gzip', 'gzip'],
  ['GZIP;q=0.5', 'gzip'],
  ['*', 'gzip'],
  ['gzip;q=0, *', null],
  ['gzip; q=0.00', null],
  ['br, x-gzip2', null],
  ['', null],
])('Accept-Encoding: %s gives %p', async (accepted, encoding) => {
  const response = await answer({ 'Accept-Encoding': accepted }, new Response(text, { headers: json }));

  expect(response.headers.get('Content-Encoding')).toBe(encoding);
  expect(response.headers.get('Vary')).toBe('Accept-Encoding');
});

test('a response without a tag gets none', async () => {
  const headers = { 'Content-Type': 'text/csv', 'Content-Length': String(text.length) };

  expect(encodingOf(await answer({ 'Accept-Encoding': 'gzip' }, new Response(text, { headers })))).toEqual([
    'gzip',
    'Accept-Encoding',
    null,
  ]);
});

test.each([
  ['an image', { 'Content-Type': 'image/png' }, [null, null, '"a"']],
  ['a short text', { 'Content-Length': '1023' }, [null, 'Accept-Encoding', '"a"']],
  ['an encoded text', { 'Content-Encoding': 'br' }, ['br', 'Accept-Encoding', '"a"']],
])('%s stays as it is', async (_name, more, expected) => {
  const response = new Response(text, { headers: { ...json, ...more } });

  expect(encodingOf(await answer({ 'Accept-Encoding': 'gzip' }, response))).toEqual(expected);
});

test('a stream is sent as it comes', async () => {
  const response = new Response(new Blob([text]).stream(), { headers: { 'Content-Type': 'text/plain' } });

  expect(await answer({ 'Accept-Encoding': 'gzip' }, response)).toBe(response);
});

test.each([
  ['"a-gzip"', '"a-gzip"'],
  ['"a"', '"a"'],
])('a 304 to %s names it', async (held, tag) => {
  const response = await answer(
    { 'If-None-Match': held },
    new Response(null, { status: 304, headers: { ETag: '"a"' } }),
  );

  expect(encodingOf(response)).toEqual([null, 'Accept-Encoding', tag]);
});
