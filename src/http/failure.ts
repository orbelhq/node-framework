import type { Config } from '../config/index.ts';
import type { Access, Database, Outage } from '../database/index.ts';
import type { Log, LogFields, Logger, Origin } from '../log/index.ts';
import { NotFoundError, RefusedError } from '../domain/index.ts';
import { BrokenRule, Problem } from '../problem/index.ts';
import type { Exchange } from '../routing/index.ts';
import { TakenError } from '../data/index.ts';
import type { Problems } from './problems.ts';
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

function outageProblem(outage: Outage, cause: unknown): Problem {
  const [detail, headers] = outages[outage];

  return new Problem(503, detail, { cause, headers });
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
    return internalProblem(
      new BrokenRule("A 405 names the methods of its path: { headers: { Allow: 'GET' } }."),
      debug,
    );
  }

  return error;
}

// The status that the log shows for a request whose client left before its answer, as proxies write it.
const clientClosedRequest = 499;

// The code is wrong whether the client stays or leaves.
function isBug(error: unknown): boolean {
  return error instanceof TypeError || error instanceof ReferenceError;
}

/** What the errors of an API are answered with. */
export interface FailureContext {
  readonly config: Pick<Config, 'debug'>;
  readonly database: Database;
  readonly logger: Log;
  readonly problems: Problems;
}

/** The failures of an API: they remember whether an error left code of the project, and answer it. */
export class Failures {
  readonly #context: FailureContext;
  readonly #called = new WeakSet<Error>();

  constructor(context: FailureContext) {
    this.#context = context;
  }

  /** Runs what the core calls: a handler, a middleware, a check. */
  async run<T>(call: () => T | Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      if (error instanceof Error) {
        this.#called.add(error);
      }

      throw error;
    }
  }

  /** Answers an error. One that is no answer to the client is logged, and shown in debug only. */
  answer({ request, id }: Exchange, error: unknown): Response {
    const problem = this.#problemOf(error);

    if (problem.status < 500 || problem.cause === undefined) {
      return problemResponse(problem, id);
    }

    // Once the client left, a failure is no error of the server, unless the code is wrong.
    if (request.signal.aborted && !isBug(problem.cause)) {
      this.#context.logger.write('debug', 'request cancelled', { status: clientClosedRequest, error: problem.cause });

      return new Response(null, { status: clientClosedRequest });
    }

    this.#log(problem, this.#isCalled(error, problem.cause));

    return problemResponse(problem, id);
  }

  /** The `503` of a query that the database could not answer, any other error as its problem. */
  #problemOf(thrown: unknown): Problem {
    const { problems, database, config } = this.#context;
    const known = problems.of(thrown);
    const conflict = database.conflictOf(known);
    const error = conflict ? problems.of(conflict) : known;
    const outage = database.outageOf(error);

    return outage === undefined ? toProblem(error, config.debug) : outageProblem(outage, error);
  }

  #isCalled(...errors: readonly unknown[]): boolean {
    return errors.some((error) => error instanceof Error && this.#called.has(error));
  }

  // An outage passes, and a bug stays until the code changes.
  #log({ status, cause: error }: Problem, isCalled: boolean): void {
    const { logger } = this.#context;

    logger.write('error', status === 500 ? 'internal error' : 'outage', {
      ...{ status, error, origin: this.#originOf(error, isCalled) },
      ...this.#databaseOf(error),
    });
  }

  #originOf(error: unknown, isCalled: boolean): Origin {
    return this.#context.database.outageOf(error) === undefined
      ? this.#context.logger.originOf({ error, isCalled })
      : 'unknown';
  }

  // Which database does not answer: the primary one, or its replica.
  #databaseOf(error: unknown): Readonly<{ fields?: LogFields }> {
    const { database } = this.#context;
    const name = database.outageOf(error) && database.originOf(error);

    return name === undefined ? {} : { fields: { database: name } };
  }
}
