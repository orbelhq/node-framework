// What the tests of `tests/http` use of `bun:test`, on the runner of Node.js and with the same matchers.
import { mock, test } from 'node:test';
import { format } from 'node:util';

type Row = readonly unknown[];

function rowOf(value: unknown): Row {
  return Array.isArray(value) ? value : [value];
}

type Body = (...row: Row) => unknown;

function runOne(name: string, body: () => unknown): void {
  void test(name, async () => {
    await body();
  });
}

function runRows(rows: readonly Row[], name: string, body: Body): void {
  const shown = name.split('%').length - 1;

  for (const row of rows) {
    runOne(format(name, ...row.slice(0, shown)), () => body(...row));
  }
}

function each(table: readonly unknown[]): (name: string, body: Body) => void {
  return runRows.bind(undefined, table.map(rowOf));
}

const testOrRows = Object.assign(runOne, { each });

export const jest = {
  useFakeTimers: (): void => {
    mock.timers.enable({ apis: ['setTimeout'] });
  },
  advanceTimersByTime: (milliseconds: number): void => {
    mock.timers.tick(milliseconds);
  },
  useRealTimers: (): void => {
    mock.timers.reset();
  },
};

export { testOrRows as test };
export { expect } from 'expect';
