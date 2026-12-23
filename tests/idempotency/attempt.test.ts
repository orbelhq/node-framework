import { expect, test } from 'bun:test';

import { type Attempt, attemptOf, checkKey } from '../../src/idempotency/attempt.ts';

interface Sent {
  readonly url?: string;
  readonly method?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string | FormData;
  readonly session?: unknown;
}

function attempt({ url = '/orders', method = 'POST', headers, body = '{}', session }: Sent): Promise<Attempt> {
  const request = new Request(`http://localhost${url}`, {
    method,
    headers: { 'Idempotency-Key': 'a', ...headers },
    body,
  });

  return attemptOf({ request, url: new URL(request.url), id: '', address: '', params: {}, session }, request.clone());
}

test.each([
  ['the same request', {}, true],
  ['the key in quotes, as the draft writes it', { headers: { 'Idempotency-Key': '"a"' } }, true],
  ['another key', { headers: { 'Idempotency-Key': 'b' } }, false],
  ['another method', { method: 'PATCH' }, false],
  ['another path', { url: '/carts' }, false],
  ['another client', { headers: { Authorization: 'Bearer b' } }, false],
  ['a session', { session: { account: '1' } }, false],
])('%s has the row of the first: %p', async (_case, sent, isSame) => {
  const first = await attempt({});
  const second = await attempt(sent);

  expect(second.id === first.id).toBe(isSame);
  expect(second.owner).not.toBe(first.owner);
});

test('a key belongs to the account of the session, whatever its token', async () => {
  const [first, renewed, other] = await Promise.all([
    attempt({ session: { account: '1' }, headers: { Authorization: 'Bearer a' } }),
    attempt({ session: { account: '1' }, headers: { Authorization: 'Bearer b' } }),
    attempt({ session: { account: '2' } }),
  ]);

  expect([renewed.id === first.id, other.id === first.id]).toEqual([true, false]);
  await expect(attempt({ session: { user: 1 } })).rejects.toThrow('has an account, a text');
});

test.each([
  ['the same body', {}, true],
  ['another body', { body: '[]' }, false],
  ['another query', { url: '/orders?dry=1' }, false],
  ['another version', { headers: { 'Accept-Version': '2' } }, false],
])('%s asks for the same: %p', async (_case, sent, isSame) => {
  expect((await attempt(sent)).fingerprint === (await attempt({})).fingerprint).toBe(isSame);
});

function form(title: string, content: string): FormData {
  const body = new FormData();

  body.append('title', title);
  body.append('photo', new File([content], 'a.txt'));

  return body;
}

test('a form is the same whatever its boundary, and not with another field or file', async () => {
  const first = await attempt({ body: form('a', 'image') });
  const others = await Promise.all(
    [form('a', 'image'), form('b', 'image'), form('a', 'other')].map((body) => attempt({ body })),
  );

  expect(others.map(({ fingerprint }) => fingerprint === first.fingerprint)).toEqual([true, false, false]);
});

const idempotent = { method: 'POST', path: '/orders', contract: { idempotent: true } } as const;

test.each(['', '"', '"a', 'a b', 'a"b', 'a'.repeat(256)])('the key %j is refused', (key) => {
  const headers = { 'Idempotency-Key': key };

  expect(() => {
    checkKey(idempotent, new Request('http://localhost/orders', { headers }));
  }).toThrow('Send an Idempotency-Key');
});

test('a route that is not idempotent needs no key', () => {
  expect(() => {
    checkKey({ ...idempotent, contract: {} }, new Request('http://localhost/orders'));
  }).not.toThrow();
});
