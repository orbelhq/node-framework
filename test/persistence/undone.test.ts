import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { Statement } from "../../src/persistence/statement.ts";
import type { Transactions } from "../../src/persistence/transactions.ts";
import { execute, insertCrate, onEachServer, TestDatabase } from "./servers.ts";

const WEIGHTS = new Statement("SELECT id, weight FROM crates ORDER BY id");
/** Time for both actions to hold their first line. */
const MILLISECONDS_TO_MEET = 100;

/** They do the same, in a different order, then change a third line. */
type Meeting = (transactions: Transactions, id: string) => Promise<unknown>;

const addOne = (
  transactions: Transactions,
  id: string,
): Promise<unknown> | undefined =>
  transactions.current?.query(
    new Statement("UPDATE crates SET weight = weight + 1 WHERE id = ?", [id]),
  );

const MEETINGS: Readonly<Record<string, Meeting>> = {
  "asked at once": (transactions, id) =>
    Promise.all([addOne(transactions, id), addOne(transactions, "c")]),
  "after an error that the code hides": async (transactions, id) => {
    await addOne(transactions, id)?.catch(() => undefined);
    await addOne(transactions, "c");
  },
};

/** MySQL has then left the transaction: it would store this write alone. */
for (const [name, meet] of Object.entries(MEETINGS)) {
  onEachServer(
    `stores a write once after a deadlock, ${name}`,
    async (context, database) => {
      const pool = database.pool(context);
      const transactions = database.transactions(context);
      await transactions.run(async () => {
        for (const id of ["a", "b", "c"]) {
          await transactions.current?.query(insertCrate(id, id, 0));
        }
      });
      const both = (first: string, second: string): Promise<void> =>
        transactions.run(async () => {
          await addOne(transactions, first);
          await wait(MILLISECONDS_TO_MEET);
          await meet(transactions, second);
        });
      await Promise.all([both("a", "b"), both("b", "a")]);
      const { rows } = await pool.read(WEIGHTS);

      assert.deepEqual(
        rows.map(({ weight }) => Number(weight)),
        [2, 2, 2],
      );
    },
  );
}

test("SQLite stores nothing alone once its disk is full", async (context) => {
  const database = await TestDatabase.start(context, "sqlite:");
  const transactions = database.transactions(context);
  await execute(database.engine, "CREATE TABLE texts (text TEXT)");
  const store = (sql: string): Promise<unknown> | undefined =>
    transactions.current?.query(new Statement(sql));

  await assert.rejects(
    transactions.run(async () => {
      await store("PRAGMA max_page_count = 20");
      await store("INSERT INTO texts VALUES ('before')");
      await store("INSERT INTO texts VALUES (hex(zeroblob(500000)))")?.catch(
        () => undefined,
      );
      await store("INSERT INTO texts VALUES ('after')");
    }),
    { code: "13" },
  );
  const { rows } = await database
    .pool(context)
    .read(new Statement("SELECT text FROM texts"));

  assert.deepEqual(rows, []);
});
