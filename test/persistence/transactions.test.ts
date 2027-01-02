import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import type { Answer } from "../../src/persistence/connection.ts";
import { Statement } from "../../src/persistence/statement.ts";
import type { Transactions } from "../../src/persistence/transactions.ts";
import { insertCrate, onEachServer, type TestDatabase } from "./servers.ts";

const COUNT = new Statement("SELECT COUNT(*) AS crates FROM crates");
const NOT_AWAITED = /: The action ended before/;
const TOO_LATE = /: This came after the end/;
const NESTED = /: This is already one transaction/;

async function countCrates(
  context: TestContext,
  database: TestDatabase,
): Promise<number> {
  const { rows } = await database.pool(context).read(COUNT);

  return Number(rows[0]?.crates);
}

function store(
  transactions: Transactions,
  statement: Statement,
): Promise<Answer> | undefined {
  return transactions.current?.query(statement);
}

onEachServer("stores all of an action", async (context, database) => {
  const transactions = database.transactions(context);
  const result = await transactions.run(async () => {
    await store(transactions, insertCrate("a"));
    await store(transactions, insertCrate("b"));

    return "done";
  });

  assert.equal(result, "done");
  assert.equal(await countCrates(context, database), 2);
});

onEachServer(
  "stores nothing of an action that fails",
  async (context, database) => {
    const transactions = database.transactions(context);
    const failure = new Error("Refused by the business");

    await assert.rejects(
      transactions.run(async () => {
        await store(transactions, insertCrate("a"));
        throw failure;
      }),
      failure,
    );
    assert.equal(await countCrates(context, database), 0);
  },
);

onEachServer(
  "stores nothing after an error that the code hides",
  async (context, database) => {
    const transactions = database.transactions(context);

    await assert.rejects(
      transactions.run(async () => {
        await store(transactions, insertCrate("a"));
        await store(transactions, insertCrate("b", "a"))?.catch(
          () => undefined,
        );
      }),
      { failure: "duplicate", key: "crates_label" },
    );
    assert.equal(await countCrates(context, database), 0);
  },
);

onEachServer(
  "refuses an action that ends before its writes",
  async (context, database) => {
    const transactions = database.transactions(context);
    const late: Promise<void>[] = [];

    await assert.rejects(
      transactions.run(async () => {
        const write = store(transactions, insertCrate("a"));
        late.push(assert.rejects(Promise.resolve(write), TOO_LATE));
      }),
      NOT_AWAITED,
    );
    await Promise.all(late);
    assert.equal(await countCrates(context, database), 0);
  },
);

onEachServer(
  "refuses a write after the end of its transaction",
  async (context, database) => {
    const transactions = database.transactions(context);
    const late = Promise.withResolvers<void>();
    const refused = await transactions.run(async () => ({
      write: assert.rejects(
        late.promise.then(() => store(transactions, insertCrate("a"))),
        TOO_LATE,
      ),
    }));

    await transactions.run(async () => {
      await store(transactions, insertCrate("b"));
      late.resolve();
      await refused.write;
    });
    assert.equal(await countCrates(context, database), 1);
  },
);

onEachServer("keeps two actions apart", async (context, database) => {
  const transactions = database.transactions(context);
  const refused = new Error("Refused by the business");
  const storeTwo = (id: string): Promise<void> =>
    transactions.run(async () => {
      await store(transactions, insertCrate(id));
      await store(transactions, insertCrate(`${id}2`));

      if (id === "c") {
        throw refused;
      }
    });
  const ends = await Promise.allSettled(["a", "b", "c", "d"].map(storeTwo));

  assert.deepEqual(ends[2], { status: "rejected", reason: refused });
  assert.equal(await countCrates(context, database), 6);
});

onEachServer(
  "refuses a transaction in another one",
  async (context, database) => {
    const transactions = database.transactions(context);

    await assert.rejects(
      transactions.run(() => transactions.run(async () => undefined)),
      NESTED,
    );
  },
);
