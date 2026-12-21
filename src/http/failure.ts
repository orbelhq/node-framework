import type { Config } from '../config/index.ts';
import { MissingRowError, TakenError } from '../database/index.ts';
import { Problem } from '../problem/index.ts';
import type { Exchange } from '../routing/index.ts';
import { problemResponse } from './reply.ts';

/** The `422` of an input, with the sentences of each field. */
export function invalid(errors: Readonly<Record<string, readonly string[]>>): Problem {
  return new Problem(422, 'The request is invalid.', { extensions: { errors } });
}

// The errors of the database that a client may know, by class. A handler lets them through.
function databaseProblem(error: unknown): Problem | undefined {
  if (error instanceof MissingRowError) {
    return new Problem(404, error.message);
  }

  return error instanceof TakenError ? invalid({ [error.field]: [error.message] }) : undefined;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function internalProblem(error: unknown, debug: boolean): Problem {
  return new Problem(500, debug ? messageOf(error) : '', { cause: error });
}

function toProblem(error: unknown, debug: boolean): Problem {
  return error instanceof Problem ? error : (databaseProblem(error) ?? internalProblem(error, debug));
}

/** Answers an error. One that is no answer to the client is logged, and shown in debug only. */
export function answerError({ logger, debug }: Config, { request, url, id }: Exchange, error: unknown): Response {
  const problem = toProblem(error, debug);

  if (problem.status >= 500 && problem.cause !== undefined) {
    logger.error('internal error', { error: problem.cause, method: request.method, path: url.pathname, id });
  }

  return problemResponse(problem);
}
