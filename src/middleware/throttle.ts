import { isIPv6 } from 'node:net';

import { type HeaderValues, setHeaders } from '../headers/index.ts';
import { Problem } from '../problem/index.ts';
import type { Exchange, Middleware, Next } from '../routing/index.ts';

/** How many requests each client may send in a window of time. */
export interface ThrottleOptions {
  readonly requests: number;
  /** The length of the window, in seconds. */
  readonly seconds: number;
  /** Where the requests are counted: each limit has its own. */
  readonly counter?: RateCounter;
}

// Beyond this many clients in a window, the new ones share one count: a flood of addresses cannot fill the memory.
const mostClients = 100_000;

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
   * `until` is another count. Two requests at once must both count.
   */
  hit(client: string, until: number): number | Promise<number>;
}

/** Counts the requests of each client in the current window only. */
class MemoryCounter implements RateCounter {
  readonly #counts = new Map<string, number>();
  #until = 0;

  hit(client: string, until: number): number {
    if (until !== this.#until) {
      this.#counts.clear();
      this.#until = until;
    }

    return this.#increment(this.#isCounted(client) ? client : 'others');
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

class Throttle {
  readonly #options: Required<ThrottleOptions>;

  constructor(options: ThrottleOptions) {
    this.#options = { counter: new MemoryCounter(), ...options };
  }

  async answer({ address }: Exchange, next: Next): Promise<Response> {
    const { requests, seconds, counter } = this.#options;
    const now = Math.floor(Date.now() / 1000);
    const left = seconds - (now % seconds);
    const count = await counter.hit(isIPv6(address) ? networkOf(address) : address, now + left);
    const reset = String(left);
    const limits = {
      'RateLimit-Limit': String(requests),
      'RateLimit-Remaining': String(Math.max(0, requests - count)),
      'RateLimit-Reset': reset,
    };

    if (count > requests) {
      throw new Problem(429, `Retry in ${reset} seconds.`, { headers: { ...limits, 'Retry-After': reset } });
    }

    return withLimits(await next(), limits);
  }
}

// The limit of a route is closer to what the client called than the one around it: its headers stay.
function withLimits(response: Response, limits: HeaderValues): Response {
  return response.headers.has('RateLimit-Limit') ? response : setHeaders(response, limits);
}

function isCount(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

/**
 * Limits each client, by IP address, to a number of requests per window: `throttle({ requests: 60, seconds: 60 })`.
 * Beyond, it answers `429` with `Retry-After`. The counts live in the memory of the process, exact for one
 * instance of the API, unless `counter` is a store that the instances share.
 */
export function throttle(options: ThrottleOptions): Middleware {
  if (![options.requests, options.seconds].every(isCount)) {
    throw new RangeError('throttle: requests and seconds are whole numbers from 1.');
  }

  const limit = new Throttle(options);

  return (exchange, next) => limit.answer(exchange, next);
}
