import type { RowId } from '../database/index.ts';
import { NotFoundError, RefusedError } from '../domain/index.ts';

/** No row of the table has the id: the API answers 404. */
export class MissingRowError extends NotFoundError {
  override readonly name = 'MissingRowError';

  constructor(table: string, id: RowId) {
    super(`Nothing in ${table} has the id ${String(id)}.`);
  }
}

/** Another row holds the value of a unique field: the API answers 422 with the field. */
export class TakenError extends Error {
  override readonly name = 'TakenError';
  readonly field: string;

  constructor(field: string) {
    super(`The ${field} field is already taken.`);
    this.field = field;
  }
}

/** A constraint of the database refuses a write, such as two equal unique values at once: the API answers 409. */
export class ConflictError extends RefusedError {
  override readonly name = 'ConflictError';

  constructor(cause: unknown) {
    super('The request conflicts with what is stored, such as a value that must be unique.', { cause });
  }
}
