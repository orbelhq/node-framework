import assert from "node:assert/strict";
import { Statement } from "../../src/persistence/statement.ts";
import { insertCrate, onEachServer } from "./servers.ts";

const COUNT = new Statement("SELECT COUNT(*) AS crates FROM crates");
const LARGEST = 999_999_999_999_999_999n;

onEachServer(
  "a read outside of an action cannot write",
  async (context, database) => {
    const pool = database.pool(context);

    await assert.rejects(pool.read(insertCrate("a")), { failure: "other" });
    assert.equal(String((await pool.read(COUNT)).rows[0]?.crates), "0");
  },
);

const TWO_CRATES = new Statement(
  "INSERT INTO crates VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)",
  [
    "a",
    "é'\\👋",
    1,
    true,
    Temporal.Instant.from("2027-01-02T03:04:05.678Z"),
    "b",
    "É",
    2,
    false,
    null,
  ],
);

onEachServer("gives back what it stored", async (context, database) => {
  const pool = database.pool(context);
  const session = await pool.begin("read committed");
  const { count } = await session.query(TWO_CRATES);
  await session.commit();
  pool.giveBack(session);
  const { rows } = await pool.read(
    new Statement("SELECT * FROM crates ORDER BY id LIMIT ?", [5]),
  );
  const [yes, no] =
    database.engine.name === "postgresql" ? ["true", "false"] : ["1", "0"];

  assert.equal(count, 2);
  assert.deepEqual(rows.map(textsOf), [
    ["a", "é'\\👋", "1", yes, "2027-01-02 03:04:05.678"],
    ["b", "É", "2", no, null],
  ]);
});

/** Each driver has its own type for a number, so their texts are compared. */
function textsOf(row: Readonly<Record<string, unknown>>): (string | null)[] {
  return Object.values(row).map((value) =>
    value === null ? null : String(value),
  );
}

onEachServer("adds large numbers without a loss", async (context, database) => {
  const pool = database.pool(context);
  const { rows } = await pool.read(
    new Statement(
      "SELECT SUM(n) AS total FROM (SELECT ? AS n) numbers".replace(
        "?",
        String(LARGEST),
      ),
    ),
  );

  assert.equal(String(rows[0]?.total), String(LARGEST));
});

onEachServer(
  "counts the lines that a change finds, even the same",
  async (context, database) => {
    const pool = database.pool(context);
    const session = await pool.begin("serializable");
    await session.query(insertCrate("a"));
    const { count } = await session.query(
      new Statement("UPDATE crates SET weight = 1 WHERE id = ?", ["a"]),
    );
    await session.rollBack();
    pool.giveBack(session);

    assert.equal(count, 1);
  },
);

onEachServer("compares a text to the letter", async (context, database) => {
  const pool = database.pool(context);
  const { rows } = await pool.read(
    new Statement("SELECT 1 AS one WHERE ? = ? OR ? = ?", ["a", "A", "e", "é"]),
  );

  assert.deepEqual(rows, []);
});

onEachServer(
  "shows one moment to a repeatable read",
  async (context, database) => {
    const pool = database.pool(context);
    const reader = await pool.begin("repeatable read");
    await reader.query(COUNT);
    const writer = await pool.begin("read committed");
    await writer.query(insertCrate("a"));
    await writer.commit();
    const { rows } = await reader.query(COUNT);
    await assert.rejects(reader.query(insertCrate("b")), { failure: "other" });
    await reader.rollBack();
    pool.giveBack(reader);
    pool.giveBack(writer);

    assert.equal(String(rows[0]?.crates), "0");
  },
);
