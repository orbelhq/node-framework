/** Runs the work given one after the other, in order. */
export class Queue {
  #last: Promise<unknown> = Promise.resolve();

  /** Runs the work once what came before it has ended, well or not. */
  run<R>(work: () => Promise<R>): Promise<R> {
    const result = this.#last.then(work, work);

    this.#last = result;

    return result;
  }
}
