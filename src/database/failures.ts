import { causesOf } from './causes.ts';
import type { Listener } from './confirmation.ts';
import type { DatabaseDriver, Outage } from './driver.ts';
import { ConflictError } from './errors.ts';

/** The database that an error comes from: the one of `DATABASE_URL`, or its replica. */
export type Origin = 'primary' | 'replica';

/** What the errors of a database mean, however an ORM or the project wrapped them. */
export class Failures {
  readonly #driver: DatabaseDriver;
  // The errors of the writes that a server refused as it only reads.
  readonly #refusals = new WeakSet<object>();
  readonly #origins = new WeakMap<object, Origin>();

  constructor(driver: DatabaseDriver) {
    this.#driver = driver;
  }

  /** What notes that an error comes from this database. */
  hearFrom(origin: Origin): Listener['hear'] {
    return (error) => {
      if (error instanceof Error) {
        this.#origins.set(error, origin);
      }
    };
  }

  /** Notes that a server refused a write as it only reads. */
  refused(error: object): void {
    this.#refusals.add(error);
  }

  /** The database that an error comes from, if it is one of theirs. */
  originOf(error: unknown): Origin | undefined {
    return causesOf(error)
      .map((cause) => this.#origins.get(cause))
      .find((origin) => origin !== undefined);
  }

  /** Why the database could not answer a query, if it is not the query itself. */
  outageOf(error: unknown): Outage | undefined {
    return causesOf(error)
      .map((cause) => (this.#refusals.has(cause) ? 'busy' : this.#driver.outageOf(cause)))
      .find((outage) => outage !== undefined);
  }

  /** The error of a write that a constraint refused. */
  conflictOf(error: unknown): ConflictError | undefined {
    const conflict = causesOf(error).find(this.#driver.isConflict);

    return conflict && new ConflictError(conflict);
  }
}
