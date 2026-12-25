import { sql } from 'kysely';

import type { Database } from '../database/index.ts';
import { declaredJob, type DeclaredJob, type Job } from './job.ts';
import { Jobs } from './jobs.ts';
import type { JobDefaults } from './options.ts';
import { JobQueue } from './queue.ts';
import { jobTables } from './table.ts';

/** The jobs that an application declares, by name. */
export class JobRegistry {
  readonly #database: Database;
  readonly #defaults: JobDefaults;
  readonly #declared = new Map<string, DeclaredJob>();

  constructor(database: Database, defaults: JobDefaults) {
    this.#database = database;
    this.#defaults = defaults;
  }

  /** Declares jobs, and gives what enqueues them. Throws for a wrong declaration, and for a name declared twice. */
  add<J extends readonly Job[]>(jobs: J): Jobs<J[number]> {
    jobs.forEach(this.#declare.bind(this));

    const queue = new JobQueue(this.#database);

    return new Jobs<J[number]>({ queue, declared: this.#declared, defaults: this.#defaults });
  }

  #declare(job: Job): void {
    if (this.#declared.has(job.name)) {
      throw new TypeError(`The job ${job.name} is declared twice.`);
    }

    this.#declared.set(job.name, declaredJob(job));
  }

  /** Throws when a job is declared and a table of the jobs cannot be read: each `enqueue` would fail. */
  async check(): Promise<void> {
    const [name] = this.#declared.keys();

    if (name !== undefined) {
      await this.#readTables(name);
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
