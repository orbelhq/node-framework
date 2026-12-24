import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { MessagePort } from 'node:worker_threads';

/**
 * What the thread of a file is asked: to `run` a query, to `open` one that it reads in parts, the `next` ones of them,
 * as many as its parameter, to `end` it, to run every statement of a `script`, or to `close` the file.
 */
export interface SqliteRequest {
  readonly action: 'run' | 'open' | 'next' | 'end' | 'script' | 'close';
  readonly text?: string;
  readonly parameters?: readonly unknown[];
}

/** What a request gave, or why it failed: an error loses its codes between two threads. */
export interface SqliteAnswer {
  readonly rows: readonly unknown[];
  readonly changes?: number | bigint;
  readonly lastId?: number | bigint;
  readonly isInTransaction: boolean;
  readonly failure?: { readonly message: string; readonly code: unknown; readonly errcode: unknown };
}

type Result = Pick<SqliteAnswer, 'rows' | 'changes' | 'lastId'>;

// A write waits up to 5 seconds for another process to finish its own, instead of failing at once.
const busyTimeout = 5000;

/** The code of a file that another process, or another request, holds for longer than the time to wait. */
export const busy = 5;

/** That code, with those that say more of it. */
export const busyCodes: readonly unknown[] = [busy, 261, 517];

function toInput(value: unknown): SQLInputValue {
  return (typeof value === 'boolean' ? Number(value) : value) as SQLInputValue;
}

/**
 * Keeps the writes in a log beside the file, so that the reads do not wait for them. SQLite refuses at once, without
 * its own wait, some of the processes that ask for it together on a new file: they ask again.
 */
export function useWriteAheadLog(sqlite: Pick<DatabaseSync, 'exec'>, end = Date.now() + busyTimeout): void {
  try {
    sqlite.exec('PRAGMA journal_mode = WAL');
  } catch (error) {
    if (!busyCodes.includes((error as { readonly errcode?: unknown }).errcode) || Date.now() >= end) {
      throw error;
    }

    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1);
    useWriteAheadLog(sqlite, end);
  }
}

type Action = (text: string, parameters: readonly unknown[]) => Result;

const nothing: Result = { rows: [] };

/** The SQLite of Node.js: it holds its thread for as long as a request takes. The first one opens the file. */
export class SqliteFile {
  readonly #path: string;
  #sqlite: DatabaseSync | undefined;
  #parts: Iterator<unknown> = [].values();

  readonly #actions: Readonly<Record<SqliteRequest['action'], Action>> = {
    run: (text, parameters) => this.#run(text, parameters.map(toInput)),
    open: (text, parameters) => {
      this.#parts = this.#open()
        .prepare(text)
        .iterate(...parameters.map(toInput));

      return nothing;
    },
    next: (_text, [size]) => ({ rows: this.#next(Number(size)) }),
    end: () => {
      this.#parts.return?.();

      return nothing;
    },
    script: (text) => {
      this.#open().exec(text);

      return nothing;
    },
    close: () => {
      this.#sqlite?.close();

      return nothing;
    },
  };

  constructor(path: string) {
    this.#path = path;
  }

  /** Answers a request. It never throws: a failure is an answer too. */
  answer({ action, text = '', parameters = [] }: SqliteRequest): SqliteAnswer {
    try {
      return { ...this.#actions[action](text, parameters), isInTransaction: this.#isInTransaction() };
    } catch (error) {
      const { message, code, errcode } = error as Error & { readonly code?: unknown; readonly errcode?: unknown };

      return { ...nothing, isInTransaction: this.#isInTransaction(), failure: { message, code, errcode } };
    }
  }

  #isInTransaction(): boolean {
    return this.#sqlite?.isOpen === true && this.#sqlite.isTransaction;
  }

  #open(): DatabaseSync {
    return (this.#sqlite ??= this.#create());
  }

  #create(): DatabaseSync {
    mkdirSync(dirname(this.#path), { recursive: true });

    const sqlite = new DatabaseSync(this.#path, { timeout: busyTimeout });

    useWriteAheadLog(sqlite);

    return sqlite;
  }

  #run(text: string, parameters: readonly SQLInputValue[]): Result {
    const statement = this.#open().prepare(text);

    if (statement.columns().length > 0) {
      return { rows: statement.all(...parameters) };
    }

    const { changes, lastInsertRowid } = statement.run(...parameters);

    return { rows: [], changes, lastId: lastInsertRowid };
  }

  #next(size: number): readonly unknown[] {
    const rows: unknown[] = [];

    for (let part = this.#parts.next(); part.done !== true; part = this.#parts.next()) {
      if (rows.push(part.value) >= size) {
        break;
      }
    }

    return rows;
  }
}

/** Answers the requests that a port receives, in their order. */
export function answerOn(port: Pick<MessagePort, 'postMessage'>, path: string): (request: SqliteRequest) => void {
  const file = new SqliteFile(path);

  return (request) => {
    port.postMessage(file.answer(request));
  };
}
