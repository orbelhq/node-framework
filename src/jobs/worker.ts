import { setTimeout as sleep } from 'node:timers/promises';

import type { Database, Outage } from '../database/index.ts';
import type { Log, LogFields, Origin } from '../log/index.ts';
import { Choice } from './choice.ts';
import { Completion } from './completion.ts';
import { lapseOf, messageOfError } from './failure.ts';
import type { DeclaredJob, HandledJob } from './job.ts';
import { readPayload } from './payload.ts';
import { type DueJob, type Found, JobRuns, type TakenJob } from './runs.ts';
import type { DeclaredSchedule } from './schedule.ts';
import { Schedules } from './schedules.ts';

/** The function of a job, whose declaration was checked. */
export type Handler = Readonly<{ job: DeclaredJob; run: HandledJob['run'] }>;

/** What a worker needs of its API. */
export interface WorkerContext {
  readonly database: Database;
  readonly handlers: ReadonlyMap<string, Handler>;
  readonly schedules: readonly DeclaredSchedule[];
  /** The milliseconds that a worker without a job sleeps at most. */
  readonly pollInterval: number;
  readonly logger: Log;
}

const outageWait = 1000;
const signInterval = 10_000;

/** How an attempt ended: `failure` holds what the handler threw, if anything. */
type Ended = Readonly<{ name: string; failure?: Readonly<{ error: unknown }> }>;

/** An attempt that has to be ended before the deadline: `isUnsure` when it may have ended itself. */
type Attempt = Readonly<{ job: TakenJob; deadline: number; isUnsure: boolean }>;

/** What a worker did: it ran a job, or it has to wait, for so many milliseconds, before it looks again. */
type Turn = Readonly<{ wait: number; ended?: Ended | undefined }>;

function fieldsOf({ id, name, attempt }: DueJob): LogFields {
  return { job: name, job_id: id, attempt };
}

async function pause(milliseconds: number, signal: AbortSignal): Promise<void> {
  // The signal ends the wait by an error.
  await sleep(milliseconds, undefined, { signal }).catch(() => undefined);
}

function checkSuccess({ name, failure }: Ended): void {
  if (failure !== undefined) {
    throw new Error(`The job ${name} failed: ${messageOfError(failure.error)}`, { cause: failure.error });
  }
}

/** Runs the jobs that are due, one at a time, and records the regular ones at their times. */
export class JobWorker {
  readonly #context: WorkerContext;
  readonly #runs: JobRuns;
  readonly #schedules: Schedules;
  readonly #choice = new Choice();
  #signedAt = -Infinity;

  constructor(context: WorkerContext) {
    this.#context = context;
    this.#runs = new JobRuns(context.database, [...context.handlers.keys()]);
    this.#schedules = new Schedules({ ...context, runs: this.#runs });
  }

  /**
   * Runs the jobs until the signal aborts: it then takes no other one, and resolves once the one in progress has ended.
   * While the database does not answer, it tries again every second.
   */
  async run(signal: AbortSignal): Promise<void> {
    await this.#runs.signs.forgetOthers().catch(this.#sitOut);

    while (!signal.aborted) {
      const { wait } = await this.#turn().catch(this.#sitOut);

      if (wait > 0) {
        await pause(wait, signal);
      }
    }

    await this.#runs.signs.end().catch(this.#sitOut);
  }

  /**
   * Runs the jobs that are due, those that they enqueue too, and gives how many. Throws for the first one that fails,
   * once its failure is written.
   */
  async runDue(): Promise<number> {
    try {
      return await this.#runAll();
    } finally {
      await this.#runs.signs.end();
    }
  }

  async #runAll(): Promise<number> {
    const done: Ended[] = [];
    let turn = await this.#turn();

    while (turn.wait === 0) {
      if (turn.ended !== undefined) {
        checkSuccess(turn.ended);
        done.push(turn.ended);
      }

      turn = await this.#turn();
    }

