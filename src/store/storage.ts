import type { z } from 'zod';

import type { Database } from '../database/index.ts';
import { objectSchemaOf } from '../validation/index.ts';
import { Columns } from './columns.ts';
import { Rows } from './rows.ts';
import { type Model, Table, type TableOptions } from './table.ts';

/** The tables of the database, that its migrations created: `app.storage`. */
export class Storage {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  /** The table of a model: `storage.table('users', User, { unique: ['email'] })`. */
  table<T extends Model, Input>(
    name: string,
    schema: z.ZodType<T, Input>,
    { unique = [] }: TableOptions<T> = {},
  ): Table<T, Input> {
    const { properties: fields } = objectSchemaOf(schema);
    const columns = new Columns(fields, this.#database.driver);

    return new Table({ name, schema, unique, fields }, new Rows(this.#database, { name, columns }));
  }
}
