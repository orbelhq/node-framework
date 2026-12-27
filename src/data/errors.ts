export { ConflictError } from '../database/index.ts';

/** Another row holds the value of a unique field: the API answers 422 with the field. */
export class TakenError extends Error {
  override readonly name = 'TakenError';
  readonly field: string;

  constructor(field: string) {
    super(`The ${field} field is already taken.`);
    this.field = field;
  }
}
