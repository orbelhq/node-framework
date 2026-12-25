import { type RawBuilder, sql, type SqlBool } from 'kysely';

import type { Queries, RowId, Source } from '../database/index.ts';
import type { Columns } from './columns.ts';
import { ConflictError } from './errors.ts';
import type { PageRequest } from './page.ts';

/** The values of a row by field: its id with the others. */
export type Fields = Readonly<Record<string, unknown>>;

/** The rows whose fields hold these values, `null` for none, in the order of a field: `name`, or `-name`. */
export interface Query {
  readonly where: Fields;
  readonly sort: string;
}

function conditionOf([column, value]: readonly [string, unknown]): RawBuilder<SqlBool> {
  return value === null ? sql`${sql.ref(column)} IS NULL` : sql`${sql.ref(column)} = ${value}`;
}

/** The name of a table, and how its columns hold the fields of its model. */
export interface Mapping {
  readonly name: string;
  readonly columns: Columns;
}

type Insertion = ReturnType<ReturnType<Queries['insertInto']>['values']>;

/** The rows of a table of the database, that a migration created with a key `id`, an integer or a text. */
export class Rows {
  readonly #database: Source;
  readonly #mapping: Mapping;

  constructor(database: Source, mapping: Mapping) {
    this.#database = database;
    this.#mapping = mapping;
  }

  /** Whether other changes are part of the same transaction. */
  get isShared(): boolean {
    return this.#database.queries.isTransaction;
  }

  #matching(where: Fields): RawBuilder<SqlBool> {
    const conditions = Object.entries(this.#mapping.columns.write(where)).map(conditionOf);

    return sql.join([sql`1 = 1`, ...conditions], sql` AND `);
  }

  #read(rows: readonly Fields[]): readonly Fields[] {
    return rows.map((row) => this.#mapping.columns.read(row));
  }

  /** The rows of the ids that exist. */
  async find(ids: readonly RowId[]): Promise<readonly Fields[]> {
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

  /** One page of the rows of a query. The id settles equal values, so that pages never overlap. */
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

  /** Stores a row, and gives it with its id. */
  async insert(values: Fields): Promise<Fields> {
    return this.#one(await this.#insert(this.#mapping.columns.write(values)));
  }

  async #one(id: RowId): Promise<Fields> {
    const [row] = await this.find([id]);

    return row ?? {};
  }

  async #insert(values: Fields): Promise<RowId> {
    const insertion = this.#database.queries.insertInto(this.#mapping.name).values(values);
    const { id } = values;

    if (typeof id === 'string') {
      await insertion.execute();

      return id;
    }

    return this.#numbered(insertion);
  }

  // MySQL gives the last id, and the others the row.
  async #numbered(insertion: Insertion): Promise<number> {
    if (!this.#database.queries.getExecutor().adapter.supportsReturning) {
      return Number((await insertion.executeTakeFirstOrThrow()).insertId);
    }

    return Number((await insertion.returning('id').executeTakeFirstOrThrow()).id);
  }

  /** Changes the fields given of a row that exists, and gives it whole. */
  async update(id: RowId, values: Fields): Promise<Fields> {
    const { queries, driver } = this.#database;
    const written = this.#mapping.columns.write(values);

    // SQL changes one column or more.
    if (Object.keys(written).length > 0) {
      await queries.updateTable(this.#mapping.name).set(written).where('id', '=', driver.toId(id)).execute();
    }

    return this.#one(id);
  }

  /** Removes a row that exists. */
  async delete(id: RowId): Promise<void> {
    const { queries, driver } = this.#database;

    await queries.deleteFrom(this.#mapping.name).where('id', '=', driver.toId(id)).execute();
  }

  // The row that the transaction holds, as it is stored.
  async #held(id: RowId): Promise<Fields | undefined> {
    const { queries, driver } = this.#database;
    const selection = queries.selectFrom(this.#mapping.name).selectAll().where('id', '=', driver.toId(id));

    const rows = await (driver.readLatest?.(selection) ?? selection).execute();

    return this.#read(rows)[0];
  }

  /** Runs a write on a row, given as it is stored if it exists, that no other write changes meanwhile. */
  locked<R>(id: RowId, work: (stored: Fields | undefined) => Promise<R>): Promise<R> {
    const { driver } = this.#database;

    return this.write(() =>
      this.#database.transaction(async () => {
        await driver.lock(this.#database.queries, this.#mapping.name, id);

        return work(await this.#held(id));
      }),
    );
  }

  /**
   * Runs a write. The database refuses what the checks let through, as a `ConflictError`: two requests that take the
   * same value at the same time.
   */
  async write<R>(work: () => Promise<R>): Promise<R> {
    try {
      return await work();
    } catch (error) {
      throw this.#database.driver.isConflict(error) ? new ConflictError(error) : error;
    }
  }
}
