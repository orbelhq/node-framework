import assert from "node:assert/strict";
import { test } from "node:test";
import { view } from "../../src/application/view.ts";
import { Decimal, integer } from "../../src/domain/index.ts";
import { Reads } from "../../src/persistence/reads.ts";
import { Search } from "../../src/persistence/search.ts";
import type { Source } from "../../src/persistence/source.ts";
import { Sqlite } from "../../src/persistence/sqlite.ts";
import type { Statement } from "../../src/persistence/statement.ts";
import { StoredList } from "../../src/persistence/stored-list.ts";
import { onEachServer } from "./servers.ts";
import {
  Address,
  Email,
  Line,
  nameOf,
  orderId,
  orderView,
  Shop,
} from "./shop.ts";

const ALL = "FROM orders ORDER BY id";

const ORDER_12 = {
  id: "order 0012",
  status: "placed",
  priority: 1,
  total: new Decimal("12.5"),
  isPaid: true,
  placedAt: Temporal.Instant.from("2027-01-02T03:04:05.678Z"),
  email: null,
  address: null,
  lines: [
    new Line({ product: "first", quantity: 1 }),
    new Line({ product: "second", quantity: 2 }),
  ],
};

onEachServer("shows a thing with its lines", async (context, database) => {
  const shop = await Shop.open(context, database);
  await shop.place(12, 13);
  const sql = "FROM orders WHERE id = ?";

  assert.deepEqual(
    await shop.reads.get(orderView, sql, "order 0012"),
    ORDER_12,
  );
});

onEachServer("builds the values of a thing", async (context, database) => {
  const shop = await Shop.open(context, database);
  await shop.place(1, 2);
  await shop.change(
    "UPDATE orders SET email = 'a@b.test', address_city = 'Abidjan', address_street = 'Rue 12'",
    "DELETE FROM order_lines",
  );

  const [order] = await shop.reads.list(orderView, ALL);

  assert.deepEqual(order?.email, new Email({ value: "a@b.test" }));
  assert.deepEqual(
    order?.address,
    new Address({ city: "Abidjan", street: "Rue 12", floor: null }),
  );
  assert.deepEqual(order?.lines, []);
});

onEachServer(
  "asks as many questions for many things as for a few",
  async (context, database) => {
    const shop = await Shop.open(context, database);
    await shop.place(0, 10);
    const few = await shop.reads.list(orderView, ALL);
    const questions = shop.questions;
    await shop.place(10, 1_000);
    const all = await shop.reads.list(orderView, ALL);

    assert.deepEqual([few.length, questions], [10, 2]);
    assert.deepEqual([all.length, shop.questions], [1_000, 4]);
    assert.equal(all.at(-1)?.lines.length, 2);
  },
);

onEachServer("says which thing is missing", async (context, database) => {
  const shop = await Shop.open(context, database);
  const totalView = view({ version: integer() });

  await assert.rejects(
    shop.reads.get(orderView, "FROM orders WHERE id = ?", "unknown"),
    { code: "order_not_found", message: "This order does not exist." },
  );
  await assert.rejects(
    shop.reads.get(totalView, "SELECT 1 AS version FROM orders"),
    { code: "not_found", message: "This thing does not exist." },
  );
});

onEachServer(
  "does not blame the caller for a wrong line",
  async (context, database) => {
    const shop = await Shop.open(context, database);
    await shop.place(0, 1);
    await shop.change("UPDATE orders SET email = 'a'");

    await assert.rejects(shop.reads.list(orderView, ALL), {
      name: "Error",
      message: "The database holds a value that Email refuses.",
    });

    await shop.change("UPDATE orders SET email = NULL, status = 'lost'");

    await assert.rejects(shop.reads.list(orderView, ALL), {
      message:
        'The database holds a value that the field "status" of its view refuses.',
    });
  },
);

onEachServer(
  "gives the oldest identifiers first, in one question",
  async (context, database) => {
    const shop = await Shop.open(context, database);
    await shop.place(500, 1_000);
    await shop.place(0, 500);

    const ids = await shop.reads.ids(
      orderId,
      "SELECT orders.id FROM orders JOIN order_lines ON order_id = orders.id AND position = 0 WHERE order_id <> ?",
      "order 0000",
    );

    assert.equal(ids.length, 999);
    assert.deepEqual(ids, ids.toSorted());
    assert.equal(shop.questions, 1);
  },
);

test("gives one identifier more than it promises", async () => {
  const asked: Statement[] = [];
  const source: Source = {
    rows: async (statement) => {
      asked.push(statement);

      return [];
    },
  };
  await new Reads(source, new Sqlite("unused")).ids(
    orderId,
    "SELECT id FROM a",
  );

  assert.ok(asked[0]?.sql.endsWith(" LIMIT 100001"));
});

test("finds the lines of more things than one statement takes", async () => {
  const owners = Array.from({ length: 30_001 }, (_, at) => nameOf(at));
  const source: Source = {
    rows: async ({ values }) =>
      values.map((id) =>
        Object.fromEntries([
          ["order_id", id],
          ["product", "a"],
          ["quantity", 1n],
        ]),
      ),
  };
  const items = await new StoredList(Line, "order", "lines").itemsOf(
    owners,
    source,
  );

  assert.deepEqual([...items.keys()], owners);
});

onEachServer("adds numbers and counts lines", async (context, database) => {
  const shop = await Shop.open(context, database);
  await shop.place(0, 3);

  const [row] = await shop.reads.rows(
    "SELECT SUM(total) AS total, COUNT(*) AS orders, SUM(priority) AS priorities FROM orders WHERE id IN (?)",
    ["order 0001", "order 0002"],
  );

  assert.equal(row?.decimal("total").value, "4");
  assert.equal(row?.integer("orders"), 2);
  assert.equal(row?.integer("priorities"), 3);
});

onEachServer("searches as people type", async (context, database) => {
  const shop = await Shop.open(context, database);
  await shop.place(0, 1);
  await shop.change("UPDATE orders SET address_city = 'eclairs au cafe'");
  const sql = "SELECT id FROM orders WHERE 1 = 1 [AND address_city LIKE ?]";
  const found = await Promise.all(
    ["CAFÉ", null, "thé", "%"].map((typed) =>
      shop.reads.rows(sql, Search.contains(typed)),
    ),
  );

  assert.deepEqual(
    found.map((rows) => rows.length),
    [1, 1, 0, 0],
  );
});
