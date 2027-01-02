class StoppedWaiting extends Error {}

/** What runs for a caller, who waits for a time and not more. */
export class TimeLimits {
  readonly #waits = new Set<(reason: StoppedWaiting) => void>();

  /**
   * The work can still run after its limit: nobody stops a promise.
   * @param reportLate receives the error of a work that fails after its limit
   */
  async run<Result>(
    seconds: number,
    work: () => Promise<Result>,
    reportLate: (error: unknown) => void,
  ): Promise<Result> {
    const { promise: stopped, reject } = Promise.withResolvers<never>();
    const reason = `The request took more than ${seconds} seconds.`;
    const limit = setTimeout(
      () => reject(new StoppedWaiting(reason)),
      seconds * 1_000,
    );
    this.#waits.add(reject);
    const result = work();

    try {
      return await Promise.race([result, stopped]);
    } catch (error) {
      if (error instanceof StoppedWaiting) {
        result.catch(reportLate);
      }

      throw error;
    } finally {
      clearTimeout(limit);
      this.#waits.delete(reject);
    }
  }

  stopWaiting(reason: string): void {
    for (const stop of this.#waits) {
      stop(new StoppedWaiting(reason));
    }
  }
}
