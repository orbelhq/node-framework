import type { z } from 'zod';

type RawIssue<T extends z.core.$ZodIssueBase = z.core.$ZodIssue> = z.core.$ZodRawIssue<T>;

const types: Readonly<Record<string, string>> = {
  string: 'must be a string',
  int: 'must be an integer',
  number: 'must be a number',
  boolean: 'must be a boolean',
  array: 'must be an array',
  object: 'must be an object',
  file: 'must be a file',
};

const formats: Readonly<Record<string, string>> = {
  email: 'must be a valid email address',
  url: 'must be a valid URL',
  uuid: 'must be a UUID',
  date: 'must be a date such as 2026-12-31',
  datetime: 'must be a date and time such as 2026-12-31T20:00:00Z',
};

const units: Readonly<Record<string, string>> = { string: ' characters', array: ' values', file: ' bytes' };

interface Bound {
  readonly origin: string;
  readonly inclusive?: boolean | undefined;
  readonly exact?: boolean | undefined;
}

function bound({ origin, exact }: Bound, side: string, limit: number | bigint): string {
  return `must be ${exact === true ? 'exactly' : side} ${String(limit)}${units[origin] ?? ''}`;
}

// An empty text is a field that was not filled: `z.string().min(1)` requires it.
function isUnfilled({ origin, minimum }: Pick<z.core.$ZodIssueTooSmall, 'origin' | 'minimum'>): boolean {
  return origin === 'string' && minimum === 1;
}

function tooSmall(issue: RawIssue<z.core.$ZodIssueTooSmall>): string {
  return isUnfilled(issue)
    ? 'is required'
    : bound(issue, issue.inclusive === false ? 'more than' : 'at least', issue.minimum);
}

// What Zod knows of the schema or the check that refused the value, and does not say in its issue.
function definitionOf({ inst }: RawIssue): { readonly check?: string; readonly format?: string } {
  return Object(inst?._zod.def) as ReturnType<typeof definitionOf>;
}

function wrongType(issue: RawIssue<z.core.$ZodIssueInvalidType>): string {
  const expected = definitionOf(issue).format === 'safeint' ? 'int' : issue.expected;

  return types[expected] ?? `must be of type ${expected}`;
}

function wrongChoice(issue: RawIssue<z.core.$ZodIssueInvalidValue>): string {
  const isType = definitionOf(issue).check === 'mime_type';

  return `must be ${isType ? 'of type' : 'one of:'} ${issue.values.map(String).join(', ')}`;
}

type Reasons = {
  readonly [Code in RawIssue['code']]?: (issue: RawIssue<Extract<z.core.$ZodIssue, { code: Code }>>) => string;
};

const reasons: Reasons = {
  invalid_type: wrongType,
  invalid_format: ({ format }) => formats[format] ?? 'does not have the expected format',
  invalid_value: wrongChoice,
  too_small: tooSmall,
  too_big: (issue) => bound(issue, issue.inclusive === false ? 'less than' : 'at most', issue.maximum),
  not_multiple_of: ({ divisor }) => `must be a multiple of ${String(divisor)}`,
  unrecognized_keys: ({ keys }) => `has unknown fields: ${keys.join(', ')}`,
};

const absences = new Map<unknown, string>([
  [undefined, 'is required'],
  [null, 'must not be null'],
]);

function reasonOf(issue: RawIssue): string {
  const explain = (reasons[issue.code] ?? (() => 'is not valid')) as (issue: RawIssue) => string;

  return absences.get(issue.input) ?? explain(issue);
}

/**
 * The sentence of an issue, for the client: "The name field is required.". A message written in the schema itself goes
 * before it.
 */
export function sentenceOf(issue: RawIssue): string {
  const path = (issue.path ?? []).join('.');

  return `The ${path === '' ? 'request body' : `${path} field`} ${reasonOf(issue)}.`;
}
