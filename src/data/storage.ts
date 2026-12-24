import type { z } from 'zod';

import type { Queries, Source } from '../database/index.ts';
import { objectSchemaOf } from '../validation/index.ts';
import { Columns } from './columns.ts';
import { Rows } from './rows.ts';
import { type Model, Table, type TableOptions } from './table.ts';

/** The tables of the database, that its migrations created: `app.storage`. */
export class Storage {
  readonly #database: Source;

  constructor(database: Source) {
    this.#database = database;
  }

  /**
   * The same tables, read on the replica that `DATABASE_READ_URL` names, or on the database itself without one:
   * `app.storage.replica.table('users', User)`. A replica is late by a moment: read there what may be a little
   * old, such as a report. Inside a transaction, it reads in that transaction. It refuses to write, but
   * cannot see a write inside a statement of `sql`: only the server of a real replica refuses that one.
   */
  get replica(): Storage {
    return new Storage(this.#database.replica);
  }

  /**
   * The queries of the project, by Kysely, that no table writes. Those of a transaction are part of it:
   * `queries.$extendTables<{ users: User }>()` types them.
   */
  get queries(): Queries {
    return this.#database.queries;
  }

  /**
   * Stores several changes, or none of them when `work` throws: `storage.transaction(async () => { ... })`. Every table
   * and query of the API is part of it there, as long as `work` awaits them. A transaction inside another one is a part
   * of it.
   */
  transaction<R>(work: () => Promise<R>): Promise<R> {
    return this.#database.transaction(work);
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
