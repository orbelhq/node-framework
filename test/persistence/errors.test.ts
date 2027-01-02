import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseError } from "../../src/persistence/database-error.ts";
import { Statement } from "../../src/persistence/statement.ts";
import { execute, insertCrate, onEachServer, TestDatabase } from "./servers.ts";

const REFUSED_BY_ALL: Readonly<Record<string, readonly [string, object]>> = {
  "a table that is missing": [
    "SELECT * FROM lost_crates",
    { failure: "missing table" },
  ],
  "a statement that is wrong": ["SELEC 1", { failure: "other" }],
};

for (const [name, [sql, expected]] of Object.entries(REFUSED_BY_ALL)) {
  onEachServer(`says the kind of ${name}`, async (context, database) => {
    await assert.rejects(
      database.pool(context).read(new Statement(sql)),
      expected,
    );
  });
}

onEachServer(
  "names the key of a text that is not unique",
  async (context, database) => {
    const weights =
      "CREATE UNIQUE INDEX crates_weight ON crates (is_sealed, weight)";
    await execute(database.engine, weights);
    const pool = database.pool(context);
    const session = await pool.begin("read committed");
    await session.query(insertCrate("a"));
    await assert.rejects(session.query(insertCrate("b")), {
      failure: "duplicate",
      key: "crates_weight",
    });
    await session.rollBack();
    pool.giveBack(session);
  },
);

test("names in SQLite a key that holds a calculation", async (context) => {
  const database = await TestDatabase.start(context, "sqlite:");
  const weights = "CREATE UNIQUE INDEX crates_size ON crates (abs(weight))";
  await execute(database.engine, weights);
  const session = await database.pool(context).begin("read committed");
  await session.query(insertCrate("a", "a", -3));

  await assert.rejects(session.query(insertCrate("b", "b", 3)), {
    key: "crates_size",
  });
  session.close();
});

test("an error shows neither a value nor what the database quotes", () => {
  const error = new DatabaseError(
    { failure: "duplicate", code: "23505" },
    "INSERT\n  INTO crates VALUES ($1)",
  );

  assert.equal(
    error.message,
    "The database refused (23505, duplicate): INSERT INTO crates VALUES ($1)",
  );
});
