import { NotFoundError, RefusedError } from '../domain/index.ts';
import { Problem } from '../problem/index.ts';
import { ConflictError } from './errors.ts';

// How many causes of an error are read: one may name itself.
const deepest = 3;

function withCauses(error: unknown, depth = deepest): readonly Error[] {
  return error instanceof Error && depth >= 0 ? [error, ...withCauses(error.cause, depth - 1)] : [];
}

// What the project throws once it knows what the error of the database means. A conflict is what Orbel knows of it.
function isDecided(error: unknown): boolean {
  return (
    [RefusedError, NotFoundError, Problem].some((type) => error instanceof type) && !(error instanceof ConflictError)
  );
}

/** An error and its causes, unless the project has already said what they mean. */
export function causesOf(error: unknown): readonly Error[] {
  return isDecided(error) ? [] : withCauses(error);
}
