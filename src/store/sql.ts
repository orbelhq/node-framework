import { type RawBuilder, sql, type SqlBool } from 'kysely';

import type { Database } from '../database/index.ts';
import type { JsonSchema } from '../validation/index.ts';
import { Columns } from './columns.ts';
import { ConflictError } from './errors.ts';
import type { PageRequest } from './page.ts';
import type { Fields, Query, Rows, Tables } from './rows.ts';

function conditionOf([column, value]: readonly [string, unknown]): RawBuilder<SqlBool> {
  return value === null ? sql`${sql.ref(column)} IS NULL` : sql`${sql.ref(column)} = ${value}`;
}

/** The name of a table, and how its columns hold the fields of its model. */
interface Mapping {
  readonly name: string;
  readonly columns: Columns;
}

/** The rows of a table of the database, that a migration created with an integer key `id`. */
class SqlRows implements Rows {
  readonly #database: Database;
  readonly #mapping: Mapping;

  constructor(database: Database, mapping: Mapping) {
    this.#database = database;
    this.#mapping = mapping;
  }

  #matching(where: Fields): RawBuilder<SqlBool> {
    const conditions = Object.entries(this.#mapping.columns.write(where)).map(conditionOf);

    return sql.join([sql`1 = 1`, ...conditions], sql` AND `);
  }

  #read(rows: readonly Fields[]): readonly Fields[] {
    return rows.map((row) => this.#mapping.columns.read(row));
  }

  async find(ids: readonly number[]): Promise<readonly Fields[]> {
    // SQL has no empty list.
    if (ids.length === 0) {
      return [];
    }

    const { queries, driver } = this.#database;
    const asked = ids.map(driver.toId);

    return this.#read(await queries.selectFrom(this.#mapping.name).selectAll().where('id', 'in', asked).execute());
  }

  async count(where: Fields): Promise<number> {
    const { total } = await this.#database.queries
      .selectFrom(this.#mapping.name)
      .select(({ fn }) => fn.countAll().as('total'))
      .where(this.#matching(where))
      .executeTakeFirstOrThrow();

    return Number(total);
  }

  async select({ where, sort }: Query, { number, size }: PageRequest): Promise<readonly Fields[]> {
    const field = sort.replace(/^-/, '');
    const rows = await this.#database.queries
      .selectFrom(this.#mapping.name)
      .selectAll()
      .where(this.#matching(where))
      .orderBy(field, sort === field ? 'asc' : 'desc')
      .orderBy('id')
      .limit(size)
      .offset((number - 1) * size)
      .execute();

    return this.#read(rows);
  }

  async insert(values: Fields): Promise<Fields> {
    const [row] = await this.find([await this.#insert(this.#mapping.columns.write(values))]);

    return row ?? {};
  }

  // MySQL gives the last id, and the others the row.
  async #insert(values: Fields): Promise<number> {
    const { queries } = this.#database;
    const insertion = queries.insertInto(this.#mapping.name).values(values);

    if (!queries.getExecutor().adapter.supportsReturning) {
      return Number((await insertion.executeTakeFirstOrThrow()).insertId);
    }

    return Number((await insertion.returning('id').executeTakeFirstOrThrow()).id);
  }

  async update(id: number, values: Fields): Promise<Fields | undefined> {
    const { queries, driver } = this.#database;
    const written = this.#mapping.columns.write(values);

    // SQL changes one column or more.
    if (Object.keys(written).length > 0) {
      await queries.updateTable(this.#mapping.name).set(written).where('id', '=', driver.toId(id)).execute();
    }

    return (await this.find([id]))[0];
  }

  async delete(id: number): Promise<boolean> {
    const { queries, driver } = this.#database;
    const deletion = queries.deleteFrom(this.#mapping.name).where('id', '=', driver.toId(id));

    return (await deletion.executeTakeFirstOrThrow()).numDeletedRows > 0;
  }

  /** The database refuses what the checks let through: two requests that take the same value at the same time. */
  async write<R>(work: () => Promise<R>): Promise<R> {
    try {
      return await work();
    } catch (error) {
      throw this.#database.driver.isConflict(error) ? new ConflictError(error) : error;
    }
  }
}

/** The tables of a database: `storage.table('users', User)` is its table `users`. */
export class SqlTables implements Tables {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  open(name: string, fields: Readonly<Record<string, JsonSchema>>): Rows {
    return new SqlRows(this.#database, { name, columns: new Columns(fields, this.#database.driver) });
  }
}
