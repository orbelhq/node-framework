import type { Logger } from '../config/index.ts';

const signals = ['SIGINT', 'SIGTERM'] as const;
const failures = ['uncaughtException', 'unhandledRejection'] as const;

/** Waits for what stops a server: a signal, or an error that nobody caught, which it logs. */
export class Stop {
  readonly #logger: Logger;
  readonly #asked = Promise.withResolvers<undefined>();
  #hasFailed = false;

  /** Listens to the process until `release`. */
  constructor(logger: Logger) {
    this.#logger = logger;
    signals.forEach((name) => process.on(name, this.#onSignal));
    failures.forEach((name) => process.on(name, this.#onFailure));
  }

  /** Whether an error that nobody caught came, before or while the server stops. */
  get hasFailed(): boolean {
    return this.#hasFailed;
  }

  /** Resolves once the server has to stop. */
  async asked(): Promise<void> {
    await this.#asked.promise;
  }

  // A second error is logged too, and leaves the requests in flight the time to finish.
  readonly #onFailure = (error: unknown): void => {
    this.#logger.error('an error that nobody caught stops the server', { error });
    this.#hasFailed = true;
    this.#onSignal();
  };

  // A second signal finds no listener: it stops the process at once.
  readonly #onSignal = (): void => {
    signals.forEach((name) => process.off(name, this.#onSignal));
    this.#asked.resolve(undefined);
  };

  /** Leaves the errors that nobody caught to the process again. */
  release(): void {
    failures.forEach((name) => process.off(name, this.#onFailure));
  }
}
