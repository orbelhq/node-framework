import { sql } from 'kysely';

import { type Database, deleteExpiredRows } from '../database/index.ts';
import { setHeaders } from '../headers/index.ts';
import type { Logger } from '../log/index.ts';
import { Problem } from '../problem/index.ts';
import type { Route } from '../routing/index.ts';
import type { Attempt } from './attempt.ts';
import { keptResponse, keptText } from './kept.ts';

// How long the key of a request that a crash cut short stays taken, in seconds.
const lease = 60;

// Kysely takes a type here, and no interface.
type Row = Readonly<{
  id: string;
  fingerprint: string;
  owner: string;
  /** Empty while the request runs. */
  response: string;
  /** In seconds since 1970. */
  expires_at: number;
}>;

// PostgreSQL gives a BIGINT as a text.
type Found = Pick<Row, 'fingerprint' | 'owner' | 'response'> & { readonly expires_at: number | string };

function now(): number {
  return Math.floor(Date.now() / 1000);
}

// For what is left of the lease of the request that runs, in seconds.
function stillRuns(left = 1): Problem {
  return new Problem(409, 'The first request with this Idempotency-Key still runs. Try again in a moment.', {
    headers: { 'Retry-After': String(Math.max(1, left)) },
  });
}

/** Leaves the transaction of a handler that answered a `5xx` without an error, so that it is rolled back. */
class FailedAnswer extends Error {
  readonly response: Response;

  constructor(response: Response) {
    super('The handler answered an error of the server.');
    this.response = response;
  }
}

// The answer that a row keeps for an attempt, none when the row is its own.
function answerOf(row: Found, attempt: Attempt): Response | undefined {
  if (row.owner === attempt.owner) {
    return undefined;
  }

  if (row.fingerprint !== attempt.fingerprint) {
    throw new Problem(422, 'This Idempotency-Key came with another request: send a new one.');
  }

  if (row.response === '') {
    throw stillRuns(Number(row.expires_at) - now());
  }

  return setHeaders(keptResponse(row.response), { 'Idempotent-Replayed': 'true' });
}

/**
 * The keys that the clients sent, in the table `idempotency_keys`, each with the answer that it got.
 *
 * A request first claims its key for the lease: others then see that it runs. Its transaction holds the row to its end,
 * so a request that lasts longer keeps its key, and one that a crash cut short gives it back.
 */
export class IdempotencyKeys {
  readonly #database: Database;
  readonly #lifetime: number;
  readonly #logger: Logger;

  /** Keeps each answer for `lifetime` seconds. */
  constructor(database: Database, lifetime: number, logger: Logger) {
    this.#database = database;
    this.#lifetime = lifetime;
    this.#logger = logger;
  }

  get #queries() {
    return this.#database.queries.$extendTables<{ idempotency_keys: Row }>();
  }

  /** The answer of an attempt: the one that its key already got, or else the one of `work`, which is then kept. */
  async answer(attempt: Attempt, work: () => Promise<Response>): Promise<Response> {
    return (await this.#claim(attempt)) ?? this.#keep(attempt, work);
  }

  // No row is left when another attempt has just given the key back.
  async #claim(attempt: Attempt): Promise<Response | undefined> {
    const row = (await this.#find(attempt)) ?? (await this.#take(attempt));

    if (row === undefined) {
      throw stillRuns();
    }

    return answerOf(row, attempt);
  }

  // Runs the work of an attempt that has its key, and keeps its answer in the same transaction: both are stored, or
  // none is. After an error or a 5xx, the key is given back.
  async #keep(attempt: Attempt, work: () => Promise<Response>): Promise<Response> {
    try {
      return await this.#database.transaction(async () => {
        await this.#hold(attempt);

        return this.#store(attempt, await work());
      });
    } catch (error) {
      await this.#release(attempt);

      if (error instanceof FailedAnswer) {
        return error.response;
      }

      throw error;
    }
  }

  #find({ id }: Attempt): Promise<Found | undefined> {
    return this.#queries
      .selectFrom('idempotency_keys')
      .select(['fingerprint', 'owner', 'response', 'expires_at'])
      .where('id', '=', id)
      .where('expires_at', '>', now())
      .executeTakeFirst();
  }

  // Adds the row of the attempt unless another one took the key in the meantime, and reads the one that is there.
  async #take(attempt: Attempt): Promise<Found | undefined> {
    const { id } = attempt;
    const row: Row = { ...attempt, response: '', expires_at: now() + lease };
    const insertion = this.#database.queries.insertInto('idempotency_keys').values(row);

    await this.#queries.deleteFrom('idempotency_keys').where('id', '=', id).where('expires_at', '<=', now()).execute();
    await this.#database.upsert(insertion, {}).execute();

    return this.#find(attempt);
  }

  // Locks the row until the end of the transaction. The time changes, as MySQL counts only the rows that do. Without a
  // row, the lease ended before the transaction began, and another attempt has the key.
  async #hold({ id, owner }: Attempt): Promise<void> {
    const { numUpdatedRows } = await this.#queries
      .updateTable('idempotency_keys')
      .set({ expires_at: sql`expires_at + 1` })
      .where('id', '=', id)
      .where('owner', '=', owner)
      .executeTakeFirstOrThrow();

    if (numUpdatedRows !== 1n) {
      throw stillRuns();
    }
  }

  // Without its owner, the row is no longer that of a request that runs: a release leaves it.
  async #store({ id }: Attempt, answer: Response): Promise<Response> {
    if (answer.status >= 500) {
      throw new FailedAnswer(answer);
    }

    const response = await keptText(answer);

    await this.#queries
      .updateTable('idempotency_keys')
      .set({ owner: '', response, expires_at: now() + this.#lifetime })
      .where('id', '=', id)
      .execute();

    return keptResponse(response);
  }

  // Gives the key back at once. Without its database, the end of the lease does: until then, the client reads a 409.
  async #release({ id, owner }: Attempt): Promise<void> {
    try {
      await this.#queries.deleteFrom('idempotency_keys').where('id', '=', id).where('owner', '=', owner).execute();
    } catch (error) {
      this.#logger.warn('an Idempotency-Key stays taken until the end of its lease', { error });
    }
  }

  /** Throws when a route is idempotent and the table of its keys cannot be read: each of its requests would fail. */
  async check(routes: readonly Route[]): Promise<void> {
    const route = routes.find(({ contract }) => contract.idempotent);

    if (route !== undefined) {
      await this.#readTable(`${route.method} ${route.path}`);
    }
  }

  async #readTable(route: string): Promise<void> {
    try {
      await this.#queries.selectFrom('idempotency_keys').select('id').limit(0).execute();
    } catch (cause) {
      const reason = `${route} is idempotent and needs the table idempotency_keys`;

      throw new Error(`${reason}: npx orbel make migration idempotency, then npx orbel migrate.`, { cause });
    }
  }

  /** Deletes the keys whose answer is no longer kept, when a route is idempotent. */
  async deleteExpired(routes: readonly Route[]): Promise<void> {
    if (routes.some(({ contract }) => contract.idempotent)) {
      await deleteExpiredRows(this.#database.queries, 'idempotency_keys');
    }
  }
}
