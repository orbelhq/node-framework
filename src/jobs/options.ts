import { z } from 'zod';

import { largestInteger } from '../config/index.ts';
import { check, messageOf } from '../validation/index.ts';
import { BrokenRule } from '../problem/index.ts';

/** How a job is kept and tried. */
export interface JobOptions {
  /** When it may start: now by default. */
  readonly at?: Date | undefined;
  /**
   * Names the job among those of its name, so that it is enqueued once, cancelled and rescheduled: 1 to 200 letters,
   * digits and `. _ : / -`. The key is taken for as long as the job is kept, while it runs and after it failed too.
   */
  readonly key?: string | undefined;
  /** Which job starts first of those that wait: `normal` by default. */
  readonly priority?: 'high' | 'normal' | 'low' | undefined;
  /** How many times it is tried: `JOB_MAX_ATTEMPTS` by default. */
  readonly maxAttempts?: number | undefined;
  /** The seconds to wait before the second attempt, from 1 to 3600: 30 by default. */
  readonly retryWait?: number | undefined;
  /** The seconds that an attempt may last before another process takes the job: `JOB_LEASE` by default. */
  readonly lease?: number | undefined;
  /** When the job is of no use any more, after `at`: never by default. */
  readonly expiresAt?: Date | undefined;
}

/** What the settings of the API say of a job that does not. */
export type JobDefaults = Readonly<{ maxAttempts: number; lease: number }>;

const jobKey = /^[A-Za-z0-9._:/-]{1,200}$/;

/** Whether a text may be the key of a job. */
export function isKey(key: string): boolean {
  return jobKey.test(key);
}

const defaultRetryWait = 30;
const longestRetryWait = 3600;

const Moment = z.date().transform((time) => time.getTime());

const Settings = z.object({
  at: Moment.optional(),
  key: z.string().regex(jobKey).optional(),
  priority: z.enum(['high', 'normal', 'low']),
  maxAttempts: z.int().min(1).max(largestInteger),
  retryWait: z.int().min(1).max(longestRetryWait),
  lease: z.int().min(1),
  expiresAt: Moment.optional(),
});

/** The options of a job, all checked, with the defaults. The times are in milliseconds since 1970. */
export type JobSettings = Readonly<z.infer<typeof Settings>>;

/** Reads options by their schema. Throws a sentence for a wrong one. */
export function readOptions<T>(schema: z.ZodType<T>, options: unknown): T {
  const { success, data: checked, error } = check(schema, options);

  if (!success) {
    throw new BrokenRule(`The options of a job are wrong. ${messageOf(error)}`);
  }

  return checked;
}

/** The settings of a job. Throws for an option out of its limits. */
export function settingsOf(options: JobOptions, defaults: JobDefaults): JobSettings {
  const {
    priority = 'normal',
    maxAttempts = defaults.maxAttempts,
    retryWait = defaultRetryWait,
    lease = defaults.lease,
    ...others
  } = options;

  return readOptions(Settings, { ...others, priority, maxAttempts, retryWait, lease });
}

/** A time in milliseconds since 1970. Throws for an invalid date. */
export function timeOf(time: Date): number {
  return readOptions(z.object({ time: Moment }), { time }).time;
}
