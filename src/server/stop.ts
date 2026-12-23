import type { Logger } from '../config/index.ts';

const signals = ['SIGINT', 'SIGTERM'] as const;
const failures = ['uncaughtException', 'unhandledRejection'] as const;

/** Waits for what stops a server: a signal, or an error that nobody caught, which it logs. */
export class Stop {
  readonly #logger: Logger;
  readonly #code = Promise.withResolvers<number>();

  /** Listens to the process until `release`. */
  constructor(logger: Logger) {
    this.#logger = logger;
    signals.forEach((name) => process.on(name, this.#onSignal));
    failures.forEach((name) => process.on(name, this.#onFailure));
  }

  /** The exit code of the process, once it has to stop. */
  get code(): Promise<number> {
    return this.#code.promise;
  }

  readonly #onSignal = (): void => {
    this.#stop(0);
  };

  // A second error is logged too, and leaves the requests in flight the time to finish.
  readonly #onFailure = (error: unknown): void => {
    this.#logger.error('an error that nobody caught stops the server', { error });
    this.#stop(1);
  };

  // A second signal finds no listener: it stops the process at once.
  #stop(code: number): void {
    signals.forEach((name) => process.off(name, this.#onSignal));
    this.#code.resolve(code);
  }

  /** Leaves the errors that nobody caught to the process again. */
  release(): void {
    failures.forEach((name) => process.off(name, this.#onFailure));
  }
}
