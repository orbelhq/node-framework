import { NoAnswer } from "./answer-limit.ts";
import type { Answer, Connection } from "./connection.ts";
import {
  DatabaseError,
  errorField,
  UnusableDatabase,
} from "./database-error.ts";
import type { Engine } from "./engine.ts";
import type { Isolation } from "./isolation.ts";
import type { Statement } from "./statement.ts";

/** One connection, whose errors have the same words for each database. */
export class Session {
  readonly #engine: Engine;
  readonly #connection: Connection;

  private constructor(engine: Engine, connection: Connection) {
    this.#engine = engine;
    this.#connection = connection;
  }

  static async open(engine: Engine): Promise<Session> {
    try {
      return new Session(engine, await engine.open());
    } catch (error) {
      throw error instanceof UnusableDatabase
        ? error
        : await notConnected(engine, error);
    }
  }

  get isOpen(): boolean {
    return this.#connection.isOpen;
  }

  query(statement: Statement): Promise<Answer> {
    return this.#explained(statement.sql, () =>
      this.#connection.query(statement),
    );
  }

  /** What a read finds outside of a transaction. */
  read(statement: Statement): Promise<Answer> {
    const connection = this.#connection;

    return this.#orRollBack(statement.sql, () =>
      this.#engine.read(connection, () => connection.query(statement)),
    );
  }

  begin(isolation: Isolation): Promise<void> {
    return this.#orRollBack("BEGIN", () =>
      this.#engine.begin(this.#connection, isolation),
    );
  }

  async commit(): Promise<void> {
    try {
      await this.#explained("COMMIT", () =>
        this.#engine.commit(this.#connection),
      );
    } catch (error) {
      throw isLost(error)
        ? new DatabaseError({ ...error, failure: "commit unknown" }, "COMMIT")
        : error;
    }
  }

  /** When it cannot undo, it closes: the database then undoes everything. */
  async rollBack(): Promise<void> {
    if (!this.isOpen) {
      return;
    }

    try {
      await this.#connection.run("ROLLBACK");
    } catch {
      this.close();
    }
  }

  close(): void {
    if (this.isOpen) {
      this.#connection.close();
    }
  }

  /** What a failure left open would take the statements of the next one. */
  async #orRollBack<Result>(
    sql: string,
    work: () => Promise<Result>,
  ): Promise<Result> {
    try {
      return await this.#explained(sql, work);
    } catch (error) {
      await this.rollBack();

      throw error;
    }
  }

  async #explained<Result>(
    sql: string,
    work: () => Promise<Result>,
  ): Promise<Result> {
    try {
      return await work();
    } catch (error) {
      return this.#refuse(error, sql);
    }
  }

  async #refuse(error: unknown, sql: string): Promise<never> {
    const refusal = await this.#engine.refusalOf(error, this.#connection);

    if (refusal.failure === "connection lost") {
      this.close();
    }

    const options = error instanceof NoAnswer ? { cause: error } : {};

    throw new DatabaseError(refusal, sql, options);
  }
}

/** The sentence quotes no data, because nothing is sent yet. */
async function notConnected(
  engine: Engine,
  error: unknown,
): Promise<DatabaseError> {
  const { code } = await engine.refusalOf(error);
  const sentence = String(errorField(error, "message"));

  return new DatabaseError({ failure: "connection lost", code }, sentence);
}

export function isLost(error: unknown): error is DatabaseError {
  return error instanceof DatabaseError && error.failure === "connection lost";
}
