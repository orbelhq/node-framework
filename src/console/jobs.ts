import type { FailedJob, JobBoard, JobsStatus, ScheduleStatus, UndeclaredJob, WorkerStatus } from '../jobs/index.ts';
import { type Call, type Command, onApi, type Output, table, UsageError } from './command.ts';

function timeOf(milliseconds: number): string {
  return new Date(milliseconds).toISOString();
}

function workerRow({ id, started_at: started, seen_at: seen, late }: WorkerStatus): readonly string[] {
  return [id, timeOf(started), timeOf(seen), late ? 'yes' : 'no'];
}

// The message may come from a client: its control characters would write anywhere in the terminal.
function failureRow({ id, name, attempts, created_at: created, last_error: error }: FailedJob): readonly string[] {
  return [id, name, String(attempts), timeOf(created), String(error).replaceAll(/\p{Cc}+/gu, ' ')];
}

function scheduleRow({ name, cron, time_zone: timeZone, next_at: next, late }: ScheduleStatus): readonly string[] {
  return [name, cron, timeZone, timeOf(next), late ? 'yes' : 'no'];
}

function undeclaredRow({ name, jobs }: UndeclaredJob): readonly string[] {
  return [name, String(jobs)];
}

const workerTitles = ['WORKER', 'STARTED AT', 'SEEN AT', 'LATE'];
const scheduleTitles = ['REGULAR JOB', 'CRON', 'TIME ZONE', 'NEXT AT', 'LATE'];
const undeclaredTitles = ['UNDECLARED JOB', 'JOBS'];
const failureTitles = ['FAILED JOB', 'NAME', 'ATTEMPTS', 'RECORDED AT', 'LAST ERROR'];

/** A table of these rows, or nothing without one. */
function listOf(titles: readonly string[], rows: readonly (readonly string[])[]): readonly string[] {
  return rows.length > 0 ? [table([titles, ...rows])] : [];
}

function textOf({ queued, running, failed, oldest_late_ms: age, ...lists }: JobsStatus): string {
  const late = age === null ? 'No job is late.' : `The oldest late job has waited ${String(age)} ms.`;
  const workers = listOf(workerTitles, lists.workers.map(workerRow));

  return [
    `${String(queued)} queued, ${String(running)} running, ${String(failed)} failed. ${late}`,
    ...(workers.length > 0 ? workers : ['No worker runs: npx orbel jobs work']),
    ...listOf(scheduleTitles, lists.schedules.map(scheduleRow)),
    ...listOf(undeclaredTitles, lists.undeclared.map(undeclaredRow)),
    ...listOf(failureTitles, lists.failures.map(failureRow)),
  ].join('\n\n');
}

function onBoard(use: (board: JobBoard, call: Call) => Promise<Output>): Command['run'] {
  return onApi(async (app, call) => {
    const board = app.board();

    await board.check();

    return use(board, call);
  });
}

function onFailed(change: (board: JobBoard, id: string) => Promise<void>, text: string): Command['run'] {
  const run = onBoard(async (board, { words: [id = ''] }) => {
    await change(board, id);

    return { value: { id }, text };
  });

  return (call) => {
    if (call.words.length !== 1) {
      throw new UsageError('Give the id of one failed job: orbel jobs status lists them.');
    }

    return run(call);
  };
}

/** The commands of the background jobs, beside the one that runs them. */
export const jobsCommands: readonly Command[] = [
  {
    name: 'jobs status',
    description: 'Count the background jobs, and list the workers, the regular, undeclared and failed ones',
    run: onBoard(async (board) => {
      const status = await board.status();

      return { value: status, text: textOf(status) };
    }),
  },
  {
    name: 'jobs retry',
    description: 'Run a failed job again, with all of its attempts: jobs retry <id>',
    run: onFailed((board, id) => board.retry(id), 'The job waits for a worker.'),
  },
  {
    name: 'jobs delete',
    description: 'Delete a failed job: jobs delete <id>',
    run: onFailed((board, id) => board.delete(id), 'Job deleted.'),
  },
];
