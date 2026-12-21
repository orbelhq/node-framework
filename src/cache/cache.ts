/** How long a cache keeps a value, and how many. */
export interface CacheOptions {
  readonly seconds: number;
  /** The most values kept, 1,000 by default. Beyond, the least recently read one leaves. */
  readonly entries?: number;
}

interface Entry<T> {
  readonly value: Promise<T>;
  readonly expires: number;
}

function isCount(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

/**
 * Keeps the results of slow work in the memory of the process: `rates.remember('EUR', () => fetchRate('EUR'))`. Callers
 * that ask for the same key at the same time share one load. Each instance of the API has its own cache.
 */
export class Cache<T> {
  readonly #entries = new Map<string, Entry<T>>();
  readonly #options: Required<CacheOptions>;

  constructor(options: CacheOptions) {
    this.#options = { entries: 1000, ...options };

    if (!Object.values(this.#options).every(isCount)) {
      throw new RangeError('Cache: seconds and entries are whole numbers from 1.');
    }
  }

  /** The value of a key, loaded when the cache does not hold it. A load that fails is not kept. */
  remember(key: string, load: () => T | Promise<T>): Promise<T> {
    const held = this.#entries.get(key);
    const entry = held && held.expires > performance.now() ? held : this.#load(key, load);

    // A map keeps the order of insertion: the entry read last goes to the end, and the first one is the next to leave.
    this.#entries.delete(key);
    this.#entries.set(key, entry);
    this.#evict();

    return entry.value;
  }

  #load(key: string, load: () => T | Promise<T>): Entry<T> {
    const value = Promise.try(load);
    const entry = { value, expires: performance.now() + this.#options.seconds * 1000 };

    value.catch(() => {
      this.#drop(key, entry);
    });

    return entry;
  }

  // The key may hold a newer load by the time an old one fails.
  #drop(key: string, entry: Entry<T>): void {
    if (this.#entries.get(key) === entry) {
      this.#entries.delete(key);
    }
  }

  #evict(): void {
    const [oldest] = this.#entries.keys();

    if (oldest !== undefined && this.#entries.size > this.#options.entries) {
      this.#entries.delete(oldest);
    }
  }

  /** Forgets a key, once its value has changed. A load in progress is not kept either. */
  forget(key: string): void {
    this.#entries.delete(key);
  }

  /** Forgets every key. */
  clear(): void {
    this.#entries.clear();
  }
}
