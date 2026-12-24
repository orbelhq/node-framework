import { sql } from 'kysely';

import { Database, type DatabaseDriver } from '../database/index.ts';

// What ends the name of a database that the tests erase.
const suffix = '_test';

// How a server names the database that a connection has open.
const names: Readonly<Record<string, string>> = {
  mysql: 'SELECT DATABASE() AS name',
  postgres: 'SELECT current_database() AS name',
};

/**
 * The address of the database of the tests: in memory for SQLite, and `shop_test` beside `shop` on a server, with the
 * same user and the same options.
 */
export function testDatabaseUrl(url = 'sqlite:'): string {
  return url.startsWith('sqlite:') ? 'sqlite::memory:' : url.replace(/^[^?#]+/, `$&${suffix}`);
}

async function checkName({ queries }: Database, query: string): Promise<void> {
  const { rows } = await sql.raw<{ name: string }>(query).execute(queries);
  const { name } = rows[0] ?? { name: 'none' };

  if (!name.endsWith(suffix)) {
    throw new Error(`The tests erase their database, whose name ends with ${suffix}: ${name} is another one.`);
  }
}

/**
 * Erases the database of a server, or the schema that PostgreSQL has open, for the migrations to write it again: a test
 * sees the rows that they add, and none of another test. The one of SQLite, in memory, is new already.
 */
export async function renewDatabase(driver: DatabaseDriver, url: string): Promise<void> {
  const query = names[driver.name];

  if (query === undefined) {
    return;
  }

  const database = new Database(url, [driver]);

  try {
    await checkName(database, query);
    await database.erase();
  } finally {
    await database.close();
  }
}
