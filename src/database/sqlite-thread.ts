import { extname } from 'node:path';
import { Worker } from 'node:worker_threads';

import type { SqliteAnswer, SqliteRequest } from './sqlite-file.ts';

/** What stands for the code of SQLite when the thread stopped before it answered. */
export const stopped = 'THREAD_STOPPED';

// TypeScript in this repository, and JavaScript in the package.
const program = new URL(`sqlite-worker${extname(import.meta.url)}`, import.meta.url);

/** A file of SQLite in a thread of its own, so that no query holds the server. It starts once, and stops for good. */
export class SqliteThread {
  readonly #worker: Worker;
  readonly #waiting: PromiseWithResolvers<SqliteAnswer>[] = [];
  #isInTransaction = false;
  #isStopped = false;

  constructor(path: string) {
    // Without the flags of the process, some of which a thread refuses, nor its environment: under `node --watch`, a
    // variable makes the thread send the files that it loads, among the answers.
    this.#worker = new Worker(program, { workerData: path, execArgv: [], env: {} });
    this.#worker.on('message', this.#receive.bind(this));
    this.#worker.on('error', this.#stop.bind(this));
    this.#worker.on('exit', this.#stop.bind(this));
  }

  /** Whether a transaction goes on: SQLite ends some of them by itself, as when the disk is full. */
  get isInTransaction(): boolean {
    return this.#isInTransaction;
  }

  get isStopped(): boolean {
    return this.#isStopped;
  }

  /** Asks the file, once it has answered what came before. */
  async ask(request: SqliteRequest): Promise<SqliteAnswer> {
    const answer = await this.#send(request);

    if (answer.failure !== undefined) {
      const { message, code, errcode } = answer.failure;

      throw Object.assign(new Error(message), { code, errcode });
    }

    return answer;
  }

  /** Closes the file, once it has answered. */
  async close(): Promise<void> {
    if (!this.#isStopped) {
      await this.ask({ action: 'close' });
      await this.#worker.terminate();
    }
  }

  // The process goes on for as long as a query runs, and no longer.
  #send(request: SqliteRequest): Promise<SqliteAnswer> {
    const waiting = Promise.withResolvers<SqliteAnswer>();

    if (this.#isStopped) {
      throw this.#stopped();
    }

    this.#worker.postMessage(request);
    this.#worker.ref();
    this.#waiting.push(waiting);

    return waiting.promise;
  }

  #receive(answer: SqliteAnswer): void {
    this.#isInTransaction = answer.isInTransaction;
    this.#waiting.shift()?.resolve(answer);

    if (this.#waiting.length === 0) {
      this.#worker.unref();
    }
  }

  #stop(cause: unknown): void {
    this.#isStopped = true;
    this.#isInTransaction = false;

    for (const { reject } of this.#waiting.splice(0)) {
      reject(this.#stopped(cause));
    }
  }

  #stopped(cause?: unknown): Error {
    return Object.assign(new Error('The thread of SQLite stopped.', { cause }), { errcode: stopped });
  }
}
