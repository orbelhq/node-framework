import { z } from 'zod';

import { Cron } from './cron.ts';
import type { Job } from './job.ts';
import { type JobDefaults, type JobOptions, type JobSettings, readOptions, settingsOf } from './options.ts';

/** How old the time planned may be, in milliseconds, before a run is missed. */
export const runPatience = 60_000;

/** The payload of a regular job: the time planned, in milliseconds since 1970, that its run may start after. */
export const ScheduledRun = z.object({ scheduled_at: z.int() });

/** When a regular job runs, and how each of its runs is kept and tried. */
export interface ScheduleOptions extends Pick<JobOptions, 'priority' | 'maxAttempts' | 'retryWait' | 'lease'> {
  /** The clocks that the expression reads, such as `Europe/Paris`: `UTC` by default. */
  readonly timeZone?: string | undefined;
  /**
   * What becomes of a run that no worker recorded within a minute of its time: `once`, by default, runs the job once
   * for all those that were missed, and `skip` waits for the next one.
   */
  readonly missed?: 'once' | 'skip' | undefined;
}

/** A job and the times when it runs. */
export interface ScheduledJob {
  readonly job: Job;
  readonly cron: string;
  readonly options: ScheduleOptions;
}

type TakesRun<J extends Job> = z.input<typeof ScheduledRun> extends z.input<J['payload']> ? unknown : never;

/**
 * Runs a job at the times of a cron expression: `schedule(cancelUnpaidJob, '0 3 * * *', { timeZone: 'Europe/Paris' })`,
 * beside its handler. The payload of the job is a `ScheduledRun`. Each time is one job, whatever the number of workers.
 */
export function schedule<J extends Job>(
  job: J & TakesRun<J>,
  cron: string,
  options: ScheduleOptions = {},
): ScheduledJob {
  return { job, cron, options };
}

/** A schedule that was checked. */
export interface DeclaredSchedule {
  readonly name: string;
  readonly cron: string;
  readonly timeZone: string;
  readonly times: Cron;
  readonly missed: 'once' | 'skip';
  /** Those of each job that it records. */
  readonly settings: JobSettings;
}

const Missed = z.object({ missed: z.enum(['once', 'skip']) });

/** Checks a schedule. Throws for a wrong expression, an unknown time zone, and an option out of its limits. */
export function declaredSchedule({ job, cron, options }: ScheduledJob, defaults: JobDefaults): DeclaredSchedule {
  const { timeZone = 'UTC', missed = 'once', ...others } = options;

  try {
    return {
      name: job.name,
      cron,
      timeZone,
      times: new Cron(cron, timeZone),
      ...readOptions(Missed, { missed }),
      settings: settingsOf(others, defaults),
    };
  } catch (cause) {
    throw new TypeError(`The schedule of ${job.name} is wrong. ${(cause as Error).message}`, { cause });
  }
}
