import { expect, test } from 'bun:test';
import { z } from 'zod';

import { job } from '../../src/jobs/job.ts';
import { declaredSchedule, schedule, ScheduledRun, type ScheduleOptions } from '../../src/jobs/schedule.ts';

const defaults = { maxAttempts: 10, lease: 300 };
const cancel = job('orders.cancel_unpaid', ScheduledRun);

function declared(cron: string, options?: ScheduleOptions) {
  return declaredSchedule(schedule(cancel, cron, options), defaults);
}

test('a schedule without options reads UTC, runs a missed run once, and has the settings of the API', () => {
  const { times, ...others } = declared('0 3 * * *');

  expect(others).toEqual({
    name: 'orders.cancel_unpaid',
    cron: '0 3 * * *',
    timeZone: 'UTC',
    missed: 'once',
    settings: { priority: 'normal', maxAttempts: 10, retryWait: 30, lease: 300 },
  });
  expect(new Date(times.next(0)).toISOString()).toBe('1970-01-01T03:00:00.000Z');
});

test('its options are those of its jobs, with its time zone', () => {
  const { times, missed, settings } = declared('0 3 * * *', {
    timeZone: 'Asia/Tokyo',
    missed: 'skip',
    priority: 'low',
    maxAttempts: 1,
    retryWait: 60,
    lease: 5,
  });

  expect(new Date(times.next(0)).toISOString()).toBe('1970-01-01T18:00:00.000Z');
  expect(missed).toBe('skip');
  expect(settings).toEqual({ priority: 'low', maxAttempts: 1, retryWait: 60, lease: 5 });
});

test.each([
  ['0 25 * * *', {}, 'The hour of a cron is'],
  ['0 3 * * *', { timeZone: 'Mars/Olympus' }, 'The time zone "Mars/Olympus" is unknown'],
  ['0 3 * * *', { missed: 'never' as 'skip' }, 'The missed field must be'],
  ['0 3 * * *', { lease: 0 }, 'The lease field must be'],
] as const)('a wrong schedule is refused, and names its job: %s %j', (cron, options, reason) => {
  expect(() => declared(cron, options)).toThrow(`The schedule of orders.cancel_unpaid is wrong. `);
  expect(() => declared(cron, options)).toThrow(reason);
});

test('a job may read the time planned its own way', () => {
  const dated = job('orders.report', z.object({ scheduled_at: z.int().transform((time) => new Date(time)) }));

  expect(schedule(dated, '0 3 * * *')).toEqual({ job: dated, cron: '0 3 * * *', options: {} });
  expect(ScheduledRun.parse({ scheduled_at: 5 })).toEqual({ scheduled_at: 5 });
});
