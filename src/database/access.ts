import { CompiledQuery, type QueryResult, sql } from 'kysely';

import type { Execute } from './confirmation.ts';
import type { Access, Connection, DatabaseDriver, Queries } from './driver.ts';
import { lentFailures } from './loan.ts';

// The error of several addresses, such as those of localhost, has a code and no message.
function reasonOf({ message, code }: { readonly message?: string; readonly code?: string }): string {
  return message === '' ? String(code) : String(message);
}

// SQLite has no replica: it does not say.
const unknownAccess = 'SELECT NULL AS access';

type AccessRow = Readonly<{ access: Access | null }>;

/** Knows whether the server of a database takes writes: one that became a replica only reads. */
export class ServerAccess {
  readonly #driver: DatabaseDriver;
  readonly #connection: Connection;
  readonly #onAccess: ((access: Access) => void) | undefined;
  #last: Access | undefined;
  #told: Access = 'read_write';

  /** `onAccess` hears that the server stops, or starts again, to take writes. */
  constructor(driver: DatabaseDriver, connection: Connection, onAccess?: (access: Access) => void) {
    this.#driver = driver;
    this.#connection = connection;
    this.#onAccess = onAccess;
  }

  /** What the server last said, at a `ping` or a refusal. SQLite never says it. */
  get last(): Access | undefined {
    return this.#last;
  }

  /** Throws when the database does not answer. One that only reads does. */
  async ping(queries: Queries): Promise<void> {
    try {
      await this.#ask((query) => sql.raw<AccessRow>(query).execute(queries));
    } catch (cause) {
      throw new Error(`The database of DATABASE_URL does not answer: ${reasonOf(cause as Error)}`, { cause });
    }
  }

  /**
   * The errors that come from a server that only reads. A mistake in the code may have the same one, such as a write in
   * a transaction that was asked to only read: the server says which one it is, on the connection of the refusal. When
   * it does not answer, there is none.
   */
  async refusalsOf(errors: readonly unknown[], execute: Execute): Promise<readonly unknown[]> {
    const suspects = [...errors, ...lentFailures(this.#connection)].filter((error) => this.#driver.isReadOnly?.(error));

    if (suspects.length === 0) {
      return [];
    }

    const access = await this.#ask((query) => execute(CompiledQuery.raw(query))).catch(() => undefined);

    return access === 'read_only' ? suspects : [];
  }

  async #ask(run: (query: string) => Promise<QueryResult<AccessRow>>): Promise<Access | undefined> {
    const { access: query = unknownAccess } = this.#driver;
    const { rows } = await run(query);
    const access = rows[0]?.access ?? undefined;

    this.#note(access);

    return access;
  }

  #note(access: Access | undefined): void {
    if (access === 'read_only') {
      // Another server may have taken over: the next queries look for it on new connections.
      this.#connection.renew?.();
    }

    this.#last = access;
    this.#tell(access ?? this.#told);
  }

  #tell(access: Access): void {
    if (access !== this.#told) {
      this.#told = access;
      this.#onAccess?.(access);
    }
  }
}
