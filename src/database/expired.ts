import type { Queries } from './driver.ts';

// A single DELETE of a large table would outlast the time of a query, be undone, and hold its rows until then.
const batch = 1000;

/** Deletes some of the rows that are over, and says whether others may be left. */
async function deleteBatch(queries: Queries, table: string, now: number): Promise<boolean> {
  const expired = queries.selectFrom(table).select('id').where('expires_at', '<=', now);
  const ids = (await expired.limit(batch).execute()).map(({ id }) => id);

  if (ids.length === 0) {
    return false;
  }

  // A row that was written again in the meantime stays.
  const deletion = queries.deleteFrom(table).where('id', 'in', ids).where('expires_at', '<=', now);
  const { numDeletedRows } = await deletion.executeTakeFirstOrThrow();

  // Another instance deletes the same rows when none is left. A transaction of MySQL would see them without end.
  return ids.length === batch && numDeletedRows > 0n;
}

/**
 * Deletes the rows of a table whose `expires_at`, in seconds since 1970, is over, a few at a time: the requests go on,
 * and several instances may do it at once.
 */
export async function deleteExpiredRows(queries: Queries, table: string): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  let isLeft = true;

  while (isLeft) {
    isLeft = await deleteBatch(queries, table, now);
  }
}
