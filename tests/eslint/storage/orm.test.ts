import { expect, test } from 'bun:test';

import { linesOf } from '../typed.ts';
import { service, users } from '../users.ts';

const model = `import type { InferSelectModel } from 'drizzle-orm';
import { index, integer, pgTable, text } from 'drizzle-orm/pg-core';
import { z } from 'zod';
const columns = { id: integer().primaryKey(), name: text() };
export const users = pgTable('users', columns, (table) => [index().on(table.name)]);
export type Row = InferSelectModel<typeof users>;
export const User = z.object({ id: z.int(), name: z.string() });
export type User = z.infer<typeof User>;`;
const queries = `import type { Database } from '@orbel/framework/database';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { PoolClient } from 'pg';
import { type Row, users } from './user.ts';
export class UserQueries {
  readonly #database: Database;
  constructor(database: Database) { this.#database = database; }
  all(): Promise<Row[]> {
    return this.#database.connection((client: PoolClient) => drizzle({ client }).select().from(users));
  }
}`;

const cases = {
  'a mapping, in the routes': users({
    'src/users/user.ts': model,
    'src/users/user.routes.ts': `import { type Row, User, users } from './user.ts';
export const shown = users; // refused
export const named = users.name; // refused
export const nameOf = (row: Row) => [User, row.name];`,
  }),
  'the queries of an ORM, in the routes': users({
    'src/users/user.ts': model,
    'src/users/user.queries.ts': queries,
    'src/users/user.routes.ts': `import type { App } from '@orbel/framework';
import { UserQueries } from './user.queries.ts';
export const users = (app: App) => new UserQueries(app.database).all(); // refused`,
  }),
  'the connection of a driver, in the controller': users({
    'src/users/user.controller.ts': `import type { App } from '@orbel/framework';
import type { Pool } from 'pg';
export const users = (pool: Pool) => pool.query(''); // refused
export const all = (app: App) => app.database.connection((client: object) => [client]); // refused`,
  }),
  'a query of Kysely that a service gives': users({
    'src/users/user.service.ts': `${service}
export const late = (database: Database) => database.queries.selectFrom('users'); // refused
export const rows = (database: Database) => database.queries.selectFrom('users').selectAll().execute();`,
  }),
  'the rows of a query, in the routes': users({
    'src/users/user.reads.ts': `export interface Late { readonly name: unknown }`,
    'src/users/user.service.ts': `${service}
export const rows = (database: Database) => database.queries.selectFrom('users').selectAll().execute();`,
    'src/users/user.routes.ts': `import type { App } from '@orbel/framework';
import { rows } from './user.service.ts';
export const users = async (app: App) => (await rows(app.database)).map((row) => row['name']);`,
  }),
};
const lines = await linesOf(cases);

test.each(Object.keys(cases))('by an ORM or a driver, %s', (name) => {
  expect(lines.refused[name]).toEqual(lines.marked[name]);
});
