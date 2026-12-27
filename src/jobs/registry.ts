import type { Config } from '../config/index.ts';
import type { Database } from '../database/index.ts';
import type { Log } from '../log/index.ts';
import { JobBoard } from './board.ts';
import { declaredJob, type HandledJob, type Job, type JobList } from './job.ts';
import { Jobs } from './jobs.ts';
import type { JobDefaults } from './options.ts';
import { JobQueue } from './queue.ts';
import { type DeclaredSchedule, declaredSchedule, type ScheduledJob } from './schedule.ts';
import { checkTables } from './table.ts';
import { type Handler, JobWorker } from './worker.ts';

/** What an API says of its jobs. */
type JobsSettings = Pick<Config, 'jobMaxAttempts' | 'jobLease' | 'jobPollInterval'> & { readonly logger: Log };

/** The jobs of an application: those that its services enqueue, and the handlers that do them. */
export class JobRegistry {
  readonly #database: Database;
  readonly #settings: JobsSettings;
  /** The jobs that something names: a service, a handler or a schedule. */
  readonly #named = new Map<string, Job>();
  readonly #handlers = new Map<string, Handler>();
  readonly #schedules = new Map<string, DeclaredSchedule>();

  /** The settings give each job its defaults. */
  constructor(database: Database, settings: JobsSettings) {
    this.#database = database;
    this.#settings = settings;
  }

  /** Gives what enqueues these jobs. Throws for a wrong name or payload. */
  queue<J extends readonly Job[]>(jobs: J): Jobs<J[number]> {
    const declared = new Map(jobs.map((job) => [job.name, declaredJob(job)]));

    jobs.forEach((job) => {
      this.#name(job);
    });

    const { logger } = this.#settings;
    const queue = new JobQueue(this.#database);

    return new Jobs<J[number]>({ queue, declared, defaults: this.#defaults, logger });
  }

  get #defaults(): JobDefaults {
    const { jobMaxAttempts: maxAttempts, jobLease: lease } = this.#settings;

    return { maxAttempts, lease };
  }

  /**
   * Declares the handlers and the schedules of jobs. Throws for a wrong name, payload or schedule, and for a job that
   * has two handlers or two schedules.
   */
  handle(jobs: JobList): void {
    for (const declared of jobs) {
      if ('run' in declared) {
        this.#addHandler(declared);
      } else {
        this.#addSchedule(declared);
      }
    }
  }

  #addHandler(handler: HandledJob): void {
    const job = declaredJob(handler.job);

    if (this.#handlers.has(job.name)) {
      throw new TypeError(`The job ${job.name} is declared twice.`);
    }

    this.#name(handler.job);
    this.#handlers.set(job.name, { job, run: handler.run });
  }

  #addSchedule(scheduled: ScheduledJob): void {
    const { name } = declaredJob(scheduled.job);

    if (this.#schedules.has(name)) {
      throw new TypeError(`The job ${name} has two schedules.`);
    }

    this.#name(scheduled.job);
    this.#schedules.set(name, declaredSchedule(scheduled, this.#defaults));
  }

  /** What does the jobs. Throws when none has a handler. */
  worker(): JobWorker {
    if (this.#handlers.size === 0) {
      throw new Error(
        'No job has a handler: write those of a domain in its order.jobs.ts, right in the folder of the domain.',
      );
    }

    const { jobPollInterval: pollInterval, logger } = this.#settings;

    return new JobWorker({
      database: this.#database,
      handlers: this.#handlers,
      schedules: [...this.#schedules.values()],
      pollInterval,
      logger,
    });
  }

  /** What shows the jobs, and those that no handler does. */
  board(): JobBoard {
    return new JobBoard(this.#database, [...this.#handlers.keys()]);
  }

  // Two schemas under one name: what a service stores, the handler could not read.
  #name(job: Job): void {
    const known = this.#named.get(job.name) ?? job;

    if (known !== job) {
      throw new TypeError(`Two jobs have the name ${job.name}: write job(...) once, and import it.`);
    }

    this.#named.set(job.name, job);
  }

  /** Throws for a job that is enqueued or scheduled and never done, and when a table of the jobs cannot be read. */
  async check(): Promise<void> {
    const names = [...this.#named.keys()];
    const orphan = names.find((name) => !this.#handlers.has(name));

    if (orphan !== undefined) {
      throw new Error(
        `The job ${orphan} has no handler: write it in the jobs of its domain, such as src/orders/order.jobs.ts.`,
      );
    }

    if (names[0] !== undefined) {
      await checkTables(this.#database, `The job ${names[0]}`);
    }
  }
}
