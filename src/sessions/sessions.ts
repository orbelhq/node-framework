import { createHash, randomBytes } from 'node:crypto';

import type { z } from 'zod';

import type { Database, Row, Table } from '../database/index.ts';
import { Problem } from '../problem/index.ts';
import type { Authenticator } from '../routing/index.ts';
import { check } from '../validation/index.ts';

/** What a session holds, and how long it lasts. */
export interface SessionOptions<T> {
  /** The values of a session, such as the id of an account. */
  readonly values: z.ZodType<T>;
  /** Seconds a session lasts, 2 hours by default. */
  readonly seconds?: number;
  /** The table of the sessions, `sessions` by default. Give each kind its own: a token then opens only its kind. */
  readonly table?: string;
}

/** A session that a request opened with its token. */
export interface Session<T> {
  readonly id: number;
  readonly values: T;
}

interface StoredSession {
  readonly hash: string;
  readonly expires: number;
  readonly values: unknown;
}

// How many old sessions a new one looks at, so that the expired ones never pile up.
const swept = { number: 1, size: 20 };

function hashOf(token: string): string {
  return createHash('sha256').update(token).digest('base64url');
}

// A header without a token gives a text that no session has.
function tokenOf(headers: Headers): string {
  return /^Bearer +(\S+)$/i.exec(String(headers.get('Authorization')))?.[1] ?? '';
}

// RFC 6750 §3: a request without a token learns the scheme only, one with a wrong token why it is refused.
function unauthorized(token: string): Problem {
  const [detail, challenge] =
    token === ''
      ? ['Send a session token.', 'Bearer']
      : ['The session token is wrong or expired.', 'Bearer error="invalid_token"'];

  return new Problem(401, detail, { headers: { 'WWW-Authenticate': challenge } });
}

/**
 * The sessions of an API: opaque tokens sent as `Authorization: Bearer <token>`. The database holds their SHA-256 only,
 * so a copy of it opens no session. A route asks for one with `session: sessions` in its contract.
 */
export class Sessions<T> implements Authenticator<Session<T>> {
  readonly #database: Database;
  readonly #table: Table<StoredSession>;
  readonly #options: Required<SessionOptions<T>>;

  constructor(database: Database, options: SessionOptions<T>) {
    this.#database = database;
    this.#options = { seconds: 7200, table: 'sessions', ...options };

    if (![Number.isSafeInteger(this.#options.seconds), this.#options.seconds > 0].every(Boolean)) {
      throw new RangeError('Sessions: seconds is a whole number from 1.');
    }

    this.#table = database.table<StoredSession>(this.#options.table, { unique: ['hash'] });
  }

  /** Starts a session, and returns its token: the only time it can be read. */
  start(values: T): string {
    const token = randomBytes(32).toString('base64url');
    const expires = Date.now() + this.#options.seconds * 1000;

    this.#sweep();
    this.#table.create({ hash: hashOf(token), expires, values: this.#options.values.parse(values) });

    return token;
  }

  /** Gives a session a new token, with the same values: do it when its rights change. The old one ends. */
  rotate(session: Session<T>): string {
    return this.#database.transaction(() => {
      this.end(session);

      return this.start(session.values);
    });
  }

  /** Ends a session. One that has already ended is no error. */
  end({ id }: Session<T>): void {
    if (this.#table.count({ where: { id } }) > 0) {
      this.#table.delete(id);
    }
  }

  /** The session of the token of a request. Throws a `401` without a valid one. */
  authenticate({ headers }: Request): Session<T> {
    const token = tokenOf(headers);
    const session = this.#find(token);

    if (session === undefined) {
      throw unauthorized(token);
    }

    return session;
  }

  #find(token: string): Session<T> | undefined {
    const stored = this.#table.first({ where: { hash: hashOf(token) } });

    return stored && stored.expires > Date.now() ? this.#open(stored) : undefined;
  }

  // The values were stored by an older version of the API, perhaps with another schema.
  #open({ id, values }: Row<StoredSession>): Session<T> | undefined {
    const { success, data: opened } = check(this.#options.values, values);

    return success ? { id, values: opened } : undefined;
  }

  // Every session lasts as long as the others: the oldest ids expire first.
  #sweep(): void {
    const now = Date.now();
    const expired = this.#table.list(swept).rows.filter(({ expires }) => expires <= now);

    expired.forEach(({ id }) => {
      this.#table.delete(id);
    });
  }
}
