import { afterEach, expect, jest, setSystemTime, test } from 'bun:test';

import type { Problem } from '../../src/problem/index.ts';
import type { Exchange, Middleware } from '../../src/routing/index.ts';
import { type RateCounter, throttle } from '../../src/throttle/throttle.ts';

const request = new Request('http://localhost/');
const start = new Date('2026-12-21T00:00:00Z');

function exchangeOf(address: string): Exchange {
  return { request, url: new URL(request.url), id: 'a', address };
}

function limitsOf({ headers }: Response): string {
  return `${String(headers.get('RateLimit'))} of ${String(headers.get('RateLimit-Policy'))}`;
}

async function hit(limit: Middleware, address: string, response = new Response()): Promise<string> {
  const next = (): Promise<Response> => Promise.resolve(response);
  const answer = Promise.resolve(limit(exchangeOf(address), next));

  return answer.then(limitsOf, (error: unknown) => String((error as Problem).status));
}

test('each client has its own count, which starts again with the window', async () => {
  const limit = throttle({ requests: 2, seconds: 60 });

  setSystemTime(start);
  expect([await hit(limit, '192.0.2.1'), await hit(limit, '192.0.2.1'), await hit(limit, '192.0.2.1')]).toEqual([
    '"2-per-60s";a=1;w=60 of "2-per-60s";q=2;w=60',
    '"2-per-60s";a=0;w=60 of "2-per-60s";q=2;w=60',
    '429',
  ]);
  expect(await hit(limit, '192.0.2.2')).toStartWith('"2-per-60s";a=1;w=60');
  setSystemTime(new Date(start.getTime() + 70_000));
  expect(await hit(limit, '192.0.2.1')).toStartWith('"2-per-60s";a=1;w=50');
  setSystemTime();
});

test('a refused client learns when to come back', async () => {
  const limit = throttle({ requests: 1, seconds: 1 });
  const next = (): Promise<Response> => Promise.resolve(new Response());

  setSystemTime(start);
  await hit(limit, '192.0.2.1');
  await expect(limit(exchangeOf('192.0.2.1'), next)).rejects.toMatchObject({
    status: 429,
    message: 'Retry in 1 seconds.',
    headers: { 'Retry-After': '1', RateLimit: '"1-per-1s";a=0;w=1' },
  });
  setSystemTime();
});

test.each([
  ['2001:db8::1', '2001:db8:0:0:ffff::2', '429'],
  ['2001:db8:0:1::1%eth0', '2001:0db8:0000:0001:a:b:c:d', '429'],
  ['2001:db8::1', '2001:db8:0:1::1', '"1-per-3600s";a=0'],
  ['::1', '::2', '429'],
])('%s, then %s of a limit of one request', async (first, second, expected) => {
  const limit = throttle({ requests: 1, seconds: 3600 });

  await hit(limit, first);

  expect(await hit(limit, second)).toStartWith(expected);
});

function clientsOf(name: string, length: number): readonly string[] {
  return Array.from({ length }, (_, client) => `${name} ${String(client)}`);
}

test('beyond 100,000 clients, each new one still has its own count, until the window ends', async () => {
  const limit = throttle({ requests: 1, seconds: 60 });
  const hitAll = (clients: readonly string[]): Promise<string[]> =>
    Promise.all(clients.map((client) => hit(limit, client)));

  setSystemTime(start);
  await hitAll(clientsOf('client', 150_000));

  const answers = await hitAll(clientsOf('new', 1000));

  // Four cells taken at once by the 50,000 others: about one chance in 1,000.
  expect(answers.filter((answer) => answer === '429').length).toBeLessThan(20);
  expect(await hitAll(['new 1', 'client 5', 'client 149999'])).toEqual(['429', '429', '429']);
  setSystemTime(new Date(start.getTime() + 60_000));
  expect(await hit(limit, 'new 1')).toStartWith('"1-per-60s";a=0');
  setSystemTime();
});

