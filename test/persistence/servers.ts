import { randomBytes } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { engineAt } from "../../src/persistence/address.ts";
import type { Engine } from "../../src/persistence/engine.ts";
import { Pool } from "../../src/persistence/pool.ts";
import { Statement } from "../../src/persistence/statement.ts";
import { Transactions } from "../../src/persistence/transactions.ts";

/** `DATABASES` names the servers. Without it, the tests run on SQLite. */
const SERVERS = (process.env.DATABASES ?? "sqlite:").split(" ");
const LAST_PART = /[^/]*$/;

const CRATES = `CREATE TABLE crates (
  id VARCHAR(36) PRIMARY KEY, label VARCHAR(100) NOT NULL, weight BIGINT NOT NULL,
  is_sealed BOOLEAN NOT NULL, packed_at TIMESTAMP(3) NULL)`;
const LABELS = "CREATE UNIQUE INDEX crates_label ON crates (label)";

/** An empty database of one test, with one table. */
export class TestDatabase {
  readonly address: string;
  readonly engine: Engine;

  private constructor(address: string) {
    this.address = address;
    this.engine = engineAt("DATABASES", address, []);
  }

  static async start(
    context: TestContext,
    server: string,
  ): Promise<TestDatabase> {
    const name = `test_${randomBytes(6).toString("hex")}`;
    const made = new TestDatabase(
      server === "sqlite:"
        ? emptyFile(context, name)
        : await emptyDatabase(context, server, name),
    );
    await execute(made.engine, CRATES, LABELS);

    return made;
  }

  pool(context: TestContext, connections = 4): Pool {
    const pool = new Pool(this.engine, connections);
    context.after(() => pool.close());

    return pool;
  }

  transactions(context: TestContext): Transactions {
    return new Transactions(this.pool(context));
  }
}

type Work = (context: TestContext, database: TestDatabase) => Promise<void>;

/** The same test on each server. */
export function onEachServer(
  name: string,
  work: Work,
  servers = SERVERS,
): void {
  for (const server of servers) {
    test(`${name} (${server.split(":")[0]})`, withDatabase(server, work));
  }
}

function withDatabase(
  server: string,
  work: Work,
): (context: TestContext) => Promise<void> {
  return async (context) => {
    await work(context, await TestDatabase.start(context, server));
  };
}

/** For what SQLite does in another way, or not at all. */
export const SERVERS_WITH_A_NETWORK = SERVERS.filter(
  (server) => server !== "sqlite:",
);

export function insertCrate(id: string, label = id, weight = 1): Statement {
  return new Statement(
    "INSERT INTO crates (id, label, weight, is_sealed) VALUES (?, ?, ?, ?)",
    [id, label, weight, false],
  );
}

export async function execute(
  engine: Engine,
  ...statements: readonly string[]
): Promise<void> {
  const connection = await engine.open();

  if (engine.name === "mysql") {
    await connection.run("SET SESSION TRANSACTION READ WRITE");
  }

  for (const statement of statements) {
    await connection.run(statement);
  }

  connection.close();
}

function emptyFile(context: TestContext, name: string): string {
  const file = join(tmpdir(), `${name}.db`);
  writeFileSync(file, "");
  context.after(() => {
    for (const end of ["", "-wal", "-shm"]) {
      rmSync(`${file}${end}`, { force: true });
    }
  });

  return `sqlite:${file}`;
}

async function emptyDatabase(
  context: TestContext,
  server: string,
  name: string,
): Promise<string> {
  const engine = engineAt("DATABASES", server, []);
  await execute(engine, `CREATE DATABASE ${name}`);
  const end = engine.name === "postgresql" ? " WITH (FORCE)" : "";
  context.after(() => execute(engine, `DROP DATABASE ${name}${end}`));

  return server.replace(LAST_PART, name);
}
