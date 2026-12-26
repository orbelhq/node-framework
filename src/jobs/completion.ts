import type { Database } from '../database/index.ts';
import type { JobRuns, TakenJob } from './runs.ts';

/** What a completion needs: the job that a worker took, and what writes its row. */
type CompletionContext = Readonly<{ database: Database; runs: JobRuns; job: TakenJob }>;

/** The end of a job by its own handler, once in an attempt, in the transaction of its effect. */
export class Completion {
  readonly #context: CompletionContext;
  #ending: Promise<unknown> | undefined;
  #isUnsure = false;

  constructor(context: CompletionContext) {
    this.#context = context;
  }

  /** Whether the connection was lost before the answer: the job may have ended. */
  get isUnsure(): boolean {
    return this.#isUnsure;
  }

  /** Runs `work` in the transaction that ends the job. */
  readonly complete = async <R>(work: () => Promise<R>): Promise<R> => {
    this.#check();

    const ending = this.#context.runs.complete(this.#context.job, work);

    this.#ending = ending;

    return ending;
  };

  // In a transaction that is open, the job would only end with it, and that may still be undone.
  #check(): void {
    const { database, job } = this.#context;

    if (this.#ending !== undefined) {
      throw new Error(`The job ${job.name} calls job.complete twice: once for an attempt, with all of its writes.`);
    }

    if (database.queries.isTransaction) {
      throw new Error(`The job ${job.name} calls job.complete in a transaction: job.complete opens its own.`);
    }
  }

  /** Whether the handler ended the job. Waits for an end that the handler did not wait for. */
  async hasEnded(): Promise<boolean> {
    try {
      await this.#ending;

      return this.#ending !== undefined;
    } catch (error) {
      this.#isUnsure = this.#context.database.outageOf(error) === 'lost';

      return false;
    }
  }
}