test('the limit of a route is listed beside the one around it, and once', async () => {
  const [inner, outer] = [throttle({ requests: 5, seconds: 60 }), throttle({ requests: 60, seconds: 60 })];
  const response = new Response();

  await hit(inner, '192.0.2.1', response);
  await hit(outer, '192.0.2.1', response);
  await hit(outer, '192.0.2.1', response);

  expect(response.headers.get('RateLimit-Policy')).toBe('"5-per-60s";q=5;w=60, "60-per-60s";q=60;w=60');
  expect(response.headers.get('RateLimit')).toMatch(/^"5-per-60s";a=4;w=\d+, "60-per-60s";a=59;w=\d+$/);
});

test.each([
  { requests: 0, seconds: 60 },
  { requests: 60, seconds: 0.5 },
])('%j is no limit', (options) => {
  const create = (): Middleware => throttle(options);

  expect(create).toThrow('whole numbers from 1');
});

test('several instances share the counter that they are given', async () => {
  const counts: string[] = [];
  const counter = {
    hit: (client: string, until: number): Promise<number> => {
      return Promise.resolve(counts.push(`${client} ${String(until)}`));
    },
  };
  const until = `192.0.2.1 ${String(start.getTime() / 1000 + 60)}`;
  const instances = [throttle({ requests: 1, seconds: 60, counter }), throttle({ requests: 1, seconds: 60, counter })];

  setSystemTime(new Date(start.getTime() + 10_000));

  const answers = await Promise.all(instances.map((limit) => hit(limit, '192.0.2.1')));

  expect(answers).toEqual(['"1-per-60s";a=0;w=50 of "1-per-60s";q=1;w=60', '429']);
  expect(counts).toEqual([until, until]);
  setSystemTime();
});

/** What a request gets from a limit whose counter does this: its status, or the refusal and what caused it. */
async function answerWith(given: RateCounter['hit']): Promise<readonly unknown[]> {
  const limit = throttle({ requests: 5, seconds: 60, counter: { hit: given } });
  const answer = Promise.resolve(limit(exchangeOf('192.0.2.1'), () => Promise.resolve(new Response())));

  return answer.then(
    ({ status }) => [status],
    (error: unknown) => {
      const { status, headers, cause } = error as Problem;

      return [status, headers, String(cause)];
    },
  );
}

const soon = { 'Retry-After': '1' };

test.each([Number.NaN, undefined, null, -1, 0, 0.5, Infinity, '3', 2 ** 53])(
  'a count of %p is refused',
  async (count) => {
    const cause = `BrokenRule: throttle: the counter gave ${String(count)}, and not a whole number from 1.`;

    expect(await answerWith(() => count as number)).toEqual([503, soon, cause]);
  },
);

test('a counter that fails, at once or later, refuses the request', async () => {
  const down = new Error('the store is down');
  const failAtOnce = (): never => {
    throw down;
  };
  const failLater = (): Promise<number> => Promise.reject(down);

  expect(await answerWith(failAtOnce)).toEqual([503, soon, 'Error: the store is down']);
  expect(await answerWith(failLater)).toEqual([503, soon, 'Error: the store is down']);
});

test('a counter that does not answer refuses the request after 5 seconds, and what it says later is lost', async () => {
  const counting = Promise.withResolvers<number>();

  jest.useFakeTimers();

  const answering = answerWith(() => counting.promise);

  jest.advanceTimersByTime(4999);
  expect(jest.getTimerCount()).toBe(1);
  jest.advanceTimersByTime(1);
  counting.reject(new Error('too late'));
  expect(await answering).toEqual([503, soon, 'TimeoutError: throttle: the counter did not answer in time.']);
});

test('a counter that answers leaves no timer behind, nor does one that fails', async () => {
  jest.useFakeTimers();

  expect(await answerWith(() => Promise.resolve(1))).toEqual([200]);
  await answerWith(() => Promise.reject(new Error('down')));
  expect(jest.getTimerCount()).toBe(0);
});

afterEach(() => {
  jest.useRealTimers();
});
