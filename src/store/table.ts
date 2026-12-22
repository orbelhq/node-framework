import type { z } from 'zod';

import { check, type JsonSchema, messageOf, objectSchemaOf } from '../validation/index.ts';
import { MissingRowError, TakenError } from './errors.ts';
import { Page, pageMeta, type PageRequest } from './page.ts';
import type { Fields, Query, Rows, Tables } from './rows.ts';

/** What every model has: the id that its table gives it. */
export interface Model {
  readonly id: number;
}

/** How a table keeps its rows. */
export interface TableOptions<T> {
  /** The fields that no two rows share. A missing or `null` value is never a duplicate. */
  readonly unique?: readonly (keyof T & string)[];
}

type Scalar = string | number | boolean | null;

/** Which rows are read, and in which order. */
export interface Selection<T> {
  /** The value of each field to match; an `undefined` one is left out, as a filter the client did not send. */
  readonly where?: { readonly [Name in keyof T]?: (T[Name] & Scalar) | undefined };
  /** A field, or `-field` for the highest first; the id by default. */
  readonly sort?: (keyof T & string) | `-${keyof T & string}` | undefined;
}

/** The values of a new row: the fields of the model, without its id. */
export type NewRow<Input> = Omit<Input, 'id'>;

/** The fields to change. An `undefined` one is left as it is, as a field the client did not send. */
export type Changes<Input> = { readonly [Name in keyof NewRow<Input>]?: NewRow<Input>[Name] | undefined };

/** The model of a table: its schema, and the fields that no two rows share. */
export interface TableModel<T, Input> extends TableOptions<T> {
  readonly name: string;
  readonly schema: z.ZodType<T, Input>;
}

/**
 * The rows of one model, read and written through its schema. A model whose fields have defaults names both of its
 * types: `Table<User, z.input<typeof User>>`.
 */
export class Table<T extends Model, Input = T> {
  readonly #model: TableModel<T, Input>;
  readonly #fields: Readonly<Record<string, JsonSchema>>;
  readonly #rows: Rows;

  constructor(tables: Tables, model: TableModel<T, Input>) {
    this.#model = model;
    this.#fields = objectSchemaOf(model.schema).properties;
    this.#rows = tables.open(model.name, this.#fields);
  }

  /** One page of the rows that the selection keeps. */
  async paginate(page: PageRequest, selection: Selection<T> = {}): Promise<Page<T>> {
    const query = this.#queryOf(selection);
    const total = await this.#rows.count(query.where);
    const rows = await this.#rows.select(query, page);

    return new Page(
      rows.map((row) => this.#toModel(row)),
      pageMeta(page, total),
    );
  }

  /** The first row that the selection keeps, if any. */
  async first(selection: Selection<T>): Promise<T | undefined> {
    const rows = await this.#rows.select(this.#queryOf(selection), { number: 1, size: 1 });

    return rows.map((row) => this.#toModel(row))[0];
  }

  /** The row of the id. Throws a `MissingRowError` when there is none. */
  async find(id: number): Promise<T> {
    const [row] = await this.#rows.find([id]);

    return this.#present(id, row);
  }

  /** The rows of the ids that exist, by id, in one read: the authors of a page of books. */
  async findMany(ids: readonly number[]): Promise<ReadonlyMap<number, T>> {
    const rows = await this.#rows.find([...new Set(ids)]);
    const models = rows.map((row) => this.#toModel(row));

    return new Map(models.map((model) => [model.id, model]));
  }

  /** Stores a new row. Throws a `TakenError` when another row holds one of its unique values. */
  create(values: NewRow<Input>): Promise<T> {
    const sent = this.#sentOf(values);

    return this.#rows.write(() => this.#insert(sent));
  }

  /** Changes the fields given and keeps the others. Throws as `find` and `create` do. */
  update(id: number, changes: Changes<Input>): Promise<T> {
    const sent = this.#sentOf(changes);

    return this.#rows.write(() => this.#change(id, sent));
  }

  /** Removes the row of the id. Throws a `MissingRowError` when there is none. */
  async delete(id: number): Promise<void> {
    const isDeleted = await this.#rows.write(() => this.#rows.delete(id));

    if (!isDeleted) {
      throw new MissingRowError(this.#model.name, id);
    }
  }

  async #insert(values: Fields): Promise<T> {
    await this.#checkUnique(values);

    return this.#toModel(await this.#rows.insert(values));
  }

  async #change(id: number, values: Fields): Promise<T> {
    await this.#checkUnique(values, id);

    return this.#present(id, await this.#rows.update(id, values));
  }

  async #checkUnique(values: Fields, id?: number): Promise<void> {
    const { unique = [] } = this.#model;
    const given = unique.filter((field) => (values[field] ?? null) !== null);

    for (const field of given) {
      await this.#checkFree({ [field]: values[field] }, id);
    }
  }

  async #checkFree(where: Fields, id: number | undefined): Promise<void> {
    const holders = await this.#rows.select({ where, sort: 'id' }, { number: 1, size: 2 });
    const isTaken = holders.some((row) => row['id'] !== id);

    if (isTaken) {
      throw new TakenError(Object.keys(where).join());
    }
  }

  #queryOf({ where = {}, sort = 'id' }: Selection<T>): Query {
    this.#checkFields([sort.replace(/^-/, '')]);

    return { where: this.#sentOf(where), sort };
  }

  // The types already say so, except for a wider value or a sort that a request gave without a check.
  #checkFields(names: readonly string[]): void {
    const unknown = names.find((name) => !Object.hasOwn(this.#fields, name));

    if (unknown !== undefined) {
      throw new TypeError(`The model of ${this.#model.name} has no field ${JSON.stringify(unknown)}.`);
    }
  }

  #sentOf(values: object): Fields {
    const sent = Object.entries(values).filter(([, value]) => value !== undefined);

    this.#checkFields(sent.map(([name]) => name));

    return Object.fromEntries(sent);
  }

  #present(id: number, row: Fields | undefined): T {
    if (row === undefined) {
      throw new MissingRowError(this.#model.name, id);
    }

    return this.#toModel(row);
  }

  #toModel(row: Fields): T {
    const { success, data: model, error } = check(this.#model.schema, row);

    if (!success) {
      throw new Error(
        `The row ${String(row['id'])} of ${this.#model.name} does not fit its model: ${messageOf(error)}`,
      );
    }

    return model;
  }
}
