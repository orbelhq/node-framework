import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { engineAt } from "../../src/persistence/address.ts";
import { Pool } from "../../src/persistence/pool.ts";
import { Session } from "../../src/persistence/session.ts";
import { Statement } from "../../src/persistence/statement.ts";
import { Relay } from "./relay.ts";
import {
  execute,
  onEachServer,
  SERVERS_WITH_A_NETWORK,
  TestDatabase,
} from "./servers.ts";

const ONE = new Statement("SELECT 1 AS one");

onEachServer(
  "never opens more connections than asked",
  async (context, database) => {
    const pool = database.pool(context, 1);
    const [first, second] = await Promise.all([pool.read(ONE), pool.read(ONE)]);
    const session = await pool.begin("read committed");
    context.mock.timers.enable({ apis: ["setTimeout"] });
    const refused = assert.rejects(pool.read(ONE), {
      failure: "no connection",
    });
    context.mock.timers.tick(5_000);
    await refused;
    await session.rollBack();
    pool.giveBack(session);

    assert.deepEqual([first.count, second.count], [1, 1]);
    assert.equal((await pool.read(ONE)).count, 1);
  },
);

onEachServer(
  "replaces a connection that the database closed",
  async (context, database) => {
    const pool = database.pool(context, 2);
    const session = await pool.begin("read committed");
    const sql =
      database.engine.name === "mysql"
        ? "SELECT CONNECTION_ID() AS id"
        : "SELECT pg_backend_pid() AS id";
    const id = String((await session.query(new Statement(sql))).rows[0]?.id);
    await session.rollBack();
    pool.giveBack(session);
    await execute(
      database.engine,
      database.engine.name === "mysql"
        ? `KILL ${id}`
        : `SELECT pg_terminate_backend(${id})`,
    );

    assert.equal((await pool.read(ONE)).count, 1);
  },
  SERVERS_WITH_A_NETWORK,
);

test("says at once that nobody answers", async () => {
  for (const scheme of ["mysql", "postgresql"]) {
    const engine = engineAt(
      "DATABASE_URL",
      `${scheme}://ann:secret@127.0.0.1:1/shop`,
      [],
    );

    await assert.rejects(new Pool(engine, 1).read(ONE), {
      failure: "connection lost",
    });
  }
});

onEachServer(
  "closes a session that comes back after the end",
  async (_context, { engine }) => {
    const pool = new Pool(engine, 1);
    const session = await pool.begin("read committed");
    pool.close();
    await session.rollBack();
    pool.giveBack(session);

    assert.equal(session.isOpen, false);
  },
);

onEachServer(
  "does not start again a long read that lost its connection",
  async (context, { address }) => {
    const relay = await Relay.before(context, address);
    const pool = new Pool(engineAt("DATABASE_URL", relay.address, []), 1);
    context.after(() => pool.close());
    await pool.read(ONE);
    relay.freeze();
    const refused = assert.rejects(pool.read(ONE), {
      failure: "connection lost",
    });
    await wait(1_100);
    relay.cut();

    await refused;
  },
  SERVERS_WITH_A_NETWORK,
);

test("closes a connection that cannot undo", async (context) => {
  const { engine } = await TestDatabase.start(context, "sqlite:");
  const session = await Session.open(engine);
  await session.rollBack();
  await session.rollBack();

  assert.equal(session.isOpen, false);
});
