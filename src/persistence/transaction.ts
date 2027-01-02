import type { Answer } from "./connection.ts";
import type { Isolation } from "./isolation.ts";
import type { Pool } from "./pool.ts";
import type { Session } from "./session.ts";
import type { Statement } from "./statement.ts";

/** Everything in it is stored, or nothing. */
export class Transaction {
  readonly #pool: Pool;
  readonly #isolation: Isolation;
  #session: Promise<Session> | undefined;
  #isOpen = true;
  #running = 0;
  #last: Promise<unknown> = Promise.resolve();
  /** Nothing is stored after an error, even when the code goes on. */
  #failure: { readonly error: unknown } | undefined;

  constructor(pool: Pool, isolation: Isolation) {
    this.#pool = pool;
    this.#isolation = isolation;
  }

  get isOpen(): boolean {
    return this.#isOpen;
  }

  /**
   * One after the other: after a failure the database can be out of the
   * transaction, and would store the next statement alone.
   */
  async query(statement: Statement): Promise<Answer> {
    this.#refuseWhenEnded();
    const answer = this.#after(this.#last, statement);
    this.#last = answer;
    this.#running += 1;

    try {
      return await answer;
    } finally {
      this.#running -= 1;
    }
  }

  async #after(last: Promise<unknown>, statement: Statement): Promise<Answer> {
    await Promise.allSettled([last]);
    this.#refuseWhenFailed();
    this.#refuseWhenEnded();

    try {
      // An action that reads nothing and stores nothing takes no connection.
      this.#session ??= this.#pool.begin(this.#isolation);
      const session = await this.#session;
      this.#refuseWhenEnded();

      return await session.query(statement);
    } catch (error) {
      this.#failure ??= { error };

      throw error;
    }
  }

  async commit(): Promise<void> {
    const isUnfinished = this.#running > 0;
    this.#isOpen = false;

    if (isUnfinished) {
      throw new UnfinishedWork();
    }

    this.#refuseWhenFailed();
    const session = await this.#session;
    await session?.commit();
  }

  async rollBack(): Promise<void> {
    this.#isOpen = false;
    const session = await this.#opened();
    await session?.rollBack();
  }

  /** The connection can serve another one. */
  async release(): Promise<void> {
    const session = await this.#opened();

    if (session !== undefined) {
      this.#pool.giveBack(session);
    }
  }

  /** Nothing when it could not begin. */
  async #opened(): Promise<Session | undefined> {
    try {
      return await this.#session;
    } catch {
      return;
    }
  }

  #refuseWhenFailed(): void {
    if (this.#failure !== undefined) {
      throw this.#failure.error;
    }
  }

  #refuseWhenEnded(): void {
    if (!this.isOpen) {
      throw new EndedTransaction();
    }
  }
}

class UnfinishedWork extends Error {
  constructor() {
    super(
      "The action ended before its repository did, so nothing is stored. Write await before each call (T16).",
    );
  }
}

class EndedTransaction extends Error {
  constructor() {
    super(
      "This came after the end of its transaction, so it is not stored. Write await before each call (T16).",
    );
  }
}
