import { sql } from 'kysely';

import { databaseTimeouts } from '../config/index.ts';
import { type Connection, type DatabaseDriver, outagesOf, upsertOnConflict } from './driver.ts';
import { SqliteDialectFile } from './sqlite-dialect.ts';
import { busyCodes } from './sqlite-file.ts';
import { stopped } from './sqlite-thread.ts';

// A foreign key, a primary key and a unique value. A missing value is a bug instead.
const conflicts: ReadonlySet<unknown> = new Set([787, 1555, 2067]);

const outages = outagesOf(busyCodes, [stopped]);

function open(url: string, _maxConnections?: number, timeouts = databaseTimeouts): Connection {
  const file = new SqliteDialectFile(url.replace(/^sqlite:(\/\/)?/, ''));

  return {
    dialect: file.dialect(timeouts),
    // The transaction is the one of the only connection.
    runScript: async (_transaction, text) => {
      await file.connection().thread.ask({ action: 'script', text });
    },
  };
}

// The views go first, then the virtual tables, which take their own tables with them. The script is one transaction, so
// that an API that runs meanwhile sees the tables before it or none.
const eraser = `
  SELECT 'PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE; ' || coalesce(group_concat(statement, ' '), '')
    || ' COMMIT; PRAGMA foreign_keys = ON;' AS script
  FROM (
    SELECT 'DROP ' || type || ' IF EXISTS "' || replace(name, '"', '""') || '";' AS statement FROM sqlite_master
    WHERE type IN ('table', 'view') AND substr(name, 1, 7) <> 'sqlite_'
    ORDER BY type = 'table', sql NOT LIKE 'CREATE VIRTUAL%'
  )`;

/** SQLite, included in Node.js: `sqlite:storage/database.sqlite`. */
export const sqlite: DatabaseDriver = {
  name: 'sqlite',
  schemes: ['sqlite'],
  // Without AUTOINCREMENT, a new row may take the id of a deleted one.
  columns: { id: 'INTEGER PRIMARY KEY AUTOINCREMENT', time: 'TEXT', longText: 'TEXT', quote: '"' },
  open,
  isConflict: (error) => conflicts.has((error as { readonly errcode?: unknown }).errcode),
  outageOf: (error) => outages.get((error as { readonly errcode?: unknown }).errcode),
  eraser,
  keepsSchemaChanges: false,
  // Its first write gives a transaction the whole file: SQLite has no SELECT ... FOR UPDATE.
  lock: async (transaction, table, id) => {
    await sql`UPDATE ${sql.table(table)} SET id = id WHERE id = ${id}`.execute(transaction);
  },
  upsert: upsertOnConflict,
  toId: (id) => sql.val(id),
  toTime: (time) => time,
};
