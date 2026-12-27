import {
  Kysely,
  type KyselyPlugin,
  type OperationNode,
  RawNode,
  type SelectQueryBuilder,
  SelectQueryNode,
} from 'kysely';

import type { Database, DatabaseOptions, Source } from './database.ts';
import { confirmedDialect, type Listener } from './confirmation.ts';
import type { Connection, DatabaseDriver, Queries } from './driver.ts';
import { type Page, type PageRequest, readPage } from './page.ts';

function refusal(): Error {
  return new TypeError('The replica only reads: write with the storage itself, not with its replica.');
}

// PostgreSQL writes in a `WITH` too. Only the server knows what a query written in SQL does.
function isRead(node: OperationNode): boolean {
  if (!SelectQueryNode.is(node)) {
    return RawNode.is(node);
  }

  return node.with === undefined || node.with.expressions.every(({ expression }) => isRead(expression));
}

const readOnly: KyselyPlugin = {
  transformQuery: ({ node }) => {
    if (!isRead(node)) {
      throw refusal();
    }

    return node;
  },
  transformResult: ({ result }) => Promise.resolve(result),
};

// The drivers would read `postgres:main` as another server than the one meant.
function checkUrl(url: string): void {
  if (!/^\w+:\/\//.test(url) || !URL.canParse(url)) {
    throw new TypeError('DATABASE_READ_URL is not a URL.');
  }
}

function openReplica(driver: DatabaseDriver, url: string, { maxConnections, timeouts }: DatabaseOptions): Connection {
  const [scheme = ''] = url.split(':', 1);

  // The URL may hold a password: no error shows it.
  if (driver.openReplica === undefined || !driver.schemes.includes(scheme)) {
    throw new TypeError(
      'DATABASE_READ_URL names a replica of DATABASE_URL, on a server of the same kind: SQLite has none.',
    );
  }

  checkUrl(url);

  return driver.openReplica(url, maxConnections, timeouts);
}

/** What reads a database on its replica, or on the database itself when it has none. It refuses to write. */
export class Replica implements Source {
  readonly #database: Database;
  readonly #queries: Queries | undefined;

  /** Opens the replica of a database, if the options name one. It connects with its first query. */
  constructor(database: Database, options: DatabaseOptions, hear: Listener['hear']) {
    this.#database = database;

    if (options.readUrl !== undefined) {
      const { dialect } = openReplica(database.driver, options.readUrl, options);

      this.#queries = new Kysely({ dialect: confirmedDialect(dialect, { hear }), plugins: [readOnly] });
    }
  }

  get driver(): DatabaseDriver {
    return this.#database.driver;
  }

  /** Its queries. Inside a transaction of the database, they are part of it: the replica has not its changes yet. */
  get queries(): Queries {
    const { queries } = this.#database;

    return queries.isTransaction || this.#queries === undefined ? queries.withPlugin(readOnly) : this.#queries;
  }

  get replica(): this {
    return this;
  }

  /** Reads one page of the rows of a query of the replica, and counts them there: `Database.page` says more. */
  page<DB, TB extends keyof DB, O>(rows: SelectQueryBuilder<DB, TB, O>, request: PageRequest): Promise<Page<O>> {
    return readPage(this.queries, rows, request);
  }

  /** Refuses: a transaction is for writes. */
  transaction(): Promise<never> {
    return Promise.reject(refusal());
  }

  /** Closes the connections to the replica, once their queries have ended. */
  async close(): Promise<void> {
    await this.#queries?.destroy();
  }
}
