import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { engineAt } from "../../src/persistence/address.ts";
import { Pool } from "../../src/persistence/pool.ts";
import { Session } from "../../src/persistence/session.ts";
import { Statement } from "../../src/persistence/statement.ts";
import { Relay } from "./relay.ts";
import { onEachServer, SERVERS_WITH_A_NETWORK } from "./servers.ts";

async function openBehindRelay(
  context: TestContext,
  address: string,
): Promise<{ readonly relay: Relay; readonly session: Session }> {
  const relay = await Relay.before(context, address);
  const engine = engineAt("DATABASE_URL", relay.address, []);

  return { relay, session: await Session.open(engine) };
}

const SLOW = new Statement("SELECT pg_sleep(2)");
const ONE = new Statement("SELECT 1 AS one");

onEachServer(
  "stops waiting for a server that is frozen",
  async (context, { address }) => {
    const relay = await Relay.before(context, address);
    const pool = new Pool(engineAt("DATABASE_URL", relay.address, []), 1);
    const session = await pool.begin("read committed");
    relay.freeze();
    context.mock.timers.enable({ apis: ["setTimeout"] });
    const refused = assert.rejects(session.query(ONE), {
      failure: "connection lost",
    });
    context.mock.timers.tick(12_000);
    await refused;

    assert.equal(session.isOpen, false);
    pool.giveBack(session);
    assert.equal((await pool.read(ONE)).count, 1);
    pool.close();
  },
  SERVERS_WITH_A_NETWORK,
);

onEachServer(
  "says that a commit without an answer has an unknown result",
  async (context, { address }) => {
    const { relay, session } = await openBehindRelay(context, address);
    await session.begin("read committed");
    relay.freeze();
    relay.refuseNewOnes();
    context.mock.timers.enable({ apis: ["setTimeout"] });
    const refused = assert.rejects(session.commit(), {
      failure: "commit unknown",
    });
    context.mock.timers.tick(12_000);
    await refused;

    assert.equal(session.isOpen, false);
  },
  SERVERS_WITH_A_NETWORK,
);

onEachServer(
  "waits once for a server that freezes during a read",
  async (context, { address }) => {
    const { relay, session } = await openBehindRelay(context, address);
    context.mock.timers.enable({ apis: ["setTimeout"] });
    const refused = assert.rejects(session.read(SLOW), {
      failure: "connection lost",
    });
    await wait(300);
    relay.freeze();
    context.mock.timers.tick(12_000);
    await refused;

    assert.equal(session.isOpen, false);
  },
  SERVERS_WITH_A_NETWORK.filter((server) => server.startsWith("postgresql:")),
);

/** One pause alone ends with its caller: MySQL looks for it during a pause. */
const LONG_WRITE = `DO ${new Array(60).fill("SLEEP(1)").join(", ")}`;
const RUNNING = new Statement(
  "SELECT COUNT(*) AS running FROM information_schema.processlist WHERE info = ?",
  [LONG_WRITE],
);

onEachServer(
  "ends in MySQL a write that nobody waits for",
  async (context, database) => {
    const pool = database.pool(context);
    const session = await pool.begin("read committed");
    context.mock.timers.enable({ apis: ["setTimeout"] });
    const refused = assert.rejects(session.query(new Statement(LONG_WRITE)), {
      failure: "connection lost",
    });
    await wait(200);
    const before = await pool.read(RUNNING);
    context.mock.timers.tick(12_000);
    await refused;
    await wait(200);

    const after = await pool.read(RUNNING);

    assert.deepEqual(
      [before.rows, after.rows],
      [[{ running: 1n }], [{ running: 0n }]],
    );
  },
  SERVERS_WITH_A_NETWORK.filter((server) => server.startsWith("mysql:")),
);
