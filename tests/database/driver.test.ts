import { expect, test } from 'bun:test';

import type { DatabaseDriver } from '../../src/database/driver.ts';
import { sqlite } from '../../src/database/sqlite.ts';

test('SQLite is a driver', () => {
  const driver: DatabaseDriver = sqlite;

  expect([driver.name, driver.schemes, driver.openForScripts]).toEqual(['sqlite', ['sqlite'], undefined]);
});
