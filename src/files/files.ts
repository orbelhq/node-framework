import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// For a file or a folder that does not exist: there is nothing to read.
function nothingWhenMissing(error: NodeJS.ErrnoException): undefined {
  if (error.code !== 'ENOENT') {
    throw error;
  }
}

/** The files of a folder that only this user reads. The first write creates the folder. */
export class PrivateFiles {
  readonly #folder: string;

  constructor(folder: string) {
    this.#folder = folder;
  }

  /** The names of the files, none for a folder that does not exist. */
  async names(): Promise<readonly string[]> {
    return (await readdir(this.#folder).catch(nothingWhenMissing)) ?? [];
  }

  /** The text of a file, or nothing without the file. */
  read(name: string): Promise<string | undefined> {
    return readFile(join(this.#folder, name), 'utf8').catch(nothingWhenMissing);
  }

  /** Writes a file whole: a reader sees the old content or the new one, never a half, even after a crash. */
  async write(name: string, content: string | Uint8Array): Promise<void> {
    const draft = join(this.#folder, `${randomUUID()}.tmp`);

    await mkdir(this.#folder, { recursive: true, mode: 0o700 });

    try {
      await writeFile(draft, content, { flag: 'wx', mode: 0o600, flush: true });
      await rename(draft, join(this.#folder, name));
    } catch (error) {
      await rm(draft, { force: true });
      throw error;
    }
  }

  /** Removes a file. One that is already gone is no error. */
  remove(name: string): Promise<void> {
    return rm(join(this.#folder, name), { force: true });
  }
}
