import { type FailedJob, JobBoard, type JobsStatus, type WorkerStatus } from '../jobs/index.ts';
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

function textOf({ queued, running, failed, oldest_late_ms: age, workers, failures }: JobsStatus): string {
  const late = age === null ? 'No job is late.' : `The oldest late job has waited ${String(age)} ms.`;

  return [
    `${String(queued)} queued, ${String(running)} running, ${String(failed)} failed. ${late}`,
    workers.length > 0
      ? table([['WORKER', 'STARTED AT', 'SEEN AT', 'LATE'], ...workers.map(workerRow)])
      : 'No worker runs: npx orbel jobs work',
    ...(failures.length > 0
      ? [table([['FAILED JOB', 'NAME', 'ATTEMPTS', 'RECORDED AT', 'LAST ERROR'], ...failures.map(failureRow)])]
      : []),
  ].join('\n\n');
}

function onBoard(use: (board: JobBoard, call: Call) => Promise<Output>): Command['run'] {
  return onApi(async ({ database }, call) => {
    const board = new JobBoard(database);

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
    description: 'Count the background jobs, and list the workers and the failed jobs',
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
