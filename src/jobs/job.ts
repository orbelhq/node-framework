import type { z } from 'zod';

import { type JsonSchema, objectSchemaOf } from '../validation/index.ts';
import type { ScheduledJob } from './schedule.ts';

/** What a handler gets beside the payload of its job. */
export interface RunningJob {
  /** The same at each attempt: a job may run twice, and this says that it is the same one. */
  readonly id: string;
  /** The number of this attempt, from 1. */
  readonly attempt: number;
  /**
   * Ends the job in the transaction of its effect: `job.complete(() => orders.markSent(number))`. What `work` writes in
   * the database is kept once, even when the job runs twice. Call it once, last, and call the other APIs before it. It
   * throws, and does not run `work`, when the lease ended.
   */
  readonly complete: <R>(work: () => Promise<R>) => Promise<R>;
}

/** A job and the function that does it. */
export interface HandledJob {
  readonly job: Job;
  readonly run: (payload: never, running: RunningJob) => unknown;
}

/** The handlers and the schedules of a domain, that `app.jobs` takes. */
export type JobList = readonly (HandledJob | ScheduledJob)[];

/** Work that a request leaves for later: its name, and the schema of its payload. */
export interface Job<Name extends string = string, Input = unknown, T = unknown> {
  readonly name: Name;
  readonly payload: z.ZodType<T, Input>;
  /** Gives the function that does the job, from what the schema reads in its row. It may run twice for a job. */
  readonly handle: (run: (payload: T, running: RunningJob) => unknown) => HandledJob;
}

/** The payload that a job of this name takes, among several jobs. */
export type PayloadOf<J extends Job, Name extends string> = J extends Job<Name, infer Input> ? Input : never;

/**
 * Names a job: `const receiptJob = job('orders.send_receipt', Receipt)`. `app.queue(receiptJob)` enqueues it, and
 * `receiptJob.handle(...)` does it. Its name is a domain, a point and a verb, in snake_case. Its row keeps the payload
 * in JSON, as it was given.
 */
export function job<Name extends string, T, Input extends object>(
  name: Name,
  payload: z.ZodType<T, Input>,
): Job<Name, Input, T> {
  const named: Job<Name, Input, T> = { name, payload, handle: (run) => ({ job: named, run }) };

  return named;
}

/** A job whose declaration was checked, with the fields of its payload. */
export interface DeclaredJob extends Job {
  readonly fields: Readonly<Record<string, JsonSchema>>;
}

const jobName = /^[a-z][a-z0-9]*(_[a-z0-9]+)*\.[a-z][a-z0-9]*(_[a-z0-9]+)*$/;
const longestName = 100;

/** Checks the declaration of a job. Throws for a wrong name, and for a payload that is no object in JSON. */
export function declaredJob(declared: Job): DeclaredJob {
  const { name, payload } = declared;

  if (name.length > longestName || !jobName.test(name)) {
    throw new TypeError(
      `${JSON.stringify(name)} is no name of a job: write a domain, a point and a verb in snake_case, ` +
        `as orders.send_receipt, ${String(longestName)} characters at most.`,
    );
  }

  return { ...declared, fields: objectSchemaOf(payload).properties };
}
