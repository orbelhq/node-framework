import type { InsertQueryBuilder, InsertResult, Kysely, Selectable } from 'kysely';

import { BrokenRule } from '../problem/index.ts';
import type { DatabaseDriver, Insertion, Queries, RowId } from './driver.ts';

/** Stores one row, and gives the id that its table numbered it with. */
export async function insertedId<DB, TB extends keyof DB>(
  queries: Queries,
  insertion: InsertQueryBuilder<DB, TB, InsertResult>,
): Promise<number> {
  // MySQL gives the last id, and the others the row.
  if (!queries.getExecutor().adapter.supportsReturning) {
    return Number((await insertion.executeTakeFirstOrThrow()).insertId);
  }

  const { id } = await (insertion as unknown as Insertion).returning('id').executeTakeFirstOrThrow();

  return Number(id);
}

/** A table, among the queries of the transaction that is open. */
export interface HeldTable<DB, T extends keyof DB & string> {
  readonly driver: DatabaseDriver;
  readonly tables: Kysely<DB>;
  readonly table: T;
}

/** Holds a row until the transaction ends, and gives it as it is stored, if it exists. */
export async function heldRow<DB, T extends keyof DB & string>(
  { driver, tables, table }: HeldTable<DB, T>,
  id: RowId,
): Promise<Selectable<DB[T]> | undefined> {
  if (!tables.isTransaction) {
    throw new BrokenRule('A row is held until the end of its transaction: call hold inside database.transaction.');
  }

  const transaction = tables as unknown as Queries;

  await driver.lock(transaction, table, id);

  const selection = transaction.selectFrom(table).selectAll().where('id', '=', driver.toId(id));
  const row = await (driver.readLatest?.(selection) ?? selection).executeTakeFirst();

  return row as Selectable<DB[T]> | undefined;
}
