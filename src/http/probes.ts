import type { Config } from '../config/index.ts';
import type { Access } from '../database/index.ts';
import { inTime, Problem } from '../problem/index.ts';
import type { Exchange } from '../routing/index.ts';
import { answerError } from './failure.ts';
import { uncached } from './reply.ts';

/** Whether a request only reads: what the framework answers itself takes no other. */
export function isRead({ method }: Request): boolean {
  return method === 'GET' || method === 'HEAD';
}

/** `/health`: the process answers. */
export function healthy(): Response {
  return uncached({ data: { status: 'ok' } });
}

/**
 * What tells whether an instance is ready. The probes that come together share one check: they never add up on what the
 * API needs. One that hangs is given up after 5 seconds, and the next probe starts another.
 */
export class Readiness {
  readonly #open: () => Promise<void>;
  #running: Promise<void> | undefined;

  constructor(open: () => Promise<void>) {
    this.#open = open;
  }

  /** Throws when what the API needs does not answer in time. */
  check(): Promise<void> {
    return (this.#running ??= this.#run());
  }

  async #run(): Promise<void> {
    try {
      await inTime(this.#open, 'What the API needs');
    } finally {
      this.#running = undefined;
    }
  }
}

/**
 * `/ready`: a load balancer sends requests to an instance only while what it needs, such as its storage, answers. A
 * database that only reads still does, and the answer says so: the other routes go on.
 */
export async function readiness(
  config: Config,
  exchange: Exchange,
  ping: () => Promise<Access | undefined>,
): Promise<Response> {
  try {
    const access = await ping();

    return uncached({ data: { status: 'ok', ...(access === 'read_only' && { database: access }) } });
  } catch (cause) {
    return answerError(config, exchange, new Problem(503, 'What the API needs does not answer.', { cause }));
  }
}
