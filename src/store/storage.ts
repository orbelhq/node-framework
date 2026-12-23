import type { z } from 'zod';

import type { Queries } from '../database/index.ts';
import { objectSchemaOf } from '../validation/index.ts';
import { Columns } from './columns.ts';
import { Rows, type Source } from './rows.ts';
import { type Model, Table, type TableOptions } from './table.ts';

/** The tables of the database, that its migrations created: `app.storage`. */
export class Storage {
  readonly #database: Source;

  constructor(database: Source) {
    this.#database = database;
  }

  /**
   * The queries of the project, by Kysely, that no table writes. Those of a transaction are part of it:
   * `queries.$extendTables<{ users: User }>()` types them.
   */
  get queries(): Queries {
    return this.#database.queries;
  }

  /**
   * Stores several changes, or none of them when `work` throws:
   * `storage.transaction(async (stored) => { ... })`. Use only the tables and the queries of the storage that it gives:
   * SQLite has one connection, that the others would wait for. A transaction inside another one is a part of it.
   */
  async transaction<R>(work: (stored: Storage) => Promise<R>): Promise<R> {
    const { queries, driver } = this.#database;

    if (queries.isTransaction) {
      return work(this);
    }

    return queries.transaction().execute((transaction) => work(new Storage({ queries: transaction, driver })));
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
