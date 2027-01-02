import type { Page } from "../../src/application/page.ts";
import { view } from "../../src/application/view.ts";
import { decimal, integer } from "../../src/domain/index.ts";
import { orderId } from "./shop.ts";

export const shortView = view({
  id: orderId,
  priority: integer(),
  total: decimal(),
});

type Short = Page<{ readonly id: string }>;

/** The identifiers of a whole list, read page by page. */
export async function idsOf(
  read: (cursor: string) => Promise<Short>,
  cursor = "",
): Promise<readonly string[]> {
  const { items, nextCursor } = await read(cursor);
  const ids = items.map(({ id }) => id);

  return nextCursor === null
    ? ids
    : [...ids, ...(await idsOf(read, nextCursor))];
}
