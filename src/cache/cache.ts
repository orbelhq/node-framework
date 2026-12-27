import { createHash } from 'node:crypto';

import { PrivateFiles } from '../filesystem/index.ts';
import { BrokenRule } from '../problem/index.ts';

/**
 * Keeps the sessions for their time, under a key that is not their token. The cache of the application is one, for one
 * machine. For several, give `app.sessionStore` one that they share: `DatabaseSessions`, or your own, such as Redis. It
 * keeps each value until its time is over: one that drops them early may forget that `endAll` ended a session.
 */
export interface SessionStore {
  /** The value of a key, `undefined` when it is missing or its time is over. */
  get(key: string): Promise<unknown>;
  /** Keeps a JSON value for a number of seconds. */
  set(key: string, value: unknown, seconds: number): Promise<void>;
  /** Removes a key, and tells whether it was there: of two calls at once, one alone gets `true`. */
  delete(key: string): Promise<boolean>;
}

interface Entry {
  readonly value?: unknown;
  /** When the value leaves, in milliseconds since 1970. Without it, the value stays. */
  readonly expires?: number;
}

const entryName = /^[\da-f]{64}\.json$/;

// The hash makes any key a safe name.
function nameOf(key: string): string {
  return `${createHash('sha256').update(key).digest('hex')}.json`;
}

function expiryOf(seconds: number): number {
  if (!Number.isSafeInteger(seconds) || seconds < 1) {
    throw new BrokenRule('Cache: seconds is a whole number from 1.');
  }

  return Date.now() + seconds * 1000;
}

function isLive({ expires = Infinity }: Entry): boolean {
  return expires > Date.now();
}

// A damaged file holds no value: the next `set` replaces it.
function parseEntry(text: string): Entry {
  try {
    return Object(JSON.parse(text)) as Entry;
  } catch {
    return { expires: 0 };
  }
}

/** A value to load, kept for a number of seconds if its key was not removed meanwhile. */
interface Load {
  readonly load: () => unknown;
  readonly seconds: number;
  readonly isCurrent: () => boolean;
}

/**
 * Keeps JSON values for a time in files, one per key, under `storage/cache` (`CACHE_PATH`): every process of the
 * machine shares them, and `orbel cache clear` removes them.
 */
export class Cache implements SessionStore {
  readonly #files: PrivateFiles;
  readonly #loads = new Map<string, Promise<unknown>>();

  constructor(folder: string) {
    this.#files = new PrivateFiles(folder);
  }

  /** The value of a key, `undefined` when it is missing or its time is over. */
  async get(key: string): Promise<unknown> {
    const entry = await this.#read(nameOf(key));

    return isLive(entry) ? entry.value : undefined;
  }

  async #read(name: string): Promise<Entry> {
    const text = await this.#files.read(name);

    return text === undefined ? {} : parseEntry(text);
  }

  /** Keeps a JSON value for a number of seconds, or until it is removed. */
  async set(key: string, value: unknown, seconds?: number): Promise<void> {
    const entry: Entry = seconds === undefined ? { value } : { value, expires: expiryOf(seconds) };

    await this.#files.write(nameOf(key), JSON.stringify(entry));
  }

  /** Removes a key, once its value has changed, and tells whether it was there. */
  delete(key: string): Promise<boolean> {
    this.#loads.delete(key);

    return this.#files.remove(nameOf(key));
  }

  /**
   * The value of a key, or what `load` gives, then kept: `cache.remember('rates', 60, fetchRates)`. The calls of a
   * process at the same time share one load; one that fails is not kept. The value is read back from JSON: a `Date`
   * comes back as a text.
   */
  remember<T>(key: string, seconds: number, load: () => T | Promise<T>): Promise<T> {
    const start = () => this.#start(key, (isCurrent) => this.#load(key, { load, seconds, isCurrent }));

    return (this.#loads.get(key) ?? start()) as Promise<T>;
  }

  #start(key: string, work: (isCurrent: () => boolean) => Promise<unknown>): Promise<unknown> {
    const pending: Promise<unknown> = work(() => this.#loads.get(key) === pending);

    this.#loads.set(key, pending);

    return pending.finally(this.#settle.bind(this, key, pending));
  }

  // A key removed during its load may have a newer load, which stays.
  #settle(key: string, load: Promise<unknown>): void {
    if (this.#loads.get(key) === load) {
      this.#loads.delete(key);
    }
  }

  // What was loaded before the key was removed is old: it is given to who waits for it, and not kept.
  async #load(key: string, { load, seconds, isCurrent }: Load): Promise<unknown> {
    const held = await this.get(key);

    if (held !== undefined) {
      return held;
    }

    const value = await load();

    if (isCurrent()) {
      await this.set(key, value, seconds);
    }

    return value;
  }

  /** Removes every key. The files that the cache did not write stay. */
  async clear(): Promise<void> {
    for (const name of await this.#entries()) {
      await this.#files.remove(name);
    }
  }

  /** Removes the values whose time is over and the damaged files. The server does it every hour. */
  async prune(): Promise<void> {
    for (const name of await this.#entries()) {
      await this.#pruneEntry(name);
    }
  }

  async #entries(): Promise<readonly string[]> {
    return (await this.#files.names()).filter((name) => entryName.test(name));
  }

  async #pruneEntry(name: string): Promise<void> {
    if (!isLive(await this.#read(name))) {
      await this.#files.remove(name);
    }
  }
}
