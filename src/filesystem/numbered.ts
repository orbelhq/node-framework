import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** What the files of a folder are, which run in the order of their numbers. */
interface Kind {
  readonly extension: string;
  /** What one is called in a sentence: `a migration`. */
  readonly one: string;
  /** A name that one may have, shown for one that is refused. */
  readonly example: string;
}

function numberOf(name: string): number {
  return Number.parseInt(name, 10) || 0;
}

/** The files that run in the order of their names, such as the migrations: `0001_create_users.sql`. */
export class NumberedFiles {
  readonly #kind: Kind;

  constructor(kind: Kind) {
    this.#kind = kind;
  }

  /** The names of the files of a folder, in order; none when there is no such folder. */
  namesIn(folder: string): readonly string[] {
    const files = existsSync(folder) ? readdirSync(folder) : [];

    return files.filter((name) => name.endsWith(this.#kind.extension)).sort();
  }

  /** The next file of a folder: `0002_create_posts.sql` for `create_posts`. */
  next(folder: string, name: string): string {
    const { extension, one, example } = this.#kind;

    if (!/^[a-z][a-z\d]*(_[a-z\d]+)*$/.test(name)) {
      throw new TypeError(`${JSON.stringify(name)} is no name of ${one}: write it as ${example}.`);
    }

    const next = Math.max(0, ...this.namesIn(folder).map(numberOf)) + 1;

    return `${String(next).padStart(4, '0')}_${name}${extension}`;
  }

  /** Writes the next file of a folder, and gives its name. */
  write(folder: string, name: string, content: string): string {
    const file = this.next(folder, name);

    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, file), content, { flag: 'wx' });

    return file;
  }
}
