import type { Fields } from "../domain/field-type.ts";
import type { AnyView, View } from "./view.ts";

/** One page of a list. */
export interface Page<Item> {
  readonly items: readonly Item[];
  /** What the caller sends to get the next page, null on the last one. */
  readonly nextCursor: string | null;
}

/** A page, whatever it shows. */
export interface AnyPage {
  readonly item: AnyView;
}

export interface PageOf<Shape extends Fields> extends AnyPage {
  readonly item: View<Shape>;
}

/** For a read that shows a list, one page at a time. */
export function page<const Shape extends Fields>(
  item: View<Shape>,
): PageOf<Shape> {
  return { item };
}

export function isPage(value: unknown): value is Page<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    "items" in value &&
    Array.isArray(value.items) &&
    "nextCursor" in value &&
    (value.nextCursor === null || typeof value.nextCursor === "string")
  );
}
