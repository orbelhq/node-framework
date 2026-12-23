import { createHash } from 'node:crypto';

const firstNames = [
  'Ada',
  'Alan',
  'Amina',
  'Grace',
  'Hassan',
  'Ines',
  'Kofi',
  'Linus',
  'Mei',
  'Noor',
  'Omar',
  'Sofia',
] as const;
const lastNames = [
  'Diallo',
  'Hopper',
  'Kim',
  'Lovelace',
  'Martin',
  'Mensah',
  'Nguyen',
  'Silva',
  'Tanaka',
  'Turing',
] as const;
const words = [
  ...['alpha', 'blue', 'cloud', 'delta', 'east', 'field', 'green', 'harbor', 'island', 'light', 'north', 'ocean'],
  ...['paper', 'river', 'stone', 'tower', 'valley', 'wind'],
] as const;

const day = 86_400_000;

/**
 * Plausible values for the seeds. They are the same in the same order each time, so that a seeded database is the same
 * on every machine.
 */
export class Fake {
  #count = 0n;

  /** A first and a last name: `Grace Hopper`. */
  name(): string {
    return `${this.pick(firstNames)} ${this.pick(lastNames)}`;
  }

  /** An address at example.com: `ada.42@example.com`. */
  email(): string {
    return `${this.pick(firstNames).toLowerCase()}.${String(this.number(1, 9999))}@example.com`;
  }

  /** A word: `river`. */
  word(): string {
    return this.pick(words);
  }

  /** A sentence of some words: `Blue river stone.` */
  sentence(length: number): string {
    const text = Array.from({ length }, () => this.word()).join(' ');

    return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
  }

  /** An integer from the lowest to the highest, both included. */
  number(lowest: number, highest: number): number {
    return lowest + this.#below(highest - lowest + 1);
  }

  /** `true` or `false`. */
  boolean(): boolean {
    return this.#below(2) === 1;
  }

  /** A day of 2026: `2026-03-14`. */
  date(): string {
    return new Date(Date.UTC(2026, 0, 1) + this.number(0, 364) * day).toISOString().slice(0, 10);
  }

  /** One of the values: `fake.pick(['draft', 'published'])`. */
  pick<T>(values: readonly [T, ...T[]]): T {
    return values[this.#below(values.length)] ?? values[0];
  }

  // From the SHA-256 of a count: the same sequence each time.
  #below(limit: number): number {
    const block = Buffer.alloc(8);

    this.#count += 1n;
    block.writeBigUInt64BE(this.#count);

    const sum = createHash('sha256').update(block).digest().readBigUInt64BE();

    return Number(sum % 2_147_483_647n) % limit;
  }
}
