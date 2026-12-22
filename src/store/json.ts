import { PrivateFiles } from '../files/index.ts';
import { holds, orderOf } from './order.ts';
import type { PageRequest } from './page.ts';
import { Queue } from './queue.ts';
import type { Fields, Query, Rows, Tables } from './rows.ts';

// A row by id. A deleted one stays as `null`, so that no other row takes its id.
type Stored = Readonly<Record<string, Fields | null>>;

function parse(name: string, text: string): Stored {
  try {
    return JSON.parse(text) as Stored;
  } catch (cause) {
    throw new Error(`The file ${name} of the storage is not JSON.`, { cause });
  }
}

/** A JSON file, and the queue of the writes of its storage. */
interface Source {
  readonly files: PrivateFiles;
  readonly writes: Queue;
}

/** The rows of a table in a JSON file, read whole at each call: enough to design an API without a database. */
class JsonRows implements Rows {
  readonly #name: string;
  readonly #source: Source;

  constructor(name: string, source: Source) {
    this.#name = `${name}.json`;
    this.#source = source;
  }

  async #read(): Promise<Stored> {
    return parse(this.#name, (await this.#source.files.read(this.#name)) ?? '{}');
  }

  // Readable, as people open the file while they design.
  #save(stored: Stored): Promise<void> {
    return this.#source.files.write(this.#name, `${JSON.stringify(stored, null, 2)}\n`);
  }

  // An object gives its whole numbers in order: the rows are sorted by id.
  async #rows(keeps: (row: Fields) => boolean): Promise<readonly Fields[]> {
    const rows = Object.entries(await this.#read()).flatMap(([id, values]) =>
      values === null ? [] : [{ ...values, id: Number(id) }],
    );

    return rows.filter(keeps);
  }

  find(ids: readonly number[]): Promise<readonly Fields[]> {
    const asked = new Set<unknown>(ids);

    return this.#rows(({ id }) => asked.has(id));
  }

  async count(where: Fields): Promise<number> {
    return (await this.#rows((row) => holds(row, where))).length;
  }

  async select({ where, sort }: Query, { number, size }: PageRequest): Promise<readonly Fields[]> {
    const rows = await this.#rows((row) => holds(row, where));

    return rows.toSorted(orderOf(sort)).slice((number - 1) * size, number * size);
  }

  async insert(values: Fields): Promise<Fields> {
    const stored = await this.#read();
    const id = Number(Object.keys(stored).at(-1) ?? 0) + 1;

    await this.#save({ ...stored, [id]: values });

    return { ...values, id };
  }

  async update(id: number, values: Fields): Promise<Fields | undefined> {
    const stored = await this.#read();
    const current = stored[id];

    if (!current) {
      return undefined;
    }

    const changed = { ...current, ...values };

    await this.#save({ ...stored, [id]: changed });

    return { ...changed, id };
  }

  async delete(id: number): Promise<boolean> {
    const stored = await this.#read();

    if (!stored[id]) {
      return false;
    }

    await this.#save({ ...stored, [id]: null });

    return true;
  }

  write<R>(work: () => Promise<R>): Promise<R> {
    return this.#source.writes.run(work);
  }
}

/**
 * The tables in JSON files of one folder: `storage/data/users.json`. The writes of the process run one after the other,
 * so none is lost: serve the API with one process, or keep the tables in a database.
 */
export class JsonTables implements Tables {
  readonly #source: Source;

  constructor(folder: string) {
    this.#source = { files: new PrivateFiles(folder), writes: new Queue() };
  }

  open(name: string): Rows {
    return new JsonRows(name, this.#source);
  }
}
