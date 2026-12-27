import type { AsyncLocalStorage } from 'node:async_hooks';

import { NotFoundError, RefusedError } from '../domain/index.ts';
import { BrokenRule } from '../problem/index.ts';
import type { DatabaseDriver, Listener } from './driver.ts';
import { ConflictError } from './errors.ts';

/** What uses the connection of a transaction, such as the calls of an ORM. */
export type LentWork<C, R> = (connection: C) => Promise<R>;

/** What gives connections to the transactions. */
export interface Lender {
  /** The loan of the transaction that runs: the pool has it `take` the connection that it gives. */
  readonly loans?: AsyncLocalStorage<Loan>;
}

const methodsOfTransaction: ReadonlySet<unknown> = new Set([
  'beginTransaction',
  'commit',
  'rollback',
  'release',
  'end',
  'destroy',
]);

// A savepoint is inside the transaction: going back to one does not end it.
const boundary = /^\s*(begin|start\s+transaction|commit|end|abort|rollback(?!\s+((work|transaction)\s+)?to\b))\b/i;

// `pg` takes the text of a query as `text`, and `mysql2` as `sql`, or both as it is.
interface Statement {
  readonly text?: string;
  readonly sql?: string;
}

function isBoundary([query]: readonly unknown[]): boolean {
  const statement: Statement = typeof query === 'string' ? { sql: query } : (query as Statement);
  const { text = '', sql = text } = statement;

  return boundary.test(sql);
}

// A `begin` of the ORM would store on MySQL what the transaction wrote before it, and its `commit` would do so on both.
function checkCall(method: string | symbol, inputs: readonly unknown[]): void {
  const isQuery = method === 'query' || method === 'execute';

  if (methodsOfTransaction.has(method) || (isQuery && isBoundary(inputs))) {
    throw new BrokenRule('Orbel starts and ends the transaction of a lent connection: use database.transaction.');
  }
}

/** The connection itself, whose methods first ask `check` whether they may still run. */
function guard<C extends object>(connection: C, check: () => void): C {
  const get = (owner: C, name: string | symbol): unknown => {
    const member: unknown = Reflect.get(owner, name, owner);
    const call = (...inputs: readonly unknown[]): unknown => {
      check();
      checkCall(name, inputs);

      const answer: unknown = Reflect.apply(member as () => unknown, owner, inputs);

      // The same connection of `mysql2`, with promises.
      return name === 'promise' ? guard(answer as object, check) : answer;
    };

    return typeof member === 'function' ? call : member;
  };

  return new Proxy(connection, { get });
}

/** The connection of a transaction, that its work may lend. */
export class Loan {
  /** The errors of the database that a work on the lent connection ended with. */
  readonly failures: Error[] = [];
  #connection: object | undefined;
  #isOver = false;

  /** Whether the work of the transaction has ended. */
  get isOver(): boolean {
    return this.#isOver;
  }

  /** Keeps the first connection: it is the one of the transaction, whose work may then take others from the pool. */
  take(connection: object): void {
    this.#connection ??= connection;
  }

  /** Runs the work of the transaction. */
  async hold<R>(work: () => Promise<R>): Promise<R> {
    try {
      return await work();
    } finally {
      this.#isOver = true;
    }
  }

  /** Lends the connection for a work. Whoever keeps it after that is refused: the pool gives it to other requests. */
  async lend<C extends object, R>(work: LentWork<C, R>): Promise<R> {
    const turn = { isOver: false };
    const check = (): void => {
      if (turn.isOver || this.#isOver) {
        throw new BrokenRule('This connection went back to its transaction: ask for it again, and await its queries.');
      }
    };

    try {
      return await work(guard(this.#connection as C, check));
    } finally {
      turn.isOver = true;
    }
  }
}

/** Runs a transaction whose work may borrow its connection, when the driver lends it. */
export function withLoan<R>(
  { loans }: Lender,
  work: () => Promise<R>,
  transaction: (work: () => Promise<R>) => Promise<R>,
): Promise<R> {
  const loan = new Loan();
  const run = (): Promise<R> => transaction(() => loan.hold(work));

  return loans === undefined ? run() : loans.run(loan, run);
}

/** The errors of the database that the transaction that runs met on its lent connection. */
export function lentFailures({ loans }: Lender): readonly Error[] {
  return loans?.getStore()?.failures ?? [];
}

function openLoan({ loans }: Lender, { name }: DatabaseDriver): Loan {
  if (loans === undefined) {
    throw new TypeError(`The driver of ${name} lends no connection: PostgreSQL and MySQL do.`);
  }

  const loan = loans.getStore();

  if (loan === undefined || loan.isOver) {
    throw new BrokenRule('No transaction is open: ask for its connection inside database.transaction(...).');
  }

  return loan;
}

// How many causes of an error are read: one may name itself.
const deepest = 3;

function withCauses(error: unknown, depth = deepest): readonly Error[] {
  return error instanceof Error && depth >= 0 ? [error, ...withCauses(error.cause, depth - 1)] : [];
}

function isKnown(error: Error, { isConflict, outageOf, isReadOnly }: DatabaseDriver): boolean {
  return isConflict(error) || outageOf(error) !== undefined || isReadOnly?.(error) === true;
}

/** The error of the driver that an ORM wrapped, if the database refused a write or did not answer. */
function failureIn(error: unknown, driver: DatabaseDriver): Error | undefined {
  // The project has already said what this one means.
  if (error instanceof RefusedError || error instanceof NotFoundError) {
    return undefined;
  }

  return withCauses(error).find((cause) => isKnown(cause, driver));
}

interface Terms {
  readonly lender: Lender;
  readonly driver: DatabaseDriver;
  readonly hear: Listener['hear'];
}

/**
 * Lends the connection of the transaction that runs. A duplicate and a database that does not answer end the work with
 * the errors that a table gives, whatever the ORM wrapped them in.
 */
export async function lend<C extends object, R>(work: LentWork<C, R>, { lender, driver, hear }: Terms): Promise<R> {
  const loan = openLoan(lender, driver);

  try {
    return await loan.lend(work);
  } catch (error) {
    const failure = failureIn(error, driver);

    if (failure === undefined) {
      throw error;
    }

    hear(failure);
    loan.failures.push(failure);

    throw driver.isConflict(failure) ? new ConflictError(failure) : failure;
  }
}
