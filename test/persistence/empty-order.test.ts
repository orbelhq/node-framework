import assert from "node:assert/strict";
import { view } from "../../src/application/view.ts";
import { text } from "../../src/domain/index.ts";
import type { PageReader } from "../../src/persistence/page-reader.ts";
import { idsOf, shortView } from "./page-walk.ts";
import { onEachServer } from "./servers.ts";
import { orderId, orderView, Shop } from "./shop.ts";

const EMPTY = {
  message:
    "A page follows email, which can be empty or is not a simple value (H5).",
};

onEachServer(
  "refuses to follow a field that can be empty",
  async (context, database) => {
    const shop = await Shop.open(context, database);
    const reader = shop.reads.page({ limit: 1, cursor: "" });

    await assert.rejects(
      reader.of(orderView, "FROM orders ORDER BY email"),
      EMPTY,
    );
  },
);

onEachServer(
  "never loses a line whose column is empty",
  async (context, database) => {
    const shop = await Shop.open(context, database);
    await shop.place(0, 4);
    await shop.change("UPDATE orders SET email = id WHERE id <> 'order 0002'");
    const shownView = view({ id: orderId, email: text() });
    const up = "FROM orders ORDER BY email";
    const down = "FROM orders ORDER BY email DESC";

    for (const limit of [1, 2, 3, 4]) {
      const page = (cursor: string): PageReader =>
        shop.reads.page({ limit, cursor });

      await assert.rejects(
        idsOf((cursor) => page(cursor).of(shortView, up)),
        EMPTY,
      );
      await assert.rejects(
        idsOf((cursor) => page(cursor).of(shownView, down)),
        EMPTY,
      );
    }
  },
);
