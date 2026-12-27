import { NotFoundError } from '../domain/index.ts';

/** Accepts a stored row before a write, or throws, as `precondition.on(UserResponse)` does for `If-Match`. */
export type Check<T> = (stored: T) => void;

/**
 * The row that a query found. Without one, throws a `NotFoundError`, which the API answers with 404:
 * `found(await tables.selectFrom('users').selectAll().where('id', '=', id).executeTakeFirst())`.
 */
export function found<T>(row: T | undefined, message = 'Nothing has this id.'): T {
  if (row === undefined) {
    throw new NotFoundError(message);
  }

  return row;
}

/**
 * The column and the direction of a sort that a request gave: `orderBy(...sorted('-name'))` for the last names first.
 * The params of the domain list the sorts that it takes: `z.enum(['id', '-id'])`.
 */
export function sorted<C extends string>(sort: C | `-${C}`): [column: C, direction: 'asc' | 'desc'] {
  return sort.startsWith('-') ? [sort.slice(1) as C, 'desc'] : [sort as C, 'asc'];
}
