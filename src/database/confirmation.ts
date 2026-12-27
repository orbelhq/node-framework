import type { DatabaseConnection, Dialect, Driver } from 'kysely';

/** Runs a query on a connection. */
export type Execute = DatabaseConnection['executeQuery'];

/** What listens to the errors of the connections of a dialect. It never throws. */
export interface Listener {
  /** Hears each error, that of a connection which cannot be opened included. */
  readonly hear: (error: unknown) => void;
  /** What the request gets in place of an error, if it is another one. */
  readonly translate?: (error: unknown) => unknown;
  /** Hears the errors again once their connection can answer `execute`. */
  readonly confirm?: (errors: readonly unknown[], execute: Execute) => Promise<void>;
}

/**
 * Has each error of a connection confirmed on that connection, before the request hears of it. Those of a transaction
 * wait for its end, as PostgreSQL answers nothing more until then. The connection stays the one that its driver made.
 */
class Confirmation {
  readonly #listener: Listener;
  readonly #execute: Execute;
  #waiting: unknown[] | undefined;

  constructor(connection: DatabaseConnection, listener: Listener) {
    const execute: Execute = connection.executeQuery.bind(connection);

    this.#listener = listener;
    this.#execute = execute;
    connection.executeQuery = (query, options) => execute<never>(query, options).catch(this.#hear.bind(this));
  }

  begin(): void {
    this.#waiting = [];
  }

  /** Forgets the errors that a transaction got over. */
  succeed(): void {
    this.#waiting = undefined;
  }

  /** Confirms the errors of a transaction that wrote nothing. */
  async end(): Promise<void> {
    const errors = this.#waiting ?? [];

    this.#waiting = undefined;
    await this.#listener.confirm?.(errors, this.#execute);
  }

  async #hear(error: unknown): Promise<never> {
    this.#listener.hear(error);

    if (this.#waiting === undefined) {
      await this.#listener.confirm?.([error], this.#execute);
    } else {
      this.#waiting.push(error);
    }

    throw this.#listener.translate?.(error) ?? error;
  }
}

type Find = (connection: DatabaseConnection) => Confirmation;

function confirmTransactions(driver: Driver, find: Find): void {
  const begin = driver.beginTransaction.bind(driver);
  const commit = driver.commitTransaction.bind(driver);
  const rollback = driver.rollbackTransaction.bind(driver);

  driver.beginTransaction = async (connection, settings) => {
    await begin(connection, settings);
    find(connection).begin();
  };
  driver.commitTransaction = async (connection) => {
    await commit(connection);
    find(connection).succeed();
  };
  driver.rollbackTransaction = (connection) => rollback(connection).finally(() => find(connection).end());
}

function finderOf(listener: Listener): Find {
  const confirmations = new WeakMap<DatabaseConnection, Confirmation>();

  return (connection) => {
    const confirmation = confirmations.get(connection) ?? new Confirmation(connection, listener);

    confirmations.set(connection, confirmation);

    return confirmation;
  };
}

function confirmedDriver(driver: Driver, listener: Listener): Driver {
  const acquire = driver.acquireConnection.bind(driver);
  const find = finderOf(listener);

  driver.acquireConnection = async (options) => {
    const connection = await acquire(options).catch((error: unknown) => {
      listener.hear(error);

      throw error;
    });

    find(connection);

    return connection;
  };
  confirmTransactions(driver, find);

  return driver;
}

/** A dialect whose errors are confirmed on the connection that gave them, in a transaction or not. */
export function confirmedDialect(dialect: Dialect, listener: Listener): Dialect {
  return {
    createDriver: () => confirmedDriver(dialect.createDriver(), listener),
    createAdapter: dialect.createAdapter.bind(dialect),
    createQueryCompiler: dialect.createQueryCompiler.bind(dialect),
    createIntrospector: dialect.createIntrospector.bind(dialect),
  };
}
