import type { Fields } from './rows.ts';

type Compare = (one: Fields, other: Fields) => number;

/** Whether a row holds these values. A missing field is `null`. */
export function holds(row: Fields, where: Fields): boolean {
  return Object.entries(where).every(([field, value]) => (row[field] ?? null) === value);
}

function isMissing(value: unknown): boolean {
  return value === null || value === undefined;
}

// Texts follow the order of their characters, and a missing value comes first, as SQLite sorts them.
function compareValues(one: unknown, other: unknown): number {
  const [first, second] = [one, other] as [string, string];
  const presence = Number(isMissing(other)) - Number(isMissing(one));

  return presence || Number(first > second) - Number(first < second);
}

/** The order of a sort: `name`, or `-name` for the highest first. Rows that are equal keep the order they have. */
export function orderOf(sort: string): Compare {
  const field = sort.replace(/^-/, '');

  return sort === field
    ? (one, other) => compareValues(one[field], other[field])
    : (one, other) => compareValues(other[field], one[field]);
}
