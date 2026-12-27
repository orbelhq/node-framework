// What a service writes with Kysely, on each server: the tests of `tests/database` have it on SQLite.
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';

import { type Generated, type Selectable, sql } from 'kysely';

import { ConflictError, found, type Page, sorted } from '@orbel/framework/data';
import { Database, type Source } from '@orbel/framework/database';
import { NotFoundError, RefusedError } from '@orbel/framework/domain';
import { mysql } from '@orbel/framework/mysql';
import { postgres } from '@orbel/framework/postgres';

interface MemberTable {
  readonly id: Generated<number>;
  readonly name: string;
  readonly active: boolean;
}

type Member = Selectable<MemberTable>;

const url = String(process.env['DATABASE_URL']);
const database = new Database(url, [postgres, mysql], { readUrl: url });

/** The service that `orbel make resource` writes, with a rule of its own. */
class MemberService {
  readonly #database: Database;

  constructor(given: Database) {
    this.#database = given;
  }

  get #tables() {
    return this.#database.queries.$extendTables<{ service_members: MemberTable }>();
  }

  list(source: Source, number: number): Promise<Page<Member>> {
    const rows = source.queries.$extendTables<{ service_members: MemberTable }>().selectFrom('service_members');

    return source.page(
      rows
        .selectAll()
        .orderBy(...sorted<'name'>('-name'))
        .orderBy('id'),
      { number, size: 2 },
    );
  }

  add(name: string): Promise<number> {
    return this.#database.insertedId(this.#tables.insertInto('service_members').values({ name, active: true }));
  }

  deactivate(id: number): Promise<void> {
    return this.#database.transaction(async () => {
      const { active } = found(await this.#database.hold(this.#tables, 'service_members', id));

      if (!active) {
        throw new RefusedError('The member is already deactivated.');
      }

      await this.#tables.updateTable('service_members').set({ active: false }).where('id', '=', id).execute();
    });
  }
}

const members = new MemberService(database);

/**
 * Deactivates the first member in a transaction, then the second, which another request deactivates in between. Gives
 * what ends the transaction.
 */
async function deactivateBoth(): Promise<unknown> {
  const [started, between] = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
  const both = database.transaction(async () => {
    await members.deactivate(1);
    started.resolve(undefined);
    await between.promise;
    await members.deactivate(2);
  });

  await started.promise;
  await members.deactivate(2);
  between.resolve(undefined);

  return both.catch((error: unknown) => error);
}

beforeEach(async () => {
  await sql`DROP TABLE IF EXISTS service_members`.execute(database.queries);
  await sql`CREATE TABLE service_members (id ${sql.raw(database.driver.columns.id)}, name VARCHAR(20) UNIQUE,
    active BOOLEAN)`.execute(database.queries);
});

await test('each new row gives the id that its table numbered it with', async () => {
  assert.deepEqual([await members.add('a'), await members.add('b')], [1, 2]);
});

await test('two new rows with the same unique value at once leave one, and a conflict', async () => {
  const outcomes = await Promise.allSettled([members.add('a'), members.add('a')]);
  const reasons = outcomes.flatMap((outcome) => (outcome.status === 'rejected' ? [outcome.reason as unknown] : []));

  assert.equal(reasons.length, 1);
  assert.ok(reasons[0] instanceof ConflictError);
});

await test('a page is read and counted, on the database and on its replica', async () => {
  for (const name of ['a', 'b', 'c']) {
    await members.add(name);
  }

  for (const source of [database, database.replica]) {
    const { rows, meta } = await members.list(source, 1);

    assert.deepEqual([rows.map(({ name }) => name), meta.total, meta.last_page], [['c', 'b'], 3, 2]);
    assert.deepEqual((await members.list(source, 2)).rows, [{ id: 1, name: 'a', active: true }]);
    assert.deepEqual((await members.list(source, 3)).rows, []);
  }
});

await test('of two requests that hold a row at once, the second reads what the first stored', async () => {
  const id = await members.add('a');
  const outcomes = await Promise.allSettled([members.deactivate(id), members.deactivate(id)]);
  const reasons = outcomes.flatMap((outcome) => (outcome.status === 'rejected' ? [outcome.reason as unknown] : []));

  assert.equal(reasons.length, 1);
  assert.ok(reasons[0] instanceof RefusedError);
  await assert.rejects(members.deactivate(id + 1), NotFoundError);
});

await test('a transaction that has read already holds a row as another request stored it in between', async () => {
  await members.add('a');
  await members.add('b');

  const refused = await deactivateBoth();
  const { rows } = await members.list(database, 1);

  // MariaDB may end the transaction instead: nothing of it is stored either, and the client sends its request again.
  assert.ok(refused instanceof RefusedError || database.outageOf(refused) === 'busy');
  assert.deepEqual(
    rows.map(({ active }) => active),
    [false, true],
  );
});

await test('an id that no row has is missing, one of the largest that JavaScript counts too', async () => {
  await assert.rejects(members.deactivate(Number.MAX_SAFE_INTEGER), NotFoundError);
});

after(async () => {
  await sql`DROP TABLE IF EXISTS service_members`.execute(database.queries);
  await database.close();
});
