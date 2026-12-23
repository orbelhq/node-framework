import type { Config } from '../config/index.ts';
import { NotFoundError, RefusedError } from '../domain/index.ts';
import { Problem } from '../problem/index.ts';
import type { Exchange } from '../routing/index.ts';
import { TakenError } from '../store/index.ts';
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

function toProblem(error: unknown, debug: boolean): Problem {
  return error instanceof Problem ? error : (refusalProblem(error) ?? internalProblem(error, debug));
}

/** Answers an error. One that is no answer to the client is logged, and shown in debug only. */
export function answerError({ logger, debug }: Config, { request, url, id }: Exchange, error: unknown): Response {
  const problem = toProblem(error, debug);

  if (problem.status >= 500 && problem.cause !== undefined) {
    logger.error('internal error', { error: problem.cause, method: request.method, path: url.pathname, id });
  }

  return problemResponse(problem);
}
