class Interrupted extends Error {}

/** What runs for a caller, who waits for a time and not more. */
export class TimeLimits {
  readonly #interruptions = new Set<(reason: Interrupted) => void>();

  /**
   * The work can still run after its limit: nobody stops a promise.
   * @param reportLate receives the error of a work that fails after its limit
   */
  async run<Result>(
    seconds: number,
    work: () => Promise<Result>,
    reportLate: (error: unknown) => void,
  ): Promise<Result> {
    const { promise: interruption, reject } = Promise.withResolvers<never>();
    const reason = `The request took more than ${seconds} seconds.`;
    const limit = setTimeout(
      () => reject(new Interrupted(reason)),
      seconds * 1_000,
    );
    this.#interruptions.add(reject);
    const result = work();

    try {
      return await Promise.race([result, interruption]);
    } catch (error) {
      if (error instanceof Interrupted) {
        result.catch(reportLate);
      }

      throw error;
    } finally {
      clearTimeout(limit);
      this.#interruptions.delete(reject);
    }
  }

  interruptAll(reason: string): void {
    for (const interrupt of this.#interruptions) {
      interrupt(new Interrupted(reason));
    }
  }
}
