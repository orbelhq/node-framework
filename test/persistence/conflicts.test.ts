import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { DatabaseError } from "../../src/persistence/database-error.ts";
import { Statement } from "../../src/persistence/statement.ts";
import type { Transactions } from "../../src/persistence/transactions.ts";
import { insertCrate, onEachServer } from "./servers.ts";

const WEIGHT = "SELECT weight FROM crates WHERE id = ?";

function addWeight(id: string): Statement {
  return new Statement("UPDATE crates SET weight = weight + 1 WHERE id = ?", [
    id,
  ]);
}

async function changeBoth(
  transactions: Transactions,
  first: string,
  second: string,
): Promise<number> {
  let tries = 0;
  await transactions.run(async () => {
    tries += 1;
    await transactions.current?.query(addWeight(first));
    await wait(100);
    await transactions.current?.query(addWeight(second));
  });

  return tries;
}

onEachServer(
  "starts again after two actions blocked each other",
  async (context, database) => {
    const transactions = database.transactions(context);
    await transactions.run(async () => {
      await transactions.current?.query(insertCrate("a"));
      await transactions.current?.query(insertCrate("b"));
    });
    const tries = await Promise.all([
      changeBoth(transactions, "a", "b"),
      changeBoth(transactions, "b", "a"),
    ]);
    const { rows } = await database
      .pool(context)
      .read(new Statement(WEIGHT, ["a"]));

    assert.equal(Number(rows[0]?.weight), 3);
    assert.equal(
      tries[0] + tries[1],
      database.engine.name === "sqlite" ? 2 : 3,
    );
  },
);

onEachServer("gives up after three tries", async (context, database) => {
  const transactions = database.transactions(context);
  let tries = 0;
  const blocked = async (): Promise<void> => {
    tries += 1;
    throw new DatabaseError({ failure: "deadlock", code: "1213" }, "UPDATE");
  };

  await assert.rejects(transactions.run(blocked), { failure: "deadlock" });
  assert.equal(tries, 3);
});

onEachServer(
  "does not wait more than 5 seconds for who writes",
  async (context, database) => {
    const pool = database.pool(context);
    const holder = await pool.begin("read committed");
    await holder.query(insertCrate("a"));
    const other = database.transactions(context);
    const start = performance.now();
    await assert.rejects(
      other.run(async () => {
        await other.current?.query(insertCrate("b", "a"));
      }),
      { failure: "lock timeout" },
    );
    const waited = performance.now() - start;
    await holder.rollBack();
    pool.giveBack(holder);

    assert.ok(waited > 4_500 && waited < 6_500, `${waited} ms`);
  },
);
