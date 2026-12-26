import { sql } from 'kysely';

import type { Config } from '../config/index.ts';
import type { Database } from '../database/index.ts';
import { declaredJob, type HandledJob, type Job, type JobList } from './job.ts';
import { Jobs } from './jobs.ts';
import { JobQueue } from './queue.ts';
import { jobTables } from './table.ts';
import { type Handler, JobWorker } from './worker.ts';

/** What an API says of its jobs. */
type JobsSettings = Pick<Config, 'jobMaxAttempts' | 'jobLease' | 'jobPollInterval' | 'logger'>;

/** The jobs of an application: those that its services enqueue, and the handlers that do them. */
export class JobRegistry {
  readonly #database: Database;
  readonly #settings: JobsSettings;
  readonly #queued = new Map<string, Job>();
  readonly #handled = new Map<string, HandledJob>();
  readonly #handlers = new Map<string, Handler>();

  /** The settings give each job its defaults. */
  constructor(database: Database, settings: JobsSettings) {
    this.#database = database;
    this.#settings = settings;
  }

  /** Gives what enqueues these jobs. Throws for a wrong name or payload. */
  queue<J extends readonly Job[]>(jobs: J): Jobs<J[number]> {
    const declared = new Map(jobs.map((job) => [job.name, declaredJob(job)]));

    jobs.forEach((job) => this.#queued.set(job.name, this.#only(job)));

    const { jobMaxAttempts: maxAttempts, jobLease: lease, logger } = this.#settings;
    const queue = new JobQueue(this.#database);

    return new Jobs<J[number]>({ queue, declared, defaults: { maxAttempts, lease }, logger });
  }

  /** Declares the handlers of jobs. Throws for a wrong name or payload, and for a job that has a handler already. */
  handle(handlers: JobList): void {
    for (const handler of handlers) {
      const job = declaredJob(handler.job);
      const { name } = job;

      if (this.#handled.has(name)) {
        throw new TypeError(`The job ${name} is declared twice.`);
      }

      this.#only(handler.job);
      this.#handled.set(name, handler);
      this.#handlers.set(name, { job, run: handler.run });
    }
  }

  /** What does the jobs. Throws when none has a handler. */
  worker(): JobWorker {
    if (this.#handlers.size === 0) {
      throw new Error('No job has a handler: give those of a domain to app.jobs() in bootstrap/routes.ts.');
    }

    const { jobPollInterval: pollInterval, logger } = this.#settings;

    return new JobWorker({ database: this.#database, handlers: this.#handlers, pollInterval, logger });
  }

  // Two schemas under one name: what a service stores, the handler could not read.
  #only(job: Job): Job {
    const known = this.#queued.get(job.name) ?? this.#handled.get(job.name)?.job ?? job;

    if (known !== job) {
      throw new TypeError(`Two jobs have the name ${job.name}: write job(...) once, and import it.`);
    }

    return job;
  }

  /** Throws for a job that is enqueued and never done, and when a table of the jobs cannot be read. */
  async check(): Promise<void> {
    const names = [...this.#queued.keys(), ...this.#handled.keys()];
    const orphan = names.find((name) => !this.#handled.has(name));

    if (orphan !== undefined) {
      throw new Error(`The job ${orphan} has no handler: give it to app.jobs() in bootstrap/routes.ts.`);
    }

    if (names[0] !== undefined) {
      await this.#readTables(names[0]);
    }
  }

  async #readTables(name: string): Promise<void> {
    try {
      for (const table of jobTables) {
        await sql`SELECT 1 FROM ${sql.table(table)} WHERE 1 = 0`.execute(this.#database.queries);
      }
    } catch (cause) {
      const reason = `The job ${name} needs the tables ${jobTables.join(', ')}`;

      throw new Error(`${reason}: npx orbel make migration jobs, then npx orbel migrate.`, { cause });
    }
  }
}
