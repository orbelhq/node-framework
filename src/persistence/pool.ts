import type { Answer } from "./connection.ts";
import { DatabaseError } from "./database-error.ts";
import type { Engine } from "./engine.ts";
import type { Isolation } from "./isolation.ts";
import { AcquireTimeout, Semaphore } from "./semaphore.ts";
import { isLost, Session } from "./session.ts";
import type { Statement } from "./statement.ts";

const MILLISECONDS_TO_WAIT = 5_000;
/** A connection that the database closed while it waited says so at once. */
const MILLISECONDS_AT_ONCE = 1_000;

interface Started<Result> {
  readonly session: Session;
  readonly result: Result;
}

/** The connections of one database, and never more than asked (P17). */
export class Pool {
  readonly engine: Engine;
  readonly #semaphore: Semaphore;
  /** Nothing waits any more once the pool is closed. */
  #idle: Session[] | undefined = [];

  constructor(engine: Engine, connections: number) {
    this.engine = engine;
    this.#semaphore = new Semaphore(connections, MILLISECONDS_TO_WAIT);
  }

  async read(statement: Statement): Promise<Answer> {
    const { session, result } = await this.#start((session) =>
      session.read(statement),
    );
    this.giveBack(session);

    return result;
  }

  async begin(isolation: Isolation): Promise<Session> {
    const { session } = await this.#start((session) =>
      session.begin(isolation),
    );

    return session;
  }

  giveBack(session: Session): void {
    this.#keep(session);
    this.#semaphore.release();
  }

  /** Those who work close theirs when they give it back. */
  close(): void {
    const idle = this.#idle ?? [];
    this.#idle = undefined;

    for (const session of idle) {
      session.close();
    }
  }

  async #start<Result>(
    work: (session: Session) => Promise<Result>,
  ): Promise<Started<Result>> {
    await this.#acquire();

    try {
      const idle = this.#idle?.pop();

      return idle === undefined
        ? await this.#useNew(work)
        : await this.#useAgain(idle, work);
    } catch (error) {
      this.#semaphore.release();

      throw error;
    }
  }

  /**
   * The database can close a connection that waits: a new one does the work.
   * Never after a long silence, because it would last twice as long.
   */
  async #useAgain<Result>(
    idle: Session,
    work: (session: Session) => Promise<Result>,
  ): Promise<Started<Result>> {
    const start = performance.now();

    try {
      return await this.#use(idle, work);
    } catch (error) {
      const isAtOnce = performance.now() - start < MILLISECONDS_AT_ONCE;

      if (!isLost(error) || !isAtOnce) {
        throw error;
      }
    }

    return this.#useNew(work);
  }

  async #useNew<Result>(
    work: (session: Session) => Promise<Result>,
  ): Promise<Started<Result>> {
    return this.#use(await Session.open(this.engine), work);
  }

  async #use<Result>(
    session: Session,
    work: (session: Session) => Promise<Result>,
  ): Promise<Started<Result>> {
    try {
      return { session, result: await work(session) };
    } catch (error) {
      this.#keep(session);

      throw error;
    }
  }

  #keep(session: Session): void {
    if (this.#idle === undefined) {
      session.close();
    } else if (session.isOpen) {
      this.#idle.push(session);
    }
  }

  async #acquire(): Promise<void> {
    try {
      await this.#semaphore.acquire();
    } catch (error) {
      throw error instanceof AcquireTimeout
        ? new DatabaseError({ failure: "no connection", code: "" }, "BEGIN")
        : error;
    }
  }
}
