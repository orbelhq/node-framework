import type { Issue, Outcome } from './schema.ts';

function join(field: string, path: string): string {
  return path === '' ? field : `${field}.${path}`;
}

/** The issues of an outcome; none when it passed. */
export function issuesOf(outcome: Outcome<unknown>): readonly Issue[] {
  return 'issues' in outcome ? outcome.issues : [];
}

/** The issues of a field, under its name; none when it passed. */
export function within(field: string, outcome: Outcome<unknown>): readonly Issue[] {
  return issuesOf(outcome).map(({ path, message }) => ({ path: join(field, path), message }));
}

/** The value of an outcome in a list, or an empty list when it was refused. */
export function valueOf<T>(outcome: Outcome<T>): readonly T[] {
  return 'value' in outcome ? [outcome.value] : [];
}

/** The sentences of the issues by field, as a 422 answers them: `{"name": ["The name field is required."]}`. */
export function messagesByField(issues: readonly Issue[]): Readonly<Record<string, readonly string[]>> {
  const sentences = issues.map(({ path, message }): [string, string[]] => [path, [`The ${path} field ${message}.`]]);

  return Object.fromEntries(sentences);
}
