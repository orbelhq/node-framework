import type { Config } from '../config/index.ts';
import type { DatabaseDriver, Outage } from '../database/index.ts';
import { NotFoundError, RefusedError } from '../domain/index.ts';
import { Problem } from '../problem/index.ts';
import type { Exchange } from '../routing/index.ts';
import { TakenError } from '../store/index.ts';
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

  return error instanceof NotFoundError ? new Problem(404, error.message) : conflictProblem(error);
}

function conflictProblem(error: unknown): Problem | undefined {
  return error instanceof RefusedError ? new Problem(409, error.message) : undefined;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function internalProblem(error: unknown, debug: boolean): Problem {
  return new Problem(500, debug ? messageOf(error) : '', { cause: error });
}

const outages: Readonly<Record<Outage, (cause: unknown) => Problem>> = {
  busy: (cause) =>
    new Problem(503, 'The API is busy. Try again in a moment.', { cause, headers: { 'Retry-After': '1' } }),
  // Without `Retry-After`: a client that sends its POST again could make the change twice.
  lost: (cause) =>
    new Problem(503, 'The API lost its connection to the data. Read what is stored before you send a change again.', {
      cause,
    }),
};

/** The `503` of a query that the database could not answer, any other error as it is. */
export function outageProblem({ outageOf }: DatabaseDriver, error: unknown): unknown {
  const outage = outageOf(error);

  return outage === undefined ? error : outages[outage](error);
}

// A 405 without the methods of its path is a fault of the code (RFC 9110 §15.5.6).
function isMute({ status, headers }: Problem): boolean {
  return status === 405 && !new Headers(headers).has('Allow');
}

function meantProblem(problem: Problem, debug: boolean): Problem {
  return isMute(problem)
    ? internalProblem(new Error("A 405 names the methods of its path: { headers: { Allow: 'GET' } }."), debug)
    : problem;
}

function toProblem(error: unknown, debug: boolean): Problem {
  return error instanceof Problem
    ? meantProblem(error, debug)
    : (refusalProblem(error) ?? internalProblem(error, debug));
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
  const fields = { error: problem.cause, method: request.method, path: url.pathname, ...logIds(exchange) };

  if (request.signal.aborted && !isBug(problem.cause)) {
    logger.debug('request cancelled', fields);

    return new Response(null, { status: clientClosedRequest });
  }

  logger.error('internal error', fields);

  return problemResponse(problem, id);
}

/** Answers an error. One that is no answer to the client is logged, and shown in debug only. */
export function answerError(config: Config, exchange: Exchange, error: unknown): Response {
  const problem = toProblem(error, config.debug);

  return problem.status >= 500 && problem.cause !== undefined
    ? answerFault(config, exchange, problem)
    : problemResponse(problem, exchange.id);
}
