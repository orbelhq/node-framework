import type { Config } from '../config/index.ts';
import { Problem } from '../problem/index.ts';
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

/** `/ready`: a load balancer sends requests to an instance only while what it needs, such as its storage, answers. */
export async function readiness(config: Config, exchange: Exchange, ping: () => Promise<void>): Promise<Response> {
  try {
    await ping();
  } catch (cause) {
    return answerError(config, exchange, new Problem(503, 'What the API needs does not answer.', { cause }));
  }

  return healthy();
}
