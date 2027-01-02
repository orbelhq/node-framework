import { AsyncLocalStorage } from "node:async_hooks";
import { randomInt } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { DatabaseError } from "./database-error.ts";
import type { Isolation } from "./isolation.ts";
import type { Pool } from "./pool.ts";
import { Transaction } from "./transaction.ts";

const TRIES = 3;
const SHORTEST_PAUSE = 5;
const LONGEST_PAUSE = 50;

/** The transaction of each action, which never sees the one of another. */
export class Transactions {
  readonly #pool: Pool;
  readonly #running = new AsyncLocalStorage<Transaction>();

  constructor(pool: Pool) {
    this.#pool = pool;
  }

  /** The one of the code that asks, when it is in one. */
  get current(): Transaction | undefined {
    return this.#running.getStore();
  }

  /** The action starts again when the database cancelled it for another. */
  async run<Result>(
    work: () => Promise<Result>,
    isolation: Isolation = "read committed",
  ): Promise<Result> {
    if (this.current?.isOpen) {
      throw new NestedTransaction();
    }

    return this.#within(TRIES, () => this.#once(work, isolation));
  }

  async #within<Result>(
    tries: number,
    action: () => Promise<Result>,
  ): Promise<Result> {
    try {
      return await action();
    } catch (error) {
      if (tries === 1 || !isDeadlock(error)) {
        throw error;
      }
    }

    // By chance, so that two programs that met do not meet again.
    await wait(randomInt(SHORTEST_PAUSE, LONGEST_PAUSE));

    return this.#within(tries - 1, action);
  }

  async #once<Result>(
    work: () => Promise<Result>,
    isolation: Isolation,
  ): Promise<Result> {
    const transaction = new Transaction(this.#pool, isolation);

    try {
      const result = await this.#running.run(transaction, work);
      await transaction.commit();

      return result;
    } catch (error) {
      await transaction.rollBack();

      throw error;
    } finally {
      await transaction.release();
    }
  }
}

function isDeadlock(error: unknown): boolean {
  return error instanceof DatabaseError && error.failure === "deadlock";
}

class NestedTransaction extends Error {
  constructor() {
    super(
      "This is already one transaction: everything in it is stored together (T15).",
    );
  }
}
