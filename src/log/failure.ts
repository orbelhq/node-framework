import type { LogFields } from './fields.ts';
import { placesOf } from './places.ts';

/** An error as a line tells it: where to look, and never its text, which may hold the value of a client. */
export interface ErrorRecord {
  readonly type: string;
  readonly code: string | null;
  readonly places: readonly string[];
  readonly cause: ErrorRecord | null;
}

// How many causes of an error are told: one may name itself, or an error that does.
const deepest = 3;
const typeShape = /^\*?[A-Za-z_][A-Za-z0-9_.:\\<>$*]{0,198}$/;
const codeShape = /^[A-Za-z0-9_]{1,50}$/;

type Failure = Error & Readonly<Partial<Record<'code' | 'table' | 'constraint', unknown>>>;

function causeOf(error: unknown): unknown {
  if (!(error instanceof Error)) {
    return undefined;
  }

  const several: unknown = error instanceof AggregateError ? error.errors : [];

  return error.cause ?? (Array.isArray(several) ? (several[0] as unknown) : undefined);
}

/** The error, then its causes, as deep as a line tells them. */
export function chainOf(error: unknown): readonly unknown[] {
  const chain = [error];

  for (let cause = causeOf(error); cause instanceof Error && chain.length <= deepest; cause = causeOf(cause)) {
    chain.push(cause);
  }

  return chain;
}

/** The type of an error. `class CardMissing extends Error {}` inherits the name `Error`: its class says more. */
export function typeOf(error: Error): string {
  const names: readonly unknown[] = [error.name, error.constructor.name];
  const isNamed = [error, Object.getPrototypeOf(error) as object].some((owner) => Object.hasOwn(owner, 'name'));

  const known = names.filter((name) => typeof name === 'string' && typeShape.test(name)) as readonly string[];

  return known.at(isNamed ? 0 : -1) ?? 'Error';
}

function codeOf({ code }: Failure): string | null {
  return typeof code === 'string' && codeShape.test(code) ? code : null;
}

/** What a line tells of an error, whose places start from `root`. A text that was thrown has the type `string`. */
export function describeFailure(error: unknown, root: string): ErrorRecord {
  const tell = (one: unknown, cause: ErrorRecord | null): ErrorRecord =>
    one instanceof Error
      ? { type: typeOf(one), code: codeOf(one), places: placesOf(one, root), cause }
      : { type: typeof one, code: null, places: [], cause };
  const [first, ...causes] = chainOf(error);

  return tell(
    first,
    causes.reduceRight<ErrorRecord | null>((cause, one) => tell(one, cause), null),
  );
}

/** The table and the constraint that a database refused with, as fields of the line. */
export function factsOf(error: unknown): LogFields {
  const refusals = chainOf(error).filter((one): one is Failure => one instanceof Error);
  const facts = refusals.flatMap(({ table, constraint }) => Object.entries({ table, constraint }));

  return Object.fromEntries(facts.filter((fact): fact is [string, string] => typeof fact[1] === 'string'));
}
