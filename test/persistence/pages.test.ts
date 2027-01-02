import assert from "node:assert/strict";
import { InvalidCursor } from "../../src/persistence/page-cursor.ts";
import { idsOf, shortView } from "./page-walk.ts";
import { onEachServer, SERVERS_WITH_A_NETWORK } from "./servers.ts";
import { nameOf, orderView, Shop } from "./shop.ts";

const ORDERS = {
  up: "FROM orders ORDER BY priority",
  down: "FROM orders ORDER BY priority DESC",
  created: "FROM orders WHERE id <> 'a' OR 1 = 1 -- all of them",
  placed: "FROM orders ORDER BY placed_at",
  paid: "FROM orders ORDER BY is_paid",
  joined: `SELECT orders.id, priority, total, quantity FROM orders
    JOIN order_lines ON order_id = orders.id WHERE quantity = 1 ORDER BY quantity`,
} as const;
const FIRST_TO_LAST = [0, 1, 2, 3, 4, 5, 6];
const EXPECTED: Readonly<Record<keyof typeof ORDERS, readonly number[]>> = {
  up: [0, 2, 4, 6, 1, 3, 5],
  down: [5, 3, 1, 6, 4, 2, 0],
  created: FIRST_TO_LAST.toReversed(),
  placed: [5, 6, 0, 1, 2, 3, 4],
  paid: [4, 5, 6, 0, 1, 2, 3],
  joined: FIRST_TO_LAST,
};

onEachServer(
  "shows each thing once from page to page",
  async (context, database) => {
    const shop = await Shop.open(context, database);
    await shop.place(0, 7);
    await shop.change(
      "UPDATE orders SET is_paid = FALSE WHERE id > 'order 0003'",
      "UPDATE orders SET placed_at = '2027-01-02 03:04:05.1' WHERE id > 'order 0004'",
    );

    for (const order of [
      "up",
      "down",
      "created",
      "placed",
      "paid",
      "joined",
    ] as const) {
      const ids = await idsOf((cursor) =>
        shop.reads.page({ limit: 3, cursor }).of(shortView, ORDERS[order]),
      );

      assert.deepEqual(ids, EXPECTED[order].map(nameOf), order);
    }
  },
);

onEachServer(
  "follows a number that JavaScript would round",
  async (context, database) => {
    const shop = await Shop.open(context, database);
    await shop.place(0, 4);
    await shop.change(
      "UPDATE orders SET total = 999999999999999990 + priority",
      "UPDATE orders SET total = total + 2 WHERE id > 'order 0001'",
    );

    const ids = await idsOf((cursor) =>
      shop.reads
        .page({ limit: 1, cursor })
        .of(shortView, "FROM orders ORDER BY total"),
    );

    assert.deepEqual(ids, [0, 1, 2, 3].map(nameOf));
  },
);

onEachServer(
  "asks two questions for a page, whatever its length",
  async (context, database) => {
    const shop = await Shop.open(context, database);
    await shop.place(0, 1_000);
    const { items } = await shop.reads
      .page({ limit: 10, cursor: "" })
      .of(orderView, "FROM orders");
    const asked = shop.questions;
    await shop.reads
      .page({ limit: 999, cursor: "" })
      .of(orderView, "FROM orders");

    assert.equal(items.length, 10);
    assert.deepEqual([asked, shop.questions], [2, 4]);
  },
);

const WRONG_TIMES = [
  "never",
  "2027-01-02 03:04:05+99",
  "2027-01-02 03:04 No/Zone",
];

onEachServer(
  "says that a cursor is wrong when the database refuses it",
  async (context, database) => {
    const shop = await Shop.open(context, database);

    for (const wrong of WRONG_TIMES) {
      const parts = JSON.stringify(["placed_at", wrong, "a"]);
      const cursor = Buffer.from(parts).toString("base64url");
      const reader = shop.reads.page({ limit: 3, cursor });

      await assert.rejects(reader.of(shortView, ORDERS.placed), InvalidCursor);
    }
  },
  SERVERS_WITH_A_NETWORK.filter((server) => server.startsWith("postgresql")),
);

onEachServer(
  "keeps an error that the cursor did not cause",
  async (context, database) => {
    const shop = await Shop.open(context, database);
    const reader = shop.reads.page({ limit: 3, cursor: "" });

    await assert.rejects(
      reader.of(shortView, "FROM orders WHERE placed_at > ?", "never"),
      { failure: "wrong value" },
    );
  },
  SERVERS_WITH_A_NETWORK.filter((server) => server.startsWith("postgresql")),
);

onEachServer(
  "follows a column that the view does not show",
  async (context, database) => {
    const shop = await Shop.open(context, database);
    await shop.place(0, 4);
    await shop.change("UPDATE orders SET email = id");

    const ids = await idsOf((cursor) =>
      shop.reads
        .page({ limit: 2, cursor })
        .of(shortView, "FROM orders ORDER BY email"),
    );

    assert.deepEqual(ids, [0, 1, 2, 3].map(nameOf));
  },
);

onEachServer(
  "asks once more at the end of a list, unless it follows the identifier",
  async (context, database) => {
    const shop = await Shop.open(context, database);
    await shop.place(0, 2);
    const asked: number[] = [];

    for (const sql of ["FROM orders", ORDERS.up] as const) {
      await idsOf(async (cursor) => {
        const before = shop.questions;
        const found = await shop.reads
          .page({ limit: 1, cursor })
          .of(shortView, sql);
        asked.push(shop.questions - before);

        return found;
      });
    }

    assert.deepEqual(asked, [1, 1, 1, 2]);
  },
);

onEachServer(
  "says that the last page is the last one, even when it is full",
  async (context, database) => {
    const shop = await Shop.open(context, database);
    await shop.place(0, 3);

    const { items, nextCursor } = await shop.reads
      .page({ limit: 3, cursor: "" })
      .of(shortView, "FROM orders");

    assert.deepEqual([items.length, nextCursor], [3, null]);
  },
);
