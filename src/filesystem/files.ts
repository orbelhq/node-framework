import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises';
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

  /**
   * Removes a file, and tells whether it was there: of two calls at once, one alone gets `true`. The file is renamed
   * first: on macOS, several removals of a file at once can all succeed, and a rename has one winner.
   */
  async remove(name: string): Promise<boolean> {
    const claimed = join(this.#folder, `${randomUUID()}.tmp`);
    const isClaimed = await rename(join(this.#folder, name), claimed)
      .then(() => true)
      .catch(nothingWhenMissing);

    if (isClaimed !== true) {
      return false;
    }

    await unlink(claimed);

    return true;
  }
}
