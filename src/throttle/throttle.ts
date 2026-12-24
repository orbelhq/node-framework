import { hash, randomBytes } from 'node:crypto';
import { isIPv6 } from 'node:net';

import { appendHeaders, type HeaderValues } from '../headers/index.ts';
import { Problem } from '../problem/index.ts';
import type { Exchange, Middleware, Next } from '../routing/index.ts';

/** How many requests each client may send in a window of time. */
export interface ThrottleOptions {
  readonly requests: number;
  /** The length of the window, in seconds. */
  readonly seconds: number;
  /** Where the requests are counted: each limit has its own, and two that share one would add up their requests. */
  readonly counter?: RateCounter;
}

// Beyond this many clients in a window, the new ones go to a table of a fixed size, 4 MiB: a flood of addresses cannot
// fill the memory.
const mostClients = 100_000;
const rows = [0, 1, 2, 3];
const columns = 1 << 18;

/** The /64 network of an IPv6 address, the smallest block a provider gives: a client moves freely inside it. */
function networkOf(address: string): string {
  const [head = '', tail = ''] = address.replace(/%.*$/, '').split('::');
  const [first, last] = [head, tail].map((groups) => groups.split(':').filter(Boolean)) as [string[], string[]];
  const zeros = Array<string>(Math.max(0, 8 - first.length - last.length)).fill('0');

  return [...first, ...zeros, ...last]
    .slice(0, 4)
    .map((group) => Number.parseInt(group, 16).toString(16))
    .join(':');
}

/**
 * Counts the requests of the clients of one limit. The memory of the process is the default; several instances of an
 * API share a store, such as Redis.
 */
export interface RateCounter {
  /**
   * Adds a request to the count of a client, and gives it. A count ends at `until`, in seconds since 1970: another
   * `until` is another count. Two requests at once must both count. The request answers `503` when this fails, takes
   * more than 5 seconds, or gives anything else than a whole number from 1: a store that is down lifts no limit.
   */
  hit(client: string, until: number): number | Promise<number>;
}

/**
 * Counts any number of clients in a fixed memory (a count-min sketch). A client has a cell in each row, that it may
 * share, and its count is the lowest of them: it is never less than its requests, and more only when others share all
 * of its cells, as happens beyond a million clients in a window. The salt keeps an attacker from choosing them.
 */
class Sketch {
  readonly #salt = randomBytes(16).toString('hex');
  readonly #cells = new Uint32Array(rows.length * columns);

  hit(client: string): number {
    const digest = hash('sha256', this.#salt + client, 'buffer');
    const cells = rows.map((row) => row * columns + (digest.readUInt32LE(row * 4) % columns));
    const count = Math.min(...cells.map((cell) => Number(this.#cells[cell]))) + 1;

    for (const cell of cells) {
      this.#cells[cell] = Math.max(Number(this.#cells[cell]), count);
    }

    return count;
  }
}

/** Counts the requests of each client in the current window only. */
class MemoryCounter implements RateCounter {
  readonly #counts = new Map<string, number>();
  #others: Sketch | undefined;
  #until = 0;

  hit(client: string, until: number): number {
    if (until !== this.#until) {
      this.#counts.clear();
      this.#others = undefined;
      this.#until = until;
    }

    return this.#isCounted(client) ? this.#increment(client) : (this.#others ??= new Sketch()).hit(client);
  }

  #isCounted(client: string): boolean {
    return this.#counts.size < mostClients || this.#counts.has(client);
  }

  #increment(key: string): number {
    const count = (this.#counts.get(key) ?? 0) + 1;

    this.#counts.set(key, count);

    return count;
  }
}

// In milliseconds, as long as a request waits for a connection to the database.
const patience = 5000;

function isCount(value: unknown): boolean {
  return Number.isSafeInteger(value) && Number(value) > 0;
}

/** The count that a counter gives in time. Throws a `503` when it gives none: the limit holds without it. */
async function countOf(hit: () => number | Promise<number>): Promise<number> {
  const { promise: late, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    reject(new Error('throttle: the counter did not answer in time.'));
  }, patience);

  try {
    const count = await Promise.race([hit(), late]);

    if (!isCount(count)) {
      throw new TypeError(`throttle: the counter gave ${String(count)}, and not a whole number from 1.`);
    }

    return count;
  } catch (cause) {
    throw new Problem(503, 'The API is busy. Try again in a moment.', { cause, headers: { 'Retry-After': '1' } });
  } finally {
    clearTimeout(timer);
  }
}

class Throttle {
  readonly #options: Required<ThrottleOptions>;

  constructor(options: ThrottleOptions) {
    this.#options = { counter: new MemoryCounter(), ...options };
  }

  async answer({ address }: Exchange, next: Next): Promise<Response> {
    const { requests, seconds, counter } = this.#options;
    const now = Math.floor(Date.now() / 1000);
    const left = seconds - (now % seconds);
    const client = isIPv6(address) ? networkOf(address) : address;
    const count = await countOf(() => counter.hit(client, now + left));
    const limits = this.#limits(Math.max(0, requests - count), left);

    if (count > requests) {
      const headers = { ...limits, 'Retry-After': String(left) };

      throw new Problem(429, `Retry in ${String(left)} seconds.`, { headers });
    }

    return withLimits(await next(), limits);
  }

  // The limit, `"60-per-60s";q=60;w=60`, and what is left of it until the end of its window, `"60-per-60s";a=59;w=42`.
  #limits(available: number, left: number): Limits {
    const [requests, seconds] = [String(this.#options.requests), String(this.#options.seconds)];
    const policy = `"${requests}-per-${seconds}s"`;

    return {
      'RateLimit-Policy': `${policy};q=${requests};w=${seconds}`,
      RateLimit: `${policy};a=${String(available)};w=${String(left)}`,
    };
  }
}

/** The headers of a limit (draft-ietf-httpapi-ratelimit-headers-12). */
interface Limits extends HeaderValues {
  readonly 'RateLimit-Policy': string;
  readonly RateLimit: string;
}

// The limit of a sign-in, inside the one of the API, is listed beside it. The same policy is never listed twice.
function withLimits(response: Response, limits: Limits): Response {
  const listed = response.headers.get('RateLimit-Policy')?.split(', ') ?? [];

  return listed.includes(limits['RateLimit-Policy']) ? response : appendHeaders(response, limits);
}

/**
 * Limits each client, by IP address, to a number of requests per window: `throttle({ requests: 60, seconds: 60 })`.
 * Beyond, it answers `429` with `Retry-After`. Every response carries the limit in `RateLimit-Policy`, and what is left
 * of it in `RateLimit`. The counts live in the memory of the process, exact for one
 * instance of the API, unless `counter` is a store that the instances share.
 */
export function throttle(options: ThrottleOptions): Middleware {
  if (![options.requests, options.seconds].every(isCount)) {
    throw new RangeError('throttle: requests and seconds are whole numbers from 1.');
  }

  const limit = new Throttle(options);

  return (exchange, next) => limit.answer(exchange, next);
}
