import { z } from 'zod';

import type { Page } from '../database/index.ts';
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

/**
 * What a route answers: a schema, or a page of one. The value goes through it, so only the fields that it declares are
 * sent, and one that breaks it is an error of the server.
 */
export type Output<T> = z.ZodType<unknown, T> | PageOutput<T>;

/** A page of values, answered in `data` with its position in `meta`: `returns: pageOf(UserResponse)`. */
export function pageOf<T>(row: z.ZodType<unknown, T>): PageOutput<Page<T>> {
  return new PageOutput(z.array(row));
}

/** The JSON Schema of what a route answers in `data`. */
export function outputSchema(output: Output<unknown>): JsonSchema {
  return output instanceof PageOutput ? output.jsonSchema() : jsonSchemaOf(output, 'output');
}

/** The query of a page. The bounds keep the offset an integer that the database holds. */
export const PageQuery = z.object({
  page: z.int().min(1).max(1_000_000_000).default(1),
  per_page: z.int().min(1).max(100).default(20),
});
