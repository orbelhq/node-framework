import assert from "node:assert/strict";
import { test } from "node:test";
import { engineAt } from "../../src/persistence/address.ts";
import type { Connection } from "../../src/persistence/connection.ts";
import type { Engine } from "../../src/persistence/engine.ts";
import { Statement } from "../../src/persistence/statement.ts";
import {
  onEachServer,
  SERVERS_WITH_A_NETWORK,
  TestDatabase,
} from "./servers.ts";

onEachServer(
  "trusts a server with its usual settings",
  async (_context, { engine }) => {
    const connection = await engine.open();
    const reason = await engine.unsafeReason(connection);
    connection.close();

    assert.equal(reason, "");
  },
);

/** A server that says this of itself. */
function saying(line: Readonly<Record<string, unknown>>): Connection {
  return {
    isOpen: true,
    run: async () => undefined,
    query: async () => ({ rows: [line], count: 1 }),
    close: () => undefined,
  };
}

const UNSAFE: readonly (readonly [
  string,
  Readonly<Record<string, unknown>>,
  string,
])[] = [
  [
    "mysql",
    { version: "8.0.40", flushes: 1 },
    "MySQL 8.0.40 is older than 8.4 (D11)",
  ],
  [
    "mysql",
    { version: "8.4.3", flushes: 2 },
    "innodb_flush_log_at_trx_commit is not 1, so it can lose what it said it stored (D8)",
  ],
  [
    "postgresql",
    { name: "CockroachDB CCL", version: 160_000n, syncs: "on" },
    "it is not PostgreSQL itself (D11)",
  ],
  [
    "postgresql",
    { name: "PostgreSQL 15.1-YB-2", version: 160_000n, syncs: "on" },
    "it is not PostgreSQL itself (D11)",
  ],
  [
    "postgresql",
    { name: "PostgreSQL", version: "150012", syncs: "on" },
    "it is older than PostgreSQL 16 (D11)",
  ],
  [
    "postgresql",
    { name: "PostgreSQL", version: "160000", syncs: "off" },
    "fsync is off, so it can lose what it said it stored (D8)",
  ],
];

for (const [scheme, line, reason] of UNSAFE) {
  test(`does not trust a server: ${reason}`, async () => {
    const engine = engineAt(
      "DATABASE_URL",
      `${scheme}://ann:secret@db.test/shop`,
      [],
    );

    assert.equal(await engine.unsafeReason(saying(line)), reason);
  });
}

onEachServer(
  "limits the time of each statement",
  async (context, database) => {
    const pool = database.pool(context);
    const sql =
      database.engine.name === "mysql"
        ? "SELECT @@max_execution_time / 1000 AS seconds, @@innodb_lock_wait_timeout AS waiting"
        : `SELECT rtrim(current_setting('statement_timeout'), 's') AS seconds,
            rtrim(current_setting('lock_timeout'), 's') AS waiting`;
    const { rows } = await pool.read(new Statement(sql));

    assert.deepEqual(
      [Number(rows[0]?.seconds), Number(rows[0]?.waiting)],
      [10, 5],
    );
  },
  SERVERS_WITH_A_NETWORK,
);

/** What each database says of the promise to keep what it stored (D8). */
const KEEPING: Readonly<Record<Engine["name"], readonly [string, unknown]>> = {
  sqlite: ["SELECT synchronous AS kept FROM pragma_synchronous", 2n],
  mysql: ["SELECT @@foreign_key_checks AS kept", 1n],
  postgresql: ["SELECT current_setting('synchronous_commit') AS kept", "on"],
};

onEachServer("keeps what it stored", async (context, database) => {
  const [sql, expected] = KEEPING[database.engine.name];
  const { rows } = await database.pool(context).read(new Statement(sql));

  assert.equal(rows[0]?.kept, expected);
});

test("SQLite checks the keys of other tables", async (context) => {
  const database = await TestDatabase.start(context, "sqlite:");
  const sql = "SELECT foreign_keys AS checked FROM pragma_foreign_keys";
  const { rows } = await database.pool(context).read(new Statement(sql));

  assert.equal(rows[0]?.checked, 1n);
});

onEachServer(
  "gives back to MySQL the statements that it prepared long ago",
  async (context, database) => {
    const pool = database.pool(context, 1);

    for (let number = 0; number < 110; number += 1) {
      await pool.read(new Statement(`SELECT ${number} AS number`));
    }

    const closed = "SHOW SESSION STATUS LIKE 'Com_stmt_close'";
    const { rows } = await pool.read(new Statement(closed));

    assert.ok(Number(rows[0]?.Value) >= 10);
  },
  SERVERS_WITH_A_NETWORK.filter((server) => server.startsWith("mysql:")),
);
