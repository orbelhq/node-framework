import { Kysely, sql } from 'kysely';

import type { DatabaseDriver, Queries } from '../database/index.ts';

// What ends the name of a database that the tests erase.
const suffix = '_test';

/** How a server names the database that a connection has open, and what to renew there: with MySQL, the whole of it. */
interface Renewal {
  readonly opened: string;
  /** One script, that the server ends even when the tests are stopped in the middle. */
  readonly renew: (place: string) => string;
}

const renewals: Readonly<Record<string, Renewal>> = {
  mysql: {
    opened: 'SELECT DATABASE() AS name, DATABASE() AS place',
    renew: (place) => `DROP DATABASE ${place}; CREATE DATABASE ${place}`,
  },
  postgres: {
    opened: 'SELECT current_database() AS name, current_schema() AS place',
    renew: (place) => `DROP SCHEMA ${place} CASCADE; CREATE SCHEMA ${place}`,
  },
};

/**
 * The address of the database of the tests: in memory for SQLite, and `shop_test` beside `shop` on a server, with the
 * same user and the same options.
 */
export function testDatabaseUrl(url = 'sqlite:'): string {
  return url.startsWith('sqlite:') ? 'sqlite::memory:' : url.replace(/^[^?#]+/, `$&${suffix}`);
}

async function placeOf(queries: Queries, opened: string): Promise<string> {
  const { rows } = await sql.raw<{ name: string; place: string }>(opened).execute(queries);
  const { name, place } = rows[0] ?? { name: 'none', place: '' };

  if (!name.endsWith(suffix)) {
    throw new Error(`The tests erase their database, whose name ends with ${suffix}: ${name} is another one.`);
  }

  return place;
}

/**
 * Erases the database of a server, or the schema that PostgreSQL has open, for the migrations to write it again: a test
 * sees the rows that they add, and none of another test. The one of SQLite, in memory, is new already.
 */
export async function renewDatabase(driver: DatabaseDriver, url: string): Promise<void> {
  const renewal = renewals[driver.name];

  if (renewal === undefined) {
    return;
  }

  const { dialect, runScript } = (driver.openForScripts ?? driver.open)(url);
  const queries: Queries = new Kysely({ dialect });
  const { quote } = driver.columns;

  try {
    const place = await placeOf(queries, renewal.opened);

    await runScript(queries, renewal.renew(quote + place.replaceAll(quote, quote + quote) + quote));
  } finally {
    await queries.destroy();
  }
}
