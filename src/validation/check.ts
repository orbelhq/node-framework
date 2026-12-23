import type { z } from 'zod';

import { sentenceOf } from './sentences.ts';

const params = { error: sentenceOf };

/** Checks a value that came from outside, with the sentences of the API. */
export function check<T>(schema: z.ZodType<T>, value: unknown): z.ZodSafeParseResult<T> {
  return schema.safeParse(value, params);
}

/** Checks the input of a request: its schema may wait, for a rule that reads the database. */
export function checkInput<T>(schema: z.ZodType<T>, value: unknown): Promise<z.ZodSafeParseResult<T>> {
  return schema.safeParseAsync(value, params);
}

function toMessage({ message }: z.core.$ZodIssue): string {
  return message;
}

/** The sentences of the issues in one text. */
export function messageOf({ issues }: z.ZodError): string {
  return issues.map(toMessage).join(' ');
}

/** The sentences of the issues by field, as a 422 answers them: `{"name": ["The name field is required."]}`. */
export function messagesByField({ issues }: z.ZodError): Readonly<Record<string, readonly string[]>> {
  const byField = Map.groupBy(issues, ({ path }) => path.join('.'));
  const sentences = Array.from(byField, ([field, grouped]) => [field, grouped.map(toMessage)] as const);

  return Object.fromEntries(sentences);
}

function nested(value: unknown): readonly (readonly [string, unknown])[] {
  return typeof value === 'object' && value !== null ? Object.entries(value) : [];
}

function nulPaths(value: unknown, path: readonly string[]): readonly string[] {
  if (typeof value === 'string' && value.includes('\0')) {
    return [path.join('.')];
  }

  return nested(value).flatMap(([name, part]) => nulPaths(part, [...path, name]));
}

/** The sentence of each text that holds a NUL character, by field: no database keeps them all the same. */
export function nulFields(value: unknown): Readonly<Record<string, readonly string[]>> {
  return Object.fromEntries(
    nulPaths(value, []).map((name) => [name, [`The ${name} field must not contain the NUL character.`]]),
  );
}
