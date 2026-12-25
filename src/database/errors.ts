import { RefusedError } from '../domain/index.ts';

/** A constraint of the database refuses a write, such as two equal unique values at once: the API answers 409. */
export class ConflictError extends RefusedError {
  override readonly name = 'ConflictError';

  constructor(cause: unknown) {
    super('The request conflicts with what is stored, such as a value that must be unique.', { cause });
  }
}
