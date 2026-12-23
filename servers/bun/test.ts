// What the tests of `tests/http` use of `bun:test`, on the runner of Node.js and with the same matchers.
import { test as run } from 'node:test';
import { format } from 'node:util';

type Row = readonly unknown[];

function rowOf(value: unknown): Row {
  return Array.isArray(value) ? value : [value];
}

type Body = (...row: Row) => unknown;

function runRows(rows: readonly Row[], name: string, body: Body): void {
  const shown = name.split('%').length - 1;

  for (const row of rows) {
    test(format(name, ...row.slice(0, shown)), () => body(...row));
  }
}

function each(table: readonly unknown[]): (name: string, body: Body) => void {
  return runRows.bind(undefined, table.map(rowOf));
}

function runOne(name: string, body: () => unknown): void {
  void run(name, async () => {
    await body();
  });
}

export const test = Object.assign(runOne, { each });
export { expect } from 'expect';
