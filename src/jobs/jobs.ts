import type { Logger } from '../log/index.ts';
import { BrokenRule } from '../problem/index.ts';
import type { DeclaredJob, Job, PayloadOf } from './job.ts';
import { isKey, type JobDefaults, type JobOptions, settingsOf, timeOf } from './options.ts';
import { payloadText } from './payload.ts';
import type { CancelAnswer, Enqueued, JobQueue, RescheduleAnswer } from './queue.ts';

/** What enqueues the jobs of a service. */
export interface JobsContext {
  readonly queue: JobQueue;
  readonly declared: ReadonlyMap<string, DeclaredJob>;
  readonly defaults: JobDefaults;
  readonly logger: Logger;
}

/**
 * Enqueues the jobs that `app.queue` got: `Jobs<typeof receiptJob>`. Inside `database.transaction`, a job is stored
 * with the other writes, or not at all.
 */
export class Jobs<J extends Job> {
  readonly #context: JobsContext;

  constructor(context: JobsContext) {
    this.#context = context;
  }

  /**
   * Stores a job: `jobs.enqueue('orders.send_receipt', { number: 7 }, { key: 'order:7' })`. With a key that is
   * taken, it changes nothing and gives the job that has it, with `created: false`. Throws, before any write, for a
   * payload that does not follow its schema or has more than 65535 bytes, and for an option out of its limits.
   */
  async enqueue<Name extends J['name']>(
    name: Name,
    payload: PayloadOf<J, Name>,
    options: JobOptions = {},
  ): Promise<Enqueued> {
    const { queue, defaults } = this.#context;
    const text = await payloadText(this.#declaredAs(name), payload);

    return queue.add({ ...settingsOf(options, defaults), name, payload: text });
  }

  /** Stores a job that starts at this time, or later. */
  enqueueAt<Name extends J['name']>(name: Name, payload: PayloadOf<J, Name>, time: Date): Promise<Enqueued> {
    return this.enqueue(name, payload, { at: time });
  }

  /** Deletes the job that has this key, as long as it did not start, and says what became of it. */
  async cancel(name: J['name'], key: string): Promise<CancelAnswer> {
    const answer = isKey(key) ? await this.#context.queue.cancel({ name, key }) : 'not_found';

    if (answer === 'cancelled') {
      this.#context.logger.info('job cancelled', { job: name });
    }

    return answer;
  }

  /**
   * Moves the job that has this key to another time, now for one that is over, as long as it did not start. Its
   * attempts stay counted. The answer is `expires_first` when the time is not before its `expiresAt`.
   */
  async reschedule(name: J['name'], key: string, time: Date): Promise<RescheduleAnswer> {
    const start = timeOf(time);

    return isKey(key) ? this.#context.queue.reschedule({ name, key }, start) : 'not_found';
  }

  #declaredAs(name: string): DeclaredJob {
    const declared = this.#context.declared.get(name);

    if (declared === undefined) {
      throw new BrokenRule(`The job ${JSON.stringify(name)} is unknown to this service: give it to app.queue().`);
    }

    return declared;
  }
}
