import {
  createConnection,
  type Connection as Driver,
  type RowDataPacket,
} from "mysql2/promise";
import type { Address } from "./address.ts";
import { answerWithin } from "./answer-limit.ts";
import { certificateAuthorities } from "./certificate-authorities.ts";
import type { Connection } from "./connection.ts";
import { type Refusal, UnusableDatabase } from "./database-error.ts";
import type { Engine } from "./engine.ts";
import { CONNECT_SECONDS, STATEMENT_SECONDS } from "./engine-limits.ts";
import type { Isolation } from "./isolation.ts";
import { MySqlConnection, wholeNumbers } from "./mysql-connection.ts";
import { mySqlRefusal } from "./mysql-errors.ts";
import type { OrderByClause } from "./order-by-clause.ts";
import type { PageCursor } from "./page-cursor.ts";
import { Statement } from "./statement.ts";

/** Compares a text letter by letter, as the two others do (D10). */
const COLLATION = "SET NAMES utf8mb4 COLLATE utf8mb4_0900_bin";
/** As PostgreSQL does: a statement sees what is stored when it starts, and a wrong value is refused. */
const SESSION = `SET SESSION time_zone = '+00:00', transaction_isolation = 'READ-COMMITTED',
  innodb_lock_wait_timeout = 5, lock_wait_timeout = 5, lc_messages = 'en_US',
  sql_mode = 'TRADITIONAL,NO_BACKSLASH_ESCAPES,ANSI_QUOTES,ONLY_FULL_GROUP_BY',
  max_execution_time = ${STATEMENT_SECONDS * 1_000}`;
const IDENTITY = `SELECT CONNECTION_ID() AS id, @@server_uuid AS machine`;
const SERVER =
  "SELECT version() AS version, @@innodb_flush_log_at_trx_commit AS flushes";
const SECONDS_TO_KILL = 2;
const OLDEST = 8.4;
/** The server keeps 16,382 of them in all, for every program. */
const STATEMENTS_KEPT = 100;
const BEGIN: Readonly<Record<Isolation, readonly string[]>> = {
  "read committed": ["START TRANSACTION READ WRITE"],
  serializable: [
    "SET TRANSACTION ISOLATION LEVEL SERIALIZABLE",
    "START TRANSACTION READ WRITE",
  ],
  "repeatable read": [
    "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ",
    "START TRANSACTION READ ONLY",
  ],
};

/** The safe settings of MySQL. */
export class MySql implements Engine {
  readonly name = "mysql";
  readonly #address: Address;

  constructor(address: Address) {
    this.#address = address;
  }

  async open(): Promise<Connection> {
    const driver = await this.#connect();

    try {
      return await this.#configured(driver);
    } catch (error) {
      driver.destroy();

      throw error;
    }
  }

  async #configured(driver: Driver): Promise<Connection> {
    await refuseMariaDb(driver);
    const identity = await identityOf(driver);
    const connection = new MySqlConnection(driver, () => this.#kill(identity));
    await connection.run(COLLATION);
    await connection.run(SESSION);
    await connection.run("SET SESSION TRANSACTION READ ONLY");

    return connection;
  }

  async begin(connection: Connection, isolation: Isolation): Promise<void> {
    for (const statement of BEGIN[isolation]) {
      await connection.run(statement);
    }
  }

  commit(connection: Connection): Promise<void> {
    return connection.run("COMMIT");
  }

  read<Result>(
    _connection: Connection,
    work: () => Promise<Result>,
  ): Promise<Result> {
    return work();
  }

  /** MySQL reads all the equal lines for `(column, id) > (?, ?)`. */
  after({ column, side }: OrderByClause, { value, id }: PageCursor): Statement {
    return new Statement(
      `((${column} = ? AND id ${side} ?) OR ${column} ${side} ?)`,
      [value, id, value],
    );
  }

  async unsafeReason(connection: Connection): Promise<string> {
    const { rows } = await connection.query(new Statement(SERVER));
    const version = String(rows[0]?.version);

    if (Number.parseFloat(version) < OLDEST) {
      return `MySQL ${version} is older than ${OLDEST} (D11)`;
    }

    return String(rows[0]?.flushes) === "1"
      ? ""
      : "innodb_flush_log_at_trx_commit is not 1, so it can lose what it said it stored (D8)";
  }

  async refusalOf(error: unknown): Promise<Refusal> {
    return mySqlRefusal(error);
  }

  #connect(): Promise<Driver> {
    const { host, port, database, user, password, isPrivate } = this.#address;
    const encryption = isPrivate
      ? { allowPublicKeyRetrieval: true }
      : { ssl: { ca: certificateAuthorities(), verifyIdentity: true } };

    return createConnection({
      host,
      port,
      database,
      user,
      password,
      ...encryption,
      connectTimeout: CONNECT_SECONDS * 1_000,
      dateStrings: true,
      maxPreparedStatements: STATEMENTS_KEPT,
      jsonStrings: true,
      supportBigNumbers: true,
      typeCast: wholeNumbers,
    });
  }

  async #kill({ id, machine }: Identity): Promise<void> {
    const driver = await this.#connect();

    try {
      const found = await identityOf(driver);

      if (found.machine === machine) {
        await answerWithin(SECONDS_TO_KILL, driver.query(`KILL ${id}`));
      }
    } finally {
      driver.destroy();
    }
  }
}

interface Identity {
  readonly id: string;
  /** Behind the same address, another machine gives the same number. */
  readonly machine: string;
}

async function identityOf(driver: Driver): Promise<Identity> {
  const { id, machine } = await oneLine(driver, IDENTITY);

  return { id: String(id), machine: String(machine) };
}

/** It does not know all the settings of MySQL, so this comes before them. */
async function refuseMariaDb(driver: Driver): Promise<void> {
  const { version } = await oneLine(driver, "SELECT version() AS version");

  if (String(version).includes("MariaDB")) {
    throw new UnusableDatabase(
      "This database cannot be used: MariaDB is not MySQL (D11).",
    );
  }
}

async function oneLine(
  driver: Driver,
  sql: string,
): Promise<Readonly<Record<string, unknown>>> {
  const answer = driver.query<RowDataPacket[]>(sql);
  const [rows] = await answerWithin(SECONDS_TO_KILL, answer);

  return rows[0] ?? {};
}
