import type { Config } from '../config/index.ts';
import type { Access, Database, Origin, Outage } from '../database/index.ts';
import type { Logger } from '../log/index.ts';
import { NotFoundError, RefusedError } from '../domain/index.ts';
import { Problem } from '../problem/index.ts';
import type { Exchange } from '../routing/index.ts';
import { TakenError } from '../data/index.ts';
import { logIds } from './headers.ts';
import { problemResponse } from './reply.ts';

/** The `422` of an input, with the sentences of each field. */
export function invalid(errors: Readonly<Record<string, readonly string[]>>): Problem {
  return new Problem(422, 'The request is invalid.', { extensions: { errors } });
}

// The errors of a business rule and of the storage that a client may know, by class. A handler lets them through.
function refusalProblem(error: unknown): Problem | undefined {
  if (error instanceof TakenError) {
    return invalid({ [error.field]: [error.message] });
  }

  if (error instanceof NotFoundError) {
    return new Problem(404, error.message);
  }

  return error instanceof RefusedError ? new Problem(409, error.message) : undefined;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function internalProblem(error: unknown, debug: boolean): Problem {
  return new Problem(500, debug ? messageOf(error) : '', { cause: error });
}

const outages: Readonly<Record<Outage, readonly [detail: string, headers: Readonly<Record<string, string>>]>> = {
  busy: ['The API is busy. Try again in a moment.', { 'Retry-After': '1' }],
  // Without `Retry-After`: a client that sends its POST again could make the change twice.
  lost: ['The API lost its connection to the data. Read what is stored before you send a change again.', {}],
};

/** An outage that the log tells with its database. */
class DatabaseProblem extends Problem {
  readonly origin: Origin | undefined;

  constructor(outage: Outage, cause: unknown, origin: Origin | undefined) {
    const [detail, headers] = outages[outage];

    super(503, detail, { cause, headers });
    this.origin = origin;
  }
}

function originOf(problem: Problem): Readonly<{ database?: Origin }> {
  return problem instanceof DatabaseProblem && problem.origin !== undefined ? { database: problem.origin } : {};
}

/** The `503` of a query that the database could not answer, any other error as it is. */
export function outageProblem(database: Database, error: unknown): unknown {
  const outage = database.outageOf(error);

  return outage === undefined ? error : new DatabaseProblem(outage, error, database.originOf(error));
}

const accessMessages: Readonly<Record<Access, string>> = {
  read_only: 'the database only reads',
  read_write: 'the database takes writes again',
};

/** Warns that the database stops, or starts again, to take writes. */
export function logAccess(logger: Logger, access: Access): void {
  logger.warn(accessMessages[access], { database: access });
}

function toProblem(error: unknown, debug: boolean): Problem {
  if (!(error instanceof Problem)) {
    return refusalProblem(error) ?? internalProblem(error, debug);
  }

  // A 405 without the methods of its path is a fault of the code (RFC 9110 §15.5.6).
  if (error.status === 405 && !new Headers(error.headers).has('Allow')) {
    return internalProblem(new Error("A 405 names the methods of its path: { headers: { Allow: 'GET' } }."), debug);
  }

  return error;
}

// The status that the log shows for a request whose client left before its answer, as proxies write it.
const clientClosedRequest = 499;

// The code is wrong whether the client stays or leaves.
function isBug(error: unknown): boolean {
  return error instanceof TypeError || error instanceof ReferenceError;
}

// Once the client left, a failure is no error of the server, unless the code is wrong.
function answerFault({ logger }: Config, exchange: Exchange, problem: Problem): Response {
  const { request, url, id } = exchange;
  const { cause: error, status } = problem;
  const fields = { error, ...originOf(problem), method: request.method, path: url.pathname, ...logIds(exchange) };

  if (request.signal.aborted && !isBug(error)) {
    logger.debug('request cancelled', { status: clientClosedRequest, ...fields });

    return new Response(null, { status: clientClosedRequest });
  }

  // An outage passes, and a bug stays until the code changes.
  logger.error(status === 500 ? 'internal error' : 'outage', { status, ...fields });

  return problemResponse(problem, id);
}

/** Answers an error. One that is no answer to the client is logged, and shown in debug only. */
export function answerError(config: Config, exchange: Exchange, error: unknown): Response {
  const problem = toProblem(error, config.debug);

  return problem.status >= 500 && problem.cause !== undefined
    ? answerFault(config, exchange, problem)
    : problemResponse(problem, exchange.id);
}
