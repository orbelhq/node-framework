import { expect, test } from 'bun:test';

import type { DatabaseDriver } from './driver.ts';
import { sqlite } from './sqlite.ts';

test('SQLite is a driver', () => {
  const driver: DatabaseDriver = sqlite;

  expect([driver.name, driver.schemes, driver.openForScripts]).toEqual(['sqlite', ['sqlite'], undefined]);
});