    return done.length;
  }

  // An error that is not one of the database is a fault: it ends the worker.
  readonly #sitOut = (error: unknown): Turn => {
    this.#noteOutage(error);

    return { wait: outageWait };
  };

  readonly #noteOutage = (error: unknown): Outage => {
    const outage = this.#context.database.outageOf(error);

    if (outage === undefined) {
      throw error;
    }

    this.#context.logger.warn('the database does not answer the worker', { error });

    return outage;
  };

  async #turn(): Promise<Turn> {
    await this.#giveSign();

    const found = await this.#runs.find(this.#choice.width);
    const wait = await this.#schedules.record(found.now);
    const job = this.#choice.among(found.jobs);

    // A regular job that was just recorded may come before those that were found.
    return job === undefined || wait === 0
      ? { wait: Math.min(found.wait, wait, this.#context.pollInterval) }
      : { wait: 0, ended: await this.#attempt(job, found) };
  }

  async #giveSign(): Promise<void> {
    if (performance.now() - this.#signedAt >= signInterval) {
      await this.#runs.signs.give();
      this.#signedAt = performance.now();
    }
  }

  async #attempt(job: DueJob, { now }: Found): Promise<Ended | undefined> {
    const lapse = lapseOf(job, now);
    const taken = lapse === undefined ? await this.#runs.take(job) : await this.#drop(job, lapse);

    if (taken === undefined) {
      this.#choice.lost();

      return undefined;
    }

    this.#choice.won();

    return taken === true ? undefined : this.#perform(taken);
  }

  async #drop(job: DueJob, reason: string): Promise<true | undefined> {
    const isDropped = await this.#runs.drop(job, reason);

    if (isDropped) {
      this.#context.logger.error('job failed for good', { ...fieldsOf(job), attempt: job.attempt - 1, reason });
    }

    return isDropped || undefined;
  }

  async #perform(job: TakenJob): Promise<Ended> {
    const started = performance.now();
    const completion = new Completion({ database: this.#context.database, runs: this.#runs, job });
    const ended = await this.#handle(job, completion);
    const milliseconds = Math.round(performance.now() - started);

    if (await completion.hasEnded()) {
      this.#noteCompletion(job, milliseconds, ended);
    } else {
      await this.#settle({ job, deadline: started + job.lease, isUnsure: completion.isUnsure }, () =>
        ended.failure === undefined ? this.#end(job, milliseconds) : this.#fail(job, ended.failure.error),
      );
      this.#signedAt = performance.now();
    }

    return ended;
  }

  // Nothing is left to write but the sign of the worker, that the next turn gives.
  #noteCompletion(job: TakenJob, milliseconds: number, { failure }: Ended): void {
    this.#signedAt = -Infinity;
    this.#context.logger.info('job done', { ...fieldsOf(job), milliseconds });

    if (failure !== undefined) {
      this.#logFailure('a job failed after its end, and does not run again', job, failure.error);
    }
  }

  async #handle({ id, name, attempt, payload }: TakenJob, { complete }: Completion): Promise<Ended> {
    try {
      const handler = this.#context.handlers.get(name);

      // Only MySQL, which takes `A` for `a`, finds the row of such a name, and `enqueue` never writes one.
      if (handler === undefined) {
        throw new TypeError(`No handler of this worker does the job ${name}.`);
      }

      await handler.run((await readPayload(handler.job, payload)) as never, { id, attempt, complete });

      return { name };
    } catch (error) {
      return { name, failure: { error } };
    }
  }

  async #end(job: TakenJob, milliseconds: number): Promise<boolean> {
    const isKept = await this.#runs.end(job);

    if (isKept) {
      this.#context.logger.info('job done', { ...fieldsOf(job), milliseconds });
    }

    return isKept;
  }

  async #fail(job: TakenJob, error: unknown): Promise<boolean> {
    const failure = await this.#runs.fail(job, messageOfError(error));

    if (failure?.nextAt === null) {
      this.#logFailure('job failed for good', job, error);
    } else if (failure !== undefined) {
      this.#context.logger.warn('job failed, and will run again', { ...fieldsOf(job), error });
    }

    return failure !== undefined;
  }

  #logFailure(message: string, job: TakenJob, error: unknown): void {
    this.#context.logger.write('error', message, { error, origin: this.#originOf(error), fields: fieldsOf(job) });
  }

  #originOf(error: unknown): Origin {
    const { database, logger } = this.#context;

    return database.outageOf(error) === undefined ? logger.originOf({ error, isCalled: true }) : 'unknown';
  }

  // The work is done: only its end is written again, until another worker may take the job. After a connection that was
  // lost, the end may be written already: that it finds no row then says nothing.
  async #settle({ job, deadline, isUnsure }: Attempt, write: () => Promise<boolean>): Promise<void> {
    const answers: (boolean | Outage)[] = isUnsure ? ['lost'] : [];

    do {
      answers.push(await write().catch(this.#noteOutage));
    } while (await this.#mayTryAgain(answers.at(-1), deadline));

    if (answers.at(-1) === false && !answers.includes('lost')) {
      this.#context.logger.warn('the lease of a job ended before its work', fieldsOf(job));
    }
  }

  async #mayTryAgain(answer: unknown, deadline: number): Promise<boolean> {
    if (typeof answer === 'boolean' || performance.now() + outageWait >= deadline) {
      return false;
    }

    await sleep(outageWait);

    return true;
  }
}
