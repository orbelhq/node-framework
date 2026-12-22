import type { Config } from '../config/index.ts';
import { Database, type DatabaseDriver } from '../database/index.ts';
import { JsonTables, SqlTables, Storage } from '../store/index.ts';

/** The database of `DATABASE_URL`, if there is one. */
export function databaseOf({ databaseUrl }: Config, drivers: readonly DatabaseDriver[]): Database | undefined {
  return databaseUrl === undefined ? undefined : new Database(databaseUrl, drivers);
}

/** The storage of an API: JSON files, or its database with `STORAGE_DRIVER=database`. */
export function storageOf({ storagePath, storesInDatabase }: Config, database: Database | undefined): Storage {
  if (!storesInDatabase) {
    return new Storage(new JsonTables(storagePath));
  }

  if (database === undefined) {
    throw new TypeError('STORAGE_DRIVER=database needs the DATABASE_URL of the database.');
  }

  return new Storage(new SqlTables(database));
}
