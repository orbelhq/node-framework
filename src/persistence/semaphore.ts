type Waiting = PromiseWithResolvers<void>;

/** Nobody released it in time. */
export class AcquireTimeout extends Error {}

/** So many at once, and the others in the order of their arrival. */
export class Semaphore {
  readonly #longestWait: number;
  readonly #waiting = new Set<Waiting>();
  #free: number;

  constructor(count: number, longestWait: number) {
    this.#free = count;
    this.#longestWait = longestWait;
  }

  async acquire(): Promise<void> {
    if (this.#free > 0) {
      this.#free -= 1;

      return;
    }

    const waiting = Promise.withResolvers<void>();
    const limit = setTimeout(() => {
      this.#waiting.delete(waiting);
      waiting.reject(new AcquireTimeout());
    }, this.#longestWait);
    this.#waiting.add(waiting);

    try {
      await waiting.promise;
    } finally {
      clearTimeout(limit);
    }
  }

  /** The first who waits takes it at once. */
  release(): void {
    const [next] = this.#waiting;

    if (next === undefined) {
      this.#free += 1;

      return;
    }

    this.#waiting.delete(next);
    next.resolve();
  }
}
