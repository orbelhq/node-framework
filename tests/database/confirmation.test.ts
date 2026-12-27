import { Kysely, sql } from 'kysely';
import { expect, test } from 'bun:test';

import { confirmedDialect } from '../../src/database/confirmation.ts';
import { sqlite } from '../../src/database/sqlite.ts';

test('an error is heard, then confirmed on its connection, and the request gets its translation', async () => {
  const told: unknown[] = [];
  const queries = new Kysely<unknown>({
    dialect: confirmedDialect(sqlite.open('sqlite::memory:').dialect, {
      hear: (error) => told.push(error),
      confirm: (errors) => Promise.resolve(void told.push(...errors)),
      translate: (error) => (told.length > 2 ? undefined : new Error('translated', { cause: error })),
    }),
  });
  const failing = (): Promise<unknown> => sql`NOPE`.execute(queries).catch((error: unknown) => error);
  const [translated, plain] = [await failing(), await failing()] as readonly Error[];

  expect(translated).toMatchObject({ message: 'translated', cause: told[0] });
  expect(plain).toBe(told[2] as Error);
  expect(told).toEqual([told[0], told[0], told[2], told[2]]);
  await queries.destroy();
});
