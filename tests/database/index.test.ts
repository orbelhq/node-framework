import { expect, test } from 'bun:test';

import * as facade from '../../src/database/index.ts';

test('the module database exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual([
    'ConflictError',
    'Database',
    'Loan',
    'Renewal',
    'cutWhenSilent',
    'deleteExpiredRows',
    'findMigration',
    'lockForUpdate',
    'migrationLockTimeout',
    'migrationsFolder',
    'nextMigration',
    'outagesOf',
    'upsertOnConflict',
    'writeMigration',
  ]);
});
