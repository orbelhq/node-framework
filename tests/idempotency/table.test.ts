import { expect, test } from 'bun:test';

import { sqlite } from '../../src/database/sqlite.ts';
import { keysTable } from '../../src/idempotency/table.ts';
import { mysql } from '../../src/mysql/index.ts';

test('the answer of a request has the longest text of the database', () => {
  expect(keysTable(sqlite)).toContain('response TEXT NOT NULL');
  expect(keysTable(mysql)).toContain('response MEDIUMTEXT NOT NULL');
});
