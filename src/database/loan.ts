import type { AsyncLocalStorage } from 'node:async_hooks';

import { BrokenRule } from '../problem/index.ts';
import { causesOf } from './causes.ts';
import type { Listener } from './confirmation.ts';
import type { DatabaseDriver } from './driver.ts';
import { ConflictError } from './errors.ts';
import { Savepoints } from './savepoints.ts';

/** What uses the connection of a transaction, such as the calls of an ORM. */
export type LentWork<C, R> = (connection: C) => Promise<R>;

/** What gives connections to the transactions. */
export interface Lender {
  /** The loan of the transaction that runs: the pool has it `take` the connection that it gives. */
  readonly loans?: AsyncLocalStorage<Loan>;
}

/** The connection itself, whose methods first ask `check` whether they may still run. */
function guard<C extends object>(connection: C, check: () => void, savepoints: Savepoints): C {
  const get = (owner: C, name: string | symbol): unknown => {
    const member: unknown = Reflect.get(owner, name, owner);
    const call = (...inputs: readonly unknown[]): unknown => {
      check();

      const { method, inputs: sent } = savepoints.translate({ method: name, inputs });
      const answer: unknown = Reflect.apply(Reflect.get(owner, method, owner) as () => unknown, owner, sent);

      // The same connection of `mysql2`, with promises.
      return name === 'promise' ? guard(answer as object, check, savepoints) : answer;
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
  #savepoints = 0;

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
      return await work(guard(this.#connection as C, check, new Savepoints(this.#newSavepoint.bind(this))));
    } finally {
      turn.isOver = true;
    }
  }

  #newSavepoint(): string {
    this.#savepoints += 1;

    return `orbel_${String(this.#savepoints)}`;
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

function isKnown(error: Error, { isConflict, outageOf, isReadOnly }: DatabaseDriver): boolean {
  return isConflict(error) || outageOf(error) !== undefined || isReadOnly?.(error) === true;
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
    const failure = causesOf(error).find((cause) => isKnown(cause, driver));

    if (failure === undefined) {
      throw error;
    }

    hear(failure);
    loan.failures.push(failure);

    throw driver.isConflict(failure) ? new ConflictError(failure) : failure;
  }
}
