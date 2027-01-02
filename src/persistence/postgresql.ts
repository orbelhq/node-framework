import { Client, DatabaseError as PostgreSqlError } from "pg";
import type { Address } from "./address.ts";
import { certificateAuthorities } from "./certificate-authorities.ts";
import type { Connection } from "./connection.ts";
import type { Failure, Refusal } from "./database-error.ts";
import type { Engine } from "./engine.ts";
import { CONNECT_SECONDS, STATEMENT_SECONDS } from "./engine-limits.ts";
import type { Isolation } from "./isolation.ts";
import type { OrderByClause } from "./order-by-clause.ts";
import type { PageCursor } from "./page-cursor.ts";
import { columnReader, PostgreSqlConnection } from "./postgresql-connection.ts";
import { Statement } from "./statement.ts";

const BEGIN: Readonly<Record<Isolation, string>> = {
  "read committed": "BEGIN ISOLATION LEVEL READ COMMITTED READ WRITE",
  serializable: "BEGIN ISOLATION LEVEL SERIALIZABLE READ WRITE",
  "repeatable read": "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
};
/** Longer than a route that asks for nothing. */
const SECONDS_OF_SILENCE = 70;
/** PgBouncer gives another session to each transaction (P18). */
const LIMITS = `; SET LOCAL timezone = 'UTC'; SET LOCAL datestyle = 'ISO, YMD';
SET LOCAL synchronous_commit = on; SET LOCAL lock_timeout = 5000;
SELECT set_config('client_connection_check_interval', '500', true) WHERE version() !~ 'windows|Visual C|mingw';
SET LOCAL statement_timeout = ${STATEMENT_SECONDS * 1_000};
SET LOCAL idle_in_transaction_session_timeout = ${SECONDS_OF_SILENCE * 1_000}`;
const SERVER = `SELECT version() AS name, current_setting('fsync') AS syncs,
  current_setting('server_version_num') AS version`;
/** The state that SQL gives to a connection that failed. */
const CONNECTION_FAILURE = "08006";
const OLDEST = 160_000;
/** They speak as PostgreSQL does, and do not keep all its promises. */
const ANOTHER = /CockroachDB|-YB-/;

const FAILURES: ReadonlyMap<string | undefined, Failure> = new Map([
  ["23505", "duplicate"],
  ["42P01", "missing table"],
  ["40001", "deadlock"],
  ["40P01", "deadlock"],
  ["55P03", "lock timeout"],
  ["22007", "wrong value"],
  ["22009", "wrong value"],
  ["22023", "wrong value"],
  ["22008", "wrong value"],
  ["22P02", "wrong value"],
  ["22003", "wrong value"],
  ["08006", "connection lost"],
  ["08003", "connection lost"],
  ["08001", "connection lost"],
  ["57P01", "connection lost"],
  ["57P02", "connection lost"],
  ["57P03", "connection lost"],
  ["25P03", "connection lost"],
]);

/** The safe settings of PostgreSQL. */
export class PostgreSql implements Engine {
  readonly name = "postgresql";
  readonly #address: Address;

  constructor(address: Address) {
    this.#address = address;
  }

  async open(): Promise<Connection> {
    const { host, port, database, user, password, isPrivate } = this.#address;
    const client = new Client({
      host,
      port,
      database,
      user,
      password,
      ssl: isPrivate ? false : { ca: certificateAuthorities() },
      connectionTimeoutMillis: CONNECT_SECONDS * 1_000,
      keepAlive: true,
      types: { getTypeParser: columnReader },
    });
    const connection = new PostgreSqlConnection(client);
    await client.connect();

    return connection;
  }

  begin(connection: Connection, isolation: Isolation): Promise<void> {
    return connection.run(`${BEGIN[isolation]}${LIMITS}`);
  }

  /** Once it began, it ends, even when nobody waits for its answer. */
  commit(connection: Connection): Promise<void> {
    return connection.run(
      "SET LOCAL client_connection_check_interval = 0; COMMIT",
    );
  }

  async read<Result>(
    connection: Connection,
    work: () => Promise<Result>,
  ): Promise<Result> {
    await connection.run(
      `BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY${LIMITS}`,
    );

    const result = await work();
    await connection.run("COMMIT");

    return result;
  }

  after(order: OrderByClause, last: PageCursor): Statement {
    return last.comparison(order);
  }

  async unsafeReason(connection: Connection): Promise<string> {
    const { rows } = await connection.query(new Statement(SERVER));
    const [{ name, version, syncs } = {}] = rows;

    if (ANOTHER.test(String(name))) {
      return "it is not PostgreSQL itself (D11)";
    }

    if (Number(version) < OLDEST) {
      return "it is older than PostgreSQL 16 (D11)";
    }

    return syncs === "on"
      ? ""
      : "fsync is off, so it can lose what it said it stored (D8)";
  }

  async refusalOf(error: unknown): Promise<Refusal> {
    if (!(error instanceof PostgreSqlError)) {
      return { failure: "connection lost", code: CONNECTION_FAILURE };
    }

    return {
      failure: FAILURES.get(error.code) ?? "other",
      code: error.code ?? "",
      key: error.constraint ?? "",
    };
  }
}
