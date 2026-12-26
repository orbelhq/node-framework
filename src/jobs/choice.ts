const widest = 32;

/**
 * Chooses among the first jobs that are due. A worker alone takes the first one. Each job that it loses to another
 * worker widens its choice, so that they aim at different ones, and each job that it takes narrows it.
 */
export class Choice {
  #width = 1;

  /** How many jobs to choose among. */
  get width(): number {
    return this.#width;
  }

  /** One of the jobs, at random. */
  among<T>(jobs: readonly T[]): T | undefined {
    return jobs[Math.floor(Math.random() * jobs.length)];
  }

  won(): void {
    this.#width = Math.max(1, this.#width - 1);
  }

  lost(): void {
    this.#width = Math.min(widest, this.#width * 2);
  }
}
