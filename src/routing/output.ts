import { z } from 'zod';

import type { Page } from '../data/index.ts';
import { type JsonSchema, jsonSchemaOf } from '../validation/index.ts';

/** Shows a page, each of its rows with its declared fields only. */
export class PageOutput<P> {
  readonly #rows: z.ZodType;

  constructor(rows: z.ZodType) {
    this.#rows = rows;
  }

  jsonSchema(): JsonSchema {
    return jsonSchemaOf(this.#rows, 'output');
  }

  parse(page: P): unknown {
    return this.#rows.parse((page as Page<unknown>).rows);
  }
}

/** Shows a model that has a version of its own, which its `ETag` names. */
export class VersionedOutput<T> {
  readonly #shown: z.ZodType<unknown, T>;
  readonly #versionOf: (value: T) => number | string;

  constructor(shown: z.ZodType<unknown, T>, versionOf: (value: T) => number | string) {
    this.#shown = shown;
    this.#versionOf = versionOf;
  }

  versionOf(value: T): number | string {
    return this.#versionOf(value);
  }

  jsonSchema(): JsonSchema {
    return jsonSchemaOf(this.#shown, 'output');
  }

  parse(value: T): unknown {
    return this.#shown.parse(value);
  }
}

/**
 * What a route answers: a schema, a page of one, or a schema with the version of what it shows. The value goes through
 * it, so only the fields that it declares are sent, and one that breaks it is an error of the server.
 */
export type Output<T> = z.ZodType<unknown, T> | PageOutput<T> | VersionedOutput<T>;

/**
 * A model that has a version of its own, such as an aggregate, whose `ETag` is this version, `"3"`, and not that of its
 * JSON: `const OrderResponse = versioned(z.object({ ... }), (order) => order.version)`. The schema may leave the
 * version out: only the model needs it, in its field `version`. Give the type of the model when its version has
 * another name: `(order: Order) => order.revision`. The `200` of an action, such as
 * `POST /orders/{id}/pay`, has this tag too: the client sends it in the `If-Match` of its next change.
 *
 * The tag is the version alone, so a release that shows other fields for the same version keeps it: a client that sends
 * it back gets a `304`, and keeps the old fields until the version changes.
 */
export function versioned<T, V extends T = T & { readonly version: number | string }>(
  shown: z.ZodType<unknown, T>,
  versionOf: (value: V) => number | string,
): VersionedOutput<V> {
  return new VersionedOutput(shown as z.ZodType<unknown, V>, versionOf);
}

/** A page of values, answered in `data` with its position in `meta`: `.returns(pageOf(UserResponse))`. */
export function pageOf<T>(row: z.ZodType<unknown, T>): PageOutput<Page<T>> {
  return new PageOutput(z.array(row));
}

/** The JSON Schema of what a route answers in `data`. */
export function outputSchema(output: Output<unknown>): JsonSchema {
  return output instanceof z.ZodType ? jsonSchemaOf(output, 'output') : output.jsonSchema();
}

/** The query of a page. The bounds keep the offset an integer that the database holds. */
export const PageQuery = z.object({
  page: z.int().min(1).max(1_000_000_000).default(1),
  per_page: z.int().min(1).max(100).default(20),
});
