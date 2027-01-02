const SLOW_MILLISECONDS = 500;
const NANOSECONDS = 1e6;

/** Measures each step of one request, or of one start. One runs at a time (Y12). */
export class Steps<Step extends string> {
  readonly #durations = new Map<Step, number>();
  #current: Step | undefined;
  #enteredAt = process.hrtime.bigint();

  constructor(first: Step) {
    this.#current = first;
  }

  /** It ends the one before. One that comes back adds up its times. */
  enter(step: Step): void {
    if (this.#current !== undefined) {
      this.#measure(this.#current);
      this.#current = step;
    }
  }

  /** An action that took too long can still run: it counts no more. */
  end(): void {
    if (this.#current !== undefined) {
      this.#measure(this.#current);
      this.#current = undefined;
    }
  }

  milliseconds(): number {
    return rounded(
      [...this.#durations.values()].reduce((sum, one) => sum + one, 0),
    );
  }

  /** `step.action_ms`, and each other one. */
  fields(): Readonly<Record<string, number>> {
    return Object.fromEntries(
      [...this.#durations].map(([step, duration]) => [
        `step.${step}_ms`,
        rounded(duration),
      ]),
    );
  }

  /** None when it was fast. */
  slowFields(): Readonly<Record<string, number>> {
    return this.milliseconds() < SLOW_MILLISECONDS ? {} : this.fields();
  }

  #measure(step: Step): void {
    const now = process.hrtime.bigint();
    const before = this.#durations.get(step) ?? 0;
    const spent = Number(now - this.#enteredAt) / NANOSECONDS;

    this.#durations.set(step, before + spent);
    this.#enteredAt = now;
  }
}

function rounded(milliseconds: number): number {
  return Math.round(milliseconds * 10) / 10;
}
