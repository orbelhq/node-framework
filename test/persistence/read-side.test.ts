import assert from "node:assert/strict";
import { DatabaseError } from "../../src/persistence/database-error.ts";
import { Statement } from "../../src/persistence/statement.ts";
import { onEachServer } from "./servers.ts";
import { Shop } from "./shop.ts";

const CHANGE = "UPDATE orders SET status = 'shipped'";
const REFUSED = [
  CHANGE,
  "SET SESSION TRANSACTION READ WRITE",
  "/* SELECT */ DELETE FROM orders",
  "WITH changed AS (UPDATE orders SET priority = 2) SELECT 1",
  "WITH changed AS (DELETE FROM orders RETURNING id) SELECT id FROM changed",
  "SELECT id INTO copy FROM orders",
  "SELECT 1; DROP TABLE orders",
] as const;

onEachServer("changes nothing", async (context, database) => {
  const shop = await Shop.open(context, database);

  for (const sql of REFUSED) {
    const message = `A read is one SELECT that changes nothing: "${sql}". Change a thing through its repository (D2).`;

    await assert.rejects(shop.reads.rows(sql), { message });
    await assert.rejects(
      shop.transactions.run(() => shop.reads.rows(sql)),
      { message },
    );
  }
});

onEachServer("is stopped by the database too", async (context, database) => {
  await Shop.open(context, database);
  const pool = database.pool(context);

  await assert.rejects(pool.read(new Statement(CHANGE)), DatabaseError);
});

onEachServer(
  "reads what the action has just written",
  async (context, database) => {
    const shop = await Shop.open(context, database);
    await shop.place(0, 1);
    const found = await shop.transactions.run(async () => {
      await shop.transactions.current?.query(new Statement(CHANGE));

      return shop.reads.rows(
        "SELECT status AS \"update\" FROM orders WHERE status <> 'delete; drop' -- into",
      );
    });

    assert.deepEqual(
      found.map((row) => row.text("update")),
      ["shipped"],
    );
  },
);
