import type { z } from 'zod';

import type { RowId } from '../database/index.ts';
import { check, type JsonSchema, messageOf } from '../validation/index.ts';
import { BrokenRule } from '../problem/index.ts';
import { ConflictError, MissingRowError, TakenError } from './errors.ts';
import { Page, pageMeta, type PageRequest } from './page.ts';
import type { Fields, Query, Rows } from './rows.ts';

/** What every model has: the number that its table gives it, or the text that its domain does, such as a UUID. */
export interface Model {
  readonly id: RowId;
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

/** The values of a new row: the fields of the model, without the id that the table numbers. */
export type NewRow<Input> = Input extends { readonly id: string } ? Input : Omit<Input, 'id'>;

/** The fields to change. An `undefined` one is left as it is, as a field the client did not send. */
export type Changes<Input> = { readonly [Name in Exclude<keyof Input, 'id'>]?: Input[Name] | undefined };

/** Refuses the stored row, by an error, when it may not be written over: such as the `precondition` of a request. */
export type Check<T> = (stored: T) => void;

/** The model of a table: its schema and the JSON Schema of its fields, and those that no two rows share. */
export interface TableModel<T, Input> extends Required<TableOptions<T>> {
  readonly name: string;
  readonly schema: z.ZodType<T, Input>;
  readonly fields: Readonly<Record<string, JsonSchema>>;
}

async function checkFree(rows: Rows, where: Fields, id: RowId | undefined): Promise<void> {
  const holders = await rows.select({ where, sort: 'id' }, { number: 1, size: 2 });
  const isTaken = holders.some((row) => row['id'] !== id);

  if (isTaken) {
    throw new TakenError(Object.keys(where).join());
  }
}

/**
 * The rows of one model, read and written through its schema. A model whose fields have defaults names both of its
 * types: `Table<User, z.input<typeof User>>`.
 */
export class Table<T extends Model, Input = T> {
  readonly #model: TableModel<T, Input>;
  readonly #rows: Rows;

  constructor(model: TableModel<T, Input>, rows: Rows) {
    this.#model = model;
    this.#rows = rows;
  }

  /**
   * One page of the rows that the selection keeps, which it counts too: on a large table, filter and sort by columns
   * that have an index.
   */
  async paginate(page: PageRequest, selection: Selection<T> = {}): Promise<Page<T>> {
    const query = this.#queryOf(selection);
    const total = await this.#rows.count(query.where);
    const meta = pageMeta(page, total);
    // The database would read every row to find that none is left.
    const rows = page.number > meta.last_page ? [] : await this.#rows.select(query, page);

    return new Page(
      rows.map((row) => this.#toModel(row)),
      meta,
    );
  }

  /** The first row that the selection keeps, if any. */
  async first(selection: Selection<T>): Promise<T | undefined> {
    const rows = await this.#rows.select(this.#queryOf(selection), { number: 1, size: 1 });

    return rows.map((row) => this.#toModel(row))[0];
  }

  /** The row of the id. Throws a `MissingRowError` when there is none. */
  async find(id: T['id']): Promise<T> {
    const [row] = await this.#rows.find([id]);

    return this.#present(id, row);
  }

  /** The rows of the ids that exist, by id, in one read: the authors of a page of books. */
  async findMany(ids: readonly T['id'][]): Promise<ReadonlyMap<T['id'], T>> {
    const rows = await this.#rows.find([...new Set(ids)]);
    const models = rows.map((row) => this.#toModel(row));

    return new Map(models.map((model) => [model.id, model]));
  }

  /**
   * Stores a new row, with the text `id` that its domain gave it when the table does not number its rows. Throws a
   * `TakenError` when another row holds one of its unique values.
   */
  create(values: NewRow<Input>): Promise<T> {
    const sent = this.#sentOf(values);

    return this.#retried(() => this.#rows.write(() => this.#insert(sent)));
  }

  /** Changes the fields given and keeps the others, once `check` accepts the row. Throws as `find` and `create` do. */
  update(id: T['id'], changes: Changes<Input>, check?: Check<T>): Promise<T> {
    return this.change(id, (stored) => {
      check?.(stored);

      return changes;
    });
  }

  /**
   * Applies a rule of the model as one step: it gets the stored row, and gives the fields to change or throws to
   * refuse. Of two requests at once, the second gets what the first stored. The rule may run no query.
   */
  change(id: T['id'], rule: (stored: T) => Changes<Input>): Promise<T> {
    return this.#retried(() => this.#rows.locked(id, (row) => this.#change(this.#present(id, row), rule)));
  }

  /** Removes the row of the id, once `check` accepts it. Throws a `MissingRowError` when there is none. */
  delete(id: T['id'], check?: Check<T>): Promise<void> {
    return this.#rows.locked(id, async (row) => {
      const stored = this.#present(id, row);

      check?.(stored);
      await this.#rows.delete(id);
    });
  }

  // Two requests that take a unique value at once both pass the check, and the database refuses the second, which
  // stored nothing. Run again, its check finds the value and names the field; another conflict is refused again. A
  // transaction that several changes share cannot go on after a refusal in PostgreSQL: its caller runs it again.
  async #retried(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (error instanceof ConflictError && !this.#rows.isShared) {
        return write();
      }

      throw error;
    }
  }

  async #insert(values: Fields): Promise<T> {
    await this.#checkUnique(values);

    return this.#toModel(await this.#rows.insert(values));
  }

  async #change(stored: T, rule: (stored: T) => Changes<Input>): Promise<T> {
    const { id } = stored;
    const changes = this.#sentOf(rule(stored));

    await this.#checkUnique(changes, id);

    return this.#toModel(await this.#rows.update(id, changes));
  }

  async #checkUnique(values: Fields, id?: RowId): Promise<void> {
    const given = ['id', ...this.#model.unique].filter((field) => (values[field] ?? null) !== null);

    for (const field of given) {
      await checkFree(this.#rows, { [field]: values[field] }, id);
    }
  }

  #queryOf({ where = {}, sort = 'id' }: Selection<T>): Query {
    this.#checkFields([sort.replace(/^-/, '')]);

    return { where: this.#sentOf(where), sort };
  }

  // The types already say so, except for a wider value or a sort that a request gave without a check.
  #checkFields(names: readonly string[]): void {
    const unknown = names.find((name) => !Object.hasOwn(this.#model.fields, name));

    if (unknown !== undefined) {
      throw new BrokenRule(`The model of ${this.#model.name} has no field ${JSON.stringify(unknown)}.`);
    }
  }

  #sentOf(values: object): Fields {
    const sent = Object.entries(values).filter(([, value]) => value !== undefined);

    this.#checkFields(sent.map(([name]) => name));

    return Object.fromEntries(sent);
  }

  #present(id: RowId, row: Fields | undefined): T {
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
