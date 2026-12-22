import type { JsonSchema } from '../validation/index.ts';
import type { PageRequest } from './page.ts';

/** The values of a row by field, as its storage gives them: its id with the others. */
export type Fields = Readonly<Record<string, unknown>>;

/** The rows whose fields hold these values, `null` for none, in the order of a field: `name`, or `-name`. */
export interface Query {
  readonly where: Fields;
  readonly sort: string;
}

/** The rows of a table: a JSON file, or a table of the database. */
export interface Rows {
  /** The rows of the ids that exist. */
  find(ids: readonly number[]): Promise<readonly Fields[]>;
  count(where: Fields): Promise<number>;
  /** One page of the rows of a query. The id settles equal values, so that pages never overlap. */
  select(query: Query, page: PageRequest): Promise<readonly Fields[]>;
  /** Stores a row, and gives it with its id. */
  insert(values: Fields): Promise<Fields>;
  /** Changes the fields given, and gives the whole row; `undefined` when it does not exist. */
  update(id: number, values: Fields): Promise<Fields | undefined>;
  /** Removes a row, and says whether it existed. No other row ever takes its id. */
  delete(id: number): Promise<boolean>;
  /** Runs a write with its checks. In files, no other write of the process runs meanwhile. */
  write<R>(work: () => Promise<R>): Promise<R>;
}

/** Opens the tables of a storage, by their name and the JSON Schemas of the fields of their model. */
export interface Tables {
  open(name: string, fields: Readonly<Record<string, JsonSchema>>): Rows;
}
