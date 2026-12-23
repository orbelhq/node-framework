import { afterEach, expect, mock, spyOn, test } from 'bun:test';

import { listen, requestOf, send } from '../../src/docs/client.js';

const operation = { method: 'POST', path: '/v1/users/{user_id}/photos/{id}' };

afterEach(() => {
  mock.restore();
});

function filled(...entries: readonly (readonly [string, string | File])[]): FormData {
  const fields = new FormData();

  entries.forEach(([name, value]) => {
    fields.append(name, value);
  });

  return fields;
}

test('the values of the path and of the query are encoded, and an empty one is left out', () => {
  const fields = filled(['path.user_id', '7/8'], ['path.id', '2'], ['query.sort', '-id&'], ['query.name', '']);

  expect(requestOf(operation, fields, '')[0]).toBe('/v1/users/7%2F8/photos/2?sort=-id%26');
  expect(requestOf({ method: 'GET', path: '/v1/users' }, filled(), '')[0]).toBe('/v1/users');
});

test('a JSON body is sent as it is written, with the token', () => {
  const [, { method, body, headers }] = requestOf(operation, filled(['json', '{ "a": 1 }']), 'secret');

  expect([method, body]).toEqual(['POST', '{ "a": 1 }']);
  expect(Object.fromEntries(new Headers(headers).entries())).toEqual({
    accept: 'application/json',
    authorization: 'Bearer secret',
    'content-type': 'application/json',
  });
});

test('a form is sent with its files, and the browser gives its type', () => {
  const photo = new File(['abc'], 'a.png');
  const [, { body, headers }] = requestOf(operation, filled(['form.title', 'a'], ['form.photo', photo]), '');

  expect([(body as FormData).get('title'), (body as FormData).get('photo')]).toEqual(['a', photo]);
  expect(new Headers(headers).has('Content-Type')).toBe(false);
});

test('a request without a body has none', () => {
  expect(requestOf({}, filled(), '')).toMatchObject(['/', { method: 'GET', body: null }]);
});

test.each([
  ['{"data":1}', '{\n  "data": 1\n}'],
  ['plain', 'plain'],
])('the answer %s is shown with its status', async (text, shown) => {
  spyOn(globalThis, 'fetch').mockResolvedValue(new Response(text, { status: 201, statusText: 'Created' }));

  expect(await send('/v1/users', {})).toMatch(new RegExp(`^201 Created in \\d+ ms\n\n${shown}$`));
});

/** What the page gives to the script: a form to submit, and the answer under it. */
function newPage() {
  const answer = { textContent: '' };
  const target = { dataset: { method: 'GET', path: '/v1/users' }, querySelector: () => answer };
  const listeners: Parameters<Parameters<typeof listen>[0]['addEventListener']>[1][] = [];
  const page: Parameters<typeof listen>[0] = {
    addEventListener: (_type, listener) => listeners.push(listener),
    querySelector: () => ({ value: ' ' }),
  };

  return { answer, page, submit: () => listeners[0]?.({ preventDefault: mock(), target }) };
}

test('a form of the page shows its answer under it, or why there is none', async () => {
  const { answer, page, submit } = newPage();

  spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
  listen(page, () => filled());

  const sent = submit();

  expect(answer.textContent).toBe('Sending…');
  await sent;
  expect(answer.textContent).toBe('TypeError: Failed to fetch');
});

test('a header of the form is sent, unless it is left empty', () => {
  const [, { headers }] = requestOf({}, filled(['header.If-Match', '"3"'], ['header.X-None', '']), '');

  expect(Object.fromEntries(new Headers(headers).entries())).toEqual({ accept: 'application/json', 'if-match': '"3"' });
});
