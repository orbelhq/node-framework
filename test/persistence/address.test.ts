import assert from "node:assert/strict";
import { test } from "node:test";
import { engineAt } from "../../src/persistence/address.ts";
import { Pool } from "../../src/persistence/pool.ts";
import { Statement } from "../../src/persistence/statement.ts";
import { onEachServer, SERVERS_WITH_A_NETWORK } from "./servers.ts";

const WRONG_ADDRESS =
  /^Error: DATABASE_REPLICA_URL is written as [^3]+ or postgresql:\/\/user:password@host\/name \(P2\)\.$/;
const NOT_A_DATABASE = /file is not a database/;
const ONE = new Statement("SELECT 1 AS one");
const ENCRYPTION = /SSL|self-signed|certificate/;
const PASSWORD = /password|Access denied/;

test("chooses the database by the start of its address", () => {
  const names = [
    "sqlite:data/app.db",
    "sqlite:///srv/app.db",
    "mysql://ann:secret@db.test/shop",
    "postgresql://ann:100%sure@[::1]:5433/shop",
  ].map((address) => engineAt("DATABASE_URL", address, []).name);

  assert.deepEqual(names, ["sqlite", "sqlite", "mysql", "postgresql"]);
});

test("refuses a wrong address without showing it", () => {
  for (const address of [
    "s3cret",
    "http://ann:s3cret@db.test/shop",
    "mysql://ann:s3cret@db.test",
    "mysql://db.test/s3cret",
    "mysql:///s3cret",
  ]) {
    assert.throws(
      () => engineAt("DATABASE_REPLICA_URL", address, []),
      WRONG_ADDRESS,
    );
  }
});

test("refuses a file that does not exist, without creating it", async () => {
  const engine = engineAt("DATABASE_URL", "sqlite:/nowhere/app.db", []);

  await assert.rejects(new Pool(engine, 1).read(ONE), {
    message:
      'The file "/nowhere/app.db" does not exist. Correct the address of the database, or create an empty file (L6).',
  });
});

test("refuses a file that is not a database", async () => {
  const engine = engineAt("DATABASE_URL", "sqlite:package.json", []);

  await assert.rejects(new Pool(engine, 1).read(ONE), NOT_A_DATABASE);
});

onEachServer(
  "reads a password that is written with codes",
  async (_context, { address }) => {
    const coded = address.replace(":orbel@", ":%6Frbel@");
    const connection = await engineAt("DATABASE_URL", coded, []).open();

    assert.equal(connection.isOpen, true);
    connection.close();
  },
  SERVERS_WITH_A_NETWORK,
);

onEachServer(
  "says what the server answers to a wrong password",
  async (_context, { address }) => {
    const engine = engineAt(
      "DATABASE_URL",
      address.replace(":orbel@", ":wrong@"),
      [],
    );

    await assert.rejects(new Pool(engine, 1).read(ONE), PASSWORD);
  },
  SERVERS_WITH_A_NETWORK,
);

onEachServer(
  "sends nothing to another machine without a certificate",
  async (context, { address }) => {
    const elsewhere = address.replace("127.0.0.1", "127.0.0.2");
    const engine = engineAt("DATABASE_URL", elsewhere, []);
    const port = new URL(address).port;
    const trusted = new Pool(
      engineAt("DATABASE_URL", elsewhere, [`127.0.0.2:${port}`]),
      1,
    );
    context.after(() => trusted.close());

    await assert.rejects(new Pool(engine, 1).read(ONE), ENCRYPTION);
    assert.equal((await trusted.read(ONE)).count, 1);
  },
  SERVERS_WITH_A_NETWORK,
);
