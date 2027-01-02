import { randomInt } from "node:crypto";
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as wait } from "node:timers/promises";
import type { Connection } from "./connection.ts";
import { type Refusal, UnusableDatabase } from "./database-error.ts";
import type { Engine } from "./engine.ts";
import type { Isolation } from "./isolation.ts";
import type { OrderByClause } from "./order-by-clause.ts";
import type { PageCursor } from "./page-cursor.ts";
import { SqliteConnection } from "./sqlite-connection.ts";
import { isBusy, sqliteRefusal } from "./sqlite-errors.ts";
import type { Statement } from "./statement.ts";

const MILLISECONDS_TO_WAIT = 5_000;
const LONGEST_PAUSE = 10;
const SETTINGS = `PRAGMA foreign_keys = ON; PRAGMA synchronous = FULL;
PRAGMA journal_mode = WAL`;

/** The safe settings of SQLite. */
export class Sqlite implements Engine {
  readonly name = "sqlite";
  readonly #file: string;

  constructor(file: string) {
    this.#file = file;
  }

  async open(): Promise<Connection> {
    // Creating it here would hide a wrong address, and answer with nothing.
    if (!existsSync(this.#file)) {
      throw new MissingFile(this.#file);
    }

    const connection = new SqliteConnection(
      new DatabaseSync(this.#file, { readBigInts: true }),
    );

    try {
      await untilUnlocked(() => connection.run(SETTINGS));
    } catch (error) {
      connection.close();

      throw error;
    }

    return connection;
  }

  async begin(connection: Connection, isolation: Isolation): Promise<void> {
    if (isolation === "repeatable read") {
      return connection.run("PRAGMA query_only = ON; BEGIN");
    }

    await connection.run("PRAGMA query_only = OFF");
    await untilUnlocked(() => connection.run("BEGIN IMMEDIATE"));
  }

  commit(connection: Connection): Promise<void> {
    return connection.run("COMMIT");
  }

  async read<Result>(
    connection: Connection,
    work: () => Promise<Result>,
  ): Promise<Result> {
    await connection.run("PRAGMA query_only = ON");

    return work();
  }

  after(order: OrderByClause, last: PageCursor): Statement {
    return last.comparison(order);
  }

  async unsafeReason(): Promise<string> {
    return "";
  }

  refusalOf(error: unknown, connection?: Connection): Promise<Refusal> {
    return sqliteRefusal(error, connection);
  }
}

/** SQLite would wait by itself, and stop every other request. */
async function untilUnlocked(work: () => Promise<void>): Promise<void> {
  const end = performance.now() + MILLISECONDS_TO_WAIT;

  while (!(await isDone(work, end))) {
    await wait(randomInt(1, LONGEST_PAUSE));
  }
}

/** Not when another program writes, until this end. */
async function isDone(
  work: () => Promise<void>,
  end: number,
): Promise<boolean> {
  try {
    await work();

    return true;
  } catch (error) {
    if (!isBusy(error) || performance.now() > end) {
      throw error;
    }

    return false;
  }
}

class MissingFile extends UnusableDatabase {
  constructor(file: string) {
    super(
      `The file "${file}" does not exist. Correct the address of the database, or create an empty file (L6).`,
    );
  }
}
