import type { DatabaseConnection, Driver } from 'kysely';

import { type Connection, Database, type Outage } from '../../src/database/index.ts';
import { sqlite } from '../../src/database/sqlite.ts';
import { dialectOf } from '../../src/jobs/dialect.ts';
import { createJobsTables } from './tables.ts';

/** What happens once to the next query whose text starts so, before it runs or after. */
export interface Fault {
  readonly query: string;
  readonly error: Error & Readonly<{ code?: string; outage?: Outage }>;
  readonly isAfter?: boolean;
}

/** An error of a server that does not answer, or whose connection was lost. */
export function outage(kind: Outage): Fault['error'] {
  return Object.assign(new Error(`a database that is ${kind}`), { outage: kind });
}

/** A database in memory, that says it is PostgreSQL, and whose queries fail as `faults` says. */
export class FaultyDatabase {
  readonly faults: Fault[] = [];
  readonly database: Database;
  readonly #clock: string;

  constructor() {
    const like = { ...sqlite, name: 'postgres', schemes: ['like'] };

    this.#clock = dialectOf(like).now;
    this.database = new Database('like:', [
      { ...like, open: () => this.#open(), outageOf: (error) => (error as Fault['error']).outage },
    ]);
  }

  static async create(): Promise<FaultyDatabase> {
    const faulty = new FaultyDatabase();

    await createJobsTables(faulty.database);

    return faulty;
  }

  #open(): Connection {
    const { dialect, runScript } = sqlite.open('sqlite::memory:');
    const driver = dialect.createDriver();

    this.#spoil(driver);

    return { dialect: Object.assign(dialect, { createDriver: () => driver }), runScript };
  }

  #spoil(driver: Driver): void {
    const acquire = driver.acquireConnection.bind(driver);
    const spoiled = new WeakSet<DatabaseConnection>();

    driver.acquireConnection = async (options) => {
      const connection = await acquire(options);

      if (!spoiled.has(connection)) {
        spoiled.add(connection);
        this.#spoilQueries(connection);
      }

      return connection;
    };
  }

  #spoilQueries(connection: DatabaseConnection): void {
    const execute = connection.executeQuery.bind(connection);

    connection.executeQuery = async (query, options) => {
      const fault = this.#take(query.sql);

      if (fault?.isAfter === false) {
        throw fault.error;
      }

      const text = query.sql.replaceAll(this.#clock, dialectOf(sqlite).now);
      const answer = await execute<never>({ ...query, sql: text }, options);

      if (fault !== undefined) {
        throw fault.error;
      }

      return answer;
    };
  }

  #take(text: string): Fault | undefined {
    const place = this.faults.findIndex(({ query }) => text.startsWith(query));
    const [fault] = place < 0 ? [] : this.faults.splice(place, 1);

    return fault && { isAfter: false, ...fault };
  }
}
