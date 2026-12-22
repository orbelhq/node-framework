import type { z } from 'zod';

import type { Tables } from './rows.ts';
import { type Model, Table, type TableOptions } from './table.ts';

/** The tables of an API: `app.storage`, in JSON files or in its database. */
export class Storage {
  readonly #tables: Tables;

  constructor(tables: Tables) {
    this.#tables = tables;
  }

  /** The table of a model: `storage.table('users', User, { unique: ['email'] })`. */
  table<T extends Model, Input>(
    name: string,
    schema: z.ZodType<T, Input>,
    options: TableOptions<T> = {},
  ): Table<T, Input> {
    if (!/^[a-z][a-z\d]*(_[a-z\d]+)*$/.test(name)) {
      throw new TypeError(`${JSON.stringify(name)} is no name of a table: write it as order_lines.`);
    }

    return new Table(this.#tables, { ...options, name, schema });
  }
}
