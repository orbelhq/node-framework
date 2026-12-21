import type { DatabaseSync, StatementSync } from 'node:sqlite';

import { MissingRowError, TakenError } from './errors.ts';
import { Page, pageMeta, type PageRequest } from './page.ts';
import { checkName, fieldExpression, orderClause, type SqlValue, toSql, whereClause } from './sql.ts';

/** A stored model, with the id its table gave it. */
export type Row<T> = T & { readonly id: number };

/** How a table keeps its rows. */
export interface TableOptions<T> {
  /** The fields that no two rows share. A missing or `null` value is never a duplicate. */
  readonly unique?: readonly (keyof T & string)[];
}

type Scalar = string | number | boolean | null;

/** Which rows a list holds, and in which order. */
export interface Selection<T> {
  /** The value of each field to match; an `undefined` one is left out, as a filter the client did not send. */
  readonly where?: { readonly [Name in keyof Row<T>]?: (Row<T>[Name] & Scalar) | undefined };
  /** A field, or `-field` for the highest first; the id by default. */
  readonly sort?: (keyof Row<T> & string) | `-${keyof Row<T> & string}` | undefined;
}

/** The fields to change. An `undefined` one is left as it is, as a field the client did not send. */
export type Changes<T> = { readonly [Name in keyof T]?: T[Name] | undefined };

function sentOf(changes: object): object {
  return Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined));
}

interface Statements {
  readonly find: StatementSync;
  readonly insert: StatementSync;
  readonly replace: StatementSync;
  readonly remove: StatementSync;
}

function prepareStatements(connection: DatabaseSync, table: string): Statements {
  return {
    find: connection.prepare(`SELECT id, document FROM "${table}" WHERE id = ?`),
    insert: connection.prepare(`INSERT INTO "${table}" (document) VALUES (?) RETURNING id, document`),
    replace: connection.prepare(`UPDATE "${table}" SET document = ? WHERE id = ? RETURNING id, document`),
    remove: connection.prepare(`DELETE FROM "${table}" WHERE id = ? RETURNING id, document`),
  };
}

function uniqueIndex(table: string, field: string): string {
  return `${table}_${checkName(field)}_unique`;
}

function toRow<T>(record: Readonly<Record<string, unknown>>): Row<T> {
  return { ...(JSON.parse(String(record['document'])) as T), id: Number(record['id']) };
}

/** What a table needs from its database: its connection, and the transaction its changes run in. */
export interface Connection {
  readonly sqlite: DatabaseSync;
  readonly transaction: <R>(work: () => R) => R;
}

/** The rows of one model. Each is a JSON document, so the model changes without a migration while it is designed. */
export class Table<T extends object> {
  readonly #name: string;
  readonly #connection: Connection;
  readonly #unique: readonly string[];
  readonly #statements: Statements;

  constructor(connection: Connection, { name, unique = [] }: TableOptions<T> & { readonly name: string }) {
    this.#name = checkName(name);
    this.#connection = connection;
    this.#unique = unique;
    this.#create();
    this.#statements = prepareStatements(connection.sqlite, name);
  }

  #create(): void {
    const { sqlite } = this.#connection;
    const name = this.#name;

    sqlite.exec(`CREATE TABLE IF NOT EXISTS "${name}"
      (id INTEGER PRIMARY KEY AUTOINCREMENT, document TEXT NOT NULL) STRICT`);

    for (const field of this.#unique) {
      const index = uniqueIndex(name, field);

      sqlite.exec(`CREATE UNIQUE INDEX IF NOT EXISTS "${index}" ON "${name}" (${fieldExpression(field)})`);
    }
  }

  /** The row of the id. Throws a `MissingRowError` when there is none. */
  find(id: number): Row<T> {
    return this.#present(id, this.#statements.find.get(id));
  }

  /** The first row that the selection keeps, if any. */
  first(selection: Selection<T>): Row<T> | undefined {
    return this.#select(selection, { number: 1, size: 1 })[0];
  }

  /** One page of the rows that the selection keeps. */
  list(page: PageRequest, selection: Selection<T> = {}): Page<Row<T>> {
    return new Page(this.#select(selection, page), pageMeta(page, this.count(selection)));
  }

  /** How many rows the selection keeps. */
  count(selection: Selection<T> = {}): number {
    const { clause, values } = this.#filter(selection);
    const counted = this.#connection.sqlite.prepare(`SELECT count(*) AS total FROM "${this.#name}" ${clause}`);

    return Number(counted.get(...values)?.['total']);
  }

  /** Stores a new row. Throws a `TakenError` when another row holds one of its unique values. */
  create(values: T): Row<T> {
    return this.#write(() => toRow(this.#statements.insert.get(JSON.stringify(values)) ?? {}));
  }

  /** Changes the fields given and keeps the others. Throws as `find` and `create` do. */
  update(id: number, changes: Changes<T>): Row<T> {
    return this.#connection.transaction(() => this.#change(id, changes));
  }

  /** Removes the row of the id. Throws a `MissingRowError` when there is none. */
  delete(id: number): void {
    this.#present(id, this.#statements.remove.get(id));
  }

  #change(id: number, changes: Changes<T>): Row<T> {
    const document = JSON.stringify({ ...this.find(id), ...sentOf(changes), id: undefined });

    return this.#write(() => this.#present(id, this.#statements.replace.get(document, id)));
  }

  #present(id: number, record: Record<string, unknown> | undefined): Row<T> {
    if (record === undefined) {
      throw new MissingRowError(this.#name, id);
    }

    return toRow(record);
  }

  #filter({ where = {} }: Selection<T>): { readonly clause: string; readonly values: readonly SqlValue[] } {
    const sent = Object.entries<Scalar | undefined>(where).flatMap(([field, value]) =>
      value === undefined ? [] : [{ field, value: toSql(value) }],
    );

    return { clause: whereClause(sent.map(({ field }) => field)), values: sent.map(({ value }) => value) };
  }

  #select(selection: Selection<T>, { number, size }: PageRequest): readonly Row<T>[] {
    const { clause, values } = this.#filter(selection);
    const order = orderClause(selection.sort ?? 'id');
    const query = `SELECT id, document FROM "${this.#name}" ${clause} ${order} LIMIT ? OFFSET ?`;
    const records = this.#connection.sqlite.prepare(query).all(...values, size, (number - 1) * size);

    return records.map((record) => toRow(record));
  }

  #write(work: () => Row<T>): Row<T> {
    try {
      return work();
    } catch (error) {
      throw this.#explain(error);
    }
  }

  // SQLite names the index that refused the row: "UNIQUE constraint failed: index 'users_email_unique'".
  #explain(error: unknown): unknown {
    const field = this.#unique.find((name) => String(error).includes(`index '${uniqueIndex(this.#name, name)}'`));

    return field === undefined ? error : new TakenError(field, error);
  }
}
